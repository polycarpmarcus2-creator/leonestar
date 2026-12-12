import jwt from 'jsonwebtoken';
import { AppError } from '../utils/AppError.js';
import { findUserById } from '../models/userModel.js';

export async function authenticate(req, res, next) {
  const header = req.headers.authorization;

  if (!header || !header.startsWith('Bearer ')) {
    return next(new AppError('Login required', 401));
  }

  const token = header.split(' ')[1];

  let decoded;

  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    return next(new AppError('Invalid or expired token', 401));
  }

  try {

    const user = await findUserById(decoded.id);

    if (!user || !user.is_active) {
      return next(new AppError('Account not found or disabled', 401));
    }

    req.user = {
      id: user.user_id,
      role: user.role,
      branchId: user.branch_id,
    };

    next();
  } catch (error) {
    next(error);
  }
}