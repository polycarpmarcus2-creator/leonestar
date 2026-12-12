import pool from '../config/db.js';

export async function findUserByUsername(username) {
  const result = await pool.query(
    `SELECT user_id, branch_id, full_name, username, password_hash, role, is_active
     FROM users
     WHERE username = $1`,
    [username]
  );
  return result.rows[0];
}

export async function findUserById(userId) {
  const result = await pool.query(
    `SELECT user_id, branch_id, full_name, username, role, is_active, created_at
     FROM users
     WHERE user_id = $1`,
    [userId]
  );
  return result.rows[0];
}

export async function createUser({ branchId, fullName, username, passwordHash, role }) {
  const result = await pool.query(
    `INSERT INTO users (branch_id, full_name, username, password_hash, role)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING user_id, branch_id, full_name, username, role, is_active, created_at`,
    [branchId, fullName, username, passwordHash, role]
  );
  return result.rows[0];
}