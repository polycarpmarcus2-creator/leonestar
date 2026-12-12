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

export async function findUserWithHashById(userId) {
  const result = await pool.query(
    `SELECT user_id, password_hash, is_active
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

export async function listUsers({ includeInactive = true }) {
  const result = await pool.query(
    `SELECT u.user_id, u.branch_id, b.name AS branch_name, u.full_name,
            u.username, u.role, u.is_active, u.created_at
     FROM users u
     LEFT JOIN branches b ON b.branch_id = u.branch_id
     WHERE ($1 = TRUE OR u.is_active = TRUE)
     ORDER BY u.is_active DESC, u.role, u.full_name`,
    [includeInactive]
  );
  return result.rows;
}

export async function updateUser(userId, { fullName, role, branchId, isActive }) {
  const result = await pool.query(
    `UPDATE users
     SET full_name = $1,
         role = $2,
         branch_id = $3,
         is_active = $4
     WHERE user_id = $5
     RETURNING user_id, branch_id, full_name, username, role, is_active, created_at`,
    [fullName, role, branchId, isActive, userId]
  );
  return result.rows[0];
}

export async function updatePasswordHash(userId, passwordHash) {
  await pool.query(
    'UPDATE users SET password_hash = $1 WHERE user_id = $2',
    [passwordHash, userId]
  );
}

// Active admins other than the given user
export async function countOtherActiveAdmins(userId) {
  const result = await pool.query(
    `SELECT COUNT(*)::int AS count
     FROM users
     WHERE role = 'admin' AND is_active = TRUE AND user_id <> $1`,
    [userId]
  );
  return result.rows[0].count;
}