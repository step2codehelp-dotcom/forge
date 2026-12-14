// What the agent gets in Forge for Windows, for projects that live in a folder (plan sections 9.4
// and 10). Created by desktop-ui.js; app.js calls it from its turn loop.
// - Lookups (task 43): the model can ask to FIND text, READ a file or LIST a folder. Forge runs
//   them on the project folder and continues the same turn with the results.
// - Code map (task 42): big projects get the tree-sitter map of every file in the prompt.
// - FORGE.md (task 44): a first draft for opened folders, saved when the user confirms it.
// - Run-fix loop (task 46): after a change, run the project's tests with the user's OK, fix what
//   fails and run again, at most 3 fix rounds.
// - Run-the-app loop: after a build or a change, install what the app needs, start it, check that
//   its page and API routes answer, read its output for errors, fix and run again (3 fix rounds).
import { parseBlocks, cleanPath } from './engine/blocks.js';
import { startPlan } from './engine/starter.js';

const FIND_RE = /<<<FIND>>>([\s\S]*?)<<<END FIND>>>/g;
const READ_RE = /<<<READ\s+path\s*=\s*"([^"\n]+)"(?:\s+lines\s*=\s*"\s*(\d+)\s*-\s*(\d+)\s*")?\s*>>>/g;
const LIST_RE = /<<<LIST(?:\s+path\s*=\s*"([^"\n]*)")?\s*>>>/g;
const ANY_RE = /<<<FIND>>>[\s\S]*?(?:<<<END FIND>>>|$)|<<<READ\s[^\n]*?>>>|<<<LIST(?:\s[^\n]*?)?>>>/g;
const MAX_LOOKUP_ROUNDS = 4;     // answers that may ask for lookups before they must make the change
const MAX_REQUESTS = 6;          // lookups per answer
const ROUND_CHARS = 24000;       // lookup results sent back per round
const NOTES_CHARS = 60000;       // all lookup results in one prompt
const MAP_WHEN_FILES = 40, MAP_WHEN_CHARS = 40000, MAP_CHARS = 16000;
const TEST_FIX_ROUNDS = 3;       // plan 9.4: "at most 3 rounds"
const OUTPUT_TAIL = 6000;
const CHECK_MS = 5 * 60000, INSTALL_MS = 10 * 60000;   // Forge stops a command that runs longer
// Servers and watchers never end on their own: the loop doesn't run them.
const LONG_RUNNING = /^(npm|pnpm|yarn)\s+(run\s+)?(start|dev|serve|watch)\b|^npx\s+(vite|next|nodemon)\b|\buvicorn\b|\bflask\s+run\b|manage\.py\s+runserver|^python\s+(run|app|main|server)\.py\b|^docker\s+compose\s+up(?!.*\s-d\b)|--watch\b/i;
const INSTALL = /^(npm\s+(install|ci|i)\b|pnpm\s+install|yarn(\s+install)?$|pip\s+install|python\s+-m\s+pip\s+install)/i;

const BROWSER_RUN_RULE = '- Do not write RUN blocks: commands cannot run in the browser.';
const RUN_RULE = [
  '- Commands can run in this desktop app. If your change should be checked by a command (tests or a build), end the answer with ONE RUN block, for example:',
  '<<<RUN>>>',
  'npm test',
  '<<<END RUN>>>',
  '  Forge shows the command to the user before it runs. Never RUN servers that keep running (npm start, npm run dev) or anything that deletes files.'
].join('\n');
const LOOKUP_RULES = [
  'This project is a folder on the user\'s computer, and not every file is shown to you. Before you change code you have not seen, look it up.',
  'Write any of these requests, then end your answer. Forge sends the results and you continue:',
  '<<<FIND>>>text to find<<<END FIND>>>   every line that contains the text, in all project files (plain text, not a pattern)',
  '<<<READ path="src/app.js" lines="1-200">>>   a file, or only those lines (leave out lines for the whole file)',
  '<<<LIST path="src">>>   the files in a folder (path="" for the top folder)',
  'Ask for at most ' + MAX_REQUESTS + ' things at a time. Never EDIT a file you have not read: SEARCH must copy its current text exactly.'
].join('\n');
const FORGE_SYSTEM = [
  'You are Forge, a coding agent. You write FORGE.md, the short rules file that Forge sends with every request about a project.',
  'Use only facts from the material you are given. Reply with one block:',
  '<<<FILE path="FORGE.md">>>',
  '...the file...',
  '<<<END FILE>>>',
  'then one short sentence.'
].join('\n');

// Run-the-app loop
const APP_FIX_ROUNDS = 3;
const APP_START_MS = 120000;     // the app has this long to answer after it starts
const APP_ROUTES = 5;            // API routes checked
const APP_ERROR_WAIT = 8000;     // a watcher (uvicorn --reload, node --watch) keeps running after a crash
const APP_API_WAIT = 30000;      // the page (Vite) can answer before the API server behind it is up
// The dev server could not reach the API behind it (yet).
const PROXY_FAIL = /proxy error|ECONNREFUSED|socket hang up/gi;
// Lines in an app's output that mean something broke (not warnings).
const APP_ERROR = /Traceback \(most recent call last\)|\b(?:SyntaxError|ReferenceError|TypeError|RangeError|ModuleNotFoundError|ImportError|NameError|AttributeError|KeyError|IndentationError|sqlite3\.\w+Error)\b|Unhandled(?:PromiseRejection| exception| error)|\bERR_[A-Z_]{4,}\b|\[vite\] (?:Internal server error|Pre-transform error)|Failed to (?:compile|resolve import|load)|Error: Cannot find module|\berror TS\d+|Internal Server Error|Failed running '|Error loading ASGI app|Application startup failed/i;
const PORT_BUSY = /EADDRINUSE|address already in use|Only one usage of each socket address|port \d+ is (?:already )?in use/i;
const NETWORK = /\b(?:ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED)\b|getaddrinfo|Could not fetch URL|Failed to establish a new connection|network is unreachable/i;

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
const stripAnsi = s => String(s || '').replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n');
const tail = (s, n) => (s.length > n ? '…\n' + s.slice(s.length - n) : s);

/** The lookups an answer asks for, in order. */
export function lookups(text) {
  const s = String(text || ''), out = [];
  let m;
  FIND_RE.lastIndex = 0;
  while ((m = FIND_RE.exec(s))) if (m[1].trim()) out.push({ at: m.index, kind: 'find', query: m[1].trim() });
  READ_RE.lastIndex = 0;
  while ((m = READ_RE.exec(s))) out.push({ at: m.index, kind: 'read', path: m[1].trim(), start: m[2] ? +m[2] : null, end: m[3] ? +m[3] : null });
  LIST_RE.lastIndex = 0;
  while ((m = LIST_RE.exec(s))) out.push({ at: m.index, kind: 'list', path: (m[1] || '').trim() });
  return out.sort((a, b) => a.at - b.at);
}
/** The answer without lookup requests (what the chat shows). */
export function stripLookups(text) { return String(text || '').replace(ANY_RE, '').replace(/\n{3,}/g, '\n\n'); }
/** Commands in RUN blocks, in order, without repeats. */
export function runCommands(text) {
  return Array.from(new Set(parseBlocks(text || '').runs.filter(r => r.closed && r.cmd).map(r => r.cmd.split('\n').map(l => l.trim()).filter(Boolean)[0]).filter(Boolean)));
}

/** The command that checks the project, from its files: { cmd, install } or null. */
export function testCommand(files) {
  const f = files || {};
  if (f['package.json'] != null) {
    try {
      const j = JSON.parse(f['package.json']);
      const t = j.scripts && j.scripts.test;
      if (t && !/no test specified/i.test(t)) return { cmd: 'npm test', install: 'npm install' };
    } catch (e) { /* not valid JSON: no test command */ }
  }
  const paths = Object.keys(f);
  const py = f['pytest.ini'] != null || /\[tool\.pytest/.test(f['pyproject.toml'] || '') || paths.some(p => /(^|\/)(test_[^/]+|[^/]+_test)\.py$/.test(p));
  if (py) return { cmd: 'python -m pytest', install: f['requirements.txt'] != null ? 'pip install -r requirements.txt' : null };
  return null;
}
const MISSING_DEPS = /Cannot find module|ERR_MODULE_NOT_FOUND|is not recognized as an internal or external command|command not found|No module named|ModuleNotFoundError/i;

function insertBeforeTask(prompt, section) {
  const i = prompt.lastIndexOf('\n# Your task now');
  return i < 0 ? prompt + '\n\n' + section : prompt.slice(0, i + 1) + section + '\n' + prompt.slice(i + 1);
}

/**
 * core: { D, linked(chat), sync(chat), addFile(chat, path, content), exec(chat, command, cwd, signal, onAsk) }
 * Helpers `h` come from app.js: { turn(o), step(label, detail), end(step, status, detail), render(), check(), signal }
 */
export function createAgent(core) {
  const D = core.D;
  const maps = new Map();   // chat id -> { key, text }

  async function codeMap(chat, pid) {
    const files = chat.ws.files, paths = Object.keys(files);
    const chars = paths.reduce((n, p) => n + (files[p] || '').length, 0);
    if (paths.length < MAP_WHEN_FILES && chars < MAP_WHEN_CHARS) return null;
    const key = paths.length + ':' + chars;
    const hit = maps.get(chat.id);
    if (hit && hit.key === key) return hit.text;
    try {
      const text = (await D.codemap.build(pid, MAP_CHARS)).text || '';
      maps.set(chat.id, { key: key, text: text });
      return text;
    } catch (e) { return null; }
  }

  /** The turn options for a project in a folder: lookups and RUN allowed, code map when big. */
  async function prepare(chat, o) {
    const pid = core.linked(chat);
    if (!pid) return o;
    await core.sync(chat);   // the folder matches the editor before the map and lookups read it
    let system = String(o.system || '');
    system = (system.includes(BROWSER_RUN_RULE) ? system.replace(BROWSER_RUN_RULE, RUN_RULE) : system + '\n' + RUN_RULE) + '\n\n' + LOOKUP_RULES;
    let prompt = String(o.prompt || '');
    const map = await codeMap(chat, pid);
    if (map) prompt = insertBeforeTask(prompt, '# Code map (every file with its functions, classes and exports)\n' + map.trim() + '\n');
    const onText = o.onText;
    return Object.assign({}, o, { system: system, prompt: prompt, onText: onText ? t => onText(stripLookups(t)) : onText });
  }

  async function runLookups(chat, pid, reqs, h) {
    const parts = [];
    for (const r of reqs) {
      h.check();
      if (r.kind === 'find') {
        const st = h.step('Searching the code', r.query.slice(0, 80));
        try {
          const out = await D.tools.search(pid, r.query, { maxResults: 60 });
          const lines = out.matches.map(m => m.path + ':' + m.line + ': ' + String(m.text).trim().slice(0, 220));
          const nFiles = new Set(out.matches.map(m => m.path)).size;
          parts.push('## FIND ' + JSON.stringify(r.query) + ': ' + (lines.length ? plural(lines.length, 'match', 'matches') + ' in ' + plural(nFiles, 'file') + (out.truncated ? ' (only the first ones)' : '') + '\n' + lines.join('\n') : 'no matches'));
          h.end(st, 'done', lines.length ? plural(lines.length, 'match', 'matches') + ' in ' + plural(nFiles, 'file') : 'No matches');
        } catch (e) { parts.push('## FIND ' + JSON.stringify(r.query) + ': error: ' + e.message); h.end(st, 'error', e.message); }
      } else if (r.kind === 'read') {
        const path = cleanPath(r.path);
        const st = h.step('Reading ' + (path || r.path), r.start ? 'lines ' + r.start + '-' + r.end : 'the whole file');
        if (!path) { parts.push('## READ ' + r.path + ': not a project path'); h.end(st, 'error', 'Not a project path'); continue; }
        try {
          const out = await D.tools.readFile(pid, path, r.start, r.end);
          const whole = out.startLine <= 1 && out.endLine >= out.totalLines && !out.truncated;
          parts.push('## READ ' + out.path + (whole ? ' (whole file, ' + plural(out.totalLines, 'line') + ')' : ' lines ' + out.startLine + '-' + out.endLine + ' of ' + out.totalLines + (out.truncated ? ' (cut short)' : '')) +
            '\n```\n' + String(out.content).replace(/\n$/, '') + '\n```');
          h.end(st, 'done', whole ? plural(out.totalLines, 'line') : 'lines ' + out.startLine + '-' + out.endLine + ' of ' + out.totalLines);
          // A file the editor doesn't have yet (big projects): load it, so EDIT blocks can apply.
          if (chat.ws.files[out.path] == null) {
            try { const f = await D.fs.readText(pid, out.path); if (f.content.length <= 500000) core.addFile(chat, out.path, f.content); } catch (e) { /* binary or too big */ }
          }
        } catch (e) { parts.push('## READ ' + path + ': ' + e.message); h.end(st, 'error', e.message); }
      } else {
        const raw = r.path.replace(/[\\/]+$/, '');
        const path = !raw || raw === '.' ? '' : cleanPath(raw);
        const st = h.step('Listing ' + (path || 'the top folder'), '');
        if (path === null) { parts.push('## LIST ' + r.path + ': not a project path'); h.end(st, 'error', 'Not a project path'); continue; }
        try {
          const out = await D.tools.listFiles(pid, path || null, false);
          const lines = out.entries.slice(0, 300).map(e => e.path + (e.kind === 'dir' || e.kind === 'folder' ? '/' : e.size != null ? ' (' + Math.max(1, Math.round(e.size / 1024)) + ' KB)' : ''));
          parts.push('## LIST ' + (path || '(top folder)') + ': ' + plural(out.entries.length, 'entry', 'entries') + (out.truncated || out.entries.length > 300 ? ' (only the first ones)' : '') + '\n' + lines.join('\n'));
          h.end(st, 'done', plural(out.entries.length, 'entry', 'entries'));
        } catch (e) { parts.push('## LIST ' + (path || '(top folder)') + ': ' + e.message); h.end(st, 'error', e.message); }
      }
    }
    let text = parts.join('\n\n');
    if (text.length > ROUND_CHARS) text = text.slice(0, ROUND_CHARS) + '\n…(the rest is left out: ask for smaller parts)';
    return text;
  }

  /** Answers that ask for lookups get the results and continue, up to MAX_LOOKUP_ROUNDS times. */
  async function lookupRounds(chat, o, res, h) {
    const pid = core.linked(chat);
    if (!pid) return res;
    let notes = '';
    for (let round = 1; round <= MAX_LOOKUP_ROUNDS; round++) {
      const reqs = lookups(res.text);
      if (!reqs.length) break;
      h.check();
      if (res.waitStep && !res.changed.length) { res.waitStep.detail = 'Asked to look up ' + plural(Math.min(reqs.length, MAX_REQUESTS), 'thing'); h.render(); }
      const results = await runLookups(chat, pid, reqs.slice(0, MAX_REQUESTS), h);
      notes += '\n\n# Lookups you asked for (round ' + round + ')\n' + results;
      if (notes.length > NOTES_CHARS) notes = '\n\n(Older lookup results are left out.)' + notes.slice(notes.length - NOTES_CHARS);
      const last = round === MAX_LOOKUP_ROUNDS;
      const prompt = o.prompt + notes + '\n\n# Now\n' + (last
        ? 'No more lookups. Do the task now with FILE or EDIT blocks.'
        : 'Continue the task above. Ask for more only if you really need it; otherwise do it now with FILE or EDIT blocks.');
      const next = await h.turn(Object.assign({}, o, { prompt: prompt, label: o.label + ' · with what it looked up' }));
      next.changed = Array.from(new Set(res.changed.concat(next.changed)));
      if (res.usage || next.usage) next.usage = { in: ((res.usage || {}).in || 0) + ((next.usage || {}).in || 0), out: ((res.usage || {}).out || 0) + ((next.usage || {}).out || 0) };
      res = next;
    }
    if (lookups(res.text).length) { res.text = stripLookups(res.text); res.prose = stripLookups(res.prose || ''); }
    return res;
  }

  // One command for the agent: ask the user if needed (in the chat and the Run tab), run it, wait
  // for the end. `approvals` remembers an OK for the rest of this loop (approve once).
  async function runOne(chat, cmd, h, approvals) {
    if (LONG_RUNNING.test(cmd)) {
      const st = h.step('Not running ' + cmd, 'It keeps running, so it can\'t check the change');
      h.end(st, 'stopped');
      return { skip: true };
    }
    const st = h.step('Running ' + cmd, 'Checking the command rules');
    const r = await core.exec(chat, cmd, '', {
      signal: h.signal, approval: approvals.get(cmd) || null, timeoutMs: INSTALL.test(cmd) ? INSTALL_MS : CHECK_MS,
      onAsk: () => { st.detail = 'Waiting for your OK'; h.render(); },
      onStart: () => { st.detail = 'Output in the Run tab'; h.render(); }
    });
    if (r.cancelled) { h.end(st, 'stopped', 'Stopped'); h.check(); return { stop: true, note: 'You stopped `' + cmd + '`.' }; }
    if (r.approval) approvals.set(cmd, 'once');
    if (r.refused) {
      const msg = r.stored === 'deny' ? 'You chose Deny for this command in this project' : r.reason;
      h.end(st, 'stopped', msg);
      return { stop: true, note: 'Forge didn\'t run `' + cmd + '`: ' + msg + '.' };
    }
    if (r.denied) { h.end(st, 'stopped', 'You chose Deny'); return { stop: true, note: 'You chose not to run `' + cmd + '`.' }; }
    if (r.error) { h.end(st, 'error', r.error); return { stop: true, note: 'Couldn\'t run `' + cmd + '`: ' + r.error }; }
    if (r.stoppedByUser) { h.end(st, 'stopped', 'You stopped it'); return { stop: true, note: 'You stopped `' + cmd + '`.' }; }
    const output = stripAnsi(r.output) + (r.timedOut ? '\n(Forge stopped the command: it was still running after ' + Math.round(r.timeoutMs / 60000) + ' minutes.)' : '');
    const ok = r.code === 0 && !r.timedOut;
    h.end(st, ok ? 'done' : 'error', ok ? 'Passed' : r.timedOut ? 'Still running after ' + Math.round(r.timeoutMs / 60000) + ' minutes, so Forge stopped it' : 'Exited with code ' + r.code);
    return { ok: ok, code: r.code, output: output, timedOut: !!r.timedOut };
  }

  /**
   * After a change: run the check command (the project's tests, or the RUN block the model wrote),
   * fix what fails and run again. h adds: { text (the answer, for RUN blocks), fix(request, label) }.
   * Returns { ok, text } for the chat, or null when there was nothing to run.
   */
  async function testLoop(chat, h) {
    if (!core.linked(chat)) return null;
    const test = testCommand(chat.ws.files);
    const asked = runCommands(h.text);
    const check = test ? test.cmd : asked[asked.length - 1];
    if (!check || LONG_RUNNING.test(check)) return null;
    const approvals = new Map();
    let before = asked.filter(c => c !== check).slice(0, 2);
    let installed = false, fixes = 0;
    for (;;) {
      for (const c of before) {
        const b = await runOne(chat, c, h, approvals);
        if (b.stop) return { ok: false, text: b.note };
      }
      before = [];
      const r = await runOne(chat, check, h, approvals);
      if (r.stop) return { ok: false, text: r.note };
      if (r.skip) return null;
      if (r.ok) return { ok: true, text: '`' + check + '` passes' + (fixes ? ' after ' + plural(fixes, 'fix round') : '') + '.' };
      // Packages not installed yet: install them once, without spending a fix round.
      if (!installed && test && test.install && MISSING_DEPS.test(r.output)) { installed = true; before = [test.install]; continue; }
      if (fixes >= TEST_FIX_ROUNDS) return { ok: false, text: '`' + check + '` still fails after ' + plural(TEST_FIX_ROUNDS, 'fix round') + '. The output is in the Run tab.' };
      fixes++;
      const request = 'I ran `' + check + '` in the project folder and it ' + (r.code != null ? 'exited with code ' + r.code : 'failed') + '. The end of its output:\n\n```\n' +
        tail(r.output.trim(), OUTPUT_TAIL) + '\n```\n\nFind the cause and fix the code with FILE or EDIT blocks; look up the files you need first. ' +
        'Change the tests only if they are wrong. If a command must run before the check (for example npm install), end with one RUN block with it.';
      const res = await h.fix(request, 'Fixing what ' + check + ' found · round ' + fixes + ' of ' + TEST_FIX_ROUNDS);
      before = runCommands(res && res.text).filter(c => c !== check).slice(0, 2);
    }
  }

  // ---------------------------------------------------------------- run the app and check it
  // The app's GET routes under /api that take no parameters, from its backend code (Express and FastAPI).
  function apiRoutes(files) {
    const out = [];
    const add = r => { r = r.replace(/\/+$/, '') || '/'; if (/^\/api\//.test(r) && !/[:{*(]/.test(r) && !out.includes(r)) out.push(r); };
    Object.keys(files).filter(p => /\.(?:m?js|cjs|ts|py)$/.test(p) && !/node_modules|(^|\/)(?:tests?|dist|frontend|public)\//.test(p)).forEach(p => {
      const t = String(files[p] || '');
      let m;
      const js = /\b(?:app|router|api|server)\.get\(\s*['"`](\/[^'"`]*)['"`]/g, py = /@(?:app|router|api)\.get\(\s*['"](\/[^'"]*)['"]/g;
      while ((m = js.exec(t))) add(m[1]);
      while ((m = py.exec(t))) add(m[1]);
    });
    // The health route last: it answers even when the rest is broken.
    return out.sort((a, b) => (/health/.test(a) ? 1 : 0) - (/health/.test(b) ? 1 : 0)).slice(0, APP_ROUTES);
  }
  function portFrom(env, fallback) {
    const m = /^\s*PORT\s*=\s*["']?(\d{2,5})/m.exec(env || '');
    return m ? +m[1] : fallback;
  }
  async function readDisk(pid, path) {
    try { return (await D.fs.readText(pid, path)).content; } catch (e) { return null; }
  }
  // Only "no such file": any other error (too large, no access) means the file is there.
  async function missing(pid, path) {
    try { await D.fs.readText(pid, path); return false; } catch (e) { return e.code === 'not_found'; }
  }
  const windows = () => (core.windows != null ? core.windows : typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent || ''));
  const venvPy = () => (windows() ? '.venv\\Scripts\\python' : '.venv/bin/python');
  const sleep = (ms, signal) => new Promise(r => { const t = setTimeout(r, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
  // What the app needs installed: when this changes, install again.
  const depsKey = (files, plan) => plan.kind === 'node' ? String(files['package.json'] || '') : String(files[plan.req] || '');
  // Stack frames inside packages, Node and Python themselves say nothing about the project's code.
  const LIB_FRAME = /node_modules[\\/]|\(?node:internal|site-packages[\\/]|[\\/]lib[\\/]python\d|[\\/]Python\d+[\\/]Lib[\\/]|<frozen /i;
  function trimStacks(lines) {
    const out = [];
    let skipping = false;
    for (const l of lines) {
      const py = /^\s*File "(.*)", line \d+/.exec(l);
      if (py) { skipping = LIB_FRAME.test(py[1]); if (!skipping) out.push(l); continue; }
      if (skipping && /^\s{4,}\S/.test(l)) continue;   // the code line under a skipped frame
      skipping = false;
      if (/^\s*[~^]+\s*$/.test(l)) continue;           // Python's underline marks
      if (/^\W*(?:\[\w+\]\s*)?at\s/.test(l) && LIB_FRAME.test(l)) continue;
      out.push(l);
    }
    return out;
  }
  // The end of an output, with the lines that look like errors kept even when they are older.
  function errorTail(out) {
    const lines = trimStacks(stripAnsi(out).split('\n'));
    const hits = lines.map((l, i) => (APP_ERROR.test(l) ? i : -1)).filter(i => i >= 0);
    if (!hits.length) return tail(lines.join('\n').trim(), 3000);
    const from = Math.max(0, hits[0] - 3);
    return tail(lines.slice(from).join('\n').trim(), OUTPUT_TAIL);
  }

  // The command that starts the app, on its port. Python runs from the project's .venv, without --reload.
  function appCommand(plan, port) {
    if (plan.kind === 'node') return 'npm run ' + plan.script;
    return venvPy() + ' ' + plan.run.filter(a => a !== '--reload').map(a => (a === '{PORT}' ? String(port) : a)).join(' ');
  }
  // Addresses the app printed: Vite's "Local:" line first, then any other local address.
  function printedUrls(out) {
    const text = stripAnsi(out), local = [], other = [];
    text.split('\n').forEach(line => {
      const m = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{2,5})/.exec(line);
      if (!m) return;
      const u = 'http://localhost:' + m[1];
      (/\bLocal:/.test(line) ? local : other).push(u);
    });
    return { local: local, other: other };
  }
  // Where to look for the app now: its own port, the address Vite printed (it moves when the port is
  // taken), and for apps without a known port, any address they printed.
  function appCandidates(base, plan, out) {
    const u = printedUrls(out), list = [];
    const add = x => { if (x && !list.includes(x)) list.push(x); };
    u.local.slice(-1).forEach(add);
    add(base);
    if (!plan.port) u.other.forEach(add);
    return list;
  }

  // Start the app, wait until it answers, check its page and API routes, and stop it.
  // Returns { problems, output, checked, runCmd, url } or { stop } when it can't go on.
  async function checkApp(chat, pid, plan, h, approvals) {
    const port = plan.port || portFrom(await readDisk(pid, '.env'), plan.defaultPort);
    const runCmd = appCommand(plan, port);
    const busy = () => 'Port ' + port + ' is in use by another program, so the app couldn\'t start there. Close that program (or the app, if it is already running) and ask Forge to check again.';
    // Something else already answers on the app's port: Vite moves to the next port and says so;
    // other servers fail, and a check would test the wrong program.
    let base = 'http://localhost:' + port, answered = null;
    const before = await D.probe.get(base + '/', 3000).catch(() => ({ status: null }));
    const taken = before.status != null;
    if (taken && !plan.port) return { stop: busy() };
    // On a taken port, only an answer that isn't the other program's, after the app says it serves there
    // (it can share the number on another address: IPv6 ::1 beside 127.0.0.1).
    const theirs = p => taken && p.status === before.status && String(p.body || '').slice(0, 500) === String(before.body || '').slice(0, 500);
    const st = h.step('Starting the app', runCmd);
    const res = await core.serve(chat, runCmd, '', {
      signal: h.signal, approval: approvals.get(runCmd) || null,
      onAsk: () => { st.detail = 'Waiting for your OK to run ' + runCmd; h.render(); },
      onStart: () => { st.detail = runCmd + ' · output in the Run tab'; h.render(); }
    });
    if (res.cancelled) { h.end(st, 'stopped', 'Stopped'); h.check(); return { stop: 'You stopped the app.' }; }
    if (res.approval) approvals.set(runCmd, 'once');
    if (res.refused) { const why = res.stored === 'deny' ? 'You chose Deny for this command in this project' : res.reason; h.end(st, 'stopped', why); return { stop: 'Forge didn\'t run `' + runCmd + '`: ' + why + '.' }; }
    if (res.denied) { h.end(st, 'stopped', 'You chose Deny'); return { stop: 'You chose not to run `' + runCmd + '`, so Forge didn\'t check the app.' }; }
    if (res.error || !res.run) { h.end(st, 'error', res.error || 'It didn\'t start'); return { stop: 'Couldn\'t start the app: ' + (res.error || 'unknown error') + '.' }; }
    const run = res.run, problems = [];
    try {
      const t0 = Date.now();
      let errAt = 0;
      st.detail = 'Waiting for it to answer on ' + base; h.render();
      while (Date.now() - t0 < (core.appStartMs || APP_START_MS)) {
        h.check();
        const said = printedUrls(run.out).local;
        for (const u of appCandidates(base, plan, run.out).filter(u => !(taken && u === base && !said.includes(u)))) {
          const p = await D.probe.get(u + '/', 3000).catch(e => ({ status: null, error: e.message }));
          if (p.status != null && !(u === base && theirs(p))) { answered = p; base = u; break; }
        }
        if (answered || !run.running) break;
        if (!errAt && APP_ERROR.test(stripAnsi(run.out))) errAt = Date.now();
        if (errAt && Date.now() - errAt > APP_ERROR_WAIT) break;
        await sleep(1000, h.signal);
      }
      h.check();
      const seconds = Math.round((core.appStartMs || APP_START_MS) / 1000);
      if (!answered) {
        const out = String(run.out || '');
        if (PORT_BUSY.test(out)) { h.end(st, 'stopped', 'Port ' + port + ' is in use'); return { stop: busy() }; }
        h.end(st, 'error', !run.running ? 'It stopped (exit code ' + run.code + ')' : errAt ? 'It printed an error and doesn\'t answer' : 'No answer after ' + seconds + ' seconds');
        problems.push(!run.running ? 'The app stopped before it answered (exit code ' + run.code + ').'
          : errAt ? 'The app printed an error as it started, and nothing answers on ' + base + '.'
          : 'The app is running but nothing answered on ' + base + ' within ' + seconds + ' seconds.');
        return { problems: problems, output: errorTail(out), runCmd: runCmd, silent: run.running && !errAt };
      }
      h.end(st, 'done', 'Answering on ' + base);
      const ck = h.step('Checking the app', base);
      const routes = apiRoutes(chat.ws.files);
      // Wait for the API: until a route answers without the dev server failing to reach it.
      if (routes.length) {
        const probe = routes[routes.length - 1], t1 = Date.now();
        const proxyFails = () => (stripAnsi(run.out).match(PROXY_FAIL) || []).length;
        ck.detail = 'Waiting for the API'; h.render();
        while (Date.now() - t1 < APP_API_WAIT && run.running) {
          h.check();
          const before = proxyFails();
          const p = await D.probe.get(base + probe, 5000).catch(e => ({ status: null, error: e.message }));
          await sleep(300, h.signal);
          if (p.status != null && !(p.status >= 500 && proxyFails() > before)) break;
          await sleep(1000, h.signal);
        }
        ck.detail = base; h.render();
      }
      if (answered.status >= 400) problems.push('The page ' + base + '/ answered ' + answered.status + (answered.body ? ': ' + answered.body.slice(0, 300) : '') + '.');
      const ok = [];
      for (const r of routes) {
        h.check();
        const p = await D.probe.get(base + r, 8000).catch(e => ({ status: null, error: e.message }));
        if (p.status == null) problems.push('GET ' + r + ' got no answer' + (p.error ? ' (' + p.error.slice(0, 120) + ')' : '') + '.');
        else if (p.status >= 500) problems.push('GET ' + r + ' answered ' + p.status + (p.body ? ': ' + p.body.slice(0, 300) : '') + '.');
        else ok.push(r);
      }
      await sleep(800, h.signal);   // errors the requests caused reach the output
      h.check();
      const out = String(run.out || '');
      const errs = stripAnsi(out).split('\n').filter(l => APP_ERROR.test(l));
      if (errs.length && !problems.length) problems.push('The app answered, but its output shows errors: ' + errs.slice(0, 3).map(l => l.trim().slice(0, 160)).join(' | '));
      if (!run.running) problems.push('The app stopped while it was being checked (exit code ' + run.code + ').');
      if (problems.length && PORT_BUSY.test(out)) { h.end(ck, 'stopped', 'A port the app needs is in use'); return { stop: 'A port the app needs is in use by another program (its output says so). Close that program and ask Forge to check again.' }; }
      h.end(ck, problems.length ? 'error' : 'done', problems.length ? plural(problems.length, 'problem') : 'The page' + (ok.length ? ' and ' + plural(ok.length, 'API route') : '') + ' answered');
      return { problems: problems, output: errorTail(out), checked: { routes: ok }, runCmd: runCmd, url: base };
    } finally {
      if (run.running && run.id) { run.stopped = true; await D.run.stop(run.id).catch(() => {}); }
    }
  }

  // Run install-type commands in order. Returns null when all passed, else { stop } or { problems, output, runCmd }.
  async function runSetup(chat, cmds, h, approvals) {
    for (const c of cmds) {
      let r = await runOne(chat, c, h, approvals);
      // Windows: "python" may be missing while the py launcher is there.
      if (!r.stop && !r.ok && c === 'python -m venv .venv' && /not recognized|was not found|No such file|9009/.test(r.output + ' ' + r.code)) r = await runOne(chat, 'py -m venv .venv', h, approvals);
      if (r.stop) return { stop: r.note };
      if (r.ok) continue;
      const out = r.output || '';
      if (/^docker/.test(c)) return { stop: 'The database didn\'t start (`' + c + '`). Start Docker Desktop and ask Forge to check again.' };
      if (/venv/.test(c)) return { stop: 'Python couldn\'t make the app\'s .venv folder. Install Python 3.11 or newer from python.org, then ask Forge to check again.' };
      if (NETWORK.test(out)) return { stop: 'The packages couldn\'t be downloaded (`' + c + '`). Check the internet connection, then ask Forge to check again.' };
      return { problems: ['`' + c + '` failed (exit code ' + r.code + '), so the app\'s packages are not installed.'], output: tail(stripAnsi(out).trim(), OUTPUT_TAIL), runCmd: c };
    }
    return null;
  }
  // What was installed for each project, so a later check installs again only when the packages change.
  const installedFor = new Map();
  async function installedNow(pid, plan) {
    const key = installedFor.get(pid);
    if (!key) return null;
    const marker = plan.kind === 'node' ? 'node_modules/.package-lock.json' : '.venv/pyvenv.cfg';
    return (await missing(pid, marker)) ? null : key;
  }

  /**
   * After a build or a change: install what the app needs, start it, check that its page and API routes
   * answer and that its output has no errors, stop it; fix what failed and run again (APP_FIX_ROUNDS).
   * h adds fix(request, label). Returns { ok, text } for the chat, or null when there is no app to run.
   */
  async function appLoop(chat, h) {
    const pid = core.linked(chat);
    if (!pid || !core.serve || !D.probe) return null;
    let plan = startPlan(chat.ws.files);
    if (!plan || plan.kind === 'static') return null;
    const approvals = new Map();
    let fixes = 0, db = false;
    for (;;) {
      h.check();
      // .env from .env.example, once: the app reads its port and database from it.
      if (chat.ws.files['.env.example'] != null && await missing(pid, '.env')) {
        try { await D.fs.writeText(pid, '.env', chat.ws.files['.env.example']); } catch (e) { /* the app may still start */ }
      }
      const cmds = [];
      if (plan.kind === 'node' && plan.docker && !db) cmds.push('docker compose up -d --wait');
      const want = depsKey(chat.ws.files, plan);
      if (await installedNow(pid, plan) !== want) {
        if (plan.kind === 'node') cmds.push('npm install');
        else {
          if (await missing(pid, '.venv/pyvenv.cfg')) cmds.push('python -m venv .venv');
          cmds.push(venvPy() + ' -m pip install -r ' + plan.req);
        }
      }
      let r = await runSetup(chat, cmds, h, approvals);
      if (!r) {
        db = true;
        if (cmds.length) installedFor.set(pid, want);
        r = await checkApp(chat, pid, plan, h, approvals);
      }
      if (r.stop) return { ok: false, text: r.stop };
      if (!r.problems.length) {
        const n = (r.checked.routes || []).length;
        return { ok: true, text: 'Forge ran the app (`' + r.runCmd + '`): the page' + (n ? ' and ' + plural(n, 'API route') : '') + ' answered without errors' + (fixes ? ', after ' + plural(fixes, 'fix round') : '') + '.' };
      }
      // Nothing answered and nothing went wrong in the output: one fix round, not three.
      if (r.silent && fixes >= 1) return { ok: false, text: 'The app runs but nothing answers on its port, and its output shows no error. Check the port in .env and in the code. The output is in the Run tab.' };
      if (fixes >= APP_FIX_ROUNDS) return { ok: false, text: 'The app still has problems after ' + plural(APP_FIX_ROUNDS, 'fix round') + ': ' + r.problems.join(' ') + ' The output is in the Run tab.' };
      fixes++;
      const request = 'Forge ran the app in the project folder with `' + r.runCmd + '` and checked it. These problems came up:\n' +
        r.problems.map(p => '- ' + p).join('\n') + (r.output ? '\n\nThe end of its output:\n\n```\n' + r.output + '\n```' : '') +
        '\n\nFind the cause and fix the code with FILE or EDIT blocks; look up the files you need first. Keep the port and the start command unless they are the cause.';
      await h.fix(request, 'Fixing what running the app found · round ' + fixes + ' of ' + APP_FIX_ROUNDS);
      plan = startPlan(chat.ws.files) || plan;
      await core.sync(chat);
    }
  }

  // ---------------------------------------------------------------- FORGE.md for opened folders
  async function forgeMdPrompt(chat) {
    const pid = core.linked(chat);
    if (!pid) throw new Error('This chat has no project folder.');
    await core.sync(chat);
    return (await D.forgemd.context(pid)).prompt;
  }
  // The FORGE.md in an answer; `partial` also takes one still being written.
  function forgeDraftFrom(text, partial) {
    const f = parseBlocks(text || '').files.find(x => x.path === 'FORGE.md' && (partial || x.closed));
    return f ? f.content : null;
  }

  return {
    prepare: prepare, lookupRounds: lookupRounds, testLoop: testLoop, appLoop: appLoop, apiRoutes: apiRoutes,
    forgeSystem: FORGE_SYSTEM, forgeMdPrompt: forgeMdPrompt, forgeDraftFrom: forgeDraftFrom
  };
}
