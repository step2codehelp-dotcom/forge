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

// ---------------------------------------------------------------- the admin console's error log
import { errorReport, initErrorLog } from '../src/monitoring.js';

test('an error-log report is masked and keeps only the page path', () => {
  const err = new TypeError('cannot read x of ann@example.com with ' + KEY);
  const r = errorReport(err, { where: '/app/?token=abc#chat', release: '1.2', desktop: false });
  assert.equal(r.source, 'web');
  assert.equal(r.kind, 'TypeError');
  assert.equal(r.where, '/app/');
  const out = JSON.stringify(r);
  for (const s of [KEY, 'ann@example.com', 'token=abc']) assert.ok(!out.includes(s), s);
  assert.match(r.message, /\[email\]/);
  assert.equal(errorReport(new Error('x'), { desktop: true }).source, 'desktop');
  assert.ok(r.message.length <= 2000 && r.stack.length <= 10000);
});

test('noise is not reported', () => {
  assert.equal(errorReport(new TypeError('Failed to fetch')), null);
  assert.equal(errorReport('ResizeObserver loop completed with undelivered notifications.'), null);
  assert.equal(errorReport('Script error.'), null);
  assert.equal(errorReport(null), null);
  const fromExtension = new Error('boom'); fromExtension.stack = 'Error: boom\n at chrome-extension://abc/x.js:1:1';
  assert.equal(errorReport(fromExtension), null);
  const apiError = Object.assign(new Error('The Forge server had a problem.'), { status: 500 });
  assert.equal(errorReport(apiError), null);
  assert.equal(errorReport('plain text error', { filename: 'https://forge.example/assets/app.js?v=1', lineno: 9 }).stack, 'https://forge.example/assets/app.js:9');
});

test('the error log needs a page', () => {
  assert.equal(initErrorLog(() => {}), false);
});
