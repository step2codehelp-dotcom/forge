import { readFileSync } from 'node:fs';
import { migrate, openDb } from './db.js';

// The same records the browser preview shows (see FORGE.md).
const sample = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'));

const db = openDb();
await migrate(db);
const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM items');
if (rows[0].n > 0) {
  console.log(`The database already has ${rows[0].n} items. Nothing added.`);
} else {
  // Oldest first, so the first record in the file is the newest in the app.
  for (const item of [...sample.items].reverse()) {
    await db.query('INSERT INTO items (title, done) VALUES ($1, $2)', [item.title, !!item.done]);
  }
  console.log(`Added ${sample.items.length} sample items.`);
}
await db.end();
