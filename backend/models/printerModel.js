import pool from '../config/db.js';

export async function getPrinters({ branchId = null, includeInactive = false }) {
  const result = await pool.query(
    `SELECT p.printer_id, p.branch_id, p.name, p.printer_type, p.is_active, p.is_receipt_default,
            p.windows_printer_name, p.physical_device_key, p.is_online, p.last_seen_at,
            p.service_id, s.name AS service_name, s.unit_price
     FROM printers p
     LEFT JOIN services s ON s.service_id = p.service_id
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

export async function createPrinter({ branchId, name, windowsPrinterName = name, physicalDeviceKey = windowsPrinterName, printerType, serviceId = null }) {
  const result = await pool.query(
    `INSERT INTO printers (branch_id, name, printer_type, service_id, windows_printer_name, physical_device_key, is_receipt_default)
     VALUES ($1, $2, $3, $4, $5, $6,
       CASE WHEN $7=TRUE THEN NOT EXISTS (
         SELECT 1 FROM printers WHERE branch_id=$1 AND printer_type='receipt' AND is_receipt_default=TRUE
       ) ELSE FALSE END)
     RETURNING printer_id, branch_id, name, printer_type, service_id, is_active, is_receipt_default`,
    [branchId, name, printerType, serviceId, windowsPrinterName, physicalDeviceKey, printerType === 'receipt']
  );
  return result.rows[0];
}

export async function setDefaultReceiptPrinter(printerId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(
      `SELECT branch_id FROM printers WHERE printer_id=$1 AND printer_type='receipt' AND is_active=TRUE FOR UPDATE`,
      [printerId]
    );
    if (!found.rows[0]) { await client.query('ROLLBACK'); return null; }
    const branchId = found.rows[0].branch_id;
    await client.query(
      `UPDATE printers SET is_receipt_default=FALSE WHERE branch_id=$1 AND printer_type='receipt'`, [branchId]
    );
    const updated = await client.query(
      `UPDATE printers SET is_receipt_default=TRUE WHERE printer_id=$1
       RETURNING printer_id, branch_id, name, is_receipt_default`, [printerId]
    );
    await client.query('COMMIT');
    return updated.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function updatePrinter(printerId, { name, printerType, serviceId, isActive, physicalDeviceKey }) {
  const result = await pool.query(
    `UPDATE printers
     SET name = COALESCE($1, name),
         printer_type = COALESCE($2, printer_type),
         service_id = CASE WHEN $2 = 'receipt' THEN NULL ELSE COALESCE($3, service_id) END,
         is_receipt_default = CASE WHEN $2 IS NOT NULL AND $2 <> 'receipt' THEN FALSE ELSE is_receipt_default END,
         is_active = COALESCE($4, is_active),
         physical_device_key = COALESCE($5, physical_device_key)
     WHERE printer_id = $6
     RETURNING printer_id, branch_id, name, printer_type, service_id, is_active`,
    [name, printerType, serviceId, isActive, physicalDeviceKey, printerId]
  );
  return result.rows[0];
}
