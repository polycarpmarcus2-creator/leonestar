import pool from '../config/db.js';


export async function logAction(
  { userId, actionType, targetTable, targetId, details },
  db = pool
) {
  await db.query(
    `INSERT INTO audit_logs (user_id, action_type, target_table, target_id, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, actionType, targetTable, targetId, details]
  );
}

export async function getAuditLogs({ actionType, userId, from, to, limit, offset }) {
  const result = await pool.query(
    `SELECT a.log_id, a.user_id, u.full_name AS user_name, a.action_type,
            a.target_table, a.target_id, a.details, a.created_at
     FROM audit_logs a
     LEFT JOIN users u ON u.user_id = a.user_id
     WHERE ($1::text IS NULL OR a.action_type = $1)
       AND ($2::int IS NULL OR a.user_id = $2)
       AND ($3::date IS NULL OR a.created_at::date >= $3::date)
       AND ($4::date IS NULL OR a.created_at::date <= $4::date)
     ORDER BY a.log_id DESC
     LIMIT $5 OFFSET $6`,
    [actionType, userId, from, to, limit, offset]
  );
  return result.rows;
}