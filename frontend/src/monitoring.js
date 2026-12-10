// Error reports to Sentry (plan section 18). Off unless VITE_SENTRY_DSN is set when the app is built.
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
