import 'dotenv/config';
import pool from '../config/db.js';

async function migrate() {
  await pool.query(`
    ALTER TABLE services
    ADD COLUMN IF NOT EXISTS price_by_printer BOOLEAN NOT NULL DEFAULT FALSE
  `);

  await pool.query(`
    ALTER TABLE sale_items
    ADD COLUMN IF NOT EXISTS printer_id INT REFERENCES printers(printer_id)
  `);

  console.log('Migration done');

  const services = await pool.query(
    'SELECT service_id, name, category, unit_price, price_by_printer FROM services ORDER BY service_id'
  );
  console.table(services.rows);

  const printers = await pool.query(
    'SELECT printer_id, name, printer_type, service_id FROM printers ORDER BY printer_id'
  );
  console.table(printers.rows);

  await pool.end();
}

migrate().catch((error) => {
  console.error('Migration failed:', error.message);
  process.exit(1);
});