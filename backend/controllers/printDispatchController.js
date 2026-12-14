import { PDFDocument } from 'pdf-lib';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/validators.js';
import pool from '../config/db.js';
import { claimDispatch, createDispatch, enqueueDispatch, finishDispatch } from '../models/printDispatchModel.js';
import { withTransaction } from '../utils/transaction.js';
import { toCents, toMoney } from '../utils/money.js';
import { insertSale, insertSaleItem, insertPayment } from '../models/saleModel.js';
import { logAction } from '../models/auditModel.js';

const MAX_FILE_BYTES = 12 * 1024 * 1024;
const PAPER_SIZES = new Set(['A4', 'A5', 'Letter', 'Legal']);
const MPESA_CODE_FORMAT = /^[A-Z0-9]{10}$/;

function normalizeKenyanPhone(value) {
  const raw = String(value || '').trim().replace(/[\s()-]/g, '');
  if (!raw) return null;
  if (/^\+254[17]\d{8}$/.test(raw)) return raw;
  if (/^254[17]\d{8}$/.test(raw)) return `+${raw}`;
  if (/^0[17]\d{8}$/.test(raw)) return `+254${raw.slice(1)}`;
  throw new AppError('Enter a valid Kenyan mobile number, such as 07xx xxx xxx', 400);
}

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
  const printer = poolRows.find((row) => row.is_online !== false) || poolRows[0];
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

export const payAndQueuePrintDispatch = asyncHandler(async (req, res) => {
  const dispatchId = parseId(req.params.id, 'dispatch id');
  const branchId = req.user.role === 'admin' ? parseId(req.body.branchId, 'branchId') : req.user.branchId;

  const outcome = await withTransaction(async (client) => {
    const found = await client.query(
      `SELECT d.dispatch_id, d.branch_id, d.printer_id, d.service_id, d.created_by,
              d.page_count, d.copies, d.unit_price, d.total_amount, d.status,
              d.sale_id, d.dispatch_type, p.is_active AS printer_active,
              p.is_online AS printer_online
       FROM print_dispatches d JOIN printers p ON p.printer_id=d.printer_id
       WHERE d.dispatch_id=$1 FOR UPDATE OF d`, [dispatchId]
    );
    const dispatch = found.rows[0];
    if (!dispatch) throw new AppError('Print quote not found. Calculate the price again.', 404);
    if (req.user.role !== 'admin' && Number(dispatch.created_by) !== Number(req.user.id)) {
      throw new AppError('This print quote belongs to another staff account', 403);
    }
    if (Number(dispatch.branch_id) !== Number(branchId)) throw new AppError('This quote belongs to another branch', 403);
    if (dispatch.dispatch_type !== 'document') throw new AppError('This action is only for document print jobs', 400);

    if (dispatch.sale_id) {
      if (dispatch.status === 'failed') {
        const retried = await client.query(
          `UPDATE print_dispatches SET status='queued', failure_reason=NULL
           WHERE dispatch_id=$1 AND sale_id=$2
             AND EXISTS (SELECT 1 FROM printers p WHERE p.printer_id=print_dispatches.printer_id
                         AND p.is_active=TRUE AND p.is_online IS DISTINCT FROM FALSE)
           RETURNING dispatch_id,status,sale_id,total_amount`, [dispatchId, dispatch.sale_id]
        );
        if (!retried.rows[0]) throw new AppError('Payment is already recorded. Reconnect an active printer, then retry this job.', 409);
        return { dispatch: retried.rows[0], sale: { sale_id: dispatch.sale_id, total_amount: dispatch.total_amount }, changeDue: 0, retried: true };
      }
      const sale = await client.query('SELECT sale_id,total_amount FROM sales WHERE sale_id=$1', [dispatch.sale_id]);
      return { dispatch: { dispatch_id: dispatchId, status: dispatch.status }, sale: sale.rows[0], changeDue: 0, retried: false };
    }

    const method = String(req.body.method || '').toLowerCase();
    if (!['cash', 'mpesa'].includes(method)) throw new AppError('Choose cash or M-Pesa', 400);
    const receivedCents = toCents(req.body.amount, method === 'cash' ? 'cash received' : 'M-Pesa amount');
    const phone = normalizeKenyanPhone(req.body.customerPhone);
    const mpesaCode = String(req.body.mpesaCode || '').trim().toUpperCase();
    if (method === 'mpesa' && !phone) throw new AppError('Enter the customer phone number for the M-Pesa payment', 400);
    if (method === 'mpesa' && !MPESA_CODE_FORMAT.test(mpesaCode)) {
      throw new AppError('Enter the 10-character M-Pesa code after confirming the customer paid', 400);
    }
    if (dispatch.status !== 'quoted') throw new AppError(`This print quote is already ${dispatch.status}`, 409);
    if (!dispatch.printer_active || dispatch.printer_online === false) {
      throw new AppError('The selected printer is offline. Payment was not recorded.', 409);
    }
    const totalCents = toCents(dispatch.total_amount, 'print total');
    if (method === 'cash' && receivedCents < totalCents) throw new AppError(`Cash received must cover the ${toMoney(totalCents)} total`, 400);
    if (method === 'mpesa' && receivedCents !== totalCents) throw new AppError(`M-Pesa payment must match the ${toMoney(totalCents)} total`, 400);
    if (!dispatch.service_id) throw new AppError('This printer has no configured print-rate service', 409);

    const sale = await insertSale(client, {
      branchId, userId: req.user.id, totalAmount: toMoney(totalCents), customerPhone: phone,
    });
    const quantity = Number(dispatch.page_count) * Number(dispatch.copies);
    await insertSaleItem(client, {
      saleId: sale.sale_id,
      serviceId: dispatch.service_id,
      printJobId: null,
      printerId: dispatch.printer_id,
      quantity,
      unitPrice: toMoney(toCents(dispatch.unit_price)),
      subtotal: toMoney(totalCents),
    });
    const changeCents = method === 'cash' ? receivedCents - totalCents : 0;
    await insertPayment(client, {
      saleId: sale.sale_id,
      method,
      amount: toMoney(totalCents),
      mpesaCode: method === 'mpesa' ? mpesaCode : null,
      cashReceived: method === 'cash' ? toMoney(receivedCents) : null,
      changeDue: method === 'cash' ? toMoney(changeCents) : null,
    });
    const queued = await client.query(
      `UPDATE print_dispatches SET status='queued', sale_id=$2
       WHERE dispatch_id=$1 AND status='quoted'
         AND EXISTS (SELECT 1 FROM printers p WHERE p.printer_id=print_dispatches.printer_id
                     AND p.is_active=TRUE AND p.is_online IS DISTINCT FROM FALSE)
       RETURNING dispatch_id,status,sale_id,total_amount`, [dispatchId, sale.sale_id]
    );
    if (!queued.rows[0]) throw new AppError('The printer went offline. Payment was not recorded; refresh printer status and retry.', 409);
    await logAction({
      userId: req.user.id,
      actionType: 'CREATE_SALE',
      targetTable: 'sales',
      targetId: sale.sale_id,
      details: `Print job ${dispatchId}: ${toMoney(totalCents)} paid by ${method}`,
    }, client);
    return {
      dispatch: queued.rows[0],
      sale: { sale_id: sale.sale_id, total_amount: toMoney(totalCents) },
      changeDue: toMoney(changeCents),
      retried: false,
    };
  });

  res.status(outcome.retried ? 200 : 201).json({ success: true, ...outcome });
});

export const getPrintDispatchStatus = asyncHandler(async (req, res) => {
  const dispatchId = parseId(req.params.id, 'dispatch id');
  const result = await pool.query(
    `SELECT dispatch_id, branch_id, created_by, status, sale_id, total_amount, failure_reason
     FROM print_dispatches WHERE dispatch_id=$1`, [dispatchId]
  );
  const dispatch = result.rows[0];
  if (!dispatch) throw new AppError('Print job not found', 404);
  if (req.user.role !== 'admin' &&
      (Number(dispatch.branch_id) !== Number(req.user.branchId) || Number(dispatch.created_by) !== Number(req.user.id))) {
    throw new AppError('You are not allowed to view this print job', 403);
  }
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
