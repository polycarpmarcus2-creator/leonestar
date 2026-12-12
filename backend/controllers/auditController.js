import { asyncHandler } from '../utils/asyncHandler.js';
import { parseId, parseDate } from '../utils/validators.js';
import { getAuditLogs } from '../models/auditModel.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export const listAuditLogs = asyncHandler(async (req, res) => {
  const actionType = req.query.action
    ? String(req.query.action).trim().toUpperCase()
    : null;

  const userId = req.query.userId ? parseId(req.query.userId, 'userId') : null;
  const from = req.query.from ? parseDate(req.query.from, 'from') : null;
  const to = req.query.to ? parseDate(req.query.to, 'to') : null;

  const page = req.query.page ? parseId(req.query.page, 'page') : 1;
  const requestedLimit = req.query.limit ? parseId(req.query.limit, 'limit') : DEFAULT_LIMIT;
  const limit = Math.min(requestedLimit, MAX_LIMIT);
  const offset = (page - 1) * limit;

  const logs = await getAuditLogs({ actionType, userId, from, to, limit, offset });

  res.json({ success: true, page, limit, logs });
});