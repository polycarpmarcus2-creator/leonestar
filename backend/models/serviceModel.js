import pool from '../config/db.js';

export async function getServices(includeInactive = false) {
  const result = await pool.query(
    `SELECT service_id, name, category, unit_price, is_active, price_by_printer
     FROM services
     WHERE ($1 = TRUE OR is_active = TRUE)
     ORDER BY category, name`,
    [includeInactive]
  );
  return result.rows;
}

export async function findServiceById(serviceId) {
  const result = await pool.query(
    `SELECT service_id, name, category, unit_price, is_active, price_by_printer
     FROM services
     WHERE service_id = $1`,
    [serviceId]
  );
  return result.rows[0];
}

export async function createService({ name, category, unitPrice, priceByPrinter }) {
  const result = await pool.query(
    `INSERT INTO services (name, category, unit_price, price_by_printer)
     VALUES ($1, $2, $3, $4)
     RETURNING service_id, name, category, unit_price, is_active, price_by_printer`,
    [name, category, unitPrice, priceByPrinter]
  );
  return result.rows[0];
}

export async function updateService(
  serviceId,
  { name, category, unitPrice, isActive, priceByPrinter }
) {
  const result = await pool.query(
    `UPDATE services
     SET name = COALESCE($1, name),
         category = COALESCE($2, category),
         unit_price = COALESCE($3, unit_price),
         is_active = COALESCE($4, is_active),
         price_by_printer = COALESCE($5, price_by_printer)
     WHERE service_id = $6
     RETURNING service_id, name, category, unit_price, is_active, price_by_printer`,
    [name, category, unitPrice, isActive, priceByPrinter, serviceId]
  );
  return result.rows[0];
}

export async function deleteService(serviceId) {
  const result = await pool.query(
    `DELETE FROM services s
     WHERE s.service_id=$1
       AND NOT EXISTS (SELECT 1 FROM printers p WHERE p.service_id=s.service_id)
       AND NOT EXISTS (SELECT 1 FROM sale_items si WHERE si.service_id=s.service_id)
       AND NOT EXISTS (SELECT 1 FROM print_dispatches d WHERE d.service_id=s.service_id)
     RETURNING service_id`, [serviceId]
  );
  return result.rows[0];
}
