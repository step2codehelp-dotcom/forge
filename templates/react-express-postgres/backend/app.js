import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const toItem = row => ({ id: row.id, title: row.title, done: row.done, createdAt: row.created_at });
// Express 5 passes errors from async routes to the error handler below.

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
    const { title, error } = readTitle(req.body?.title);
    if (error) return res.status(400).json({ error });
    const { rows } = await db.query('INSERT INTO items (title) VALUES ($1) RETURNING *', [title]);
    res.status(201).json(toItem(rows[0]));
  });

  app.patch('/api/items/:id', async (req, res) => {
    const { rows: found } = await db.query('SELECT * FROM items WHERE id = $1', [Number(req.params.id)]);
    if (!found.length) return res.status(404).json({ error: 'Item not found.' });
    const item = found[0];
    const next = req.body?.title !== undefined ? readTitle(req.body.title) : { title: item.title };
    if (next.error) return res.status(400).json({ error: next.error });
    if (req.body?.done !== undefined && typeof req.body.done !== 'boolean') return res.status(400).json({ error: 'done must be true or false.' });
    const title = next.title;
    const done = req.body?.done !== undefined ? req.body.done : item.done;
    const { rows } = await db.query('UPDATE items SET title = $1, done = $2 WHERE id = $3 RETURNING *', [title, done, item.id]);
    res.json(toItem(rows[0]));
  });

  app.delete('/api/items/:id', async (req, res) => {
    const { rowCount } = await db.query('DELETE FROM items WHERE id = $1', [Number(req.params.id)]);
    if (!rowCount) return res.status(404).json({ error: 'Item not found.' });
    res.status(204).end();
  });

  // Unknown API routes answer in JSON too.
  app.use('/api', (req, res) => res.status(404).json({ error: `There is no API route ${req.method} ${req.originalUrl}.` }));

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
