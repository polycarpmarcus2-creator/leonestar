CREATE TABLE IF NOT EXISTS cash_shifts (
  shift_id SERIAL PRIMARY KEY,
  branch_id INTEGER NOT NULL REFERENCES branches(branch_id),
  opened_by INTEGER NOT NULL REFERENCES users(user_id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  opening_cash NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_by INTEGER REFERENCES users(user_id),
  closed_at TIMESTAMPTZ,
  declared_cash NUMERIC(10,2),
  declared_mpesa NUMERIC(10,2),
  expected_cash NUMERIC(10,2),
  expected_mpesa NUMERIC(10,2),
  variance_cash NUMERIC(10,2),
  variance_mpesa NUMERIC(10,2),
  closing_note TEXT,
  CHECK (
    (status = 'open' AND closed_by IS NULL AND closed_at IS NULL AND declared_cash IS NULL AND declared_mpesa IS NULL)
    OR
    (status = 'closed' AND closed_by IS NOT NULL AND closed_at IS NOT NULL AND declared_cash IS NOT NULL AND declared_mpesa IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_shifts_one_open_per_user_branch
  ON cash_shifts (opened_by, branch_id)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_cash_shifts_branch_opened
  ON cash_shifts (branch_id, opened_at DESC);

ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS shift_id INTEGER REFERENCES cash_shifts(shift_id);

CREATE INDEX IF NOT EXISTS idx_sales_shift_id ON sales (shift_id);
