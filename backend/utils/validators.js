import { AppError } from './AppError.js';

export function parseId(value, name = 'id') {
  const number = Number(value);

  if (!Number.isInteger(number) || number <= 0) {
    throw new AppError(`${name} must be a positive whole number`, 400);
  }

  return number;
}

export function parsePrice(value, name = 'unitPrice') {
  const number = Number(value);

  if (value === undefined || value === null || value === '' || Number.isNaN(number) || number < 0) {
    throw new AppError(`${name} must be a number of 0 or more`, 400);
  }

  return number;
}

export function parseDate(value, name = 'date') {
  const text = String(value);

  const looksRight = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const parsed = new Date(`${text}T00:00:00Z`);
  const isRealDate = !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;

  if (!looksRight || !isRealDate) {
    throw new AppError(`${name} must be a real date like 2026-12-12`, 400);
  }

  return text;
}