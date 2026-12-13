import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../backend/app.js';

// A stand-in database, so the smoke test runs without Postgres.
const fakeDb = { query: async () => { throw new Error('no database in tests'); } };

test('health check answers even when the database is down', async () => {
  const server = createApp(fakeDb).listen(0);
  await once(server, 'listening');
  try {
    const res = await fetch(`http://localhost:${server.address().port}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok', database: 'down' });
  } finally {
    server.close();
  }
});

test('bad input, broken JSON and unknown routes get a JSON error', async () => {
  const server = createApp(fakeDb).listen(0);
  await once(server, 'listening');
  const base = `http://localhost:${server.address().port}/api`;
  try {
    const empty = await fetch(base + '/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"title":"  "}' });
    assert.equal(empty.status, 400);
    assert.match((await empty.json()).error, /required/);
    const broken = await fetch(base + '/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
    assert.equal(broken.status, 400);
    assert.equal((await fetch(base + '/nothing-here')).status, 404);
  } finally {
    server.close();
  }
});
