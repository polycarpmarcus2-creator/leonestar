BEGIN;

ALTER TABLE printers
  ADD COLUMN IF NOT EXISTS physical_device_key VARCHAR(120);

UPDATE printers
SET physical_device_key = COALESCE(NULLIF(BTRIM(windows_printer_name), ''), name)
WHERE physical_device_key IS NULL OR BTRIM(physical_device_key) = '';

ALTER TABLE printers
  ALTER COLUMN physical_device_key SET NOT NULL;

ALTER TABLE device_discoveries
  ADD COLUMN IF NOT EXISTS queued_job_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS queued_page_count INTEGER NOT NULL DEFAULT 0;

COMMIT;
