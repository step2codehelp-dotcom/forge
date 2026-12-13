import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../backend/app.js';
import { openDb } from '../backend/db.js';

test('health check and items API', async () => {
  const server = createApp(openDb(':memory:')).listen(0);
  await once(server, 'listening');
  const base = `http://localhost:${server.address().port}/api`;
  try {
    assert.deepEqual(await (await fetch(base + '/health')).json(), { status: 'ok' });
    const created = await fetch(base + '/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Test' })
    });
    assert.equal(created.status, 201);
    const list = await (await fetch(base + '/items')).json();
    assert.equal(list[0].title, 'Test');
    // Bad input, broken JSON and unknown routes get a JSON error that says what is wrong.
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
