-- Run in the Neon SQL Editor for the same database used by the backend.
-- Safe to rerun: columns and tables use IF NOT EXISTS; named constraints are
-- dropped before being recreated.

BEGIN;

CREATE TABLE IF NOT EXISTS device_discoveries (
  discovery_id BIGSERIAL PRIMARY KEY,
  branch_id INTEGER NOT NULL REFERENCES branches(branch_id) ON DELETE CASCADE,
  device_key VARCHAR(255) NOT NULL,
  device_name VARCHAR(255) NOT NULL,
  device_kind VARCHAR(20) NOT NULL CHECK (device_kind IN ('printer', 'scanner')),
  driver_name VARCHAR(255),
  computer_name VARCHAR(255),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  printer_status SMALLINT,
  work_offline BOOLEAN,
  detected_error_state SMALLINT,
  UNIQUE (branch_id, device_key, device_kind)
);

ALTER TABLE device_discoveries
  ADD COLUMN IF NOT EXISTS printer_status SMALLINT,
  ADD COLUMN IF NOT EXISTS work_offline BOOLEAN,
  ADD COLUMN IF NOT EXISTS detected_error_state SMALLINT,
  ADD COLUMN IF NOT EXISTS queued_job_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS queued_page_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_device_discoveries_branch_seen
  ON device_discoveries (branch_id, last_seen_at DESC);

ALTER TABLE printers
  ADD COLUMN IF NOT EXISTS windows_printer_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS is_online BOOLEAN,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_receipt_default BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS physical_device_key VARCHAR(120);

UPDATE printers
SET physical_device_key = COALESCE(NULLIF(BTRIM(windows_printer_name), ''), name)
WHERE physical_device_key IS NULL OR BTRIM(physical_device_key) = '';

ALTER TABLE printers ALTER COLUMN physical_device_key SET NOT NULL;

ALTER TABLE branches
  ADD COLUMN IF NOT EXISTS watcher_last_seen_at TIMESTAMPTZ;

ALTER TABLE print_jobs
  ADD COLUMN IF NOT EXISTS copies INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS print_dispatch_id BIGINT;

CREATE TABLE IF NOT EXISTS print_dispatches (
  dispatch_id BIGSERIAL PRIMARY KEY,
  branch_id INTEGER NOT NULL REFERENCES branches(branch_id),
  printer_id INTEGER NOT NULL REFERENCES printers(printer_id),
  service_id INTEGER REFERENCES services(service_id),
  created_by INTEGER NOT NULL REFERENCES users(user_id),
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  page_count INTEGER NOT NULL CHECK (page_count > 0),
  copies INTEGER NOT NULL CHECK (copies BETWEEN 1 AND 50),
  page_range VARCHAR(100),
  unit_price NUMERIC(10,2) NOT NULL CHECK (unit_price >= 0),
  total_amount NUMERIC(10,2) NOT NULL CHECK (total_amount >= 0),
  status VARCHAR(20) NOT NULL DEFAULT 'quoted'
    CHECK (status IN ('quoted', 'queued', 'printing', 'submitted', 'completed', 'failed')),
  document_data BYTEA,
  failure_reason TEXT,
  windows_job_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  print_job_id INTEGER REFERENCES print_jobs(job_id),
  dispatch_type VARCHAR(20) NOT NULL DEFAULT 'document'
    CHECK (dispatch_type IN ('document', 'receipt')),
  sale_id INTEGER REFERENCES sales(sale_id)
);

ALTER TABLE print_dispatches ALTER COLUMN service_id DROP NOT NULL;
ALTER TABLE print_dispatches
  ADD COLUMN IF NOT EXISTS dispatch_type VARCHAR(20) NOT NULL DEFAULT 'document',
  ADD COLUMN IF NOT EXISTS sale_id INTEGER;

ALTER TABLE printers ALTER COLUMN service_id DROP NOT NULL;
ALTER TABLE printers DROP CONSTRAINT IF EXISTS printers_printer_type_check;
ALTER TABLE printers ADD CONSTRAINT printers_printer_type_check
  CHECK (printer_type IN ('bw', 'color', 'receipt'));

ALTER TABLE print_jobs DROP CONSTRAINT IF EXISTS print_jobs_dispatch_fk;
ALTER TABLE print_jobs ADD CONSTRAINT print_jobs_dispatch_fk
  FOREIGN KEY (print_dispatch_id) REFERENCES print_dispatches(dispatch_id)
  ON DELETE SET NULL;

ALTER TABLE print_dispatches DROP CONSTRAINT IF EXISTS print_dispatches_sale_id_fkey;
ALTER TABLE print_dispatches DROP CONSTRAINT IF EXISTS print_dispatches_sale_fk;
ALTER TABLE print_dispatches ADD CONSTRAINT print_dispatches_sale_fk
  FOREIGN KEY (sale_id) REFERENCES sales(sale_id);

ALTER TABLE print_dispatches DROP CONSTRAINT IF EXISTS print_dispatches_dispatch_type_check;
ALTER TABLE print_dispatches ADD CONSTRAINT print_dispatches_dispatch_type_check
  CHECK (dispatch_type IN ('document', 'receipt'));

CREATE INDEX IF NOT EXISTS idx_print_dispatches_queue
  ON print_dispatches (branch_id, status, created_at);

-- Keep one active default receipt printer per branch and preserve an existing choice.
UPDATE printers SET is_receipt_default=FALSE
WHERE printer_type <> 'receipt' OR is_active=FALSE;

WITH ranked_receipt_printers AS (
  SELECT printer_id,
         ROW_NUMBER() OVER (
           PARTITION BY branch_id
           ORDER BY is_receipt_default DESC, printer_id
         ) AS position
  FROM printers
  WHERE printer_type='receipt' AND is_active=TRUE
)
UPDATE printers p
SET is_receipt_default=(r.position=1)
FROM ranked_receipt_printers r
WHERE p.printer_id=r.printer_id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_printers_one_default_receipt_per_branch
  ON printers (branch_id)
  WHERE printer_type='receipt' AND is_receipt_default=TRUE;

ALTER TABLE print_dispatches
  ADD COLUMN IF NOT EXISTS paper_size VARCHAR(20) NOT NULL DEFAULT 'A4';

ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(20);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS cash_received NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS change_due NUMERIC(10,2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='print_dispatches_paper_size_check'
      AND conrelid='print_dispatches'::regclass
  ) THEN
    ALTER TABLE print_dispatches
      ADD CONSTRAINT print_dispatches_paper_size_check
      CHECK (paper_size IN ('A4', 'A5', 'Letter', 'Legal'));
  END IF;
END $$;

COMMIT;
