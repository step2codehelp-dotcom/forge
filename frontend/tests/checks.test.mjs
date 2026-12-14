import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runChecks } from '../src/engine/checks.js';
import { handoff, pickFiles } from '../src/engine/prompts.js';
import templates from '../src/engine/templates.gen.js';

test('every template passes the checks', () => {
  for (const [id, t] of Object.entries(templates)) assert.deepEqual(runChecks(t.files), [], id);
});

test('broken projects are caught', () => {
  const a = Object.assign({}, templates['react-express-sqlite'].files);
  a['frontend/src/App.jsx'] = "import axios from 'axios';\nimport Card from './components/Card';\nconst k = import.meta.env.VITE_MAP_KEY;\nfetch('http://localhost:4000/api/x');\n" + a['frontend/src/App.jsx'];
  a['backend/app.js'] = a['backend/app.js'].replace("import express from 'express';", "import express from 'express';\nimport jwt from 'jsonwebtoken';\nconst s = process.env.JWT_SECRET;");
  a['README.md'] += '\nRun `npm run lint` to check.\n';
  const msgs = runChecks(a).map(p => p.check + ': ' + p.file + ' ' + p.message);
  const want = [/packages: frontend\/src\/App\.jsx uses the package "axios"/, /imports: frontend\/src\/App\.jsx imports "\.\/components\/Card"/,
    /env: frontend\/src\/App\.jsx reads the environment variable VITE_MAP_KEY/, /ports: frontend\/src\/App\.jsx calls the backend on port 4000/,
    /packages: backend\/app\.js uses the package "jsonwebtoken"/, /env: backend\/app\.js reads the environment variable JWT_SECRET/, /readme: .*npm run lint/];
  for (const w of want) assert.ok(msgs.some(m => w.test(m)), 'missing ' + w + '\n' + msgs.join('\n'));
  assert.equal(msgs.length, want.length, msgs.join('\n'));

  const b = Object.assign({}, templates['html-fastapi-sqlite'].files);
  b['backend/main.py'] = 'import requests\nfrom dotenv import load_dotenv\nfrom .missing import x\nimport os\nkey = os.getenv("API_KEY")\n' + b['backend/main.py'];
  const bm = runChecks(b).map(p => p.message);
  assert.ok(bm.some(m => /requests is missing from requirements\.txt/.test(m)), bm.join('\n'));
  assert.ok(bm.some(m => /python-dotenv is missing/.test(m)), bm.join('\n'));
  assert.ok(bm.some(m => /imports "\.missing"/.test(m)), bm.join('\n'));
  assert.ok(bm.some(m => /API_KEY/.test(m)), bm.join('\n'));

  const s = { 'index.html': '<link rel="stylesheet" href="style.css"><script src="app.js"></script>', 'style.css': '' };
  assert.deepEqual(runChecks(s).map(p => p.message), ['links to "app.js", but that file does not exist.']);
});

test('handoff includes plan, rules, files and error within budget', () => {
  const files = Object.assign({}, templates['react-express-sqlite'].files, { 'big.txt': 'x'.repeat(60000) });
  const picked = pickFiles(files, { step: 'Add a due date to items in backend/app.js and App.jsx' });
  assert.equal(picked[0], 'backend/app.js');
  assert.ok(picked.includes('frontend/src/App.jsx'));
  assert.ok(!picked.includes('big.txt') && !picked.includes('package-lock.json'));
  const h = handoff({ goal: 'To-do app', files, plan: [{ title: 'Schema', status: 'done' }, { title: 'API', status: 'todo' }], stepIndex: 1, stepTitle: 'API', error: 'TypeError: x' });
  assert.match(h, /- \[x\] 1\. Schema/);
  assert.match(h, /# FORGE\.md/);
  assert.match(h, /Do step 2 of 2: API/);
  assert.match(h, /# Last error\nTypeError: x/);
  assert.ok(h.length < 70000, 'about 12k tokens of files plus the rest: ' + h.length);
});

test('named imports that the other file does not export', () => {
  const files = {
    'frontend/src/api.js': 'export const notesApi = { list: () => fetch("/api/notes") };\nexport default notesApi;\n',
    'frontend/src/App.jsx': 'import { api } from "./api.js";\nimport notes, { notesApi as n } from "./api.js";\nimport Card from "./Card.jsx";\nexport default function App() { return null; }\n',
    'frontend/src/Card.jsx': 'export function Card() { return null; }\n',
    'frontend/src/ok.js': 'const x = 1, z = 2;\nexport { x as y, z };\nexport async function go() {}\n',
    'frontend/src/use.js': 'import { y, z, go } from "./ok.js";\nimport * as all from "./ok.js";\n',
    'frontend/src/cjs.js': 'module.exports = { a: 1 };\n',
    'frontend/src/use2.js': 'import { a } from "./cjs.js";\nimport { b } from "react";\n'
  };
  const p = runChecks(files).filter(x => x.check === 'imports');
  assert.equal(p.length, 2, JSON.stringify(p));
  assert.match(p[0].message, /^imports "api" from "\.\/api\.js", but frontend\/src\/api\.js does not export it \(it exports notesApi and a default\)/);
  assert.match(p[1].message, /^imports a default export \(Card\) from "\.\/Card\.jsx"/);
});

test('a component nothing imports is sent back to be wired in', () => {
  const files = {
    'frontend/index.html': '<div id="root"></div><script type="module" src="/src/main.jsx"></script>',
    'frontend/src/main.jsx': "import App from './App';\n",
    'frontend/src/App.jsx': "import BookList from './components/BookList';\nexport default function App() { return <BookList />; }\n",
    'frontend/src/components/BookList.jsx': "import Row from './list/Row.jsx';\nexport default function BookList() { return <Row />; }\n",
    'frontend/src/components/list/Row.jsx': 'export default function Row() { return null; }\n',
    'frontend/src/components/ConfirmDelete.jsx': 'export default function ConfirmDelete() { return null; }\n',
    'frontend/src/components/Book.test.jsx': '',
    'frontend/src/components/helpers.js': 'export const x = 1;\n'
  };
  const p = runChecks(files).filter(x => /no file imports/.test(x.message));
  assert.deepEqual(p.map(x => x.file), ['frontend/src/components/ConfirmDelete.jsx']);
});

test('a section left as "under construction" goes back to be built', () => {
  const files = { 'frontend/src/App.jsx': "export default function App({ view }) {\n  // TODO: not implemented in comments is fine\n  return view === 'team' ? <p>This section is under construction. Please check back later.</p> : <main>Home</main>;\n}\n" };
  const p = runChecks(files).filter(x => x.check === 'unfinished');
  assert.equal(p.length, 1);
  assert.match(p[0].message, /placeholder \("under construction"\)/);
  assert.deepEqual(runChecks({ 'frontend/src/App.jsx': "// not implemented yet\nexport default function App() { return <main>Coming soon: our new menu</main>; }\n" }).filter(x => x.check === 'unfinished'), [], 'comments and a real "coming soon" line are fine');
  assert.deepEqual(runChecks({ 'backend/app.js': "res.status(501).json({ error: 'Not implemented' });\n" }).filter(x => x.check === 'unfinished'), [], 'the server is not the screen');
});


test('a script that looks up IDs the page does not have goes back to be fixed', () => {
  // As in a live build: the page was written with menu-toggle, the script later with menuToggle.
  const page = '<!doctype html><html><body><button id="menu-toggle">Menu</button><div id="booking-modal" hidden></div><form id="booking-form"></form>' +
    '<script src="app.js"></script></body></html>';
  const script = "const t = document.getElementById('menuToggle');\nconst m = document.querySelector('#bookingModal');\n" +
    "const f = document.getElementById('bookingForm');\nt.addEventListener('click', () => m.hidden = false);\n";
  const p = runChecks({ 'index.html': page, 'app.js': script }).filter(x => x.check === 'ids');
  assert.equal(p.length, 1);
  assert.equal(p[0].file, 'app.js');
  assert.match(p[0].message, /^looks up every element ID it uses, but none of them is on the page: #menuToggle \(the page has #menu-toggle\), #bookingForm \(the page has #booking-form\), #bookingModal \(the page has #booking-modal\)\./);
  assert.match(p[0].message, /Use the exact IDs the page has/);

  // Matching IDs, IDs the script makes itself, and one lookup for an element made later are all fine.
  const ok = "const t = document.getElementById('menu-toggle');\nconst d = document.createElement('div'); d.id = 'toast';\n" +
    "document.body.append(d);\ndocument.getElementById('toast').textContent = 'Saved';\ndocument.querySelector('#booking-form .btn');\n" +
    "const later = document.getElementById('results-table');\n";
  assert.deepEqual(runChecks({ 'index.html': page, 'app.js': ok }).filter(x => x.check === 'ids'), []);
  // React mounts on #root from index.html; the server's files are not the page.
  assert.deepEqual(runChecks({ 'frontend/index.html': '<div id="root"></div>', 'frontend/src/main.jsx': "createRoot(document.getElementById('root'));\n",
    'backend/app.js': "document.getElementById('a'); document.getElementById('b');\n" }).filter(x => x.check === 'ids'), []);
});
