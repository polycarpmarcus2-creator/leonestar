ALTER TABLE printers
  ADD COLUMN IF NOT EXISTS windows_printer_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS is_online BOOLEAN,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

ALTER TABLE branches
  ADD COLUMN IF NOT EXISTS watcher_last_seen_at TIMESTAMPTZ;

ALTER TABLE print_jobs
  ADD COLUMN IF NOT EXISTS copies INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS print_dispatch_id BIGINT;

CREATE TABLE IF NOT EXISTS print_dispatches (
  dispatch_id BIGSERIAL PRIMARY KEY,
  branch_id INTEGER NOT NULL REFERENCES branches(branch_id),
  printer_id INTEGER NOT NULL REFERENCES printers(printer_id),
  service_id INTEGER NOT NULL REFERENCES services(service_id),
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
  print_job_id INTEGER REFERENCES print_jobs(job_id)
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='print_jobs_dispatch_fk') THEN
    ALTER TABLE print_jobs
      ADD CONSTRAINT print_jobs_dispatch_fk
      FOREIGN KEY (print_dispatch_id) REFERENCES print_dispatches(dispatch_id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_print_dispatches_queue
  ON print_dispatches (branch_id, status, created_at);

-- Add dedicated receipt printers and dispatch receipt tickets through the watcher.
ALTER TABLE printers ALTER COLUMN service_id DROP NOT NULL;
ALTER TABLE printers DROP CONSTRAINT IF EXISTS printers_printer_type_check;
ALTER TABLE printers ADD CONSTRAINT printers_printer_type_check
  CHECK (printer_type IN ('bw', 'color', 'receipt'));

ALTER TABLE print_dispatches ALTER COLUMN service_id DROP NOT NULL;
ALTER TABLE print_dispatches ADD COLUMN IF NOT EXISTS dispatch_type VARCHAR(20) NOT NULL DEFAULT 'document'
  CHECK (dispatch_type IN ('document', 'receipt'));
ALTER TABLE print_dispatches ADD COLUMN IF NOT EXISTS sale_id INTEGER REFERENCES sales(sale_id);
