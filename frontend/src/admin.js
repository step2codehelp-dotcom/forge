// Forge admin console (/admin/). Every action is checked again on the server; this page only shows
// what the admin role allows. The admin sees usage numbers, never users' chats, files or own keys.
import { api, reportError } from './api.js';
import { initErrorLog } from './monitoring.js';
import { markSVG } from './brand.js';
import { keyHelpHTML } from './keyhelp.js';
import { sparks } from './sparks.js';
import { modelTier } from './engine/tier.js';

initErrorLog(reportError);   // errors in the console go to its own error log

const root = document.getElementById('root');

// ---------------------------------------------------------------- small helpers
const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  cloud: '<path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.5 12.5 3.5 3.5 0 0 0 6 19z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  chart: '<path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 5-6"/>',
  thumb: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  bug: '<path d="M8 2l1.9 1.9M16 2l-1.9 1.9M9 7.1V6a3 3 0 0 1 6 0v1.1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6zM12 20v-9M6 13H2M22 13h-4M6.5 8.5 3 7M17.5 8.5 21 7M6.5 17.5 3 19M17.5 17.5 21 19"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  team: '<circle cx="12" cy="8" r="3"/><circle cx="5" cy="10" r="2.2"/><circle cx="19" cy="10" r="2.2"/><path d="M7 20v-1a5 5 0 0 1 10 0v1M2 19v-.5A3.5 3.5 0 0 1 5.5 15M22 19v-.5a3.5 3.5 0 0 0-3.5-3.5"/>',
  fwd: '<path d="m9 18 6-6-6-6"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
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
// Estimated dollars: cents, or four decimals for amounts under a cent.
const fmtUsd = v => v == null ? '—' : '$' + (v > 0 && v < 0.01 ? Number(v).toFixed(4) : Number(v).toFixed(2));
const fmtPrice = v => '$' + (v > 0 && v < 0.1 ? Number(v).toFixed(3) : Number(v).toFixed(2));
const fmtTokens = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : fmtNum(n);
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
function showSecret(title, sub, secret, note) {
  modal({
    title: title, sub: sub,
    body: '<div class="secret-box"><span>' + esc(secret) + '</span><button class="btn sm" data-copy>' + ic('copy') + 'Copy</button></div>' +
      '<p class="muted" style="margin:0;font-size:12.5px">' + esc(note || 'Forge doesn\'t keep a readable copy, so this is the only time it is shown. They can change it after signing in, under Models and keys → Account.') + '</p>',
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
  ['teams', 'team', 'Teams'],
  ['access', 'sliders', 'Limits and access'],
  ['guardrails', 'shield', 'Guardrails'],
  ['database', 'db', 'Database'],
  ['system', 'activity', 'System'],
  ['monitoring', 'chart', 'Monitoring'],
  ['feedback', 'thumb', 'Feedback'],
  ['errors', 'bug', 'Errors'],
  ['audit', 'list', 'Audit log'],
  ['account', 'user', 'Account']
];
let refreshTimer = null;
// System, Monitoring and the Audit log are one menu entry with three tabs. Each tab keeps its own address
// (#system, #monitoring, #audit), so old links still work.
const SYS_TABS = [['system', 'Server'], ['monitoring', 'Monitoring'], ['audit', 'Audit log']];
const inSystem = v => SYS_TABS.some(t => t[0] === v);
const sysTabs = () => '<nav class="subtabs" aria-label="System">' + SYS_TABS.map(([id, label]) =>
  '<a href="#' + id + '" class="' + (S.view === id ? 'on' : '') + '"' + (S.view === id ? ' aria-current="page"' : '') + '>' + label + '</a>').join('') + '</nav>';

function route() {
  const v = (location.hash || '#overview').slice(1), [base, sub] = v.split('/');
  S.view = VIEWS.some(x => x[0] === base) ? base : 'overview';
  S.userId = S.view === 'users' && sub ? decodeURIComponent(sub) : null;   // #users/<id>: one person's usage
  S.teamId = S.view === 'teams' && sub ? decodeURIComponent(sub) : null;   // #teams/<id>: one team's people and usage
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
  document.documentElement.dataset.theme = 'dark';   // the sign-in page is always dark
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
api.onConnection(on => toast(on ? 'Reconnecting to the Forge server… It may be restarting or waking up.' : 'Connected to the Forge server again.'));

// ---------------------------------------------------------------- shell
// Light or dark: the same saved choice as the app, so switching in either one switches both.
const themeNow = () => { try { return JSON.parse(localStorage.getItem('forge.theme')) === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; } };
const themeItemHTML = () => themeNow() === 'dark' ? ic('sun') + 'Light mode' : ic('moon') + 'Dark mode';
function applyTheme() { document.documentElement.dataset.theme = themeNow(); }
function setTheme(t) {
  try { localStorage.setItem('forge.theme', JSON.stringify(t)); } catch (e) { document.documentElement.dataset.theme = t; return; }   // storage blocked: this page only
  applyTheme();
  const item = $('#themeItem'); if (item) item.innerHTML = themeItemHTML();
}
// Switched in the app, in another tab.
window.addEventListener('storage', e => { if (e.key === 'forge.theme' && $('#acctBtn')) setTheme(themeNow()); });
// Settings and account: the menu above your name. Arrow keys move through it; Esc or a click elsewhere closes it.
const acctItems = () => $$('#acctMenu .acct-item');
function openAcct(show) {
  const menu = $('#acctMenu'), btn = $('#acctBtn');
  if (!menu) return;
  show = show == null ? menu.hidden : show;
  menu.hidden = !show;
  btn.setAttribute('aria-expanded', String(show));
  if (show) acctItems()[0].focus();
}
function acctKey(e) {
  const items = acctItems(), i = items.indexOf(document.activeElement);
  const to = e.key === 'ArrowDown' ? items[(i + 1) % items.length] : e.key === 'ArrowUp' ? items[(i - 1 + items.length) % items.length]
    : e.key === 'Home' ? items[0] : e.key === 'End' ? items[items.length - 1] : null;
  if (to) { e.preventDefault(); to.focus(); }
  else if (e.key === 'Tab') openAcct(false);
}
document.addEventListener('click', e => { if (!e.target.closest('#acctBtn')) openAcct(false); });
document.addEventListener('keydown', e => {
  const menu = $('#acctMenu');
  if (e.key === 'Escape' && menu && !menu.hidden) { openAcct(false); $('#acctBtn').focus(); }
});
function renderShell() {
  const m = S.settings && S.settings.maintenance;
  setRoot('<div class="shell"><aside class="side">' +
    '<a class="brand" href="#overview"><span class="mark">' + markSVG() + '</span>Forge <span class="chip accent">Admin</span></a>' +
    VIEWS.filter(v => v[0] !== 'account' && (v[0] === 'system' || !inSystem(v[0]))).map(v => {
      const on = S.view === v[0] || (v[0] === 'system' && inSystem(S.view));
      return '<a class="nav ' + (on ? 'on' : '') + '" href="#' + v[0] + '" data-nav="' + v[0] + '">' + ic(v[1]) + '<span class="label">' + v[2] + '</span></a>';
    }).join('') +
    '<div class="side-foot"><div class="acct">' +
    '<div class="acct-menu" id="acctMenu" role="menu" aria-label="Settings and account" hidden>' +
      '<a class="acct-item' + (S.view === 'account' ? ' on' : '') + '" role="menuitem" href="#account">' + ic('user') + 'Account</a>' +
      '<a class="acct-item" role="menuitem" href="/app/">' + ic('external') + 'Open the app</a>' +
      '<button class="acct-item" role="menuitem" id="themeItem">' + themeItemHTML() + '</button>' +
      '<div class="acct-sep" role="separator"></div>' +
      '<button class="acct-item" role="menuitem" id="signOut">' + ic('logout') + 'Sign out</button></div>' +
    '<button class="acct-btn' + (S.view === 'account' ? ' on' : '') + '" id="acctBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="acctMenu" title="Settings and account" aria-label="Settings and account: ' + esc(S.me.email) + '">' +
      '<span class="acct-ava" aria-hidden="true">' + esc((S.me.email || '?').trim().charAt(0).toUpperCase()) + '</span>' +
      '<span class="acct-who"><span class="acct-email">' + esc(S.me.email) + '</span><span class="acct-role">Admin</span></span>' + ic('gear') + '</button>' +
    '</div></div></aside>' +
    '<main class="main"><div class="page">' +
    (m ? '<div class="banner warn">' + ic('alert') + '<span class="grow"><b>Maintenance mode is on.</b> People can open their chats but can\'t start new answers.</span><button class="btn sm" id="mOff">Turn off</button></div>' : '') +
    '<div id="alertBox"></div><div id="view"><div class="boot" style="min-height:40vh">Loading…</div></div></div></main></div>');
  applyTheme();
  $('#signOut').addEventListener('click', async e => { e.preventDefault(); await api.logout(); S.me = null; showSignIn(); });
  $('#acctBtn').addEventListener('click', () => openAcct());
  $('#acctMenu').addEventListener('keydown', acctKey);
  $('#themeItem').addEventListener('click', () => { setTheme(themeNow() === 'dark' ? 'light' : 'dark'); openAcct(false); });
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
  const en = $('[data-nav="errors"]');
  if (en) {
    const old = $('.count', en); if (old) old.remove();
    if (a && a.errors_24h) en.insertAdjacentHTML('beforeend', '<span class="count badge err" title="Errors in the last 24 hours">' + a.errors_24h + '</span>');
  }
  if (!box) return;
  const d = a && a.database, b = a && a.budget;
  const money = budgetBanner(b);
  if (!d || (d.level !== 'warn' && d.level !== 'critical') || S.view === 'database') { box.innerHTML = money; return; }
  box.innerHTML = money + '<div class="banner ' + (d.level === 'critical' ? 'err' : 'warn') + '">' + ic('db') + '<span class="grow"><b>The database is ' + Math.round(d.percent) + '% full</b> (' + usageText(d) + '). ' +
    (d.level === 'critical' ? 'When it is full, Forge can\'t save new chats or files. ' : '') + 'Download a backup, then delete data you don\'t need, or move to a bigger plan.</span>' +
    '<a class="btn sm" href="#database">Open Database</a></div>';
}
// The monthly budget for everyone, on every page once 80% of it is used (the Limits page has the details).
function budgetBanner(b) {
  if (!b || b.budget_month == null || b.pct == null || b.pct < (b.warn_at || 0.8) || S.view === 'access') return '';
  const until = new Date(b.resets_at).toLocaleDateString([], { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return '<div class="banner ' + (b.paused ? 'err' : 'warn') + '">' + ic('alert') + '<span class="grow"><b>' +
    (b.paused ? 'Forge Cloud is paused for everyone until ' + until : Math.round(b.pct * 100) + '% of this month\'s Forge Cloud budget is used') + '</b> (' +
    fmtUsd(b.used_month) + ' of ' + fmtUsd(b.budget_month) + '). ' + (b.paused ? 'People can keep going with their own keys or Local. Raise the budget to start it again now.' :
    'At ' + Math.round((b.stop_at || 0.97) * 100) + '% it pauses for everyone until ' + until + '.') + '</span><a class="btn sm" href="#access">Budget</a></div>';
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
    else if (v === 'users') await (S.userId ? loadUserDetail(S.userId) : loadUsers());
    else if (v === 'teams') await (S.teamId ? loadTeam(S.teamId) : loadTeams());
    else if (v === 'access') await loadAccess();
    else if (v === 'guardrails') await loadGuardrails();
    else if (v === 'database') await loadDatabase();
    else if (v === 'system') await loadSystem();
    else if (v === 'monitoring') await loadMonitoring();
    else if (v === 'feedback') await loadFeedback();
    else if (v === 'errors') await loadErrors();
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
// Right now (today's numbers and live checks), then the last 7, 30 or 90 days: cost, prompts, tokens, active people
// and sign-ups by day, compared with the same number of days before; who used the most, which models, and where
// answers came from. Numbers and emails only.
let ov = null;
const ovDays = () => S.ovDays || 30;
const OV = { active: '#9887ef', signups: '#d28e05' };   // the next hues in the model order, after cost, tokens and prompts
async function loadOverview() {
  const [o, h, al, t] = await Promise.all([api.admin('GET', '/overview'), api.admin('GET', '/health'), api.admin('GET', '/alerts').catch(() => null),
    api.admin('GET', '/overview/trends?days=' + ovDays())]);
  if (S.view !== 'overview') return;
  if (al) { S.alerts = al; paintAlerts(); }
  ov = { o, h, t, du: al && al.database };
  renderOverview();
}
// A small line under a number: the shape of the last days, no axes. The chart cards below have the values.
function spark(vals, color) {
  const W = 160, H = 40, n = vals.length, max = Math.max(...vals, 0);
  if (n < 2 || !max) return '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true"><path d="M0,' + (H - 2) + 'H' + W + '" stroke="' + color + '" stroke-opacity=".35" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>';
  const x = i => (i / (n - 1)) * W, y = v => H - 2 - (v / max) * (H - 6);
  const line = vals.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('');
  const id = 'sp' + (spark.n = (spark.n || 0) + 1);
  return '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="' + color + '" stop-opacity=".3"/><stop offset="1" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs>' +
    '<path d="' + line + 'L' + W + ',' + H + 'L0,' + H + 'Z" fill="url(#' + id + ')"/>' +
    '<path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>';
}
// Up or down against the same number of days before. Neutral colors: more use isn't good or bad by itself.
function delta(now, before, days, fmt) {
  const was = 'The ' + days + ' days before: ' + (fmt || fmtNum)(before || 0);
  if (!before) return now ? '<span class="delta up" title="' + esc(was) + '">' + ic('up') + 'New</span>' : '<span class="delta" title="' + esc(was) + '">No change</span>';
  const pct = Math.round((now - before) / before * 100);
  return '<span class="delta ' + (pct > 0 ? 'up' : pct < 0 ? 'down' : '') + '" title="' + esc(was) + '">' + (pct > 0 ? ic('up') : pct < 0 ? ic('down') : '') + Math.abs(pct) + '%</span>';
}
function renderOverview() {
  const { o, h, t, du } = ov, db = h.database, fc = h.forge_cloud, per = t.period, b = t.buckets, tot = t.totals, prev = t.previous;
  const days = per.days, when = 'in the last ' + days + ' days', tokens = tot.tokens_in + tot.tokens_out;
  const vs = '<span class="vs">vs the ' + days + ' days before</span>';
  const seg = [7, 30, 90].map(d => '<button data-days="' + d + '" class="' + (d === days ? 'on' : '') + '" aria-pressed="' + (d === days) + '">' + d + ' days</button>').join('');
  // Right now: today's numbers and the live checks, in one strip.
  const dbCell = du ? (du.percent != null
    ? '<a href="#database" class="' + (du.level === 'ok' ? '' : du.level === 'critical' ? 'txt-err' : 'txt-warn') + '">' + Math.round(du.percent) + '%</a>'
    : fmtBytes(du.size_bytes)) : '—';
  const now = [
    ['users', 'People', fmtNum(o.users.total), o.users.new_7d ? '<b>+' + o.users.new_7d + '</b> this week' : 'No one new this week'],
    ['activity', 'Active, last 24 h', fmtNum(o.users.active_24h), o.users.disabled ? o.users.disabled + ' turned off' : 'Signed in or used Forge'],
    ['chart', 'Prompts today', fmtNum(o.forge_cloud.prompts_today), fmtNum(o.answers_today_all_sources) + ' answers, all sources'],
    ['zap', 'Tokens today', fmtTokens(o.forge_cloud.tokens_today), fmtTokens(o.forge_cloud.tokens_month) + ' this month'],
    ['db', 'Database', dbCell, du && du.percent != null ? usageText(du) : 'Size of all data', du && du.percent != null ? '<div class="meter ' + (du.level === 'ok' ? '' : du.level === 'critical' ? 'err' : 'warn') + '"><i style="width:' + Math.min(100, Math.max(2, Math.round(du.percent))) + '%"></i></div>' : ''],
    ['key', 'Password requests', o.password_requests_open ? '<a href="#users" class="txt-warn">' + o.password_requests_open + '</a>' : '0', o.password_requests_open ? 'Waiting for you' : 'Nobody waiting']
  ];
  const live = (db.ok ? 'ok' : 'err');
  const nowHTML = '<div class="ov-now card"><div class="ov-now-head"><span class="pulse ' + live + '" aria-hidden="true"></span><b>Right now</b><span>' +
    (db.ok ? 'Everything is answering' : 'The database isn\'t answering') + ' · today, UTC</span></div><div class="ov-now-grid">' +
    now.map(c => '<div class="ov-cell"><div class="k">' + ic(c[0]) + esc(c[1]) + '</div><div class="v">' + c[2] + '</div><div class="s">' + c[3] + '</div>' + (c[4] || '') + '</div>').join('') + '</div></div>';
  // The four numbers beside the big chart, each with its shape over the period.
  const kpi = (label, value, sub, d, vals, color) => '<div class="stat vz kpi" style="--c:' + color + '"><div class="k"><i class="dot"></i>' + label + '</div>' +
    '<div class="kpi-row"><div class="v">' + value + '</div>' + d + '</div><div class="s">' + sub + '</div>' + spark(vals, color) + '</div>';
  const col = k => b.map(x => typeof k === 'function' ? k(x) : x[k]);
  const kpis = '<div class="ov-kpis">' +
    kpi('Prompts', fmtNum(tot.prompts), 'Forge Cloud · about ' + fmtNum(Math.round(tot.prompts / days)) + ' a day', delta(tot.prompts, prev.prompts, days), col('prompts'), VIZ.prompts) +
    kpi('Tokens', fmtTokens(tokens), 'in ' + fmtTokens(tot.tokens_in) + ' · out ' + fmtTokens(tot.tokens_out), delta(tokens, prev.tokens_in + prev.tokens_out, days, fmtTokens), col(x => x.tokens_in + x.tokens_out), VIZ.tokens) +
    kpi('Active people', fmtNum(tot.active), 'had at least one answer', delta(tot.active, prev.active, days), col('active'), OV.active) +
    kpi('New accounts', fmtNum(tot.signups), o.signup === 'open' ? 'Anyone can sign up' : 'Only you create accounts', delta(tot.signups, prev.signups, days), col('signups'), OV.signups) + '</div>';
  const hero = '<div class="ov-hero"><div class="card chart-card vz ov-main" style="--c:' + VIZ.cost + '"><div class="chart-head vz-head"><div><h2><i class="dot"></i>Estimated Forge Cloud cost <span class="unit">per day</span></h2>' +
    '<p>Everyone\'s Forge Cloud answers, at your estimated prices. Own keys and local models cost you nothing.</p></div></div>' +
    '<div class="ov-big"><b>' + fmtUsd(tot.cost) + '</b><span>' + delta(tot.cost, prev.cost, days, fmtUsd) + vs + '</span><em>' + esc(when) + ' · about ' + fmtUsd(tot.cost / days) + ' a day</em></div>' +
    '<div class="chart-box tall" data-chart="ov-cost"></div></div>' + kpis + '</div>';
  // Two charts: how much people asked, and how many people.
  const charts = usageCharts(b, false, when, [
    ['ov-prompts', 'Prompts', 'Forge Cloud answers. A long document counts once.', 'prompts', null, null, VIZ.prompts, fmtNum(tot.prompts)],
    ['ov-active', 'Active people', 'People with at least one answer that day, from any source.', 'active', null, null, OV.active, fmtNum(tot.active)]
  ]);
  // Who used the most, which models, and where answers came from.
  const maxP = Math.max(0, ...t.top_people.map(x => x.cost)), allCost = tot.cost;
  const people = '<div class="card"><div class="card-head"><div><h2>Who used the most</h2><p>Forge Cloud cost ' + esc(when) + '. Click someone for their page.</p></div><a class="btn sm" href="#users">All users</a></div>' +
    (t.top_people.length ? '<div class="ov-list">' + t.top_people.map((x, i) => '<a class="ov-item" href="#users/' + encodeURIComponent(x.id) + '">' +
      '<span class="ov-rank">' + (i + 1) + '</span><span class="ov-ava" aria-hidden="true">' + esc((x.email || '?').charAt(0).toUpperCase()) + '</span>' +
      '<span class="ov-who"><span class="ov-name">' + esc(x.email) + '</span><span class="ov-sub">' + plural(x.prompts, 'prompt') + ' · ' + fmtTokens(x.tokens_in + x.tokens_out) + ' tokens' + (x.own_answers ? ' · ' + fmtNum(x.own_answers) + ' own-key' : '') + '</span>' +
      '<span class="ov-bar"><i style="width:' + (maxP ? Math.max(2, Math.round(x.cost / maxP * 100)) : 0) + '%"></i></span></span>' +
      '<span class="ov-amt"><b>' + fmtUsd(x.cost) + '</b><em>' + (allCost ? Math.round(x.cost / allCost * 100) : 0) + '%</em></span></a>').join('') + '</div>'
      : '<div class="empty"><b>No one yet</b>Nobody used Forge Cloud ' + esc(when) + '.</div>') + '</div>';
  const mCost = t.models.reduce((a, m) => a + m.cost, 0), mMax = Math.max(0, ...t.models.map(m => m.cost));
  const models = '<div class="card"><div class="card-head"><div><h2>Models</h2><p>Forge Cloud models by estimated cost, ' + esc(when) + '.</p></div><a class="btn sm" href="#cloud">Manage</a></div>' +
    (t.models.length ? (mCost > 0 ? '<div class="split" role="img" aria-label="Estimated cost split by model; every value is in the list below">' + t.models.map((m, i) => m.cost > 0 ? '<i style="flex:' + m.cost + ' 1 0;background:' + modelHue(i) + '" title="' + esc(m.name + ': ' + fmtUsd(m.cost)) + '"></i>' : '').join('') + '</div>' : '') +
      '<div class="ov-list">' + t.models.slice(0, 6).map((m, i) => '<div class="ov-item" style="--c:' + modelHue(i) + '"><i class="mdot"></i><span class="ov-who"><span class="ov-name">' + esc(m.name) + '</span>' +
        '<span class="ov-sub">' + plural(m.prompts, 'prompt') + ' · ' + fmtTokens(m.tokens_in + m.tokens_out) + ' tokens</span><span class="ov-bar"><i style="width:' + (mMax ? Math.max(2, Math.round(m.cost / mMax * 100)) : 0) + '%"></i></span></span>' +
        '<span class="ov-amt"><b>' + fmtUsd(m.cost) + '</b><em>' + (mCost ? Math.round(m.cost / mCost * 100) : 0) + '%</em></span></div>').join('') + '</div>'
      : '<div class="empty"><b>No Forge Cloud use</b>Nothing ' + esc(when) + '.</div>') + '</div>';
  const src = [['Forge Cloud', t.sources.platform, VIZ.prompts, 'Your models; you pay'], ['Their own keys', t.sources.byok, VIZ.own, 'They pay their provider'], ['Test model', t.sources.mock, OV.signups, 'Practice answers, no AI']];
  const allSrc = src.reduce((a, x) => a + x[1], 0);
  const sources = '<div class="card ov-src"><div class="card-head"><div><h2>Where answers came from</h2><p>' + fmtNum(allSrc) + ' answers ' + esc(when) + '. Local models run on people\'s own computers and aren\'t counted.</p></div></div>' +
    (allSrc ? '<div class="split big" role="img" aria-label="Answers by source; every value is in the list below">' + src.map(x => x[1] ? '<i style="flex:' + x[1] + ' 1 0;background:' + x[2] + '" title="' + esc(x[0] + ': ' + fmtNum(x[1])) + '"></i>' : '').join('') + '</div>' : '') +
    '<div class="ov-list">' + src.map(x => '<div class="ov-item" style="--c:' + x[2] + '"><i class="mdot"></i><span class="ov-who"><span class="ov-name">' + x[0] + '</span><span class="ov-sub">' + x[3] + '</span></span>' +
      '<span class="ov-amt"><b>' + fmtNum(x[1]) + '</b><em>' + (allSrc ? Math.round(x[1] / allSrc * 100) : 0) + '%</em></span></div>').join('') + '</div></div>';
  // What's set up: the Forge Cloud models and the live checks.
  const setup = '<div class="grid two">' +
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
    '</dl></div></div>';
  view(head('Overview', 'How Forge is doing right now, and over the last ' + days + ' days. Days and times are UTC.',
    '<div class="seg" role="group" aria-label="Period">' + seg + '</div><button class="btn" id="ovCsv" data-menu aria-haspopup="menu">' + ic('download') + 'Download CSV</button><button class="btn" id="refresh">' + ic('refresh') + 'Refresh</button>') +
    nowHTML + hero + charts.html +
    '<div class="grid three ov-insights">' + people + models + sources + '</div>' + setup +
    numbersCard(b, false));
  drawChart($('[data-chart="ov-cost"]'), { kind: 'line', color: VIZ.cost, label: 'Estimated Forge Cloud cost per day', unit: '', points: b.map(x => ({ t: x.t, v: x.cost })), fmt: fmtUsd, xLabel: dayLabel, h: 230 });
  charts.draw();
  $('#refresh').addEventListener('click', e => busy(e.currentTarget, loadOverview));
  const csvBtn = $('#ovCsv'), ovPer = { kind: 'days', days: days };
  csvBtn.addEventListener('click', () => openMenu(csvBtn, [
    { icon: 'cal', label: 'Every day', run: () => downloadCSV(csvBtn, 'day', ovPer) },
    { icon: 'users', label: 'Every person', run: () => downloadCSV(csvBtn, 'person', ovPer) },
    { icon: 'team', label: 'Every team', run: () => downloadCSV(csvBtn, 'team', ovPer) }
  ]));
  $$('[data-days]').forEach(x => x.addEventListener('click', e => { S.ovDays = +x.dataset.days; busy(e.currentTarget, loadOverview); }));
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

  // The first model that is on (and has a key) is the primary; the rest that are on are fallbacks, in order.
  const live = models.filter(m => m.enabled && m.has_key);
  // Code mode can start with its own model; Agent mode keeps the primary.
  const keyOf = m => m.provider + ':' + m.model, codeKey = (S.settings || {}).code_model;
  const codeM = live.find(m => keyOf(m) === codeKey), forCode = codeM || live[0];
  const role = m => { const i = live.indexOf(m); return (m === codeM ? '<span class="chip ok">Code</span>' : '') + (i < 0 ? '' : i === 0 ? '<span class="chip accent">Primary</span>' : '<span class="chip">Fallback ' + i + '</span>'); };
  if (forCode && modelTier({ model: forCode.model, name: forCode.label }) === 'small') {
    const strong = live.find(m => modelTier({ model: m.model, name: m.label }) === 'large');
    banner += '<div class="banner warn">' + ic('alert') + '<span class="grow"><b>Code mode uses ' + esc(forCode.label || forCode.model) + ', a small model.</b> Apps it builds look basic and break more often. ' +
      (strong ? 'Use ' + esc(strong.label || strong.model) + ' for Code: ⋯ → <b>Use for Code mode</b>.' : 'Add a strong coding model for Code, for example Qwen3 Coder, GPT-OSS 120B, DeepSeek or Gemini Pro, then choose ⋯ → <b>Use for Code mode</b>.') +
      ' Agent mode can keep the cheaper model.</span></div>';
  }
  const modelRows = models.map((m, i) => '<div class="row ' + (m.enabled && m.has_key ? '' : 'off') + '" data-id="' + m.id + '">' +
    '<div class="updown"><button class="btn" data-move="-1" ' + (i === 0 ? 'disabled' : '') + ' aria-label="Move up">' + ic('up') + '</button>' +
    '<button class="btn" data-move="1" ' + (i === models.length - 1 ? 'disabled' : '') + ' aria-label="Move down">' + ic('down') + '</button></div>' +
    '<span class="num">' + (i + 1) + '</span>' +
    '<div class="grow"><div class="t">' + esc(m.label || m.model) + '</div><div class="sub mono">' + esc(m.model) + (m.max_output ? ' · up to ' + fmtNum(m.max_output) + ' output tokens' : '') + ' · ' + esc(priceText(m)) +
    (m.keys > 1 ? ' · ' + m.keys + ' keys' : '') + (m.rpm || m.rpd ? ' · ' + esc(keyLimitText(m)) : '') + '</div></div>' +
    (m.has_key ? '' : '<span class="chip err">No key</span>') + role(m) +
    '<span class="chip">' + esc(m.provider_name) + '</span>' +
    '<button class="switch" role="switch" aria-checked="' + m.enabled + '" data-toggle aria-label="Show in Forge Cloud"></button>' +
    '<button class="btn ghost icon" data-menu data-model-menu aria-label="More">' + ic('more') + '</button></div>').join('');

  const keyCards = saved.map(p => {
    const k = p.key, n = models.filter(m => m.provider === p.id).length, more = p.more_keys || [];
    // More keys of this provider: every model runs on each, and Forge Cloud shares the requests across them.
    const moreRows = more.map(x => '<div class="mk" data-k="' + esc(x.id) + '"><span class="mono">' + (x.last4 ? 'Key ••' + esc(x.last4) : 'Key') + '</span>' +
      (x.values.api_base ? '<span class="sub">' + esc(x.values.api_base) + '</span>' : '') + (STATUS_CHIP[x.status] || '') +
      '<span class="sub grow">' + esc(x.status_detail || '') + (x.checked_at ? (x.status_detail ? ' · ' : '') + 'checked ' + ago(x.checked_at).toLowerCase() : '') + '</span>' +
      '<button class="btn sm ghost" data-mk-test>' + ic('zap') + 'Test</button><button class="btn sm ghost icon" data-mk-remove aria-label="Remove this key">' + ic('trash') + '</button></div>').join('');
    return '<div class="keycard" data-p="' + esc(p.id) + '"><div class="logo">' + initials(p.name) + '</div>' +
      '<div class="grow"><div class="t">' + esc(p.name) + ' ' + (STATUS_CHIP[k.status] || '') + '</div>' +
      '<div class="sub">' + (k.last4 ? 'Key ••' + esc(k.last4) + ' · ' : '') + (k.values.api_base ? esc(k.values.api_base) + ' · ' : '') + plural(n, 'model') + ' in Forge Cloud' +
      (k.status_detail ? ' · ' + esc(k.status_detail) : '') + (k.checked_at ? ' · checked ' + ago(k.checked_at).toLowerCase() : '') +
      (more.length ? ' · ' + (more.length + 1) + ' keys share the requests' : '') + '</div></div>' +
      '<div class="acts"><button class="btn sm" data-test>' + ic('zap') + 'Test</button><button class="btn sm" data-pick>' + ic('plus') + 'Add models</button>' +
      '<button class="btn sm ghost" data-edit>' + ic('edit') + 'Edit</button><button class="btn sm ghost" data-remove aria-label="Remove key">' + ic('trash') + '</button></div>' +
      '<div class="more-keys">' + moreRows + '<button class="btn sm ghost add-key" data-more>' + ic('plus') + 'Add another key</button></div></div>';
  }).join('');

  view(head('Forge Cloud', 'The provider keys and models everyone uses through Forge Cloud. Keys are encrypted on the server; only their last four characters are shown.',
    '<button class="btn primary" id="addKey">' + ic('plus') + 'Add a provider key</button>') + banner +
    '<div class="card"><div class="card-head"><div><h2>Models in Forge Cloud</h2><p>The first model that is on is the <b>primary</b>: everyone starts with it, and the model menu shows it by name. If it is busy, Forge tries the <b>fallbacks</b> in order. Move a model to the top to make it the primary. ' +
    'Code mode can start with a stronger model of its own: ⋯ → <b>Use for Code mode</b>' + (codeM ? ' (now ' + esc(codeM.label || codeM.model) + ')' : '') + '.</p></div></div>' +
    (models.length ? '<div class="rows" id="models">' + modelRows + '</div>' : '<div class="empty"><b>No models yet</b>Add a provider key, then choose models from its list.</div>') + '</div>' +
    pricesCard() +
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
    const isCode = m === codeM;
    $('[data-model-menu]', row).addEventListener('click', e => openMenu(e.currentTarget, [
      isCode ? { icon: 'zap', label: 'Stop using for Code mode', run: () => saveSettings({ code_model: null }, 'Code mode uses the primary again') }
        : { icon: 'zap', label: 'Use for Code mode', run: () => {
          if (!m.enabled || !m.has_key) { toast('Turn this model on first', true); return; }
          return saveSettings({ code_model: keyOf(m) }, 'Code mode now starts with ' + (m.label || m.model));
        } },
      { icon: 'edit', label: 'Rename or set output limit', run: () => editModel(m) },
      { icon: 'sliders', label: 'Set estimated price', run: () => editPrice(m) },
      { icon: 'zap', label: 'Set limits per key', run: () => editKeyLimits(m) },
      '-',
      { icon: 'trash', label: 'Remove from Forge Cloud', danger: true, run: async () => {
        if (!await confirmBox('Remove ' + (m.label || m.model) + '?', 'People will no longer see it in Forge Cloud. You can add it again later.', 'Remove', true)) return;
        try { await api.admin('DELETE', '/models/' + m.id); toast('Removed'); await loadCloud(); } catch (err) { fail(err); }
      } }
    ]));
  });
  $('#savePrices').addEventListener('click', e => busy(e.currentTarget, () => {
    const pin = $('#pin').value.trim(), pout = $('#pout').value.trim();
    if (pin === '' || pout === '' || Number(pin) < 0 || Number(pout) < 0) { toast('Enter both prices (0 or more)', true); return; }
    return saveSettings({ price_in: Number(pin), price_out: Number(pout) }, 'Prices saved');
  }));
  $$('.keycard').forEach(card => {
    const p = cloud.providers.find(x => x.id === card.dataset.p);
    $('[data-test]', card).addEventListener('click', e => busy(e.currentTarget, () => testKey(p)));
    $('[data-pick]', card).addEventListener('click', () => pickModels(p));
    $('[data-edit]', card).addEventListener('click', () => keyForm(p));
    $('[data-more]', card).addEventListener('click', () => moreKeyForm(p));
    $$('.mk', card).forEach(row => {
      const x = (p.more_keys || []).find(k => k.id === row.dataset.k);
      $('[data-mk-test]', row).addEventListener('click', e => busy(e.currentTarget, () => testMoreKey(p, x)));
      $('[data-mk-remove]', row).addEventListener('click', async () => {
        if (!await confirmBox('Remove key ' + (x.last4 ? '••' + x.last4 : '') + '?', 'Forge Cloud stops using it. The other ' + p.name + ' keys and the models stay.', 'Remove key', true)) return;
        try { await api.admin('DELETE', '/keys/' + encodeURIComponent(p.id) + '/more/' + encodeURIComponent(x.id)); toast('Key removed'); await loadCloud(); } catch (err) { fail(err); }
      });
    });
    $('[data-remove]', card).addEventListener('click', async () => {
      const n = cloud.models.filter(m => m.provider === p.id).length, more = (p.more_keys || []).length;
      if (!await confirmBox('Remove the ' + p.name + ' key' + (more ? 's' : '') + '?', (more ? 'All ' + (more + 1) + ' keys are' : 'The key is') + ' deleted from the server' +
        (n ? ', and its ' + n + ' model' + (n === 1 ? '' : 's') + ' leave Forge Cloud.' : '.'), 'Remove key' + (more ? 's' : ''), true)) return;
      try { await api.admin('DELETE', '/keys/' + encodeURIComponent(p.id)); toast('Key removed'); await loadCloud(); } catch (err) { fail(err); }
    });
  });
}
// Another key for a provider that already has one: same fields, its own quota at the provider.
function moreKeyForm(p) {
  const fields = p.fields.map(f => {
    const same = !f.secret && p.key && p.key.values[f.name];   // e.g. the server address: usually the same
    return '<div class="field"><label for="g_' + f.name + '">' + esc(f.label) + (f.required ? '' : ' <span class="muted">(optional)</span>') + '</label>' +
      '<input class="input' + (f.secret ? ' mono' : '') + '" id="g_' + f.name + '" name="' + esc(f.name) + '" type="' + (f.secret ? 'password' : 'text') + '" autocomplete="off" spellcheck="false" ' +
      'placeholder="' + esc(f.placeholder || '') + '" value="' + esc(same || '') + '"></div>';
  }).join('');
  modal({
    title: 'Add another ' + p.name + ' key',
    sub: 'Forge Cloud spreads requests across all of a provider\'s keys, so more people can use it at once. A key that fails or reaches its limit is skipped until it works again; nobody has to wait for it.',
    body: '<div class="banner warn" style="margin:0 0 14px">' + ic('alert') + '<span class="grow">Only combine keys you are allowed to. Many providers\' terms don\'t allow several free accounts used to get around their limits. Paid keys, or one key per project of your organisation, are fine.</span></div>' +
      '<form id="gf" autocomplete="off">' + fields + '</form>',
    foot: '<span class="grow">The key is encrypted on the server and tested right away.</span><button class="btn" data-close>Cancel</button><button class="btn primary" id="gs">Add and test</button>',
    onMount: (el, close) => {
      const submit = () => busy($('#gs', el), async () => {
        const values = {};
        $$('#gf input', el).forEach(i => { values[i.name] = i.value.trim(); });
        try {
          const k = await api.admin('POST', '/keys/' + encodeURIComponent(p.id) + '/more', { values: values });
          close();
          toast('Key added');
          await testMoreKey(p, k);
        } catch (e) { fail(e); }
      });
      $('#gs', el).addEventListener('click', submit);
      $('#gf', el).addEventListener('submit', e => { e.preventDefault(); submit(); });
    }
  });
}
async function testMoreKey(p, k) {
  try {
    const r = await api.admin('POST', '/keys/' + encodeURIComponent(p.id) + '/more/' + encodeURIComponent(k.id) + '/test');
    toast(r.status === 'ok' ? r.status_detail : 'Test failed: ' + r.status_detail, r.status !== 'ok');
  } catch (e) { fail(e); }
  await loadCloud();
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
    body: keyHelpHTML(p, { open: !k, esc, icon: ic }) + '<form id="kf" autocomplete="off">' + fields + '</form>',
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
// Estimated prices, in US dollars per million tokens: a model's own, or the default.
function priceText(m) {
  const a = S.settings || {}, own = m.price_in != null || m.price_out != null;
  const pi = m.price_in != null ? m.price_in : a.price_in, po = m.price_out != null ? m.price_out : a.price_out;
  if (pi == null || po == null) return '';
  return fmtPrice(pi) + ' in · ' + fmtPrice(po) + ' out per 1M tokens' + (own ? '' : ' (default)');
}
function pricesCard() {
  const a = S.settings || {};
  return '<div class="card"><div class="card-head"><div><h2>Estimated prices</h2><p>Forge estimates what Forge Cloud costs you: tokens times these prices, in US dollars per million tokens. ' +
    'Models without their own price use these (set one with <b>⋯ → Set estimated price</b>). The estimate shows on the Users page, and the daily cost limit under Limits and access uses it.</p></div></div>' +
    '<div class="grid two" style="gap:14px"><div class="field"><label for="pin">Input tokens, $ per 1M</label><input class="input" id="pin" type="number" min="0" step="0.01" value="' + (a.price_in != null ? a.price_in : '') + '"></div>' +
    '<div class="field"><label for="pout">Output tokens, $ per 1M</label><input class="input" id="pout" type="number" min="0" step="0.01" value="' + (a.price_out != null ? a.price_out : '') + '"></div></div>' +
    '<div class="form-foot"><span class="grow">Free models really cost nothing; this is a price you choose so usage is easy to compare.</span><button class="btn primary" id="savePrices">Save prices</button></div></div>';
}
function editPrice(m) {
  const a = S.settings || {};
  modal({
    title: 'Estimated price for ' + (m.label || m.model), sub: 'US dollars per million tokens. Leave a box empty to use the default price (' + fmtPrice(a.price_in || 0) + ' in, ' + fmtPrice(a.price_out || 0) + ' out).',
    body: '<div class="grid two" style="gap:14px"><div class="field"><label for="mpi">Input tokens, $ per 1M</label><input class="input" id="mpi" type="number" min="0" step="0.01" placeholder="Default: ' + fmtPrice(a.price_in || 0) + '" value="' + (m.price_in != null ? m.price_in : '') + '"></div>' +
      '<div class="field"><label for="mpo">Output tokens, $ per 1M</label><input class="input" id="mpo" type="number" min="0" step="0.01" placeholder="Default: ' + fmtPrice(a.price_out || 0) + '" value="' + (m.price_out != null ? m.price_out : '') + '"></div></div>',
    foot: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="mps">Save</button>',
    onMount: (el, close) => $('#mps', el).addEventListener('click', e => busy(e.currentTarget, async () => {
      const v = id => { const x = $(id, el).value.trim(); return x === '' ? null : Number(x); };
      try { await api.admin('PATCH', '/models/' + m.id, { price_in: v('#mpi'), price_out: v('#mpo') }); close(); toast('Price saved'); await loadCloud(); } catch (err) { fail(err); }
    }))
  });
}
// The provider's limits for each key (free tiers have them), so Forge Cloud moves on before the provider refuses.
function keyLimitText(m) {
  const parts = [];
  if (m.rpm) parts.push(fmtNum(m.rpm) + ' a minute');
  if (m.rpd) parts.push(fmtNum(m.rpd) + ' a day');
  return parts.length ? 'at most ' + parts.join(', ') + ' per key' : '';
}
function editKeyLimits(m) {
  const n = m.keys || 1;
  modal({
    title: 'Limits for ' + (m.label || m.model),
    sub: 'The provider\'s request limits for one key, if it has them (free tiers do; its rate limits page lists them). Forge Cloud sends each key at most this many requests, then uses ' +
      (n > 1 ? 'the model\'s other keys and then ' : '') + 'the next model, instead of waiting for the provider to refuse. Leave a box empty for no limit.',
    body: '<div class="grid two" style="gap:14px"><div class="field"><label for="lrpm">Requests per minute, per key</label><input class="input" id="lrpm" type="number" min="1" step="1" placeholder="No limit" value="' + (m.rpm || '') + '"></div>' +
      '<div class="field"><label for="lrpd">Requests per day, per key</label><input class="input" id="lrpd" type="number" min="1" step="1" placeholder="No limit" value="' + (m.rpd || '') + '"><span class="hint">Days are counted in UTC.</span></div></div>' +
      (n > 1 ? '<p class="muted" style="margin:6px 0 0">This model has ' + n + ' keys, so Forge Cloud shares its requests across them' + (m.rpm ? ': ' + fmtNum(m.rpm * n) + ' a minute in all.' : '.') + '</p>' : ''),
    foot: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="lsv">Save</button>',
    onMount: (el, close) => $('#lsv', el).addEventListener('click', e => busy(e.currentTarget, async () => {
      const v = id => { const x = $(id, el).value.trim(); return x === '' ? null : Math.max(1, Math.round(Number(x))); };
      try { await api.admin('PATCH', '/models/' + m.id, { rpm: v('#lrpm'), rpd: v('#lrpd') }); close(); toast('Limits saved'); await loadCloud(); } catch (err) { fail(err); }
    }))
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

// The server page: each model key's requests this minute and today, when a model has more keys or limits.
function keysHealth(keys) {
  const shown = keys.filter(k => k.keys > 1 || k.rpm || k.rpd);
  if (!shown.length) return '';
  const of = (n, lim) => fmtNum(n) + (lim ? ' <span class="muted">of ' + fmtNum(lim) + '</span>' : '');
  return '<div class="keys-health"><div class="kh-t">Requests per key</div><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>Model and key</th><th class="r">This minute</th><th class="r">Today</th></tr></thead><tbody>' +
    shown.map(k => '<tr><td>' + esc(k.model) + '<div class="sub mono">' + esc(k.key) + (k.resting ? ' <span class="chip warn" title="Until ' + esc(when(k.resting.until)) + '">resting</span>' : '') + '</div></td>' +
      '<td class="r">' + of(k.minute, k.rpm) + '</td><td class="r">' + of(k.today, k.rpd) + '</td></tr>').join('') + '</tbody></table></div></div>';
}

// ---------------------------------------------------------------- users
const LIMIT_FIELDS = [
  ['limit_prompts_day', 'Prompts per day', 'Forge Cloud answers each day (UTC)'],
  ['limit_tokens_day', 'Tokens per day', 'Input and output tokens each day'],
  ['limit_tokens_month', 'Tokens per month', 'Resets on the 1st (UTC)'],
  ['limit_streams', 'Answers at once', 'Answers running at the same time'],
  ['limit_cost_day', 'Cost per day ($)', 'Estimated Forge Cloud cost each day (UTC). People are warned at 80%; Forge Cloud stops for them at 97%.']
];
const isCost = f => f[0] === 'limit_cost_day';
const limitVal = (f, v) => isCost(f) ? fmtUsd(v) : fmtNum(v);
const stepOf = f => isCost(f) ? '0.01' : '1';
async function loadUsers() {
  const u = S.users;
  const qs = '?q=' + encodeURIComponent(u.q) + '&show=' + u.show + '&sort=' + u.sort + '&offset=' + u.offset + '&limit=50';
  const [data, reqs] = await Promise.all([api.admin('GET', '/users' + qs), api.admin('GET', '/password-requests').catch(() => null)]);
  u.data = data;
  u.requests = reqs;
  if (reqs && S.alerts && S.alerts.password_requests_open !== reqs.open) { S.alerts.password_requests_open = reqs.open; paintAlerts(); }
  if (S.view === 'users' && !S.userId) renderUsers();
}
function limitText(user, defaults) {
  const custom = LIMIT_FIELDS.filter(f => user.limits[f[0]] != null);
  return custom.length ? '<span class="chip accent" title="' + esc(custom.map(f => f[1] + ': ' + limitVal(f, user.limits[f[0]])).join('\n')) + '">Custom</span>' : '<span class="muted">Default</span>';
}
function renderUsers() {
  const u = S.users, d = u.data;
  const pl = id => { const x = d.items.find(i => i.id === id); return x; };
  const rows = d.items.map(x => {
    const lim = x.limits.limit_prompts_day != null ? x.limits.limit_prompts_day : d.defaults.limit_prompts_day;
    const cl = x.limits.limit_cost_day != null ? x.limits.limit_cost_day : d.defaults.limit_cost_day;
    const pct = cl ? x.usage.cost_day / cl : 0;
    return '<tr data-id="' + x.id + '"><td><div class="email"><a class="ulink" href="#users/' + x.id + '" title="Usage and estimated cost">' + esc(x.email) + '</a>' + (x.id === S.me.id ? ' <span class="chip">You</span>' : '') + '</div></td>' +
      '<td>' + (x.role === 'admin' ? '<span class="chip accent">' + ic('shield') + 'Admin</span>' : '<span class="muted">User</span>') + '</td>' +
      '<td>' + (x.disabled ? '<span class="chip err"><span class="dot"></span>Turned off</span>' : '<span class="chip ok"><span class="dot"></span>Active</span>') +
      (x.must_change_password ? ' <span class="chip warn" title="They signed in with a temporary password, or will: Forge asks them for a new one.">Temporary password</span>' : '') + '</td>' +
      '<td class="muted">' + ago(x.last_seen_at) + '</td>' +
      '<td class="muted">' + ago(x.created_at) + '</td>' +
      '<td class="r">' + fmtNum(x.usage.prompts_day) + '<span class="muted"> / ' + (lim == null ? '∞' : fmtNum(lim)) + '</span></td>' +
      '<td class="r">' + fmtTokens(x.usage.tokens_day) + '</td>' +
      '<td class="r' + (cl && pct >= 0.97 ? ' txt-err' : cl && pct >= 0.8 ? ' txt-warn' : '') + '"' + (cl ? ' title="' + Math.round(pct * 100) + '% of the daily cost limit"' : '') + '>' + fmtUsd(x.usage.cost_day) + (cl != null ? '<span class="muted"> / ' + fmtUsd(cl) + '</span>' : '') + '</td>' +
      '<td class="r">' + fmtTokens(x.usage.tokens_month) + '</td>' +
      '<td>' + limitText(x, d.defaults) + '</td>' +
      '<td class="r"><button class="btn ghost icon" data-menu aria-label="Actions for ' + esc(x.email) + '">' + ic('more') + '</button></td></tr>';
  }).join('');
  const filters = [['all', 'All'], ['active', 'Active today'], ['admins', 'Admins'], ['disabled', 'Turned off']];
  view(head('Users', 'Everyone with a Forge account. Usage shows Forge Cloud only: answers from people\'s own keys and local models cost you nothing. Cost is an estimate from your prices. Click an email for that person\'s history and charts.',
    '<button class="btn primary" id="addUser">' + ic('plus') + 'Add a user</button>') +
    requestsCard(u.requests) +
    '<div class="card"><div class="toolbar"><div class="search">' + ic('search') + '<input class="input" id="uq" placeholder="Search by email" value="' + esc(u.q) + '"></div>' +
    '<div class="seg" role="tablist">' + filters.map(f => '<button data-show="' + f[0] + '" class="' + (u.show === f[0] ? 'on' : '') + '">' + f[1] + '</button>').join('') + '</div>' +
    '<select class="select" id="usort" style="width:auto;height:36px"><option value="created">Newest first</option><option value="last_seen">Recently active</option><option value="email">Email A–Z</option></select></div>' +
    (d.items.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Last active</th><th>Joined</th><th class="r">Prompts today' + todayTag() + '</th><th class="r">Tokens today' + todayTag() + '</th><th class="r">Cost today' + todayTag() + '</th><th class="r">Tokens this month' + '<span class="th-date">' + esc(monthName(todayUTC().slice(0, 7))) + '</span></th><th>Limits</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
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
  const items = [{ icon: 'chart', label: 'Usage and cost', run: () => { location.hash = '#users/' + x.id; } },
    { icon: 'sliders', label: 'Set limits', run: () => editLimits(x) }];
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
// ---------------------------------------------------------------- teams (#teams, #teams/<id>)
// Teams people made themselves. Numbers only: who is in each one and the Forge Cloud prompts and estimated cost of
// work on the team's chats and projects. Never titles, messages or files.
const TEAM_ROLE = { admin: 'Admin', edit: 'Can edit', view: 'Can view' };
let teamsData = null, teamData = null;
async function loadTeams() {
  const d = await api.admin('GET', '/teams');
  if (S.view !== 'teams' || S.teamId) return;
  teamsData = d; renderTeams();
}
function renderTeams() {
  const d = teamsData, t = d.total;
  const stat = (k, v, s2) => '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s2 + '</div></div>';
  view(head('Teams', 'Teams people made to work together, such as a class or a small business. Its admin invites people; chats and projects are private until their owner shares them with a team. ' +
    'Prompts and cost count Forge Cloud answers on the team\'s shared work, whoever sent them. Numbers only: you never see titles, messages or files.',
    '<button class="btn" id="refresh">' + ic('refresh') + 'Refresh</button>') +
    '<div class="stats">' +
    stat('Teams', fmtNum(d.teams.length), d.teams.length ? plural(t.members, 'membership') : 'None yet') +
    stat('Shared with teams', fmtNum(t.items), 'chats and projects') +
    stat('Prompts today', fmtNum(t.prompts_day), 'Forge Cloud, on team work') +
    stat('Cost today', fmtUsd(t.cost_day), 'estimated') +
    stat('Cost this month', fmtUsd(t.cost_month), fmtNum(t.prompts_month) + ' prompts') + '</div>' +
    '<div class="card">' + (d.teams.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Team</th><th>Made by</th><th>Created</th><th class="r">People</th><th class="r">Shared</th>' +
      '<th class="r">Prompts today</th><th class="r">Cost today</th><th class="r">Daily limit</th><th class="r">Prompts this month</th><th class="r">Cost this month</th></tr></thead><tbody>' +
      d.teams.map(x => '<tr><td><a class="ulink" href="#teams/' + x.id + '">' + esc(x.name) + '</a></td><td>' + (x.creator ? esc(x.creator) : '<span class="hint">Account deleted</span>') + '</td>' +
        '<td>' + esc(agoText(x.created_at)) + '</td><td class="r">' + fmtNum(x.members) + '</td><td class="r">' + fmtNum(x.items) + '</td>' +
        '<td class="r">' + fmtNum(x.prompts_day) + '</td><td class="r">' + fmtUsd(x.cost_day) + '</td>' +
        '<td class="r">' + (x.limit_cost_day == null ? '<span class="hint">None</span>' : teamLimitChip(x.cost_day, x.limit_cost_day)) + '</td>' +
        '<td class="r">' + fmtNum(x.prompts_month) + '</td><td class="r">' + fmtUsd(x.cost_month) + '</td></tr>').join('') +
      '</tbody></table></div>' : '<div class="empty"><b>No teams yet</b>People create a team in the app (Teams, in the sidebar) and invite others with a link.</div>') + '</div>');
  $('#refresh').addEventListener('click', e => busy(e.currentTarget, loadTeams));
}
// A team's daily Forge Cloud cost limit (on its shared work): today's use of it, as a chip in the list and a
// banner on the team page. Warned at 80%, stopped at 97%, like a person's limit.
function teamLimitChip(used, limit) {
  const pct = limit ? used / limit : 1, cls = pct >= 0.97 ? 'err' : pct >= 0.8 ? 'warn' : '';
  return '<span class="chip ' + cls + '" title="' + fmtUsd(used) + ' of ' + fmtUsd(limit) + ' used today">' + fmtUsd(limit) + ' · ' + Math.min(999, Math.round(pct * 100)) + '%</span>';
}
function teamLimitBanner(l) {
  if (!l || l.cost_day == null) return '';
  const pct = l.cost_day ? l.used_today / l.cost_day : 1, stop = pct >= (l.stop_at || 0.97), warn = pct >= (l.warn_at || 0.8);
  return '<div class="banner ' + (stop ? 'err' : warn ? 'warn' : 'info') + ' tl-banner">' + ic(stop || warn ? 'alert' : 'sliders') + '<div class="grow">' +
    '<b>' + (stop ? 'Forge Cloud has stopped on this team\'s work until midnight UTC' : 'Daily limit: ' + fmtUsd(l.cost_day) + ' of Forge Cloud on this team\'s shared work') + '</b>' +
    '<span>' + fmtUsd(l.used_today) + ' used today (' + Math.round(pct * 100) + '%). ' + (stop ? 'People in the team can still use their own chats, their own keys or Local.' : 'People in the team are warned at ' + Math.round((l.warn_at || 0.8) * 100) + '%, and Forge Cloud stops on the team\'s chats and projects at ' + Math.round((l.stop_at || 0.97) * 100) + '%.') + '</span></div>' +
    '<div class="tl-meter" aria-hidden="true"><i style="width:' + Math.min(100, Math.round(pct * 100)) + '%"></i></div></div>';
}
function editTeamLimit(x) {
  const cur = x.limit && x.limit.cost_day != null ? x.limit.cost_day : '';
  modal({
    title: 'Daily limit for ' + x.name,
    sub: 'The most Forge Cloud this team\'s shared chats and projects can use in a day (UTC), at your estimated prices. Everyone\'s own chats keep their own limits.',
    body: '<div class="field"><label for="tlCost">Cost per day ($)</label><input class="input" id="tlCost" type="number" min="0" step="0.01" value="' + cur + '" placeholder="No limit">' +
      '<span class="hint">Leave it empty for no limit. People in the team are warned at 80%; Forge Cloud stops on the team\'s work at 97% and starts again at midnight UTC. ' +
      'They can keep going with their own keys or Local.</span></div>' +
      (x.limit ? '<p class="hint" style="margin:4px 0 0">Used today: ' + fmtUsd(x.limit.used_today) + '.</p>' : ''),
    foot: (cur !== '' ? '<button class="btn ghost" id="tlClear">Remove the limit</button>' : '') + '<span class="grow"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="tlSave">Save limit</button>',
    onMount: (el, close) => {
      const save = v => busy($('#tlSave', el), async () => {
        try { await api.admin('PATCH', '/teams/' + x.id, { limit_cost_day: v }); close(); toast(v == null ? 'Limit removed' : 'Limit saved'); await loadTeam(x.id); } catch (e) { fail(e); }
      });
      const input = $('#tlCost', el);
      input.focus();
      input.addEventListener('keydown', e => { if (e.key === 'Enter') $('#tlSave', el).click(); });
      $('#tlSave', el).addEventListener('click', () => { const v = input.value.trim(); save(v === '' ? null : Number(v)); });
      if ($('#tlClear', el)) $('#tlClear', el).addEventListener('click', () => save(null));
    }
  });
}
// One team, laid out like a person's page: the period, four numbers and charts, who did what, the models and keys.
const tdPer = () => S.tdPer || (S.tdPer = { kind: 'days', days: 30 });
async function loadTeam(id) {
  let d;
  try { d = await api.admin('GET', '/teams/' + encodeURIComponent(id) + '/usage?' + periodQuery(tdPer())); }
  catch (e) { if (e.status === 404) { location.hash = '#teams'; return; } throw e; }
  if (S.view !== 'teams' || S.teamId !== id) return;
  teamData = d; renderTeam();
}
function renderTeam() {
  closePicker();
  const d = teamData, x = d.team, per = d.period, b = d.buckets, tot = d.totals;
  const hourly = per.unit === 'hour', nDays = hourly ? 1 : b.length, when = periodPhrase(per);
  const tokens = tot.tokens_in + tot.tokens_out, inOut = 'in ' + fmtTokens(tot.tokens_in) + ' · out ' + fmtTokens(tot.tokens_out);
  const perDay = (v, f, alt) => nDays > 1 ? 'about ' + f(v / nDays) + ' a day' : alt;
  const shared = x.shared.projects + x.shared.chats;
  const charts = usageCharts(b, hourly, when, [
    ['cost', 'Estimated cost', 'Forge Cloud on the team\'s shared work, at your estimated prices.', 'cost', fmtUsd, null, VIZ.cost, fmtUsd(tot.cost)],
    ['tokens', 'Tokens', 'Forge Cloud input and output tokens' + (hourly ? ', by hour (UTC).' : '.'), p => p.tokens_in + p.tokens_out, null, null, VIZ.tokens, fmtTokens(tokens)],
    ['prompts', 'Prompts', 'Forge Cloud answers, whoever in the team sent them.', 'prompts', null, null, VIZ.prompts, fmtNum(tot.prompts)],
    ['own', 'Answers with their own keys', 'They pay their provider, so these cost you nothing.', 'own_answers', null, null, VIZ.own, fmtNum(tot.own_answers)]
  ]);
  // Each person's share of the period, and anyone who has since left as one row.
  const people = d.members.slice(), maxCost = Math.max(0, ...people.map(m => m.cost), d.former ? d.former.cost : 0);
  const costCell = v => '<td><div class="share"><span><i style="width:' + (maxCost ? Math.max(v ? 2 : 0, Math.round(v / maxCost * 100)) : 0) + '%"></i></span><b>' + fmtUsd(v) + '</b><em>' + (tot.cost ? Math.round(v / tot.cost * 100) : 0) + '%</em></div></td>';
  const nums = m => '<td class="r">' + fmtNum(m.prompts) + '</td><td class="r">' + fmtTokens(m.tokens_in + m.tokens_out) + '</td>' + costCell(m.cost) + '<td class="r">' + fmtNum(m.own_answers) + '</td>';
  view('<a class="back-link" href="#teams">' + ic('back') + 'All teams</a>' +
    '<div class="page-head ud-head"><div class="ud-ava team" aria-hidden="true">' + esc((x.name.trim()[0] || '?').toUpperCase()) + '</div><div class="grow"><h1>' + esc(x.name) + '</h1>' +
      '<div class="ud-meta"><span class="chip accent">' + (x.people === 1 ? '1 person' : fmtNum(x.people) + ' people') + '</span><span class="chip">' + plural(shared, 'shared item') + '</span>' +
      '<span>Made by ' + (x.creator ? esc(x.creator) : 'an account that was deleted') + '</span><span>Created ' + esc(agoText(x.created_at)) + '</span></div></div>' +
      '<div class="actions"><button class="btn" id="tdCsv" data-menu aria-haspopup="menu">' + ic('download') + 'Download CSV</button><button class="btn" id="tdLimit">' + ic('sliders') + 'Daily limit</button><button class="btn danger" id="delTeam">' + ic('trash') + 'Delete team</button></div></div>' +
    teamLimitBanner(x.limit) +
    periodBar(per) +
    '<div class="stats">' +
    vzStat('Estimated cost', fmtUsd(tot.cost), perDay(tot.cost, fmtUsd, 'Forge Cloud, on team work'), VIZ.cost) +
    vzStat('Prompts', fmtNum(tot.prompts), perDay(tot.prompts, v => fmtNum(Math.round(v)), 'Forge Cloud answers'), VIZ.prompts) +
    vzStat('Tokens', fmtTokens(tokens), inOut, VIZ.tokens) +
    vzStat('Own-key answers', fmtNum(tot.own_answers), fmtTokens(tot.own_tokens) + ' tokens · no cost to you', VIZ.own) + '</div>' +
    charts.html +
    '<div class="card"><div class="card-head"><div><h2>People</h2><p>What each person did on the team\'s shared work ' + esc(when) + '. Their own private work isn\'t counted here. ' +
      'Shared with the team: ' + plural(x.shared.projects, 'project') + ' and ' + plural(x.shared.chats, 'chat') + '.</p></div></div>' +
    '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Person</th><th>Role</th><th>Joined</th><th class="r">Prompts</th><th class="r">Tokens</th><th>Estimated cost</th><th class="r">Own-key answers</th></tr></thead><tbody>' +
    people.map(m => '<tr><td><a class="ulink" href="#users/' + encodeURIComponent(m.id) + '">' + esc(m.email) + '</a></td><td>' + (m.role === 'admin' ? '<span class="chip accent">Admin</span>' : esc(TEAM_ROLE[m.role] || m.role)) + '</td>' +
      '<td>' + esc(agoText(m.joined_at)) + '</td>' + nums(m) + '</tr>').join('') +
    (d.former ? '<tr class="muted-row"><td colspan="3"><span class="hint">People who have left the team</span></td>' + nums(d.former) + '</tr>' : '') +
    '</tbody></table></div></div>' +
    modelsCard(d.models, 'Forge Cloud models the team used', when) +
    ownKeysCard(d.own_keys, 'Their own keys', 'Answers on the team\'s work with keys people added under My keys, ' + when + '. They pay their provider; it costs you nothing.', 'Nobody in the team used their own keys ' + when + '.') +
    numbersCard(b, hourly));
  charts.draw();
  wirePeriod(per, new Date(x.created_at || per.start).toISOString().slice(0, 10), p => { S.tdPer = p; }, () => loadTeam(x.id));
  $('#tdLimit').addEventListener('click', () => editTeamLimit(x));
  const tdCsv = $('#tdCsv'), tq = '&team_id=' + encodeURIComponent(x.id);
  tdCsv.addEventListener('click', () => openMenu(tdCsv, [
    { icon: 'cal', label: 'Every ' + (hourly ? 'hour' : 'day'), run: () => downloadCSV(tdCsv, 'day', tdPer(), tq, slug(x.name)) },
    { icon: 'users', label: 'Each person', run: () => downloadCSV(tdCsv, 'person', tdPer(), tq, slug(x.name)) }
  ]));
  $('#delTeam').addEventListener('click', () => confirmBox('Delete ' + x.name + '?',
    'Its ' + x.people + (x.people === 1 ? ' person loses' : ' people lose') + ' access to what was shared with it. Everyone\'s chats and projects stay with their owners. This can\'t be undone.',
    async () => { await api.admin('DELETE', '/teams/' + encodeURIComponent(x.id)); toast('Team deleted'); location.hash = '#teams'; }, true));
}

// ---------------------------------------------------------------- one person's usage and estimated cost (#users/<id>)
let ud = null;
// The time the page shows, kept while you move between people: a day (by hour), a month, or the last N days.
const udPer = () => S.udPer || (S.udPer = { kind: 'days', days: 30 });
const periodQuery = p => p.kind === 'day' ? 'period=day' + (p.date ? '&date=' + p.date : '') : p.kind === 'month' ? 'period=month' + (p.month ? '&month=' + p.month : '') : 'days=' + p.days;
async function loadUserDetail(id) {
  const d = await api.admin('GET', '/users/' + encodeURIComponent(id) + '/usage?' + periodQuery(udPer()));
  if (S.view !== 'users' || S.userId !== id) return;
  ud = d;
  renderUserDetail();
}
// Chart colors, checked on the dark cards (3:1 contrast or more) and for color-blind separation:
// cost, tokens and prompts tell apart from each other for every kind of color vision.
const VIZ = { cost: '#e76624', tokens: '#338ced', prompts: '#00a888', own: '#9a9184' };
// Models, in a fixed order (the first model always gets blue); past eight, the rest share a gray.
const MODEL_HUES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const modelHue = i => i < MODEL_HUES.length ? MODEL_HUES[i] : '#6f685f';
// Dates are UTC, like the server's days.
const utcOf = s => new Date(s.length === 7 ? s + '-01T00:00:00Z' : s.length === 10 ? s + 'T00:00:00Z' : s);
const dayLabel = d => utcOf(d).toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' });
const longDay = d => utcOf(d).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthName = m => utcOf(m).toLocaleDateString([], { month: 'long', year: 'numeric', timeZone: 'UTC' });
const hourLabel = t => String(t).slice(11, 16);
const addDays = (d, n) => new Date(utcOf(d).getTime() + n * 864e5).toISOString().slice(0, 10);
const addMonths = (m, n) => { const x = utcOf(m); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 7); };
const todayUTC = () => new Date().toISOString().slice(0, 10);
// "Today · Fri, 11 Dec 2026", "December 2026 · so far", "Last 30 days"; and the same as a phrase in a sentence.
function periodName(p) {
  if (p.kind === 'day') return (p.date === p.today ? 'Today · ' : p.date === addDays(p.today, -1) ? 'Yesterday · ' : '') + longDay(p.date);
  if (p.kind === 'month') return monthName(p.month) + (p.current ? ' · so far' : '');
  return 'Last ' + p.days + ' days';
}
function periodPhrase(p) {
  if (p.kind === 'day') return 'on ' + dayLabel(p.date) + (p.date === p.today ? ' (today)' : '');
  if (p.kind === 'month') return 'in ' + monthName(p.month);
  return 'in the last ' + p.days + ' days';
}
// A calendar under the date: any day (Day view, a month of days) or any month (Month view, a year of months),
// from the day the person joined up to today. Arrows move the calendar; Esc or a click outside closes it.
let pickerClose = null;
function closePicker() { if (pickerClose) pickerClose(); }
function openPicker(anchor, per, joined, pick) {
  closePicker();
  const isDay = per.kind === 'day', min = joined > per.today ? per.today : joined;
  const pop = document.createElement('div');
  pop.className = 'cal-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', isDay ? 'Pick a day' : 'Pick a month');
  document.body.appendChild(pop);
  let at = isDay ? per.date.slice(0, 7) : per.month.slice(0, 4);   // the month (days) or year (months) on show
  const draw = () => {
    let head, body, prevOk, nextOk, foot;
    if (isDay) {
      const first = utcOf(at), lead = (first.getUTCDay() + 6) % 7;   // weeks start on Monday
      const n = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
      let cells = '';
      for (let i = 0; i < lead; i++) cells += '<span></span>';
      for (let k = 1; k <= n; k++) {
        const iso = at + '-' + String(k).padStart(2, '0'), off = iso > per.today || iso < min;
        cells += '<button data-v="' + iso + '" class="' + (iso === per.date ? 'on' : '') + (iso === per.today ? ' now' : '') + '"' + (off ? ' disabled' : '') +
          ' aria-label="' + esc(longDay(iso)) + '"' + (iso === per.date ? ' aria-current="date"' : '') + '>' + k + '</button>';
      }
      head = monthName(at); prevOk = at > min.slice(0, 7); nextOk = at < per.today.slice(0, 7);
      body = '<div class="cal-dow">' + ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(w => '<span>' + w + '</span>').join('') + '</div><div class="cal-days">' + cells + '</div>';
      foot = per.date !== per.today ? '<button class="cal-link" data-v="' + per.today + '">Today</button>' : '<span></span>';
    } else {
      body = '<div class="cal-months">' + Array.from({ length: 12 }, (_, i) => {
        const iso = at + '-' + String(i + 1).padStart(2, '0'), off = iso > per.this_month || iso < min.slice(0, 7);
        const name = utcOf(iso).toLocaleDateString([], { month: 'short', timeZone: 'UTC' });
        return '<button data-v="' + iso + '" class="' + (iso === per.month ? 'on' : '') + (iso === per.this_month ? ' now' : '') + '"' + (off ? ' disabled' : '') + ' aria-label="' + esc(monthName(iso)) + '">' + esc(name) + '</button>';
      }).join('') + '</div>';
      head = at; prevOk = at > min.slice(0, 4); nextOk = at < per.this_month.slice(0, 4);
      foot = per.month !== per.this_month ? '<button class="cal-link" data-v="' + per.this_month + '">This month</button>' : '<span></span>';
    }
    pop.innerHTML = '<div class="cal-head"><button class="cal-nav" data-nav="-1" aria-label="' + (isDay ? 'Month before' : 'Year before') + '"' + (prevOk ? '' : ' disabled') + '>' + ic('back') + '</button>' +
      '<b>' + esc(head) + '</b><button class="cal-nav" data-nav="1" aria-label="' + (isDay ? 'Next month' : 'Next year') + '"' + (nextOk ? '' : ' disabled') + '>' + ic('fwd') + '</button></div>' +
      body + '<div class="cal-foot">' + foot + '<span>UTC</span></div>';
  };
  const place = () => {
    const r = anchor.getBoundingClientRect(), w = pop.offsetWidth;
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    pop.style.left = Math.round(Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8)) + 'px';
  };
  draw(); place();
  pop.addEventListener('click', e => {
    const nav = e.target.closest('[data-nav]');
    if (nav && !nav.disabled) { at = isDay ? addMonths(at, +nav.dataset.nav) : String(+at + +nav.dataset.nav); draw(); return; }
    const v = e.target.closest('[data-v]');
    if (v && !v.disabled) { closePicker(); pick(v.dataset.v); }
  });
  const outside = e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) closePicker(); };
  const key = e => { if (e.key === 'Escape') { closePicker(); anchor.focus(); } };
  setTimeout(() => document.addEventListener('mousedown', outside), 0);
  document.addEventListener('keydown', key);
  window.addEventListener('resize', closePicker);
  window.addEventListener('hashchange', closePicker);
  anchor.setAttribute('aria-expanded', 'true');
  pickerClose = () => {
    pickerClose = null; pop.remove(); anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', key);
    window.removeEventListener('resize', closePicker); window.removeEventListener('hashchange', closePicker);
  };
  const focus = pop.querySelector('[data-v].on') || pop.querySelector('[data-v]:not([disabled])');
  if (focus) focus.focus();
}
// "15 h ago", "just now", or "on Jun 1, 2025" for older dates.
const agoText = t => { const v = ago(t); return /ago$|^just now$|^never$/i.test(v) ? v.toLowerCase() : 'on ' + v; };
const todayTag = () => '<span class="th-date">' + esc(dayLabel(todayUTC())) + '</span>';
// Pieces shared by a person's page and a team's page.
const vzStat = (k, v, sub, c) => '<div class="stat vz" style="--c:' + c + '"><div class="k"><i class="dot"></i>' + k + '</div><div class="v">' + v + '</div><div class="s">' + sub + '</div></div>';
// Day / Month / 7 / 30 / 90 days; for a day or a month, arrows and a calendar to move through time.
function periodBar(per) {
  const isDay = per.kind === 'day', atLatest = per.current;
  const range = per.kind === 'days' ? dayLabel(per.start) + ' – ' + dayLabel(per.end) : '';
  const seg = [['day', 'Day'], ['month', 'Month'], ['d7', '7 days'], ['d30', '30 days'], ['d90', '90 days']].map(([k, label]) => {
    const on = k === per.kind || (per.kind === 'days' && k === 'd' + per.days);
    return '<button data-per="' + k + '" class="' + (on ? 'on' : '') + '" aria-pressed="' + on + '">' + label + '</button>';
  }).join('');
  const nav = per.kind === 'days' ? '<span class="pname">' + esc(periodName(per)) + '</span><span class="hint">' + esc(range) + '</span>'
    : '<div class="pnav"><button class="btn sm ghost icon-btn" data-step="-1" aria-label="' + (isDay ? 'Day before' : 'Month before') + '">' + ic('back') + '</button>' +
      '<button class="pname-btn" id="perPick" aria-haspopup="dialog" title="' + (isDay ? 'Pick a day' : 'Pick a month') + '">' + ic('cal') + '<span>' + esc(periodName(per)) + '</span>' + ic('down') + '</button>' +
      '<button class="btn sm ghost icon-btn" data-step="1" aria-label="' + (isDay ? 'Next day' : 'Next month') + '"' + (atLatest ? ' disabled' : '') + '>' + ic('fwd') + '</button>' +
      (atLatest ? '' : '<button class="btn sm ghost" data-step="now">' + (isDay ? 'Today' : 'This month') + '</button>') + '</div>';
  return '<div class="mon-filters ud-period"><div class="seg" role="group" aria-label="Period">' + seg + '</div>' + nav + '<span class="hint grow-r">Times are UTC.</span></div>';
}
// The period bar's buttons: set the new period, then load the page again. `joined` is the first day the calendar offers.
function wirePeriod(per, joined, setPer, reload) {
  const isDay = per.kind === 'day';
  const go = (e, p) => { setPer(p); busy(e.currentTarget, reload); };
  $$('[data-per]').forEach(btn => btn.addEventListener('click', e => {
    const k = btn.dataset.per;
    go(e, k === 'day' ? { kind: 'day', date: per.kind === 'day' ? per.date : per.today } : k === 'month' ? { kind: 'month', month: per.kind === 'month' ? per.month : per.this_month } : { kind: 'days', days: +k.slice(1) });
  }));
  const pickBtn = $('#perPick');
  if (pickBtn) pickBtn.addEventListener('click', () => openPicker(pickBtn, per, joined, v => {
    setPer(isDay ? { kind: 'day', date: v } : { kind: 'month', month: v });
    busy(pickBtn, reload);
  }));
  $$('[data-step]').forEach(btn => btn.addEventListener('click', e => {
    const st = btn.dataset.step;
    if (isDay) go(e, { kind: 'day', date: st === 'now' ? per.today : addDays(per.date, +st) });
    else go(e, { kind: 'month', month: st === 'now' ? per.this_month : addMonths(per.month, +st) });
  }));
}
// Four column charts in a grid. Each is [key, title, about, field or function, money format or null, limit line, color, total].
function usageCharts(b, hourly, when, list) {
  const unit = hourly ? 'per hour' : 'per day';
  const pts = k => b.map(p => ({ t: p.t, v: typeof k === 'function' ? k(p) : p[k] }));
  return {
    html: '<div class="mon-grid">' + list.map(c => '<div class="card chart-card vz" style="--c:' + c[6] + '"><div class="chart-head vz-head"><div><h2><i class="dot"></i>' + esc(c[1]) + ' <span class="unit">' + unit + '</span></h2><p>' + esc(c[2]) + '</p></div>' +
      '<div class="vz-total"><b>' + esc(c[7]) + '</b><span>' + esc(when) + '</span></div></div><div class="chart-box" data-chart="' + c[0] + '"></div></div>').join('') + '</div>',
    draw: () => list.forEach(c => drawChart($('[data-chart="' + c[0] + '"]'), { kind: 'column', color: c[6], label: c[1], unit: '', points: pts(c[3]), ref: c[5], fmt: c[4] || undefined, whole: !c[4], xLabel: hourly ? hourLabel : dayLabel }))
  };
}
function modelsCard(models, title, when) {
  const maxCost = Math.max(0, ...models.map(m => m.cost)), allCost = models.reduce((a, m) => a + m.cost, 0);
  return '<div class="card"><div class="card-head"><div><h2>' + esc(title) + '</h2><p>' + esc(when.charAt(0).toUpperCase() + when.slice(1)) + ', at your estimated prices (US dollars per million tokens).</p></div></div>' +
    (models.length && allCost > 0 ? '<div class="split" role="img" aria-label="Estimated cost split by model; every value is in the table below">' + models.map((m, i) => m.cost > 0 ? '<i style="flex:' + m.cost + ' 1 0;background:' + modelHue(i) + '" title="' + esc(m.name + ': ' + fmtUsd(m.cost) + ' (' + Math.round(m.cost / allCost * 100) + '%)') + '"></i>' : '').join('') + '</div>' : '') +
    (models.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Model</th><th class="r">Prompts</th><th class="r">Tokens in</th><th class="r">Tokens out</th><th class="r">Price in · out</th><th>Estimated cost</th></tr></thead><tbody>' +
      models.map((m, i) => '<tr style="--c:' + modelHue(i) + '"><td><div class="email"><i class="mdot"></i>' + esc(m.name) + '</div><div class="sub mono">' + esc(m.model) + '</div></td><td class="r">' + fmtNum(m.prompts) + '</td><td class="r">' + fmtTokens(m.tokens_in) + '</td><td class="r">' + fmtTokens(m.tokens_out) + '</td>' +
        '<td class="r">' + fmtPrice(m.price_in) + ' · ' + fmtPrice(m.price_out) + '</td><td><div class="share"><span><i style="width:' + (maxCost ? Math.max(2, Math.round(m.cost / maxCost * 100)) : 0) + '%"></i></span><b>' + fmtUsd(m.cost) + '</b><em>' + (allCost ? Math.round(m.cost / allCost * 100) : 0) + '%</em></div></td></tr>').join('') +
      '</tbody></table></div>' : '<div class="empty"><b>No Forge Cloud use</b>Nothing ' + esc(when) + '.</div>') + '</div>';
}
function ownKeysCard(own, title, about, none) {
  return '<div class="card"><div class="card-head"><div><h2>' + esc(title) + '</h2><p>' + esc(about) + '</p></div></div>' +
    (own.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Provider</th><th class="r">Answers</th><th class="r">Tokens</th></tr></thead><tbody>' +
      own.map(o => '<tr><td>' + esc(o.name) + '</td><td class="r">' + fmtNum(o.answers) + '</td><td class="r">' + fmtTokens(o.tokens) + '</td></tr>').join('') + '</tbody></table></div>'
      : '<div class="empty"><b>None</b>' + esc(none) + '</div>') + '</div>';
}
// Every hour or day of the charts, as a table.
function numbersCard(b, hourly) {
  const rowLabel = p => hourly ? hourLabel(p.t) + '–' + (hourLabel(p.t) === '23:00' ? '24:00' : String(+hourLabel(p.t).slice(0, 2) + 1).padStart(2, '0') + ':00') : dayLabel(p.t);
  return '<details class="card mon-table"><summary>Numbers <span class="hint">every ' + (hourly ? 'hour' : 'day') + ' above, as a table</span></summary><div class="tbl-wrap"><table class="tbl"><thead><tr><th>' + (hourly ? 'Hour' : 'Day') + ' (UTC)</th><th class="r">Prompts</th><th class="r">Tokens in</th><th class="r">Tokens out</th><th class="r">Estimated cost</th><th class="r">Own-key answers</th></tr></thead><tbody>' +
    b.slice().reverse().map(p => '<tr><td>' + esc(rowLabel(p)) + '</td><td class="r">' + fmtNum(p.prompts) + '</td><td class="r">' + fmtNum(p.tokens_in) + '</td><td class="r">' + fmtNum(p.tokens_out) + '</td><td class="r">' + fmtUsd(p.cost) + '</td><td class="r">' + fmtNum(p.own_answers) + '</td></tr>').join('') +
    '</tbody></table></div></details>';
}
function renderUserDetail() {
  closePicker();
  const d = ud, x = d.user, u = x.usage, lim = d.limits, per = d.period, b = d.buckets, tot = d.totals;
  const hourly = per.unit === 'hour', isDay = per.kind === 'day', nDays = hourly ? 1 : b.length;
  const cl = lim.limit_cost_day, pl = lim.limit_prompts_day, tdl = lim.limit_tokens_day, tml = lim.limit_tokens_month;
  // Today's state (the warning and stop), whatever period is shown.
  const todayPct = cl ? u.cost_day / cl : null;
  const level = todayPct == null ? '' : todayPct >= 0.97 ? 'err' : todayPct >= 0.8 ? 'warn' : '';
  const lv = (v, l) => !l ? '' : v / l >= 0.97 ? 'err' : v / l >= 0.8 ? 'warn' : '';
  const tokens = tot.tokens_in + tot.tokens_out;
  const meter = (used, limit, l) => '<div class="meter ' + (l || '') + '"><i style="width:' + Math.min(100, Math.round(used / limit * 100)) + '%"></i></div>';
  const perDay = (v, f) => nDays > 1 ? 'about ' + f(v / nDays) + ' a day' : '';
  const inOut = 'in ' + fmtTokens(tot.tokens_in) + ' · out ' + fmtTokens(tot.tokens_out);
  // The four numbers, for the period shown.
  const costSub = isDay ? (cl != null ? 'of ' + fmtUsd(cl) + ' daily limit · ' + Math.round(tot.cost / cl * 100) + '%' + meter(tot.cost, cl, lv(tot.cost, cl)) : 'No daily cost limit') : perDay(tot.cost, fmtUsd);
  const promptSub = isDay ? (pl != null ? 'of ' + fmtNum(pl) + ' a day' + meter(tot.prompts, pl, tot.prompts >= pl ? 'err' : '') : 'No daily limit') : perDay(tot.prompts, v => fmtNum(Math.round(v)));
  const tokenSub = isDay && tdl != null ? 'of ' + fmtTokens(tdl) + ' a day' + meter(tokens, tdl, lv(tokens, tdl))
    : per.kind === 'month' && tml != null ? 'of ' + fmtTokens(tml) + ' a month' + meter(tokens, tml, lv(tokens, tml)) : inOut;
  const ref = (v, label) => !hourly && v != null ? { v: v, label: label } : null;
  const when = periodPhrase(per);
  const charts = usageCharts(b, hourly, when, [
    ['cost', 'Estimated cost', hourly ? 'Forge Cloud by hour (UTC), at your estimated prices.' : cl != null ? 'Forge Cloud, at your prices. The line is the daily limit; Forge Cloud stops at 97% of it.' : 'Forge Cloud, at your estimated prices.', 'cost', fmtUsd, ref(cl, fmtUsd(cl) + ' a day'), VIZ.cost, fmtUsd(tot.cost)],
    ['tokens', 'Tokens', 'Forge Cloud input and output tokens' + (hourly ? ', by hour (UTC).' : '.'), p => p.tokens_in + p.tokens_out, null, ref(tdl, 'daily limit'), VIZ.tokens, fmtTokens(tokens)],
    ['prompts', 'Prompts', 'Forge Cloud answers' + (hourly ? ', by hour (UTC).' : '.'), 'prompts', null, ref(pl, fmtNum(pl) + ' a day'), VIZ.prompts, fmtNum(tot.prompts)],
    ['own', 'Answers with their own keys', 'They pay their provider, so these cost you nothing.', 'own_answers', null, null, VIZ.own, fmtNum(tot.own_answers)]
  ]);
  const roleText = x.role === 'admin' ? 'Admin' : 'User';
  view('<a class="back-link" href="#users">' + ic('back') + 'All users</a>' +
    '<div class="page-head ud-head"><div class="ud-ava" aria-hidden="true">' + esc((x.email[0] || '?').toUpperCase()) + '</div><div class="grow"><h1>' + esc(x.email) + '</h1>' +
      '<div class="ud-meta"><span class="chip' + (x.role === 'admin' ? ' accent' : '') + '">' + roleText + '</span><span class="chip ' + (x.disabled ? 'err' : 'ok') + '">' + (x.disabled ? 'Turned off' : 'Active') + '</span>' +
      '<span>Joined ' + esc(agoText(x.created_at)) + '</span><span>Last active ' + esc(agoText(x.last_seen_at)) + '</span></div></div>' +
      '<div class="actions"><button class="btn" id="udCsv" title="Their use for the period below, a row per ' + (hourly ? 'hour' : 'day') + '">' + ic('download') + 'Download CSV</button><button class="btn" id="udLimits">' + ic('sliders') + 'Set limits</button></div></div>' +
    (level === 'err' ? '<div class="banner err">' + ic('alert') + '<span class="grow">Today (' + esc(longDay(per.today)) + ') they have used ' + Math.round(todayPct * 100) + '% of the daily cost limit, so Forge Cloud is stopped for them until tomorrow (UTC). Raise their limit with Set limits to let them go on.</span></div>'
      : level === 'warn' ? '<div class="banner warn">' + ic('alert') + '<span class="grow">Today (' + esc(longDay(per.today)) + ') they have used ' + Math.round(todayPct * 100) + '% of the daily cost limit and have been warned. Forge Cloud stops for them at 97%.</span></div>' : '') +
    periodBar(per) +
    '<div class="stats">' +
    vzStat('Estimated cost', fmtUsd(tot.cost), costSub, VIZ.cost) +
    vzStat('Prompts', fmtNum(tot.prompts), promptSub, VIZ.prompts) +
    vzStat('Tokens', fmtTokens(tokens), tokenSub, VIZ.tokens) +
    vzStat('Own-key answers', fmtNum(tot.own_answers), fmtTokens(tot.own_tokens) + ' tokens · no cost to you', VIZ.own) + '</div>' +
    charts.html +
    modelsCard(d.models, 'Forge Cloud models they used', when) +
    ownKeysCard(d.own_keys, 'Their own keys', 'Answers through Forge with keys they added under My keys, ' + when + '. They pay their provider; it costs you nothing.', 'They didn\'t use their own keys ' + when + '.') +
    numbersCard(b, hourly));
  charts.draw();
  $('#udLimits').addEventListener('click', () => editLimits(x, d.defaults, () => loadUserDetail(x.id)));
  $('#udCsv').addEventListener('click', e => downloadCSV(e.currentTarget, 'day', udPer(), '&user_id=' + encodeURIComponent(x.id), slug(x.email.split('@')[0])));
  wirePeriod(per, new Date(x.created_at || per.start).toISOString().slice(0, 10), p => { S.udPer = p; }, () => loadUserDetail(x.id));
}
function editLimits(x, defaults, after) {
  const d = defaults || S.users.data.defaults;
  const fields = LIMIT_FIELDS.map(f => '<div class="field"><label for="l_' + f[0] + '">' + f[1] + '</label>' +
    '<input class="input" id="l_' + f[0] + '" type="number" min="' + (f[0] === 'limit_streams' ? 1 : 0) + '" step="' + stepOf(f) + '" value="' + (x.limits[f[0]] != null ? x.limits[f[0]] : '') + '" placeholder="Default: ' + (d[f[0]] == null ? 'no limit' : limitVal(f, d[f[0]])) + '">' +
    '<span class="hint">' + f[2] + '</span></div>').join('');
  modal({
    title: 'Limits for ' + x.email, sub: 'Leave a box empty to use the default for everyone. These apply to Forge Cloud only.',
    body: '<div class="grid two" style="gap:14px">' + fields + '</div>',
    foot: '<button class="btn ghost" id="lreset">Use all defaults</button><span class="grow"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="lsave">Save limits</button>',
    onMount: (el, close) => {
      const save = body => busy($('#lsave', el), async () => {
        try { await api.admin('PATCH', '/users/' + x.id, body); close(); toast('Limits saved'); await (after || loadUsers)(); } catch (e) { fail(e); }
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
// A CSV of use for the period on show: by day (or hour), by person or by team. Opens in Excel or Google Sheets.
async function downloadCSV(btn, by, per, extra, label) {
  return busy(btn, async () => {
    try {
      const r = await api.adminDownload('/export/usage.csv?by=' + by + '&' + periodQuery(per) + (extra || ''));
      const blob = await r.blob();
      const span = per.kind === 'day' ? (per.date || todayUTC()) : per.kind === 'month' ? (per.month || todayUTC().slice(0, 7)) : 'last-' + per.days + '-days';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'forge-' + (label ? label + '-' : '') + 'by-' + by + '-' + span + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      toast('Downloaded ' + a.download);
    } catch (e) { fail(e); }
  });
}
const slug = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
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
// Auto-delete: how many chats and projects it would delete with the days shown, and its last run.
let autoDel = null, adDays = null;
let budgetInfo = null;
async function loadAccess() {
  [autoDel, budgetInfo] = await Promise.all([api.admin('GET', '/auto-delete' + (adDays ? '?days=' + adDays : '')), api.admin('GET', '/budget').catch(() => null)]);
  if (S.view === 'access') renderAccess();
}
const adCount = w => plural(w.chats, 'chat') + ' and ' + plural(w.projects, 'project');
function autoDeleteHTML(a) {
  const d = autoDel, on = !!a.auto_delete, shown = d.for_days, last = d.last_run;
  const lastText = last && last.at ? 'Last run ' + agoText(last.at) + ': deleted ' + adCount(last) + (last.more ? ', and more are left for the next run' : '') + '.' : on ? 'It hasn\'t run yet. The first run is within the hour.' : '';
  return '<div class="card" id="autoDelete"><div class="card-head"><div><h2>Auto-delete</h2><p>Deletes chats and projects nobody changed for a while, with their messages and files. It runs once a day. People see a note in the app, and anything with a week or less left shows a countdown they can click to keep it.</p></div>' +
    '<button class="switch" role="switch" id="adSwitch" aria-checked="' + on + '" aria-label="Auto-delete"></button></div>' +
    '<div class="ad-row"><span class="ad-label">Delete after</span><div class="seg" role="group" aria-label="Delete after">' + [30, 60, 90].map(x => '<button data-ad-days="' + x + '" class="' + (x === shown ? 'on' : '') + '" aria-pressed="' + (x === shown) + '">' + x + ' days</button>').join('') + '</div></div>' +
    '<p class="ad-now">' + ic('trash') + '<span>' + (on && shown === d.days ? 'The next run deletes ' : 'With ' + shown + ' days, a run now would delete ') + '<b>' + adCount(d.would_delete) + '</b> that nobody changed for ' + shown + ' days.</span></p>' +
    (lastText || on ? '<div class="form-foot"><span class="grow hint">' + esc(lastText) + '</span>' + (on ? '<button class="btn" id="adRun">' + ic('refresh') + 'Run now</button>' : '') + '</div>' : '') + '</div>';
}
async function saveAutoDelete(changes, msg) {
  const days = changes.auto_delete_days || adDays || S.settings.auto_delete_days;
  const turningOn = changes.auto_delete === true || (S.settings.auto_delete && changes.auto_delete_days && changes.auto_delete_days < S.settings.auto_delete_days);
  if (turningOn) {
    const w = days === autoDel.for_days ? autoDel.would_delete : (await api.admin('GET', '/auto-delete?days=' + days)).would_delete;
    const n = w.chats + w.projects;
    if (!await confirmBox(changes.auto_delete ? 'Turn on auto-delete?' : 'Delete after ' + days + ' days?',
      (n ? 'The next run deletes ' + adCount(w) + ' that nobody changed for ' + days + ' days. They can\'t be brought back, except from a database backup. ' : 'Nothing is old enough to delete right now. ') +
      'After that it runs once a day.', changes.auto_delete ? 'Turn on' : 'Save', !!n)) return;
  }
  adDays = null;
  await saveSettings(changes, msg);
}
// Monthly budget and alerts: for everyone together, on top of each person's limits.
function budgetHTML(a, b) {
  const set = a.budget_month != null, pct = b && b.pct != null ? b.pct : null, until = b ? new Date(b.resets_at).toLocaleDateString([], { day: 'numeric', month: 'long', timeZone: 'UTC' }) : 'the 1st';
  const chip = !set ? '<span class="chip">No budget</span>' : b && b.paused ? '<span class="chip err">Paused</span>' : pct != null && pct >= (b.warn_at || 0.8) ? '<span class="chip warn">' + Math.round(pct * 100) + '% used</span>' : '<span class="chip ok">' + Math.round((pct || 0) * 100) + '% used</span>';
  const meter = set && b ? '<div class="bud-meter' + (b.paused ? ' stop' : pct >= b.warn_at ? ' warn' : '') + '"><div class="bud-bar" role="meter" aria-label="Monthly budget used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.min(100, Math.round(pct * 100)) + '">' +
      '<i style="width:' + Math.min(100, pct * 100) + '%"></i><em style="left:' + b.warn_at * 100 + '%" title="Email at ' + Math.round(b.warn_at * 100) + '%"></em><em class="stop" style="left:' + b.stop_at * 100 + '%" title="Pauses at ' + Math.round(b.stop_at * 100) + '%"></em></div>' +
      '<div class="bud-legend"><span><b>' + fmtUsd(b.used_month) + '</b> of ' + fmtUsd(b.budget_month) + ' this month</span><span>Email at ' + Math.round(b.warn_at * 100) + '% · pauses at ' + Math.round(b.stop_at * 100) + '% · starts again ' + esc(until) + '</span></div></div>' : '';
  const email = !b ? '' : b.email ? '<p class="bud-mail ok">' + ic('check') + 'Alert emails go to the support email set on the server.</p>'
    : '<p class="bud-mail">' + ic('alert') + '<span>Alert emails need <code>RESEND_API_KEY</code> and <code>SUPPORT_EMAIL</code> on the server. Until then, alerts show here, as a banner on every page, and in the Audit log.</span></p>';
  return '<div class="card" id="budgetCard"><div class="card-head"><div><h2>Monthly budget and alerts</h2><p>For everyone together. The limits below stop one person at a time; the budget caps your whole Forge Cloud bill.</p></div>' + chip + '</div>' +
    (b && b.paused ? '<div class="banner err">' + ic('alert') + '<span class="grow"><b>Forge Cloud is paused for everyone until ' + esc(until) + '.</b> This month\'s budget is used. People can keep going with their own keys or Local. Raise the budget to start it again now.</span></div>' : '') +
    meter +
    '<div class="limits"><div class="field"><label for="b_month">Monthly budget ($)</label><input class="input" id="b_month" type="number" min="0" step="1" placeholder="No budget" value="' + (set ? a.budget_month : '') + '">' +
      '<span class="hint">Estimated cost of all Forge Cloud use in a month (UTC). You get an email at 80%; at 97% Forge Cloud pauses for everyone until the 1st. Own keys and Local keep working.</span></div>' +
    '<div class="field"><label for="b_day">Email me when a day passes ($)</label><input class="input" id="b_day" type="number" min="0" step="0.5" placeholder="No daily alert" value="' + (a.alert_cost_day != null ? a.alert_cost_day : '') + '">' +
      '<span class="hint">At most one email a day, when everyone\'s Forge Cloud cost that day (UTC) passes this.' + (b ? ' Today so far: ' + fmtUsd(b.used_day) + '.' : '') + '</span></div></div>' +
    email +
    '<div class="form-foot"><span class="grow hint">Estimates from your prices on the Forge Cloud page. Your providers\' bills are the real amounts.</span><button class="btn primary" id="saveBudget">Save budget</button></div></div>';
}
async function saveBudget() {
  const num = id => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };
  const body = { budget_month: num('#b_month'), alert_cost_day: num('#b_day') };
  if ([body.budget_month, body.alert_cost_day].some(v => v != null && (!isFinite(v) || v < 0))) { toast('Use an amount of 0 or more, or leave it empty.'); return; }
  const used = budgetInfo ? budgetInfo.used_month : 0, stopAt = budgetInfo ? budgetInfo.stop_at : 0.97;
  if (body.budget_month != null && used >= body.budget_month * stopAt && !(S.settings.budget_month != null && used >= S.settings.budget_month * stopAt)) {
    if (!await confirmBox('Pause Forge Cloud now?', 'Forge Cloud has already cost about ' + fmtUsd(used) + ' this month, so a ' + fmtUsd(body.budget_month) + ' budget pauses it for everyone at once, until the 1st or until you raise it. Own keys and Local keep working.', 'Save and pause', true)) return;
  }
  await saveSettings(body, body.budget_month == null && body.alert_cost_day == null ? 'Budget and alert removed' : 'Budget saved');
  refreshAlerts();
}
function renderAccess() {
  const a = S.settings;
  if (!a) throw new Error('Couldn\'t load the settings. Reload the page.');
  const tog = (key, title, desc) => '<div class="setting"><div class="grow"><div class="t">' + title + '</div><div class="d">' + desc + '</div></div>' +
    '<button class="switch" role="switch" aria-checked="' + !!a[key] + '" data-key="' + key + '" aria-label="' + esc(title) + '"></button></div>';
  view(head('Limits and access', 'Who can join, what they can use, and how much Forge Cloud costs: for everyone together and for each person.') +
    budgetHTML(a, budgetInfo) +
    '<div class="card"><div class="card-head"><div><h2>Forge Cloud limits for everyone</h2><p>Leave a box empty for no limit. Limits you set for one person on the Users page win over these.</p></div></div>' +
    '<div class="limits">' + LIMIT_FIELDS.map(f => '<div class="field"><label for="d_' + f[0] + '">' + f[1] + '</label><input class="input" id="d_' + f[0] + '" type="number" min="' + (f[0] === 'limit_streams' ? 1 : 0) + '" step="' + stepOf(f) + '" placeholder="No limit" value="' + (a[f[0]] != null ? a[f[0]] : '') + '"><span class="hint">' + f[2] + '</span></div>').join('') + '</div>' +
    '<div class="form-foot"><span class="grow">Token limits are checked before each answer starts, so an answer already running can finish a little past them.</span><button class="btn primary" id="saveLimits">Save limits</button></div></div>' +
    '<div class="card"><div class="card-head"><div><h2>Sign-up</h2><p>Who can create a Forge account.</p></div></div><div class="choice">' +
    '<button data-signup="open" class="' + (a.signup === 'open' ? 'on' : '') + '"><b>Anyone can sign up</b><span>The sign-in screen shows “Create account”.</span></button>' +
    '<button data-signup="invite" class="' + (a.signup === 'invite' ? 'on' : '') + '"><b>Only you create accounts</b><span>Add people on the Users page and give them their password.</span></button></div></div>' +
    '<div class="card"><div class="card-head"><div><h2>What people can use</h2><p>Changes apply at once, to everyone.</p></div></div>' +
    tog('allow_byok', 'Their own provider keys (My key)', 'People can add their own OpenAI, Anthropic or other keys. They pay their provider; Forge limits don\'t apply.') +
    tog('allow_local', 'Local models', 'Shows Ollama and other models running on people\'s own computers. Their browser talks to those models directly, so this hides the option rather than blocking it.') +
    tog('allow_mcp', 'Tools (online MCP servers)', 'People can connect online MCP servers such as GitHub in Settings → Tools, and Agent mode can use them. Every tool call is shown first and runs only when they allow it. Forge\'s server makes the calls.') +
    tog('test_model', 'Forge test model', 'Instant made-up answers for trying Forge out. Costs nothing and uses no quota.') +
    tog('allow_share', 'Sharing', 'People can give others view-only access to a chat or project by email, then send them the link. Off: nobody can open shared things, and they come back when you turn it on again.') + '</div>' +
    (autoDel ? autoDeleteHTML(a) : ''));
  $('#saveBudget').addEventListener('click', e => busy(e.currentTarget, saveBudget));
  $$('#b_month, #b_day').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') $('#saveBudget').click(); }));
  $('#saveLimits').addEventListener('click', e => busy(e.currentTarget, () => {
    const body = {};
    LIMIT_FIELDS.forEach(f => { const v = $('#d_' + f[0]).value.trim(); body[f[0]] = v === '' ? null : Number(v); });
    return saveSettings(body, 'Limits saved');
  }));
  $$('[data-signup]').forEach(b => b.addEventListener('click', () => { if (a.signup !== b.dataset.signup) saveSettings({ signup: b.dataset.signup }, b.dataset.signup === 'open' ? 'Anyone can sign up now' : 'Only you create accounts now'); }));
  $$('.switch[data-key]').forEach(b => b.addEventListener('click', () => busy(b, () => saveSettings({ [b.dataset.key]: !a[b.dataset.key] }, 'Saved'))));
  if (!autoDel) return;
  $('#adSwitch').addEventListener('click', e => busy(e.currentTarget, () => saveAutoDelete(a.auto_delete ? { auto_delete: false } : { auto_delete: true, auto_delete_days: autoDel.for_days },
    a.auto_delete ? 'Auto-delete is off' : 'Auto-delete is on')));
  $$('[data-ad-days]').forEach(b => b.addEventListener('click', () => {
    const days = +b.dataset.adDays;
    if (days === autoDel.for_days) return;
    if (a.auto_delete) busy(b, () => saveAutoDelete({ auto_delete_days: days }, 'Deletes after ' + days + ' days now'));
    else { adDays = days; busy(b, loadAccess); }   // off: only shows what it would delete
  }));
  const run = $('#adRun');
  if (run) run.addEventListener('click', e => busy(e.currentTarget, async () => {
    try {
      const r = await api.admin('POST', '/auto-delete/run');
      toast(r.chats + r.projects ? 'Deleted ' + adCount(r) : 'Nothing was old enough to delete');
      await loadAccess();
    } catch (err) { fail(err); }
  }));
}

// ---------------------------------------------------------------- guardrails
const GR_ACTIONS = {
  block: ['Block', 'Stop it and tell the person why.'],
  hide: ['Hide', 'Replace it with a [hidden] label and carry on.'],
  warn: ['Warn', 'Let it through, tell the person it was flagged, and add it to the log.']
};
const GR_SCOPES = [['both', 'Agent and Code'], ['agent', 'Agent only'], ['code', 'Code only']];
const GR_PRESETS = [
  ['basic', 'Basic', 'Hides personal data and secrets. Blocks harmful requests, rule-breaking and dangerous code. Answers type out as usual.'],
  ['strict', 'Strict', 'Everything on. Messages with personal data or secrets are not sent, and an AI check reads each answer before people see it, so answers appear all at once.']
];
const GR_DONE = { block: ['err', 'Blocked'], hide: ['info', 'Hidden'], warn: ['warn', 'Flagged'] };
const grCopy = o => JSON.parse(JSON.stringify(o));

async function loadGuardrails() {
  const [page, log] = await Promise.all([api.admin('GET', '/guardrails'), api.admin('GET', '/guardrails/events?limit=50')]);
  if (S.view !== 'guardrails') return;
  const keep = S.gr || {};
  S.gr = { page, saved: JSON.stringify(page.config), draft: grCopy(page.config), log, where: keep.where || 'in', purpose: keep.purpose || 'agent', text: keep.text || '', result: null };
  renderGuardrails();
}

function grDirty() { return JSON.stringify(S.gr.draft) !== S.gr.saved; }
function grPaintDirty() { const bar = $('#grBar'); if (bar) bar.hidden = !grDirty(); }

function renderGuardrails() {
  const g = S.gr, p = g.page, d = g.draft;
  const opt = (key, title, desc) => '<div class="setting"><div class="grow"><div class="t">' + title + '</div><div class="d">' + desc + '</div></div>' +
    '<button class="switch" role="switch" aria-checked="' + !!d[key] + '" data-gopt="' + key + '" aria-label="' + esc(title) + '"></button></div>';
  const picks = (list, chosen, attr) => '<div class="gr-pick">' + list.map(x => '<button data-' + attr + '="' + x.id + '" class="' + (chosen.includes(x.id) ? 'on' : '') + '" aria-pressed="' + chosen.includes(x.id) + '"' + (x.text ? ' title="' + esc(x.text) + '"' : '') + '>' + esc(x.label) + '</button>').join('') + '</div>';
  const note = (text, warn) => '<div class="gr-note' + (warn ? ' warn' : '') + '">' + ic(warn ? 'alert' : 'info') + '<span>' + text + '</span></div>';
  const rule = r => {
    const c = d.rules[r.id];
    let extra = '';
    if ((r.id === 'harmful' || r.id === 'strict') && !p.ai_available) extra += note('No Forge Cloud model is set up, so this check is skipped until you add one on the <a href="#cloud">Forge Cloud</a> page.', true);
    if (r.id === 'harmful') extra += '<div class="gr-group">Harm</div>' + picks(p.categories.filter(c => c.group === 'harm'), d.categories, 'gcat') +
      '<div class="gr-group">Topics some workplaces and schools block</div>' + picks(p.categories.filter(c => c.group !== 'harm'), d.categories, 'gcat') +
      (d.categories.length ? '' : note('Pick at least one kind of harm to check for.', true));
    if (r.id === 'strict') extra += note('Uses the kinds of harm picked under Harmful requests.');
    if (r.id === 'pii_in') extra += picks(p.pii_kinds, d.pii_kinds, 'gkind') + note('These kinds are also used for answers.');
    if ((r.id === 'words_in' || r.id === 'words_out') && !d.words.length) extra += note('Add words in <b>Blocked words and topics</b> below to use this.');
    else if (r.id === 'words_in') extra += '<div class="gr-pick gr-mini">' + d.words.slice(0, 8).map(w => '<span>' + esc(w) + '</span>').join('') + (d.words.length > 8 ? '<span>+' + (d.words.length - 8) + ' more</span>' : '') + '</div>';
    return '<div class="setting gr-rule' + (c.on ? '' : ' off') + '"><div class="grow"><div class="t">' + esc(r.label) + '</div><div class="d">' + esc(r.text) + '</div>' + extra + '</div>' +
      '<div class="gr-ctl"><div class="seg" role="group" aria-label="What it does">' + r.actions.map(a => '<button data-gact="' + r.id + ':' + a + '" class="' + (c.action === a ? 'on' : '') + '" title="' + esc(GR_ACTIONS[a][1]) + '" aria-pressed="' + (c.action === a) + '">' + GR_ACTIONS[a][0] + '</button>').join('') + '</div>' +
      '<select class="select gr-scope" data-gscope="' + r.id + '" aria-label="Where ' + esc(r.label) + ' applies">' + GR_SCOPES.map(s => '<option value="' + s[0] + '"' + (c.scope === s[0] ? ' selected' : '') + '>' + s[1] + '</option>').join('') + '</select></div>' +
      '<button class="switch" role="switch" aria-checked="' + c.on + '" data-gon="' + r.id + '" aria-label="' + esc(r.label) + '"></button></div>';
  };
  const on = JSON.parse(g.saved).on;
  view(head('Guardrails', 'Checks on what people send and what the AI answers, in Agent and Code. Forge Cloud and My key answers all go through this server, so they can\'t be skipped.') +
    '<div class="card gr-main' + (on ? ' is-on' : '') + '"><div class="card-head"><div><h2>' + ic('shield') + (on ? 'Guardrails are on' : 'Guardrails are off') + '</h2><p>' +
    (on ? 'Every new answer is checked. People see a “Guardrails on” badge and can open the list of what is checked.' : 'Nothing is checked and people see no badge. Your choices below are kept for when you turn them on.') + '</p></div>' +
    '<button class="switch" role="switch" aria-checked="' + on + '" id="grOn" aria-label="Guardrails"></button></div>' +
    opt('admins_skip', 'Admins skip guardrails', 'Admin accounts aren\'t checked, for testing. Off: admins are checked like everyone else.') +
    opt('hide_local', 'Hide Local models while guardrails are on', 'Local models (Ollama) run on people\'s own computers and never reach this server, so their answers can\'t be checked.') +
    opt('show_words', 'Show people the blocked words', 'Off: people only see that some words are blocked, not which.') +
    '<div class="field" style="margin-top:6px"><label for="grNote">Note added when something is blocked</label><input class="input" id="grNote" maxlength="300" placeholder="For example: Ask the IT team if you need this for work." value="' + esc(d.note) + '"><span class="hint">Shown after the reason, for example “Guardrails stopped this request: … ' + esc(d.note || 'Ask the IT team…') + '”</span></div></div>' +
    '<div class="card"><div class="card-head"><div><h2>Start from a preset</h2><p>Sets every check below. Change anything after, then save.</p></div></div><div class="choice">' +
    GR_PRESETS.map(x => '<button data-gpreset="' + x[0] + '"><b>' + x[1] + '</b><span>' + x[2] + '</span></button>').join('') + '</div></div>' +
    '<div class="card"><div class="card-head"><div><h2>What people send</h2><p>Checked before the AI sees it. A blocked message doesn\'t use a Forge Cloud prompt.</p></div></div>' +
    p.rules.filter(r => r.where === 'in').map(rule).join('') + '</div>' +
    '<div class="card"><div class="card-head"><div><h2>What the AI answers</h2><p>Checked while the answer is written, also inside code. A blocked answer stops where it is.</p></div></div>' +
    p.rules.filter(r => r.where === 'out').map(rule).join('') + '</div>' +
    '<div class="card"><div class="card-head"><div><h2>Blocked words and topics</h2><p>A message with any of these is stopped, and in answers they are hidden (choose above). Whole words, any case: for example a project code name or a competitor.</p></div><span class="chip" id="grCount">' + plural(d.words.length, 'word') + '</span></div>' +
    '<div class="gr-add"><input class="input" id="grWord" maxlength="2000" placeholder="Type a word or topic, then press Enter" autocomplete="off"><button class="btn" id="grAddWord">' + ic('check') + 'Add</button></div>' +
    '<div class="field"><span class="hint">Add many at once by separating them with commas.</span></div>' +
    (d.words.length ? '<div class="gr-pick gr-words">' + d.words.map((w, i) => '<span class="on">' + esc(w) + '<button data-gword-del="' + i + '" aria-label="Remove ' + esc(w) + '" title="Remove">' + ic('x') + '</button></span>').join('') + '</div>' +
      '<div class="form-foot" style="margin-top:10px"><span class="grow"></span><button class="btn sm" id="grClearWords">Remove all</button></div>'
      : '<div class="empty" style="margin-top:12px"><b>No blocked words yet</b>Add a word or topic above. It shows here as a badge.</div>') +
    opt('ai_topics', 'Also catch these topics in other words', 'The AI check also looks for these topics when they are written differently or misspelled, for example \u201cZeus launch date\u201d. Uses the same short Forge Cloud call as Harmful requests.') + '</div>' +
    '<div class="gr-bar" id="grBar" hidden><span class="grow">' + ic('alert') + 'Unsaved changes</span><button class="btn" id="grUndo">Undo</button><button class="btn primary" id="grSave">Save guardrails</button></div>' +
    '<div class="card"><div class="card-head"><div><h2>Try it</h2><p>Checks a sample with the settings on this page, saved or not. Nothing is sent to anyone or logged.</p></div></div>' +
    '<div class="gr-try-top"><div class="seg" role="group" aria-label="Check as"><button data-gwhere="in" class="' + (g.where === 'in' ? 'on' : '') + '">A message someone sends</button><button data-gwhere="out" class="' + (g.where === 'out' ? 'on' : '') + '">An answer from the AI</button></div>' +
    '<div class="seg" role="group" aria-label="In"><button data-gpurpose="agent" class="' + (g.purpose === 'agent' ? 'on' : '') + '">Agent</button><button data-gpurpose="code" class="' + (g.purpose === 'code' ? 'on' : '') + '">Code</button></div></div>' +
    '<textarea class="input" id="grText" maxlength="20000" placeholder="For example: Email the report to priya@acme.io and call me on +91 98765 43210">' + esc(g.text) + '</textarea>' +
    '<div class="form-foot"><span class="grow hint">The AI check uses one short Forge Cloud call.</span><button class="btn primary" id="grTry">' + ic('shield') + 'Check it</button></div><div id="grResult">' + grResultHTML(g.result) + '</div></div>' +
    grLogHTML(g.log));
  grPaintDirty();
  wireGuardrails();
}

function grResultHTML(r) {
  if (!r) return '';
  const ai = r.ai === 'unavailable' ? '<div class="gr-note warn">' + ic('alert') + '<span>The AI check was skipped: no Forge Cloud model answered.</span></div>' : r.ai === 'ran' ? '<div class="gr-note">' + ic('check') + '<span>The AI check ran.</span></div>' : '';
  if (r.blocked) return '<div class="gr-res err"><b>' + ic('shield') + 'Blocked · ' + esc(r.blocked.label) + '</b><p>' + esc(r.blocked.message) + '</p>' + ai + '</div>';
  if (!r.events.length) return '<div class="gr-res ok"><b>' + ic('check') + 'Nothing found</b><p>This would go through as it is.</p>' + ai + '</div>';
  return '<div class="gr-res"><div class="chips">' + r.events.map(e => '<span class="chip ' + GR_DONE[e.action][0] + '">' + GR_DONE[e.action][1] + ' · ' + esc(e.label) + (e.detail ? ' · ' + esc(e.detail) : '') + '</span>').join('') + '</div>' +
    (r.hidden ? '<pre>' + esc(r.text) + '</pre>' : '<p>Goes through as it is' + (r.events.some(e => e.action === 'warn') ? ', and the person is told it was flagged.' : '.') + '</p>') + ai + '</div>';
}

function grLogHTML(log) {
  const day = log.day.by_action;
  const sum = ['block', 'hide', 'warn'].map(a => '<span class="chip ' + (day[a] ? GR_DONE[a][0] : '') + '">' + GR_DONE[a][1] + ' · ' + fmtNum(day[a] || 0) + '</span>').join('');
  return '<div class="card"><div class="card-head"><div><h2>What was stopped</h2><p>What the guardrails did, never what people wrote. Last 24 hours:</p><div class="chips" style="margin-top:8px">' + sum + '</div></div>' +
    '<button class="btn sm" id="grReload">' + ic('refresh') + 'Refresh</button></div>' +
    (log.items.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>Person</th><th>In</th><th>Guardrail</th><th>What it did</th><th>Found</th></tr></thead><tbody>' +
      log.items.map(e => '<tr><td class="muted" style="white-space:nowrap" title="' + esc(when(e.created_at)) + '">' + ago(e.created_at) + '</td>' +
        '<td>' + (e.user_id ? '<a href="#users/' + encodeURIComponent(e.user_id) + '">' + esc(e.user) + '</a>' : esc(e.user)) + '</td>' +
        '<td>' + (e.purpose === 'code' ? 'Code' : 'Agent') + ' · ' + (e.where === 'out' ? 'answer' : 'message') + '</td><td>' + esc(e.label) + '</td>' +
        '<td><span class="chip ' + (GR_DONE[e.action] || ['', e.action])[0] + '">' + esc((GR_DONE[e.action] || ['', e.action])[1]) + '</span></td><td class="muted">' + esc(e.detail || '—') + '</td></tr>').join('') +
      '</tbody></table></div>' + (log.items.length < log.total ? '<div class="pager"><span>' + log.items.length + ' of ' + fmtNum(log.total) + '</span><button class="btn sm" id="grMore">Show older</button></div>' : '')
      : '<div class="empty"><b>Nothing yet</b>When a guardrail blocks, hides or flags something, it is listed here.</div>') + '</div>';
}

function wireGuardrails() {
  const g = S.gr, d = g.draft, again = () => renderGuardrails();
  $('#grOn').addEventListener('click', async e => {
    const turnOn = !JSON.parse(g.saved).on;
    if (turnOn && !await confirmBox('Turn on guardrails?', 'Every new Agent and Code answer is checked with the settings on this page' + (grDirty() ? ', including your unsaved changes' : '') + '. People see a “Guardrails on” badge.', 'Turn on')) return;
    d.on = turnOn;
    busy(e.currentTarget, () => grSave(turnOn ? 'Guardrails are on' : 'Guardrails are off. Nothing is checked now.'));
  });
  $$('[data-gopt]').forEach(b => b.addEventListener('click', () => { d[b.dataset.gopt] = !d[b.dataset.gopt]; again(); }));
  $$('[data-gon]').forEach(b => b.addEventListener('click', () => { const r = d.rules[b.dataset.gon]; r.on = !r.on; again(); }));
  $$('[data-gact]').forEach(b => b.addEventListener('click', () => { const [id, a] = b.dataset.gact.split(':'); d.rules[id].action = a; again(); }));
  $$('[data-gscope]').forEach(s => s.addEventListener('change', () => { d.rules[s.dataset.gscope].scope = s.value; again(); }));
  const toggle = (list, id) => { const i = list.indexOf(id); if (i === -1) list.push(id); else list.splice(i, 1); };
  $$('[data-gcat]').forEach(b => b.addEventListener('click', () => { toggle(d.categories, b.dataset.gcat); d.categories = g.page.categories.map(c => c.id).filter(c => d.categories.includes(c)); again(); }));
  $$('[data-gkind]').forEach(b => b.addEventListener('click', () => { toggle(d.pii_kinds, b.dataset.gkind); d.pii_kinds = g.page.pii_kinds.map(c => c.id).filter(c => d.pii_kinds.includes(c)); again(); }));
  $$('[data-gpreset]').forEach(b => b.addEventListener('click', () => {
    const pr = grCopy(g.page.presets[b.dataset.gpreset]);
    d.rules = pr.rules; d.categories = pr.categories; d.pii_kinds = pr.pii_kinds;
    again();
    toast((b.dataset.gpreset === 'strict' ? 'Strict' : 'Basic') + ' preset set. Save to use it.');
  }));
  $('#grNote').addEventListener('input', e => { d.note = e.target.value; grPaintDirty(); });
  const addWords = () => {
    const box = $('#grWord'), seen = new Set(d.words.map(w => w.toLowerCase()));
    const add = box.value.split(/[,\n]/).map(w => w.replace(/\s+/g, ' ').trim().slice(0, 100)).filter(w => w && !seen.has(w.toLowerCase()) && seen.add(w.toLowerCase()));
    if (!add.length) { box.value = ''; box.focus(); return; }
    if (d.words.length + add.length > 500) { toast('Up to 500 words and topics.', true); return; }
    d.words = d.words.concat(add);
    again();
    const next = $('#grWord');
    if (next) next.focus();
  };
  $('#grWord').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addWords(); } });
  $('#grAddWord').addEventListener('click', addWords);
  $$('[data-gword-del]').forEach(b => b.addEventListener('click', () => { d.words.splice(+b.dataset.gwordDel, 1); again(); }));
  const clearWords = $('#grClearWords');
  if (clearWords) clearWords.addEventListener('click', () => { d.words = []; again(); });
  $('#grUndo').addEventListener('click', () => { g.draft = JSON.parse(g.saved); again(); });
  $('#grSave').addEventListener('click', e => busy(e.currentTarget, () => grSave('Guardrails saved')));
  $$('[data-gwhere]').forEach(b => b.addEventListener('click', () => { g.where = b.dataset.gwhere; g.text = $('#grText').value; again(); }));
  $$('[data-gpurpose]').forEach(b => b.addEventListener('click', () => { g.purpose = b.dataset.gpurpose; g.text = $('#grText').value; again(); }));
  $('#grText').addEventListener('input', e => { g.text = e.target.value; });
  $('#grTry').addEventListener('click', e => {
    const text = $('#grText').value;
    if (!text.trim()) { $('#grText').focus(); return; }
    busy(e.currentTarget, async () => {
      try {
        g.result = await api.admin('POST', '/guardrails/test', { text, where: g.where, purpose: g.purpose, config: d });
        const box = $('#grResult');
        if (box) box.innerHTML = grResultHTML(g.result);
      } catch (err) { fail(err); }
    });
  });
  $('#grReload').addEventListener('click', e => busy(e.currentTarget, async () => {
    try { g.log = await api.admin('GET', '/guardrails/events?limit=50'); again(); } catch (err) { fail(err); }
  }));
  const more = $('#grMore');
  if (more) more.addEventListener('click', e => busy(e.currentTarget, async () => {
    try {
      const next = await api.admin('GET', '/guardrails/events?limit=50&offset=' + g.log.items.length);
      g.log = Object.assign({}, next, { items: g.log.items.concat(next.items) });
      again();
    } catch (err) { fail(err); }
  }));
}

async function grSave(message) {
  const g = S.gr;
  try {
    const page = await api.admin('PUT', '/guardrails', g.draft);
    g.page = page;
    g.saved = JSON.stringify(page.config);
    g.draft = grCopy(page.config);
    toast(message);
    if (S.view === 'guardrails') renderGuardrails();
  } catch (e) { fail(e); }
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
  view(sysTabs() + head('Server', 'Maintenance mode and live checks of the server. This page refreshes every 15 seconds.', '<button class="btn" id="refresh">' + ic('refresh') + 'Refresh</button>') +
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
    '<dt>Answers running</dt><dd>' + fc.answers_running + (fc.shared_state ? ' · <span class="muted">every copy of the server together</span>' : '') + '</dd>' +
    '<dt>Resting models</dt><dd>' + (fc.resting.length ? fc.resting.map(r => '<span class="chip warn" title="Until ' + esc(when(r.until)) + '">' + esc(r.model.split('/').slice(-1)[0]) + ' · ' + esc(r.reason.replace('_', ' ')) + '</span>').join(' ') + ' <button class="btn sm" id="clearRest">Try them again now</button>' : 'None: every model is available') + '</dd></dl>' + keysHealth(fc.keys || []) + '</div>' +
    '<div class="card"><div class="card-head"><div><h2>Server</h2><p>' + esc(sv.environment === 'production' ? 'Production' : 'Development') + ' · version ' + esc(sv.version) + '</p></div><span class="chip ok"><span class="dot"></span>Up ' + uptime(sv.uptime_s) + '</span></div>' +
    '<dl class="kv"><dt>Memory</dt><dd>' + (sv.memory_mb != null ? sv.memory_mb + ' MB' + (sv.environment === 'production' ? ' <div class="meter"><span style="width:' + Math.min(100, Math.round(sv.memory_mb / 512 * 100)) + '%"></span></div> of 512 MB on Render free' : '') : 'Not available on this system') + '</dd>' +
    '<dt>Python</dt><dd>' + esc(sv.python) + '</dd></dl></div>' +
    '<div class="card"><div class="card-head"><div><h2>Features</h2><p>Set in the server\'s settings.</p></div></div>' +
    '<dl class="kv"><dt>Error log</dt><dd><span class="chip ok">On</span> <a href="#errors">Errors page</a>' + (ft.error_reports ? ' · also sent to Sentry' : '') + '</dd>' +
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

// ---------------------------------------------------------------- monitoring: charts from the server's memory, and Grafana
// Small multiples, one measure each (one axis per chart, never two). Lines get a crosshair and the
// columns a per-column readout, by pointer or by arrow keys; "Numbers" below has every value as a table.
const RANGES = [[60, 'Last hour', 1], [360, 'Last 6 hours', 5], [1440, 'Last 24 hours', 15]];
let mon = null, monRange = 360;
const hhmm = t => new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

async function loadMonitoring() {
  mon = await api.admin('GET', '/monitoring');
  if (S.view !== 'monitoring') return;
  renderMonitoring();
  clearInterval(refreshTimer);
  refreshTimer = setInterval(async () => {
    if (S.view !== 'monitoring' || document.hidden || $('.overlay')) return;
    try { const fresh = await api.admin('GET', '/monitoring'); if (S.view === 'monitoring') { mon = fresh; renderMonitoring(); } } catch (e) { /* next time */ }
  }, 30000);
}

/** Group the per-minute history into `step`-minute columns covering the last `minutes`. Minutes before
 *  the server started have no data (null), not zero. */
function monBuckets(history, minutes, step) {
  const last = history.length ? history[history.length - 1].t : Math.floor(Date.now() / 60000) * 60;
  const n = Math.ceil(minutes / step), size = step * 60;
  const start = last - (n - 1) * size;
  const out = [];
  for (let i = 0; i < n; i++) out.push({ t: start + i * size, mins: 0, requests: 0, errors: 0, p95: null, ai_ok: 0, ai_failed: 0, mem: null });
  history.forEach(h => {
    if (h.t < start) return;
    const b = out[Math.min(n - 1, Math.floor((h.t - start) / size))];
    b.mins++; b.requests += h.requests; b.errors += h.errors; b.ai_ok += h.ai_ok; b.ai_failed += h.ai_failed;
    if (h.p95_ms != null) b.p95 = Math.max(b.p95 || 0, h.p95_ms);
    if (h.memory_mb != null) b.mem = Math.max(b.mem || 0, h.memory_mb);
  });
  out.forEach(b => { b.rpm = b.mins ? Math.round(b.requests / b.mins * 10) / 10 : null; if (!b.mins) { b.errors = b.ai_ok = b.ai_failed = null; } });
  return out;
}

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(m => Math.round(m * p * 1e6) / 1e6).find(x => x >= v);
}
const tickText = v => v >= 10000 ? Math.round(v / 1000) + 'K' : fmtNum(Math.round(v * 10) / 10);

/** One chart into `box`. o: { kind: 'line'|'column', color, label, unit, points: [{t, v}], ref: { v, label } } */
function drawChart(box, o) {
  const W = Math.max(260, box.clientWidth || 480), H = o.h || 150, L = 40, R = 12, T = 12, B = 22;
  const pw = W - L - R, ph = H - T - B, n = o.points.length;
  const vals = o.points.map(p => p.v).filter(v => v != null);
  let top = niceMax(Math.max(o.ref ? o.ref.v : 0, ...vals, 0));
  if (o.whole && top % 2) top = niceMax(top + 1);   // counts: the middle tick is a whole number
  const slot = pw / n;
  const x = i => L + slot * (i + 0.5), y = v => T + ph - (v / top) * ph;
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, parent) => { const e = document.createElementNS(ns, tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); if (parent) parent.appendChild(e); return e; };
  box.textContent = '';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', tabindex: '0', role: 'img', 'aria-label': o.label + '. Use the arrow keys to read values; every value is also in Numbers below.' }, box);
  const fmtV = o.fmt || tickText, fmtX = o.xLabel || hhmm;   // value and x-axis text (default: numbers and times)
  // Columns fade from full color at the data end; line areas fade out toward the baseline.
  const gid = 'cg' + (drawChart.n = (drawChart.n || 0) + 1), defs = el('defs', {}, svg);
  const grad = (id, top, bottom) => { const g = el('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, defs); el('stop', { offset: '0%', 'stop-color': o.color, 'stop-opacity': top }, g); el('stop', { offset: '100%', 'stop-color': o.color, 'stop-opacity': bottom }, g); };
  grad(gid, 1, 0.5); grad(gid + 'a', 0.26, 0);
  [0, top / 2, top].forEach(v => {
    el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }, svg);
    const t = el('text', { x: L - 6, y: y(v) + 4, class: 'ax', 'text-anchor': 'end' }, svg); t.textContent = fmtV(v);
  });
  [0, Math.floor((n - 1) / 2), n - 1].forEach((i, k) => {
    const t = el('text', { x: k === 0 ? L : k === 2 ? W - R : x(i), y: H - 6, class: 'ax', 'text-anchor': k === 0 ? 'start' : k === 2 ? 'end' : 'middle' }, svg);
    t.textContent = fmtX(o.points[i].t);
  });
  if (o.ref && o.ref.v <= top) {
    el('line', { x1: L, x2: W - R, y1: y(o.ref.v), y2: y(o.ref.v), class: 'ref' }, svg);
    const t = el('text', { x: W - R, y: y(o.ref.v) - 5, class: 'ax', 'text-anchor': 'end' }, svg); t.textContent = o.ref.label;
  }
  const bars = [];
  if (o.kind === 'column') {
    const bw = Math.max(1, Math.min(24, slot - 2));
    o.points.forEach((p, i) => {
      if (!p.v) { bars.push(null); return; }
      const h = Math.max(1, (p.v / top) * ph), bx = x(i) - bw / 2, by = T + ph - h, r = Math.min(4, bw / 2, h);
      // square at the baseline, rounded at the data end
      bars.push(el('path', { d: `M${bx},${T + ph}V${by + r}Q${bx},${by} ${bx + r},${by}H${bx + bw - r}Q${bx + bw},${by} ${bx + bw},${by + r}V${T + ph}Z`, fill: `url(#${gid})`, class: 'bar' }, svg));
    });
  } else {
    let d = '', area = '', run = [];
    const flush = () => {
      if (!run.length) return;
      d += 'M' + run.map(([i, v]) => x(i) + ',' + y(v)).join('L');
      area += 'M' + x(run[0][0]) + ',' + (T + ph) + 'L' + run.map(([i, v]) => x(i) + ',' + y(v)).join('L') + 'L' + x(run[run.length - 1][0]) + ',' + (T + ph) + 'Z';
      run = [];
    };
    o.points.forEach((p, i) => { if (p.v == null) flush(); else run.push([i, p.v]); });
    flush();
    el('path', { d: area, fill: `url(#${gid}a)`, stroke: 'none' }, svg);
    el('path', { d, fill: 'none', stroke: o.color, 'stroke-width': '2', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    const lastI = o.points.map(p => p.v).lastIndexOf(o.points.filter(p => p.v != null).slice(-1)[0]?.v);
    if (lastI >= 0 && o.points[lastI].v != null) el('circle', { cx: x(lastI), cy: y(o.points[lastI].v), r: 4, fill: o.color, class: 'end' }, svg);
  }
  if (!vals.some(v => v > 0)) {
    const t = el('text', { x: L + pw / 2, y: T + ph / 2 + 4, class: 'ax empty-note', 'text-anchor': 'middle' }, svg);
    t.textContent = vals.length ? 'None in this time' : 'No data yet';
  }
  const xh = el('line', { x1: 0, x2: 0, y1: T, y2: T + ph, class: 'xh', visibility: 'hidden' }, svg);
  const dot = o.kind === 'line' ? el('circle', { r: 4, fill: o.color, class: 'end', visibility: 'hidden' }, svg) : null;
  const tip = document.createElement('div'); tip.className = 'chart-tip'; tip.hidden = true; box.appendChild(tip);
  let cur = -1;
  const show = i => {
    cur = Math.max(0, Math.min(n - 1, i));
    const p = o.points[cur];
    bars.forEach((b, k) => { if (b) b.classList.toggle('dim', k !== cur); });
    if (o.kind === 'line') {
      xh.setAttribute('x1', x(cur)); xh.setAttribute('x2', x(cur)); xh.setAttribute('visibility', 'visible');
      if (p.v != null) { dot.setAttribute('cx', x(cur)); dot.setAttribute('cy', y(p.v)); dot.setAttribute('visibility', 'visible'); } else dot.setAttribute('visibility', 'hidden');
    }
    tip.textContent = '';
    const v = document.createElement('b'); v.textContent = p.v == null ? 'No data' : fmtV(p.v) + (o.unit ? ' ' + o.unit : '');
    const sw = document.createElement('i'); sw.style.background = o.color; v.prepend(sw);
    const k = document.createElement('span'); k.textContent = fmtX(p.t);
    tip.append(v, k);
    tip.hidden = false;
    const left = Math.min(Math.max(x(cur) - tip.offsetWidth / 2, 0), W - tip.offsetWidth);
    tip.style.left = left + 'px';
  };
  const hide = () => { cur = -1; tip.hidden = true; xh.setAttribute('visibility', 'hidden'); if (dot) dot.setAttribute('visibility', 'hidden'); bars.forEach(b => b && b.classList.remove('dim')); };
  svg.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect();
    show(Math.floor(((e.clientX - r.left) * (W / r.width) - L) / slot));
  });
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show(cur < 0 ? n - 1 : cur + (e.key === 'ArrowRight' ? 1 : -1)); }
    else if (e.key === 'Escape') hide();
  });
}

// ---------------------------------------------------------------- feedback
// Thumbs up and down on answers, per day, per model and per mode. Only counts: no questions or answers are kept.
let fb = null, fbDays = 30;
const FB_WHY = { wrong: 'Wrong or made up', short: 'Too short', format: 'Ignored the format', slow: 'Too slow' };
async function loadFeedback() {
  fb = await api.admin('GET', '/feedback?days=' + fbDays);
  if (S.view === 'feedback') renderFeedback();
}
const fbPct = c => (c.up + c.down ? Math.round(c.up / (c.up + c.down) * 100) + '%' : '—');
function fbTop(c) {
  const top = Object.entries(c.reasons).filter(x => x[1]).sort((a, b) => b[1] - a[1])[0];
  return top ? esc(FB_WHY[top[0]]) + ' <span class="hint">· ' + fmtNum(top[1]) + '</span>' : '<span class="hint">—</span>';
}
function renderFeedback() {
  const d = fb, t = d.total, n = t.up + t.down;
  const tableOpen = !!($('.fb-table') && $('.fb-table').open);
  const stat = (k, v, s) => '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>';
  const row = (name, sub, c) => '<tr><td>' + name + (sub ? '<div class="hint">' + sub + '</div>' : '') + '</td><td class="r">' + fmtNum(c.up) + '</td><td class="r">' + fmtNum(c.down) + '</td><td class="r"><b>' + fbPct(c) + '</b></td><td>' + fbTop(c) + '</td></tr>';
  const thead = first => '<thead><tr><th>' + first + '</th><th class="r">Thumbs up</th><th class="r">Thumbs down</th><th class="r">Good</th><th>Most common problem</th></tr></thead>';
  const why = Object.entries(t.reasons).sort((a, b) => b[1] - a[1]);
  const noReason = t.down - why.reduce((a, x) => a + x[1], 0);
  const charts = [
    ['up', 'Thumbs up', 'Answers people marked good, each day.', 'var(--ok)', d.series.map(x => ({ t: x.date, v: x.up }))],
    ['down', 'Thumbs down', 'Answers people marked bad, each day.', 'var(--warn)', d.series.map(x => ({ t: x.date, v: x.down }))]
  ];
  view(head('Feedback', 'What people think of the answers: the thumbs up and down under each answer, in Agent and Code. Only the rating, the reason, the model and the mode are kept, never the question or the answer. Days are in UTC.',
    '<button class="btn" id="refresh">' + ic('refresh') + 'Refresh</button>') +
    '<div class="mon-filters"><div class="seg" role="group" aria-label="Time range">' + [7, 30, 90].map(x => '<button data-days="' + x + '" class="' + (x === fbDays ? 'on' : '') + '" aria-pressed="' + (x === fbDays) + '">' + x + ' days</button>').join('') + '</div></div>' +
    '<div class="stats">' +
    stat('Ratings', fmtNum(n), 'last ' + d.days + ' days') +
    stat('Good', fbPct(t), n ? fmtNum(t.up) + ' thumbs up' : 'No ratings yet') +
    stat('Thumbs down', fmtNum(t.down), !t.down ? 'None in this time' : why[0][1] ? 'Most often: ' + esc(FB_WHY[why[0][0]]).toLowerCase() : 'No reasons given') +
    stat('Agent', fbPct(d.modes.agent), fmtNum(d.modes.agent.up + d.modes.agent.down) + ' ratings') +
    stat('Code', fbPct(d.modes.code), fmtNum(d.modes.code.up + d.modes.code.down) + ' ratings') + '</div>' +
    '<div class="mon-grid">' + charts.map(c => '<div class="card chart-card"><div class="chart-head"><h2>' + esc(c[1]) + ' <span class="unit">a day</span></h2><p>' + esc(c[2]) + '</p></div><div class="chart-box" data-chart="' + c[0] + '"></div></div>').join('') + '</div>' +
    '<div class="card"><div class="card-head"><div><h2>By model</h2><p>The model that wrote the answer. Forge Cloud models are the ones you run; My key and Local are people\'s own.</p></div></div>' +
      (d.models.length ? '<div class="tbl-wrap"><table class="tbl">' + thead('Model') + '<tbody>' + d.models.map(m => row(esc(m.model), esc(m.source_name), m)).join('') + '</tbody></table></div>'
        : '<div class="empty"><b>No ratings yet</b>People rate answers with the thumbs under each answer.</div>') + '</div>' +
    '<div class="card"><div class="card-head"><div><h2>By mode</h2><p>Agent: research, documents, slides and spreadsheets. Code: apps and sites.</p></div></div>' +
      '<div class="tbl-wrap"><table class="tbl">' + thead('Mode') + '<tbody>' + row('Agent', '', d.modes.agent) + row('Code', '', d.modes.code) + '</tbody></table></div></div>' +
    (t.down ? '<div class="card"><div class="card-head"><div><h2>What went wrong</h2><p>The reason people picked after a thumbs down. Picking one is optional.</p></div></div><div class="chips">' +
      why.map(([k, c]) => '<span class="chip' + (c ? ' warn' : '') + '">' + esc(FB_WHY[k]) + ' · ' + fmtNum(c) + '</span>').join(' ') +
      (noReason > 0 ? ' <span class="chip">No reason given · ' + fmtNum(noReason) + '</span>' : '') + '</div></div>' : '') +
    '<details class="card mon-table fb-table"' + (tableOpen ? ' open' : '') + '><summary>Numbers <span class="hint">each day, as a table</span></summary><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Day</th><th class="r">Thumbs up</th><th class="r">Thumbs down</th><th class="r">Good</th></tr></thead><tbody>' +
      d.series.slice().reverse().map(x => '<tr><td>' + esc(dayLabel(x.date)) + '</td><td class="r">' + x.up + '</td><td class="r">' + x.down + '</td><td class="r">' + fbPct(x) + '</td></tr>').join('') +
      '</tbody></table></div></details>');
  charts.forEach(c => drawChart($('[data-chart="' + c[0] + '"]'), { kind: 'column', color: c[3], label: c[1] + ' a day', unit: '', points: c[4], whole: true, xLabel: dayLabel }));
  $('#refresh').addEventListener('click', e => busy(e.currentTarget, loadFeedback));
  $$('[data-days]').forEach(btn => btn.addEventListener('click', e => { fbDays = +btn.dataset.days; busy(e.currentTarget, loadFeedback); }));
}

function renderMonitoring() {
  const m = mon, g = m.grafana;
  const tableOpen = !!($('.mon-table') && $('.mon-table').open);
  const [minutes, rangeName, step] = RANGES.find(r => r[0] === monRange);
  const b = monBuckets(m.history, minutes, step);
  const sum = k => b.reduce((a, x) => a + (x[k] || 0), 0);
  const failedCodes = Object.entries(m.ai.failed).sort((a, c) => c[1] - a[1]);
  const memPct = m.live.memory_mb != null ? Math.round(m.live.memory_mb / 512 * 100) : null;
  const stat = (k, v, s) => '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>';
  const sinceStart = Date.now() / 1000 - m.server.uptime_s;
  const covers = m.server.uptime_s < minutes * 60;
  const scrapeOk = g.last_scrape && (Date.now() - new Date(g.last_scrape).getTime()) < 10 * 60 * 1000;
  const grafanaChip = !g.token_from ? '<span class="chip"><span class="dot"></span>Not connected</span>'
    : scrapeOk ? '<span class="chip ok"><span class="dot"></span>Connected</span>'
      : '<span class="chip warn"><span class="dot"></span>' + (g.last_scrape ? 'Stopped reading' : 'Waiting for Grafana') + '</span>';
  const charts = [
    ['requests', 'Requests per minute', 'Every page, file and API call, not counting monitors.', 'line', 'var(--accent)', b.map(x => ({ t: x.t, v: x.rpm })), '/min'],
    ['errors', 'Server errors', 'Requests that failed on the server (status 500 and up). Details on the Errors page.', 'column', 'var(--err)', b.map(x => ({ t: x.t, v: x.errors })), ''],
    ['p95', 'Response time', 'The slowest 5% of requests in each column, not AI answers.', 'line', 'var(--accent)', b.map(x => ({ t: x.t, v: x.p95 })), 'ms'],
    ['memory', 'Server memory', 'The most in use in each column.', 'line', 'var(--accent)', b.map(x => ({ t: x.t, v: x.mem })), 'MB', { v: 512, label: '512 MB, Render free limit' }],
    ['ai_ok', 'AI answers', 'Answers that finished, from every mode.', 'column', 'var(--accent)', b.map(x => ({ t: x.t, v: x.ai_ok })), ''],
    ['ai_failed', 'AI answers that failed', 'Quota, rate limits, provider errors and the like.', 'column', 'var(--err)', b.map(x => ({ t: x.t, v: x.ai_failed })), '']
  ];
  view(sysTabs() + head('Monitoring', 'Traffic, errors, speed and memory since the server started' + ' (' + uptime(m.server.uptime_s) + ' ago). This page refreshes every 30 seconds. For history past a restart, connect Grafana below.',
    '<button class="btn" id="refresh">' + ic('refresh') + 'Refresh</button>') +
    '<div class="mon-filters"><div class="seg" role="group" aria-label="Time range">' + RANGES.map(r => '<button data-range="' + r[0] + '" class="' + (r[0] === monRange ? 'on' : '') + '" aria-pressed="' + (r[0] === monRange) + '">' + r[1] + '</button>').join('') + '</div>' +
    (covers ? '<span class="hint">The server started ' + uptime(m.server.uptime_s) + ' ago, at ' + esc(hhmm(sinceStart)) + ': nothing before that.</span>' : '') + '</div>' +
    '<div class="stats">' +
    stat('Requests', fmtNum(sum('requests')), rangeName.toLowerCase()) +
    stat('Server errors', sum('errors') ? '<a href="#errors" class="txt-err">' + fmtNum(sum('errors')) + '</a>' : '0', sum('errors') ? 'See the Errors page' : 'None in this time') +
    stat('AI answers', fmtNum(sum('ai_ok')), sum('ai_failed') ? '<span class="txt-err">' + fmtNum(sum('ai_failed')) + ' failed</span>' : 'None failed') +
    stat('Memory now', m.live.memory_mb != null ? Math.round(m.live.memory_mb) + ' MB' : '—', memPct != null ? memPct + '% of 512 MB' : 'Not available here') +
    stat('Running now', fmtNum(m.live.answers_running), m.live.queue ? m.live.queue + ' waiting in the queue' : 'Nobody waiting') + '</div>' +
    '<div class="mon-grid">' + charts.map(c => '<div class="card chart-card"><div class="chart-head"><h2>' + esc(c[1]) + (c[6] ? ' <span class="unit">' + esc(c[6] === '/min' ? 'per minute' : c[6]) + '</span>' : step > 1 ? ' <span class="unit">per ' + step + ' minutes</span>' : ' <span class="unit">per minute</span>') + '</h2><p>' + esc(c[2]) + '</p></div><div class="chart-box" data-chart="' + c[0] + '"></div></div>').join('') + '</div>' +
    '<details class="card mon-table"' + (tableOpen ? ' open' : '') + '><summary>Numbers <span class="hint">every column above, as a table</span></summary><div class="tbl-wrap"><table class="tbl"><thead><tr><th>From</th><th class="r">Requests a minute</th><th class="r">Server errors</th><th class="r">Slowest 5%</th><th class="r">Memory</th><th class="r">AI answers</th><th class="r">Failed</th></tr></thead><tbody>' +
      b.slice().reverse().filter(x => x.mins).map(x => '<tr><td>' + esc(hhmm(x.t)) + '</td><td class="r">' + x.rpm + '</td><td class="r">' + x.errors + '</td><td class="r">' + (x.p95 != null ? x.p95 + ' ms' : '—') + '</td><td class="r">' + (x.mem != null ? Math.round(x.mem) + ' MB' : '—') + '</td><td class="r">' + x.ai_ok + '</td><td class="r">' + x.ai_failed + '</td></tr>').join('') +
      '</tbody></table></div></details>' +
    (failedCodes.length ? '<div class="card"><div class="card-head"><div><h2>Why AI answers failed</h2><p>Since the server started.</p></div></div><div class="chips">' + failedCodes.map(([code, nn]) => '<span class="chip err">' + esc(code.replace(/_/g, ' ')) + ' · ' + fmtNum(nn) + '</span>').join(' ') + '</div></div>' : '') +
    '<div class="card"><div class="card-head"><div><h2>Grafana</h2><p>Grafana Cloud\'s free plan reads these numbers every minute and keeps 14 days of history, with dashboards and email alerts. Optional: everything above works without it.</p></div>' + grafanaChip + '</div>' +
    '<dl class="kv"><dt>Address for Grafana</dt><dd><code class="mono">' + esc(g.endpoint) + '</code><button class="btn sm ghost" id="copyEp">' + ic('copy') + 'Copy</button></dd>' +
    '<dt>Token</dt><dd>' + (g.token_from === 'server' ? 'Set on the server (METRICS_TOKEN)' : g.token_from === 'console' ? 'Made here. It is shown only once; make a new one if you lost it.' : 'None yet') +
      (g.token_from !== 'server' ? ' <button class="btn sm" id="mkToken">' + ic('key') + (g.token_from ? 'Make a new token' : 'Make a token') + '</button>' + (g.token_from ? ' <button class="btn sm ghost danger-text" id="rmToken">' + ic('trash') + 'Remove</button>' : '') : '') + '</dd>' +
    '<dt>Last read</dt><dd>' + (g.last_scrape ? '<span title="' + esc(when(g.last_scrape)) + '">' + esc(ago(g.last_scrape)) + ' · ' + fmtNum(g.scrapes_24h) + (g.scrapes_24h === 1 ? ' time' : ' times') + ' in 24 hours</span>' : 'Not yet' + (g.token_from ? ': Grafana reads within a minute or two of saving the scrape job' : '')) + '</dd>' +
    '<dt>Dashboard</dt><dd>' + (g.dashboard_url ? '<a class="btn sm primary" href="' + esc(g.dashboard_url) + '" target="_blank" rel="noopener noreferrer">' + ic('external') + 'Open in Grafana</a> ' : '') + '<button class="btn sm ghost" id="setDash">' + ic('edit') + (g.dashboard_url ? 'Change link' : 'Add the dashboard link') + '</button></dd></dl>' +
    '<p class="hint" style="margin:14px 0 0">How to connect it, step by step: docs/DEPLOY.md, "Monitoring with Grafana". The dashboard to import is docs/grafana/forge-dashboard.json in the repository.</p></div>');
  charts.forEach(c => drawChart($('[data-chart="' + c[0] + '"]'), { kind: c[3], color: c[4], label: c[1], unit: c[6] === '/min' ? 'a minute' : c[6], points: c[5], ref: c[7] }));
  $('#refresh').addEventListener('click', e => busy(e.currentTarget, loadMonitoring));
  $$('[data-range]').forEach(btn => btn.addEventListener('click', () => { monRange = +btn.dataset.range; renderMonitoring(); }));
  $('#copyEp').addEventListener('click', async () => { try { await navigator.clipboard.writeText(g.endpoint); toast('Address copied'); } catch (e) { toast('Copy it by hand', true); } });
  const mk = $('#mkToken');
  if (mk) mk.addEventListener('click', async e => {
    if (g.token_from && !await confirmBox('Make a new token?', 'The old token stops working at once: paste the new one into Grafana straight away.', 'Make a new token', true)) return;
    busy(e.currentTarget, async () => {
      try {
        const r = await api.admin('POST', '/monitoring/token');
        showSecret('Token for Grafana', 'Paste it into Grafana\'s Metrics Endpoint scrape job as the Bearer token (or as the password with Basic auth).', r.token,
          'Forge keeps only a fingerprint of it, so this is the only time it is shown. Lost it? Make a new one.');
        await loadMonitoring();
      } catch (err) { fail(err); }
    });
  });
  const rm = $('#rmToken');
  if (rm) rm.addEventListener('click', async e => {
    if (!await confirmBox('Remove the token?', 'Grafana stops getting new numbers until you make a new token.', 'Remove', true)) return;
    busy(e.currentTarget, async () => { try { await api.admin('DELETE', '/monitoring/token'); toast('Token removed'); await loadMonitoring(); } catch (err) { fail(err); } });
  });
  $('#setDash').addEventListener('click', () => {
    modal({
      title: 'Grafana dashboard link',
      body: '<div class="field"><label for="dashUrl">The dashboard\'s address</label><input class="input" id="dashUrl" type="url" placeholder="https://your-stack.grafana.net/d/forge/forge" value="' + esc(g.dashboard_url) + '"></div><p class="hint">Open the Forge dashboard in Grafana and copy the address bar. Leave it empty to remove the link.</p>',
      foot: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="dashSave">Save</button>',
      onMount: (o, close) => {
        $('#dashSave', o).addEventListener('click', e => busy(e.currentTarget, async () => {
          try { await api.admin('PUT', '/monitoring/dashboard', { url: $('#dashUrl', o).value.trim() }); close(); toast('Saved'); await loadMonitoring(); } catch (err) { fail(err); }
        }));
      }
    });
  });
}

// ---------------------------------------------------------------- errors: the error log
const SOURCE_NAME = { server: 'Server', web: 'Website', desktop: 'Windows app' };
let errs = null, errFilter = 'all';
async function loadErrors() {
  errs = await api.admin('GET', '/errors');
  if (S.view !== 'errors') return;
  if (S.alerts) { S.alerts.errors_24h = errs.last_24h; paintAlerts(); }
  renderErrors();
}
function renderErrors() {
  const list = errs.errors.filter(e => errFilter === 'all' || e.source === errFilter);
  const count = k => errs.errors.filter(e => e.source === k).length;
  view(head('Errors', 'Errors from the server, the website and the Windows app. The same error is listed once with a count. Prompts, code, keys and email addresses are removed before anything is saved.',
    '<button class="btn" id="refresh">' + ic('refresh') + 'Refresh</button>' + (errs.errors.length ? '<button class="btn ghost danger-text" id="clearErr">' + ic('trash') + 'Clear all</button>' : '')) +
    '<div class="mon-filters"><div class="seg" role="group" aria-label="Where">' + [['all', 'All', errs.errors.length], ['server', 'Server', count('server')], ['web', 'Website', count('web')], ['desktop', 'Windows app', count('desktop')]]
      .map(f => '<button data-src="' + f[0] + '" class="' + (errFilter === f[0] ? 'on' : '') + '" aria-pressed="' + (errFilter === f[0]) + '">' + f[1] + ' · ' + f[2] + '</button>').join('') + '</div>' +
      '<span class="hint">' + (errs.last_24h ? errs.last_24h + ' seen in the last 24 hours' : 'None in the last 24 hours') + '</span></div>' +
    (list.length ? '<div class="err-list">' + list.map(e => '<div class="card err-item"><div class="err-top"><span class="chip ' + (e.source === 'server' ? 'err' : 'warn') + '">' + esc(SOURCE_NAME[e.source] || e.source) + '</span>' +
      '<b class="mono">' + esc(e.kind) + '</b><span class="grow"></span><span class="chip" title="Times seen">' + fmtNum(e.count) + '×</span>' +
      '<button class="btn sm ghost" data-fixed="' + esc(e.id) + '">' + ic('check') + 'Mark fixed</button></div>' +
      '<div class="err-msg">' + esc(e.message || '(no message)') + '</div>' +
      '<div class="sub">' + (e.where ? '<span class="mono">' + esc(e.where) + '</span> · ' : '') + 'last ' + esc(when(e.last_seen)) + (e.count > 1 ? ' · first ' + esc(when(e.first_seen)) : '') + (e.release ? ' · version ' + esc(e.release) : '') + '</div>' +
      (e.stack ? '<details><summary>Stack trace</summary><pre class="err-stack">' + esc(e.stack) + '</pre></details>' : '') + '</div>').join('') + '</div>'
      : '<div class="empty"><b>' + (errs.errors.length ? 'Nothing here' : 'No errors') + '</b>' + (errs.errors.length ? 'No errors from this place.' : 'When something fails on the server, the website or the Windows app, it shows up here.') + '</div>'));
  $('#refresh').addEventListener('click', e => busy(e.currentTarget, loadErrors));
  $$('[data-src]').forEach(b => b.addEventListener('click', () => { errFilter = b.dataset.src; renderErrors(); }));
  $$('[data-fixed]').forEach(b => b.addEventListener('click', e => busy(e.currentTarget, async () => {
    try { await api.admin('DELETE', '/errors/' + b.dataset.fixed); toast('Removed from the log'); await loadErrors(); } catch (err) { fail(err); }
  })));
  const ca = $('#clearErr');
  if (ca) ca.addEventListener('click', async e => {
    if (!await confirmBox('Clear the error log?', 'Every error in the list is removed. New errors still appear.', 'Clear all', true)) return;
    busy(e.currentTarget, async () => { try { const r = await api.admin('POST', '/errors/clear'); toast(r.removed + ' removed'); await loadErrors(); } catch (err) { fail(err); } });
  });
}

// ---------------------------------------------------------------- audit log
const ACTIONS = {
  'user.create': 'Created an account', 'user.update': 'Changed an account', 'user.reset_password': 'Reset a password',
  'user.delete': 'Deleted an account', 'key.save': 'Saved a provider key', 'key.test': 'Tested a provider key',
  'key.delete': 'Removed a provider key', 'model.add': 'Added Forge Cloud models', 'model.update': 'Changed a model',
  'model.remove': 'Removed a model', 'model.reorder': 'Reordered models', 'settings.update': 'Changed settings',
  'guardrails.on': 'Turned on guardrails', 'guardrails.off': 'Turned off guardrails', 'guardrails.update': 'Changed guardrails',
  'maintenance.on': 'Turned maintenance on', 'maintenance.off': 'Turned maintenance off',
  'cost_alert.day': 'Cost alert: today passed the alert amount', 'cost_alert.warn': 'Cost alert: 80% of the monthly budget', 'cost_alert.paused': 'Paused Forge Cloud: monthly budget used',
  'team.delete': 'Deleted a team', 'team.limits': 'Changed a team\'s daily limit', 'export.usage': 'Downloaded a CSV', 'auto_delete.on': 'Turned auto-delete on', 'auto_delete.off': 'Turned auto-delete off', 'auto_delete.run': 'Auto-delete ran', 'auto_delete.run_now': 'Ran auto-delete', 'forge_cloud.clear_resting': 'Retried resting models',
  'data.backup': 'Downloaded a backup', 'data.delete': 'Deleted data', 'password_request.dismiss': 'Dismissed a password request',
  'metrics.token_create': 'Made a Grafana token', 'metrics.token_delete': 'Removed the Grafana token',
  'monitoring.dashboard': 'Changed the Grafana link', 'errors.fixed': 'Marked an error fixed', 'errors.clear': 'Cleared the error log'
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
  view(sysTabs() + head('Audit log', 'Every change made in this console: who, what and when. Passwords and keys are never written here.') +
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
