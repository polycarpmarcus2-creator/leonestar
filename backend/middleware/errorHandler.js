import { AppError } from '../utils/AppError.js';

export function notFound(req, res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

export function errorHandler(err, req, res, next) {
  let status = err.statusCode || 500;
  let message = err.message;

  if (err.code === '23505') {
    status = 409;
    message = 'That value already exists';
  }


  if (err.code === '23503') {
    status = 400;
    message = 'A linked record does not exist';
  }

  if (status === 500) {
    console.error(err);
    message = 'Something went wrong on the server';
  }

  res.status(status).json({ success: false, message });
}