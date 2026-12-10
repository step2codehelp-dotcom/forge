// Builds the browser preview for a project (plan section 9.3). The preview runs in a sandboxed
// iframe without allow-same-origin. Plain HTML/CSS/JS is inlined; a React (Vite) frontend is
// compiled in the browser with Sucrase and its npm packages are loaded from esm.sh.
// A small script inside the preview reports errors and failed requests to the app.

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

function errorPage(message) {
  return '<!doctype html><html><head><meta charset="utf-8"><' + SCR + '>' + CAPTURE + '</' + SCR + '>' +
    '<style>body{margin:0;font:14px/1.5 system-ui,sans-serif;background:#1a0f0c;color:#ffd9cc;padding:24px}pre{white-space:pre-wrap;font:12.5px/1.6 ui-monospace,monospace;background:#0f0a08;border:1px solid #5a2a1c;border-radius:8px;padding:14px}</style>' +
    '</head><body><b>The preview could not be built</b><pre id="e"></pre><' + SCR + '>document.getElementById("e").textContent=' + JSON.stringify(message) + ';' +
    'parent.postMessage({forgePreview:1,type:"error",message:' + JSON.stringify(message) + '},"*")</' + SCR + '></body></html>';
}

// Compile the module graph that starts at `entry` into one inline script.
async function bundleModules(files, entry, rootDir) {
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
  return { script: out, externals: Object.keys(ext), modules: order.length };
}

/**
 * Build the preview page. Returns {html, kind, entry, backend, note}.
 * kind: 'none' (nothing to show), 'static' or 'bundled'.
 */
export async function buildPreview(files) {
  const entry = findEntry(files);
  const backend = hasBackend(files);
  if (!entry) return { html: '', kind: 'none', entry: null, backend: backend };
  const rootDir = dirname(entry);
  let html = files[entry];
  let kind = 'static';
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
      const b = await bundleModules(files, job.entry, rootDir);
      kind = 'bundled';
      html = html.replace(job.mark, () => '<' + SCR + ' type="module">\n' + escScript(b.script) + '</' + SCR + '>');
    }
  } catch (e) {
    return { html: errorPage(e && e.message ? e.message : String(e)), kind: 'error', entry: entry, backend: backend, error: e && e.message };
  }
  const capture = '<' + SCR + '>' + CAPTURE + '</' + SCR + '>';
  if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + capture);
  else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, m => m + '<head>' + capture + '</head>');
  else html = capture + html;
  return { html: html, kind: kind, entry: entry, backend: backend };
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
