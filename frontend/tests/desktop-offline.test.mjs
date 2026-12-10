// The signed-in offline copy (src/desktop-offline.js) and how sync.js uses it, with an in-memory
// "server" and "local database". Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';

const ls = new Map();
globalThis.localStorage = { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: k => ls.delete(k) };
globalThis.window = { addEventListener() {} };
globalThis.document = { getElementById: () => null };
const { withOfflineCopy } = await import('../src/desktop-offline.js');
const { createSync } = await import('../src/sync.js');

const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');

// Chats, messages and project files, shaped like the server's and the local database's answers.
function store(name) {
  const chats = new Map(), msgs = new Map(), files = new Map();
  let pid = 100, versions = 0;
  const notFound = () => { const e = new Error(name + ': not found'); e.code = 'not_found'; e.status = 404; throw e; };
  return {
    chats, msgs, files, versions: () => versions,
    async upsertChat(b) {
      const old = chats.get(b.id);
      const row = { id: b.id, title: b.title, mode: b.mode, project_id: (old && old.project_id) || b.project_id || uuid(pid++), created_at: '2026-12-10T00:00:00Z' };
      chats.set(b.id, row); if (!msgs.has(b.id)) msgs.set(b.id, new Map());
      return Object.assign({}, row);
    },
    async listChats() { return [...chats.values()].map(c => Object.assign({}, c)); },
    async deleteChat(id) { if (!chats.delete(id)) notFound(); msgs.delete(id); },
    async saveMessage(chatId, m) {
      if (!chats.has(chatId)) notFound();
      msgs.get(chatId).set(m.id, { id: m.id, chat_id: chatId, seq: m.seq, role: m.role, content: m.content, model: m.model || null, version_ref: m.version_ref || null, meta: m.meta || {} });
      return {};
    },
    async listMessages(chatId) { if (!chats.has(chatId)) notFound(); return [...msgs.get(chatId).values()].sort((a, b) => a.seq - b.seq).map(m => Object.assign({}, m)); },
    async saveVersion(p, body) {
      const cur = files.get(p) || {};
      const next = body.replace ? {} : Object.assign({}, cur);
      (body.deleted || []).forEach(k => delete next[k]);
      Object.assign(next, body.files || {});
      if (JSON.stringify(next) === JSON.stringify(cur) && files.has(p)) return { created: false };
      files.set(p, next); versions++;
      return { created: true, version: { version_no: versions } };
    },
    async getFiles(p) { return { files: Object.assign({}, files.get(p) || {}) }; },
    async listVersions() { return [{ version_no: versions }]; },
    async listRuns() { return []; }
  };
}

function setup() {
  ls.clear();
  const server = store('server'), db = store('local');
  let offline = false;
  const serverApi = {};
  for (const k of Object.keys(server)) {
    if (typeof server[k] !== 'function' || k === 'versions') continue;
    serverApi[k] = async (...a) => { if (offline) { const e = new Error('offline'); e.offline = true; throw e; } return server[k](...a); };
  }
  serverApi.aiModels = async () => ({ providers: [] });
  const accounts = [];
  const D = { isDesktop: true, db, app: { useAccount: async id => { accounts.push(id); } } };
  const api = withOfflineCopy(serverApi, { id: 'u1', email: 'test@example.test' }, { D, store: localStorage });
  return { server, db, api, serverApi, D, accounts, setOffline: v => { offline = v; } };
}

test('the browser and no-account mode get the API unchanged', () => {
  const serverApi = { listChats() {} };
  assert.equal(withOfflineCopy(serverApi, { id: 'u1' }, { D: { isDesktop: false } }), serverApi);
  assert.equal(withOfflineCopy(serverApi, { id: 'local', local: true }, { D: { isDesktop: true } }), serverApi);
});

test('what the server accepts is copied to the local database, for this account', async () => {
  const { server, db, api, accounts } = setup();
  const chat = await api.upsertChat({ id: uuid(1), title: 'Shop', mode: 'code', project_id: null });
  await api.saveMessage(uuid(1), { id: uuid(2), seq: 0, role: 'user', content: 'Build a shop', model: null, meta: {}, version_ref: uuid(99) });
  await api.saveVersion(chat.project_id, { files: { 'index.html': '<h1>Shop</h1>' }, deleted: [], run_id: uuid(98) });
  await api.keepCopy.idle();
  assert.deepEqual(accounts, ['u1']);
  assert.equal(db.chats.get(uuid(1)).project_id, chat.project_id);   // the server's project id
  assert.equal((await db.listMessages(uuid(1)))[0].content, 'Build a shop');
  assert.equal((await db.listMessages(uuid(1)))[0].version_ref, null);   // that version is only on the server
  assert.deepEqual((await db.getFiles(chat.project_id)).files, { 'index.html': '<h1>Shop</h1>' });
  assert.deepEqual(await api.aiModels(), { providers: [] });   // everything else passes through
  await api.deleteChat(uuid(1));
  await api.keepCopy.idle();
  assert.equal(db.chats.has(uuid(1)), false);
  assert.equal(server.chats.has(uuid(1)), false);
});

test('a write the server refuses is not copied', async () => {
  const { db, api, setOffline } = setup();
  setOffline(true);
  await assert.rejects(api.upsertChat({ id: uuid(1), title: 'x', mode: 'agent' }), e => e.offline);
  await api.keepCopy.idle();
  assert.equal(db.chats.size, 0);
});

test('reads fall back to the copy when the server cannot be reached', async () => {
  const { api, setOffline } = setup();
  await api.upsertChat({ id: uuid(1), title: 'Notes', mode: 'agent' });
  await api.saveMessage(uuid(1), { id: uuid(2), seq: 0, role: 'user', content: 'hi', meta: {} });
  await api.keepCopy.idle();
  setOffline(true);
  assert.deepEqual((await api.listChats()).map(c => c.title), ['Notes']);
  assert.equal((await api.listMessages(uuid(1))).length, 1);
});

test('sync.js fills the copy on an online start and opens from it offline', async () => {
  const { server, db, api, serverApi, setOffline } = setup();
  // Data made on another device: only the server has it.
  const c = await server.upsertChat({ id: uuid(1), title: 'Big project', mode: 'code' });
  await server.saveMessage(uuid(1), { id: uuid(2), seq: 0, role: 'user', content: 'Build it', meta: {} });
  await server.saveMessage(uuid(1), { id: uuid(3), seq: 1, role: 'ai', content: 'Done', meta: { steps: [] } });
  await server.saveVersion(c.project_id, { files: { 'app.js': 'x'.repeat(50000) } });
  await db.upsertChat({ id: uuid(9), title: 'Deleted elsewhere', mode: 'agent' });

  const user = { id: 'u1' };
  const loaded = await createSync(api, user).load(true);
  assert.equal(loaded.chats.length, 1);
  await api.keepCopy.idle();
  assert.equal(db.chats.has(uuid(9)), false);
  assert.equal((await db.listMessages(uuid(1))).length, 2);
  assert.equal((await db.getFiles(c.project_id)).files['app.js'].length, 50000);
  // A second online start with nothing changed writes nothing.
  const v = db.versions();
  await createSync(api, user).load(true);
  await api.keepCopy.idle();
  assert.equal(db.versions(), v);

  // Offline, with browser storage cleared: the chats come from the copy.
  ls.delete('forge.state.u1'); ls.delete('forge.synced.u1');
  setOffline(true);
  const off = await createSync(api, user).load(false);
  assert.equal(off.chats.length, 1);
  assert.equal(off.chats[0].title, 'Big project');
  assert.deepEqual(off.chats[0].messages.map(m => m.text), ['Build it', 'Done']);
  assert.equal(off.chats[0].ws.files['app.js'].length, 50000);
  // The browser alone has no copy to fall back to.
  assert.equal(await createSync(serverApi, user).load(false), null);
});

test('a full browser storage drops its stale copy', () => {
  const { api } = setup();
  const sync = createSync(api, { id: 'u2' });
  sync.saveLocal({ v: 1, chats: [] });
  assert.ok(ls.has('forge.state.u2'));
  const setItem = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  sync.saveLocal({ v: 1, chats: [{ id: 'big' }] });
  localStorage.setItem = setItem;
  assert.equal(ls.has('forge.state.u2'), false);
});
