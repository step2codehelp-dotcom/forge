import { openDb } from './db.js';

const db = openDb();
const { n } = db.prepare('SELECT COUNT(*) AS n FROM items').get();
if (n > 0) {
  console.log(`The database already has ${n} items. Nothing added.`);
} else {
  const add = db.prepare('INSERT INTO items (title, done) VALUES (?, ?)');
  [['Read the README', 1], ['Run npm run dev', 0], ['Build something great', 0]].forEach(([t, d]) => add.run(t, d));
  console.log('Added 3 sample items.');
}
