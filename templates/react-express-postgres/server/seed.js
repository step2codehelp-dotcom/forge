import { migrate, openDb } from './db.js';

const db = openDb();
await migrate(db);
const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM items');
if (rows[0].n > 0) {
  console.log(`The database already has ${rows[0].n} items. Nothing added.`);
} else {
  for (const [t, d] of [['Read the README', true], ['Run npm run dev', false], ['Build something great', false]]) {
    await db.query('INSERT INTO items (title, done) VALUES ($1, $2)', [t, d]);
  }
  console.log('Added 3 sample items.');
}
await db.end();
