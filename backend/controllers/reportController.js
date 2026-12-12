import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId, parseDate } from '../utils/validators.js';
import { todayText, daysBetween } from '../utils/dates.js';
import {
  getTotals,
  getByPaymentMethod,
  getByCategory,
  getByAttendant,
  getByDay,
  getTopServices,
  getPrinterPages,
  getMyDayTotals,
  getMyDayByMethod,
} from '../models/reportModel.js';

const MAX_RANGE_DAYS = 366;

function readRange(query) {
  const today = todayText();

  let from;
  let to;

  if (query.from) {
    from = parseDate(query.from, 'from');
    to = query.to ? parseDate(query.to, 'to') : today;
  } else if (query.to) {
    to = parseDate(query.to, 'to');
    from = to;
  } else {
    from = today;
    to = today;
  }

  if (from > to) {
    throw new AppError('from cannot be after to', 400);
  }

  if (daysBetween(from, to) > MAX_RANGE_DAYS) {
    throw new AppError(`The date range cannot be longer than ${MAX_RANGE_DAYS} days`, 400);
  }

  return { from, to };
}

export const summary = asyncHandler(async (req, res) => {
  const { from, to } = readRange(req.query);
  const branchId = req.query.branchId ? parseId(req.query.branchId, 'branchId') : null;

  const [
    totals,
    byPaymentMethod,
    byCategory,
    byAttendant,
    byDay,
    topServices,
    printers,
  ] = await Promise.all([
    getTotals(from, to, branchId),
    getByPaymentMethod(from, to, branchId),
    getByCategory(from, to, branchId),
    getByAttendant(from, to, branchId),
    getByDay(from, to, branchId),
    getTopServices(from, to, branchId),
    getPrinterPages(from, to, branchId),
  ]);

  res.json({
    success: true,
    from,
    to,
    branchId,
    totals,
    byPaymentMethod,
    byCategory,
    byAttendant,
    byDay,
    topServices,
    printers,
  });
});


export const myDay = asyncHandler(async (req, res) => {
  const date = req.query.date ? parseDate(req.query.date, 'date') : todayText();

  const [totals, byMethod] = await Promise.all([
    getMyDayTotals(req.user.id, date),
    getMyDayByMethod(req.user.id, date),
  ]);

  res.json({ success: true, date, totals, byMethod });
});