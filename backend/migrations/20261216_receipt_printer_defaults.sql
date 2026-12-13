ALTER TABLE printers
  ADD COLUMN IF NOT EXISTS is_receipt_default BOOLEAN NOT NULL DEFAULT FALSE;

WITH first_receipt_printer AS (
  SELECT DISTINCT ON (branch_id) printer_id
  FROM printers
  WHERE printer_type = 'receipt' AND is_active = TRUE
  ORDER BY branch_id, printer_id
)
UPDATE printers p
SET is_receipt_default = TRUE
FROM first_receipt_printer f
WHERE p.printer_id = f.printer_id
  AND NOT EXISTS (
    SELECT 1 FROM printers existing
    WHERE existing.branch_id = p.branch_id
      AND existing.printer_type = 'receipt'
      AND existing.is_receipt_default = TRUE
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_printers_one_default_receipt_per_branch
  ON printers (branch_id)
  WHERE printer_type = 'receipt' AND is_receipt_default = TRUE;
