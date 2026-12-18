import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import app from './app.js';
import pool from './config/db.js';

dotenv.config({ path: fileURLToPath(new URL('./.env', import.meta.url)) });

const PORT = process.env.PORT || 5000;

async function start() {
  try {
    await pool.query('SELECT 1');
    console.log('Database connected');

    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  }catch (error) {
  console.error('Could not connect to the database:', error.message, error.code || error);
  process.exit(1);

  }
}

start();
