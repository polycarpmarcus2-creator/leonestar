import pool from '../config/db.js';

export async function syncDiscoveredDevices({ branchId, computerName, devices }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const device of devices) {
      await client.query(
        `INSERT INTO device_discoveries
           (branch_id, device_key, device_name, device_kind, driver_name, computer_name, is_default, last_seen_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
         ON CONFLICT (branch_id, device_key, device_kind) DO UPDATE SET
           device_name = EXCLUDED.device_name,
           driver_name = EXCLUDED.driver_name,
           computer_name = EXCLUDED.computer_name,
           is_default = EXCLUDED.is_default,
           last_seen_at = NOW()`,
        [branchId, device.key, device.name, device.kind, device.driverName || null, computerName || null, Boolean(device.isDefault)]
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function listDiscoveredDevices({ branchId = null, onlineWithinMinutes = 3 }) {
  const result = await pool.query(
    `SELECT discovery_id, branch_id, device_key, device_name, device_kind, driver_name,
            computer_name, is_default, last_seen_at,
            (last_seen_at >= NOW() - ($2::int * INTERVAL '1 minute')) AS is_online
     FROM device_discoveries
     WHERE ($1::int IS NULL OR branch_id = $1)
     ORDER BY branch_id, device_kind, device_name`,
    [branchId, onlineWithinMinutes]
  );
  return result.rows;
}
