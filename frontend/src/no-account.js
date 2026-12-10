// Forge for Windows without an account (plan task 39). Chats, messages, project versions and runs
// go to the desktop app's local SQLite database instead of the Forge server. `noAccount.api` has
// the same methods and JSON shapes as api.js, so sync.js and app.js work unchanged. Forge Cloud,
// web search and keys saved on the server need an account, so they ask the user to sign in. Local
// models and keys kept on this PC (desktop-keys.js) work without it.
// In a browser `available` is false and nothing here is used.
import desktop, { isDesktop } from './desktop.js';

const FLAG = 'forge.noAccount';
// Desktop error codes as HTTP statuses, so sync.js treats them like server answers.
const STATUS = { invalid: 400, forbidden: 403, blocked: 403, not_found: 404, too_large: 413 };

export const LOCAL_USER = Object.freeze({ id: 'local', email: 'No account · saved on this computer', local: true });

function flag() { try { return localStorage.getItem(FLAG) === '1'; } catch (e) { return false; } }

// Every database call waits until the local database is switched to the no-account data
// (the app may have been signed in to an account earlier in this run).
let ready = null;
const useLocal = () => ready || (ready = desktop.app.useAccount(null).catch(() => null));
async function local(fn) {
  await useLocal();
  try {
    return await fn();
  } catch (e) {
    const err = new Error((e && e.message) || String(e));
    err.status = STATUS[e && e.code] || 500;
    err.code = e && e.code;
    err.offline = false;
    throw err;
  }
}
function needsAccount(what) {
  const err = new Error(what + ' a Forge account. Sign in from the sidebar, or use a key kept on this PC (Models and keys, My keys), Ollama or your own AI server (Models and keys, Local).');
  err.status = 403;
  err.offline = false;
  return Promise.reject(err);
}

const db = desktop.db;
const api = {
  onSignedOut() { /* there is no session to end */ },
  cachedUser: () => LOCAL_USER,
  hasSession: () => true,
  register: () => needsAccount('Creating an account needs'),
  login: () => needsAccount('Signing in needs'),
  async resume() { await useLocal(); return { user: LOCAL_USER, offline: false }; },
  /** "Sign in" in the sidebar: leave no-account mode. The local chats stay for next time. */
  async logout() { noAccount.leave(); },
  health: async () => ({ status: 'ok', mock_ai: false, no_account: true }),
  me: async () => LOCAL_USER,

  listChats: () => local(() => db.listChats()),
  upsertChat: chat => local(() => db.upsertChat(chat)),
  deleteChat: id => local(() => db.deleteChat(id)),
  listMessages: chatId => local(() => db.listMessages(chatId)),
  saveMessage: (chatId, msg) => local(() => db.saveMessage(chatId, msg)),

  getFiles: projectId => local(() => db.getFiles(projectId)),
  saveVersion: (projectId, body) => local(() => db.saveVersion(projectId, body)),
  listVersions: projectId => local(() => db.listVersions(projectId)),
  restore: (projectId, versionNo) => local(() => db.restore(projectId, versionNo)),

  createRun: run => local(() => db.createRun(run)),
  getRun: id => local(() => db.getRun(id)),
  listRuns: chatId => local(() => db.listRuns(chatId)),
  patchRun: (id, body) => local(() => db.patchRun(id, body)),
  patchStep: (id, idx, body) => local(() => db.patchStep(id, idx, body)),
  search: () => needsAccount('Web search needs'),

  // Only the local model is offered (app.js picks it when `noAccount` is set).
  aiModels: async () => ({ platform: { available: false, models: [], notice: '', quota: null }, mock: false, providers: [], search: false, noAccount: true }),
  aiQuota: async () => null,
  listKeys: async () => [],
  saveKey: () => needsAccount('Saving a key needs'),
  deleteKey: () => needsAccount('Your keys need'),
  streamAI: () => needsAccount('Forge Cloud needs')
};

export const noAccount = {
  /** True in the desktop app, where the sign-in screen offers "Use Forge without an account". */
  available: isDesktop,
  /** The user chose no-account mode earlier on this computer. */
  chosen: () => isDesktop && flag(),
  choose() { try { localStorage.setItem(FLAG, '1'); } catch (e) { /* storage blocked */ } },
  leave() { try { localStorage.removeItem(FLAG); } catch (e) { /* storage blocked */ } },
  user: LOCAL_USER,
  api: api
};
