import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const toItem = row => ({ id: row.id, title: row.title, done: !!row.done, createdAt: row.created_at });

export function createApp(db) {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  app.get('/api/items', (req, res) => {
    res.json(db.prepare('SELECT * FROM items ORDER BY id DESC').all().map(toItem));
  });

  app.post('/api/items', (req, res) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) return res.status(400).json({ error: 'Title is required.' });
    const { lastInsertRowid } = db.prepare('INSERT INTO items (title) VALUES (?)').run(title);
    res.status(201).json(toItem(db.prepare('SELECT * FROM items WHERE id = ?').get(lastInsertRowid)));
  });

  app.patch('/api/items/:id', (req, res) => {
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(Number(req.params.id));
    if (!item) return res.status(404).json({ error: 'Item not found.' });
    const title = req.body?.title !== undefined ? String(req.body.title).trim() : item.title;
    const done = req.body?.done !== undefined ? (req.body.done ? 1 : 0) : item.done;
    if (!title) return res.status(400).json({ error: 'Title is required.' });
    db.prepare('UPDATE items SET title = ?, done = ? WHERE id = ?').run(title, done, item.id);
    res.json(toItem(db.prepare('SELECT * FROM items WHERE id = ?').get(item.id)));
  });

  app.delete('/api/items/:id', (req, res) => {
    const { changes } = db.prepare('DELETE FROM items WHERE id = ?').run(Number(req.params.id));
    if (!changes) return res.status(404).json({ error: 'Item not found.' });
    res.status(204).end();
  });

  // After `npm run build`, the same server also serves the frontend.
  const dist = join(import.meta.dirname, '..', 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(join(dist, 'index.html')));
  }

  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });
  return app;
}
