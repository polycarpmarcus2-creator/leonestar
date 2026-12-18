import pool from '../config/db.js';

export async function getServicesByIds(db, serviceIds) {
  const result = await db.query(
    `SELECT service_id, name, unit_price, is_active, price_by_printer
     FROM services
     WHERE service_id = ANY($1::int[])`,
    [serviceIds]
  );
  return result.rows;
}

// Each printer with the price per page of its linked service
export async function getPrintersByIds(db, printerIds) {
  const result = await db.query(
    `SELECT p.printer_id, p.name, p.branch_id, p.is_active, p.service_id, s.unit_price
     FROM printers p
     JOIN services s ON s.service_id = p.service_id
     WHERE p.printer_id = ANY($1::int[])`,
    [printerIds]
  );
  return result.rows;
}

export async function lockPrintJobs(db, jobIds) {
  const result = await db.query(
    `SELECT pj.job_id, pj.printer_id, pj.document_name, pj.page_count, pj.status,
            p.branch_id, p.service_id, s.name AS service_name,
            COALESCE(d.unit_price, s.unit_price) AS unit_price,
            COALESCE(d.total_amount, pj.page_count * COALESCE(pj.copies, 1) * s.unit_price) AS total_amount,
            COALESCE(d.page_count * d.copies, pj.page_count * COALESCE(pj.copies, 1)) AS billable_pages,
            COALESCE(d.copies, pj.copies, 1) AS copies
     FROM print_jobs pj
     JOIN printers p ON p.printer_id = pj.printer_id
     JOIN services s ON s.service_id = p.service_id
     LEFT JOIN print_dispatches d ON d.dispatch_id = pj.print_dispatch_id
     WHERE pj.job_id = ANY($1::int[])
     FOR UPDATE OF pj`,
    [jobIds]
  );
  return result.rows;
}

export async function insertSale(db, { branchId, userId, shiftId, totalAmount, customerPhone = null }) {
  const result = await db.query(
    `INSERT INTO sales (branch_id, user_id, shift_id, total_amount, customer_phone)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING sale_id`,
    [branchId, userId, shiftId, totalAmount, customerPhone]
  );
  return result.rows[0];
}

export async function insertSaleItem(
  db,
  { saleId, serviceId, printJobId, printerId, quantity, unitPrice, subtotal }
) {
  await db.query(
    `INSERT INTO sale_items
       (sale_id, service_id, print_job_id, printer_id, quantity, unit_price, subtotal)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [saleId, serviceId, printJobId, printerId, quantity, unitPrice, subtotal]
  );
}

export async function insertPayment(db, { saleId, method, amount, mpesaCode, cashReceived = null, changeDue = null }) {
  await db.query(
    `INSERT INTO payments (sale_id, method, amount, mpesa_code, cash_received, change_due)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [saleId, method, amount, mpesaCode, cashReceived, changeDue]
  );
}

export async function markJobsBilled(db, jobIds) {
  const result = await db.query(
    `UPDATE print_jobs
     SET status = 'billed'
     WHERE job_id = ANY($1::int[]) AND status = 'unbilled'`,
    [jobIds]
  );
  return result.rowCount;
}

export async function getSales({ branchId = null, date = null, userId = null }) {
  const result = await pool.query(
    `SELECT s.sale_id, s.branch_id, s.shift_id, s.user_id, u.full_name AS attendant,
            s.total_amount, s.status, s.receipt_printed, s.created_at,
            (SELECT string_agg(DISTINCT method, ', ')
             FROM payments
             WHERE sale_id = s.sale_id) AS payment_methods
     FROM sales s
     JOIN users u ON u.user_id = s.user_id
     WHERE ($1::int IS NULL OR s.branch_id = $1)
       AND ($2::date IS NULL OR s.created_at::date = $2::date)
       AND ($3::int IS NULL OR s.user_id = $3)
     ORDER BY s.created_at DESC
     LIMIT 100`,
    [branchId, date, userId]
  );
  return result.rows;
}

export async function getSaleDetails(saleId) {
  const saleResult = await pool.query(
    `SELECT s.sale_id, s.branch_id, b.name AS branch_name, s.shift_id, s.user_id, s.customer_phone,
            u.full_name AS attendant, s.total_amount, s.status,
            s.receipt_printed, s.created_at
     FROM sales s
     JOIN users u ON u.user_id = s.user_id
     JOIN branches b ON b.branch_id = s.branch_id
     WHERE s.sale_id = $1`,
    [saleId]
  );

  const sale = saleResult.rows[0];

  if (!sale) {
    return null;
  }

  const itemsResult = await pool.query(
    `SELECT si.item_id, si.service_id, sv.name AS service_name, si.print_job_id,
            pj.document_name, si.printer_id, pr.name AS printer_name,
            si.quantity, si.unit_price, si.subtotal
     FROM sale_items si
     JOIN services sv ON sv.service_id = si.service_id
     LEFT JOIN print_jobs pj ON pj.job_id = si.print_job_id
     LEFT JOIN printers pr ON pr.printer_id = si.printer_id
     WHERE si.sale_id = $1
     ORDER BY si.item_id`,
    [saleId]
  );

  const paymentsResult = await pool.query(
    `SELECT payment_id, method, amount, mpesa_code, cash_received, change_due, created_at
     FROM payments
     WHERE sale_id = $1
     ORDER BY payment_id`,
    [saleId]
  );

  return {
    sale,
    items: itemsResult.rows,
    payments: paymentsResult.rows,
  };
}

export async function markSaleVoided(db, saleId) {
  const result = await db.query(
    `UPDATE sales
     SET status = 'voided'
     WHERE sale_id = $1 AND status = 'completed'
     RETURNING sale_id, branch_id, total_amount, status`,
    [saleId]
  );
  return result.rows[0];
}

export async function releasePrintJobs(db, saleId) {
  const released = await db.query(
    `UPDATE print_jobs
     SET status = 'unbilled'
     WHERE job_id IN (
       SELECT print_job_id FROM sale_items
       WHERE sale_id = $1 AND print_job_id IS NOT NULL
     )
     RETURNING job_id`,
    [saleId]
  );

  await db.query(
    `UPDATE sale_items
     SET print_job_id = NULL
     WHERE sale_id = $1`,
    [saleId]
  );

  return released.rows.map((row) => row.job_id);
}
