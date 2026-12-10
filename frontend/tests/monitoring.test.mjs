import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrub, scrubCrumb, initMonitoring } from '../src/monitoring.js';

const KEY = 'sk-proj-' + 'A1b2C3d4E5f6G7h8'.repeat(2);
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXZhbHVl';

test('error reports are off without a DSN', async () => {
  assert.equal(await initMonitoring(), false);
});

test('scrub removes private data from an error report', () => {
  const ev = scrub({
    user: { email: 'someone@example.com' }, extra: { k: KEY },
    request: { url: 'https://forge.example/app/?token=abc#x', headers: { Authorization: 'Bearer ' + JWT }, data: 'prompt text' },
    exception: { values: [{ type: 'Error', value: 'failed with ' + KEY, stacktrace: { frames: [{ vars: { key: KEY } }] } }] },
    breadcrumbs: [
      { category: 'console', message: 'my secret prompt' },
      { category: 'fetch', data: { method: 'POST', url: '/api/ai/stream?x=1', status_code: 500, body: 'my secret prompt' } },
      { category: 'navigation', data: { from: '/app/?a=1', to: '/app/' } }
    ]
  });
  const out = JSON.stringify(ev);
  for (const s of [KEY, JWT, 'someone@example.com', 'my secret prompt', 'prompt text', 'token=abc', 'x=1']) assert.ok(!out.includes(s), s);
  assert.equal(ev.request.url, 'https://forge.example/app/');
  assert.equal(ev.breadcrumbs.length, 2);
  assert.match(out, /\[hidden\]/);
  assert.equal(scrubCrumb({ category: 'ui.input', message: 'typed' }), null);
});
