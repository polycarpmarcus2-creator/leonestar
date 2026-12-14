-- Store how each Windows queue is connected so the admin can identify network printers.
ALTER TABLE device_discoveries
  ADD COLUMN IF NOT EXISTS connection_type VARCHAR(20),
  ADD COLUMN IF NOT EXISTS network_address VARCHAR(255),
  ADD COLUMN IF NOT EXISTS port_name VARCHAR(255);