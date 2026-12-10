// What the agent gets in Forge for Windows, for projects that live in a folder (plan sections 9.4
// and 10). Created by desktop-ui.js; app.js calls it from its turn loop.
// - Lookups (task 43): the model can ask to FIND text, READ a file or LIST a folder. Forge runs
//   them on the project folder and continues the same turn with the results.
// - Code map (task 42): big projects get the tree-sitter map of every file in the prompt.
// - FORGE.md (task 44): a first draft for opened folders, saved when the user confirms it.
// - Run-fix loop (task 46): after a change, run the project's tests with the user's OK, fix what
//   fails and run again, at most 3 fix rounds.
import { parseBlocks, cleanPath } from './engine/blocks.js';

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
    prepare: prepare, lookupRounds: lookupRounds, testLoop: testLoop,
    forgeSystem: FORGE_SYSTEM, forgeMdPrompt: forgeMdPrompt, forgeDraftFrom: forgeDraftFrom
  };
}
