import pool from '../config/db.js';


const SALES_IN_RANGE = `
  s.created_at >= $1::date
  AND s.created_at < ($2::date + 1)
  AND ($3::int IS NULL OR s.branch_id = $3)
`;

export async function getTotals(from, to, branchId) {
  const result = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE s.status = 'completed')::int AS sales_count,
            COALESCE(SUM(s.total_amount) FILTER (WHERE s.status = 'completed'), 0) AS revenue,
            COUNT(*) FILTER (WHERE s.status = 'voided')::int AS voided_count,
            COALESCE(SUM(s.total_amount) FILTER (WHERE s.status = 'voided'), 0) AS voided_amount
     FROM sales s
     WHERE ${SALES_IN_RANGE}`,
    [from, to, branchId]
  );
  return result.rows[0];
}

export async function getByPaymentMethod(from, to, branchId) {
  const result = await pool.query(
    `SELECT p.method, COUNT(*)::int AS payments_count, SUM(p.amount) AS total
     FROM payments p
     JOIN sales s ON s.sale_id = p.sale_id
     WHERE s.status = 'completed' AND ${SALES_IN_RANGE}
     GROUP BY p.method
     ORDER BY p.method`,
    [from, to, branchId]
  );
  return result.rows;
}

export async function getByCategory(from, to, branchId) {
  const result = await pool.query(
    `SELECT sv.category, SUM(si.quantity)::int AS quantity, SUM(si.subtotal) AS revenue
     FROM sale_items si
     JOIN sales s ON s.sale_id = si.sale_id
     JOIN services sv ON sv.service_id = si.service_id
     WHERE s.status = 'completed' AND ${SALES_IN_RANGE}
     GROUP BY sv.category
     ORDER BY SUM(si.subtotal) DESC`,
    [from, to, branchId]
  );
  return result.rows;
}

export async function getByAttendant(from, to, branchId) {
  const result = await pool.query(
    `SELECT u.user_id, u.full_name, COUNT(*)::int AS sales_count, SUM(s.total_amount) AS revenue
     FROM sales s
     JOIN users u ON u.user_id = s.user_id
     WHERE s.status = 'completed' AND ${SALES_IN_RANGE}
     GROUP BY u.user_id, u.full_name
     ORDER BY SUM(s.total_amount) DESC`,
    [from, to, branchId]
  );
  return result.rows;
}

export async function getByDay(from, to, branchId) {
  const result = await pool.query(
    `SELECT s.created_at::date::text AS day, COUNT(*)::int AS sales_count,
            SUM(s.total_amount) AS revenue
     FROM sales s
     WHERE s.status = 'completed' AND ${SALES_IN_RANGE}
     GROUP BY s.created_at::date
     ORDER BY s.created_at::date`,
    [from, to, branchId]
  );
  return result.rows;
}

export async function getTopServices(from, to, branchId) {
  const result = await pool.query(
    `SELECT sv.name, SUM(si.quantity)::int AS quantity, SUM(si.subtotal) AS revenue
     FROM sale_items si
     JOIN sales s ON s.sale_id = si.sale_id
     JOIN services sv ON sv.service_id = si.service_id
     WHERE s.status = 'completed' AND ${SALES_IN_RANGE}
     GROUP BY sv.service_id, sv.name
     ORDER BY SUM(si.subtotal) DESC
     LIMIT 10`,
    [from, to, branchId]
  );
  return result.rows;
}


export async function getPrinterPages(from, to, branchId) {
  const result = await pool.query(
    `SELECT p.printer_id, p.name AS printer_name,
            COALESCE(SUM(pj.page_count) FILTER (WHERE pj.status = 'billed'), 0)::int AS pages_billed,
            COALESCE(SUM(pj.page_count) FILTER (WHERE pj.status = 'spoiled'), 0)::int AS pages_spoiled,
            COALESCE(SUM(pj.page_count) FILTER (WHERE pj.status = 'unbilled'), 0)::int AS pages_unbilled
     FROM printers p
     LEFT JOIN print_jobs pj
            ON pj.printer_id = p.printer_id
           AND pj.detected_at >= $1::date
           AND pj.detected_at < ($2::date + 1)
     WHERE ($3::int IS NULL OR p.branch_id = $3)
     GROUP BY p.printer_id, p.name
     ORDER BY p.printer_id`,
    [from, to, branchId]
  );
  return result.rows;
}

export async function getMyDayTotals(userId, date) {
  const result = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE s.status = 'completed')::int AS sales_count,
            COALESCE(SUM(s.total_amount) FILTER (WHERE s.status = 'completed'), 0) AS revenue,
            COUNT(*) FILTER (WHERE s.status = 'voided')::int AS voided_count,
            COALESCE(SUM(s.total_amount) FILTER (WHERE s.status = 'voided'), 0) AS voided_amount
     FROM sales s
     WHERE s.user_id = $1
       AND s.created_at >= $2::date
       AND s.created_at < ($2::date + 1)`,
    [userId, date]
  );
  return result.rows[0];
}

export async function getMyDayByMethod(userId, date) {
  const result = await pool.query(
    `SELECT p.method, COUNT(*)::int AS payments_count, SUM(p.amount) AS total
     FROM payments p
     JOIN sales s ON s.sale_id = p.sale_id
     WHERE s.status = 'completed'
       AND s.user_id = $1
       AND s.created_at >= $2::date
       AND s.created_at < ($2::date + 1)
     GROUP BY p.method
     ORDER BY p.method`,
    [userId, date]
  );
  return result.rows;
}