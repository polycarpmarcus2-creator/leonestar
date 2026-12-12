import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/validators.js';
import { buildReceiptText } from '../utils/receiptText.js';
import { getSaleDetails } from '../models/saleModel.js';
import { getBranchLocation, setReceiptPrinted } from '../models/receiptModel.js';
import { logAction } from '../models/auditModel.js';

async function loadSale(req) {
  const saleId = parseId(req.params.id, 'sale id');

  const details = await getSaleDetails(saleId);

  if (!details) {
    throw new AppError('Sale not found', 404);
  }

  if (req.user.role === 'attendant' && details.sale.branch_id !== req.user.branchId) {
    throw new AppError('You are not allowed to see a sale from another branch', 403);
  }

  return details;
}

export const getReceipt = asyncHandler(async (req, res) => {
  const details = await loadSale(req);

  const branchLocation = await getBranchLocation(details.sale.branch_id);

  const text = buildReceiptText({ ...details, branchLocation });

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