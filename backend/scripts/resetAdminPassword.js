import 'dotenv/config';
import bcrypt from 'bcrypt';
import pool from '../config/db.js';

async function resetAdminPassword() {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;

  if (!username || !password) {
    console.error('Set ADMIN_USERNAME and ADMIN_PASSWORD in .env');
    process.exit(1);
  }

  if (password.length < 8) {
    console.error('ADMIN_PASSWORD must be at least 8 characters');
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const result = await pool.query(
    `UPDATE users
     SET password_hash = $1, is_active = TRUE
     WHERE username = $2 AND role = 'admin'
     RETURNING user_id, username`,
    [passwordHash, username]
  );

  if (result.rowCount === 0) {
    console.error(`No admin with the username "${username}" was found`);
  } else {
    console.log(`Password reset for admin "${result.rows[0].username}"`);
  }

  await pool.end();
}

resetAdminPassword().catch((error) => {
  console.error('Reset failed:', error.message);
  process.exit(1);
});