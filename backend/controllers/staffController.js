import bcrypt from 'bcrypt';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/validators.js';
import {
  findUserById,
  listUsers,
  updateUser,
  updatePasswordHash,
  countOtherActiveAdmins,
} from '../models/userModel.js';
import { logAction } from '../models/auditModel.js';

const ROLES = ['admin', 'attendant'];
const MIN_PASSWORD = 8;

const MAX_PASSWORD = 72;

export function checkNewPassword(value) {
  const password = String(value || '');

  if (password.length < MIN_PASSWORD) {
    throw new AppError(`Password must be at least ${MIN_PASSWORD} characters`, 400);
  }

  if (Buffer.byteLength(password) > MAX_PASSWORD) {
    throw new AppError(`Password cannot be longer than ${MAX_PASSWORD} bytes`, 400);
  }

  return password;
}

export const listStaff = asyncHandler(async (req, res) => {
  const includeInactive = req.query.active !== 'true';

  const staff = await listUsers({ includeInactive });

  res.json({ success: true, staff });
});

export const updateStaff = asyncHandler(async (req, res) => {
  const userId = parseId(req.params.id, 'staff id');

  const existing = await findUserById(userId);

  if (!existing) {
    throw new AppError('Staff member not found', 404);
  }

  const { fullName, role, branchId, isActive } = req.body;

  if (fullName !== undefined && !String(fullName).trim()) {
    throw new AppError('fullName cannot be empty', 400);
  }

  if (role !== undefined && !ROLES.includes(role)) {
    throw new AppError('Role must be admin or attendant', 400);
  }

  if (isActive !== undefined && typeof isActive !== 'boolean') {
    throw new AppError('isActive must be true or false', 400);
  }

  const finalRole = role !== undefined ? role : existing.role;
  const finalActive = isActive !== undefined ? isActive : existing.is_active;
  const finalName = fullName !== undefined ? String(fullName).trim() : existing.full_name;

  let finalBranchId = existing.branch_id;

  if (branchId !== undefined) {
    finalBranchId = branchId === null ? null : parseId(branchId, 'branchId');
  }

  
  if (finalRole === 'admin') {
    finalBranchId = null;
  }

  if (finalRole === 'attendant' && !finalBranchId) {
    throw new AppError('An attendant needs a branchId', 400);
  }

  const losesAdminAccess = existing.role === 'admin' && existing.is_active
    && (finalRole !== 'admin' || finalActive === false);

  if (losesAdminAccess) {
    if (userId === req.user.id) {
      throw new AppError('You cannot disable or demote your own account', 400);
    }

    const otherAdmins = await countOtherActiveAdmins(userId);

    if (otherAdmins === 0) {
      throw new AppError('There must be at least one active admin', 409);
    }
  }

  const updated = await updateUser(userId, {
    fullName: finalName,
    role: finalRole,
    branchId: finalBranchId,
    isActive: finalActive,
  });

  const changes = [];

  if (finalName !== existing.full_name) changes.push(`name: ${existing.full_name} to ${finalName}`);
  if (finalRole !== existing.role) changes.push(`role: ${existing.role} to ${finalRole}`);
  if (finalBranchId !== existing.branch_id) changes.push(`branch: ${existing.branch_id} to ${finalBranchId}`);
  if (finalActive !== existing.is_active) changes.push(finalActive ? 'enabled' : 'disabled');

  if (changes.length > 0) {
    await logAction({
      userId: req.user.id,
      actionType: finalActive === existing.is_active ? 'UPDATE_STAFF' : (finalActive ? 'ENABLE_STAFF' : 'DISABLE_STAFF'),
      targetTable: 'users',
      targetId: userId,
      details: `${existing.username}: ${changes.join(', ')}`,
    });
  }

  res.json({ success: true, user: updated });
});


export const resetStaffPassword = asyncHandler(async (req, res) => {
  const userId = parseId(req.params.id, 'staff id');

  const existing = await findUserById(userId);

  if (!existing) {
    throw new AppError('Staff member not found', 404);
  }

  const password = checkNewPassword(req.body.newPassword);

  const passwordHash = await bcrypt.hash(password, 10);

  await updatePasswordHash(userId, passwordHash);

  await logAction({
    userId: req.user.id,
    actionType: 'RESET_PASSWORD',
    targetTable: 'users',
    targetId: userId,
    details: `Password reset for ${existing.username}`,
  });

  res.json({ success: true, message: 'Password has been reset' });
});