-- Windows printer/scanner inventory reported by the Leonestar counter agent.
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
  UNIQUE (branch_id, device_key, device_kind)
);

CREATE INDEX IF NOT EXISTS idx_device_discoveries_branch_seen
  ON device_discoveries (branch_id, last_seen_at DESC);
