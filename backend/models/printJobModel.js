import pool from '../config/db.js';

export async function findPrinterByBranchAndName(branchId, printerName) {
  const result = await pool.query(
    `SELECT printer_id, branch_id, name, printer_type, is_active
     FROM printers
     WHERE branch_id = $1 AND (name = $2 OR windows_printer_name = $2)`,
    [branchId, printerName]
  );
  return result.rows[0];
}


export async function insertPrintJob({
  printerId,
  windowsJobId,
  documentName,
  clientPc,
  pageCount,
  printedAt,
  dispatchId = null,
}) {
  const result = await pool.query(
    `INSERT INTO print_jobs
       (printer_id, windows_job_id, document_name, client_pc, page_count, printed_at, print_dispatch_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (printer_id, windows_job_id, printed_at) DO NOTHING
     RETURNING job_id, printer_id, windows_job_id, document_name, client_pc,
               page_count, status, printed_at, detected_at, print_dispatch_id`,
    [printerId, windowsJobId, documentName, clientPc, pageCount, printedAt, dispatchId]
  );
  return result.rows[0];
}

export async function findPrintJobByDispatch(dispatchId) {
  const result = await pool.query('SELECT job_id FROM print_jobs WHERE print_dispatch_id=$1', [dispatchId]);
  return result.rows[0];
}

export async function getPrintJobs({ branchId = null, status = 'unbilled' }) {
  const result = await pool.query(
    `SELECT pj.job_id, pj.printer_id, p.name AS printer_name, p.printer_type,
            pj.windows_job_id, pj.document_name, pj.client_pc, pj.page_count,
            pj.status, pj.printed_at, pj.detected_at, COALESCE(d.unit_price, s.unit_price) AS unit_price,
            COALESCE(d.total_amount, (pj.page_count * COALESCE(pj.copies, 1) * s.unit_price)) AS amount,
            COALESCE(d.copies, pj.copies, 1) AS copies
     FROM print_jobs pj
     JOIN printers p ON p.printer_id = pj.printer_id
     JOIN services s ON s.service_id = p.service_id
     LEFT JOIN print_dispatches d ON d.dispatch_id = pj.print_dispatch_id
     WHERE ($1::int IS NULL OR p.branch_id = $1)
       AND ($2::text = 'all' OR pj.status = $2)
     ORDER BY COALESCE(pj.printed_at, pj.detected_at) DESC
     LIMIT 200`,
    [branchId, status]
  );
  return result.rows;
}

export async function findPrintJobWithBranch(jobId) {
  const result = await pool.query(
    `SELECT pj.job_id, pj.document_name, pj.status, p.branch_id
     FROM print_jobs pj
     JOIN printers p ON p.printer_id = pj.printer_id
     WHERE pj.job_id = $1`,
    [jobId]
  );
  return result.rows[0];
}


export async function markSpoiled(jobId) {
  const result = await pool.query(
    `UPDATE print_jobs
     SET status = 'spoiled'
     WHERE job_id = $1 AND status = 'unbilled'
     RETURNING job_id, document_name, page_count, status`,
    [jobId]
  );
  return result.rows[0];
}
