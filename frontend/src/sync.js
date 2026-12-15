// Keeps the server in step with the app. The app works on its in-memory state; after each save we
// send only what changed since the last successful sync. A copy also stays in localStorage, so the
// app opens offline and unsent changes are pushed the next time the server can be reached.

const WS_FILE = '.forge/workspace.json';          // non-file workspace state, stored in the project
const WS_KEEP = ['slides', 'slidesTitle', 'doc', 'sheet', 'sources', 'order', 'template', 'checks', 'outFrom', 'docOther', 'paper', 'paperVenue', 'paperStyle', 'paperSources', 'git'];
const WS_UI = ['tab', 'slideIdx', 'device', 'pvStore'];   // per-device state (the preview app's saved data too), kept locally only
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RETRY_MS = 15000;

function readJSON(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; /* storage full or blocked */ } }
function removeKey(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }

// Fast change detector (not for security): two 32-bit FNV-style hashes plus the length.
function hash(str) {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 2246822519) ^ (b >>> 15);
  }
  return (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36) + '.' + str.length.toString(36);
}

function projectFiles(ws) {
  const files = Object.assign({}, ws.files || {});
  const extra = {};
  WS_KEEP.forEach(k => { if (ws[k] !== undefined && ws[k] !== null) extra[k] = ws[k]; });
  if (Array.isArray(extra.term)) extra.term = extra.term.slice(-200);
  files[WS_FILE] = JSON.stringify(extra);
  return files;
}

function messagePayload(m, seq) {
  const meta = {};
  Object.keys(m).forEach(k => { if (k !== 'id' && k !== 'role' && k !== 'text' && k !== 'model' && k !== 'streaming') meta[k] = m[k]; });
  return { id: m.id, seq: seq, role: m.role, content: m.text || '', model: m.model || null, meta: meta };
}

const chatMetaHash = c => hash(JSON.stringify([c.title, c.mode]));
// JSON with sorted keys: the server's database may hand back message details in another key order.
const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v === undefined ? null : v);

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

// Mistakes the server will repeat every time (bad data, too large): don't retry them forever.
const isPermanent = e => e && !e.offline && e.status >= 400 && e.status < 500 && ![401, 408, 409, 429].includes(e.status);

/** A chat as the app keeps it, from the server's chat, messages and files (also used for chats shared with you). */
export function toLocalChat(c, msgs, filesOut, prev) {
  const files = Object.assign({}, filesOut.files || {});
  let extra = {};
  if (files[WS_FILE] != null) { try { extra = JSON.parse(files[WS_FILE]) || {}; } catch (e) { extra = {}; } delete files[WS_FILE]; }
  const order = (Array.isArray(extra.order) ? extra.order : []).filter(p => p in files);
  Object.keys(files).forEach(p => { if (order.indexOf(p) < 0) order.push(p); });
  const ws = Object.assign({}, extra, { files: files, order: order });
  const pws = prev && prev.ws;
  if (pws) WS_UI.forEach(k => { if (pws[k] !== undefined) ws[k] = pws[k]; });
  ws.active = pws && pws.active && pws.active in files ? pws.active : (order.indexOf('index.html') >= 0 ? 'index.html' : (order[0] || null));
  const out = {
    id: c.id, title: c.title, mode: c.mode, created: Date.parse(c.created_at) || Date.now(), projectId: c.project_id,
    updated: Date.parse(c.changed_at || c.updated_at) || Date.now(),   // auto-delete counts from the last change
    serverAt: c.changed_at || c.updated_at || null,                   // a team's chat: reload when this moves
    messages: msgs.map(m => Object.assign({}, m.meta || {}, { id: m.id, role: m.role, text: m.content, model: m.model || undefined })),
    ws: ws
  };
  // Shared with a team: your role (owner, edit or view), the owner when it isn't you, and the teams.
  if (c.teams && c.teams.length) out.teams = c.teams.slice();
  if (c.role && c.role !== 'owner') { out.role = c.role; out.owner = c.owner || null; if (c.role === 'view') out.readOnly = true; }
  return out;
}
const notMine = c => !!c.role && c.role !== 'owner';

export function createSync(api, user) {
  const LOCAL = 'forge.state.' + user.id;
  const SNAP = 'forge.synced.' + user.id;
  let snap = readJSON(SNAP, null) || { chats: {} };
  let live = null, timer = null, retry = null, running = null, again = false;
  let ui = { toast: () => {} };
  const fileSaves = new Map();   // chat id -> its last version save; all saves for a chat wait their turn
  let closed = false;  // set on sign-out: stop writing this user's data

  const saveSnap = () => writeJSON(SNAP, snap);
  function status(kind, text) {
    const el = document.getElementById('syncStatus');
    if (el) { el.textContent = text; el.dataset.kind = kind; }
  }

  // ------------------------------------------------------------ what changed
  function diff(chats) {
    const ops = [];
    // Oldest first, so the server's creation order matches the sidebar (newest at the top).
    for (const c of chats.slice().reverse()) {
      if (!UUID_RE.test(c.id) || c.readOnly) continue;   // a team's chat you can only read: nothing to send
      const s = snap.chats[c.id];
      const metaH = chatMetaHash(c);
      // Someone else's chat (a team's): only its owner renames it.
      if ((!s || s.meta !== metaH) && !(notMine(c) && s)) ops.push({ kind: 'chat', chat: c, h: metaH });
      // While a chat is running, its last (unfinished) answer and its files wait until it is done.
      const busy = !!c.running;
      const last = busy ? c.messages.length - 1 : c.messages.length;
      c.messages.forEach((m, i) => {
        if (i >= last || m.streaming || !UUID_RE.test(m.id)) return;
        const p = messagePayload(m, i), h = hash(JSON.stringify(p));
        if (!s || s.msgs[m.id] !== h) ops.push({ kind: 'msg', chat: c, payload: p, h: h });
      });
      if (busy) continue;
      const files = projectFiles(c.ws), fh = {}, old = (s && s.files) || {};
      Object.keys(files).forEach(p => { fh[p] = hash(files[p]); });
      const changed = {}, deleted = [];
      Object.keys(fh).forEach(p => { if (old[p] !== fh[p]) changed[p] = files[p]; });
      Object.keys(old).forEach(p => { if (!(p in fh)) deleted.push(p); });
      if (Object.keys(changed).length || deleted.length) ops.push({ kind: 'files', chat: c, files: files });
    }
    Object.keys(snap.chats).forEach(id => { if (!chats.some(c => c.id === id)) ops.push({ kind: 'delete', id: id }); });
    return ops;
  }

  // Save `files` (copied when the save was asked for) as a new version. Saves for one chat run one
  // after another, and each works out what changed when its turn comes, so a build's checkpoint
  // and the background sync never send the same change twice or race for the version number.
  function saveFiles(chat, files, runId, ensure) {
    const id = chat.id;
    const job = (fileSaves.get(id) || Promise.resolve()).catch(() => {}).then(async () => {
      if (ensure && !(await ensure())) return false;
      const s = snap.chats[id]; if (!s || !s.projectId) return false;
      const fh = {}, old = s.files || {}, changed = {}, deleted = [];
      Object.keys(files).forEach(p => { fh[p] = hash(files[p]); if (old[p] !== fh[p]) changed[p] = files[p]; });
      Object.keys(old).forEach(p => { if (!(p in fh)) deleted.push(p); });
      if (!Object.keys(changed).length && !deleted.length) return true;
      await api.saveVersion(s.projectId, { files: changed, deleted: deleted, run_id: runId || null });
      s.files = fh; saveSnap(); chat.updated = Date.now();
      return true;
    });
    fileSaves.set(id, job);
    job.finally(() => { if (fileSaves.get(id) === job) fileSaves.delete(id); }).catch(() => {});
    return job;
  }

  // Creating or renaming one chat goes out one request at a time, so the background save and a
  // build that needs the chat right away can't both create it.
  const chatOps = new Map();
  function applyChat(op) {
    const id = op.chat.id;
    const job = (chatOps.get(id) || Promise.resolve()).catch(() => {}).then(() => upsertChat(op));
    chatOps.set(id, job);
    job.finally(() => { if (chatOps.get(id) === job) chatOps.delete(id); }).catch(() => {});
    return job;
  }
  async function upsertChat(op) {
    const c = op.chat, done = snap.chats[c.id];
    if (done && done.meta === op.h && done.projectId) { c.projectId = done.projectId; return; }
    const body = { id: c.id, title: String(c.title || 'New chat').slice(0, 200), mode: c.mode, project_id: c.projectId || null };
    let r;
    try { r = await api.upsertChat(body); } catch (e) {
      if (e.status !== 404 || !body.project_id) throw e;
      body.project_id = null;  // its project was deleted elsewhere: start a new one
      r = await api.upsertChat(body);
    }
    const s = snap.chats[c.id] || (snap.chats[c.id] = { meta: '', projectId: null, msgs: {}, files: {} });
    s.meta = op.h; s.projectId = r.project_id; c.projectId = r.project_id; c.updated = Date.now();
  }
  async function apply(op) {
    if (op.kind === 'chat') {
      await applyChat(op);
    } else if (op.kind === 'msg') {
      const s = snap.chats[op.chat.id]; if (!s) return;
      await api.saveMessage(op.chat.id, op.payload);
      s.msgs[op.payload.id] = op.h; op.chat.updated = Date.now();
    } else if (op.kind === 'files') {
      await saveFiles(op.chat, op.files, null, null);
    } else if (op.kind === 'delete') {
      try { await api.deleteChat(op.id); } catch (e) { if (e.status !== 404) throw e; }
      delete snap.chats[op.id];
    }
  }

  function markDone(op) {
    // A permanent failure: remember it as handled so we don't send the same bad request forever.
    const s = op.chat && snap.chats[op.chat.id];
    if (op.kind === 'msg' && s) s.msgs[op.payload.id] = op.h;
    if (op.kind === 'files' && s) { const fh = {}; Object.keys(op.files).forEach(p => { fh[p] = hash(op.files[p]); }); s.files = fh; }
    if (op.kind === 'delete') delete snap.chats[op.id];
  }

  async function push(chats) {
    const ops = diff(chats);
    for (const op of ops) {
      try {
        await apply(op);
      } catch (e) {
        if (!isPermanent(e)) { saveSnap(); throw e; }
        markDone(op);
        ui.toast('Couldn\'t save to the server: ' + e.message);
      }
      saveSnap();
    }
    return ops.length;
  }

  // ------------------------------------------------------------ loading
  function snapshotOf(chats) {
    const out = { chats: {} };
    chats.forEach(c => {
      const s = { meta: chatMetaHash(c), projectId: c.projectId, msgs: {}, files: {} };
      c.messages.forEach((m, i) => { s.msgs[m.id] = hash(JSON.stringify(messagePayload(m, i))); });
      const files = projectFiles(c.ws);
      Object.keys(files).forEach(p => { s.files[p] = hash(files[p]); });
      out.chats[c.id] = s;
    });
    return out;
  }

  // src: where to read from; the server (api) unless given. The desktop app passes its local copy
  // when starting offline (desktop-offline.js), and keeps that copy up to date after a server load.
  async function pull(local, src) {
    const from = src || api, keep = !src && api.keepCopy;
    const list = await from.listChats();
    const prevById = {};
    ((local && local.chats) || []).forEach(c => { prevById[c.id] = c; });
    const chats = await pool(list, 4, async c => {
      const [msgs, files] = await Promise.all([
        from.listMessages(c.id),
        c.project_id ? from.getFiles(c.project_id) : Promise.resolve({ files: {} })
      ]);
      if (keep) keep.chat(c, msgs, files);
      return toLocalChat(c, msgs, files, prevById[c.id]);
    });
    if (keep) keep.prune(list.map(c => c.id));
    chats.sort((a, b) => b.created - a.created);
    // Compare against what the app will save (it adds default workspace fields), so the
    // first save after loading doesn't look like a change.
    snap = snapshotOf(chats);
    saveSnap();
    if (!chats.length) return null;
    return { v: 1, cur: local && local.cur, modelId: local && local.modelId, chats: chats };
  }

  window.addEventListener('online', () => { clearTimeout(retry); run(); });

  return {
    /** Load chats: unsent local changes are pushed first, then the server copy is used. */
    async load(online) {
      const local = readJSON(LOCAL, null);
      // No copy in browser storage (cleared, or too big for it): the desktop app's local copy.
      const fromCopy = () => (api.keepCopy ? pull(null, api.keepCopy.local).catch(() => null) : null);
      if (!online) { status('offline', 'Offline · saved on this device'); return local || fromCopy(); }
      try {
        if (local && Array.isArray(local.chats) && diff(local.chats).length) await push(local.chats);
        const fromServer = await pull(local);
        status('ok', 'Saved');
        return fromServer;
      } catch (e) {
        if (!e.offline && !(e.status >= 500)) throw e;
        status('offline', 'Offline · saved on this device');
        clearTimeout(retry); retry = setTimeout(run, RETRY_MS);
        return local || fromCopy();
      }
    },
    attach(appUi) { ui = appUi; },
    /** Make sure the chat (and its project) exist on the server. Returns the project id, or null offline. */
    async ensureChat(chat) {
      if (closed || !UUID_RE.test(chat.id)) return null;
      if (notMine(chat)) return chat.projectId || null;   // a team's chat: it is on the server already
      try {
        const s = snap.chats[chat.id], h = chatMetaHash(chat);
        if (!s || s.meta !== h || !s.projectId) { await apply({ kind: 'chat', chat: chat, h: h }); saveSnap(); }
        return (snap.chats[chat.id] || {}).projectId || null;
      } catch (e) { return null; }
    },
    /** Save the project as it is right now as a version, even while the chat is busy (after each
     *  build step). The files are copied before this returns, so the caller doesn't need to wait. */
    checkpoint(chat, runId) {
      if (closed) return Promise.resolve(false);
      return saveFiles(chat, projectFiles(chat.ws), runId, () => this.ensureChat(chat)).catch(() => false);
    },
    // When browser storage is full, drop the old copy rather than keep one that is out of date
    // (it would send old changes later). The desktop app still has its local copy.
    saveLocal(data) { if (!closed && !writeJSON(LOCAL, data)) removeKey(LOCAL); },
    schedule(state) {
      if (closed) return;
      live = state;
      clearTimeout(timer);
      timer = setTimeout(run, 800);
    },
    /** Send everything now. Resolves true when the server has all changes. */
    async flush() {
      clearTimeout(timer);
      if (running) await running;
      if (!live) return true;
      try { await push(live.chats); status('ok', 'Saved'); return true; } catch (e) { return false; }
    },
    clearLocal() { closed = true; clearTimeout(timer); clearTimeout(retry); removeKey(LOCAL); removeKey(SNAP); },
    /** True while this chat has changes the server doesn't have yet. */
    pending(chat) { return diff([chat]).some(op => op.chat && op.chat.id === chat.id); },
    /** A chat as the server has it now (a team's chat someone else changed, or one just shared with your team).
     *  With `into`, that chat is updated in place, unless nothing changed; returns whether it changed. */
    async fetchChat(id, into) {
      const c = await api.getChat(id);
      const [msgs, files] = await Promise.all([api.listMessages(id), c.project_id ? api.getFiles(c.project_id) : Promise.resolve({ files: {} })]);
      const fresh = toLocalChat(c, msgs, files, into);
      const s = snapshotOf([fresh]).chats[id];
      if (!into) { snap.chats[id] = s; saveSnap(); return fresh; }
      const content = ch => canon([ch.messages.map((m, i) => messagePayload(m, i)), snapshotOf([ch]).chats[id].files]);
      const same = content(into) === content(fresh);
      ['title', 'serverAt', 'updated', 'teams', 'role', 'owner', 'readOnly', 'projectId'].forEach(k => {
        if (fresh[k] === undefined) delete into[k]; else into[k] = fresh[k];
      });
      if (!same) {
        into.messages = fresh.messages;
        Object.keys(fresh.ws).forEach(k => { into.ws[k] = fresh.ws[k]; });
      }
      snap.chats[id] = s; saveSnap();
      return !same;
    }
  };

  async function run() {
    if (running) { again = true; return; }
    if (!live) return;
    running = (async () => {
      try {
        const n = await push(live.chats);
        if (n) status('ok', 'Saved');
        clearTimeout(retry);
      } catch (e) {
        status(e.offline ? 'offline' : 'error', e.offline ? 'Offline · saved on this device' : 'Not saved yet · retrying');
        clearTimeout(retry); retry = setTimeout(run, RETRY_MS);
      }
    })();
    await running;
    running = null;
    if (again) { again = false; run(); }
  }
}
