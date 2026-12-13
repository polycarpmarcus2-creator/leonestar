ALTER TABLE device_discoveries
  ADD COLUMN IF NOT EXISTS printer_status SMALLINT,
  ADD COLUMN IF NOT EXISTS work_offline BOOLEAN,
  ADD COLUMN IF NOT EXISTS detected_error_state SMALLINT;
