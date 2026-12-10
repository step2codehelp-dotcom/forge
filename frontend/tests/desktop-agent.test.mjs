import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookups, stripLookups, runCommands, testCommand, createAgent } from '../src/desktop-agent.js';

test('lookup requests are found in order and stripped from the shown answer', () => {
  const a = 'Let me look.\n<<<FIND>>>calcTotal<<<END FIND>>>\n<<<READ path="src/cart.js" lines="10-40">>>\n<<<LIST path="src">>>\n<<<READ path=\'bad\'>>>\n<<<LIST>>>';
  const r = lookups(a);
  assert.deepEqual(r.map(x => x.kind), ['find', 'read', 'list', 'list']);
  assert.equal(r[0].query, 'calcTotal');
  assert.deepEqual([r[1].path, r[1].start, r[1].end], ['src/cart.js', 10, 40]);
  assert.equal(r[2].path, 'src');
  assert.equal(r[3].path, '');
  assert.equal(lookups('<<<READ path="a.js">>>')[0].start, null);
  assert.equal(stripLookups(a).includes('<<<FIND'), false);
  assert.equal(stripLookups(a).startsWith('Let me look.'), true);
  // A FIND still being written is hidden too.
  assert.equal(stripLookups('Ok\n<<<FIND>>>half').trim(), 'Ok');
});

test('RUN commands: closed blocks only, first line, no repeats', () => {
  const a = '<<<RUN>>>npm install<<<END RUN>>>\n<<<RUN>>>\nnpm test\n<<<END RUN>>>\n<<<RUN>>>npm test<<<END RUN>>>\n<<<RUN>>>open';
  assert.deepEqual(runCommands(a), ['npm install', 'npm test']);
  assert.deepEqual(runCommands(''), []);
});

test('the test command comes from package.json or pytest files', () => {
  assert.deepEqual(testCommand({ 'package.json': '{"scripts":{"test":"node --test"}}' }), { cmd: 'npm test', install: 'npm install' });
  assert.equal(testCommand({ 'package.json': '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}' }), null);
  assert.equal(testCommand({ 'package.json': 'not json' }), null);
  assert.deepEqual(testCommand({ 'requirements.txt': 'flask', 'tests/test_app.py': '' }), { cmd: 'python -m pytest', install: 'pip install -r requirements.txt' });
  assert.equal(testCommand({ 'index.html': '' }), null);
});

// A stand-in for desktop-ui.js and app.js.
function harness(opts) {
  const o = opts || {};
  const log = [];
  const steps = [];
  const chat = { id: 'c1', ws: { files: Object.assign({}, o.files || {}), order: Object.keys(o.files || {}) } };
  const core = {
    D: {
      tools: {
        search: async (pid, q) => { log.push('find ' + q); return { matches: [{ path: 'src/a.js', line: 3, column: 1, text: 'const total = 1;' }], filesSearched: 9, truncated: false }; },
        readFile: async (pid, p, s, e) => { log.push('read ' + p); return { path: p, startLine: s || 1, endLine: e || 2, totalLines: 2, content: 'line1\nline2\n', truncated: false }; },
        listFiles: async (pid, folder) => { log.push('list ' + (folder || '')); return { folder: folder || '', entries: [{ path: 'src/a.js', kind: 'file', size: 2048 }, { path: 'src/lib', kind: 'dir', size: null }], truncated: false }; }
      },
      fs: { readText: async (pid, p) => ({ content: 'from disk ' + p }) },
      codemap: { build: async () => ({ text: 'src/a.js: total()' }) },
      forgemd: { context: async () => ({ prompt: 'Draft FORGE.md' }) }
    },
    linked: () => (o.unlinked ? null : 'p1'),
    sync: async () => { log.push('sync'); },
    addFile: (c, p, content) => { c.ws.files[p] = content; c.ws.order.push(p); },
    exec: async (c, cmd, cwd, x) => {
      log.push('exec ' + cmd + (x.approval ? ' (' + x.approval + ')' : ''));
      const next = (o.results || []).shift();
      return next || { code: 0, output: 'ok', approval: 'once' };
    }
  };
  const agent = createAgent(core);
  const h = {
    step: (label, detail) => { const st = { label: label, detail: detail, status: 'running' }; steps.push(st); return st; },
    end: (st, status, detail) => { st.status = status || 'done'; if (detail != null) st.detail = detail; },
    render: () => {}, check: () => {}, signal: null
  };
  return { chat, core, agent, h, log, steps };
}

test('prepare: lookups and RUN allowed, code map for big projects only', async () => {
  const small = harness({ files: { 'a.js': 'x' } });
  const base = { system: 'Rules\n- Do not write RUN blocks: commands cannot run in the browser.\nEnd', prompt: '# Goal\nx\n\n# Your task now\nDo it', label: 'Making the change' };
  const o1 = await small.agent.prepare(small.chat, base);
  assert.match(o1.system, /<<<FIND>>>/);
  assert.match(o1.system, /Commands can run in this desktop app/);
  assert.doesNotMatch(o1.system, /commands cannot run in the browser/);
  assert.doesNotMatch(o1.prompt, /Code map/);
  const files = {};
  for (let i = 0; i < 50; i++) files['src/f' + i + '.js'] = 'export const a' + i + ' = 1;\n';
  const big = harness({ files: files });
  const o2 = await big.agent.prepare(big.chat, base);
  assert.match(o2.prompt, /# Code map[\s\S]*src\/a\.js: total\(\)[\s\S]*# Your task now/);
  // Not linked to a folder: unchanged.
  const none = harness({ unlinked: true });
  assert.equal(await none.agent.prepare(none.chat, base), base);
});

test('lookup rounds: results go back to the model until it makes the change', async () => {
  const t = harness({ files: { 'src/a.js': 'old' } });
  const prompts = [];
  const answers = ['<<<FILE path="src/a.js">>>\nnew\n<<<END FILE>>>\nDone.'];
  t.h.turn = async o => { prompts.push(o.prompt); return { text: answers.shift(), prose: 'Done.', changed: ['src/a.js'], failures: [], usage: { in: 5, out: 5 } }; };
  const first = { text: 'Looking.\n<<<FIND>>>total<<<END FIND>>><<<READ path="src/b.js">>><<<LIST path="src/">>>', prose: 'Looking.', changed: [], failures: [], usage: { in: 10, out: 2 } };
  const res = await t.agent.lookupRounds(t.chat, { prompt: 'TASK', label: 'Making the change' }, first, t.h);
  assert.deepEqual(t.log.filter(x => !x.startsWith('sync')), ['find total', 'read src/b.js', 'list src']);
  assert.match(prompts[0], /^TASK[\s\S]*## FIND "total": 1 match in 1 file\nsrc\/a\.js:3: const total = 1;[\s\S]*## READ src\/b\.js \(whole file, 2 lines\)[\s\S]*## LIST src: 2 entries\nsrc\/a\.js \(2 KB\)\nsrc\/lib\//);
  assert.deepEqual(res.changed, ['src/a.js']);
  assert.deepEqual(res.usage, { in: 15, out: 7 });
  // The file it read is loaded into the editor so EDIT blocks can apply.
  assert.equal(t.chat.ws.files['src/b.js'], 'from disk src/b.js');
  assert.deepEqual(t.steps.map(s => s.label), ['Searching the code', 'Reading src/b.js', 'Listing src']);
});

test('lookup rounds stop after 4 rounds and the last prompt says to stop looking', async () => {
  const t = harness();
  const prompts = [];
  t.h.turn = async o => { prompts.push(o.prompt); return { text: 'more <<<FIND>>>x<<<END FIND>>>', prose: 'more', changed: [], failures: [] }; };
  const res = await t.agent.lookupRounds(t.chat, { prompt: 'TASK', label: 'L' }, { text: '<<<FIND>>>x<<<END FIND>>>', changed: [], failures: [] }, t.h);
  assert.equal(prompts.length, 4);
  assert.match(prompts[3], /No more lookups/);
  assert.equal(res.text.includes('<<<FIND'), false);
});

test('test loop: a failing test gets up to 3 fix rounds, approving once', async () => {
  const fail = { code: 1, output: 'AssertionError: expected 3 to equal 4', approval: 'once' };
  const t = harness({ files: { 'package.json': '{"scripts":{"test":"node --test"}}' }, results: [fail, { code: 1, output: 'still', approval: 'once' }, { code: 0, output: 'pass', approval: 'once' }] });
  const fixes = [];
  t.h.text = '';
  t.h.fix = async (req, label) => { fixes.push([req, label]); return { text: 'fixed' }; };
  const r = await t.agent.testLoop(t.chat, t.h);
  assert.deepEqual(r, { ok: true, text: '`npm test` passes after 2 fix rounds.' });
  assert.deepEqual(t.log, ['exec npm test', 'exec npm test (once)', 'exec npm test (once)']);
  assert.equal(fixes.length, 2);
  assert.match(fixes[0][0], /exited with code 1[\s\S]*AssertionError/);
  assert.match(fixes[1][1], /round 2 of 3/);
});

test('test loop: gives up after 3 fix rounds', async () => {
  const fail = () => ({ code: 1, output: 'nope', approval: 'once' });
  const t = harness({ files: { 'package.json': '{"scripts":{"test":"jest"}}' }, results: [fail(), fail(), fail(), fail(), fail()] });
  let n = 0;
  t.h.text = '';
  t.h.fix = async () => { n++; return { text: '' }; };
  const r = await t.agent.testLoop(t.chat, t.h);
  assert.equal(n, 3);
  assert.equal(r.ok, false);
  assert.match(r.text, /still fails after 3 fix rounds/);
  assert.equal(t.log.length, 4);
});

test('test loop: missing packages are installed once without a fix round', async () => {
  const t = harness({ files: { 'package.json': '{"scripts":{"test":"jest"}}' }, results: [
    { code: 1, output: "'jest' is not recognized as an internal or external command", approval: 'once' },
    { code: 0, output: 'added 300 packages', approval: 'once' },
    { code: 0, output: 'pass' }] });
  t.h.text = '';
  t.h.fix = async () => { throw new Error('no fix expected'); };
  const r = await t.agent.testLoop(t.chat, t.h);
  assert.equal(r.ok, true);
  assert.deepEqual(t.log, ['exec npm test', 'exec npm install', 'exec npm test (once)']);
});

test('test loop: denied, refused and nothing to run', async () => {
  const d = harness({ files: { 'package.json': '{"scripts":{"test":"jest"}}' }, results: [{ denied: true }] });
  d.h.text = ''; d.h.fix = async () => ({});
  assert.deepEqual(await d.agent.testLoop(d.chat, d.h), { ok: false, text: 'You chose not to run `npm test`.' });
  const f = harness({ results: [{ refused: true, reason: 'Deleting files is blocked.' }] });
  f.h.text = 'Check: <<<RUN>>>rm -rf build<<<END RUN>>>'; f.h.fix = async () => ({});
  assert.match((await f.agent.testLoop(f.chat, f.h)).text, /didn't run `rm -rf build`: Deleting files is blocked/);
  const none = harness({ files: { 'index.html': '' } });
  none.h.text = ''; none.h.fix = async () => ({});
  assert.equal(await none.agent.testLoop(none.chat, none.h), null);
  // Servers never end, so the loop doesn't start them.
  const srv = harness();
  srv.h.text = '<<<RUN>>>npm run dev<<<END RUN>>>'; srv.h.fix = async () => ({});
  assert.equal(await srv.agent.testLoop(srv.chat, srv.h), null);
  assert.deepEqual(srv.log, []);
});

test('FORGE.md draft is read from the answer', () => {
  const t = harness();
  const a = 'Here:\n<<<FILE path="FORGE.md">>>\n# FORGE.md\n## Stack\nNode\n<<<END FILE>>>\nDone.';
  assert.equal(t.agent.forgeDraftFrom(a), '# FORGE.md\n## Stack\nNode\n');
  assert.equal(t.agent.forgeDraftFrom('<<<FILE path="FORGE.md">>>\n# FORGE'), null);
  assert.equal(t.agent.forgeDraftFrom('<<<FILE path="FORGE.md">>>\n# FORGE', true), '# FORGE');
});
