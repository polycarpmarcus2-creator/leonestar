ALTER TABLE print_dispatches
  ADD COLUMN IF NOT EXISTS paper_size VARCHAR(20) NOT NULL DEFAULT 'A4';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'print_dispatches_paper_size_check'
      AND conrelid = 'print_dispatches'::regclass
  ) THEN
    ALTER TABLE print_dispatches
      ADD CONSTRAINT print_dispatches_paper_size_check
      CHECK (paper_size IN ('A4', 'A5', 'Letter', 'Legal'));
  END IF;
END $$;
