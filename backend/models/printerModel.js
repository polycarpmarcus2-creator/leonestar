import pool from '../config/db.js';

export async function getPrinters({ branchId = null, includeInactive = false }) {
  const result = await pool.query(
    `SELECT p.printer_id, p.branch_id, p.name, p.printer_type, p.is_active,
            p.windows_printer_name, p.is_online, p.last_seen_at,
            p.service_id, s.name AS service_name, s.unit_price
     FROM printers p
     JOIN services s ON s.service_id = p.service_id
     WHERE ($1::int IS NULL OR p.branch_id = $1)
       AND ($2 = TRUE OR p.is_active = TRUE)
     ORDER BY p.printer_id`,
    [branchId, includeInactive]
  );
  return result.rows;
}

export async function findPrinterById(printerId) {
  const result = await pool.query(
    `SELECT printer_id, branch_id, name, printer_type, service_id, is_active, windows_printer_name, is_online
     FROM printers
     WHERE printer_id = $1`,
    [printerId]
  );
  return result.rows[0];
}

export async function createPrinter({ branchId, name, windowsPrinterName = name, printerType, serviceId }) {
  const result = await pool.query(
    `INSERT INTO printers (branch_id, name, printer_type, service_id, windows_printer_name)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING printer_id, branch_id, name, printer_type, service_id, is_active`,
    [branchId, name, printerType, serviceId, windowsPrinterName]
  );
  return result.rows[0];
}

export async function updatePrinter(printerId, { name, printerType, serviceId, isActive }) {
  const result = await pool.query(
    `UPDATE printers
     SET name = COALESCE($1, name),
         printer_type = COALESCE($2, printer_type),
         service_id = COALESCE($3, service_id),
         is_active = COALESCE($4, is_active)
     WHERE printer_id = $5
     RETURNING printer_id, branch_id, name, printer_type, service_id, is_active`,
    [name, printerType, serviceId, isActive, printerId]
  );
  return result.rows[0];
}
