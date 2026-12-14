import pool from '../config/db.js';

export async function createDispatch(data) {
  await pool.query("DELETE FROM print_dispatches WHERE status='quoted' AND created_at < NOW() - INTERVAL '30 minutes'");
  const result = await pool.query(
    `INSERT INTO print_dispatches
       (branch_id, printer_id, service_id, created_by, original_name, mime_type, page_count,
        copies, page_range, paper_size, unit_price, total_amount, document_data, dispatch_type, sale_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     RETURNING dispatch_id, branch_id, printer_id, original_name, page_count, copies,
               page_range, paper_size, unit_price, total_amount, status, created_at`,
    [data.branchId, data.printerId, data.serviceId, data.userId, data.name, data.mimeType,
      data.pageCount, data.copies, data.pageRange, data.paperSize || 'A4', data.unitPrice, data.totalAmount, data.buffer,
      data.dispatchType || 'document', data.saleId || null]
  );
  return result.rows[0];
}

export async function enqueueDispatch(dispatchId, userId, branchId) {
  const result = await pool.query(
    `UPDATE print_dispatches SET status='queued'
     WHERE dispatch_id=$1 AND created_by=$2 AND branch_id=$3 AND status='quoted' AND sale_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM printers p WHERE p.printer_id=print_dispatches.printer_id
                   AND p.is_active=TRUE AND p.is_online IS DISTINCT FROM FALSE)
     RETURNING dispatch_id, status`, [dispatchId, userId, branchId]
  );
  return result.rows[0];
}

export async function claimDispatch(branchId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const selected = await client.query(
      `SELECT d.dispatch_id, d.original_name, d.page_count, d.copies, d.page_range, d.paper_size,
              d.document_data, d.dispatch_type, p.printer_type, d.service_id
       FROM print_dispatches d JOIN printers p ON p.printer_id = d.printer_id
       WHERE d.branch_id = $1 AND d.status = 'queued'
       ORDER BY d.created_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED`, [branchId]
    );
    const queued = selected.rows[0];
    if (!queued) { await client.query('COMMIT'); return null; }
    const candidateResult = await client.query(
      `SELECT p.printer_id, COALESCE(p.windows_printer_name,p.name) AS printer_name,
              p.printer_type, p.physical_device_key
       FROM printers p
       LEFT JOIN device_discoveries current_queue
         ON current_queue.branch_id=p.branch_id AND current_queue.device_kind='printer'
        AND LOWER(current_queue.device_name)=LOWER(COALESCE(p.windows_printer_name,p.name))
       LEFT JOIN LATERAL (
         SELECT SUM(COALESCE(dd.queued_job_count,0)) AS active_jobs,
                SUM(COALESCE(dd.queued_page_count,0)) AS waiting_pages
         FROM printers sibling
         LEFT JOIN device_discoveries dd
           ON dd.branch_id=sibling.branch_id AND dd.device_kind='printer'
          AND LOWER(dd.device_name)=LOWER(COALESCE(sibling.windows_printer_name,sibling.name))
         WHERE sibling.branch_id=p.branch_id
           AND sibling.physical_device_key=p.physical_device_key
           AND sibling.is_active=TRUE
       ) workload ON TRUE
       WHERE p.branch_id=$1 AND p.printer_type=$2 AND p.service_id=$3
         AND p.is_active=TRUE AND p.is_online IS DISTINCT FROM FALSE
       ORDER BY COALESCE(workload.waiting_pages,0), COALESCE(workload.active_jobs,0),
                COALESCE(current_queue.queued_page_count,0), p.printer_id
       LIMIT 1`, [branchId, queued.printer_type, queued.service_id]
    );
    const printer = candidateResult.rows[0];
    if (!printer) { await client.query('COMMIT'); return null; }
    const job = { ...queued, ...printer };
    await client.query(
      "UPDATE print_dispatches SET status='printing', printer_id=$2 WHERE dispatch_id=$1",
      [job.dispatch_id, printer.printer_id]
    );
    await client.query('COMMIT');
    return { ...job, document_data: job.document_data?.toString('base64') };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function getDispatchForEvent(dispatchId) {
  const result = await pool.query(
    'SELECT dispatch_id, original_name, dispatch_type, sale_id FROM print_dispatches WHERE dispatch_id=$1', [dispatchId]
  );
  return result.rows[0];
}

export async function completeReceiptDispatch(dispatchId, windowsJobId, printerId) {
  const result = await pool.query(
    `UPDATE print_dispatches SET status='completed', completed_at=NOW(), windows_job_id=$2,
         document_data=NULL
     WHERE dispatch_id=$1 AND printer_id=$3 AND dispatch_type='receipt' AND status IN ('printing','submitted')
     RETURNING sale_id`, [dispatchId, windowsJobId, printerId]
  );
  if (result.rows[0]?.sale_id) {
    await pool.query('UPDATE sales SET receipt_printed=TRUE WHERE sale_id=$1', [result.rows[0].sale_id]);
  }
  return result.rows[0];
}

export async function finishDispatch(dispatchId, { ok, reason }) {
  const result = await pool.query(
    `UPDATE print_dispatches
     SET status = CASE WHEN $2 THEN 'submitted' ELSE 'failed' END,
         failure_reason = CASE WHEN $2 THEN NULL ELSE $3 END,
         submitted_at = CASE WHEN $2 THEN NOW() ELSE submitted_at END,
         document_data = CASE WHEN $2 THEN NULL ELSE document_data END
     WHERE dispatch_id = $1 AND status = 'printing'
     RETURNING dispatch_id, status`,
    [dispatchId, ok, reason || null]
  );
  if (result.rows[0]) return result.rows[0];
  const current = await pool.query('SELECT dispatch_id,status FROM print_dispatches WHERE dispatch_id=$1', [dispatchId]);
  return current.rows[0];
}

export async function matchSpoolerDispatch(dispatchId, printJobId, windowsJobId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE print_dispatches
       SET status='completed', completed_at=NOW(), print_job_id=$2, windows_job_id=$3,
           document_data=NULL
       WHERE dispatch_id=$1 AND status IN ('printing','submitted')
       RETURNING sale_id,copies,service_id,printer_id`,
      [dispatchId, printJobId, windowsJobId]
    );
    const dispatch = result.rows[0] || (await client.query(
      'SELECT sale_id,copies,service_id,printer_id FROM print_dispatches WHERE dispatch_id=$1', [dispatchId]
    )).rows[0];
    if (!dispatch) {
      await client.query('COMMIT');
      return { rowCount: 0 };
    }
    await client.query(
      `UPDATE print_jobs SET copies=$1,
         status=CASE WHEN $2::int IS NOT NULL THEN 'billed' ELSE status END
       WHERE job_id=$3`, [dispatch.copies, dispatch.sale_id, printJobId]
    );
    if (dispatch.sale_id) {
      await client.query(
        `UPDATE sale_items SET print_job_id=$1, printer_id=$4
         WHERE item_id=(
           SELECT item_id FROM sale_items
           WHERE sale_id=$2 AND service_id=$3 AND print_job_id IS NULL
           ORDER BY item_id LIMIT 1
         )`, [printJobId, dispatch.sale_id, dispatch.service_id, dispatch.printer_id]
      );
    }
    await client.query('COMMIT');
    return { rowCount: result.rowCount };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
