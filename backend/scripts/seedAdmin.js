import 'dotenv/config';
import bcrypt from 'bcrypt';
import pool from '../config/db.js';

async function seedAdmin() {
  const fullName = process.env.ADMIN_FULL_NAME;
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;

  if (!fullName || !username || !password) {
    console.error('Set ADMIN_FULL_NAME, ADMIN_USERNAME and ADMIN_PASSWORD in .env');
    process.exit(1);
  }

  if (password.length < 8) {
    console.error('ADMIN_PASSWORD must be at least 8 characters');
    process.exit(1);
  }

  const existing = await pool.query(
    'SELECT user_id FROM users WHERE username = $1',
    [username]
  );

  if (existing.rows.length > 0) {
    console.log('Admin already exists, nothing to do');
    await pool.end();
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);

  
  await pool.query(
    `INSERT INTO users (branch_id, full_name, username, password_hash, role)
     VALUES (NULL, $1, $2, $3, 'admin')`,
    [fullName, username, passwordHash]
  );

  console.log(`Admin "${username}" created`);
  await pool.end();
}

seedAdmin().catch((error) => {
  console.error('Seeding failed:', error.message);
  process.exit(1);
});