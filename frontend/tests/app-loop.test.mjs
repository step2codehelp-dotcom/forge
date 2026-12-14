// The desktop agent's run-the-app loop: install, start, check the page and API routes, fix, run again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../src/desktop-agent.js';

const NODE_FILES = {
  'package.json': JSON.stringify({ scripts: { dev: 'concurrently "npm:dev:api" "npm:dev:frontend"', 'dev:frontend': 'vite' } }),
  'vite.config.js': 'export default { server: { port: 5173, proxy: { "/api": "http://localhost:3001" } } }',
  '.env.example': 'PORT=3001\n',
  'backend/app.js': "app.get('/api/health', h);\napp.get('/api/items', list);\napp.get('/api/items/:id', one);\napp.post('/api/items', add);",
  'frontend/src/api.js': "app.get('/api/not-a-route', x);"
};
const PY_FILES = {
  'requirements.txt': 'fastapi\nuvicorn\n',
  'backend/main.py': '@app.get("/api/health")\ndef h(): ...\n@app.get("/api/items")\ndef items(): ...\n@app.get("/api/items/{item_id}")\ndef one(item_id): ...',
  '.env.example': 'PORT=8000\n'
};

// runs: what each start of the app does: { out, exit (code: it stops at once), routes: { path: status } }.
function harness(opts) {
  const o = opts || {};
  const log = [], steps = [], disk = Object.assign({}, o.disk || {});
  const chat = { id: 'c1', ws: { files: Object.assign({}, o.files), order: Object.keys(o.files) } };
  let live = null, serves = 0;
  const notFound = () => { const e = new Error('missing'); e.code = 'not_found'; return e; };
  const core = {
    windows: true, appStartMs: o.startMs,
    D: {
      fs: {
        readText: async (pid, p) => { if (disk[p] == null) throw notFound(); return { content: disk[p] }; },
        writeText: async (pid, p, c) => { log.push('write ' + p); disk[p] = c; }
      },
      probe: {
        get: async url => {
          const u = new URL(url);
          if (o.taken && u.port === String(o.taken)) return { status: 200, body: 'someone else' };
          if (!live || !live.running) return { status: null, error: 'connection refused' };
          if (live.routes && live.routes[u.pathname] === null) return { status: null, error: 'connection refused' };
          const st = (live.routes || {})[u.pathname];
          if (st == null) return { status: u.pathname === '/' ? 200 : 404, body: '' };
          log.push('probe ' + u.pathname + ' ' + st);
          return { status: st, body: st >= 500 ? '{"error":"boom"}' : '[]' };
        }
      },
      run: { stop: async id => { log.push('stop ' + id); if (live) live.running = false; } }
    },
    linked: () => (o.unlinked ? null : 'p1'),
    sync: async () => { log.push('sync'); },
    addFile: () => {},
    exec: async (c, cmd, cwd, x) => {
      log.push('exec ' + cmd);
      if (/npm install/.test(cmd)) disk['node_modules/.package-lock.json'] = '{}';
      if (/-m venv/.test(cmd)) disk['.venv/pyvenv.cfg'] = 'home';
      const next = (o.execResults || {})[cmd];
      return next || { code: 0, output: 'ok', approval: x.approval || 'once' };
    },
    serve: async (c, cmd) => {
      log.push('serve ' + cmd);
      if (o.deny) return { denied: true };
      const spec = (o.runs || [])[serves++] || {};
      live = { id: 'run' + serves, out: spec.out || '', running: spec.exit == null, code: spec.exit == null ? null : spec.exit, routes: spec.routes };
      return { run: live, approval: 'once' };
    }
  };
  const agent = createAgent(core);
  const fixes = [];
  const h = {
    step: (label, detail) => { const st = { label: label, detail: detail, status: 'running' }; steps.push(st); return st; },
    end: (st, status, detail) => { st.status = status || 'done'; if (detail != null) st.detail = detail; },
    render: () => {}, check: () => {}, signal: null,
    fix: async (req, label) => { fixes.push([req, label]); if (o.onFix) o.onFix(chat); return { text: '' }; }
  };
  return { chat, agent, h, log, steps, fixes, disk };
}

test('apiRoutes: GET routes under /api without parameters, health last, not the frontend', () => {
  const a = harness({ files: {} }).agent;
  assert.deepEqual(a.apiRoutes(NODE_FILES), ['/api/items', '/api/health']);
  assert.deepEqual(a.apiRoutes(PY_FILES), ['/api/items', '/api/health']);
  assert.deepEqual(a.apiRoutes({ 'index.html': '' }), []);
});

test('app loop: installs, starts, checks the page and routes, stops the app', async () => {
  const t = harness({ files: NODE_FILES, runs: [{ out: '  ➜  Local:   http://localhost:5173/\n' }] });
  const r = await t.agent.appLoop(t.chat, t.h);
  assert.deepEqual(r, { ok: true, text: 'Forge ran the app (`npm run dev`): the page and 2 API routes answered without errors.' });
  assert.deepEqual(t.log.filter(l => !/^probe/.test(l)), ['write .env', 'exec npm install', 'serve npm run dev', 'stop run1']);
  assert.equal(t.disk['.env'], 'PORT=3001\n');
  assert.deepEqual(t.steps.map(s => s.label + ': ' + s.status), ['Running npm install: done', 'Starting the app: done', 'Checking the app: done']);
  // A second check installs again only when package.json changes.
  const again = await t.agent.appLoop(t.chat, t.h);
  assert.equal(again.ok, true);
  assert.ok(!t.log.slice(4).includes('exec npm install'));
});

test('app loop: a failing route is fixed and checked again', async () => {
  const t = harness({ files: NODE_FILES, runs: [
    { out: 'TypeError: db.all is not a function\n    at list (backend/app.js:9:20)\n', routes: { '/api/items': 500 } },
    { out: '' }] });
  const r = await t.agent.appLoop(t.chat, t.h);
  assert.equal(r.ok, true);
  assert.match(r.text, /after 1 fix round\.$/);
  assert.equal(t.fixes.length, 1);
  assert.match(t.fixes[0][0], /GET \/api\/items answered 500/);
  assert.match(t.fixes[0][0], /TypeError: db\.all is not a function/);
  assert.match(t.fixes[0][1], /round 1 of 3/);
  assert.equal(t.log.filter(l => l === 'exec npm install').length, 1);
  assert.deepEqual(t.log.filter(l => /^stop/.test(l)), ['stop run1', 'stop run2']);
});

test('app loop: Python gets a .venv, runs without --reload, and a crash at start is fixed', async () => {
  const t = harness({ files: PY_FILES, runs: [
    { out: 'Traceback (most recent call last):\nModuleNotFoundError: No module named "backend.models"\n', exit: 1 },
    { out: 'Uvicorn running on http://127.0.0.1:8000' }] });
  const r = await t.agent.appLoop(t.chat, t.h);
  assert.equal(r.ok, true, r.text);
  assert.deepEqual(t.log.filter(l => /^(exec|serve)/.test(l)), [
    'exec python -m venv .venv',
    'exec .venv\\Scripts\\python -m pip install -r requirements.txt',
    'serve .venv\\Scripts\\python -m uvicorn backend.main:app --port 8000',
    'serve .venv\\Scripts\\python -m uvicorn backend.main:app --port 8000']);
  assert.match(t.fixes[0][0], /stopped before it answered \(exit code 1\)/);
  assert.match(t.fixes[0][0], /ModuleNotFoundError/);
});

test('app loop: a watcher that keeps running after a crash is not waited on for long', async () => {
  const t = harness({ files: PY_FILES, disk: { '.venv/pyvenv.cfg': 'x' }, runs: [
    { out: 'INFO: Will watch for changes\nERROR: Error loading ASGI app. Could not import module "backend.main".\n', routes: { '/': null } },
    { out: '' }] });
  // Nothing answers on the first run, though the process is still alive.
  const started = Date.now();
  const r = await t.agent.appLoop(t.chat, t.h);
  assert.equal(r.ok, true, r.text);
  assert.ok(Date.now() - started < 30000);
  assert.match(t.fixes[0][0], /printed an error as it started, and nothing answers on http:\/\/localhost:8000/);
  assert.match(t.fixes[0][0], /Error loading ASGI app/);
});

test('app loop: an app that answers nothing and prints no error gets one fix round', async () => {
  const quiet = { out: 'Server ready', routes: { '/': null } };
  const t = harness({ files: PY_FILES, disk: { '.venv/pyvenv.cfg': 'x' }, startMs: 1500, runs: [quiet, quiet, quiet] });
  const r = await t.agent.appLoop(t.chat, t.h);
  assert.equal(t.fixes.length, 1);
  assert.match(t.fixes[0][0], /running but nothing answered on http:\/\/localhost:8000 within 2 seconds/);
  assert.equal(r.ok, false);
  assert.match(r.text, /nothing answers on its port, and its output shows no error/);
});

test('app loop: gives up after 3 fix rounds', async () => {
  const bad = { routes: { '/api/items': 500 } };
  const t = harness({ files: NODE_FILES, runs: [bad, bad, bad, bad, bad] });
  const r = await t.agent.appLoop(t.chat, t.h);
  assert.equal(r.ok, false);
  assert.match(r.text, /still has problems after 3 fix rounds: GET \/api\/items answered 500/);
  assert.equal(t.fixes.length, 3);
});

test('app loop: a busy port, Deny, a failed install, and nothing to run', async () => {
  const busy = harness({ files: PY_FILES, taken: 8000 });
  const b = await busy.agent.appLoop(busy.chat, busy.h);
  assert.match(b.text, /Port 8000 is in use by another program/);
  assert.ok(!busy.log.some(l => /^serve/.test(l)));
  // Vite moves to the next port by itself, so its port being taken is fine.
  const vite = harness({ files: NODE_FILES, taken: 5173, runs: [{ out: 'Port 5173 is in use, trying another one...\n  ➜  Local:   http://localhost:5174/\n' }] });
  assert.equal((await vite.agent.appLoop(vite.chat, vite.h)).ok, true);
  const deny = harness({ files: NODE_FILES, deny: true });
  assert.match((await deny.agent.appLoop(deny.chat, deny.h)).text, /You chose not to run `npm run dev`/);
  const net = harness({ files: NODE_FILES, execResults: { 'npm install': { code: 1, output: 'npm ERR! code ENOTFOUND\nnpm ERR! getaddrinfo ENOTFOUND registry.npmjs.org' } } });
  assert.match((await net.agent.appLoop(net.chat, net.h)).text, /couldn't be downloaded/);
  assert.equal(net.fixes.length, 0);
  const broken = harness({ files: NODE_FILES, execResults: { 'npm install': { code: 1, output: 'npm ERR! ERESOLVE could not resolve' } }, onFix: c => { c.ws.files['package.json'] = c.ws.files['package.json'].replace('vite', 'vite ') ; } });
  const br = await broken.agent.appLoop(broken.chat, broken.h);
  assert.equal(broken.fixes.length, 3);
  assert.match(broken.fixes[0][0], /`npm install` failed \(exit code 1\)[\s\S]*ERESOLVE/);
  assert.equal(br.ok, false);
  assert.equal(await harness({ files: { 'index.html': '<h1>x</h1>' } }).agent.appLoop({ id: 'c', ws: { files: { 'index.html': '<h1>x</h1>' } } }, {}), null);
  const un = harness({ files: NODE_FILES, unlinked: true });
  assert.equal(await un.agent.appLoop(un.chat, un.h), null);
});
