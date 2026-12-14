// Builds the browser preview for a project (plan section 9.3). The preview runs in a sandboxed
// iframe without allow-same-origin. Plain HTML/CSS/JS is inlined; a React (Vite) frontend is
// compiled in the browser with Sucrase and its npm packages are loaded from esm.sh.
// A small script inside the preview reports errors and failed requests to the app.

import { forgeTest } from './runner.js';

const SCR = 'scr' + 'ipt';
const ENTRY_CANDIDATES = ['client/index.html', 'frontend/index.html', 'web/index.html', 'index.html', 'static/index.html', 'public/index.html', 'src/index.html'];
const CODE_EXT = ['.jsx', '.tsx', '.js', '.ts', '.mjs', '.cjs'];
const RESOLVE_EXT = ['', '.jsx', '.tsx', '.js', '.ts', '.mjs', '.json', '.css', '/index.jsx', '/index.tsx', '/index.js', '/index.ts'];
const ASSET_RE = /\.(svg|png|jpe?g|gif|webp|ico|bmp|avif|woff2?|ttf|otf|mp3|mp4|webm)$/i;
const ESM_CDN = 'https://esm.sh/';

let sucrase = null;
async function loadSucrase() {
  if (!sucrase) sucrase = await import('sucrase');
  return sucrase;
}

const dirname = p => (p.lastIndexOf('/') >= 0 ? p.slice(0, p.lastIndexOf('/')) : '');
function join(base, rel) {
  const parts = (base ? base.split('/') : []).concat(rel.split('/'));
  const out = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!out.length) return null; out.pop(); } else out.push(part);
  }
  return out.join('/');
}
const isLocalRef = u => !!u && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u);
const escScript = s => String(s).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag); return m ? (m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]) : null; };

/** The HTML page the preview starts from, or null. */
export function findEntry(files) {
  for (const c of ENTRY_CANDIDATES) if (files[c] != null) return c;
  const htmls = Object.keys(files).filter(p => /(^|\/)index\.html?$/i.test(p) && !/node_modules|dist\//.test(p)).sort((a, b) => a.length - b.length);
  if (htmls.length) return htmls[0];
  const any = Object.keys(files).filter(p => /\.html?$/i.test(p)).sort((a, b) => a.length - b.length);
  return any[0] || null;
}

/** True when the project has a backend that the browser preview can't run. */
export function hasBackend(files) {
  return Object.keys(files).some(p => /^(server|backend|api)\//.test(p) || /(^|\/)(main|app|run)\.py$/.test(p) || /^docker-compose\.ya?ml$/.test(p));
}

function resolveLocal(files, fromDir, spec, rootDir) {
  let base;
  if (spec.startsWith('/')) base = join(rootDir, spec.slice(1));
  else if (spec.startsWith('@/')) base = join(rootDir, 'src/' + spec.slice(2));
  else base = join(fromDir, spec);
  if (base == null) return null;
  for (const ext of RESOLVE_EXT) { if (files[base + ext] != null) return base + ext; }
  // Vite serves public/ at the root.
  if (spec.startsWith('/') && files[join(rootDir, 'public/' + spec.slice(1))] != null) return join(rootDir, 'public/' + spec.slice(1));
  return null;
}

// Find the package.json that applies to a file, for package versions.
function depsFor(files, path) {
  let dir = dirname(path);
  for (;;) {
    const pj = files[(dir ? dir + '/' : '') + 'package.json'];
    if (pj) { try { const j = JSON.parse(pj); return Object.assign({}, j.devDependencies || {}, j.dependencies || {}); } catch (e) { return {}; } }
    if (!dir) return {};
    dir = dirname(dir);
  }
}
function pkgName(spec) {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}
function cleanVersion(v) {
  const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(v || ''));
  return m ? m[0] : '';
}
function externalUrl(spec, deps, pins) {
  const name = pkgName(spec), sub = spec.slice(name.length);
  const ver = cleanVersion(deps[name]);
  const q = ['dev'];
  // Pin React for every package so they all share one copy, but never pin a package to itself,
  // and never give React itself a deps list: esm.sh would then serve React from a different
  // path than the one React DOM imports, the page would get two Reacts and hooks would fail.
  const own = name === 'react' ? [] : pins.filter(p => !p.startsWith(name + '@'));
  if (own.length) q.push('deps=' + own.join(','));
  return ESM_CDN + name + (ver ? '@' + ver : '') + sub + '?' + q.join('&');
}

function viteEnv(files, rootDir) {
  const env = { MODE: 'development', DEV: true, PROD: false, SSR: false, BASE_URL: '/' };
  [join(rootDir, '.env.example'), '.env.example', join(rootDir, '.env'), '.env'].forEach(p => {
    if (!p || files[p] == null) return;
    files[p].split('\n').forEach(line => {
      const m = /^\s*(VITE_[A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
      if (m && !(m[1] in env)) env[m[1]] = m[2].replace(/^["']|["']$/g, '').trim();
    });
  });
  return env;
}

/** The script injected first into every preview: forwards errors and failed requests. */
export const CAPTURE = '(function(){var P=function(d){try{d.forgePreview=1;parent.postMessage(d,"*")}catch(e){}};' +
  'var s=function(x){try{return String(x&&(x.stack||x.message)||x).slice(0,2000)}catch(e){return "error"}};' +
  'addEventListener("error",function(e){var t=e.target;if(t&&t!==window&&(t.src||t.href)){P({type:"request",url:t.src||t.href,status:0,message:"Could not load "+(t.tagName||"").toLowerCase()});return}' +
  'P({type:"error",message:e.message||"Error",source:e.filename||"",line:e.lineno||0,stack:e.error&&e.error.stack?String(e.error.stack).slice(0,2000):""})},true);' +
  'addEventListener("unhandledrejection",function(e){P({type:"error",message:"Unhandled promise rejection: "+s(e.reason)})});' +
  'var ce=console.error;console.error=function(){try{var m=[].map.call(arguments,s).join(" ");P({type:/^Warning:/.test(m)?"warning":"console",message:m})}catch(e){}return ce.apply(console,arguments)};' +
  'var f=window.fetch;if(f)window.fetch=function(i,o){var u=typeof i==="string"?i:(i&&i.url)||String(i);return f.apply(this,arguments).then(function(r){if(!r.ok)P({type:"request",url:u,status:r.status});return r},function(err){P({type:"request",url:u,status:0,message:s(err)});throw err})};' +
  'var X=window.XMLHttpRequest;if(X){var op=X.prototype.open,sd=X.prototype.send;X.prototype.open=function(m,u){this.__u=u;return op.apply(this,arguments)};' +
  'X.prototype.send=function(){var x=this;x.addEventListener("loadend",function(){if(!x.status||x.status>=400)P({type:"request",url:String(x.__u),status:x.status})});return sd.apply(this,arguments)}}' +
  'addEventListener("load",function(){P({type:"ready"})})})();';

/** Shown in the preview frame while Forge builds the page, instead of a white frame. */
export function loadingPage(text) {
  return '<!doctype html><html><body style="margin:0;height:100vh;display:grid;place-items:center;background:#14110f;color:#8f8578;font:13px/1.4 system-ui,sans-serif;text-align:center;padding:0 24px">' +
    String(text || 'Building the preview…').replace(/[<&]/g, c => (c === '<' ? '&lt;' : '&amp;')) + '</body></html>';
}
export const LOADING_PAGE = loadingPage();
// A compiled app shows nothing until its packages load and it starts: say so instead of a white page.
const LOADING_STYLE = '<style data-forge-loading>html:not([data-forge-started]) body::before{content:"Loading the preview…";position:fixed;inset:0;display:grid;place-items:center;' +
  'background:#14110f;color:#8f8578;font:13px/1.4 system-ui,sans-serif;z-index:2147483646}</style>';

// Errors an app catches and prints on the page, and pages that stay blank, never reach the console. So Forge
// looks at the page: a JavaScript error shown on it, or a blank page, counts as a preview error and is fixed
// like any other; a blank page also gets a short note instead of plain white. Posts "watched" when done.
export function forgeWatch(win) {
  var w = win || window, d = w.document, first = '';
  var P = function (x) { try { x.forgePreview = 1; w.parent.postMessage(x, '*'); } catch (e) { /* not in a frame */ } };
  var keep = function (m) { if (!first && m) first = String(m).slice(0, 300); };
  w.addEventListener('error', function (e) { if (!(e.target && e.target !== w)) keep(e.message); }, true);
  w.addEventListener('unhandledrejection', function (e) { var r = e && e.reason; keep(r && (r.message || r)); });
  var JS_ERR = /(Cannot (?:read|set) propert(?:y|ies) of (?:undefined|null)|is not a function|is not defined|is not iterable|is not a constructor|Cannot destructure|Unexpected token|Unexpected end of JSON|is not valid JSON|Maximum update depth|Objects are not valid as a React child|Minified React error|Invalid hook call)/;
  var shown = function (el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); };
  var MEDIA = 'img,svg,canvas,video,iframe,input,button,textarea,select';
  // Nothing on the page but scripts, styles and Forge's own cover (skip).
  var isBlank = function (b, skip) {
    for (var k = 0; k < b.childNodes.length; k++) if (b.childNodes[k].nodeType === 3 && b.childNodes[k].textContent.trim()) return false;
    for (var i = 0; i < b.children.length; i++) {
      var c = b.children[i];
      if (c === skip || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|LINK|META)$/.test(c.tagName)) continue;
      if ((c.innerText || '').trim()) return false;
      if (c.matches && c.matches(MEDIA) && shown(c)) return false;
      var els = c.querySelectorAll(MEDIA);
      for (var j = 0; j < els.length; j++) if (shown(els[j])) return false;
    }
    return true;
  };
  // A compiled app's packages are usually inlined by Forge and start at once; loaded from esm.sh they can take
  // a while, so wait up to 40 s for the app to start, then up to 3 s for something to show.
  function check(wait, again) {
    var b = d.body;
    if (!b) return;
    var waiting = !!d.querySelector('script[data-forge-bundle]') && !d.documentElement.hasAttribute('data-forge-started') && !first;
    if (waiting && wait < 40) { setTimeout(function () { check(wait + 1, again); }, 1000); return; }
    var blank = isBlank(b);
    if (blank && again < 3) { setTimeout(function () { check(wait, again + 1); }, 1000); return; }
    var lines = (b.innerText || '').split('\n').filter(function (l) { return JS_ERR.test(l); });
    if (lines.length) P({ type: 'error', message: 'The page shows this error: ' + lines[0].trim().slice(0, 300) });
    d.documentElement.setAttribute('data-forge-started', '');
    if (blank) {
      P({ type: 'error', message: 'The page is blank: the app showed nothing' + (first ? '. It stopped with: ' + first : '.') });
      var n = d.createElement('div'), h = d.createElement('b'), t = d.createElement('p');
      n.setAttribute('data-forge-blank', '');
      n.style.cssText = 'position:fixed;inset:0;display:grid;place-content:center;gap:8px;padding:24px;background:#14110f;color:#e9dccb;font:14px/1.5 system-ui,sans-serif;text-align:center;z-index:2147483647';
      h.textContent = 'The app shows nothing';
      t.style.cssText = 'margin:0;max-width:460px;color:#a89a88';
      t.textContent = first ? 'It stopped with an error: ' + first : 'It ran without errors but drew nothing on the page.';
      n.appendChild(h); n.appendChild(t); b.appendChild(n);
      // An app that draws later after all (slow packages, a slow first request): take the cover away and say so.
      var late = 0, iv = setInterval(function () {
        if (++late > 90) { clearInterval(iv); return; }
        if (!isBlank(b, n)) { clearInterval(iv); if (n.parentNode) n.parentNode.removeChild(n); P({ type: 'recovered' }); }
      }, 1000);
    }
    P({ type: 'watched' });
  }
  w.addEventListener('load', function () { setTimeout(function () { check(0, 0); }, 800); });
}

// The preview's sandbox has no storage: reading localStorage there throws a SecurityError, so every app that
// saves in the browser (Forge's own prompts ask for it) crashed on its first preview and lost its data on
// every reload. Forge gives the page its own localStorage and sessionStorage instead: they work like the
// real ones, and Forge keeps what the app saved for the project, so a reload keeps it.
// Written as a real function (tested in tests/preview.test.mjs) and sent as text.
export function forgeStorage(win, saved) {
  var w = win || window, has = Object.prototype.hasOwnProperty;
  var P = function (d) { try { d.forgePreview = 1; w.parent.postMessage(d, '*'); } catch (e) { /* not in a frame */ } };
  ['localStorage', 'sessionStorage'].forEach(function (name) {
    try { var real = w[name]; real.setItem('__forge__', '1'); real.removeItem('__forge__'); return; } catch (e) { /* blocked: use Forge's */ }
    var area = name === 'localStorage' ? 'local' : 'session', data = {}, timer = null, src = saved && saved[area];
    if (src && typeof src === 'object') Object.keys(src).forEach(function (k) { if (typeof src[k] === 'string') data[k] = src[k]; });
    var keep = function () { clearTimeout(timer); timer = setTimeout(function () { P({ type: 'store', area: area, data: data }); }, 200); };
    var api = {
      getItem: function (k) { k = String(k); return has.call(data, k) ? data[k] : null; },
      setItem: function (k, v) { data[String(k)] = String(v); keep(); },
      removeItem: function (k) { if (has.call(data, String(k))) { delete data[String(k)]; keep(); } },
      clear: function () { data = {}; keep(); },
      key: function (i) { var ks = Object.keys(data); return i >= 0 && i < ks.length ? ks[i] : null; }
    };
    // localStorage.todos = '...', localStorage['todos'], Object.keys(localStorage) and JSON.stringify(localStorage) work too.
    var store = typeof Proxy === 'function' ? new Proxy(api, {
      get: function (t, p) { if (p === 'length') return Object.keys(data).length; if (typeof p === 'symbol' || p in t) return t[p]; return api.getItem(p); },
      set: function (t, p, v) { if (!(p in t)) api.setItem(p, v); return true; },
      deleteProperty: function (t, p) { api.removeItem(p); return true; },
      has: function (t, p) { return p in t || has.call(data, p); },
      ownKeys: function () { return Object.keys(data); },
      getOwnPropertyDescriptor: function (t, p) { return has.call(data, p) ? { value: data[p], enumerable: true, configurable: true, writable: true } : undefined; }
    }) : api;
    try { Object.defineProperty(w, name, { value: store, configurable: true, writable: true }); } catch (e) { /* the browser does not allow it */ }
  });
}

// The backend can't run in the browser, so for full-stack projects the preview answers /api calls
// itself with sample data kept in the tab, following the API rules in every template's FORGE.md:
// lists are JSON arrays, create and update return the saved object, delete returns 204.
// Written as a real function (tested in tests/preview.test.mjs) and sent as text.
export function forgeMock(win, seed, saved) {
  var w = win || window, f = w.fetch;
  if (!f || w.__forgeMock) return;
  var db = {}, seq = 1, told = false, seeded = [], used = {}, timer = null, fixed = {}, missing = {};
  // Start with the project's sample data (backend/sample-data.json, keyed by API path), so the first
  // screen shows realistic records instead of an empty list. The first record is the newest.
  if (seed && typeof seed === 'object' && !Array.isArray(seed)) Object.keys(seed).forEach(function (k) {
    var path = k.replace(/^\/+|\/+$/g, '').replace(/^api\//, '');
    // An answer worked out by the server (totals, a chart's numbers) is kept as it is for GET at its path.
    if (seed[k] && typeof seed[k] === 'object' && !Array.isArray(seed[k])) { fixed[path] = seed[k]; return; }
    if (!Array.isArray(seed[k])) return;
    var n = seed[k].length, col = path;
    db[col] = seed[k].slice(0, 200).map(function (it, i) {
      var t = new Date(Date.now() - i * 26 * 3600000).toISOString();
      return Object.assign({ id: n - i, created_at: t, updated_at: t, createdAt: t, updatedAt: t }, it && typeof it === 'object' ? it : { value: it });
    });
    seq = Math.max(seq, n + 1);
    seeded.push(col);
  });
  // The data the app had at the last reload (Forge keeps it for the project), instead of the sample data.
  if (saved && saved.db && typeof saved.db === 'object' && !Array.isArray(saved.db)) {
    db = {}; seeded = [];
    Object.keys(saved.db).forEach(function (k) { if (Array.isArray(saved.db[k])) db[k] = saved.db[k]; });
    seq = Math.max(1, +saved.seq || 1);
  }
  var P = function (d) { try { d.forgePreview = 1; w.parent.postMessage(d, '*'); } catch (e) { /* not in a frame */ } };
  var keep = function () { clearTimeout(timer); timer = setTimeout(function () { P({ type: 'mockdb', db: db, seq: seq }); }, 200); };
  var USER = { id: 1, name: 'Preview user', email: 'you@example.com' };
  var ACTIONS = /^(toggle|complete|completed|done|undo|archive|unarchive|pin|unpin|like|star|restore|favorite|favourite)$/;
  var reply = function (status, data) {
    return new w.Response(status === 204 ? null : JSON.stringify(data), { status: status, headers: { 'Content-Type': 'application/json' } });
  };
  var flip = function (item, action) {
    var keys = action === 'pin' || action === 'unpin' ? ['pinned', 'is_pinned'] : /archive/.test(action) ? ['archived', 'is_archived']
      : /like|star|fav/.test(action) ? ['liked', 'starred', 'favorite', 'favourite'] : ['done', 'completed', 'is_done', 'is_completed', 'complete'];
    var key = keys.filter(function (k) { return k in item; })[0] || keys[0];
    item[key] = /^un|undo/.test(action) ? false : action === 'toggle' ? !item[key] : true;
  };
  function handle(method, parts, query, data) {
    if (!told) { told = true; P({ type: 'mock' }); }
    if (!parts.length || /^(health|status|ping)$/.test(parts[0])) return reply(200, { status: 'ok' });
    var last = parts[parts.length - 1];
    if (method === 'POST' && /^(login|signin|sign-in|register|signup|sign-up)$/.test(last)) {
      return reply(200, { token: 'preview-token', user: Object.assign({}, USER, data && data.name ? { name: data.name } : {}, data && data.email ? { email: data.email } : {}) });
    }
    if (/^(logout|signout|sign-out)$/.test(last)) return reply(200, { ok: true });
    if (parts.length === 1 && /^(me|user|profile|session|account)$/.test(parts[0]) && method === 'GET') return reply(200, USER);
    if (method === 'GET' && parts.join('/') in fixed) return reply(200, JSON.parse(JSON.stringify(fixed[parts.join('/')])));
    // A GET for something the server works out, with no sample answer: say which key would answer it.
    var noData = function () {
      var key = parts.join('/');
      if (!missing[key]) { missing[key] = true; P({ type: 'nodata', path: '/api/' + key + (query.toString() ? '?' + query.toString() : ''), key: key }); }
      return reply(404, { error: 'No sample data for /api/' + key });
    };
    if (method === 'GET' && !(parts.join('/') in db) && /^(stats|statistics|summary|analytics|dashboard|overview|report|reports|metrics|totals|insights|trend|trends|breakdown|chart|charts)$/.test(last) && !(parts.length === 1 && parts[0] in db)) return noData();
    var action = null;
    if (parts.length >= 3 && ACTIONS.test(last)) { action = last; parts = parts.slice(0, -1); }
    var id = parts.length % 2 === 0 ? parts[parts.length - 1] : null;
    var col = (id == null ? parts : parts.slice(0, -1)).join('/');
    // The sample data is keyed by API path (FORGE.md), but an app often renames its API (/api/items became
    // /api/books) and keeps the old key. With one sample list nobody asked for yet, that list is this one.
    if (!(col in db) && (id == null || /^\d+$|^[0-9a-f-]{16,}$/i.test(id))) {
      var spare = seeded.filter(function (k) { return !used[k] && k in db; });
      if (spare.length === 1) { db[col] = db[spare[0]]; delete db[spare[0]]; seeded = seeded.map(function (k) { return k === spare[0] ? col : k; }); }
    }
    used[col] = true;
    var known = col in db, list = db[col] || (db[col] = []);
    var find = function () { for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return i; return -1; };
    var now = new Date().toISOString();
    if (id == null) {
      if (method === 'GET') {
        var out = list.slice();
        query.forEach(function (v, k) {
          if (!v) return;
          if (/^(q|query|search|term|keyword|s|filter)$/.test(k)) {
            var t = v.toLowerCase();
            out = out.filter(function (it) { return Object.keys(it).some(function (key) { return typeof it[key] === 'string' && it[key].toLowerCase().indexOf(t) >= 0; }); });
          } else if (out.length && k in out[0]) out = out.filter(function (it) { return String(it[k]) === v; });
        });
        return reply(200, out);
      }
      if (method === 'POST') {
        var item = Object.assign({}, data && typeof data === 'object' && !Array.isArray(data) ? data : {}, { id: seq++, created_at: now, updated_at: now, createdAt: now, updatedAt: now });
        list.unshift(item);
        keep();
        return reply(201, item);
      }
      if (method === 'DELETE') { list.length = 0; keep(); return reply(204, null); }
      return reply(405, { error: 'Not allowed' });
    }
    var i = find();
    if (i < 0) return method === 'GET' && !known && !/^\d+$|^[0-9a-f-]{16,}$/i.test(id) ? noData() : reply(404, { error: 'Not found' });
    if (action) { flip(list[i], action); list[i].updated_at = list[i].updatedAt = now; keep(); return reply(200, list[i]); }
    if (method === 'GET') return reply(200, list[i]);
    if (method === 'PUT' || method === 'PATCH' || method === 'POST') {
      Object.assign(list[i], data && typeof data === 'object' ? data : {}, { id: list[i].id, updated_at: now, updatedAt: now });
      keep();
      return reply(200, list[i]);
    }
    if (method === 'DELETE') { list.splice(i, 1); keep(); return reply(204, null); }
    return reply(405, { error: 'Not allowed' });
  }
  w.__forgeMock = true;
  w.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input);
    var m = /^(?:https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?)?(?:\.{0,2}\/)?api\/([^?#]*)(?:\?([^#]*))?/.exec(url);
    if (!m) return f.apply(this, arguments);
    var method = String((init && init.method) || (input && typeof input === 'object' && input.method) || 'GET').toUpperCase();
    var body = init && init.body, data = null;
    if (typeof body === 'string') { try { data = JSON.parse(body); } catch (e) { data = null; } }
    else if (body && typeof body.forEach === 'function' && !(body instanceof w.Blob)) { data = {}; body.forEach(function (v, k) { data[k] = v; }); }
    var parts = m[1].split('/').filter(Boolean).map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } });
    var query = new w.URLSearchParams(m[2] || '');
    return new Promise(function (resolve) { setTimeout(function () { resolve(handle(method, parts, query, data)); }, 120); });
  };
}

// The reviewer's eyes on the page: after it loads, report what looks unfinished.
/**
 * Runs inside the preview: on request, takes a screenshot of the page (modern-screenshot, MIT,
 * loaded from esm.sh) and posts it back as a JPEG data URL for the art director.
 */
export const SHOT_LIB = 'https://esm.sh/modern-screenshot@4.7.0';
export function forgeShot(win, lib) {
  var w = win || window, d = w.document;
  w.addEventListener('message', function (e) {
    var id = e.data && e.data.forgeShot;
    if (!id || e.source !== w.parent) return;
    var P = function (x) { x.forgePreview = 1; x.type = 'shot'; x.id = id; try { w.parent.postMessage(x, '*'); } catch (er) { /* not in a frame */ } };
    var W = Math.max(320, Math.min(1440, w.innerWidth)), H = Math.min(2200, Math.max(w.innerHeight, d.documentElement.scrollHeight));
    var bg = function () {
      var c = [d.body, d.documentElement].map(function (n) { return n ? w.getComputedStyle(n).backgroundColor : ''; }).filter(function (c) { return c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c); });
      return c[0] || '#ffffff';
    };
    // Show the end state of every animation, so a fade-in that has not played is not captured as a blank page.
    try { (d.getAnimations ? d.getAnimations() : []).forEach(function (a) { try { a.finish(); } catch (er) { /* endless, like a spinner */ } }); } catch (er) { /* old browser */ }
    // Where each element is, so a comment pinned on the screenshot can say which element it is about.
    var map = [];
    try {
      var sx = w.scrollX || 0, sy = w.scrollY || 0, els = d.body ? d.body.querySelectorAll('*') : [];
      for (var i = 0; i < els.length && map.length < 700; i++) {
        var el = els[i], tag = el.tagName.toLowerCase();
        if (/^(script|style|link|meta|br|option|template|path|g|defs|use|stop|lineargradient)$/.test(tag)) continue;
        var r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || r.top + sy > H || r.left + sx > W) continue;
        var cs = w.getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') continue;
        var cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
        // Its own words: a label, or the text directly in it (a list item without its Delete button), or for a
        // button, link or heading all the text in it. A wrapper gets none, so it is not named by its contents.
        var t = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('alt') || el.getAttribute('title') || '';
        if (!t && !/^(input|select|textarea)$/.test(tag)) {
          for (var k = 0; k < el.childNodes.length; k++) if (el.childNodes[k].nodeType === 3) t += ' ' + el.childNodes[k].nodeValue;
          if (!t.trim() && /^(a|button|label|h[1-6]|p|li|td|th|summary|figcaption|legend|dt|dd|blockquote)$/.test(tag)) t = el.textContent || '';
        }
        t = t.trim().replace(/\s+/g, ' ').slice(0, 50);
        map.push([Math.round(r.left + sx), Math.round(r.top + sy), Math.round(r.width), Math.round(r.height), tag + (el.id ? '#' + el.id : '') + (cls.length ? '.' + cls.join('.') : ''), t]);
      }
    } catch (er) { /* the screenshot still helps without it */ }
    // Built with Function so no bundler rewrites the import() when this code is copied into the page.
    new Function('u', 'return import(u)')(lib).then(function (m) {
      return m.createContext(d.documentElement, { width: W, height: H, scale: Math.min(1, 1100 / W), quality: 0.8, backgroundColor: bg(), timeout: 8000, workerNumber: 0,
        filter: function (n) { return !(n.nodeType === 1 && n.tagName === 'SCRIPT'); } }).then(function (ctx) {
        // The preview's sandbox blocks the helper frame the library makes for default styles, so give it
        // an empty one: every computed style is then written inline, which is slower but exact.
        ctx.sandbox = { remove: function () {} };
        return m.domToJpeg(ctx).then(function (url) { try { m.destroyContext(ctx); } catch (er) { /* already gone */ } return url; });
      });
    }).then(function (url) { P({ url: url, width: W, height: H, map: map }); }, function (err) { P({ error: String((err && err.message) || err).slice(0, 200) }); });
  });
}

export function forgeAudit(win) {
  var w = win || window, d = w.document;
  var P = function (x) { try { x.forgePreview = 1; w.parent.postMessage(x, '*'); } catch (e) { /* not in a frame */ } };
  var rgb = function (c) { var m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c || ''); return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null; };
  var lum = function (c) { var a = c.slice(0, 3).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
  var name = function (el) {
    var t = (el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.classList.length ? '.' + el.classList[0] : '') + (t ? ' "' + t + '"' : '');
  };
  var bgOf = function (el) {
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
      var s = w.getComputedStyle(n);
      if (s.backgroundImage && s.backgroundImage !== 'none') return null;
      var c = rgb(s.backgroundColor);
      if (c && c[3] >= 0.9) return c;
    }
    return [255, 255, 255, 1];
  };
  function run(tries) {
    var b = d.body;
    if (!b) return;
    if ((b.innerText || '').trim().length < 15 && !b.querySelector('img,svg,canvas,video') && tries < 3) { setTimeout(function () { run(tries + 1); }, 1000); return; }
    var out = [], W = w.innerWidth, H = w.innerHeight;
    var fam = w.getComputedStyle(b).fontFamily.toLowerCase();
    if (/^("?times new roman"?|"?times"?|serif)\s*(,|$)/.test(fam)) out.push('The page uses the browser\'s default serif font: no font is set on body, or the CSS did not load.');
    var plain = 0, pex = '';
    d.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=range]):not([type=color]):not([type=file]),textarea,select,button').forEach(function (el) {
      if (!el.offsetParent) return;
      var s = w.getComputedStyle(el);
      if (s.fontSize === '13.3333px' || /inset|outset/.test(s.borderTopStyle) || /^rgb\((239|240), (239|240), (239|240)\)$/.test(s.backgroundColor)) { plain++; if (!pex) pex = name(el); }
    });
    if (plain) out.push(plain + ' form controls still look like plain browser controls (for example ' + pex + '). Style them with Forge UI or the theme variables.');
    var low = 0, lex = '', seen = 0;
    var els = d.querySelectorAll('h1,h2,h3,h4,h5,p,span,a,li,label,button,td,th,small,strong,em,div');
    for (var i = 0; i < els.length && seen < 500; i++) {
      var el = els[i], own = false;
      for (var k = 0; k < el.childNodes.length; k++) if (el.childNodes[k].nodeType === 3 && el.childNodes[k].textContent.trim()) { own = true; break; }
      if (!own || !el.offsetParent) continue;
      seen++;
      var s = w.getComputedStyle(el), fg = rgb(s.color), bg = bgOf(el);
      if (!fg || !bg || fg[3] < 0.5 || s.opacity === '0') continue;
      var l1 = lum(fg), l2 = lum(bg), ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      var big = parseFloat(s.fontSize) >= 18.6 || (parseFloat(s.fontSize) >= 14 && +s.fontWeight >= 700);
      if (ratio < (big ? 2.2 : 3)) { low++; if (!lex) lex = name(el); }
    }
    if (low) out.push(low + ' pieces of text are hard to read against their background (for example ' + lex + '). Use --text, --text-2 or --text-3 on the theme surfaces.');
    var sw = d.documentElement.scrollWidth;
    if (sw > W + 4) {
      var wide = null;
      d.querySelectorAll('body *').forEach(function (el) { var r = el.getBoundingClientRect(); if (r.right > W + 4 && r.width > 40 && (!wide || r.width > wide.getBoundingClientRect().width)) wide = el; });
      out.push('The page is ' + (sw - W) + 'px wider than the window, so it scrolls sideways' + (wide ? ' (' + name(wide) + ')' : '') + '.');
    }
    var huge = null;
    d.querySelectorAll('body *').forEach(function (el) {
      if (huge) return;
      var s = w.getComputedStyle(el), r = el.getBoundingClientRect();
      if (s.backgroundImage !== 'none' && /gradient/.test(s.backgroundImage) && (r.width > W * 1.6 || r.height > H * 2.5) && /absolute|fixed/.test(s.position)) huge = el;
    });
    if (huge) out.push('A very large decorative shape (' + name(huge) + ') spills far past the window. Keep decorations inside the screen.');
    var txt = (b.innerText || '').trim();
    if (txt.length < 15 && !b.querySelector('img,svg,canvas,video')) out.push('The page shows almost nothing.');
    var broken = [].filter.call(d.images, function (im) { return im.complete && !im.naturalWidth && im.getAttribute('src'); });
    if (broken.length) out.push(broken.length + ' image' + (broken.length > 1 ? 's' : '') + ' did not load (' + String(broken[0].getAttribute('src')).slice(0, 80) + ').');
    var known = {}, take = function (rules) {
      for (var r = 0; r < rules.length; r++) {
        if (rules[r].cssRules) take(rules[r].cssRules);
        var sel = rules[r].selectorText, m, re = /\.(-?[_a-zA-Z][\w-]*)/g;
        if (sel) while ((m = re.exec(sel))) known[m[1]] = 1;
      }
    };
    for (var j = 0; j < d.styleSheets.length; j++) { try { take(d.styleSheets[j].cssRules); } catch (e) { /* another origin's sheet */ } }
    var miss = [];
    d.querySelectorAll('[class]').forEach(function (el) {
      if (el.closest('svg')) return;
      el.classList.forEach(function (c) { if (!known[c] && !/^(js-|is-|has-)/.test(c) && miss.indexOf(c) < 0) miss.push(c); });
    });
    if (miss.length) out.push('These classes are on the page but no CSS uses them: .' + miss.slice(0, 12).join(', .') + '.');
    // AI-template habits that hide behind classes (Impeccable's detector, rewritten for the page)
    var PIC = /\p{Extended_Pictographic}/u, act = d.activeElement, all = d.querySelectorAll('body *');
    var gt = 0, gex = '', side = 0, sex = '', glow = 0, glex = '', tiny = 0, tex = '', emo = 0, eex = '';
    var flat = 0, fex = '', wrap = 0, wex = '', hollow = null;
    for (var q = 0; q < all.length && q < 4000; q++) {
      var e = all[q];
      if (!e.offsetParent || e.closest('svg')) continue;
      var cs = w.getComputedStyle(e), txt0 = (e.textContent || '').trim(), r0 = e.getBoundingClientRect();
      // A coloured shape with a width but no height never shows: a chart bar whose height never applied.
      var fill = rgb(cs.backgroundColor);
      if (fill && fill[3] > 0.3 && !txt0 && !e.children.length && e.tagName !== 'HR' && r0.height < 1 && r0.width >= 4) { flat++; if (!fex) fex = name(e); }
      // A short label or date that breaks onto two lines ("Oct 12," then "2026"): squeezed by its row.
      if (txt0.length >= 5 && txt0.length <= 18 && /\s/.test(txt0) && txt0.split(/\s+/).length <= 3 && !e.children.length && cs.whiteSpace === 'normal' &&
        parseFloat(cs.fontSize) < 22 && !/^(P|LI|TD|TH|H1|H2|OPTION)$/.test(e.tagName) && r0.height > (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5) * 1.7) { wrap++; if (!wex) wex = name(e) + ' "' + txt0 + '"'; }
      // A big box that holds almost nothing (a tall hero with one button in it).
      if (!hollow && r0.height >= 260 && r0.width >= 300 && e !== b && !/^(MAIN|FORM|UL|OL|TABLE)$/.test(e.tagName) && cs.backgroundImage === 'none') {
        var leaves = e.querySelectorAll('h1,h2,h3,h4,p,li,img,svg,canvas,video,input,select,textarea,button,a,table,label'), area = 0, n0 = 0;
        for (var z0 = 0; z0 < leaves.length && n0 < 6; z0++) { var lr = leaves[z0].getBoundingClientRect(); if (lr.width && lr.height) { n0++; area += lr.width * lr.height; } }
        if (n0 >= 1 && n0 <= 3 && area < r0.width * r0.height * 0.06) hollow = e;
      }
      if ((cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text') && txt0) { gt++; if (!gex) gex = name(e); }
      if ((parseFloat(cs.borderLeftWidth) || 0) >= 2 && cs.borderLeftStyle !== 'none' && (parseFloat(cs.borderTopWidth) || 0) < 1 && (parseFloat(cs.borderRightWidth) || 0) < 1 && (parseFloat(cs.borderTopRightRadius) || 0) > 2) { side++; if (!sex) sex = name(e); }
      if (e !== act && cs.boxShadow && cs.boxShadow !== 'none') {
        var layers = cs.boxShadow.split(/,(?![^(]*\))/);
        for (var y = 0; y < layers.length; y++) {
          var mm = /^\s*(rgba?\([^)]*\))\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/.exec(layers[y]), gc = mm && rgb(mm[1]);
          if (gc && +mm[2] === 0 && +mm[3] === 0 && +mm[4] >= 8 && gc[3] > 0.15 && Math.max(gc[0], gc[1], gc[2]) - Math.min(gc[0], gc[1], gc[2]) > 40) { glow++; if (!glex) glex = name(e); break; }
        }
      }
      var ownText = false;
      for (var z = 0; z < e.childNodes.length; z++) if (e.childNodes[z].nodeType === 3 && e.childNodes[z].textContent.trim()) { ownText = true; break; }
      if (ownText && parseFloat(cs.fontSize) < 12 && cs.visibility !== 'hidden') { tiny++; if (!tex) tex = name(e); }
      if (/^(BUTTON|A)$/.test(e.tagName) && PIC.test(Array.from(txt0).slice(0, 1).join(''))) { emo++; if (!eex) eex = name(e); }
    }
    var nest = null;
    d.querySelectorAll('.card .card,.card .panel,.panel .card,.card .tile,.tile .card').forEach(function (e) {
      if (nest || !e.offsetParent) return;
      var cs = w.getComputedStyle(e), bc = rgb(cs.borderTopColor);
      if ((parseFloat(cs.borderTopWidth) || 0) >= 1 && bc && bc[3] > 0.05 && (parseFloat(cs.borderTopLeftRadius) || 0) > 2) nest = e;
    });
    if (gt) out.push('Gradient text on the page (' + gex + '). Use plain text with more weight or size, or the accent colour.');
    if (glow) out.push(glow + ' element' + (glow > 1 ? 's have' : ' has') + ' a coloured glow (' + glex + '). Use no shadow, or a soft offset shadow such as var(--shadow).');
    if (side) out.push(side + ' rounded box' + (side > 1 ? 'es have' : ' has') + ' a thick border down one side (' + sex + '). Use a full border, a tinted background or a leading icon.');
    if (nest) out.push('A card sits inside another card (' + name(nest) + '). Keep one card and divide its inside with spacing or a divider.');
    if (emo >= 2) out.push(emo + ' buttons or links start with an emoji (' + eex + '). Use Forge UI icons: <i class="icon icon-plus" aria-hidden="true"></i>.');
    if (tiny >= 2) out.push(tiny + ' pieces of text are smaller than 12px (' + tex + '). Use at least 13px.');
    if (flat) out.push(flat + ' coloured shape' + (flat > 1 ? 's have' : ' has') + ' no height, so ' + (flat > 1 ? 'they do' : 'it does') + ' not show (' + fex + '). If these are chart bars, give each bar a height in a box with a fixed height (for example the .bars chart in Forge UI).');
    if (wrap >= 2) out.push(wrap + ' short labels break onto two lines (for example ' + wex + '). Give them room in their row, or white-space: nowrap.');
    if (hollow) out.push('A large area (' + name(hollow) + ', ' + Math.round(hollow.getBoundingClientRect().height) + 'px tall) holds almost nothing. Fill it with the main content or make it much smaller.');
    P({ type: 'audit', issues: out.slice(0, 12) });
  }
  w.__forgeAudit = function () { run(3); };
  // A compiled app starts after its packages load: look once it has started (or after 40 s).
  var go = function (n) {
    if (d.querySelector('script[data-forge-bundle]') && !d.documentElement.hasAttribute('data-forge-started') && n < 40) { setTimeout(function () { go(n + 1); }, 1000); return; }
    setTimeout(function () { run(0); }, 1200);
  };
  w.addEventListener('load', function () { go(0); });
}

function errorPage(message) {
  return '<!doctype html><html><head><meta charset="utf-8"><' + SCR + '>' + CAPTURE + '</' + SCR + '>' +
    '<style>body{margin:0;font:14px/1.5 system-ui,sans-serif;background:#1a0f0c;color:#ffd9cc;padding:24px}pre{white-space:pre-wrap;font:12.5px/1.6 ui-monospace,monospace;background:#0f0a08;border:1px solid #5a2a1c;border-radius:8px;padding:14px}</style>' +
    '</head><body><b>The preview could not be built</b><pre id="e"></pre><' + SCR + '>document.getElementById("e").textContent=' + JSON.stringify(message) + ';' +
    'parent.postMessage({forgePreview:1,type:"error",message:' + JSON.stringify(message) + '},"*");parent.postMessage({forgePreview:1,type:"watched"},"*")</' + SCR + '></body></html>';
}

// Compile the module graph that starts at `entry` into one inline script.
async function bundleModules(files, entry, rootDir, opts) {
  const { transform } = await loadSucrase();
  const defs = {}, externals = {}, order = [entry], seen = new Set([entry]);
  const deps = depsFor(files, entry);
  for (let i = 0; i < order.length; i++) {
    const p = order[i], src = files[p];
    const map = {};
    if (/\.css$/i.test(p)) { defs[p] = { kind: 'css', body: src, map: map }; continue; }
    if (/\.json$/i.test(p)) { defs[p] = { kind: 'json', body: src, map: map }; continue; }
    if (ASSET_RE.test(p)) { defs[p] = { kind: 'asset', body: /\.svg$/i.test(p) ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src) : '', map: map }; continue; }
    const isTs = /\.tsx?$/i.test(p);
    const prepared = src.replace(/\bimport\.meta\.env\b/g, '__forgeEnv').replace(/\bimport\.meta\.url\b/g, 'location.href').replace(/\bimport\.meta\.hot\b/g, 'undefined');
    let code;
    try {
      code = transform(prepared, {
        transforms: isTs ? ['typescript', 'jsx', 'imports'] : ['jsx', 'imports'],
        jsxRuntime: 'automatic', production: true, filePath: p, keepUnusedImports: false
      }).code;
    } catch (e) {
      throw new Error('Syntax error in ' + p + ': ' + (e && e.message ? e.message : e));
    }
    const re = /\brequire\(\s*(['"])([^'"]+)\1\s*\)/g;
    let m;
    while ((m = re.exec(code))) {
      const spec = m[2];
      if (spec in map) continue;
      if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('@/')) {
        const r = resolveLocal(files, dirname(p), spec, rootDir);
        if (!r) throw new Error('Cannot find "' + spec + '" imported by ' + p);
        map[spec] = r;
        if (!seen.has(r)) { seen.add(r); order.push(r); }
      } else {
        map[spec] = '#' + spec;
        if (!(spec in externals)) externals[spec] = true;
      }
    }
    defs[p] = { kind: 'js', body: code, map: map };
  }
  const pins = ['react', 'react-dom'].filter(n => deps[n] && Object.keys(externals).some(s => pkgName(s) === n || s.startsWith('react')))
    .map(n => n + '@' + cleanVersion(deps[n])).filter(x => !/@$/.test(x));
  const ext = {};
  Object.keys(externals).forEach(s => { ext[s] = externalUrl(s, deps, pins); });
  // Packages Forge has already downloaded go in as data: URLs (engine/vendor.js), so the page starts at once.
  let inlined = 0;
  if (opts && opts.packages && Object.keys(ext).length) {
    try {
      const got = await opts.packages(Object.keys(ext).map(s => ext[s]));
      Object.keys(ext).forEach(s => { const d = got && got.get(ext[s]); if (d) { ext[s] = d; inlined++; } });
    } catch (e) { /* the page loads them from esm.sh itself */ }
  }

  let out = 'var process={env:{NODE_ENV:"development"}};var __forgeEnv=' + JSON.stringify(viteEnv(files, rootDir)) + ';\n';
  out += 'var EXT=' + JSON.stringify(ext) + ',ext={};\n';
  out += 'try{await Promise.all(Object.keys(EXT).map(function(k){return import(EXT[k]).then(function(m){var o=Object.assign({},m);o.__esModule=true;o.default=("default" in m)?m.default:m;ext[k]=o})}))}' +
    'catch(e){throw new Error("Could not load an npm package from esm.sh: "+(e&&e.message||e))}\n';
  out += 'var defs={};\n';
  for (const p of order) {
    const d = defs[p];
    const mapJson = JSON.stringify(d.map);
    let fn;
    if (d.kind === 'css') fn = 'function(require,module,exports){var s=document.createElement("style");s.setAttribute("data-file",' + JSON.stringify(p) + ');s.textContent=' + JSON.stringify(d.body) + ';document.head.appendChild(s)}';
    else if (d.kind === 'json') fn = 'function(require,module,exports){module.exports=JSON.parse(' + JSON.stringify(d.body) + ')}';
    else if (d.kind === 'asset') fn = 'function(require,module,exports){module.exports={__esModule:true,default:' + JSON.stringify(d.body) + '}}';
    else fn = 'function(require,module,exports){\n' + d.body + '\n}';
    out += 'defs[' + JSON.stringify(p) + ']=[' + fn + ',' + mapJson + '];\n';
  }
  out += 'var cache={};function load(id){if(cache[id])return cache[id].exports;var d=defs[id];var module={exports:{}};cache[id]=module;' +
    'd[0](function(spec){var t=d[1][spec];if(t==null)throw new Error("Cannot find module \\""+spec+"\\" from "+id);if(t.charAt(0)==="#")return ext[t.slice(1)];return load(t)},module,module.exports);return module.exports}\n';
  out += 'load(' + JSON.stringify(entry) + ');\n';
  out += 'try{document.documentElement.setAttribute("data-forge-started","");parent.postMessage({forgePreview:1,type:"started"},"*")}catch(e){}\n';
  return { script: out, externals: Object.keys(ext), modules: order.length, inlined: inlined };
}

/** The project's sample data (backend/sample-data.json, see FORGE.md) for the preview's fake backend, or null. */
export function sampleData(files) {
  const p = ['backend/sample-data.json', 'server/sample-data.json', 'sample-data.json'].find(x => files[x] != null)
    || Object.keys(files).find(x => /(^|\/)sample-data\.json$/.test(x) && !/node_modules/.test(x));
  if (!p) return null;
  try {
    const v = JSON.parse(files[p]);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch (e) {
    return null;
  }
}

/**
 * Build the preview page. Returns {html, kind, entry, backend, note}.
 * kind: 'none' (nothing to show), 'static' or 'bundled'.
 */
/** The esm.sh URLs of a React project's main packages, known before any code is compiled, to download early. */
export function packageUrls(files) {
  const entry = findEntry(files || {});
  if (!entry) return [];
  const deps = depsFor(files, entry);
  if (!deps.react || !deps['react-dom']) return [];
  const pins = ['react', 'react-dom'].map(n => n + '@' + cleanVersion(deps[n])).filter(x => !/@$/.test(x));
  return ['react', 'react/jsx-runtime', 'react-dom/client'].map(s => externalUrl(s, deps, pins));
}

/**
 * opts.packages: async (urls) => Map(url -> data: URL), the packages Forge has downloaded (engine/vendor.js).
 * opts.saved: what the app saved at its last reload ({ local, session, mock }), kept by Forge for the project.
 */
export async function buildPreview(files, opts) {
  const entry = findEntry(files);
  const backend = hasBackend(files);
  if (!entry) return { html: '', kind: 'none', entry: null, backend: backend };
  const rootDir = dirname(entry);
  let html = files[entry];
  let kind = 'static', inlined = 0, packages = 0;
  try {
    // Stylesheets
    html = html.replace(/<link\b[^>]*>/gi, tag => {
      if (!/rel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
      const href = attr(tag, 'href');
      if (!isLocalRef(href) && !(href && href.startsWith('/') && !href.startsWith('//'))) return tag;
      const p = resolveLocal(files, rootDir, href.split(/[?#]/)[0], rootDir);
      return p ? '<style data-file="' + p + '">\n' + files[p].replace(/<\/style/gi, '<\\/style') + '\n</style>' : tag;
    });
    // Scripts with a local src
    const scriptRe = new RegExp('<' + SCR + '\\b([^>]*)>\\s*</' + SCR + '>', 'gi');
    const jobs = [];
    html = html.replace(scriptRe, (tag, attrs) => {
      const src = attr(tag, 'src');
      if (!src || !(isLocalRef(src) || (src.startsWith('/') && !src.startsWith('//')))) return tag;
      const p = resolveLocal(files, rootDir, src.split(/[?#]/)[0], rootDir);
      if (!p) return tag;
      const isModule = /type\s*=\s*["']?module/i.test(attrs);
      const needsBundle = isModule && (/\.(jsx|tsx|ts)$/i.test(p) || /^\s*import\s|\bfrom\s+['"]/m.test(files[p]));
      if (!needsBundle) return '<' + SCR + (isModule ? ' type="module"' : '') + ' data-file="' + p + '">\n' + escScript(files[p]) + '\n</' + SCR + '>';
      const mark = '\u0000FORGE_BUNDLE_' + jobs.length + '\u0000';
      jobs.push({ mark: mark, entry: p });
      return mark;
    });
    for (const job of jobs) {
      const b = await bundleModules(files, job.entry, rootDir, opts);
      kind = 'bundled'; inlined += b.inlined; packages += b.externals.length;
      html = html.replace(job.mark, () => '<' + SCR + ' type="module" data-forge-bundle>\n' + escScript(b.script) + '</' + SCR + '>');
    }
  } catch (e) {
    return { html: errorPage(e && e.message ? e.message : String(e)), kind: 'error', entry: entry, backend: backend, error: e && e.message };
  }
  const saved = (opts && opts.saved) || {};
  const J = v => JSON.stringify(v == null ? null : v).replace(/</g, '\\u003c');
  const capture = '<' + SCR + '>(' + forgeStorage.toString() + ')(window,' + J({ local: saved.local || null, session: saved.session || null }) + ')</' + SCR + '>' +
    (backend ? '<' + SCR + '>(' + forgeMock.toString() + ')(window,' + J(sampleData(files)) + ',' + J(saved.mock || null) + ')</' + SCR + '>' : '') +
    '<' + SCR + '>' + CAPTURE + '</' + SCR + '><' + SCR + '>(' + forgeWatch.toString() + ')()</' + SCR + '><' + SCR + '>(' + forgeAudit.toString() + ')()</' + SCR + '>' +
    '<' + SCR + '>(' + forgeShot.toString() + ')(window,' + JSON.stringify((opts && opts.shotLib) || SHOT_LIB) + ')</' + SCR + '>' +
    '<' + SCR + '>(' + forgeTest.toString() + ')()</' + SCR + '>' +
    (kind === 'bundled' ? LOADING_STYLE : '');
  if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + capture);
  else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, m => m + '<head>' + capture + '</head>');
  else html = capture + html;
  return { html: html, kind: kind, entry: entry, backend: backend, inlined: inlined, packages: packages };
}

/**
 * Is this failed request aimed at the project's own backend? The browser preview has no backend,
 * so those failures are expected and are not sent to the model to fix.
 */
export function isBackendRequest(url) {
  const u = String(url || '');
  if (/^https?:\/\/esm\.sh\//.test(u)) return false;
  if (/^\/(?!\/)/.test(u) || /^(?:\.\.?\/)?api\//.test(u)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?\//.test(u)) return true;
  if (/^https?:\/\/[^/]+\/api\//.test(u) && typeof location !== 'undefined' && u.startsWith(location.origin)) return true;
  return false;
}
