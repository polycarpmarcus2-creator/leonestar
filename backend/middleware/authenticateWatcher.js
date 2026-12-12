import crypto from 'crypto';
import { AppError } from '../utils/AppError.js';

export function authenticateWatcher(req, res, next) {
  const provided = req.headers['x-watcher-key'];
  const expected = process.env.WATCHER_API_KEY;

  if (!expected) {
    return next(new AppError('Watcher key is not configured on the server', 500));
  }

  if (!provided) {
    return next(new AppError('Watcher key required', 401));
  }

  const providedBuffer = Buffer.from(String(provided));
  const expectedBuffer = Buffer.from(expected);

  const sameLength = providedBuffer.length === expectedBuffer.length;

  if (!sameLength || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
    return next(new AppError('Invalid watcher key', 401));
  }

  next();
}