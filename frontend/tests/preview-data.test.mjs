import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPreview, forgeStorage, forgeMock, packageUrls } from '../src/engine/preview.js';
import { setFetch, inlinePackage, inlinePackages, esmImports, toDataUrl } from '../src/engine/vendor.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
// A window like the preview's sandbox: reading localStorage or sessionStorage throws.
function sandboxWindow(posts) {
  const w = { parent: { postMessage: d => posts.push(JSON.parse(JSON.stringify(d))) } };
  for (const n of ['localStorage', 'sessionStorage']) Object.defineProperty(w, n, { get() { throw new Error('SecurityError: The document is sandboxed'); }, configurable: true, enumerable: true });
  return w;
}

test('the preview gets its own localStorage, which Forge keeps between reloads', async () => {
  const posts = [];
  const w = sandboxWindow(posts);
  forgeStorage(w, { local: { theme: 'dark', bad: 5 }, session: null });
  const ls = w.localStorage;
  assert.equal(ls.getItem('theme'), 'dark');
  assert.equal(ls.getItem('bad'), null, 'only strings come back');
  assert.equal(ls.getItem('missing'), null);
  ls.setItem('todos', JSON.stringify([{ t: 'Milk' }]));
  ls.count = 3;                                  // property style, as some apps write it
  assert.equal(ls.count, '3');
  assert.equal(ls['todos'], '[{"t":"Milk"}]');
  assert.equal(ls.length, 3);
  assert.deepEqual(Object.keys(ls).sort(), ['count', 'theme', 'todos']);
  assert.equal(JSON.parse(JSON.stringify(ls)).theme, 'dark');
  assert.ok('todos' in ls);
  ls.removeItem('count');
  delete ls.theme;
  assert.equal(ls.key(0), 'todos');
  await sleep(260);
  const last = posts.filter(p => p.type === 'store' && p.area === 'local').pop();
  assert.deepEqual(last.data, { todos: '[{"t":"Milk"}]' }, 'what the app saved goes to Forge');
  assert.equal(last.forgePreview, 1);
  w.sessionStorage.setItem('tab', 'b');
  assert.equal(w.sessionStorage.getItem('tab'), 'b');
  w.localStorage.clear();
  assert.equal(w.localStorage.length, 0);
});

test('working storage is left alone', () => {
  const real = { data: {}, setItem(k, v) { this.data[k] = v; }, removeItem(k) { delete this.data[k]; }, getItem(k) { return this.data[k] ?? null; } };
  const w = { parent: { postMessage() {} }, localStorage: real, sessionStorage: real };
  forgeStorage(w, { local: { a: '1' } });
  assert.equal(w.localStorage, real);
});

test('the stand-in backend keeps its data between reloads, and finds renamed sample data', async () => {
  const posts = [];
  const mk = () => ({ fetch: async () => { throw new Error('network'); }, parent: { postMessage: d => posts.push(JSON.parse(JSON.stringify(d))) }, Response, URLSearchParams, Blob });
  const call = async (w, url, method, body) => { const r = await w.fetch(url, method ? { method, body: body && JSON.stringify(body) } : undefined); return r.status === 204 ? null : r.json(); };
  // The template keys its sample data "items"; the app renamed its API to /api/books and kept the key.
  const w = mk();
  forgeMock(w, { items: [{ title: 'Dune', status: 'done' }, { title: 'Emma', status: 'to-read' }] });
  const books = await call(w, '/api/books');
  assert.deepEqual(books.map(b => b.title), ['Dune', 'Emma'], 'the only sample list becomes the books');
  const added = await call(w, '/api/books', 'POST', { title: 'Ulysses' });
  await call(w, '/api/books/' + books[0].id, 'PATCH', { status: 'reading' });
  assert.deepEqual(await call(w, '/api/authors'), [], 'other lists start empty');
  await sleep(260);
  const saved = posts.filter(p => p.type === 'mockdb').pop();
  assert.deepEqual(saved.db.books.map(b => b.title), ['Ulysses', 'Dune', 'Emma']);
  // A reload: the page starts from what was saved, not from the sample data.
  const w2 = mk();
  forgeMock(w2, { items: [{ title: 'Dune' }] }, { db: saved.db, seq: saved.seq });
  const again = await call(w2, '/api/books');
  assert.deepEqual(again.map(b => b.title), ['Ulysses', 'Dune', 'Emma']);
  assert.equal(again[1].status, 'reading');
  const next = await call(w2, '/api/books', 'POST', { title: 'Beloved' });
  assert.ok(next.id > added.id, 'new ids go on from the saved ones');
  // Two sample lists: nothing is guessed.
  const w3 = mk();
  forgeMock(w3, { items: [{ title: 'a' }], tags: [{ name: 'b' }] });
  assert.deepEqual(await call(w3, '/api/books'), []);
});

test('the stand-in backend serves worked-out answers from the sample data, and names the ones it lacks', async () => {
  const posts = [];
  const w = { fetch: async () => { throw new Error('network'); }, parent: { postMessage: d => posts.push(JSON.parse(JSON.stringify(d))) }, Response, URLSearchParams, Blob };
  const call = async url => { const r = await w.fetch(url); return { status: r.status, body: await r.json() }; };
  forgeMock(w, { expenses: [{ amount: 12 }], 'analytics/summary': { total: 1240.5, count: 8 } });
  assert.deepEqual((await call('/api/analytics/summary')).body, { total: 1240.5, count: 8 });
  const trend = await call('/api/analytics/trend?months=6');
  assert.equal(trend.status, 404);
  const asked = posts.filter(p => p.type === 'nodata');
  assert.equal(asked.length, 1);
  assert.equal(asked[0].key, 'analytics/trend');
  assert.match(asked[0].path, /^\/api\/analytics\/trend\?months=6$/);
  assert.equal((await call('/api/stats')).status, 404, 'a summary is never answered with a list');
  assert.equal(posts.filter(p => p.type === 'nodata').length, 2);
  assert.equal((await call('/api/expenses')).body.length, 1, 'the sample list was not handed to a worked-out path');
  assert.equal((await call('/api/expenses/999')).status, 404);
  assert.equal(posts.filter(p => p.type === 'nodata').length, 2, 'a missing record is an ordinary 404');
});

test('the preview page carries the saved data in', async () => {
  const r = await buildPreview({ 'frontend/index.html': '<html><head></head><body>x</body></html>', 'backend/app.js': '' },
    { saved: { local: { k: '</script><b>' }, mock: { db: { notes: [{ id: 1, title: 'Hi' }] }, seq: 2 } } });
  assert.match(r.html, /forgeStorage|__forge__/);
  assert.match(r.html, /"notes":\[\{"id":1,"title":"Hi"\}\]/);
  assert.doesNotMatch(r.html, /<\/script><b>/, 'saved text cannot close the script');
});

// A tiny esm.sh: a React-like package whose files share one module, as React DOM and React do.
const FILES = {
  'https://esm.sh/lib@1.0.0?dev': 'export * from "/lib@1.0.0/es2022/lib.mjs";export { default } from "/lib@1.0.0/es2022/lib.mjs";',
  'https://esm.sh/lib@1.0.0/es2022/lib.mjs': 'import*as s from"/shared@2.0.0/es2022/shared.mjs";export * from "./lib.dev.mjs";export default function f(){return s.v}',
  'https://esm.sh/lib@1.0.0/es2022/lib.dev.mjs': 'import "../../shared@2.0.0/es2022/shared.mjs";console.warn(\'import MyComponent from "./MyComponent"\');export const dev=1;const o=()=>import("/gone@1/x.mjs")',
  'https://esm.sh/dom@1.0.0/client?dev&deps=lib@1.0.0': 'export * from "/dom@1.0.0/es2022/client.mjs";',
  'https://esm.sh/dom@1.0.0/es2022/client.mjs': 'import "/shared@2.0.0/es2022/shared.mjs";import x from"/lib@1.0.0/es2022/lib.mjs";const y=import("/dom@1.0.0/es2022/lazy.mjs");export const ok="é"+x',
  'https://esm.sh/dom@1.0.0/es2022/lazy.mjs': 'export const lazy=1',
  'https://esm.sh/shared@2.0.0/es2022/shared.mjs': 'export const v=2;const t="from \\"/not/a/module\\"";',
  'https://esm.sh/loop@1.0.0': 'import "/loop@1.0.0/b.mjs";',
  'https://esm.sh/loop@1.0.0/b.mjs': 'import "/loop@1.0.0";'
};
const decode = u => Buffer.from(u.slice(u.indexOf(',') + 1), 'base64').toString('utf8');

test('packages are downloaded once and handed to the preview as data: URLs', async () => {
  const asked = [];
  setFetch(async url => { asked.push(url); return FILES[url] != null ? { ok: true, text: async () => FILES[url] } : { ok: false, status: 404 }; });
  assert.deepEqual([...esmImports(FILES['https://esm.sh/dom@1.0.0/es2022/client.mjs'], 'https://esm.sh/dom@1.0.0/es2022/client.mjs').values()],
    ['https://esm.sh/shared@2.0.0/es2022/shared.mjs', 'https://esm.sh/lib@1.0.0/es2022/lib.mjs', 'https://esm.sh/dom@1.0.0/es2022/lazy.mjs']);
  const got = await inlinePackages(['https://esm.sh/lib@1.0.0?dev', 'https://esm.sh/dom@1.0.0/client?dev&deps=lib@1.0.0'], 5000);
  assert.equal(got.size, 2);
  const lib = decode(got.get('https://esm.sh/lib@1.0.0?dev'));
  const libFile = /from "(data:[^"]+)"/.exec(lib)[1];
  const dom = decode(decode(got.get('https://esm.sh/dom@1.0.0/client?dev&deps=lib@1.0.0')).match(/"(data:[^"]+)"/)[1]);
  assert.ok(dom.includes(libFile), 'both packages import the very same lib file, so the page has one copy of it');
  assert.match(dom, /import\("data:text\/javascript;base64,/, 'import() with a string is inlined too');
  assert.match(dom, /"é"/, 'UTF-8 survives');
  const libText = decode(libFile);
  assert.doesNotMatch(libText, /\.\/lib\.dev\.mjs/, 'relative imports are inlined too');
  const devText = decode(/from "(data:[^"]+)"/.exec(libText)[1]);
  assert.match(devText, /"\.\/MyComponent"/, 'text in a string that only looks like an import is left alone');
  assert.match(devText, /import\("https:\/\/esm\.sh\/gone@1\/x\.mjs"\)/, 'a file that could not be downloaded is loaded from esm.sh');
  assert.ok(decode(/from "(data:[^"]+)"/.exec(libText)[1]).includes(/from"(data:[^"]+)"/.exec(libText)[1]), 'and "../" resolves to the same shared file');
  assert.match(decode(/from"(data:[^"]+)"/.exec(decode(libFile))[1]), /from \\"\/not\/a\/module\\"/, 'strings that only look like imports are kept');
  const before = asked.length;
  await inlinePackages(['https://esm.sh/lib@1.0.0?dev'], 5000);
  assert.equal(asked.length, before, 'nothing is downloaded twice');
  assert.equal(await inlinePackage('https://esm.sh/loop@1.0.0'), null, 'an import cycle is left to the preview');
  assert.equal(await inlinePackage('https://esm.sh/missing@1'), null);
  assert.equal(await inlinePackage('https://example.com/x.js'), null, 'only esm.sh');
  assert.equal(toDataUrl('a'), 'data:text/javascript;base64,YQ==');
  // A redirected file's relative imports resolve from where it ended up.
  setFetch(async url => url === 'https://esm.sh/redir@^1'
    ? { ok: true, url: 'https://esm.sh/redir@1.0.0/es2022/index.mjs', text: async () => 'export * from "./part.mjs";' }
    : url === 'https://esm.sh/redir@1.0.0/es2022/part.mjs' ? { ok: true, url: url, text: async () => 'export const part=1' } : { ok: false, status: 404 });
  const red = await inlinePackage('https://esm.sh/redir@^1');
  assert.match(decode(/"(data:[^"]+)"/.exec(decode(red))[1]), /part=1/);
});

test('a slow download does not hold the preview up', async () => {
  setFetch(url => new Promise(resolve => setTimeout(() => resolve({ ok: true, text: async () => 'export const slow=1' }), 300)));
  const got = await inlinePackages(['https://esm.sh/slow@1'], 50);
  assert.equal(got.size, 0, 'not ready in time: the preview loads it itself');
  await sleep(350);
  assert.equal((await inlinePackages(['https://esm.sh/slow@1'], 50)).size, 1, 'and it is ready next time');
});

test('a React preview uses the inlined packages, and they can be downloaded before the first build', async () => {
  const files = {
    'package.json': JSON.stringify({ dependencies: { react: '^19.1.0', 'react-dom': '^19.1.0' } }),
    'frontend/index.html': '<!doctype html><html><head></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>',
    'frontend/src/main.jsx': "import { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')).render(<App />);\n",
    'frontend/src/App.jsx': "import { useState } from 'react';\nexport default function App() { const [n] = useState(0); return <b>{n}</b>; }\n"
  };
  let asked = null;
  const r = await buildPreview(files, { packages: async urls => { asked = urls; return new Map([[urls[0], 'data:text/javascript;base64,QQ==']]); } });
  assert.equal(r.kind, 'bundled', r.error);
  assert.equal(r.inlined, 1);
  assert.equal(r.packages, 3);
  assert.match(r.html, /"data:text\/javascript;base64,QQ=="/);
  assert.deepEqual([...asked].sort(), [...packageUrls(files)].sort(), 'the early download gets exactly what the preview needs');
  // A failing package source never breaks the preview.
  const r2 = await buildPreview(files, { packages: async () => { throw new Error('offline'); } });
  assert.equal(r2.kind, 'bundled');
  assert.equal(r2.inlined, 0);
  assert.deepEqual(packageUrls({ 'index.html': '<p>x</p>' }), []);
});
