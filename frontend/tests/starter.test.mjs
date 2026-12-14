import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startPlan, startNeeds, starterFiles, readmeWithStart, withStarter } from '../src/engine/starter.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates');
function template(name, dir = join(ROOT, name), acc = {}) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === 'node_modules') continue;
    if (statSync(p).isDirectory()) template(name, p, acc); else acc[p.slice(join(ROOT, name).length + 1).replace(/\\/g, '/')] = readFileSync(p, 'utf8');
  }
  return acc;
}
const labels = cmd => new Set((cmd.match(/^:([a-z_]+)$/gm) || []).map(l => l.slice(1)));
const gotos = cmd => new Set((cmd.match(/(?:goto|call) :([a-z_]+)/g) || []).map(g => g.split(':')[1]).filter(l => l !== 'eof'));

test('each template gets the right way to start', () => {
  assert.deepEqual(startPlan(template('html-fastapi-sqlite')), { kind: 'python', req: 'requirements.txt', run: ['run.py'], seed: ['-m', 'backend.seed'], defaultPort: 8000 });
  const r = startPlan(template('react-express-sqlite'));
  assert.deepEqual(r, { kind: 'node', min: [22, 13], script: 'dev', seed: true, docker: false, port: 5173, defaultPort: 3001 });
  assert.equal(startPlan(template('react-express-postgres')).docker, true);
  assert.deepEqual(startPlan({ 'frontend/index.html': '<h1>x</h1>' }), { kind: 'static', dir: 'frontend', page: 'index.html' });
  assert.equal(startNeeds(startPlan(template('react-express-postgres'))), 'Node.js 22.13 or newer and Docker Desktop');
  // Shapes Forge can't start reliably: the README's steps instead.
  assert.equal(startPlan({ 'package.json': '{"scripts":{"test":"x"}}' }), null);
  assert.equal(startPlan({ 'package.json': 'not json' }), null);
  assert.equal(startPlan({ 'package.json': '{"scripts":{"dev":"vite"}}', 'requirements.txt': 'fastapi' }), null);
  assert.equal(startPlan({ 'requirements.txt': 'requests' }), null);
  assert.equal(startPlan({}), null);
});

test('start.cmd: Windows line endings, every jump has its label, and the app keeps its own PORT', () => {
  for (const t of ['html-fastapi-sqlite', 'react-express-sqlite', 'react-express-postgres']) {
    const cmd = starterFiles(template(t), 'My App')['start.cmd'];
    assert.ok(!/[^\r]\n/.test(cmd), t + ': LF without CR');
    for (const g of gotos(cmd)) assert.ok(labels(cmd).has(g), t + ': no label :' + g);
    assert.doesNotMatch(cmd, /set "PORT=/, t);
    assert.match(cmd, /cd \/d "%~dp0"/);
    // npm is a batch file itself: without "call" the script would end after it.
    for (const line of cmd.split('\r\n')) if (/\bnpm (install|run)\b/.test(line)) assert.match(line, /^call npm /, t + ': ' + line);
  }
  const node = starterFiles(template('react-express-sqlite'), 'x')['start.cmd'];
  assert.match(node, /process\.exit\(a>22\|\|\(a===22&&b>=13\)\?0:1\)/);
  assert.match(node, /set "APP_PORT=5173"\r\n/);
  assert.match(starterFiles(template('react-express-postgres'), 'x')['start.cmd'], /docker compose up -d --wait/);
  assert.match(starterFiles(template('html-fastapi-sqlite'), 'x')['start.cmd'], /"\.venv\\Scripts\\python\.exe" run\.py/);
});

test('start.sh: Unix line endings, runs with sh, and the app keeps its own PORT', () => {
  for (const t of ['html-fastapi-sqlite', 'react-express-sqlite', 'react-express-postgres']) {
    const sh = starterFiles(template(t), 'My App')['start.sh'];
    assert.ok(!sh.includes('\r\n'), t);
    assert.ok(sh.startsWith('#!/bin/sh\n'));
    assert.doesNotMatch(sh, /^\s*PORT=/m, t);
    assert.doesNotMatch(sh, /\[\[ |\bfunction\b|\blocal\b|\bsource /, t + ': bash-only syntax');
  }
});

test('names in the window are safe, and the project\'s own start files are kept', () => {
  const cmd = starterFiles({ 'frontend/index.html': 'x' }, 'Tom & Jerry <todo> 100%')['start.cmd'];
  assert.match(cmd, /^title Tom Jerry todo 100$/m);
  const own = starterFiles({ 'frontend/index.html': 'x', 'start.cmd': 'mine' }, 'x');
  assert.deepEqual(Object.keys(own), ['start.sh']);
});

test('the README gets a quick start, once', () => {
  const r = readmeWithStart('# My App\n\nMade with Forge.\n\n## What you need\n\n- Node\n');
  assert.match(r, /Made with Forge\.\n\n## Quick start\n\nOn Windows, double-click \*\*start\.cmd\*\*/);
  assert.ok(r.indexOf('## Quick start') < r.indexOf('## What you need'));
  assert.equal(readmeWithStart(r), r);
  assert.match(readmeWithStart('# Only a title'), /# Only a title\n\n## Quick start/);
  const z = withStarter(template('react-express-sqlite'), 'app');
  assert.deepEqual(z.exec, ['start.sh']);
  assert.ok(z.files['start.cmd'] && z.files['README.md'].includes('## Quick start'));
  assert.deepEqual(withStarter({ 'notes.txt': 'x' }, 'app'), { files: { 'notes.txt': 'x' }, exec: [] });
});
