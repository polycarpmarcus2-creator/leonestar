import pool from '../config/db.js';

export async function listBranches({ branchId = null, includeInactive = false }) {
  const result = await pool.query(
    `SELECT branch_id, name, location, is_active, created_at
     FROM branches
     WHERE ($1::int IS NULL OR branch_id = $1)
       AND ($2 = TRUE OR is_active = TRUE)
     ORDER BY branch_id`,
    [branchId, includeInactive]
  );
  return result.rows;
}

export async function findBranchById(branchId) {
  const result = await pool.query(
    `SELECT branch_id, name, location, is_active, created_at
     FROM branches
     WHERE branch_id = $1`,
    [branchId]
  );
  return result.rows[0];
}

export async function createBranch({ name, location }) {
  const result = await pool.query(
    `INSERT INTO branches (name, location)
     VALUES ($1, $2)
     RETURNING branch_id, name, location, is_active, created_at`,
    [name, location]
  );
  return result.rows[0];
}

export async function updateBranch(branchId, { name, location, isActive }) {
  const result = await pool.query(
    `UPDATE branches
     SET name = $1,
         location = $2,
         is_active = $3
     WHERE branch_id = $4
     RETURNING branch_id, name, location, is_active, created_at`,
    [name, location, isActive, branchId]
  );
  return result.rows[0];
}