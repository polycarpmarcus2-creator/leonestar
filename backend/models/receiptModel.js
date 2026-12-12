import pool from '../config/db.js';

export async function getBranchLocation(branchId) {
  const result = await pool.query(
    'SELECT location FROM branches WHERE branch_id = $1',
    [branchId]
  );
  return result.rows[0] ? result.rows[0].location : null;
}

export async function setReceiptPrinted(saleId) {
  await pool.query(
    'UPDATE sales SET receipt_printed = TRUE WHERE sale_id = $1',
    [saleId]
  );
}