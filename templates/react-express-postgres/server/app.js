import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const toItem = row => ({ id: row.id, title: row.title, done: row.done, createdAt: row.created_at });
// Express 5 passes errors from async routes to the error handler below.

export function createApp(db) {
  const app = express();
  app.use(express.json());

  app.get('/api/health', async (req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok', database: 'up' });
    } catch {
      res.json({ status: 'ok', database: 'down' });
    }
  });

  app.get('/api/items', async (req, res) => {
    const { rows } = await db.query('SELECT * FROM items ORDER BY id DESC');
    res.json(rows.map(toItem));
  });

  app.post('/api/items', async (req, res) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) return res.status(400).json({ error: 'Title is required.' });
    const { rows } = await db.query('INSERT INTO items (title) VALUES ($1) RETURNING *', [title]);
    res.status(201).json(toItem(rows[0]));
  });

  app.patch('/api/items/:id', async (req, res) => {
    const { rows: found } = await db.query('SELECT * FROM items WHERE id = $1', [Number(req.params.id)]);
    if (!found.length) return res.status(404).json({ error: 'Item not found.' });
    const item = found[0];
    const title = req.body?.title !== undefined ? String(req.body.title).trim() : item.title;
    const done = req.body?.done !== undefined ? !!req.body.done : item.done;
    if (!title) return res.status(400).json({ error: 'Title is required.' });
    const { rows } = await db.query('UPDATE items SET title = $1, done = $2 WHERE id = $3 RETURNING *', [title, done, item.id]);
    res.json(toItem(rows[0]));
  });

  app.delete('/api/items/:id', async (req, res) => {
    const { rowCount } = await db.query('DELETE FROM items WHERE id = $1', [Number(req.params.id)]);
    if (!rowCount) return res.status(404).json({ error: 'Item not found.' });
    res.status(204).end();
  });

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
