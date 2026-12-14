import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/validators.js';
import { buildReceiptText } from '../utils/receiptText.js';
import { getSaleDetails } from '../models/saleModel.js';
import { getBranchLocation, setReceiptPrinted } from '../models/receiptModel.js';
import { logAction } from '../models/auditModel.js';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import pool from '../config/db.js';
import { createDispatch } from '../models/printDispatchModel.js';

async function loadSale(req) {
  const saleId = parseId(req.params.id, 'sale id');

  const details = await getSaleDetails(saleId);

  if (!details) {
    throw new AppError('Sale not found', 404);
  }

  if (req.user.role === 'attendant' && Number(details.sale.user_id) !== Number(req.user.id)) {
    throw new AppError('You can only view receipts for your own sales', 403);
  }

  return details;
}

async function getBrandName() {
  const result = await pool.query("SELECT setting_value FROM app_settings WHERE setting_key='brand_name'");
  const savedName = result.rows[0]?.setting_value;
  return !savedName || savedName === 'Leonestar Cyber' ? 'AegisFlow' : savedName;
}

export const getReceipt = asyncHandler(async (req, res) => {
  const details = await loadSale(req);

  const branchLocation = await getBranchLocation(details.sale.branch_id);

  const text = buildReceiptText({ ...details, branchLocation, brandName: await getBrandName() });

  res.json({
    success: true,
    receipt: {
      text,
      lines: text.split('\n'),
    },
    ...details,
  });
});


export const markReceiptPrinted = asyncHandler(async (req, res) => {
  const details = await loadSale(req);
  const saleId = details.sale.sale_id;

  if (details.sale.status === 'voided') {
    throw new AppError('A voided sale cannot be printed', 409);
  }

  const reprint = details.sale.receipt_printed;

  await setReceiptPrinted(saleId);

  if (reprint) {
    await logAction({
      userId: req.user.id,
      actionType: 'REPRINT_RECEIPT',
      targetTable: 'sales',
      targetId: saleId,
      details: `Receipt #${saleId} printed again`,
    });
  }

  res.json({ success: true, reprint });
});

export const queueReceiptPrint = asyncHandler(async (req, res) => {
  const details = await loadSale(req);
  if (details.sale.status === 'voided') throw new AppError('A voided sale cannot be printed', 409);
  const printerId = parseId(req.body.printerId, 'printerId');
  const result = await pool.query(
    `SELECT printer_id, branch_id, name, printer_type, service_id,
            COALESCE(windows_printer_name,name) AS windows_printer_name, is_active, is_online
     FROM printers WHERE printer_id=$1 AND printer_type IN ('receipt','bw','color')`, [printerId]
  );
  const printer = result.rows[0];
  if (!printer || printer.branch_id !== details.sale.branch_id || !printer.is_active) {
    throw new AppError('Choose an active receipt printer in this branch', 400);
  }
  if (printer.is_online === false) throw new AppError('That receipt printer is offline', 409);

  const branchLocation = await getBranchLocation(details.sale.branch_id);
  const text = buildReceiptText({ ...details, branchLocation, brandName: await getBrandName() });
  const lines = text.split('\n');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Courier);
  const width = 226.8;
  const lineHeight = 11;
  const page = pdf.addPage([width, Math.max(160, 24 + lines.length * lineHeight)]);
  let y = page.getHeight() - 16;
  for (const line of lines) {
    page.drawText(line.replace(/[^\x20-\x7E]/g, '?').slice(0, 36), { x: 8, y, size: 8, font });
    y -= lineHeight;
  }
  const dispatch = await createDispatch({
    branchId: details.sale.branch_id, printerId, serviceId: printer.service_id, userId: req.user.id,
    name: `Receipt-${details.sale.sale_id}`, mimeType: 'application/pdf', pageCount: 1,
    copies: 1, pageRange: null, unitPrice: 0, totalAmount: 0,
    buffer: Buffer.from(await pdf.save()), dispatchType: 'receipt', saleId: details.sale.sale_id,
  });
  const queued = await pool.query(
    `UPDATE print_dispatches SET status='queued'
     WHERE dispatch_id=$1 AND status='quoted' RETURNING dispatch_id,status`, [dispatch.dispatch_id]
  );
  res.status(201).json({ success: true, dispatch: queued.rows[0], printer: printer.name });
});
