CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO app_settings (setting_key, setting_value) VALUES
  ('brand_name', 'Leonestar Cyber'),
  ('brand_logo_data', '')
ON CONFLICT (setting_key) DO NOTHING;
