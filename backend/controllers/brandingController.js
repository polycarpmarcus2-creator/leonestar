import pool from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getBranding = asyncHandler(async (req, res) => {
  const result = await pool.query("SELECT setting_key, setting_value FROM app_settings WHERE setting_key IN ('brand_name','brand_logo_data')");
  const settings = Object.fromEntries(result.rows.map(row => [row.setting_key, row.setting_value]));
  const savedName = settings.brand_name === 'Leonestar Cyber' ? 'AegisFlow' : settings.brand_name;
  res.json({ success: true, branding: { name: savedName || 'AegisFlow', logoData: settings.brand_logo_data || '' } });
});

export const updateBranding = asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const logoData = String(req.body.logoData || '');
  if (!name || name.length > 80) throw new AppError('Brand name is required and must be 80 characters or less', 400);
  if (logoData && (!/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(logoData) || logoData.length > 700000)) throw new AppError('Upload a PNG, JPG, WebP, or SVG logo under 500 KB', 400);
  await pool.query('BEGIN');
  try {
    await pool.query("INSERT INTO app_settings(setting_key,setting_value) VALUES ('brand_name',$1),('brand_logo_data',$2) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()", [name, logoData]);
    await pool.query('COMMIT');
  } catch (error) { await pool.query('ROLLBACK'); throw error; }
  res.json({ success: true, branding: { name, logoData } });
});
