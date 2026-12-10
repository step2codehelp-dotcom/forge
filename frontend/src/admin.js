// Forge admin console (/admin/). Every action is checked again on the server; this page only shows
// what the admin role allows. The admin sees usage numbers, never users' chats, files or own keys.
import { api } from './api.js';
import { markSVG } from './brand.js';
import { sparks } from './sparks.js';

const root = document.getElementById('root');

// ---------------------------------------------------------------- small helpers
const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  cloud: '<path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.5 12.5 3.5 3.5 0 0 0 6 19z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  power: '<path d="M18.4 6.6a9 9 0 1 1-12.8 0M12 2v10"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>'
};
const ic = n => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[n] || '') + '</svg>';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, el) => (el || document).querySelector(sel);
const $$ = (sel, el) => [...(el || document).querySelectorAll(sel)];
function fmtNum(n) {
  if (n == null) return '—';
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k';
  return Number(n).toLocaleString();
}
function fmtBytes(b) {
  if (b == null) return '—';
  if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
  if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
  return Math.max(1, Math.round(b / 1024)) + ' KB';
}
function ago(iso) {
  if (!iso) return 'Never';
  const s = Math.round((Date.now() - new Date(iso)) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  if (s < 86400 * 30) return Math.floor(s / 86400) + ' d ago';
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}
function when(iso) { return iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'; }
function uptime(s) {
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : m + 'm';
}
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const initials = name => esc((name || '?').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?');

// ---------------------------------------------------------------- toasts, menus, modals
function toast(text, err) {
  let box = $('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = text;
  box.appendChild(t);
  setTimeout(() => t.remove(), err ? 5200 : 2600);
}
const fail = e => toast((e && e.message) || 'Something went wrong.', true);

function closeMenu() { const m = $('.menu-pop'); if (m) m.remove(); }
function openMenu(anchor, items) {
  closeMenu();
  const m = document.createElement('div');
  m.className = 'menu-pop';
  m.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : '<button data-i="' + i + '" class="' + (it.danger ? 'danger' : '') + '">' + ic(it.icon) + esc(it.label) + '</button>').join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 10);
  m.style.top = top + 'px';
  m.style.left = Math.max(10, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 10)) + 'px';
  m.addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (!b) return; closeMenu(); items[+b.dataset.i].run(); });
}
document.addEventListener('click', e => { if (!e.target.closest('.menu-pop') && !e.target.closest('[data-menu]')) closeMenu(); });
window.addEventListener('scroll', closeMenu, true);

const openModals = new Set();
const closeAllModals = () => [...openModals].forEach(c => c());
/** Opens a modal. `body` is HTML; `onMount(el, close)` wires it up. Returns close(). */
function modal(opts) {
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = '<div class="modal ' + (opts.wide ? 'wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="mTitle">' +
    '<div class="modal-head"><div><h3 id="mTitle">' + esc(opts.title) + '</h3>' + (opts.sub ? '<p>' + opts.sub + '</p>' : '') + '</div>' +
    '<button class="btn ghost icon" data-close aria-label="Close">' + ic('x') + '</button></div>' +
    '<div class="modal-body">' + opts.body + '</div>' +
    (opts.foot !== '' ? '<div class="modal-foot">' + (opts.foot || '<button class="btn" data-close>Close</button>') + '</div>' : '') + '</div>';
  document.body.appendChild(o);
  const prev = document.activeElement;
  let closed = false;
  const close = () => { if (closed) return; closed = true; openModals.delete(close); o.remove(); document.removeEventListener('keydown', onKey); if (prev && prev.focus) prev.focus(); if (opts.onClose) opts.onClose(); };
  const onKey = e => { if (e.key === 'Escape' && [...document.querySelectorAll('.overlay')].pop() === o) close(); };
  openModals.add(close);
  document.addEventListener('keydown', onKey);
  o.addEventListener('mousedown', e => { if (e.target === o) close(); });
  $$('[data-close]', o).forEach(b => b.addEventListener('click', close));
  if (opts.onMount) opts.onMount(o, close);
  const first = $('input:not([type=checkbox]),textarea,select', o) || $('.modal-foot .btn.primary,.modal-foot .btn.danger', o);
  if (first) setTimeout(() => first.focus(), 30);
  return close;
}
function confirmBox(title, text, action, danger) {
  return new Promise(resolve => {
    let ok = false;
    modal({
      title: title, body: '<p style="margin:0;color:var(--text-2)">' + text + '</p>',
      foot: '<button class="btn" data-close>Cancel</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" data-ok>' + esc(action) + '</button>',
      onMount: (el, close) => { $('[data-ok]', el).addEventListener('click', () => { ok = true; close(); }); },
      onClose: () => resolve(ok)
    });
  });
}
function showSecret(title, sub, secret) {
  modal({
    title: title, sub: sub,
    body: '<div class="secret-box"><span>' + esc(secret) + '</span><button class="btn sm" data-copy>' + ic('copy') + 'Copy</button></div>' +
      '<p class="muted" style="margin:0;font-size:12.5px">Forge doesn\'t keep a readable copy, so this is the only time it is shown. They can change it after signing in, under Models and keys → Account.</p>',
    foot: '<button class="btn primary" data-close>Done</button>',
    onMount: el => $('[data-copy]', el).addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(secret); toast('Copied'); } catch (e) { toast('Select the text and copy it.', true); }
    })
  });
}
async function busy(btn, fn) {
  if (btn) { btn.disabled = true; btn.dataset.label = btn.innerHTML; btn.innerHTML = '<span class="spin"></span>' + btn.textContent.trim(); }
  try { return await fn(); } finally { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = btn.dataset.label; } }
}

// ---------------------------------------------------------------- state and routing
const S = { me: null, view: 'overview', settings: null, alerts: null, users: { q: '', show: 'all', sort: 'created', offset: 0, data: null, requests: null }, auditOffset: 0 };
const VIEWS = [
  ['overview', 'grid', 'Overview'],
  ['cloud', 'cloud', 'Forge Cloud'],
  ['users', 'users', 'Users'],
  ['access', 'sliders', 'Limits and access'],
  ['database', 'db', 'Database'],
  ['system', 'activity', 'System'],
  ['audit', 'list', 'Audit log'],
  ['account', 'user', 'Account']
];
let refreshTimer = null;

function route() {
  const v = (location.hash || '#overview').slice(1);
  S.view = VIEWS.some(x => x[0] === v) ? v : 'overview';
  clearInterval(refreshTimer);
  closeMenu();
  closeAllModals();
  renderShell();
  load();
}
window.addEventListener('hashchange', () => { if (S.me) route(); });

// ---------------------------------------------------------------- sign-in
// The sign-in screens sit on the home page's backdrop: halo rings and rising embers.
let stopSparks = () => {};
function setRoot(html) { stopSparks(); stopSparks = () => {}; root.innerHTML = html; }
function signinPage(inner) {
  setRoot('<div class="signin"><div class="signin-halo" aria-hidden="true"><i></i><i></i><i></i></div>' +
    '<canvas class="signin-sparks" aria-hidden="true"></canvas><div class="signin-card">' + inner + '</div></div>');
  stopSparks = sparks($('.signin-sparks'), { from: [0.1, 0.9], density: 0.8 });
}
function showSignIn(notice) {
  signinPage(
    '<div class="brand"><span class="mark">' + markSVG() + '</span>Forge <span class="chip accent">Admin</span></div>' +
    '<h1>Admin <em>console</em></h1><p>Sign in with the admin account set up on the server.</p>' +
    '<form id="signin" novalidate>' + (notice ? '<div class="form-error">' + esc(notice) + '</div>' : '') +
    '<div class="field"><label for="em">Email</label><input class="input" id="em" type="email" autocomplete="username" required></div>' +
    '<div class="field"><label for="pw">Password</label><input class="input" id="pw" type="password" autocomplete="current-password" required></div>' +
    '<button class="btn primary" type="submit">Sign in</button></form>' +
    '<div class="foot"><a href="/app/">Open the Forge app instead</a></div>');
  const form = $('#signin');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    await busy(btn, async () => {
      try {
        await api.login($('#em').value.trim(), $('#pw').value);
        await start();
      } catch (err) {
        showSignIn(err.message);
        const em = $('#em'); if (em) em.focus();
      }
    });
  });
  setTimeout(() => { const em = $('#em'); if (em) em.focus(); }, 30);
}

function notAdmin() {
  signinPage(
    '<div class="brand"><span class="mark">' + markSVG() + '</span>Forge</div>' +
    '<h1>Admins only</h1><p>You are signed in as <b>' + esc(S.me.email) + '</b>, which is not an admin account.</p>' +
    '<div style="display:flex;gap:10px"><a class="btn primary" href="/app/">Open the app</a><button class="btn" id="out">Sign out</button></div>');
  $('#out').addEventListener('click', async () => { await api.logout(); showSignIn(); });
}

async function start() {
  setRoot('<div class="boot">Loading the admin console…</div>');
  let session = null;
  try { session = await api.resume(); } catch (e) { return showSignIn(e.message); }
  if (!session) return showSignIn();
  try { S.me = await api.me(); } catch (e) { return showSignIn(e.status === 401 ? '' : e.message); }
  if (S.me.role !== 'admin') return notAdmin();
  try { S.settings = await api.admin('GET', '/settings'); } catch (e) { S.settings = null; }
  try { S.alerts = await api.admin('GET', '/alerts'); } catch (e) { S.alerts = null; }
  route();
}
api.onSignedOut(() => { S.me = null; showSignIn('Your session ended. Please sign in again.'); });

// ---------------------------------------------------------------- shell
function renderShell() {
  const m = S.settings && S.settings.maintenance;
  setRoot('<div class="shell"><aside class="side">' +
    '<a class="brand" href="#overview"><span class="mark">' + markSVG() + '</span>Forge <span class="chip accent">Admin</span></a>' +
    VIEWS.filter(v => v[0] !== 'account').map(v => '<a class="nav ' + (S.view === v[0] ? 'on' : '') + '" href="#' + v[0] + '" data-nav="' + v[0] + '">' + ic(v[1]) + '<span class="label">' + v[2] + '</span></a>').join('') +
    '<div class="side-sep"></div>' +
    '<div class="side-foot">' +
    '<a class="nav ' + (S.view === 'account' ? 'on' : '') + '" href="#account">' + ic('user') + '<span class="label">Account</span></a>' +
    '<a class="nav" href="/app/">' + ic('external') + '<span class="label">Open the app</span></a>' +
    '<a class="nav" href="#" id="signOut">' + ic('logout') + '<span class="label">Sign out</span></a>' +
    '<div class="side-user" title="' + esc(S.me.email) + '">' + esc(S.me.email) + '</div></div></aside>' +
    '<main class="main"><div class="page">' +
    (m ? '<div class="banner warn">' + ic('alert') + '<span class="grow"><b>Maintenance mode is on.</b> People can open their chats but can\'t start new answers.</span><button class="btn sm" id="mOff">Turn off</button></div>' : '') +
    '<div id="alertBox"></div><div id="view"><div class="boot" style="min-height:40vh">Loading…</div></div></div></main></div>');
  $('#signOut').addEventListener('click', async e => { e.preventDefault(); await api.logout(); S.me = null; showSignIn(); });
  const off = $('#mOff');
  if (off) off.addEventListener('click', () => busy(off, () => saveSettings({ maintenance: false }, 'Maintenance mode is off')));
  paintAlerts();
}

// ---------------------------------------------------------------- alerts on every page: database 80% full, password requests
function usageText(u) {
  return fmtBytes(u.size_bytes) + (u.limit_bytes ? ' of ' + fmtBytes(u.limit_bytes) : '');
}
function paintAlerts() {
  const a = S.alerts, box = $('#alertBox');
  const nav = $('[data-nav="users"]');
  if (nav) {
    const old = $('.count', nav); if (old) old.remove();
    if (a && a.password_requests_open) nav.insertAdjacentHTML('beforeend', '<span class="count badge" title="Password requests">' + a.password_requests_open + '</span>');
  }
  if (!box) return;
  const d = a && a.database;
  if (!d || (d.level !== 'warn' && d.level !== 'critical') || S.view === 'database') { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="banner ' + (d.level === 'critical' ? 'err' : 'warn') + '">' + ic('db') + '<span class="grow"><b>The database is ' + Math.round(d.percent) + '% full</b> (' + usageText(d) + '). ' +
    (d.level === 'critical' ? 'When it is full, Forge can\'t save new chats or files. ' : '') + 'Download a backup, then delete data you don\'t need, or move to a bigger plan.</span>' +
    '<a class="btn sm" href="#database">Open Database</a></div>';
}
async function refreshAlerts() {
  try { S.alerts = await api.admin('GET', '/alerts'); } catch (e) { return; }
  paintAlerts();
}
function head(title, sub, actions) {
  return '<div class="page-head"><div><h1>' + esc(title) + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>' +
    (actions ? '<div class="actions">' + actions + '</div>' : '') + '</div>';
}
function view(html) { const v = $('#view'); if (v) v.innerHTML = html; return v; }

async function saveSettings(changes, message) {
  try {
    S.settings = await api.admin('PATCH', '/settings', changes);
    if (message) toast(message);
    renderShell();
    load();
  } catch (e) { fail(e); }
}

async function load() {
  const v = S.view;
  try {
    if (v === 'overview') await loadOverview();
    else if (v === 'cloud') await loadCloud();
    else if (v === 'users') await loadUsers();
    else if (v === 'access') renderAccess();
    else if (v === 'database') await loadDatabase();
    else if (v === 'system') await loadSystem();
    else if (v === 'audit') await loadAudit(true);
    else if (v === 'account') renderAccount();
  } catch (e) {
    if (S.view !== v) return;
    view(head('Something went wrong', '') + '<div class="card"><p style="margin:0">' + esc(e.message) + '</p>' +
      '<div class="form-foot"><button class="btn" id="retry">' + ic('refresh') + 'Try again</button></div></div>');
    $('#retry').addEventListener('click', load);
  }
}

// ---------------------------------------------------------------- overview
const SOURCE_TEXT = {
  admin: 'Forge Cloud uses the models you turned on here.',
  env: 'Forge Cloud uses the models in the server\'s settings (PLATFORM_MODELS) until you turn on a model here.',
  none: 'Forge Cloud isn\'t set up yet: add a provider key and pick models.'
};
async function loadOverview() {
  const [o, h, al] = await Promise.all([api.admin('GET', '/overview'), api.admin('GET', '/health'), api.admin('GET', '/alerts').catch(() => null)]);
  if (S.view !== 'overview') return;
  if (al) { S.alerts = al; paintAlerts(); }
  const du = al && al.database;
  const db = h.database, fc = h.forge_cloud;
  const stat = (k, v, s) => '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>';
  view(head('Overview', 'How Forge is doing right now.', '<button class="btn" id="refresh">' + ic('refresh') + 'Refresh</button>') +
    '<div class="stats">' +
    stat('Users', fmtNum(o.users.total), (o.users.new_7d ? '<b>+' + o.users.new_7d + '</b> this week' : 'No new users this week')) +
    stat('Active in the last 24 h', fmtNum(o.users.active_24h), o.users.disabled ? o.users.disabled + ' turned off' : 'Signed in or used Forge') +
    stat('Forge Cloud prompts today', fmtNum(o.forge_cloud.prompts_today), fmtNum(o.answers_today_all_sources) + ' answers from all sources') +
    stat('Forge Cloud tokens today', fmtNum(o.forge_cloud.tokens_today), 'Input and output') +
    stat('Tokens this month', fmtNum(o.forge_cloud.tokens_month), 'Forge Cloud only') +
    (du ? stat('Database', du.percent != null ? '<a href="#database" class="' + (du.level === 'ok' ? '' : du.level === 'critical' ? 'txt-err' : 'txt-warn') + '">' + Math.round(du.percent) + '%</a>' : fmtBytes(du.size_bytes), du.percent != null ? usageText(du) + ' used' : 'Size of all data') : '') +
    stat('Password requests', o.password_requests_open ? '<a href="#users" class="txt-warn">' + o.password_requests_open + '</a>' : '0', o.password_requests_open ? 'Waiting for a temporary password' : 'Nobody is waiting') + '</div>' +
    '<div class="grid two">' +
    '<div class="card"><div class="card-head"><div><h2>Forge Cloud</h2><p>' + esc(SOURCE_TEXT[fc.source]) + '</p></div><a class="btn sm" href="#cloud">Manage</a></div>' +
    (fc.models.length ? '<div class="rows">' + fc.models.slice(0, 6).map((m, i) => '<div class="row"><span class="num">' + (i + 1) + '</span><div class="grow"><div class="t">' + esc(m.name) + '</div><div class="sub mono">' + esc(m.id) + '</div></div><span class="chip">' + esc(m.provider) + '</span></div>').join('') +
      (fc.models.length > 6 ? '<div class="row"><span class="sub">and ' + (fc.models.length - 6) + ' more</span></div>' : '') + '</div>'
      : '<div class="empty"><b>No Forge Cloud models</b>People can still use their own keys or local models.</div>') + '</div>' +
    '<div class="card"><div class="card-head"><div><h2>System</h2><p>Live checks of the server and database.</p></div><a class="btn sm" href="#system">Details</a></div>' +
    '<dl class="kv">' +
    '<dt>Database</dt><dd>' + (db.ok ? '<span class="chip ok"><span class="dot"></span>Working</span> ' + db.latency_ms + ' ms' : '<span class="chip err"><span class="dot"></span>Not answering</span>') + '</dd>' +
    '<dt>AI gateway</dt><dd>' + (h.gateway.loaded ? '<span class="chip ok"><span class="dot"></span>Ready</span>' : '<span class="chip"><span class="dot"></span>Starts on the first answer</span>') + '</dd>' +
    '<dt>Queue</dt><dd>' + (fc.queue ? fc.queue + ' waiting' : 'Nobody waiting') + ' · ' + fc.answers_running + ' answers running</dd>' +
    '<dt>Sign-up</dt><dd>' + (o.signup === 'open' ? 'Anyone can create an account' : 'Only you create accounts') + '</dd>' +
    '<dt>Maintenance</dt><dd>' + (o.maintenance ? '<span class="chip warn"><span class="dot"></span>On</span>' : 'Off') + '</dd>' +
    '<dt>Memory</dt><dd>' + (h.server.memory_mb != null ? h.server.memory_mb + ' MB' : '—') + ' · up ' + uptime(h.server.uptime_s) + '</dd>' +
    '</dl></div></div>');
  $('#refresh').addEventListener('click', e => busy(e.currentTarget, loadOverview));
}

// ---------------------------------------------------------------- Forge Cloud: keys and models
let cloud = null;
const STATUS_CHIP = {
  ok: '<span class="chip ok"><span class="dot"></span>Works</span>',
  failed: '<span class="chip err"><span class="dot"></span>Failed</span>',
  untested: '<span class="chip warn"><span class="dot"></span>Not tested</span>'
};
async function loadCloud() {
  cloud = await api.admin('GET', '/providers');
  if (S.view === 'cloud') renderCloud();
}
function renderCloud() {
  const saved = cloud.providers.filter(p => p.key);
  const models = cloud.models;
  let banner = '';
  if (cloud.source === 'env') banner = '<div class="banner info">' + ic('info') + '<span class="grow">Forge Cloud uses the server\'s settings (PLATFORM_MODELS) right now: ' +
    esc(cloud.in_use.map(m => m.name).join(', ')) + '. When you turn on a model below, Forge Cloud uses the models here instead.</span></div>';
  else if (cloud.source === 'none') banner = '<div class="banner info">' + ic('info') + '<span class="grow">Forge Cloud isn\'t set up yet. Add a provider key, then choose the models everyone can use.</span></div>';

  const modelRows = models.map((m, i) => '<div class="row ' + (m.enabled && m.has_key ? '' : 'off') + '" data-id="' + m.id + '">' +
    '<div class="updown"><button class="btn" data-move="-1" ' + (i === 0 ? 'disabled' : '') + ' aria-label="Move up">' + ic('up') + '</button>' +
    '<button class="btn" data-move="1" ' + (i === models.length - 1 ? 'disabled' : '') + ' aria-label="Move down">' + ic('down') + '</button></div>' +
    '<span class="num">' + (i + 1) + '</span>' +
    '<div class="grow"><div class="t">' + esc(m.label || m.model) + '</div><div class="sub mono">' + esc(m.model) + (m.max_output ? ' · up to ' + fmtNum(m.max_output) + ' output tokens' : '') + '</div></div>' +
    (m.has_key ? '' : '<span class="chip err">No key</span>') +
    '<span class="chip">' + esc(m.provider_name) + '</span>' +
    '<button class="switch" role="switch" aria-checked="' + m.enabled + '" data-toggle aria-label="Show in Forge Cloud"></button>' +
    '<button class="btn ghost icon" data-menu data-model-menu aria-label="More">' + ic('more') + '</button></div>').join('');

  const keyCards = saved.map(p => {
    const k = p.key, n = models.filter(m => m.provider === p.id).length;
    return '<div class="keycard" data-p="' + esc(p.id) + '"><div class="logo">' + initials(p.name) + '</div>' +
      '<div class="grow"><div class="t">' + esc(p.name) + ' ' + (STATUS_CHIP[k.status] || '') + '</div>' +
      '<div class="sub">' + (k.last4 ? 'Key ••' + esc(k.last4) + ' · ' : '') + (k.values.api_base ? esc(k.values.api_base) + ' · ' : '') + plural(n, 'model') + ' in Forge Cloud' +
      (k.status_detail ? ' · ' + esc(k.status_detail) : '') + (k.checked_at ? ' · checked ' + ago(k.checked_at).toLowerCase() : '') + '</div></div>' +
      '<div class="acts"><button class="btn sm" data-test>' + ic('zap') + 'Test</button><button class="btn sm" data-pick>' + ic('plus') + 'Add models</button>' +
      '<button class="btn sm ghost" data-edit>' + ic('edit') + 'Edit</button><button class="btn sm ghost" data-remove aria-label="Remove key">' + ic('trash') + '</button></div></div>';
  }).join('');

  view(head('Forge Cloud', 'The provider keys and models everyone uses through Forge Cloud. Keys are encrypted on the server; only their last four characters are shown.',
    '<button class="btn primary" id="addKey">' + ic('plus') + 'Add a provider key</button>') + banner +
    '<div class="card"><div class="card-head"><div><h2>Models in Forge Cloud</h2><p>People see these in the model menu, in this order, under “Auto”. If one is busy, Forge moves on to the next.</p></div></div>' +
    (models.length ? '<div class="rows" id="models">' + modelRows + '</div>' : '<div class="empty"><b>No models yet</b>Add a provider key, then choose models from its list.</div>') + '</div>' +
    '<div class="card"><div class="card-head"><div><h2>Provider keys</h2><p>Forge Cloud answers use these keys, so their cost is yours. Each person\'s limits are under Limits and access.</p></div></div>' +
    (saved.length ? keyCards : '<div class="empty"><b>No keys yet</b>Add a key from OpenAI, Anthropic, Groq, OpenRouter, your own vLLM server and 40 more.</div>') + '</div>');

  $('#addKey').addEventListener('click', pickProvider);
  $$('#models .row').forEach(row => {
    const m = models.find(x => x.id === row.dataset.id);
    $('[data-toggle]', row).addEventListener('click', e => busy(e.currentTarget, async () => {
      try { await api.admin('PATCH', '/models/' + m.id, { enabled: !m.enabled }); await loadCloud(); } catch (err) { fail(err); }
    }));
    $$('[data-move]', row).forEach(b => b.addEventListener('click', async () => {
      const ids = models.map(x => x.id), i = ids.indexOf(m.id), j = i + Number(b.dataset.move);
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      try { cloud.models = await api.admin('PUT', '/models/order', { ids: ids }); renderCloud(); } catch (err) { fail(err); }
    }));
    $('[data-model-menu]', row).addEventListener('click', e => openMenu(e.currentTarget, [
      { icon: 'edit', label: 'Rename or set output limit', run: () => editModel(m) },
      '-',
      { icon: 'trash', label: 'Remove from Forge Cloud', danger: true, run: async () => {
        if (!await confirmBox('Remove ' + (m.label || m.model) + '?', 'People will no longer see it in Forge Cloud. You can add it again later.', 'Remove', true)) return;
        try { await api.admin('DELETE', '/models/' + m.id); toast('Removed'); await loadCloud(); } catch (err) { fail(err); }
      } }
    ]));
  });
  $$('.keycard').forEach(card => {
    const p = cloud.providers.find(x => x.id === card.dataset.p);
    $('[data-test]', card).addEventListener('click', e => busy(e.currentTarget, () => testKey(p)));
    $('[data-pick]', card).addEventListener('click', () => pickModels(p));
    $('[data-edit]', card).addEventListener('click', () => keyForm(p));
    $('[data-remove]', card).addEventListener('click', async () => {
      const n = cloud.models.filter(m => m.provider === p.id).length;
      if (!await confirmBox('Remove the ' + p.name + ' key?', 'The key is deleted from the server' + (n ? ', and its ' + n + ' model' + (n === 1 ? '' : 's') + ' leave Forge Cloud.' : '.'), 'Remove key', true)) return;
      try { await api.admin('DELETE', '/keys/' + encodeURIComponent(p.id)); toast('Key removed'); await loadCloud(); } catch (err) { fail(err); }
    });
  });
}
async function testKey(p) {
  try {
    const k = await api.admin('POST', '/keys/' + encodeURIComponent(p.id) + '/test');
    toast(k.status === 'ok' ? k.status_detail : 'Test failed: ' + k.status_detail, k.status !== 'ok');
    await loadCloud();
    return k;
  } catch (e) { fail(e); return null; }
}
function pickProvider() {
  const sections = [['featured', 'Popular'], ['selfhosted', 'Your own server'], ['more', 'More providers']];
  const list = q => sections.map(([id, name]) => {
    const items = cloud.providers.filter(p => p.section === id && (!q || p.name.toLowerCase().includes(q) || p.id.includes(q)));
    if (!items.length) return '';
    return '<div class="prov-sec">' + name + '</div>' + items.map(p => '<button class="prov" data-p="' + esc(p.id) + '"><span class="logo">' + initials(p.name) + '</span>' +
      '<span class="grow"><div>' + esc(p.name) + '</div><div class="sub">' + (p.key ? 'Key saved' : p.listable ? 'Forge can list its models' : 'You type the model ids') + '</div></span>' +
      (p.key ? STATUS_CHIP[p.key.status] || '' : '') + '</button>').join('');
  }).join('') || '<div class="empty">No provider matches.</div>';
  modal({
    title: 'Add a provider key', sub: 'Choose who runs the models. You can add several providers.',
    body: '<div class="toolbar" style="margin:0"><div class="search" style="max-width:none">' + ic('search') + '<input class="input" id="pq" placeholder="Search providers"></div></div><div class="prov-list" id="pl">' + list('') + '</div>',
    foot: '',
    onMount: (el, close) => {
      const wire = () => $$('.prov', el).forEach(b => b.addEventListener('click', () => { close(); keyForm(cloud.providers.find(p => p.id === b.dataset.p)); }));
      $('#pq', el).addEventListener('input', e => { $('#pl', el).innerHTML = list(e.target.value.trim().toLowerCase()); wire(); });
      wire();
    }
  });
}
function keyForm(p) {
  const k = p.key;
  const fields = p.fields.map(f => {
    const saved = k && (f.secret ? k.last4 : k.values[f.name]);
    return '<div class="field"><label for="f_' + f.name + '">' + esc(f.label) + (f.required ? '' : ' <span class="muted">(optional)</span>') + '</label>' +
      '<input class="input' + (f.secret ? ' mono' : '') + '" id="f_' + f.name + '" name="' + esc(f.name) + '" type="' + (f.secret ? 'password' : 'text') + '" autocomplete="off" spellcheck="false" ' +
      'placeholder="' + esc(f.secret && saved ? 'Saved, ends in ' + saved + ' · leave empty to keep it' : f.placeholder || '') + '" value="' + esc(!f.secret && saved ? saved : '') + '"></div>';
  }).join('');
  modal({
    title: (k ? 'Edit ' : 'Add ') + p.name, sub: esc(p.note || 'The key is encrypted on the Forge server and never sent to anyone\'s browser.'),
    body: '<form id="kf" autocomplete="off">' + fields + '</form>',
    foot: '<span class="grow">Saved keys are tested right away.</span><button class="btn" data-close>Cancel</button><button class="btn primary" id="ks">' + (k ? 'Save' : 'Save and test') + '</button>',
    onMount: (el, close) => {
      const submit = () => busy($('#ks', el), async () => {
        const values = {};
        $$('#kf input', el).forEach(i => { values[i.name] = i.value.trim(); });
        try {
          await api.admin('PUT', '/keys/' + encodeURIComponent(p.id), { values: values });
          close();
          toast('Key saved');
          await loadCloud();
          const fresh = cloud.providers.find(x => x.id === p.id);
          const tested = fresh.listable ? await testKey(fresh) : null;
          if (fresh.listable && tested && tested.status === 'ok' && !cloud.models.some(m => m.provider === p.id)) pickModels(cloud.providers.find(x => x.id === p.id));
          else if (!fresh.listable && !cloud.models.some(m => m.provider === p.id)) pickModels(fresh);
        } catch (e) { fail(e); }
      });
      $('#ks', el).addEventListener('click', submit);
      $('#kf', el).addEventListener('submit', e => { e.preventDefault(); submit(); });
    }
  });
}
function pickModels(p) {
  const already = new Set(cloud.models.filter(m => m.provider === p.id).map(m => m.model));
  const chosen = new Set();
  let data = null;
  const close = modal({
    title: 'Add ' + p.name + ' models', sub: 'Tick the models everyone can use through Forge Cloud.', wide: true,
    body: '<div id="pm"><div class="empty"><span class="spin" style="display:inline-block"></span><br>Asking ' + esc(p.name) + ' for its models…</div></div>' +
      '<div class="field"><label for="mid">Or type a model id</label><div style="display:flex;gap:8px"><input class="input mono" id="mid" placeholder="' + esc(p.model_placeholder || 'model id') + '" spellcheck="false"><button class="btn" id="madd">' + ic('plus') + 'Add to list</button></div></div>',
    foot: '<span class="grow" id="mcount">Nothing selected</span><button class="btn" data-close>Cancel</button><button class="btn primary" id="msave" disabled>Add models</button>',
    onMount: el => {
      const count = () => {
        $('#mcount', el).textContent = chosen.size ? chosen.size + ' selected' : 'Nothing selected';
        $('#msave', el).disabled = !chosen.size;
        $('#msave', el).textContent = chosen.size ? 'Add ' + chosen.size + ' model' + (chosen.size === 1 ? '' : 's') : 'Add models';
      };
      const item = m => {
        const done = already.has(m.id), on = done || chosen.has(m.id);
        return '<label class="pick ' + (done ? 'done' : '') + '"><input type="checkbox" value="' + esc(m.id) + '" ' + (on ? 'checked' : '') + (done ? ' disabled' : '') + '>' +
          '<span class="grow"><span class="mono">' + esc(m.id) + '</span>' + (m.name ? '<span class="n">' + esc(m.name) + '</span>' : '') + '</span>' +
          (done ? '<span class="chip">Added</span>' : m.code ? '<span class="chip accent">Good for code</span>' : '') + '</label>';
      };
      const draw = q => {
        const box = $('#pm', el);
        const list = (data.listed ? data.models : []).concat(data.suggested.filter(s => !(data.models || []).some(m => m.id === s.id)).map(s => ({ id: s.id, name: s.name !== s.id ? s.name : '', code: s.code })));
        const extra = [...chosen].filter(id => !list.some(m => m.id === id)).map(id => ({ id: id, name: '' }));
        const all = extra.concat(list).filter(m => !q || m.id.toLowerCase().includes(q) || (m.name || '').toLowerCase().includes(q));
        box.innerHTML = (data.error || !data.listed ? '<div class="banner ' + (data.error ? 'warn' : 'info') + '" style="margin:0 0 12px">' + ic(data.error ? 'alert' : 'info') + '<span class="grow">' + esc(data.message) + (data.suggested.length ? ' Suggested models are listed below.' : '') + '</span></div>' : '') +
          (data.listed || data.suggested.length || extra.length ? '<div class="toolbar" style="margin:0 0 10px"><div class="search" style="max-width:none">' + ic('search') + '<input class="input" id="mq" placeholder="Search ' + plural(list.length + extra.length, 'model') + '" value="' + esc(q || '') + '"></div></div>' +
          '<div class="pick-list">' + (all.length ? all.map(item).join('') : '<div class="empty" style="border:0">No model matches.</div>') + '</div>' : '');
        const mq = $('#mq', box);
        if (mq) { mq.addEventListener('input', e => { draw(e.target.value.trim().toLowerCase()); const n = $('#mq', el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); }
        $$('.pick input', box).forEach(c => c.addEventListener('change', () => { if (c.checked) chosen.add(c.value); else chosen.delete(c.value); count(); }));
      };
      api.admin('GET', '/keys/' + encodeURIComponent(p.id) + '/models').then(d => { data = d; draw(''); }, e => { data = { listed: false, models: [], suggested: p.suggested || [], message: e.message, error: true }; draw(''); });
      const addTyped = () => {
        const v = $('#mid', el).value.trim();
        if (!v) return;
        if (!already.has(v)) chosen.add(v);
        $('#mid', el).value = '';
        if (data) draw(($('#mq', el) || {}).value || '');
        count();
      };
      $('#madd', el).addEventListener('click', addTyped);
      $('#mid', el).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addTyped(); } });
      $('#msave', el).addEventListener('click', e => busy(e.currentTarget, async () => {
        try {
          const r = await api.admin('POST', '/models', { provider: p.id, models: [...chosen] });
          close();
          toast(r.added.length + ' model' + (r.added.length === 1 ? '' : 's') + ' added to Forge Cloud');
          await loadCloud();
        } catch (err) { fail(err); }
      }));
    }
  });
}
function editModel(m) {
  modal({
    title: 'Edit ' + (m.label || m.model), sub: esc(m.provider_name) + ' · <span class="mono">' + esc(m.model) + '</span>',
    body: '<div class="field"><label for="ml">Name in the menu</label><input class="input" id="ml" maxlength="200" placeholder="' + esc(m.model) + '" value="' + esc(m.label) + '"><span class="hint">Leave empty to show the model id.</span></div>' +
      '<div class="field"><label for="mo">Longest answer (output tokens)</label><input class="input" id="mo" type="number" min="16" step="1" placeholder="Server default" value="' + (m.max_output || '') + '"><span class="hint">Lower it to keep answers from this model cheaper. Empty uses the server\'s limit.</span></div>',
    foot: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="msv">Save</button>',
    onMount: (el, close) => $('#msv', el).addEventListener('click', e => busy(e.currentTarget, async () => {
      const mo = $('#mo', el).value.trim();
      try {
        await api.admin('PATCH', '/models/' + m.id, { label: $('#ml', el).value.trim(), max_output: mo ? Number(mo) : null });
        close(); toast('Saved'); await loadCloud();
      } catch (err) { fail(err); }
    }))
  });
}

// ---------------------------------------------------------------- users
const LIMIT_FIELDS = [
  ['limit_prompts_day', 'Prompts per day', 'Forge Cloud answers each day (UTC)'],
  ['limit_tokens_day', 'Tokens per day', 'Input and output tokens each day'],
  ['limit_tokens_month', 'Tokens per month', 'Resets on the 1st (UTC)'],
  ['limit_streams', 'Answers at once', 'Answers running at the same time']
];
async function loadUsers() {
  const u = S.users;
  const qs = '?q=' + encodeURIComponent(u.q) + '&show=' + u.show + '&sort=' + u.sort + '&offset=' + u.offset + '&limit=50';
  const [data, reqs] = await Promise.all([api.admin('GET', '/users' + qs), api.admin('GET', '/password-requests').catch(() => null)]);
  u.data = data;
  u.requests = reqs;
  if (reqs && S.alerts && S.alerts.password_requests_open !== reqs.open) { S.alerts.password_requests_open = reqs.open; paintAlerts(); }
  if (S.view === 'users') renderUsers();
}
function limitText(user, defaults) {
  const custom = LIMIT_FIELDS.filter(f => user.limits[f[0]] != null);
  return custom.length ? '<span class="chip accent" title="' + esc(custom.map(f => f[1] + ': ' + fmtNum(user.limits[f[0]])).join('\n')) + '">Custom</span>' : '<span class="muted">Default</span>';
}
function renderUsers() {
  const u = S.users, d = u.data;
  const pl = id => { const x = d.items.find(i => i.id === id); return x; };
  const rows = d.items.map(x => {
    const lim = x.limits.limit_prompts_day != null ? x.limits.limit_prompts_day : d.defaults.limit_prompts_day;
    return '<tr data-id="' + x.id + '"><td><div class="email">' + esc(x.email) + (x.id === S.me.id ? ' <span class="chip">You</span>' : '') + '</div></td>' +
      '<td>' + (x.role === 'admin' ? '<span class="chip accent">' + ic('shield') + 'Admin</span>' : '<span class="muted">User</span>') + '</td>' +
      '<td>' + (x.disabled ? '<span class="chip err"><span class="dot"></span>Turned off</span>' : '<span class="chip ok"><span class="dot"></span>Active</span>') +
      (x.must_change_password ? ' <span class="chip warn" title="They signed in with a temporary password, or will: Forge asks them for a new one.">Temporary password</span>' : '') + '</td>' +
      '<td class="muted">' + ago(x.last_seen_at) + '</td>' +
      '<td class="muted">' + ago(x.created_at) + '</td>' +
      '<td class="r">' + fmtNum(x.usage.prompts_day) + '<span class="muted"> / ' + (lim == null ? '∞' : fmtNum(lim)) + '</span></td>' +
      '<td class="r">' + fmtNum(x.usage.tokens_month) + '</td>' +
      '<td>' + limitText(x, d.defaults) + '</td>' +
      '<td class="r"><button class="btn ghost icon" data-menu aria-label="Actions for ' + esc(x.email) + '">' + ic('more') + '</button></td></tr>';
  }).join('');
  const filters = [['all', 'All'], ['active', 'Active today'], ['admins', 'Admins'], ['disabled', 'Turned off']];
  view(head('Users', 'Everyone with a Forge account. Usage shows Forge Cloud only: answers from people\'s own keys and local models cost you nothing.',
    '<button class="btn primary" id="addUser">' + ic('plus') + 'Add a user</button>') +
    requestsCard(u.requests) +
    '<div class="card"><div class="toolbar"><div class="search">' + ic('search') + '<input class="input" id="uq" placeholder="Search by email" value="' + esc(u.q) + '"></div>' +
    '<div class="seg" role="tablist">' + filters.map(f => '<button data-show="' + f[0] + '" class="' + (u.show === f[0] ? 'on' : '') + '">' + f[1] + '</button>').join('') + '</div>' +
    '<select class="select" id="usort" style="width:auto;height:36px"><option value="created">Newest first</option><option value="last_seen">Recently active</option><option value="email">Email A–Z</option></select></div>' +
    (d.items.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Last active</th><th>Joined</th><th class="r">Prompts today</th><th class="r">Tokens this month</th><th>Limits</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<div class="empty"><b>No users found</b>' + (u.q || u.show !== 'all' ? 'Try another search or filter.' : 'Add the first one with “Add a user”.') + '</div>') +
    '<div class="pager"><span>' + (d.total ? 'Showing ' + (u.offset + 1) + '–' + (u.offset + d.items.length) + ' of ' + d.total : '') + '</span><span style="display:flex;gap:8px">' +
    '<button class="btn sm" id="prev" ' + (u.offset ? '' : 'disabled') + '>Previous</button><button class="btn sm" id="next" ' + (u.offset + d.items.length < d.total ? '' : 'disabled') + '>Next</button></span></div></div>');
  $('#usort').value = u.sort;
  let t = null;
  $('#uq').addEventListener('input', e => { clearTimeout(t); t = setTimeout(async () => { u.q = e.target.value.trim(); u.offset = 0; await loadUsers(); const q = $('#uq'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); });
  $$('[data-show]').forEach(b => b.addEventListener('click', () => { u.show = b.dataset.show; u.offset = 0; loadUsers(); }));
  $('#usort').addEventListener('change', e => { u.sort = e.target.value; u.offset = 0; loadUsers(); });
  $('#prev').addEventListener('click', () => { u.offset = Math.max(0, u.offset - 50); loadUsers(); });
  $('#next').addEventListener('click', () => { u.offset += 50; loadUsers(); });
  $('#addUser').addEventListener('click', addUser);
  wireRequests(u.requests);
  $$('.tbl tbody tr[data-id]').forEach(tr => {
    const x = pl(tr.dataset.id);
    $('[data-menu]', tr).addEventListener('click', e => openMenu(e.currentTarget, userActions(x)));
  });
}
function userActions(x) {
  const self = x.id === S.me.id;
  const patch = async (body, msg) => { try { await api.admin('PATCH', '/users/' + x.id, body); toast(msg); await loadUsers(); } catch (e) { fail(e); } };
  const items = [{ icon: 'sliders', label: 'Set limits', run: () => editLimits(x) }];
  if (!self) {
    items.push({ icon: 'key', label: 'Reset password', run: async () => {
      if (!await confirmBox('Reset the password for ' + x.email + '?', 'Forge makes a temporary password and signs them out everywhere. You send it to them; at their next sign-in Forge asks them to choose their own.', 'Make temporary password')) return;
      try { const r = await api.admin('POST', '/users/' + x.id + '/reset-password'); showTempPassword(x.email, r.password, x.disabled); await loadUsers(); } catch (e) { fail(e); }
    } });
    items.push(x.role === 'admin'
      ? { icon: 'shield', label: 'Remove admin role', run: () => patch({ role: 'user' }, x.email + ' is no longer an admin') }
      : { icon: 'shield', label: 'Make admin', run: async () => { if (await confirmBox('Make ' + x.email + ' an admin?', 'Admins can change every setting here, see all users and manage Forge Cloud keys.', 'Make admin')) patch({ role: 'admin' }, x.email + ' is now an admin'); } });
    items.push('-');
    items.push(x.disabled
      ? { icon: 'power', label: 'Turn account on', run: () => patch({ disabled: false }, 'Account turned on') }
      : { icon: 'power', label: 'Turn account off', run: async () => { if (await confirmBox('Turn off ' + x.email + '?', 'They are signed out at once and can\'t sign in until you turn the account on again. Their chats and files are kept.', 'Turn off', true)) patch({ disabled: true }, 'Account turned off'); } });
    items.push({ icon: 'trash', label: 'Delete account', danger: true, run: async () => {
      if (!await confirmBox('Delete ' + x.email + '?', 'Their chats, projects, saved keys and usage history are deleted for good. This can\'t be undone.', 'Delete account', true)) return;
      try { await api.admin('DELETE', '/users/' + x.id); toast('Account deleted'); await loadUsers(); } catch (e) { fail(e); }
    } });
  }
  return items;
}
function editLimits(x) {
  const d = S.users.data.defaults;
  const fields = LIMIT_FIELDS.map(f => '<div class="field"><label for="l_' + f[0] + '">' + f[1] + '</label>' +
    '<input class="input" id="l_' + f[0] + '" type="number" min="' + (f[0] === 'limit_streams' ? 1 : 0) + '" step="1" value="' + (x.limits[f[0]] != null ? x.limits[f[0]] : '') + '" placeholder="Default: ' + (d[f[0]] == null ? 'no limit' : fmtNum(d[f[0]])) + '">' +
    '<span class="hint">' + f[2] + '</span></div>').join('');
  modal({
    title: 'Limits for ' + x.email, sub: 'Leave a box empty to use the default for everyone. These apply to Forge Cloud only.',
    body: '<div class="grid two" style="gap:14px">' + fields + '</div>',
    foot: '<button class="btn ghost" id="lreset">Use all defaults</button><span class="grow"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="lsave">Save limits</button>',
    onMount: (el, close) => {
      const save = body => busy($('#lsave', el), async () => {
        try { await api.admin('PATCH', '/users/' + x.id, body); close(); toast('Limits saved'); await loadUsers(); } catch (e) { fail(e); }
      });
      $('#lsave', el).addEventListener('click', () => {
        const body = {};
        LIMIT_FIELDS.forEach(f => { const v = $('#l_' + f[0], el).value.trim(); body[f[0]] = v === '' ? null : Number(v); });
        save(body);
      });
      $('#lreset', el).addEventListener('click', () => { const body = {}; LIMIT_FIELDS.forEach(f => { body[f[0]] = null; }); save(body); });
    }
  });
}
function addUser() {
  modal({
    title: 'Add a user', sub: 'Create an account for someone. You give them the password.',
    body: '<div class="field"><label for="ne">Email</label><input class="input" id="ne" type="email" autocomplete="off"></div>' +
      '<div class="field"><label for="np">Password <span class="muted">(optional)</span></label><input class="input" id="np" type="text" autocomplete="off" placeholder="Leave empty and Forge makes a strong one"></div>' +
      '<div class="field"><label for="nr">Role</label><select class="select" id="nr"><option value="user">User</option><option value="admin">Admin: can use this console</option></select></div>',
    foot: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="nsave">Create account</button>',
    onMount: (el, close) => $('#nsave', el).addEventListener('click', e => busy(e.currentTarget, async () => {
      const body = { email: $('#ne', el).value.trim(), role: $('#nr', el).value };
      const pw = $('#np', el).value;
      if (pw) body.password = pw;
      try {
        const r = await api.admin('POST', '/users', body);
        close();
        await loadUsers();
        if (r.password) showSecret('Account created for ' + r.user.email, 'Give them this password with the address of this Forge.', r.password);
        else toast('Account created');
      } catch (err) { fail(err); }
    }))
  });
}

// ---------------------------------------------------------------- forgot-password requests (on the Users page)
function requestsCard(r) {
  if (!r || !r.items.length) return '';
  const rows = r.items.map(q => {
    const acc = q.account;
    const status = !acc ? '<span class="chip err">No account with this email</span>'
      : acc.disabled ? '<span class="chip warn">Account turned off</span>'
      : acc.role === 'admin' ? '<span class="chip accent">' + ic('shield') + 'Admin</span>' : '<span class="chip ok"><span class="dot"></span>Account found</span>';
    return '<tr data-req="' + q.id + '"><td><div class="email">' + esc(q.email) + '</div>' + (q.note ? '<div class="sub">“' + esc(q.note) + '”</div>' : '') + '</td>' +
      '<td>' + status + '</td><td class="muted" title="' + esc(when(q.created_at)) + '">' + ago(q.created_at) + '</td>' +
      '<td class="r" style="white-space:nowrap">' + (acc && acc.role !== 'admin' ? '<button class="btn sm primary" data-answer>' + ic('key') + 'Make temporary password</button> ' : '') +
      '<button class="btn sm ghost" data-dismiss>Dismiss</button></td></tr>';
  }).join('');
  return '<div class="card req-card"><div class="card-head"><div><h2>' + ic('mail') + plural(r.open, 'password request') + '</h2>' +
    '<p>People who used “Forgot password?”. Make a temporary password, then email it to them: at their next sign-in Forge asks them to choose their own.</p></div></div>' +
    '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Email</th><th>Account</th><th>Asked</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
}
function wireRequests(r) {
  if (!r) return;
  $$('tr[data-req]').forEach(tr => {
    const q = r.items.find(x => x.id === tr.dataset.req);
    const ans = $('[data-answer]', tr);
    if (ans) ans.addEventListener('click', e => busy(e.currentTarget, async () => {
      try {
        const res = await api.admin('POST', '/password-requests/' + q.id + '/reset');
        showTempPassword(res.email, res.password, res.disabled);
        await loadUsers();
        refreshAlerts();
      } catch (err) { fail(err); }
    }));
    $('[data-dismiss]', tr).addEventListener('click', e => busy(e.currentTarget, async () => {
      try { await api.admin('POST', '/password-requests/' + q.id + '/dismiss'); toast('Request dismissed'); await loadUsers(); refreshAlerts(); } catch (err) { fail(err); }
    }));
  });
}
function tempPasswordEmail(email, password) {
  const site = location.origin + '/app/';
  return 'Hi,\n\nHere is a temporary password for your Forge account (' + email + '):\n\n    ' + password + '\n\n' +
    'Sign in at ' + site + ' with it. Forge will then ask you to choose your own password.\n\n' +
    'If you didn\'t ask for this, reply to this email.\n\n— The Forge team';
}
function showTempPassword(email, password, disabled) {
  const text = tempPasswordEmail(email, password);
  const copy = async (value, label) => { try { await navigator.clipboard.writeText(value); toast(label + ' copied'); } catch (e) { toast('Select the text and copy it.', true); } };
  modal({
    title: 'Temporary password for ' + email, wide: true,
    sub: 'Email it to them. Forge doesn\'t keep a readable copy, so this is the only time it is shown.',
    body: (disabled ? '<div class="banner warn" style="margin:0 0 14px">' + ic('alert') + '<span class="grow">This account is turned off. Turn it on (Users → … → Turn account on) or they can\'t sign in.</span></div>' : '') +
      '<div class="secret-box"><span>' + esc(password) + '</span><button class="btn sm" data-copy-pw>' + ic('copy') + 'Copy</button></div>' +
      '<div class="field" style="margin-top:16px"><label for="mailText">Email to send</label><textarea class="input mono-soft" id="mailText" rows="9" readonly>' + esc(text) + '</textarea></div>' +
      '<p class="muted" style="margin:10px 0 0;font-size:12.5px">They are signed out everywhere. At their next sign-in, Forge asks for a new password before anything else.</p>',
    foot: '<a class="btn" id="mailOpen" href="#">' + ic('mail') + 'Open in email app</a><span class="grow"></span><button class="btn" data-copy-mail>' + ic('copy') + 'Copy email</button><button class="btn primary" data-close>Done</button>',
    onMount: el => {
      $('[data-copy-pw]', el).addEventListener('click', () => copy(password, 'Password'));
      $('[data-copy-mail]', el).addEventListener('click', () => copy(text, 'Email'));
      $('#mailOpen', el).href = 'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent('Your temporary Forge password') + '&body=' + encodeURIComponent(text);
    }
  });
}

// ---------------------------------------------------------------- database: usage, backup, deleting data
let dbInfo = null;
async function loadDatabase() {
  dbInfo = await api.admin('GET', '/database');
  if (S.view !== 'database') return;
  if (S.alerts) { S.alerts.database = dbInfo.usage; paintAlerts(); }
  renderDatabase();
}
function renderDatabase() {
  const d = dbInfo, u = d.usage;
  const pct = u.percent != null ? Math.min(100, u.percent) : null;
  const lvl = u.level === 'critical' ? 'err' : u.level === 'warn' ? 'warn' : 'ok';
  const banner = u.level === 'critical'
    ? '<div class="banner err">' + ic('alert') + '<span class="grow"><b>The database is almost full.</b> When it is full, Forge can\'t save new chats or files. Download a backup, then delete data you don\'t need below, or move to a bigger plan.</span></div>'
    : u.level === 'warn'
      ? '<div class="banner warn">' + ic('alert') + '<span class="grow"><b>The database is over ' + u.warn_percent + '% full.</b> Download a backup, then delete data you don\'t need below, or move to a bigger plan.</span></div>'
      : '';
  const rows = d.tables.map(t => '<tr><td><div class="mono">' + esc(t.name) + '</div><div class="sub">' + esc(t.about) + '</div></td>' +
    '<td class="r">' + fmtNum(t.rows) + '</td><td class="r">' + (t.size_bytes != null ? fmtBytes(t.size_bytes) : '<span class="muted">—</span>') + '</td>' +
    '<td class="r">' + (t.clearable ? '<button class="btn sm ghost danger-text" data-clear="' + esc(t.name) + '" ' + (t.rows ? '' : 'disabled') + '>' + ic('trash') + (t.name === 'file_blobs' ? 'Delete unused' : t.name === 'users' ? 'Delete non-admins' : 'Delete all rows') + '</button>'
      : '<span class="muted" title="Managed elsewhere, or must stay">Kept</span>') + '</td></tr>').join('');
  view(head('Database', 'How full the database is, a full backup, and deleting data. Every backup and delete is in the audit log.',
    '<button class="btn" id="refresh">' + ic('refresh') + 'Refresh</button>') + banner +
    '<div class="grid two">' +
    '<div class="card"><div class="card-head"><div><h2>Storage</h2><p>' + esc(d.engine === 'postgresql' ? 'PostgreSQL' + (u.neon ? ' on Neon' : '') : d.engine) + ' · schema ' + esc(d.migration || '—') + '</p></div>' +
      (pct != null ? '<span class="chip ' + lvl + '"><span class="dot"></span>' + (u.level === 'ok' ? 'Plenty of room' : u.level === 'warn' ? 'Getting full' : 'Almost full') + '</span>' : '') + '</div>' +
      '<div class="usage-big"><b>' + (pct != null ? Math.round(u.percent) + '%' : fmtBytes(u.size_bytes)) + '</b><span>' + (pct != null ? usageText(u) + ' used' : 'used · no plan limit set') + '</span></div>' +
      (pct != null ? '<div class="meter big ' + lvl + '"><span style="width:' + pct + '%"></span><i style="left:' + u.warn_percent + '%" title="Warning at ' + u.warn_percent + '%"></i></div>' +
        '<p class="hint" style="margin:10px 0 0">You get a warning on every console page at ' + u.warn_percent + '%. ' + (u.neon ? 'The limit is Neon\'s free plan (1 GB); set DB_SIZE_LIMIT_MB on the server if your plan differs.' : 'Set DB_SIZE_LIMIT_MB on the server to change the limit.') + '</p>'
        : '<p class="hint" style="margin:10px 0 0">Set DB_SIZE_LIMIT_MB on the server to get a meter and the ' + u.warn_percent + '% warning.</p>') + '</div>' +
    '<div class="card"><div class="card-head"><div><h2>Backup</h2><p>One JSON file with every table (not sign-in sessions). It holds password hashes and encrypted keys: keep it somewhere private.</p></div></div>' +
      '<div class="form-foot" style="margin-top:0"><button class="btn primary" id="backup">' + ic('download') + 'Download backup</button></div>' +
      '<div class="danger-zone"><div class="grow"><b>Delete all data</b><span>' + esc(d.all_what) + '</span></div><button class="btn danger" id="clearAll">' + ic('trash') + 'Delete all data</button></div></div></div>' +
    '<div class="card"><div class="card-head"><div><h2>Tables</h2><p>Biggest first. Deleting rows can\'t be undone, so download a backup first.</p></div></div>' +
    '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Table</th><th class="r">Rows</th><th class="r">Size</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>');
  $('#refresh').addEventListener('click', e => busy(e.currentTarget, loadDatabase));
  $('#backup').addEventListener('click', e => busy(e.currentTarget, downloadBackup));
  $('#clearAll').addEventListener('click', () => clearDialog(null));
  $$('[data-clear]').forEach(b => b.addEventListener('click', () => clearDialog(d.tables.find(t => t.name === b.dataset.clear))));
}
async function downloadBackup() {
  try {
    const r = await api.adminDownload('/database/backup');
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'forge-backup-' + new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-') + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    toast('Backup downloaded (' + fmtBytes(blob.size) + ')');
    return true;
  } catch (e) { fail(e); return false; }
}
function clearDialog(t) {
  const all = !t;
  const title = all ? 'Delete all data?' : t.name === 'file_blobs' ? 'Delete unused file contents?' : 'Delete ' + (t.name === 'users' ? 'every non-admin account' : 'all rows in ' + t.name) + '?';
  const also = !all && t.also.length ? '<p class="muted" style="margin:8px 0 0;font-size:13px">Also emptied: <span class="mono">' + t.also.map(esc).join(', ') + '</span></p>' : '';
  modal({
    title: title,
    sub: esc(all ? dbInfo.all_what : t.what),
    body: also + '<div class="banner warn" style="margin:14px 0">' + ic('alert') + '<span class="grow">This can\'t be undone. Download a backup first.</span><button class="btn sm" id="cBackup">' + ic('download') + 'Download backup</button></div>' +
      '<div class="field"><label for="cType">Type <b class="mono">DELETE</b> to confirm</label><input class="input mono" id="cType" autocomplete="off" spellcheck="false"></div>' +
      '<div class="field"><label for="cPw">Your admin password</label><input class="input" id="cPw" type="password" autocomplete="current-password"></div>',
    foot: '<button class="btn" data-close>Cancel</button><button class="btn danger" id="cGo" disabled>' + ic('trash') + (all ? 'Delete all data' : 'Delete') + '</button>',
    onMount: (el, close) => {
      const go = $('#cGo', el);
      const check = () => { go.disabled = !($('#cType', el).value.trim() === 'DELETE' && $('#cPw', el).value); };
      $('#cType', el).addEventListener('input', check);
      $('#cPw', el).addEventListener('input', check);
      $('#cBackup', el).addEventListener('click', e => busy(e.currentTarget, downloadBackup));
      go.addEventListener('click', () => busy(go, async () => {
        try {
          const body = { confirm: $('#cType', el).value.trim(), password: $('#cPw', el).value };
          if (all) body.all = true; else body.tables = [t.name];
          const r = await api.admin('POST', '/database/clear', body);
          close();
          const n = Object.values(r.deleted).reduce((a, b) => a + b, 0);
          toast(n ? fmtNum(n) + ' rows deleted' + (r.space_reclaimed ? '' : ' · the space is freed over time') : 'Nothing to delete');
          if (S.alerts) S.alerts.database = r.usage;
          await loadDatabase();
        } catch (e) { fail(e); }
      }));
    }
  });
}

// ---------------------------------------------------------------- limits and access
function renderAccess() {
  const a = S.settings;
  if (!a) throw new Error('Couldn\'t load the settings. Reload the page.');
  const tog = (key, title, desc) => '<div class="setting"><div class="grow"><div class="t">' + title + '</div><div class="d">' + desc + '</div></div>' +
    '<button class="switch" role="switch" aria-checked="' + !!a[key] + '" data-key="' + key + '" aria-label="' + esc(title) + '"></button></div>';
  view(head('Limits and access', 'Who can join, what they can use, and how much Forge Cloud each person gets.') +
    '<div class="card"><div class="card-head"><div><h2>Forge Cloud limits for everyone</h2><p>Leave a box empty for no limit. Limits you set for one person on the Users page win over these.</p></div></div>' +
    '<div class="limits">' + LIMIT_FIELDS.map(f => '<div class="field"><label for="d_' + f[0] + '">' + f[1] + '</label><input class="input" id="d_' + f[0] + '" type="number" min="' + (f[0] === 'limit_streams' ? 1 : 0) + '" step="1" placeholder="No limit" value="' + (a[f[0]] != null ? a[f[0]] : '') + '"><span class="hint">' + f[2] + '</span></div>').join('') + '</div>' +
    '<div class="form-foot"><span class="grow">Token limits are checked before each answer starts, so an answer already running can finish a little past them.</span><button class="btn primary" id="saveLimits">Save limits</button></div></div>' +
    '<div class="card"><div class="card-head"><div><h2>Sign-up</h2><p>Who can create a Forge account.</p></div></div><div class="choice">' +
    '<button data-signup="open" class="' + (a.signup === 'open' ? 'on' : '') + '"><b>Anyone can sign up</b><span>The sign-in screen shows “Create account”.</span></button>' +
    '<button data-signup="invite" class="' + (a.signup === 'invite' ? 'on' : '') + '"><b>Only you create accounts</b><span>Add people on the Users page and give them their password.</span></button></div></div>' +
    '<div class="card"><div class="card-head"><div><h2>What people can use</h2><p>Changes apply at once, to everyone.</p></div></div>' +
    tog('allow_byok', 'Their own provider keys (My key)', 'People can add their own OpenAI, Anthropic or other keys. They pay their provider; Forge limits don\'t apply.') +
    tog('allow_local', 'Local models', 'Shows Ollama and other models running on people\'s own computers. Their browser talks to those models directly, so this hides the option rather than blocking it.') +
    tog('test_model', 'Forge test model', 'Instant made-up answers for trying Forge out. Costs nothing and uses no quota.') + '</div>');
  $('#saveLimits').addEventListener('click', e => busy(e.currentTarget, () => {
    const body = {};
    LIMIT_FIELDS.forEach(f => { const v = $('#d_' + f[0]).value.trim(); body[f[0]] = v === '' ? null : Number(v); });
    return saveSettings(body, 'Limits saved');
  }));
  $$('[data-signup]').forEach(b => b.addEventListener('click', () => { if (a.signup !== b.dataset.signup) saveSettings({ signup: b.dataset.signup }, b.dataset.signup === 'open' ? 'Anyone can sign up now' : 'Only you create accounts now'); }));
  $$('.switch[data-key]').forEach(b => b.addEventListener('click', () => busy(b, () => saveSettings({ [b.dataset.key]: !a[b.dataset.key] }, 'Saved'))));
}

// ---------------------------------------------------------------- system: maintenance and health
async function loadSystem() {
  const h = await api.admin('GET', '/health');
  if (S.view !== 'system') return;
  renderSystem(h);
  clearInterval(refreshTimer);
  refreshTimer = setInterval(async () => {
    if (S.view !== 'system' || document.hidden || $('.overlay')) return;
    try { const fresh = await api.admin('GET', '/health'); if (S.view === 'system') renderSystem(fresh, true); } catch (e) { /* next time */ }
  }, 15000);
}
function renderSystem(h, quiet) {
  const a = S.settings || {}, db = h.database, fc = h.forge_cloud, sv = h.server, ft = h.features;
  const typed = quiet && $('#mmsg') ? $('#mmsg').value : null;
  const ok = (good, yes, no) => good ? '<span class="chip ok"><span class="dot"></span>' + yes + '</span>' : '<span class="chip err"><span class="dot"></span>' + no + '</span>';
  const sizePct = db.size_limit_bytes && db.size_bytes ? Math.min(100, Math.round(db.size_bytes / db.size_limit_bytes * 100)) : null;
  view(head('System', 'Maintenance mode and live checks of the server. This page refreshes every 15 seconds.', '<button class="btn" id="refresh">' + ic('refresh') + 'Refresh</button>') +
    '<div class="card"><div class="card-head"><div><h2>Maintenance mode</h2><p>While it\'s on, people can open their chats and files but can\'t start new answers. You still can, to test.</p></div>' +
    '<button class="switch" role="switch" aria-checked="' + !!a.maintenance + '" id="mtoggle" aria-label="Maintenance mode"></button></div>' +
    '<div class="field"><label for="mmsg">Message people see</label><textarea class="input" id="mmsg" maxlength="500" placeholder="Forge is down for maintenance. Your chats and files are safe; try again soon.">' + esc(typed != null ? typed : a.maintenance_message || '') + '</textarea></div>' +
    '<div class="form-foot"><span class="grow">Shown in the app and on the sign-in screen.</span><button class="btn" id="msave">Save message</button></div></div>' +
    '<div class="grid two" style="margin-top:18px">' +
    '<div class="card"><div class="card-head"><div><h2>Database</h2><p>' + esc(db.engine === 'postgresql' ? 'PostgreSQL' + (db.server_version ? ' ' + db.server_version.split(' ')[0] : '') + (db.neon ? ' on Neon' : '') : db.engine) + '</p></div>' + ok(db.ok, 'Working', 'Not answering') + '</div>' +
    '<dl class="kv">' + (db.ok ? '<dt>Response time</dt><dd>' + db.latency_ms + ' ms</dd>' +
      '<dt>Size</dt><dd>' + fmtBytes(db.size_bytes) + (sizePct != null ? ' of ' + fmtBytes(db.size_limit_bytes) + ' <div class="meter"><span style="width:' + sizePct + '%"></span></div>' : '') + '</dd>' +
      '<dt>Schema version</dt><dd class="mono">' + esc(db.migration || '—') + '</dd>' +
      '<dt>Rows</dt><dd>' + fmtNum(db.rows.users) + ' users · ' + fmtNum(db.rows.chats) + ' chats · ' + fmtNum(db.rows.projects) + ' projects · ' + fmtNum(db.rows.usage_rows) + ' usage records</dd>'
      : '<dt>Problem</dt><dd>' + esc(db.error || 'No answer') + '</dd>') + '</dl></div>' +
    '<div class="card"><div class="card-head"><div><h2>Forge Cloud</h2><p>' + esc(SOURCE_TEXT[fc.source]) + '</p></div>' + (fc.models.length ? '<span class="chip ok"><span class="dot"></span>' + fc.models.length + ' models</span>' : '<span class="chip warn">Not set up</span>') + '</div>' +
    '<dl class="kv"><dt>AI gateway</dt><dd>' + (h.gateway.loaded ? '<span class="chip ok"><span class="dot"></span>Loaded</span>' : 'Loads on the first answer') + '</dd>' +
    '<dt>Queue</dt><dd>' + (fc.queue ? fc.queue + ' waiting' : 'Nobody waiting') + ' · up to ' + fc.rpm + ' requests a minute</dd>' +
    '<dt>Answers running</dt><dd>' + fc.answers_running + '</dd>' +
    '<dt>Resting models</dt><dd>' + (fc.resting.length ? fc.resting.map(r => '<span class="chip warn" title="Until ' + esc(when(r.until)) + '">' + esc(r.model.split('/').slice(-1)[0]) + ' · ' + esc(r.reason.replace('_', ' ')) + '</span>').join(' ') + ' <button class="btn sm" id="clearRest">Try them again now</button>' : 'None: every model is available') + '</dd></dl></div>' +
    '<div class="card"><div class="card-head"><div><h2>Server</h2><p>' + esc(sv.environment === 'production' ? 'Production' : 'Development') + ' · version ' + esc(sv.version) + '</p></div><span class="chip ok"><span class="dot"></span>Up ' + uptime(sv.uptime_s) + '</span></div>' +
    '<dl class="kv"><dt>Memory</dt><dd>' + (sv.memory_mb != null ? sv.memory_mb + ' MB' + (sv.environment === 'production' ? ' <div class="meter"><span style="width:' + Math.min(100, Math.round(sv.memory_mb / 512 * 100)) + '%"></span></div> of 512 MB on Render free' : '') : 'Not available on this system') + '</dd>' +
    '<dt>Python</dt><dd>' + esc(sv.python) + '</dd></dl></div>' +
    '<div class="card"><div class="card-head"><div><h2>Features</h2><p>Set in the server\'s settings.</p></div></div>' +
    '<dl class="kv"><dt>Error reports</dt><dd>' + (ft.error_reports ? '<span class="chip ok">Sentry on</span>' : 'Off') + '</dd>' +
    '<dt>Web search</dt><dd>' + (ft.web_search ? esc(ft.web_search) : 'Off (no search provider set)') + '</dd>' +
    '<dt>Key encryption</dt><dd>' + (ft.encryption_key_set ? '<span class="chip ok">ENCRYPTION_KEY set</span>' : '<span class="chip warn">Development key</span>') + '</dd>' +
    '<dt>Private network URLs</dt><dd>' + (ft.private_urls_allowed ? 'Allowed (self-hosting)' : 'Blocked') + '</dd></dl></div></div>');
  $('#refresh').addEventListener('click', e => busy(e.currentTarget, loadSystem));
  $('#mtoggle').addEventListener('click', async e => {
    const on = !a.maintenance;
    if (on && !await confirmBox('Turn on maintenance mode?', 'People can\'t start new answers until you turn it off. Answers already running finish.', 'Turn on', true)) return;
    busy(e.currentTarget, () => saveSettings({ maintenance: on, maintenance_message: $('#mmsg').value }, on ? 'Maintenance mode is on' : 'Maintenance mode is off'));
  });
  $('#msave').addEventListener('click', e => busy(e.currentTarget, () => saveSettings({ maintenance_message: $('#mmsg').value }, 'Message saved')));
  const cr = $('#clearRest');
  if (cr) cr.addEventListener('click', e => busy(e.currentTarget, async () => { try { await api.admin('POST', '/health/clear-cooldowns'); toast('Every model will be tried again'); await loadSystem(); } catch (err) { fail(err); } }));
}

// ---------------------------------------------------------------- audit log
const ACTIONS = {
  'user.create': 'Created an account', 'user.update': 'Changed an account', 'user.reset_password': 'Reset a password',
  'user.delete': 'Deleted an account', 'key.save': 'Saved a provider key', 'key.test': 'Tested a provider key',
  'key.delete': 'Removed a provider key', 'model.add': 'Added Forge Cloud models', 'model.update': 'Changed a model',
  'model.remove': 'Removed a model', 'model.reorder': 'Reordered models', 'settings.update': 'Changed settings',
  'maintenance.on': 'Turned maintenance on', 'maintenance.off': 'Turned maintenance off', 'forge_cloud.clear_resting': 'Retried resting models',
  'data.backup': 'Downloaded a backup', 'data.delete': 'Deleted data', 'password_request.dismiss': 'Dismissed a password request'
};
let audit = [];
function detailText(d) {
  if (!d) return '';
  if (d.changes) return Object.entries(d.changes).map(([k, v]) => k.replace(/_/g, ' ') + ': ' + (v && typeof v === 'object' && 'to' in v ? JSON.stringify(v.from) + ' → ' + JSON.stringify(v.to) : JSON.stringify(v))).join(' · ');
  return Object.entries(d).map(([k, v]) => k.replace(/_/g, ' ') + ': ' + (Array.isArray(v) ? v.join(', ') : v)).join(' · ');
}
async function loadAudit(reset) {
  if (reset) { S.auditOffset = 0; audit = []; }
  const r = await api.admin('GET', '/audit?limit=100&offset=' + S.auditOffset);
  audit = audit.concat(r.items);
  S.auditOffset = audit.length;
  if (S.view !== 'audit') return;
  view(head('Audit log', 'Every change made in this console: who, what and when. Passwords and keys are never written here.') +
    '<div class="card">' + (audit.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>Who</th><th>What</th><th>On</th><th>Details</th></tr></thead><tbody>' +
      audit.map(e => '<tr><td class="muted" style="white-space:nowrap" title="' + esc(when(e.created_at)) + '">' + ago(e.created_at) + '</td><td>' + esc(e.actor) + '</td><td style="white-space:nowrap">' + esc(ACTIONS[e.action] || e.action) + '</td>' +
        '<td class="mono">' + esc(e.target) + '</td><td><div class="audit-detail" title="' + esc(detailText(e.detail)) + '">' + esc(detailText(e.detail)) + '</div></td></tr>').join('') + '</tbody></table></div>' +
      (audit.length < r.total ? '<div class="pager"><span>' + audit.length + ' of ' + r.total + '</span><button class="btn sm" id="more">Show older</button></div>' : '')
      : '<div class="empty"><b>Nothing yet</b>Changes you make here will be listed.</div>') + '</div>');
  const more = $('#more');
  if (more) more.addEventListener('click', e => busy(e.currentTarget, () => loadAudit(false)));
}

// ---------------------------------------------------------------- account
function renderAccount() {
  view(head('Account', 'Your admin account.') +
    '<div class="grid two"><div class="card"><div class="card-head"><div><h2>Change your password</h2><p>Every other session is signed out.</p></div></div>' +
    '<form id="pwf" style="display:flex;flex-direction:column;gap:14px">' +
    '<input type="email" autocomplete="username" value="' + esc(S.me.email) + '" class="sr" tabindex="-1" aria-hidden="true">' +
    '<div class="field"><label for="cp">Current password</label><input class="input" id="cp" type="password" autocomplete="current-password"></div>' +
    '<div class="field"><label for="np1">New password</label><input class="input" id="np1" type="password" autocomplete="new-password"><span class="hint">At least 12 characters.</span></div>' +
    '<div class="field"><label for="np2">New password again</label><input class="input" id="np2" type="password" autocomplete="new-password"></div>' +
    '<div class="form-foot" style="margin-top:2px"><button class="btn primary" type="submit">Change password</button></div></form></div>' +
    '<div class="card"><div class="card-head"><div><h2>Signed in as</h2></div></div><dl class="kv"><dt>Email</dt><dd>' + esc(S.me.email) + '</dd><dt>Role</dt><dd><span class="chip accent">' + ic('shield') + 'Admin</span></dd></dl>' +
    '<div class="banner info" style="margin:18px 0 0">' + ic('info') + '<span class="grow">Forgot the admin password? On the server, set <span class="mono">ADMIN_PASSWORD</span> to a new one and <span class="mono">ADMIN_PASSWORD_RESET=1</span>, restart once, then remove <span class="mono">ADMIN_PASSWORD_RESET</span>.</span></div></div></div>');
  $('#pwf').addEventListener('submit', e => {
    e.preventDefault();
    const cur = $('#cp').value, a = $('#np1').value, b = $('#np2').value;
    if (a.length < 12) return toast('Use at least 12 characters for the admin password.', true);
    if (a !== b) return toast('The two new passwords don\'t match.', true);
    busy($('button[type=submit]', e.target), async () => {
      try { await api.changePassword(cur, a); toast('Password changed'); renderAccount(); } catch (err) { fail(err); }
    });
  });
}

start();
