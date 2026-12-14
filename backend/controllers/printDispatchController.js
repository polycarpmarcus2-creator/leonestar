import { PDFDocument } from 'pdf-lib';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/validators.js';
import pool from '../config/db.js';
import { claimDispatch, createDispatch, enqueueDispatch, finishDispatch } from '../models/printDispatchModel.js';

const MAX_FILE_BYTES = 12 * 1024 * 1024;
const PAPER_SIZES = new Set(['A4', 'A5', 'Letter', 'Legal']);

function selectedPages(range, total) {
  if (!range) return { count: total, range: null };
  if (range.length > 100) throw new AppError('Page range is too long', 400);
  const pages = new Set();
  for (const part of range.split(',')) {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) throw new AppError('Use page ranges like 1-3,5', 400);
    const start = Number(match[1]), end = Number(match[2] || match[1]);
    if (start < 1 || end < start || end > total) throw new AppError(`Page range must be between 1 and ${total}`, 400);
    for (let page = start; page <= end; page += 1) pages.add(page);
  }
  if (!pages.size) throw new AppError('Select at least one page', 400);
  return { count: pages.size, range: [...pages].sort((a,b)=>a-b).join(',') };
}

async function toPrintablePdf(buffer, mimeType) {
  if (mimeType === 'application/pdf') {
    const pdf = await PDFDocument.load(buffer, { ignoreEncryption: false });
    return { buffer, pageCount: pdf.getPageCount() };
  }
  if (!['image/jpeg', 'image/png'].includes(mimeType)) throw new AppError('Upload a PDF, JPEG, or PNG image', 415);
  const pdf = await PDFDocument.create();
  const image = mimeType === 'image/png' ? await pdf.embedPng(buffer) : await pdf.embedJpg(buffer);
  const ratio = Math.min(595 / image.width, 842 / image.height);
  const width = image.width * ratio, height = image.height * ratio;
  const page = pdf.addPage([595, 842]);
  page.drawImage(image, { x: (595 - width) / 2, y: (842 - height) / 2, width, height });
  return { buffer: Buffer.from(await pdf.save()), pageCount: 1 };
}

export const queuePrint = asyncHandler(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length || req.body.length > MAX_FILE_BYTES) throw new AppError('Choose a file up to 12 MB', 400);
  const branchId = req.user.role === 'admin' ? parseId(req.headers['x-branch-id'], 'branchId') : req.user.branchId;
  const printerType = String(req.headers['x-printer-type'] || '').toLowerCase();
  if (!['bw', 'color'].includes(printerType)) throw new AppError('Choose a black-and-white or colour printer pool', 400);
  const paperSize = String(req.headers['x-paper-size'] || 'A4');
  if (!PAPER_SIZES.has(paperSize)) throw new AppError('Choose a supported paper size: A4, A5, Letter, or Legal', 400);
  const copies = Number(req.headers['x-copies'] || 1);
  if (!Number.isInteger(copies) || copies < 1 || copies > 50) throw new AppError('Copies must be from 1 to 50', 400);
  const mimeType = String(req.headers['content-type'] || '').split(';')[0].toLowerCase();
  let name = String(req.headers['x-file-name'] || 'print-job');
  try { name = decodeURIComponent(name); } catch {}
  name = name.replace(/[\r\n\0]/g, '').slice(0, 255) || 'print-job';
  const { buffer, pageCount: sourcePages } = await toPrintablePdf(req.body, mimeType);
  const selection = selectedPages(String(req.headers['x-page-range'] || '').trim(), sourcePages);
  const result = await pool.query(
    `SELECT p.printer_id, p.branch_id, p.service_id, p.name, p.printer_type, p.is_active,
            p.is_online, s.name AS service_name, s.unit_price, s.is_active AS service_active
     FROM printers p JOIN services s ON s.service_id=p.service_id
     WHERE p.branch_id=$1 AND p.printer_type=$2 AND p.is_active=TRUE
     ORDER BY p.printer_id`, [branchId, printerType]
  );
  const poolRows = result.rows;
  if (!poolRows.length) throw new AppError(`No active ${printerType === 'bw' ? 'black-and-white' : 'colour'} printers are configured for this branch`, 409);
  const pricing = new Set(poolRows.map((row) => `${row.service_id}:${row.unit_price}`));
  if (pricing.size > 1) throw new AppError('Printers in the same print pool need the same rate service and price. Update Admin → Printers.', 409);
  const printer = poolRows[0];
  if (poolRows.every((row) => row.is_online === false)) throw new AppError('All printers in this pool are offline. Check the counter agent and printer queues.', 409);
  if (!printer.service_active) throw new AppError('The page-rate service for this printer pool is switched off', 409);
  const unitPrice = Number(printer.unit_price), total = selection.count * copies * unitPrice;
  const dispatch = await createDispatch({ branchId, printerId: printer.printer_id, serviceId: printer.service_id,
    userId: req.user.id, name, mimeType, pageCount: selection.count, copies,
    pageRange: selection.range, paperSize, unitPrice, totalAmount: total, buffer });
  res.status(201).json({ success: true, dispatch, printer: { type: printer.printer_type, poolSize: poolRows.length },
    quote: { pages: selection.count, copies, paperSize, unitPrice, totalAmount: total } });
});

export const enqueuePrintDispatch = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'dispatch id');
  const branchId = req.user.role === 'admin' ? parseId(req.body.branchId, 'branchId') : req.user.branchId;
  const dispatch = await enqueueDispatch(id, req.user.id, branchId);
  if (!dispatch) throw new AppError('Print quote expired or printer is offline. Refresh the printer status and calculate the price again.', 409);
  res.json({ success: true, dispatch });
});

export const nextPrintDispatch = asyncHandler(async (req, res) => {
  const branchId = parseId(req.body.branchId, 'branchId');
  const job = await claimDispatch(branchId);
  res.json({ success: true, job });
});

export const reportPrintDispatch = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, 'dispatch id');
  const ok = req.body.success === true;
  const result = await finishDispatch(id, { ok, reason: String(req.body.reason || '').slice(0, 500) });
  if (!result) throw new AppError('Print request is no longer active', 409);
  res.json({ success: true, dispatch: result });
});
