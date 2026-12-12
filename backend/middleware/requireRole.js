import { AppError } from '../utils/AppError.js';

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return next(new AppError('You are not allowed to do this', 403));
    }
    next();
  };
}