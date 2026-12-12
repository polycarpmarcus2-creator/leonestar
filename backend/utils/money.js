import { AppError } from './AppError.js';

export function toCents(value, name = 'amount') {
  const number = Number(value);

  if (value === undefined || value === null || value === '' || !Number.isFinite(number)) {
    throw new AppError(`${name} must be a number`, 400);
  }

  const cents = Math.round(number * 100);

  if (Math.abs(number * 100 - cents) > 0.000001) {
    throw new AppError(`${name} can have at most 2 decimal places`, 400);
  }

  return cents;
}

export function toMoney(cents) {
  return (cents / 100).toFixed(2);
}