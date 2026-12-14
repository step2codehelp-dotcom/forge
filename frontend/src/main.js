// Start-up: restore or ask for sign-in, load chats, then start the app.
import { api as serverApi, setTokenStore, reportError } from './api.js';
import { noAccount } from './no-account.js';
import { desktopTokenStore } from './desktop-session.js';
import { withOfflineCopy } from './desktop-offline.js';
import { showAuth, showPasswordChange } from './auth.js';
import { createSync } from './sync.js';
import { clearPdfs } from './engine/pdfstore.js';
import { clearShots } from './engine/shots.js';
import { startApp } from './app.js';
import { initMonitoring, initErrorLog } from './monitoring.js';

initErrorLog(reportError);   // uncaught errors go to the admin console's error log
initMonitoring();            // Sentry: only does something when VITE_SENTRY_DSN is set

// The desktop app can run without an account: then `api` is the local database (no-account.js),
// with the same methods as the server API. "Sign in" in the sidebar leaves that mode.
const api = noAccount.chosen() ? noAccount.api : serverApi;
const authOptions = noAccount.available ? { noAccount: () => { noAccount.choose(); location.reload(); } } : null;
// The desktop app keeps the sign-in in Windows Credential Manager instead of localStorage.
let tokenStore = null;
const tokenReady = api === serverApi ? desktopTokenStore().then(ts => { if (ts) { tokenStore = ts; setTokenStore(ts); } }, () => {}) : Promise.resolve();

(function earlyTheme() {
  let t = null;
  try { t = JSON.parse(localStorage.getItem('forge.theme')); } catch (e) { t = null; }
  document.documentElement.setAttribute('data-theme', t === 'light' ? 'light' : 'dark');
})();

const boot = document.getElementById('boot');
const bootText = document.getElementById('bootText');
function showBoot(text) { bootText.textContent = text; boot.hidden = false; }
function hideBoot() { boot.hidden = true; }

async function withWakeNote(promise, text) {
  const slow = setTimeout(() => { bootText.textContent = 'Waking up the server. On the free plan this can take up to a minute.'; }, 4000);
  try { return await promise; } finally { clearTimeout(slow); bootText.textContent = text; }
}

async function signOut(sync) {
  const saved = await sync.flush();
  if (!saved && !confirm('Some changes are not saved to the server yet. If you sign out now, they stay only on this device until you sign in here again. Sign out anyway?')) return;
  if (saved) sync.clearLocal();
  await clearPdfs();   // papers' PDFs kept in this browser
  await clearShots();  // screenshots of previews kept in this browser
  await api.logout();
  if (tokenStore) await tokenStore.flush();
  location.reload();
}

async function start(notice) {
  showBoot('Loading Forge…');
  let session = null;
  try {
    await tokenReady;
    session = await withWakeNote(api.resume(), 'Loading Forge…');
  } catch (e) {
    notice = notice || e.message;
  }
  if (!session) {
    hideBoot();
    const user = await showAuth(api, notice, authOptions);
    session = { user: user, offline: false };
    showBoot('Loading your chats…');
  }
  // Signed in with a temporary password from the admin: choose a new one before anything else.
  if (session.user && session.user.must_change_password && !session.offline && api.changePassword) {
    hideBoot();
    session.user = await showPasswordChange(api, session.user);
    if (tokenStore) await tokenStore.flush();
    showBoot('Loading your chats…');
  }

  // Desktop app, signed in: chats are also kept in the local database for offline use.
  const data = api === serverApi ? withOfflineCopy(api, session.user) : api;
  const sync = createSync(data, session.user);
  let health = null, initial = null;
  if (!session.offline) {
    try { health = await withWakeNote(api.health(), 'Loading your chats…'); } catch (e) { health = null; }
  }
  try {
    initial = await sync.load(!session.offline && !!health);
  } catch (e) {
    if (e.status === 401) { await api.logout(); return start('Your session ended. Please sign in again.'); }
    throw e;
  }
  hideBoot();
  document.getElementById('app').removeAttribute('inert');

  const ui = startApp({
    user: session.user,
    api: data,
    initial: initial,
    mockAI: !!(health && health.mock_ai),
    saveLocal: sync.saveLocal,
    onChange: sync.schedule,
    ensureChat: chat => sync.ensureChat(chat),
    checkpoint: (chat, runId) => sync.checkpoint(chat, runId),
    flush: () => sync.flush(),
    fetchChat: (id, into) => sync.fetchChat(id, into),
    pending: chat => sync.pending(chat),
    signOut: () => signOut(sync),
    changePassword: api.changePassword && !session.user.local ? (current, next) => api.changePassword(current, next) : null
  });
  sync.attach(ui);
  if (session.offline || !health) ui.toast('Offline: changes are saved on this device and sent when the server is back.');
  // The Forge server restarting (an update) or waking up: requests wait and try again, and this says so.
  if (api.onConnection) {
    api.onConnection(on => ui.toast(on ? 'Reconnecting to the Forge server… It may be restarting or waking up. Your work is safe.'
      : 'Connected to the Forge server again.', on ? 100000 : 2200));
  }
  api.onSignedOut(() => {
    ui.toast('Your session ended. Please sign in again.');
    setTimeout(() => location.reload(), 1500);
  });
}

start().catch(e => {
  console.error(e);
  showBoot('Forge could not start: ' + (e && e.message ? e.message : e) + ' Reload the page to try again.');
});
