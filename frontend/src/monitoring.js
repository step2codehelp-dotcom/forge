// Error reports. Two places, both optional for the person using Forge:
// - initErrorLog: the admin console's error log (POST /api/errors), always on, no account needed.
// - initMonitoring: Sentry (plan section 18), off unless VITE_SENTRY_DSN is set when the app is built.
// Only the error, its stack trace and the page path are sent: never prompts, code, keys, sign-in
// tokens, cookies, the user's email, or what was typed. Errors inside a previewed app are not
// Forge's errors and stay out (they run in a separate sandboxed frame).

const SECRET_RE = /(?:sk|pk|rk|gsk|xai|nvapi|hf|ghp|gho|github_pat|AKIA|ASIA)[-_][A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|bearer\s+[A-Za-z0-9._-]{12,}/gi;

export const mask = s => (typeof s === 'string' ? s.replace(SECRET_RE, '[hidden]') : s);
const pathOnly = u => (typeof u === 'string' ? u.split('#')[0].split('?')[0] : u);

/** Sentry beforeSend: remove anything private from an error report. */
export function scrub(event) {
  delete event.user;
  delete event.extra;
  if (event.request) {
    delete event.request.data; delete event.request.cookies; delete event.request.headers; delete event.request.query_string;
    event.request.url = pathOnly(event.request.url);
  }
  ((event.exception && event.exception.values) || []).forEach(v => {
    v.value = mask(v.value);
    ((v.stacktrace && v.stacktrace.frames) || []).forEach(f => { delete f.vars; });
  });
  if (event.message) event.message = mask(event.message);
  if (Array.isArray(event.breadcrumbs)) event.breadcrumbs = event.breadcrumbs.map(scrubCrumb).filter(Boolean);
  return event;
}

/** Keep navigation and request breadcrumbs (path only); drop console output and typing, which can hold prompts. */
export function scrubCrumb(b) {
  if (!b || b.category === 'console' || b.category === 'ui.input') return null;
  const c = Object.assign({}, b, { message: mask(b.message) });
  if (c.data) {
    const d = {};
    ['method', 'status_code'].forEach(k => { if (c.data[k] != null) d[k] = c.data[k]; });
    if (c.data.url) d.url = pathOnly(c.data.url);
    if (c.data.from) d.from = pathOnly(c.data.from);
    if (c.data.to) d.to = pathOnly(c.data.to);
    c.data = d;
  }
  return c;
}

export async function initMonitoring() {
  const env = import.meta.env || {};
  if (!env.VITE_SENTRY_DSN) return false;
  try {
    const Sentry = await import('@sentry/browser');
    Sentry.init({
      dsn: env.VITE_SENTRY_DSN,
      release: 'forge-web@' + (env.VITE_RELEASE || 'dev'),
      environment: env.MODE,
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
        genAI: { inputs: false, outputs: false }, databaseQueryData: false },
      tracesSampleRate: 0,
      beforeSend: scrub,
      beforeBreadcrumb: scrubCrumb
    });
    return true;
  } catch (e) {
    return false;   // reporting must never stop the app from starting
  }
}

// ---------------------------------------------------------------- the admin console's error log
const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const clean = (s, n) => mask(String(s == null ? '' : s)).replace(EMAIL_RE, '[email]').slice(0, n);
// Not Forge bugs: the connection dropped, a browser quirk, or an error with no details at all.
const NOISE = /ResizeObserver loop|^Script error\.?$|Failed to fetch|NetworkError when attempting|^Load failed$|aborted/i;
const EXTENSION = /(?:chrome|moz|safari)-extension:/;

/** The report for an uncaught error, or null when it isn't worth sending. Masked like Sentry reports,
 *  and email addresses are hidden too. ctx: { where, release, desktop, filename, lineno, kind }. */
export function errorReport(err, ctx) {
  ctx = ctx || {};
  if (err && typeof err === 'object' && typeof err.status === 'number') return null;   // a server answer (ApiError): the server logs its own
  const isError = err instanceof Error || (err && typeof err === 'object' && 'message' in err && 'stack' in err);
  const message = isError ? err.message : typeof err === 'string' ? err : err == null ? '' : (err.message || String(err));
  const stack = (isError && err.stack) || '';
  if (EXTENSION.test(ctx.filename || '') || EXTENSION.test(stack)) return null;
  if (!message && !stack) return null;
  if (NOISE.test(message)) return null;
  return {
    source: ctx.desktop ? 'desktop' : 'web',
    kind: clean((isError && err.name) || ctx.kind || 'Error', 120),
    message: clean(message, 2000),
    stack: clean(stack || (ctx.filename ? pathOnly(ctx.filename) + ':' + (ctx.lineno || 0) : ''), 10000),
    where: pathOnly(ctx.where || ''),
    release: clean(ctx.release || '', 64)
  };
}

/** Send uncaught errors to the admin console's error log: each once, at most 5 a page. Errors inside a
 *  previewed app stay out (that runs in its own sandboxed frame). */
export function initErrorLog(send) {
  if (typeof window === 'undefined' || window.__forgeErrorLog) return false;
  window.__forgeErrorLog = true;
  const env = import.meta.env || {};
  const seen = new Set();
  let left = 5;
  const report = (err, extra) => {
    if (left <= 0) return;
    const r = errorReport(err, Object.assign({
      where: location.pathname, release: env.VITE_RELEASE || env.MODE || '',
      desktop: !!(window.__TAURI_INTERNALS__ || window.__TAURI__)
    }, extra));
    if (!r) return;
    const key = r.kind + '|' + r.message.slice(0, 160);
    if (seen.has(key)) return;
    seen.add(key);
    left--;
    try { send(r); } catch (e) { /* reporting must never break the page */ }
  };
  window.addEventListener('error', ev => report(ev.error || ev.message, { filename: ev.filename, lineno: ev.lineno }));
  window.addEventListener('unhandledrejection', ev => report(ev.reason, { kind: 'UnhandledRejection' }));
  return true;
}
