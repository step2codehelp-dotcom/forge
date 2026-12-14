// The desktop parts of the app (Forge for Windows). In a browser `enabled` is false and app.js
// skips all of this. In the desktop app:
// - Code projects live in a real folder (Documents\Forge Projects\<name>), kept in step with the
//   editor, with a Git checkpoint "forge: before step N" before every AI change and one-click Undo.
// - The Run tab runs commands in that folder after showing the exact command (plan 9.4):
//   Allow once / Always allow / Deny, with live output, Stop and "Fix with AI".
// - Ollama is called from Rust (no OLLAMA_ORIGINS), the account is passed to the local
//   database, and a banner offers updates.
// - My keys can stay on this PC in Windows Credential Manager (desktop-keys.js), and so can the key
//   for your own OpenAI-compatible server; Rust adds them to requests and the page never sees them.
// - The agent (desktop-agent.js) gets the code map and FIND / READ / LIST lookups, drafts FORGE.md
//   for opened folders, and runs the project's tests after a change with the user's OK.
import './desktop.css';
import desktop from './desktop.js';
import { createAgent } from './desktop-agent.js';
import { createPcKeys } from './desktop-keys.js';

const LINKS_KEY = 'forge.chatProjects';   // chat id -> desktop project id, in the desktop settings
const MAX_OUT = 60000;                    // characters of output kept per command in the page
const MAX_RUNS = 4;                       // command panels kept per chat

export function createDesktopUI(app) {
  // app: { esc, ic, toast, user, cur(), chats(), rerunTab(chat), filesChanged(chat), fixError(text),
  //        msgChanged(chat, msg?), showRun(chat), draftForgeMd(chat), modelsChanged(), useModel(id) }
  const D = desktop;
  if (!D.isDesktop) return { enabled: false };
  const { esc, ic } = app;

  let links = {};
  const folders = new Map();   // chat id -> { path, exists }
  const known = new Map();     // chat id -> what is on disk: { files: Map, paths: Set, mine: Set }
  const queues = new Map();    // chat id -> promise chain, so writes, checkpoints and undo never overlap
  const runs = new Map();      // chat id -> [run]
  const pending = new Map();   // chat id -> { command, cwd, preview, waiter } waiting for the user's answer
  const warned = new Set();
  let mirrorTimer = null, mirrorChats = [];

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2));
  const isSample = chat => chat.messages.some(m => m.model === 'sample');
  const baseName = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || p;
  const linked = chat => links[chat.id] || null;

  let readyP = null;   // the saved chat -> folder links; nothing touches a folder before they are loaded
  function queue(chat, fn) {
    const next = (queues.get(chat.id) || readyP || Promise.resolve()).catch(() => {}).then(fn);
    queues.set(chat.id, next.catch(() => {}));
    return next;
  }
  function warnOnce(key, text) {
    if (warned.has(key)) return;
    warned.add(key);
    app.toast(text);
  }
  // Re-render the Run tab, keeping the typed command, focus and scroll positions.
  function repaint(chat) {
    const inp = document.getElementById('dkCmd'), pane = document.querySelector('#wsBody .runpane');
    const typed = inp ? inp.value : '', focused = !!inp && document.activeElement === inp, top = pane ? pane.scrollTop : 0;
    const outs = {};
    document.querySelectorAll('.dk-out').forEach(el => { outs[el.id] = el.scrollTop + el.clientHeight >= el.scrollHeight - 24 ? -1 : el.scrollTop; });
    app.rerunTab(chat);
    const inp2 = document.getElementById('dkCmd'), pane2 = document.querySelector('#wsBody .runpane');
    if (inp2 && typed) inp2.value = typed;
    if (inp2 && focused) inp2.focus();
    if (pane2) pane2.scrollTop = top;
    document.querySelectorAll('.dk-out').forEach(el => { const v = outs[el.id]; el.scrollTop = v == null || v < 0 ? el.scrollHeight : v; });
    app.msgChanged(chat);   // the agent's approval box is in the chat too
  }
  function saveLinks() { D.settings.set(LINKS_KEY, links).catch(() => {}); }

  // ------------------------------------------------------------------ the project folder
  async function loadFolder(chat) {
    const pid = linked(chat);
    if (!pid) return null;
    try {
      const f = await D.projects.folder(pid);
      folders.set(chat.id, f);
    } catch (e) {
      folders.set(chat.id, { path: '', exists: false });
    }
    repaint(chat);
    return folders.get(chat.id);
  }

  // The chat's folder, made on first use. A missing folder is made again (files are rewritten).
  async function ensureFolder(chat) {
    let pid = linked(chat);
    if (pid) {
      try {
        const f = await D.projects.folder(pid);
        folders.set(chat.id, f);
        if (f.exists) return pid;
      } catch (e) {
        if (e.code !== 'not_found') throw e;
      }
    }
    const name = chat.title && chat.title !== 'New chat' ? chat.title.replace(/…$/, '') : 'Forge project';
    // The folder uses the chat's project (the one its versions are saved in) when there is one,
    // else the chat's id. The desktop database only takes UUIDs.
    const uuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || '');
    const id = pid || (uuid(chat.projectId) ? chat.projectId : uuid(chat.id) ? chat.id : null);
    const made = await D.projects.create(name, { id: id, template: chat.ws.template || null });
    pid = made.project.id;
    links[chat.id] = pid;
    saveLinks();
    folders.set(chat.id, made.folder);
    known.delete(chat.id);
    return pid;
  }

  // What is on disk, as far as this page knows. At start-up that is the saved files (they were
  // written last session); `verify` reads the folder itself, once per session, before a
  // checkpoint, a command or an Undo.
  function baseline(chat) {
    const paths = new Set(Object.keys(chat.ws.files));
    return { files: new Map(Object.entries(chat.ws.files)), paths: paths, mine: new Set(paths), verified: false };
  }

  // Write what changed in the editor to the folder. Files the agent deleted go to the Recycle Bin.
  // Only files this page wrote are ever deleted: files added to the folder outside Forge stay.
  async function mirrorNow(chat, verify) {
    const pid = linked(chat);
    if (!pid) return;
    const ws = chat.ws;
    let k = known.get(chat.id);
    if (!k || (verify && !k.verified)) {
      let disk = {};
      try { disk = (await D.fs.snapshot(pid)).files || {}; } catch (e) { disk = {}; }
      const mine = Object.keys(ws.files).concat(k ? Array.from(k.mine) : []);
      k = { files: new Map(Object.entries(disk)), paths: new Set(Object.keys(ws.files).concat(k ? Array.from(k.paths) : [])), mine: new Set(mine), verified: true };
      known.set(chat.id, k);
    }
    const files = {}, deleted = [];
    Object.keys(ws.files).forEach(p => { const c = ws.files[p]; if (c != null && k.files.get(p) !== c) files[p] = c; });
    k.paths.forEach(p => { if (ws.files[p] == null) deleted.push(p); });
    if (!Object.keys(files).length && !deleted.length) return;
    await D.fs.writeFiles(pid, files, deleted);
    Object.keys(files).forEach(p => { k.files.set(p, files[p]); k.mine.add(p); });
    deleted.forEach(p => k.files.delete(p));
    k.paths = new Set(Object.keys(ws.files));
  }

  // Called after every save: linked code chats are written to disk shortly after.
  function mirrorSoon(chats) {
    mirrorChats = chats.filter(c => c.mode === 'code' && linked(c));
    if (!mirrorChats.length) return;
    clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(() => {
      mirrorChats.forEach(chat => queue(chat, () => mirrorNow(chat)).catch(e => warnOnce('mirror:' + chat.id, 'Couldn\'t save files to the project folder: ' + e.message)));
    }, 500);
  }

  // Before the AI changes files: folder up to date, then a "forge: before step N" commit.
  async function beforeChange(chat, title) {
    if (chat.mode !== 'code' || isSample(chat)) return;
    try {
      await queue(chat, async () => {
        const pid = await ensureFolder(chat);
        await mirrorNow(chat, true);
        const hist = await D.git.history(pid, 200);
        const n = hist.reduce((m, c) => (c.kind === 'checkpoint' && c.step > m ? c.step : m), 0) + 1;
        await D.git.checkpoint(pid, n, title || null);
      });
    } catch (e) {
      warnOnce('checkpoint:' + chat.id, 'Couldn\'t save a checkpoint in the project folder: ' + e.message);
    }
  }

  // One-click Undo: the folder and the editor go back to before the last AI change.
  async function undo(chat) {
    if (chat.running) { app.toast('Wait until the agent has finished'); return; }
    const pid = linked(chat);
    if (!pid) return;
    let res;
    try {
      res = await queue(chat, async () => {
        await mirrorNow(chat, true);
        const r = await D.git.undo(pid);
        const ws = chat.ws, k = known.get(chat.id);
        for (const p of r.restored) {
          if (ws.files[p] == null && !(k && k.mine.has(p))) continue;   // files the app never had (lock files, build output)
          try {
            const f = await D.fs.readText(pid, p);
            ws.files[p] = f.content;
            if (!ws.order.includes(p)) ws.order.push(p);
            if (k) k.files.set(p, f.content);
          } catch (e) { /* binary or too large: it is back on disk only */ }
        }
        r.removed.forEach(p => {
          delete ws.files[p];
          ws.order = ws.order.filter(x => x !== p);
          if (k) k.files.delete(p);
          if (ws.active === p) ws.active = ws.order[0] || null;
        });
        if (k) k.paths = new Set(Object.keys(ws.files));
        return r;
      });
    } catch (e) {
      app.toast(e.code === 'not_found' ? 'Nothing to undo yet' : 'Undo failed: ' + e.message);
      return;
    }
    const what = res.restoredToMessage.replace(/^forge: /, '');
    const n = res.restored.length + res.removed.length;
    app.toast(n ? 'Back to ' + what + ' · ' + n + ' file' + (n === 1 ? '' : 's') + ' changed' : 'Already at ' + what);
    app.filesChanged(chat);
  }

  // ------------------------------------------------------------------ running commands
  // README blocks to single commands. "cd x" lines set the folder for the lines after them.
  function commandsFrom(guide) {
    const out = [], seen = new Set();
    (guide || []).forEach(g => {
      let cwd = [];
      String(g.code || '').split('\n').forEach(raw => {
        const line = raw.trim().replace(/^(\$|>|PS>)\s+/, '');
        if (!line || /^(#|\/\/|rem\s)/i.test(line)) return;
        const cd = /^cd\s+(?:\/d\s+)?["']?([^"'&|;]+?)["']?$/i.exec(line);
        if (cd) {
          cd[1].split(/[\\/]/).forEach(part => {
            if (!part || part === '.') return;
            if (part === '..') cwd.pop(); else cwd.push(part);
          });
          return;
        }
        const dir = cwd.join('/');
        const key = dir + '\n' + line;
        if (seen.has(key) || out.length >= 12) return;
        seen.add(key);
        out.push({ cmd: line, cwd: dir });
      });
    });
    return out;
  }

  const runsOf = chat => runs.get(chat.id) || (runs.set(chat.id, []), runs.get(chat.id));
  const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d{2,5}[^\s'"<>)\]]*/;

  // `waiter` is set for the agent's commands: it waits for the result instead of reading the Run tab.
  async function runCommand(chat, command, cwd, approval, waiter) {
    command = String(command || '').trim();
    const w = waiter && !waiter.done ? waiter : null;
    if (!command) { if (w) settle(w, { error: 'No command.' }); else app.toast('Type a command first'); return; }
    let pid;
    try {
      pid = await queue(chat, async () => { const id = await ensureFolder(chat); await mirrorNow(chat, true); return id; });
      if (w && w.done) return;
      if (!approval) {
        const pv = await D.run.preview(pid, command, cwd || null);
        if (w && w.done) return;
        if (w && pv.verdict === 'refuse') { settle(w, { refused: true, reason: pv.reason, stored: pv.stored }); return; }
        if (pv.verdict !== 'run') {
          pending.set(chat.id, { command: command, cwd: cwd || '', preview: pv, waiter: w });
          repaint(chat);
          if (w && w.onAsk) w.onAsk();
          return;
        }
      }
    } catch (e) { if (w) settle(w, { error: e.message }); else app.toast(e.message); return; }
    pending.delete(chat.id);
    const r = { key: uid(), id: null, command: command, cwd: cwd || '', out: '', running: true, code: null, stopped: false, url: null, error: null, waiter: w, timedOut: false };
    const list = runsOf(chat);
    list.unshift(r);
    for (let i = list.length - 1; i >= 0 && list.length > MAX_RUNS; i--) if (!list[i].running) list.splice(i, 1);
    if (w) { w.run = r; w.approval = approval || null; app.showRun(chat); if (w.onStart) w.onStart(); }
    repaint(chat);
    try {
      const started = await D.run.start(pid, command, { cwd: cwd || null, approval: approval || null, onEvent: ev => onRunEvent(chat, r, ev) });
      r.id = started.runId;
      if (w && w.done && r.running) { r.stopped = true; D.run.stop(r.id).catch(() => {}); }   // stopped while starting
      else if (w && w.serve) settle(w, { run: r });   // a server: the caller watches r and stops it
      else if (w && w.timeoutMs && r.running) {
        w.timer = setTimeout(() => {
          if (!r.running || !r.id) return;
          r.timedOut = true; r.stopped = true; repaint(chat);
          D.run.stop(r.id).catch(() => {});
        }, w.timeoutMs);
      }
    } catch (e) {
      r.running = false; r.error = e.message;
      repaint(chat);
      if (w) settle(w, { error: e.message });
    }
  }
  function settle(w, res) {
    if (!w || w.done) return;
    w.done = true;
    clearTimeout(w.timer);
    w.resolve(Object.assign({ approval: w.approval || null }, res));
  }
  // For the agent: run a command and wait for it. o: { signal, approval, timeoutMs, onAsk, onStart }.
  // Resolves { code, output, timedOut } or { refused | denied | cancelled | stoppedByUser | error }.
  function exec(chat, command, cwd, o) {
    o = o || {};
    return new Promise(resolve => {
      const w = { resolve: resolve, done: false, run: null, approval: null, timer: 0, timeoutMs: o.timeoutMs || 0, onAsk: o.onAsk, onStart: o.onStart, serve: !!o.serve };
      if (o.signal && o.signal.aborted) { resolve({ cancelled: true }); return; }
      if (o.signal) {
        o.signal.addEventListener('abort', () => {
          const p = pending.get(chat.id);
          if (p && p.waiter === w) pending.delete(chat.id);
          if (w.run && w.run.running && w.run.id) { w.run.stopped = true; D.run.stop(w.run.id).catch(() => {}); }
          settle(w, { cancelled: true });
          repaint(chat);
        }, { once: true });
      }
      runCommand(chat, command, cwd, o.approval || null, w);
    });
  }
  // For the agent: start a server and resolve once it is running, with { run } (watch run.out,
  // run.running, run.code; stop it with D.run.stop(run.id)). Stop (the signal) stops it too.
  function serve(chat, command, cwd, o) {
    return exec(chat, command, cwd, Object.assign({}, o, { serve: true, timeoutMs: 0 }));
  }

  let outFrame = 0;
  function onRunEvent(chat, r, ev) {
    if (ev.type === 'start') { r.id = ev.runId; return; }
    if (ev.type === 'output') {
      r.out += ev.text;
      if (r.out.length > MAX_OUT) r.out = r.out.slice(r.out.length - MAX_OUT);
      if (!r.url) {
        const m = LOCAL_URL.exec(ev.text);
        if (m) { r.url = m[0].replace('0.0.0.0', 'localhost').replace('[::1]', 'localhost'); repaint(chat); return; }
      }
      if (!outFrame) outFrame = requestAnimationFrame(() => { outFrame = 0; paintOutputs(); });
      return;
    }
    if (ev.type === 'exit') {
      r.running = false; r.code = ev.code; repaint(chat);
      if (r.waiter) settle(r.waiter, r.stopped && !r.timedOut ? { stoppedByUser: true } : { code: ev.code, output: r.out, timedOut: r.timedOut, timeoutMs: r.waiter.timeoutMs });
      return;
    }
    if (ev.type === 'error') { r.running = false; r.error = ev.message; repaint(chat); if (r.waiter) settle(r.waiter, { error: ev.message }); }
  }
  function paintOutputs() {
    runs.forEach(list => list.forEach(r => {
      const el = document.getElementById('dkOut-' + r.key);
      if (!el || el.textContent.length === r.out.length) return;
      const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 24;
      el.textContent = r.out;
      if (atEnd) el.scrollTop = el.scrollHeight;
    }));
  }

  // ------------------------------------------------------------------ Run tab
  function approvalHTML(p, inChat) {
    const pv = p.preview, refuse = pv.verdict === 'refuse';
    const short = p.command.length > 48 ? p.command.slice(0, 46) + '…' : p.command;
    const title = refuse ? 'Forge won\'t run this command' : p.waiter ? 'Allow <code>' + esc(short) + '</code> for this project?' : 'Run this command?';
    return '<div class="dk-approve' + (refuse ? ' refuse' : '') + (inChat ? ' in-chat' : '') + '" role="alertdialog" aria-label="' + (refuse ? 'Command refused' : 'Approve command') + '">' +
      '<div class="dk-ah">' + ic(refuse ? 'lock' : 'terminal') + '<span>' + title + '</span></div>' +
      (p.waiter && !refuse ? '<p class="rp-muted">The agent wants to run this to check its change. If it fails, the agent fixes the code and runs it again, at most 3 times, without asking again.</p>' : '') +
      '<pre class="rp-cmd">' + esc(pv.display) + '</pre>' +
      '<p class="rp-muted">' + ic('folder') + esc(pv.cwd) + '</p>' +
      '<p class="dk-reason">' + esc(pv.reason) + '</p>' +
      '<div class="rp-actions">' + (refuse
        ? (pv.stored === 'deny' ? '<button class="mini" data-act="dk-forget">Forget my "Deny"</button>' : '') + '<button class="mini" data-act="dk-dismiss">OK</button>'
        : '<button class="mini primary" data-act="dk-allow" data-approval="once">' + ic('play') + ' Allow once</button>' +
          (pv.allowAlways ? '<button class="mini" data-act="dk-allow" data-approval="always">Always allow in this project</button>' : '') +
          '<button class="mini ghost" data-act="dk-deny">Deny</button>') +
      '</div></div>';
  }
  // `newer`: the same command ran again later, so this failure needs no "Fix with AI".
  function runHTML(r, newer) {
    // Stopped by the user: not a failure, whatever exit code Windows reports for it.
    const state = r.running ? (r.stopped ? 'Stopping…' : 'Running…') : r.error ? 'Couldn\'t run' : r.timedOut ? 'Stopped: it ran too long' : r.stopped ? 'Stopped' : r.code === 0 ? 'Finished' : r.code == null ? 'Stopped' : 'Exited with code ' + r.code;
    const cls = r.running ? 'on' : r.error ? 'bad' : r.stopped ? '' : r.code != null && r.code !== 0 ? 'bad' : 'ok';
    return '<div class="dk-run">' +
      '<div class="dk-rh"><span class="dk-dot ' + cls + '"></span><code title="' + esc(r.command) + '">' + esc(r.command) + '</code>' +
        (r.cwd ? '<span class="dk-cwd">' + esc(r.cwd) + '</span>' : '') + '<span class="dk-state">' + state + '</span>' +
        (r.url ? '<button class="mini" data-act="dk-open-url" data-url="' + esc(r.url) + '">' + ic('external') + ' Open ' + esc(r.url.replace(/^https?:\/\//, '')) + '</button>' : '') +
        (r.running ? '<button class="mini" data-act="dk-stop" data-key="' + r.key + '">' + ic('stop') + ' Stop</button>'
          : (cls === 'bad' && !newer ? '<button class="mini primary" data-act="dk-fix" data-key="' + r.key + '">' + ic('wrench') + ' Fix with AI</button>' : '') +
            '<button class="mini ghost" data-act="dk-clear" data-key="' + r.key + '" title="Remove" aria-label="Remove">' + ic('x') + '</button>') +
      '</div>' +
      (r.error ? '<p class="dk-reason">' + esc(r.error) + '</p>' : '') +
      '<pre class="dk-out" id="dkOut-' + r.key + '" tabindex="0" aria-label="Output of ' + esc(r.command) + '">' + esc(r.out) + '</pre></div>';
  }

  // The first card of the Run tab in the desktop app.
  function runCardHTML(chat, guide, tag) {
    const pid = linked(chat), f = folders.get(chat.id);
    let h = '<section class="rp-card dk"><div class="rp-h"><h4>Run it on this computer</h4>' + (tag || '') + '</div>';
    if (!pid) {
      return h + '<p>Save the project to a folder on this computer to run it here. Forge keeps the folder in step with the editor and saves a Git checkpoint before each AI change, so any change can be undone.</p>' +
        '<div class="rp-actions"><button class="mini primary" data-act="dk-link">' + ic('folder') + ' Save to Documents\\Forge Projects</button></div></section>';
    }
    if (!f) loadFolder(chat);
    h += '<p class="rp-muted dk-path" title="' + esc(f ? f.path : '') + '">' + ic('folder') + (f ? (f.exists ? esc(f.path) : 'The folder is missing. Running a command makes it again.') : 'Finding the folder…') + '</p>' +
      '<div class="rp-actions"><button class="mini" data-act="dk-reveal">' + ic('external') + ' Show in File Explorer</button>' +
      '<button class="mini" data-act="dk-undo"' + (chat.running ? ' disabled' : '') + '>' + ic('refresh') + ' Undo last AI change</button></div>';
    if (chat.ws.files['FORGE.md'] == null && chat.ws.order.length) {
      h += '<div class="dk-cmd dk-rules"><span>No FORGE.md yet. It tells the AI this project\'s stack, commands and naming rules.</span>' +
        '<button class="mini" data-act="dk-forge-again"' + (chat.running ? ' disabled' : '') + '>' + ic('pen') + ' Draft FORGE.md</button></div>';
    }
    const cmds = commandsFrom(guide);
    if (cmds.length) {
      h += '<div class="dk-cmds">' + cmds.map(c => '<div class="dk-cmd"><code>' + esc(c.cmd) + '</code>' + (c.cwd ? '<span class="dk-cwd">' + esc(c.cwd) + '</span>' : '') +
        '<button class="mini" data-act="dk-run" data-cmd="' + esc(c.cmd) + '" data-cwd="' + esc(c.cwd) + '">' + ic('play') + ' Run</button></div>').join('') + '</div>';
    }
    h += '<div class="dk-custom"><input id="dkCmd" class="dk-input" type="text" spellcheck="false" autocomplete="off" placeholder="Another command, e.g. npm test" aria-label="Command to run in the project folder">' +
      '<button class="mini" data-act="dk-run-custom">' + ic('play') + ' Run</button></div>' +
      '<p class="rp-muted">' + ic('lock') + 'Forge shows each command before it runs. Deleting files, system tools and paths outside the project are blocked.</p>';
    const p = pending.get(chat.id);
    if (p) h += approvalHTML(p);
    h += (runs.get(chat.id) || []).map((r, i, all) => runHTML(r, all.slice(0, i).some(x => x.command === r.command && x.cwd === r.cwd))).join('');
    return h + '</section>';
  }

  // ------------------------------------------------------------------ in the chat
  // The agent's "Allow npm test for this project?" also shows under its message.
  function chatApprovalHTML(chat, m) {
    const p = pending.get(chat.id);
    if (!p || !p.waiter || !chat.running || chat.running.msg !== m) return '';
    return approvalHTML(p, true);
  }
  // A FORGE.md draft for an opened folder: shown while it is written, saved when the user says so.
  function forgeHTML(chat, m) {
    const running = !!(chat.running && chat.running.msg === m);
    const f = m.forge || {};
    const draft = f.draft != null ? f.draft : agent.forgeDraftFrom(m.text, true);
    let h = '<div class="dk-forge"><p>' + (f.status === 'saved' ? 'FORGE.md is saved in the project folder. Forge sends it with every request, so the AI keeps to this project\'s stack, commands and naming. Edit it any time.'
      : 'This folder has no FORGE.md, the project rules file Forge sends with every request. Here is a draft made from the project\'s files.') + '</p>';
    if (draft) h += '<pre class="dk-draft" tabindex="0" aria-label="FORGE.md draft">' + esc(draft) + '</pre>';
    else if (running) h += '<pre class="dk-draft"></pre>';
    if (!running && f.status === 'draft') {
      h += '<div class="rp-actions"><button class="mini primary" data-act="dk-forge-save" data-id="' + m.id + '">' + ic('check') + ' Save FORGE.md</button>' +
        '<button class="mini ghost" data-act="dk-forge-discard" data-id="' + m.id + '">Don\'t save</button></div>';
    } else if (f.status === 'saved') {
      h += '<div class="rp-actions"><button class="mini" data-act="open-file" data-f="FORGE.md">' + ic('file') + ' Open FORGE.md</button></div>';
    } else if (f.status === 'discarded') {
      h += '<p class="rp-muted">Not saved.' + (chat.ws.files['FORGE.md'] == null ? ' Draft it again from the Run tab when you want it.' : '') + '</p>';
    } else if (!running && m.error) {
      h += '<div class="rp-actions"><button class="mini primary" data-act="resume" data-id="' + m.id + '">' + ic('refresh') + ' Try again</button></div>';
    }
    return h + '</div>';
  }
  async function saveForge(chat, m) {
    if (!m || !m.forge || m.forge.status !== 'draft' || chat.running) return;
    m.forge.status = 'saving';
    await beforeChange(chat, 'FORGE.md');   // Undo takes it away again
    const ws = chat.ws;
    ws.files['FORGE.md'] = m.forge.draft.replace(/\s*$/, '\n');
    if (!ws.order.includes('FORGE.md')) ws.order.unshift('FORGE.md');
    ws.active = 'FORGE.md';
    m.forge.status = 'saved';
    app.msgChanged(chat, m);
    app.filesChanged(chat);
  }
  function addFile(chat, path, content) {
    const ws = chat.ws, k = known.get(chat.id);
    ws.files[path] = content;
    if (!ws.order.includes(path)) ws.order.push(path);
    if (k) { k.files.set(path, content); k.paths.add(path); k.mine.add(path); }
  }

  const agent = createAgent({
    D: D, linked: linked, addFile: addFile, exec: exec, serve: serve,
    sync: chat => queue(chat, async () => { await ensureFolder(chat); await mirrorNow(chat, true); })
  });

  // ------------------------------------------------------------------ clicks
  function onAction(act, t, chat) {
    const find = key => (runs.get(chat.id) || []).find(r => r.key === key);
    switch (act) {
      case 'dk-link':
        queue(chat, async () => { await ensureFolder(chat); await mirrorNow(chat, true); })
          .then(() => { app.toast('Saved to ' + baseName((folders.get(chat.id) || {}).path)); repaint(chat); })
          .catch(e => app.toast('Couldn\'t make the folder: ' + e.message));
        break;
      case 'dk-reveal': if (linked(chat)) D.projects.reveal(linked(chat)).catch(e => app.toast(e.message)); break;
      case 'dk-undo': undo(chat); break;
      case 'dk-run': runCommand(chat, t.dataset.cmd, t.dataset.cwd); break;
      case 'dk-run-custom': {
        const inp = document.getElementById('dkCmd');
        const v = inp ? inp.value : '';
        if (inp) inp.value = '';
        runCommand(chat, v, '');
        break;
      }
      case 'dk-allow': { const p = pending.get(chat.id); if (p) runCommand(chat, p.command, p.cwd, t.dataset.approval, p.waiter); break; }
      case 'dk-deny': {
        const p = pending.get(chat.id);
        pending.delete(chat.id);
        if (p && p.waiter) settle(p.waiter, { denied: true });
        repaint(chat);
        if (p && linked(chat)) D.policy.decide(linked(chat), p.command, 'deny', p.cwd || null).then(() => app.toast('Denied. Forge won\'t run that command in this project.')).catch(() => {});
        break;
      }
      case 'dk-forget': {
        const p = pending.get(chat.id);
        if (p && linked(chat)) D.policy.forget(linked(chat), p.command).then(() => runCommand(chat, p.command, p.cwd, null, p.waiter)).catch(e => app.toast(e.message));
        break;
      }
      case 'dk-dismiss': { const p = pending.get(chat.id); pending.delete(chat.id); if (p && p.waiter) settle(p.waiter, { refused: true, reason: p.preview.reason, stored: p.preview.stored }); repaint(chat); break; }
      case 'dk-forge-save': saveForge(chat, chat.messages.find(x => x.id === t.dataset.id)).catch(e => app.toast('Couldn\'t save FORGE.md: ' + e.message)); break;
      case 'dk-forge-discard': {
        const m = chat.messages.find(x => x.id === t.dataset.id);
        if (m && m.forge && m.forge.status === 'draft') { m.forge.status = 'discarded'; app.msgChanged(chat, m); }
        break;
      }
      case 'dk-forge-again': if (!chat.running) app.draftForgeMd(chat); break;
      case 'dk-srv-save': saveServer().then(n => { if (n != null) srvStatus('ok', n + 'Saved.'); }, e => srvStatus('bad', 'Couldn\'t save: ' + e.message)); break;
      case 'dk-srv-test': testServer(); break;
      case 'dk-srv-use': saveServer().then(n => { if (n != null) app.useModel('local:server'); }, e => srvStatus('bad', 'Couldn\'t save: ' + e.message)); break;
      case 'dk-srv-forget': forgetServerKey(); break;
      case 'dk-where': if (t.value && whereChoice[t.dataset.id] !== t.value) { whereChoice[t.dataset.id] = t.value; redrawKeys(); } break;
      case 'dk-pc-use': app.useModel('pc:' + t.dataset.id + ':' + pc.modelFor(t.dataset.id)); break;
      case 'dk-pc-del': removePcKey(t.dataset.id); break;
      case 'dk-stop': {
        const r = find(t.dataset.key);
        if (r && r.id) { r.stopped = true; repaint(chat); D.run.stop(r.id).catch(e => { r.stopped = false; repaint(chat); app.toast(e.message); }); }
        break;
      }
      case 'dk-clear': { const list = runs.get(chat.id) || [], i = list.findIndex(r => r.key === t.dataset.key); if (i >= 0 && !list[i].running) { list.splice(i, 1); repaint(chat); } break; }
      case 'dk-fix': {
        const r = find(t.dataset.key);
        if (r) app.fixError('Command: ' + r.command + (r.cwd ? ' (in ' + r.cwd + ')' : '') + '\n' + (r.error || r.out.slice(-3000)));
        break;
      }
      case 'dk-open-url': D.app.openExternal(t.dataset.url).catch(e => app.toast(e.message)); break;
      case 'dk-update': installUpdate(); break;
      default: return false;
    }
    return true;
  }

  // ------------------------------------------------------------------ open an existing folder
  // Returns { title, files, projectId, warning } for app.js to turn into a Code chat, or null.
  async function importFolder() {
    const res = await D.projects.openFolder();
    if (!res) return null;
    const snap = await D.fs.snapshot(res.project.id);
    const notes = [];
    if (res.scan && res.scan.warning) notes.push(res.scan.warning);
    if (snap.truncated) notes.push('Only the first 500 files (5 MB) are shown in the editor.');
    return { title: res.project.name, files: snap.files || {}, projectId: res.project.id, warning: notes.join(' ') };
  }
  function link(chat, projectId) {
    links[chat.id] = projectId;
    saveLinks();
    known.delete(chat.id);
  }

  // ------------------------------------------------------------------ local AI
  // Same contract as app.js ollamaStream; Ollama is called from Rust.
  function localStream(o) { return D.ai.localStream(o); }
  async function testLocal(baseUrl, model) {
    try {
      const st = await D.ai.status({ baseUrl: baseUrl });
      if (!st.ok) return { cls: 'bad', msg: st.error || 'Couldn\'t reach Ollama at ' + baseUrl + '.' };
      const names = st.models.map(m => m.name);
      const has = names.some(n => n === model || n === model + ':latest');
      return {
        cls: has ? 'ok' : '',
        msg: names.length ? 'Ollama' + (st.version ? ' ' + st.version : '') + ' is running. ' + (has ? model + ' is installed.' : 'Install the model with: ollama pull ' + model)
          : 'Ollama is running but has no models yet. Run: ollama pull ' + model
      };
    } catch (e) {
      return { cls: 'bad', msg: e.message };
    }
  }

  // ------------------------------------------------------------------ your own AI server (task 38)
  // An OpenAI-compatible server (LM Studio, vLLM, NIM, a company gateway...) called from Rust.
  // Its key lives in Windows Credential Manager; the page only ever has the last 4 characters.
  // The key belongs to the site it was saved for, and is never sent anywhere else.
  const SERVER_KEY = 'provider:openai-server';
  const SERVER_CFG = 'forge.localServer';   // { url, model, last4, keyOrigin } in localStorage: no secrets
  const originOf = u => { try { return new URL(u).origin; } catch (e) { return ''; } };
  function readServer() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem(SERVER_CFG) || 'null'); } catch (e) { v = null; }
    v = v && typeof v === 'object' ? v : {};
    return { url: String(v.url || ''), model: String(v.model || ''), last4: v.last4 ? String(v.last4).slice(-4) : null, keyOrigin: String(v.keyOrigin || '') };
  }
  let srv = readServer();
  function writeServer() { try { localStorage.setItem(SERVER_CFG, JSON.stringify(srv)); } catch (e) { /* storage blocked */ } }
  const keyFor = () => (srv.last4 && srv.keyOrigin && srv.keyOrigin === originOf(srv.url) ? SERVER_KEY : null);
  // For app.js: the server when it is set up, and what ai.localStream needs to call it.
  const server = () => (srv.url && srv.model ? { url: srv.url, model: srv.model, last4: keyFor() ? srv.last4 : null } : null);
  const serverStream = () => ({ kind: 'openai', baseUrl: srv.url, keyName: keyFor() });

  function serverPaneHTML(inUse) {
    const saved = !!keyFor();
    return '<div class="dk-srv"><h4>Your own AI server</h4><p>LM Studio, vLLM, llama.cpp, NVIDIA NIM, a company gateway, or any service with an OpenAI-compatible API. Forge calls it from this computer, not through the Forge server.</p>' +
      '<div class="grid2"><div class="field"><label for="dkSrvUrl">Server URL</label><input type="text" id="dkSrvUrl" value="' + esc(srv.url) + '" placeholder="http://127.0.0.1:1234/v1" spellcheck="false" autocomplete="off"></div>' +
      '<div class="field"><label for="dkSrvModel">Model</label><input type="text" id="dkSrvModel" value="' + esc(srv.model) + '" placeholder="The model\'s name on the server" spellcheck="false" autocomplete="off"></div></div>' +
      '<div class="field"><label for="dkSrvKey">API key <span class="opt">optional</span></label><div class="row"><input type="password" id="dkSrvKey" placeholder="' +
        (saved ? 'Saved key ••••' + esc(srv.last4) + ' · leave empty to keep it' : 'Only if the server needs one') + '" autocomplete="off" spellcheck="false">' +
        '<button class="btn" data-act="show-key" data-for="dkSrvKey">Show</button></div>' +
      '<p class="dk-keynote">' + ic('lock') + '<span>Kept in Windows Credential Manager. Forge never shows it again (only its last 4 characters) and sends it only to this server.</span></p></div>' +
      '<div class="kd-status" id="dkSrvStatus" role="status"></div>' +
      '<div class="row-end">' + (saved ? '<button class="btn ghost danger" data-act="dk-srv-forget">Remove key</button>' : '') +
        '<button class="btn" data-act="dk-srv-test">Test connection</button><button class="btn" data-act="dk-srv-save">Save</button>' +
        '<button class="btn' + (inUse ? '' : ' primary') + '" data-act="dk-srv-use">' + (inUse ? ic('check') + 'In use' : 'Use this server') + '</button></div></div>';
  }
  function srvStatus(cls, msg) {
    const el = document.getElementById('dkSrvStatus');
    if (el) { el.className = 'kd-status ' + cls; el.textContent = msg; } else app.toast(msg);
  }
  const fieldVal = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };

  // Save what the form says. Returns a note for the status line, or null when something is missing.
  async function saveServer() {
    const url = fieldVal('dkSrvUrl').replace(/\/+$/, ''), model = fieldVal('dkSrvModel'), key = fieldVal('dkSrvKey');
    if (!/^https?:\/\/\S+$/i.test(url) || !originOf(url)) { srvStatus('bad', 'Enter the server\'s URL, for example http://127.0.0.1:1234/v1.'); return null; }
    if (!model) { srvStatus('bad', 'Enter the name of the model on the server.'); return null; }
    let note = '';
    if (key) {
      const r = await D.secrets.set(SERVER_KEY, key);
      srv.last4 = r.last4; srv.keyOrigin = originOf(url);
      note = 'The key is in Windows Credential Manager. ';
    } else if (srv.last4 && srv.keyOrigin !== originOf(url)) {
      // A new site: the old key was for another one, so it goes.
      await D.secrets.delete(SERVER_KEY).catch(() => {});
      srv.last4 = null; srv.keyOrigin = '';
      note = 'The saved key was for another server, so Forge removed it. ';
    }
    srv.url = url; srv.model = model;
    writeServer();
    app.modelsChanged();
    return note;
  }
  async function testServer() {
    let note;
    try { note = await saveServer(); } catch (e) { srvStatus('bad', 'Couldn\'t save: ' + e.message); return; }
    if (note == null) return;
    srvStatus('', note + 'Connecting to ' + srv.url + '…');
    try {
      const st = await D.ai.status({ kind: 'openai', baseUrl: srv.url, keyName: keyFor() });
      if (!st.ok) { srvStatus('bad', note + (st.error || 'Couldn\'t reach ' + srv.url + '.')); return; }
      const names = (st.models || []).map(m => m.name);
      const has = names.includes(srv.model);
      srvStatus(has ? 'ok' : '', note + 'Connected. ' + (!names.length ? 'The server lists no models; Forge will ask for ' + srv.model + '.'
        : has ? srv.model + ' is available.' : srv.model + ' isn\'t in its list: ' + names.slice(0, 6).join(', ') + (names.length > 6 ? '…' : '')));
    } catch (e) { srvStatus('bad', note + e.message); }
  }
  async function forgetServerKey() {
    if (!confirm('Remove the key for ' + (srv.url || 'your server') + ' from Windows Credential Manager?')) return;
    try { await D.secrets.delete(SERVER_KEY); } catch (e) { app.toast(e.message); return; }
    srv.last4 = null; srv.keyOrigin = '';
    writeServer();
    app.modelsChanged();
    srvStatus('', 'Key removed.');
  }
  // At start: the key may have been removed in Credential Manager itself.
  async function checkServerKey() {
    if (!srv.last4) return;
    try {
      const list = await D.secrets.list();
      const e = list.find(x => x.name === SERVER_KEY);
      if (!e) { srv.last4 = null; srv.keyOrigin = ''; writeServer(); app.modelsChanged(); }
      else if (e.last4 && e.last4 !== srv.last4) { srv.last4 = e.last4; writeServer(); app.modelsChanged(); }
    } catch (e) { /* Credential Manager unavailable: keep what we know */ }
  }

  // ------------------------------------------------------------------ My keys on this PC (task 38)
  // A provider key can stay in Windows Credential Manager instead of the Forge server; Rust then
  // calls the provider's OpenAI-compatible API straight from this computer (desktop-keys.js).
  const pc = createPcKeys(D);
  const whereChoice = {};   // provider id -> 'pc' | 'server', what the user picked in the form
  const KEY_FIELD = { name: 'api_key', label: 'API key', secret: true, required: true, placeholder: '' };
  // Providers for the My keys form when the Forge server's list isn't there (no account, offline).
  const pcProviders = () => pc.providers.map(p => ({ id: p.id, name: p.name, section: 'featured', fields: [KEY_FIELD], models: p.models,
    note: p.note || '', model_placeholder: 'model id', saved: false, last4: null, pcOnly: true }));
  // Where this provider's key goes: forced to the PC without the server's list, forced to the
  // server for providers without an OpenAI-compatible API, otherwise the user's pick (default PC,
  // or the server when only a server key exists, so "Update key" updates that one).
  function keyWhere(prov) {
    if (!prov) return 'server';
    if (prov.pcOnly) return 'pc';
    if (!pc.supports(prov.id)) return 'server';
    if (whereChoice[prov.id]) return whereChoice[prov.id];
    return prov.saved && !pc.get(prov.id) ? 'server' : 'pc';
  }
  function keyWhereHTML(prov) {
    if (!prov) return '';
    const w = keyWhere(prov), mine = pc.get(prov.id);
    const status = '<div class="kd-status" id="dkKeyStatus" role="status"></div>';
    if (prov.pcOnly) {
      return '<p class="dk-keynote">' + ic('lock') + '<span>Kept on this PC in Windows Credential Manager. Forge calls ' + esc(prov.name) +
        ' from this computer, so the key never goes to the Forge server' + (mine ? '. Saved key ••••' + esc(mine.last4) + '.' : '.') + '</span></p>' + status;
    }
    if (!pc.supports(prov.id)) return '<p class="dk-keynote">' + ic('shield') + '<span>' + esc(prov.name) + ' keys are kept on the Forge server, encrypted.</span></p>' + status;
    const opt = (v, title, sub) => '<label class="dk-opt' + (w === v ? ' on' : '') + '"><input type="radio" name="dkWhere" value="' + v + '" data-act="dk-where" data-id="' + esc(prov.id) + '"' +
      (w === v ? ' checked' : '') + '><span><b>' + title + '</b><small>' + sub + '</small></span></label>';
    return '<div class="dk-where" role="radiogroup" aria-label="Where to keep the key"><div class="dk-where-h">Keep the key</div>' +
      opt('pc', 'On this PC' + (mine ? ' <code>••••' + esc(mine.last4) + '</code>' : ''), 'In Windows Credential Manager. Forge calls ' + esc(prov.name) + ' from this computer and the key never goes to the Forge server. Only this PC can use it.') +
      opt('server', 'On the Forge server' + (prov.saved && prov.last4 ? ' <code>••••' + esc(prov.last4) + '</code>' : ''), 'Encrypted. Works on the web and on your other devices.') +
      '</div>' + status;
  }
  const pcSaved = id => !!pc.get(id);
  function pcSavedHTML(modelId) {
    return pc.list().map(k => {
      const on = (modelId || '').indexOf('pc:' + k.id + ':') === 0;
      return '<div class="kd-key' + (on ? ' on' : '') + '"><div class="kk-name"><b>' + esc(k.name) + '</b><code>on this PC · ••••' + esc(k.last4) + '</code></div>' +
        '<input type="text" list="dl-pc-' + esc(k.id) + '" data-pc-model="' + esc(k.id) + '" value="' + esc(k.model) + '" spellcheck="false" aria-label="' + esc(k.name) + ' model">' +
        '<datalist id="dl-pc-' + esc(k.id) + '">' + k.models.map(m => '<option value="' + esc(m.id) + '">' + esc(m.name + (m.code ? ' · Recommended for code' : '')) + '</option>').join('') + '</datalist>' +
        '<button class="btn' + (on ? '' : ' primary') + '" data-act="dk-pc-use" data-id="' + esc(k.id) + '">' + (on ? 'In use' : 'Use') + '</button>' +
        '<button class="btn ghost danger" data-act="dk-pc-del" data-id="' + esc(k.id) + '" title="Remove this key from this PC" aria-label="Remove the ' + esc(k.name) + ' key from this PC">' + ic('trash') + '</button></div>';
    }).join('');
  }
  // Model menu entries for app.js (mode 'byok', onPc: true).
  function pcModels() {
    const out = [];
    pc.list().forEach(k => {
      [...new Set([k.model].concat(k.models.map(m => m.id)))].filter(Boolean).slice(0, 4).forEach(mid => {
        const info = k.models.find(m => m.id === mid);
        out.push({ id: 'pc:' + k.id + ':' + mid, provider: k.id, providerName: k.name, model: mid, name: (info && info.name) || mid,
          desc: k.name + (info && info.code ? ' · Recommended for code' : '') + ' · on this PC · key ••' + k.last4 });
      });
    });
    return out;
  }
  const pcStream = id => pc.stream(id);
  function keyStatus(cls, msg) {
    const el = document.getElementById('dkKeyStatus');
    if (el) { el.className = 'kd-status ' + cls; el.textContent = msg; } else if (msg) app.toast(msg);
  }
  // Save from the My keys form. Returns the model id to select; throws with a message to show.
  async function savePcKey(id, key, model) {
    await pc.save(id, key, model);
    app.modelsChanged();
    return 'pc:' + id + ':' + pc.modelFor(id);
  }
  // Is the key right? Start a tiny answer and stop as soon as the provider accepts the request.
  async function testPcKey(id) {
    const s = pc.stream(id), p = pc.info(id), model = pc.modelFor(id);
    if (!s) return;
    keyStatus('', 'Checking the key with ' + p.name + '…');
    const ac = new AbortController();
    let opened = false;
    try {
      const gen = D.ai.localStream(Object.assign({}, s, { apiId: model, messages: [{ role: 'user', content: 'Reply with OK.' }], signal: ac.signal,
        onOpen: () => { opened = true; ac.abort(); } }));
      for await (const piece of gen) { if (piece) { opened = true; break; } }
    } catch (e) {
      if (!(e && e.name === 'AbortError')) { keyStatus('bad', 'Saved on this PC, but ' + e.message); return; }
    }
    if (opened) keyStatus('ok', 'Saved on this PC. ' + p.name + ' accepted the key and the model ' + model + '.');
    else keyStatus('bad', 'Saved on this PC, but ' + p.name + ' didn\'t answer.');
  }
  async function removePcKey(id) {
    const p = pc.info(id);
    if (!p || !confirm('Remove your ' + p.name + ' key from this PC (Windows Credential Manager)?')) return;
    try { await pc.remove(id); } catch (e) { app.toast(e.message); return; }
    app.modelsChanged();
    app.toast(p.name + ' key removed from this PC');
  }
  // Re-draw the open form after a choice, keeping what was typed.
  function redrawKeys() {
    const typed = {};
    document.querySelectorAll('#keysBody [data-field], #kModel').forEach(el => { typed[el.id] = el.value; });
    app.modelsChanged();
    Object.keys(typed).forEach(k => { const el = document.getElementById(k); if (el && typed[k]) el.value = typed[k]; });
  }

  // ------------------------------------------------------------------ updates
  // A new version: a green "Update" button in the top bar, just before the light/dark button.
  let updateTo = '';
  async function checkUpdate() {
    try {
      const u = await D.updates.check();
      if (!u.available || document.getElementById('dkUpdate')) return;
      const theme = document.getElementById('themeBtn');
      if (!theme) return;
      updateTo = String(u.version || '');
      const tip = 'Forge ' + updateTo + ' is ready. Click to restart and update.';
      theme.insertAdjacentHTML('beforebegin', '<button class="pill live dk-upd" id="dkUpdate" data-act="dk-update" title="' + esc(tip) + '" aria-label="' + esc(tip) + '">' +
        ic('download') + '<span>Update</span></button>');
    } catch (e) { /* offline or no updates set up */ }
  }
  async function installUpdate() {
    const b = document.getElementById('dkUpdate');
    if (!b || b.disabled) return;
    if (!confirm('Restart Forge now to update to ' + (updateTo || 'the new version') + '?\n\nYour chats and project files are saved. Anything still running stops.')) return;
    const label = b.querySelector('span');
    b.disabled = true; if (label) label.textContent = 'Updating…';
    app.toast('Downloading the update…');
    try { await D.updates.install(); } catch (e) { app.toast(e.message); b.disabled = false; if (label) label.textContent = 'Update'; }
  }

  function init() {
    const local = !!(app.user && app.user.local);
    // Local data is kept per account; no account (no-account.js) is the "local" one.
    readyP = D.app.useAccount(local ? null : app.user && app.user.id).catch(() => null)
      .then(() => D.settings.get(LINKS_KEY)).then(v => { links = v || {}; }, () => { links = {}; })
      .then(() => {
        app.chats().forEach(c => { if (c.mode === 'code' && links[c.id] && !known.has(c.id)) known.set(c.id, baseline(c)); });
        const c = app.cur();
        if (c) repaint(c);
      });
    if (local) {
      // No account: the sidebar's "Sign out" leaves no-account mode for the sign-in screen.
      const so = document.querySelector('[data-act="sign-out"]');
      if (so && so.lastChild && so.lastChild.nodeType === 3) so.lastChild.textContent = 'Sign in';
      if (so) so.title = 'Sign in or create an account. Chats made without one stay on this computer.';
    }
    // Open folder: its own row under New chat / New project and Search, lined up with them.
    const nb = document.querySelector('.sidebar [data-act="new-chat"]');
    if (nb && !document.querySelector('[data-act="dk-open-folder"]')) {
      const code = app.cur() && app.cur().mode === 'code';   // Code projects only; app.js shows or hides it as the mode changes
      (nb.closest('.side-new') || nb).insertAdjacentHTML('afterend', '<button class="side-folder" data-act="dk-open-folder" title="Open a project folder from this computer"' + (code ? '' : ' hidden') + '>' + ic('folder') + '<span>Open folder</span></button>');
    }
    document.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.target && e.target.id === 'dkCmd') {
        e.preventDefault();
        const b = document.querySelector('[data-act="dk-run-custom"]');
        if (b) b.click();
      }
    });
    // A saved PC key's model box in My keys.
    document.addEventListener('change', e => {
      const id = e.target && e.target.dataset && e.target.dataset.pcModel;
      if (id && pc.setModel(id, e.target.value)) app.modelsChanged();
    });
    setTimeout(checkUpdate, 4000);
    checkServerKey();
    pc.check().then(changed => { if (changed) app.modelsChanged(); });
  }

  return {
    enabled: true, init, onAction, runCardHTML, mirrorSoon, beforeChange, importFolder, link, localStream, testLocal,
    linked: chat => !!linked(chat), agent, chatApprovalHTML, forgeHTML, server, serverStream, serverPaneHTML,
    pcProviders, keyWhere, keyWhereHTML, pcSaved, pcSavedHTML, pcCount: () => pc.list().length, pcModels, pcStream, savePcKey, testPcKey,
    // The GitHub token for Import and Push, in Windows Credential Manager (engine/github.js; app.js reads it back).
    ghToken: { get: () => D.secrets.get('session:github'), set: v => D.secrets.set('session:github', v), del: () => D.secrets.delete('session:github') }
  };
}
