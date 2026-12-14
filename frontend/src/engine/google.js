// "Create in Google" for Agent mode: a real Google Sheet or Google Form, made in the person's own Drive.
//
// The person signs in with Google Identity Services (the token model) in Google's own window. Forge asks only
// for drive.file, so it can open and change only the files it makes, nothing else in their Drive. The access
// token lives in this page's memory (about an hour), goes only to Google's APIs and is never saved or sent to
// Forge's server. The server's GOOGLE_CLIENT_ID (an OAuth client ID, public) turns this on; docs/DEPLOY.md §9.

import { createBody, batchRequests } from './gforms.js';

export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_URL = 'https://accounts.google.com/gsi/client';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const FORMS = 'https://forms.googleapis.com/v1/forms';

export class GoogleError extends Error {
  constructor(message, kind) { super(message); this.name = 'GoogleError'; this.kind = kind || 'api'; }
}

// What Google's error answer means for the person, in words they can act on.
export function apiError(status, data, url) {
  const err = (data && data.error) || {}, msg = String(err.message || '').slice(0, 240);
  const api = /forms\.googleapis/.test(url) ? 'Google Forms API' : 'Google Sheets API';
  const reasons = JSON.stringify(err.details || []) + ' ' + msg;
  if (/SERVICE_DISABLED|has not been used in project|is disabled|API_DISABLED/i.test(reasons))
    return new GoogleError('The ' + api + ' is turned off in the Google Cloud project behind this Forge. Whoever runs this Forge needs to turn it on (APIs & Services → Library), wait a minute, and try again.', 'setup');
  if (status === 401) return new GoogleError('Google sign-in expired. Press the button again to sign in.', 'signin');
  if (status === 403) return new GoogleError('Google refused: ' + (msg || 'no permission') + '.', 'denied');
  if (status === 429) return new GoogleError('Google is busy right now (too many requests). Try again in a minute.', 'busy');
  return new GoogleError('Google answered ' + status + (msg ? ': ' + msg : '') + '.', 'api');
}

/**
 * The Google side, with its outside world passed in (tests give fakes):
 * env.fetch, env.oauth2 (returns Google's google.accounts.oauth2, or loads it), env.now.
 */
export function makeGoogle(env) {
  const now = env.now || (() => Date.now());
  let tok = null, loading = null, waiting = null;

  function loadGis() {
    if (env.oauth2) return Promise.resolve(env.oauth2());
    const ready = () => globalThis.google && globalThis.google.accounts && globalThis.google.accounts.oauth2;
    if (ready()) return Promise.resolve(ready());
    if (!loading) loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = GIS_URL; s.async = true;
      s.onload = () => (ready() ? resolve(ready()) : reject(new GoogleError('Google sign-in didn\'t load.', 'load')));
      s.onerror = () => { loading = null; s.remove(); reject(new GoogleError('Couldn\'t reach Google sign-in (accounts.google.com). Check your connection; an ad or tracker blocker can also stop it.', 'load')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  // One sign-in at a time. Browsers don't always tell the page when Google's window is closed, so a new sign-in
  // (the button pressed again) replaces a waiting one, and one that never answers gives up after a while.
  function signIn(clientId, oauth2) {
    if (waiting) waiting(new GoogleError('A new sign-in started.', 'superseded'));
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); waiting = null; fn(v); };
      const fail = e => finish(reject, e);
      const timer = setTimeout(() => fail(new GoogleError('Google sign-in didn\'t finish, so nothing was made. Press the button to try again.', 'signin')), env.signInWait || 180000);
      waiting = fail;
      const client = oauth2.initTokenClient({
        client_id: clientId, scope: SCOPE,
        callback: r => {
          if (done) return;   // an old window answering late
          if (!r || r.error || !r.access_token) {
            const e = r && r.error;
            return fail(new GoogleError(e === 'access_denied' ? 'Google sign-in was cancelled, so nothing was made.' : 'Google sign-in failed' + (e ? ' (' + e + ')' : '') + '.', 'signin'));
          }
          if (oauth2.hasGrantedAllScopes && !oauth2.hasGrantedAllScopes(r, SCOPE))
            return fail(new GoogleError('Forge needs permission to make this file in your Google Drive. Press the button again and allow it.', 'signin'));
          tok = { value: r.access_token, client: clientId, exp: now() + Math.max(60, (+r.expires_in || 3600) - 60) * 1000 };
          finish(resolve, tok.value);
        },
        error_callback: e => {
          const t = e && e.type;
          fail(new GoogleError(t === 'popup_failed_to_open' ? 'Your browser blocked Google\'s sign-in window. Allow pop-ups for this site, then press the button again.'
            : t === 'popup_closed' ? 'Google\'s sign-in window was closed before it finished, so nothing was made.' : 'Google sign-in failed.', 'signin'));
        }
      });
      client.requestAccessToken();
    });
  }

  async function token(clientId) {
    if (tok && tok.client === clientId && tok.exp > now()) return tok.value;
    tok = null;
    return signIn(clientId, await loadGis());
  }

  async function call(clientId, method, url, body) {
    for (let attempt = 0; ; attempt++) {
      const t = await token(clientId);
      let r;
      try {
        r = await env.fetch(url, { method: method, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      } catch {
        throw new GoogleError('Couldn\'t reach Google. Check your connection and try again.', 'network');
      }
      if (r.status === 401 && attempt === 0) { tok = null; continue; }   // expired early: sign in once more
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw apiError(r.status, data, url);
      return data;
    }
  }

  /**
   * A Google Sheet from a table: {title, cols: [{name, type, fmt, sym}], rows: [[value | {v, f}]]}, where f is a
   * formula without "=" using row numbers from 2 (row 1 is the header). Returns {id, url}.
   */
  async function createSheet(clientId, table) {
    const title = String(table.title || 'Spreadsheet').slice(0, 200), tab = (title.replace(/['\\/?*[\]:]/g, ' ').trim() || 'Sheet1').slice(0, 90);
    const made = await call(clientId, 'POST', SHEETS, { properties: { title: title },
      sheets: [{ properties: { title: tab, gridProperties: { frozenRowCount: 1 } } }] });
    const id = made.spreadsheetId, sheetId = made.sheets && made.sheets[0] ? made.sheets[0].properties.sheetId : 0;
    const values = [table.cols.map(c => c.name)].concat(table.rows.map(row => table.cols.map((c, ci) => cellValue(row[ci], c))));
    await call(clientId, 'PUT', SHEETS + '/' + id + '/values/' + encodeURIComponent("'" + tab + "'!A1") + '?valueInputOption=USER_ENTERED',
      { range: "'" + tab + "'!A1", majorDimension: 'ROWS', values: values });
    // Looks: a bold header and money columns as money. The data is already there, so a failure here doesn't matter.
    await call(clientId, 'POST', SHEETS + '/' + id + ':batchUpdate', { requests: sheetLooks(table, sheetId) }).catch(() => null);
    return { id: id, url: made.spreadsheetUrl || 'https://docs.google.com/spreadsheets/d/' + id + '/edit' };
  }

  /** A Google Form from a form (engine/gforms.js). Returns {id, url (to share), editUrl}. */
  async function createForm(clientId, form) {
    const made = await call(clientId, 'POST', FORMS, createBody(form));
    const id = made.formId;
    await call(clientId, 'POST', FORMS + '/' + id + ':batchUpdate', { includeFormInResponse: false, requests: batchRequests(form) });
    // Published and taking answers (the default today; said so in case a project's default differs). Best effort.
    await call(clientId, 'POST', FORMS + '/' + id + ':setPublishSettings',
      { publishSettings: { publishState: { isPublished: true, isAcceptingResponses: true } }, updateMask: 'publishState' }).catch(() => null);
    return { id: id, url: made.responderUri || 'https://docs.google.com/forms/d/' + id + '/viewform', editUrl: 'https://docs.google.com/forms/d/' + id + '/edit' };
  }

  return {
    createSheet: createSheet, createForm: createForm,
    /** Signs in (Google's window) unless already signed in; resolves when Forge may make files. */
    signIn: clientId => token(clientId),
    /** Starts loading Google's sign-in script early, so its window opens straight from the click. */
    preload: () => { loadGis().catch(() => null); },
    signedIn: clientId => !!(tok && tok.client === clientId && tok.exp > now()),
    signOut: () => {
      const t = tok && tok.value; tok = null;
      const o = globalThis.google && globalThis.google.accounts && globalThis.google.accounts.oauth2;
      if (t && o && o.revoke) o.revoke(t, () => {});
    }
  };
}

// A cell for Sheets' USER_ENTERED input: numbers as numbers, formulas with "=", and text that would be read as a
// formula kept as text.
export function cellValue(x, col) {
  if (x && typeof x === 'object') return x.f ? '=' + x.f : cellValue(x.v, col);
  if (x == null) return '';
  if (typeof x === 'number') return x;
  const s = String(x);
  if (col && (col.type === 'num' || col.fmt === 'money')) {
    const n = s.replace(/[$€£₹,\s]/g, '');
    if (/^-?\d+(\.\d+)?$/.test(n)) return +n;
  }
  return /^[=+@]/.test(s) ? "'" + s : s;
}
export function sheetLooks(table, sheetId) {
  const n = table.cols.length, reqs = [
    { repeatCell: { range: { sheetId: sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: n },
      cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.93, green: 0.93, blue: 0.95 } } },
      fields: 'userEnteredFormat(textFormat,backgroundColor)' } }];
  table.cols.forEach((c, ci) => {
    if (c.fmt !== 'money') return;
    reqs.push({ repeatCell: { range: { sheetId: sheetId, startRowIndex: 1, endRowIndex: table.rows.length + 1, startColumnIndex: ci, endColumnIndex: ci + 1 },
      cell: { userEnteredFormat: { numberFormat: { type: 'CURRENCY', pattern: '"' + (c.sym || '$') + '"#,##0.00' } } }, fields: 'userEnteredFormat.numberFormat' } });
  });
  reqs.push({ autoResizeDimensions: { dimensions: { sheetId: sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: n } } });
  return reqs;
}
