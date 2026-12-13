import { readFileSync } from 'node:fs';
import { openDb } from './db.js';

// The same records the browser preview shows (see FORGE.md).
const sample = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'));

const db = openDb();
const { n } = db.prepare('SELECT COUNT(*) AS n FROM items').get();
if (n > 0) {
  console.log(`The database already has ${n} items. Nothing added.`);
} else {
  const add = db.prepare('INSERT INTO items (title, done) VALUES (?, ?)');
  // Oldest first, so the first record in the file is the newest in the app.
  for (const item of [...sample.items].reverse()) add.run(item.title, item.done ? 1 : 0);
  console.log(`Added ${sample.items.length} sample items.`);
}
