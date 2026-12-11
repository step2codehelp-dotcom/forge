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
  } finally {
    server.close();
  }
});
