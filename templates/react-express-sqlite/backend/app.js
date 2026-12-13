import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const toItem = row => ({ id: row.id, title: row.title, done: !!row.done, createdAt: row.created_at });

const MAX_TITLE = 200;
/** The title from a request body, or a message that says what to fix. */
function readTitle(value) {
  const title = String(value ?? '').trim();
  if (!title) return { error: 'Title is required.' };
  if (title.length > MAX_TITLE) return { error: `Keep the title under ${MAX_TITLE} characters.` };
  return { title };
}

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  app.get('/api/items', (req, res) => {
    res.json(db.prepare('SELECT * FROM items ORDER BY id DESC').all().map(toItem));
  });

  app.post('/api/items', (req, res) => {
    const { title, error } = readTitle(req.body?.title);
    if (error) return res.status(400).json({ error });
    const { lastInsertRowid } = db.prepare('INSERT INTO items (title) VALUES (?)').run(title);
    res.status(201).json(toItem(db.prepare('SELECT * FROM items WHERE id = ?').get(lastInsertRowid)));
  });

  app.patch('/api/items/:id', (req, res) => {
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(Number(req.params.id));
    if (!item) return res.status(404).json({ error: 'Item not found.' });
    const next = req.body?.title !== undefined ? readTitle(req.body.title) : { title: item.title };
    if (next.error) return res.status(400).json({ error: next.error });
    if (req.body?.done !== undefined && typeof req.body.done !== 'boolean') return res.status(400).json({ error: 'done must be true or false.' });
    const title = next.title;
    const done = req.body?.done !== undefined ? (req.body.done ? 1 : 0) : item.done;
    db.prepare('UPDATE items SET title = ?, done = ? WHERE id = ?').run(title, done, item.id);
    res.json(toItem(db.prepare('SELECT * FROM items WHERE id = ?').get(item.id)));
  });

  app.delete('/api/items/:id', (req, res) => {
    const { changes } = db.prepare('DELETE FROM items WHERE id = ?').run(Number(req.params.id));
    if (!changes) return res.status(404).json({ error: 'Item not found.' });
    res.status(204).end();
  });

  // Unknown API routes answer in JSON too.
  app.use('/api', (req, res) => res.status(404).json({ error: `There is no API route ${req.method} ${req.originalUrl}.` }));

  // After `npm run build`, the same server also serves the frontend.
  const dist = join(import.meta.dirname, '..', 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(join(dist, 'index.html')));
  }

  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large.' });
    console.error(err);   // the details stay in the server log, never in the browser
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });
  return app;
}
