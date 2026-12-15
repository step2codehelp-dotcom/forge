// Talks to the Forge backend. The access token lives in memory; the refresh token in localStorage
// (Windows Credential Manager in the desktop app).
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const REFRESH_KEY = 'forge.refresh';
const USER_KEY = 'forge.user';

export class ApiError extends Error {
  constructor(message, status, offline) {
    super(message);
    this.name = 'ApiError';
    this.status = status || 0;
    this.offline = !!offline;
  }
}

let access = null;
let refreshing = null;
let signedOutHandler = () => {};
let connectionHandler = () => {};

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* storage blocked */ } }
};
// Where the refresh token lives: localStorage on the web. The desktop app keeps it in Windows
// Credential Manager (desktop-session.js calls setTokenStore before resume()).
let refreshStore = { get: () => store.get(REFRESH_KEY), set: v => store.set(REFRESH_KEY, v), del: () => store.del(REFRESH_KEY) };
export function setTokenStore(s) { refreshStore = s; }

function friendly(status, data) {
  const d = data && data.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d) && d.length) {
    const first = d[0], field = (first.loc || []).slice(-1)[0];
    if (field === 'password' || field === 'new_password') return 'Use a password with at least 8 characters.';
    if (field === 'email') return 'Enter a valid email address.';
    return first.msg || 'Something in the request was not valid.';
  }
  if (status === 429) return 'Too many requests. Wait a little and try again.';
  if (status >= 500) return 'The Forge server had a problem. Try again in a moment.';
  return 'Request failed (' + status + ').';
}

async function raw(path, opts) {
  opts = opts || {};
  const headers = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth !== false && access) headers.Authorization = 'Bearer ' + access;
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (opts.signal) { if (opts.signal.aborted) ctrl.abort(); else opts.signal.addEventListener('abort', onAbort, { once: true }); }
  // A free Render server can take about a minute to wake up, so allow plenty of time.
  const timer = opts.timeout === 0 ? null : setTimeout(() => ctrl.abort(), opts.timeout || 90000);
  try {
    return await fetch(BASE + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal
    });
  } catch (e) {
    if (opts.signal && opts.signal.aborted) throw e;
    throw new ApiError('Couldn\'t reach the Forge server. Check your connection.', 0, true);
  } finally {
    if (timer) clearTimeout(timer);
    // A stream is read after this returns: Stop has to reach it then too, or it waits for the model's next words.
    if (opts.signal && !opts.stream) opts.signal.removeEventListener('abort', onAbort);
  }
}

// While Render starts a server (a deploy, a sleeping free server waking up, a new copy behind its load balancer),
// its proxy answers 502, 503 or 504, or the connection fails, for up to about a minute. Such requests are sent
// again a little later each time, and the app says it is reconnecting instead of showing an error. Requests that
// change something are sent again only when the proxy answered (the Forge server never saw them), unless the
// caller says repeating is safe (retry: true).
const RETRY_DELAYS = [1000, 2000, 3000, 5000, 8000, 10000, 15000, 15000, 15000, 15000];
const RETRY_FOR_MS = 95000;
let reconnecting = false, retrying = 0;
function setReconnecting(on) {
  if (on === reconnecting) return;
  reconnecting = on;
  try { connectionHandler(on); } catch (e) { /* the app's notice must never break a request */ }
}
function proxyError(r, safe) {
  if (r.status === 502 || r.status === 504) return true;
  // The Forge server's own 503s (a feature that is off) are JSON; Render's are not. A plain 500 is a proxy that
  // couldn't reach the server (the dev server's, for one) or a crash in it: sent again only when that is safe.
  const json = (r.headers.get('content-type') || '').includes('application/json');
  return !json && (r.status === 503 || (r.status === 500 && safe));
}
function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); reject(Object.assign(new Error('Stopped'), { name: 'AbortError' })); }, { once: true });
  });
}
async function send(path, opts) {
  opts = opts || {};
  const method = (opts.method || 'GET').toUpperCase();
  const safe = opts.retry === true || ['GET', 'HEAD', 'PUT', 'DELETE'].includes(method);
  const began = Date.now();
  for (let i = 0; ; i++) {
    let r = null, err = null;
    try { r = await raw(path, opts); } catch (e) { err = e; }
    const failed = err ? !!err.offline : proxyError(r, safe);
    const again = failed && opts.retry !== false && i < RETRY_DELAYS.length && Date.now() - began < RETRY_FOR_MS &&
      !(opts.signal && opts.signal.aborted) && (safe || !err);
    if (!again) {
      if (!failed || !retrying) setReconnecting(false);
      if (err) throw err;
      return r;
    }
    retrying++;
    setReconnecting(true);
    try { await pause(RETRY_DELAYS[i], opts.signal); } finally { retrying--; }
  }
}

/** Puts an error in the admin console's error log (POST /api/errors, no sign-in needed). Never throws. */
export function reportError(report) {
  return raw('/api/errors', { method: 'POST', body: report, auth: false, timeout: 10000 }).catch(() => null);
}

function saveSession(data) {
  access = data.access_token;
  refreshStore.set(data.refresh_token);
  store.set(USER_KEY, JSON.stringify(data.user));
  return data.user;
}

function clearSession() {
  access = null;
  refreshStore.del();
  store.del(USER_KEY);
}

async function refresh() {
  if (!refreshStore.get()) return false;
  if (!refreshing) {
    // Each refresh token works once. The lock stops two open tabs from using the same one,
    // which the server would treat as a stolen token and sign the user out everywhere.
    const run = async () => {
      const token = refreshStore.get();
      if (!token) return false;
      const r = await send('/api/auth/refresh', { method: 'POST', body: { refresh_token: token }, auth: false });
      if (r.ok) { saveSession(await r.json()); return true; }
      if (r.status === 401) { clearSession(); signedOutHandler(); }
      return false;
    };
    const locked = typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('forge-refresh', run) : run();
    refreshing = locked.finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function request(path, opts) {
  opts = opts || {};
  let r = await send(path, opts);
  if (r.status === 401 && opts.auth !== false && await refresh()) r = await send(path, opts);
  if (opts.stream && r.ok) return r;
  let data = null;
  if (r.status !== 204) { try { data = await r.json(); } catch (e) { data = null; } }
  if (!r.ok) throw new ApiError(friendly(r.status, data), r.status, false);
  return data;
}

export const api = {
  onSignedOut(fn) { signedOutHandler = fn; },
  /** fn(true) while requests wait for the Forge server to come back, fn(false) once it answers again. */
  onConnection(fn) { connectionHandler = fn; },
  cachedUser() { try { return JSON.parse(store.get(USER_KEY) || 'null'); } catch (e) { return null; } },
  hasSession() { return !!refreshStore.get(); },

  async register(email, password) {
    return saveSession(await request('/api/auth/register', { method: 'POST', body: { email, password }, auth: false }));
  },
  async login(email, password) {
    return saveSession(await request('/api/auth/login', { method: 'POST', body: { email, password }, auth: false }));
  },
  /** Start from a saved session. Returns { user, offline } or null when the user must sign in. */
  async resume() {
    if (!refreshStore.get()) return null;
    try {
      if (await refresh()) return { user: api.cachedUser(), offline: false };
      return null;
    } catch (e) {
      const user = api.cachedUser();
      if (e.offline && user) return { user, offline: true };
      throw e;
    }
  },
  async logout() {
    const token = refreshStore.get();
    clearSession();
    if (token) { try { await raw('/api/auth/logout', { method: 'POST', body: { refresh_token: token }, auth: false, timeout: 8000 }); } catch (e) { /* offline is fine */ } }
  },
  health: () => request('/api/health', { auth: false, timeout: 90000 }),
  me: () => request('/api/me'),
  /** Public server settings: sign-up mode, maintenance, which model sources are allowed. */
  config: () => request('/api/config', { auth: false, timeout: 90000 }),
  /** Change your own password. Other sessions are signed out; this one continues. */
  async changePassword(current, next) {
    return saveSession(await request('/api/auth/password', { method: 'POST', body: { current_password: current, new_password: next } }));
  },
  /** "Forgot password": asks the Forge team for a temporary password. */
  forgotPassword: (email, note) => request('/api/auth/forgot', { method: 'POST', body: { email: email, note: note || '' }, auth: false }),
  /** Admin console (the server checks the admin role on every call). */
  admin: (method, path, body) => request('/api/admin' + path, { method: method, body: body, timeout: 60000 }),
  /** Admin console file download (the backup): returns the raw Response. */
  adminDownload: path => request('/api/admin' + path, { stream: true, timeout: 0 }),

  listChats: () => request('/api/chats'),
  upsertChat: chat => request('/api/chats', { method: 'POST', body: chat }),
  deleteChat: id => request('/api/chats/' + id, { method: 'DELETE' }),
  listMessages: chatId => request('/api/chats/' + chatId + '/messages'),
  getChat: chatId => request('/api/chats/' + chatId),
  saveMessage: (chatId, msg) => request('/api/chats/' + chatId + '/messages', { method: 'POST', body: msg }),

  getFiles: projectId => request('/api/projects/' + projectId + '/files'),
  saveVersion: (projectId, body) => request('/api/projects/' + projectId + '/versions', { method: 'POST', body: body }),
  listVersions: projectId => request('/api/projects/' + projectId + '/versions'),
  restore: (projectId, versionNo) => request('/api/projects/' + projectId + '/restore/' + versionNo, { method: 'POST' }),

  /** Thumbs up or down on an answer ({rating, reason, source, model}); null takes the rating away. Never the text. */
  rateAnswer: (messageId, body) => request('/api/feedback/' + messageId, body ? { method: 'PUT', body: body } : { method: 'DELETE' }),

  /** Share, view only: who can see this chat ({people}), give access by email, take it away. */
  sharePeople: chatId => request('/api/chats/' + chatId + '/shares'),
  shareAdd: (chatId, email) => request('/api/chats/' + chatId + '/shares', { method: 'POST', body: { email: email } }),
  shareRemove: (chatId, email) => request('/api/chats/' + chatId + '/shares/' + encodeURIComponent(email), { method: 'DELETE' }),
  /** What other people shared with you ({on, items}), and one of them: {chat, messages, files}. */
  sharedList: () => request('/api/shared'),
  sharedChat: chatId => request('/api/shared/' + chatId),
  // Teams
  teams: () => request('/api/teams'),
  /** The bell: {items, unread}, and marking some (ids) or all of them read. */
  notifications: () => request('/api/notifications'),
  notificationsRead: ids => request('/api/notifications/read', { method: 'POST', body: ids ? { ids: ids } : {} }),
  teamCreate: name => request('/api/teams', { method: 'POST', body: { name: name } }),
  team: id => request('/api/teams/' + id),
  teamUpdate: (id, body) => request('/api/teams/' + id, { method: 'PATCH', body: body }),
  teamNewCode: id => request('/api/teams/' + id + '/code', { method: 'POST' }),
  teamDelete: id => request('/api/teams/' + id, { method: 'DELETE' }),
  teamJoinInfo: code => request('/api/teams/join/' + encodeURIComponent(code)),
  teamJoin: code => request('/api/teams/join', { method: 'POST', body: { code: code } }),
  teamRole: (id, userId, role) => request('/api/teams/' + id + '/members/' + userId, { method: 'PATCH', body: { role: role } }),
  teamRemove: (id, userId) => request('/api/teams/' + id + '/members/' + userId, { method: 'DELETE' }),
  chatTeams: chatId => request('/api/chats/' + chatId + '/teams'),
  chatTeamAdd: (chatId, teamId) => request('/api/chats/' + chatId + '/teams/' + teamId, { method: 'PUT' }),
  chatTeamRemove: (chatId, teamId) => request('/api/chats/' + chatId + '/teams/' + teamId, { method: 'DELETE' }),
  chatLive: chatId => request('/api/chats/' + chatId + '/live'),
  chatLock: (chatId, note) => request('/api/chats/' + chatId + '/lock', { method: 'POST', body: { note: note || '' } }),
  chatUnlock: chatId => request('/api/chats/' + chatId + '/lock', { method: 'DELETE' }),

  createRun: run => request('/api/runs', { method: 'POST', body: run }),
  getRun: id => request('/api/runs/' + id),
  listRuns: chatId => request('/api/runs' + (chatId ? '?chat_id=' + encodeURIComponent(chatId) : '')),
  patchRun: (id, body) => request('/api/runs/' + id, { method: 'PATCH', body: body }),
  patchStep: (id, idx, body) => request('/api/runs/' + id + '/steps/' + idx, { method: 'PATCH', body: body }),
  // Agent mode's live apps: real places (OpenStreetMap), films now in cinemas (TMDB) and web search.
  // Not retried here: the server already tries other map servers, and the agent hears about a failure.
  tool: (name, args) => request('/api/tools/' + encodeURIComponent(name), { method: 'POST', body: args, timeout: 60000, retry: false }),
  // Agent mode's tools: online MCP servers the person connected (Settings → Tools). Forge's server makes the calls.
  mcpServers: () => request('/api/mcp/servers'),
  mcpAdd: body => request('/api/mcp/servers', { method: 'POST', body: body, timeout: 60000, retry: false }),
  mcpPatch: (id, body) => request('/api/mcp/servers/' + encodeURIComponent(id), { method: 'PATCH', body: body }),
  mcpRefresh: id => request('/api/mcp/servers/' + encodeURIComponent(id) + '/refresh', { method: 'POST', timeout: 60000, retry: false }),
  mcpRemove: id => request('/api/mcp/servers/' + encodeURIComponent(id), { method: 'DELETE' }),
  /** Runs one tool the person allowed: {ok, text, is_error, truncated} or {ok: false, error}. Never sent twice. */
  mcpCall: (id, tool, args) => request('/api/mcp/servers/' + encodeURIComponent(id) + '/call', { method: 'POST', body: { tool: tool, args: args }, timeout: 60000, retry: false }),
  search: (query, maxResults) => request('/api/search', { method: 'POST', body: { query: query, max_results: maxResults || 6 }, timeout: 30000 }),
  // Paper mode's references (Semantic Scholar, then OpenAlex); test: made-up papers for the Forge test model.
  paperSearch: (query, limit, test, yearMax) => request('/api/papers/search', { method: 'POST', body: { query: query, limit: limit || 8, test: !!test, year_max: yearMax || null }, timeout: 30000 }),
  // The paper as a venue-format PDF (forge-tex). Waking the PDF maker and compiling can take a few minutes.
  paperPdf: (files, main) => request('/api/papers/pdf', { method: 'POST', body: { files: files, main: main || 'paper.tex' }, timeout: 300000 }),
  wakeTex: () => request('/api/papers/pdf/wake', { method: 'POST' }),
  paperCheck: (items, test) => request('/api/papers/check', { method: 'POST', body: { items: items, test: !!test }, timeout: 90000 }),
  paperVerify: (items, test, yearMax) => request('/api/papers/verify', { method: 'POST', body: { items: items, test: !!test, year_max: yearMax || null }, timeout: 60000 }),

  aiModels: () => request('/api/ai/models'),
  aiQuota: () => request('/api/ai/quota'),
  listKeys: () => request('/api/keys'),
  saveKey: (provider, values) => request('/api/keys/' + encodeURIComponent(provider), { method: 'PUT', body: { values: values } }),
  deleteKey: provider => request('/api/keys/' + encodeURIComponent(provider), { method: 'DELETE' }),
  /** Every chat model the saved key can use: {listed, models: [{id, name}], message, error, suggested}. */
  keyModels: (provider, fresh) => request('/api/keys/' + encodeURIComponent(provider) + '/models' + (fresh ? '?fresh=1' : ''), { timeout: 30000 }),
  /** For each saved key: {providers: {id: {today, month: {requests, tokens}, balance, balance_error}}}. */
  keyUsage: fresh => request('/api/keys/usage' + (fresh ? '?fresh=1' : ''), { timeout: 20000 }),
  /** Checks the saved key (and the model): {ok, model_ok, detail}. */
  testKey: (provider, model) => request('/api/keys/' + encodeURIComponent(provider) + '/test', { method: 'POST', body: { model: model || '' }, timeout: 45000 }),

  /** Returns the raw streaming Response (text/event-stream). */
  // Safe to send again: a Forge Cloud prompt only counts once text arrives.
  streamAI: (body, signal) => request('/api/ai/stream', { method: 'POST', body: body, signal: signal, stream: true, timeout: 0, retry: true })
};
