import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPreview, findEntry, hasBackend, isBackendRequest } from '../src/engine/preview.js';

const react = {
  'package.json': JSON.stringify({ dependencies: { react: '^19.1.0', 'react-dom': '^19.1.0' } }),
  'client/index.html': '<!doctype html><html><head><title>x</title><link rel="stylesheet" href="/src/base.css"></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>',
  'client/src/base.css': 'body{margin:0}',
  'client/src/main.jsx': "import { createRoot } from 'react-dom/client';\nimport App from './App';\nimport './index.css';\ncreateRoot(document.getElementById('root')).render(<App />);\n",
  'client/src/App.jsx': "import { useState } from 'react';\nimport data from './data.json';\nexport default function App() { const [n, setN] = useState(import.meta.env.VITE_START ? 1 : 0); return <button onClick={() => setN(n + 1)}>{data.label} {n}</button>; }\n",
  'client/src/data.json': '{"label":"Clicks </script>"}',
  'client/src/index.css': '#root{padding:8px}',
  'server/index.js': 'console.log(1)'
};

test('entry and backend detection', () => {
  assert.equal(findEntry(react), 'client/index.html');
  assert.equal(hasBackend(react), true);
  assert.equal(hasBackend({ 'index.html': '' }), false);
});

test('React project is bundled with esm.sh packages', async () => {
  const r = await buildPreview(react);
  assert.equal(r.kind, 'bundled', r.error);
  assert.match(r.html, /<style data-file="client\/src\/base\.css">/);
  // One React for everything: React DOM is pinned to React, React itself gets no deps list.
  assert.match(r.html, /esm\.sh\/react-dom@19\.1\.0\/client\?dev&deps=react@19\.1\.0"/);
  assert.match(r.html, /esm\.sh\/react@19\.1\.0\/jsx-runtime\?dev"/);
  assert.doesNotMatch(r.html, /esm\.sh\/react@[^"]*deps=/);
  assert.match(r.html, /defs\["client\/src\/App\.jsx"\]/);
  assert.match(r.html, /__forgeEnv\.VITE_START/);
  assert.doesNotMatch(r.html.split('forgePreview')[1] || '', /Clicks <\/script>/);
  assert.ok(r.html.indexOf('forgePreview') < r.html.indexOf('defs['), 'capture script comes first');
});

test('static project is inlined; missing import is an error page', async () => {
  const s = await buildPreview({ 'index.html': '<html><head></head><body><script src="app.js"></script></body></html>', 'app.js': 'alert(1)' });
  assert.equal(s.kind, 'static');
  assert.match(s.html, /data-file="app\.js">\nalert\(1\)/);
  const bad = Object.assign({}, react, { 'client/src/main.jsx': "import X from './Missing';\n" });
  const e = await buildPreview(bad);
  assert.equal(e.kind, 'error');
  assert.match(e.error, /Cannot find "\.\/Missing"/);
  const syn = Object.assign({}, react, { 'client/src/App.jsx': 'export default function( {' });
  assert.match((await buildPreview(syn)).error, /Syntax error in client\/src\/App\.jsx/);
});

test('backend requests are recognised', () => {
  assert.equal(isBackendRequest('/api/items'), true);
  assert.equal(isBackendRequest('api/items'), true);
  assert.equal(isBackendRequest('http://localhost:3001/api/items'), true);
  assert.equal(isBackendRequest('https://esm.sh/react@19'), false);
  assert.equal(isBackendRequest('https://api.github.com/users'), false);
});

test('every preview looks for blank pages and errors shown on the page', async () => {
  const s = await buildPreview({ 'index.html': '<html><head></head><body><p>Hi</p></body></html>' });
  assert.match(s.html, /data-forge-blank/);
  assert.match(s.html, /The page shows this error/);
  assert.doesNotMatch(s.html, /data-forge-loading/, 'a static page needs no loading note');
});

test('the preview can take a screenshot for the art director', async () => {
  const r = await buildPreview({ 'index.html': '<!doctype html><html><head><title>x</title></head><body><h1>Hi</h1></body></html>' });
  assert.match(r.html, /forgeShot/);
  assert.match(r.html, /esm\.sh\/modern-screenshot@4\.7\.0/);
});
