export async function findOpenShift(db, userId, branchId, { lock = false } = {}) {
  const result = await db.query(
    `SELECT shift_id, branch_id, opened_by, opened_at, opening_cash
     FROM cash_shifts
     WHERE opened_by = $1 AND branch_id = $2 AND status = 'open'
     ${lock ? 'FOR UPDATE' : ''}`,
    [userId, branchId]
  );
  return result.rows[0] || null;
}

export async function createShift(db, { branchId, userId, openingCash }) {
  const result = await db.query(
    `INSERT INTO cash_shifts (branch_id, opened_by, opening_cash)
     VALUES ($1, $2, $3)
     RETURNING shift_id, branch_id, opened_by, opened_at, opening_cash, status`,
    [branchId, userId, openingCash]
  );
  return result.rows[0];
}

export async function getShiftForUser(db, shiftId, userId, isAdmin, { lock = false } = {}) {
  const result = await db.query(
    `SELECT sh.shift_id, sh.branch_id, b.name AS branch_name,
            sh.opened_by, opener.full_name AS opened_by_name, sh.opened_at,
            sh.opening_cash, sh.status, sh.closed_by,
            closer.full_name AS closed_by_name, sh.closed_at,
            sh.declared_cash, sh.declared_mpesa,
            sh.expected_cash, sh.expected_mpesa,
            sh.variance_cash, sh.variance_mpesa, sh.closing_note
     FROM cash_shifts sh
     JOIN branches b ON b.branch_id = sh.branch_id
     JOIN users opener ON opener.user_id = sh.opened_by
     LEFT JOIN users closer ON closer.user_id = sh.closed_by
     WHERE sh.shift_id = $1 AND ($2::boolean OR sh.opened_by = $3)
     ${lock ? 'FOR UPDATE OF sh' : ''}`,
    [shiftId, isAdmin, userId]
  );
  return result.rows[0] || null;
}

export async function getShiftTotals(db, shiftId) {
  const result = await db.query(
    `SELECT COUNT(DISTINCT s.sale_id)::int AS sales_count,
            COALESCE(SUM(p.amount) FILTER (WHERE p.method = 'cash'), 0)::numeric(10,2) AS cash_sales,
            COALESCE(SUM(p.amount) FILTER (WHERE p.method = 'mpesa'), 0)::numeric(10,2) AS mpesa_sales
     FROM sales s
     LEFT JOIN payments p ON p.sale_id = s.sale_id
     WHERE s.shift_id = $1 AND s.status = 'completed'`,
    [shiftId]
  );
  return result.rows[0];
}

export async function closeShift(db, {
  shiftId, userId, declaredCash, declaredMpesa, expectedCash, expectedMpesa, closingNote,
}) {
  const result = await db.query(
    `UPDATE cash_shifts
     SET status = 'closed', closed_by = $2, closed_at = NOW(),
         declared_cash = $3, declared_mpesa = $4,
         expected_cash = $5, expected_mpesa = $6,
         variance_cash = $3 - $5, variance_mpesa = $4 - $6,
         closing_note = $7
     WHERE shift_id = $1 AND status = 'open'
     RETURNING shift_id, branch_id, opened_by, opened_at, opening_cash,
               status, closed_by, closed_at, declared_cash, declared_mpesa,
               expected_cash, expected_mpesa, variance_cash, variance_mpesa, closing_note`,
    [shiftId, userId, declaredCash, declaredMpesa, expectedCash, expectedMpesa, closingNote]
  );
  return result.rows[0] || null;
}

