import pool from '../config/db.js';

export async function syncDiscoveredDevices({ branchId, computerName, devices }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const device of devices) {
      await client.query(
        `INSERT INTO device_discoveries
           (branch_id, device_key, device_name, device_kind, driver_name, connection_type, network_address, port_name,
            computer_name, is_default, printer_status, work_offline, detected_error_state, queued_job_count, queued_page_count, last_seen_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())
         ON CONFLICT (branch_id, device_key, device_kind) DO UPDATE SET
           device_name = EXCLUDED.device_name,
           driver_name = EXCLUDED.driver_name,
           connection_type = EXCLUDED.connection_type,
           network_address = EXCLUDED.network_address,
           port_name = EXCLUDED.port_name,
           computer_name = EXCLUDED.computer_name,
           is_default = EXCLUDED.is_default,
           printer_status = EXCLUDED.printer_status,
           work_offline = EXCLUDED.work_offline,
           detected_error_state = EXCLUDED.detected_error_state,
           queued_job_count = EXCLUDED.queued_job_count,
           queued_page_count = EXCLUDED.queued_page_count,
           last_seen_at = NOW()`,
        [branchId, device.key, device.name, device.kind, device.driverName || null,
          device.connectionType || null, device.networkAddress || null, device.portName || null,
          computerName || null, Boolean(device.isDefault), device.printerStatus || null, device.workOffline, device.detectedErrorState,
          device.queuedJobCount || 0, device.queuedPageCount || 0]
      );
      if (device.kind === 'printer') {
        const isOnline = device.printerStatus === 7 || device.detectedErrorState === 9
          ? false
          : device.workOffline === false && [3, 4, 5].includes(device.printerStatus)
            ? true
            : null;
        await client.query(
          `UPDATE printers
           SET windows_printer_name=$1, is_online=$2, last_seen_at=NOW()
           WHERE branch_id=$3 AND (LOWER(name)=LOWER($1) OR LOWER(COALESCE(windows_printer_name,''))=LOWER($1))`,
          [device.name, isOnline, branchId]
        );
      }
    }
    await client.query('UPDATE branches SET watcher_last_seen_at=NOW() WHERE branch_id=$1', [branchId]);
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
    `SELECT discovery_id, branch_id, device_key, device_name, device_kind, driver_name, connection_type, network_address, port_name,
            computer_name, is_default, printer_status, work_offline, detected_error_state,
            queued_job_count, queued_page_count, last_seen_at,
            CASE
              WHEN last_seen_at < NOW() - ($2::int * INTERVAL '1 minute') THEN FALSE
              WHEN device_kind <> 'printer' THEN NULL
              WHEN printer_status = 7 OR detected_error_state = 9 THEN FALSE
              WHEN work_offline IS FALSE AND printer_status IN (3, 4, 5) THEN TRUE
              ELSE NULL
            END AS is_online
     FROM device_discoveries
     WHERE ($1::int IS NULL OR branch_id = $1)
     ORDER BY branch_id, device_kind, device_name`,
    [branchId, onlineWithinMinutes]
  );
  return result.rows;
}
