import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import {
  findUserByUsername,
  findUserById,
  createUser,
} from '../models/userModel.js';

function createToken(user) {
  return jwt.sign(
    { id: user.user_id, role: user.role, branchId: user.branch_id },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );
}

export const login = asyncHandler(async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    throw new AppError('Username and password are required', 400);
  }

  const user = await findUserByUsername(String(username).trim());

  if (!user || !(await bcrypt.compare(String(password), user.password_hash))) {
    throw new AppError('Wrong username or password', 401);
  }

  if (!user.is_active) {
    throw new AppError('This account has been disabled', 403);
  }

  const token = createToken(user);

  res.json({
    success: true,
    token,
    user: {
      id: user.user_id,
      fullName: user.full_name,
      username: user.username,
      role: user.role,
      branchId: user.branch_id,
    },
  });
});

export const me = asyncHandler(async (req, res) => {
  const user = await findUserById(req.user.id);

  if (!user || !user.is_active) {
    throw new AppError('Account not found or disabled', 401);
  }

  res.json({ success: true, user });
});

export const createStaff = asyncHandler(async (req, res) => {
  const { fullName, username, password, role, branchId } = req.body;

  if (!fullName || !username || !password || !role) {
    throw new AppError('fullName, username, password and role are required', 400);
  }

  if (!['admin', 'attendant'].includes(role)) {
    throw new AppError('Role must be admin or attendant', 400);
  }

  if (String(password).length < 8) {
    throw new AppError('Password must be at least 8 characters', 400);
  }


  if (role === 'attendant' && !branchId) {
    throw new AppError('An attendant needs a branchId', 400);
  }

  const passwordHash = await bcrypt.hash(String(password), 10);

  const user = await createUser({
    branchId: branchId || null,
    fullName: String(fullName).trim(),
    username: String(username).trim(),
    passwordHash,
    role,
  });

  res.status(201).json({ success: true, user });
});