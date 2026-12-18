import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId, parsePrice } from '../utils/validators.js';
import { toCents, toMoney } from '../utils/money.js';
import { withTransaction } from '../utils/transaction.js';
import pool from '../config/db.js';
import { findBranchById } from '../models/branchModel.js';
import {
  findOpenShift,
  createShift,
  getShiftForUser,
  getShiftTotals,
  closeShift,
} from '../models/shiftModel.js';
import { logAction } from '../models/auditModel.js';

function readBranchId(req, value) {
  if (req.user.role === 'attendant') {
    if (!req.user.branchId) throw new AppError('Your account has no branch', 403);
    return req.user.branchId;
  }
  return parseId(value, 'branchId');
}

function readAmount(value, label) {
  const amount = parsePrice(value, label);
  if (!Number.isFinite(amount)) throw new AppError(`${label} must be a valid amount`, 400);
  return toMoney(toCents(amount, label));
}

function includeLiveSalesCount(shift, totals) {
  return { ...shift, sales_count: Number(totals.sales_count) || 0 };
}

export const currentShift = asyncHandler(async (req, res) => {
  const branchId = readBranchId(req, req.query.branchId);
  const shift = await findOpenShift(pool, req.user.id, branchId);
  if (!shift) return res.json({ success: true, shift: null });

  const totals = await getShiftTotals(pool, shift.shift_id);
  res.json({ success: true, shift: includeLiveSalesCount(shift, totals) });
});

export const openShift = asyncHandler(async (req, res) => {
  const branchId = readBranchId(req, req.body?.branchId);
  const openingCash = readAmount(req.body?.openingCash ?? 0, 'openingCash');
  const branch = await findBranchById(branchId);
  if (!branch || !branch.is_active) throw new AppError('Choose an active branch', 400);

  const shift = await withTransaction(async (client) => {
    const created = await createShift(client, { branchId, userId: req.user.id, openingCash });
    await logAction({
      userId: req.user.id,
      actionType: 'OPEN_SHIFT',
      targetTable: 'cash_shifts',
      targetId: created.shift_id,
      details: `Opened shift at ${branch.name} with cash float ${openingCash}`,
    }, client);
    return created;
  }).catch((error) => {
    if (error.code === '23505') throw new AppError('You already have an open shift at this branch', 409);
    throw error;
  });

  res.status(201).json({ success: true, shift });
});

export const getShift = asyncHandler(async (req, res) => {
  const shiftId = parseId(req.params.id, 'shift id');
  const shift = await getShiftForUser(pool, shiftId, req.user.id, req.user.role === 'admin');
  if (!shift) throw new AppError('Shift not found', 404);
  if (shift.status === 'open') {
    const totals = await getShiftTotals(pool, shiftId);
    return res.json({ success: true, shift: includeLiveSalesCount(shift, totals) });
  }
  res.json({ success: true, shift });
});

export const finishShift = asyncHandler(async (req, res) => {
  const shiftId = parseId(req.params.id, 'shift id');
  const declaredCash = readAmount(req.body?.declaredCash, 'declaredCash');
  const declaredMpesa = readAmount(req.body?.declaredMpesa, 'declaredMpesa');
  const closingNote = req.body?.closingNote == null ? null : String(req.body.closingNote).trim();
  if (closingNote && closingNote.length > 1000) throw new AppError('Closing note must be 1,000 characters or less', 400);

  const result = await withTransaction(async (client) => {
    const shift = await getShiftForUser(client, shiftId, req.user.id, req.user.role === 'admin', { lock: true });
    if (!shift) throw new AppError('Shift not found', 404);
    if (shift.status !== 'open') throw new AppError('This shift is already closed', 409);

    const totals = await getShiftTotals(client, shiftId);
    const expectedCash = toMoney(toCents(shift.opening_cash) + toCents(totals.cash_sales));
    const expectedMpesa = toMoney(toCents(totals.mpesa_sales));
    const closed = await closeShift(client, {
      shiftId, userId: req.user.id, declaredCash, declaredMpesa, expectedCash, expectedMpesa, closingNote,
    });
    if (!closed) throw new AppError('This shift was closed by another request', 409);

    await logAction({
      userId: req.user.id,
      actionType: 'CLOSE_SHIFT',
      targetTable: 'cash_shifts',
      targetId: shiftId,
      details: `Cash variance ${closed.variance_cash}; M-Pesa variance ${closed.variance_mpesa}${closingNote ? `; ${closingNote}` : ''}`,
    }, client);

    return { ...closed, branch_name: shift.branch_name, opened_by_name: shift.opened_by_name, sales_count: Number(totals.sales_count) || 0, cash_sales: totals.cash_sales, mpesa_sales: totals.mpesa_sales };
  });

  res.json({ success: true, shift: result });
});
