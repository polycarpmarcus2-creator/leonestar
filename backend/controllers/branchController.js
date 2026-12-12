import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/validators.js';
import {
  listBranches,
  findBranchById,
  createBranch as insertBranch,
  updateBranch as changeBranch,
} from '../models/branchModel.js';
import { logAction } from '../models/auditModel.js';

export const getBranches = asyncHandler(async (req, res) => {

  const branchId = req.user.role === 'attendant' ? req.user.branchId : null;
  const includeInactive = req.user.role === 'admin' && req.query.all === 'true';

  const branches = await listBranches({ branchId, includeInactive });

  res.json({ success: true, branches });
});

export const createBranch = asyncHandler(async (req, res) => {
  const { name, location } = req.body;

  if (!name || !String(name).trim()) {
    throw new AppError('name is required', 400);
  }

  const branch = await insertBranch({
    name: String(name).trim(),
    location: location ? String(location).trim() : null,
  });

  await logAction({
    userId: req.user.id,
    actionType: 'CREATE_BRANCH',
    targetTable: 'branches',
    targetId: branch.branch_id,
    details: `${branch.name}, ${branch.location || 'no location'}`,
  });

  res.status(201).json({ success: true, branch });
});

export const updateBranch = asyncHandler(async (req, res) => {
  const branchId = parseId(req.params.id, 'branch id');

  const existing = await findBranchById(branchId);

  if (!existing) {
    throw new AppError('Branch not found', 404);
  }

  const { name, location, isActive } = req.body;

  if (name !== undefined && !String(name).trim()) {
    throw new AppError('name cannot be empty', 400);
  }

  if (isActive !== undefined && typeof isActive !== 'boolean') {
    throw new AppError('isActive must be true or false', 400);
  }

  const updated = await changeBranch(branchId, {
    name: name !== undefined ? String(name).trim() : existing.name,
    location: location !== undefined ? (location ? String(location).trim() : null) : existing.location,
    isActive: isActive !== undefined ? isActive : existing.is_active,
  });

  await logAction({
    userId: req.user.id,
    actionType: 'UPDATE_BRANCH',
    targetTable: 'branches',
    targetId: branchId,
    details: `Updated branch ${existing.name}`,
  });

  res.json({ success: true, branch: updated });
});