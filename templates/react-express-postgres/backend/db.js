import pg from 'pg';
import { DATABASE_URL } from './config.js';

export function openDb(url = DATABASE_URL) {
  return new pg.Pool({ connectionString: url, max: 5 });
}

export async function migrate(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS items (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      done BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}
