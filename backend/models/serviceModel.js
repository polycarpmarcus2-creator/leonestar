import pool from '../config/db.js';

export async function getServices(includeInactive = false) {
  const result = await pool.query(
    `SELECT service_id, name, category, unit_price, is_active
     FROM services
     WHERE ($1 = TRUE OR is_active = TRUE)
     ORDER BY category, name`,
    [includeInactive]
  );
  return result.rows;
}

export async function findServiceById(serviceId) {
  const result = await pool.query(
    `SELECT service_id, name, category, unit_price, is_active
     FROM services
     WHERE service_id = $1`,
    [serviceId]
  );
  return result.rows[0];
}

export async function createService({ name, category, unitPrice }) {
  const result = await pool.query(
    `INSERT INTO services (name, category, unit_price)
     VALUES ($1, $2, $3)
     RETURNING service_id, name, category, unit_price, is_active`,
    [name, category, unitPrice]
  );
  return result.rows[0];
}

export async function updateService(serviceId, { name, category, unitPrice, isActive }) {
  const result = await pool.query(
    `UPDATE services
     SET name = COALESCE($1, name),
         category = COALESCE($2, category),
         unit_price = COALESCE($3, unit_price),
         is_active = COALESCE($4, is_active)
     WHERE service_id = $5
     RETURNING service_id, name, category, unit_price, is_active`,
    [name, category, unitPrice, isActive, serviceId]
  );
  return result.rows[0];
}