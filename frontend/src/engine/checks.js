// Checks before handing a project over (plan section 9.2). They read the files only; nothing runs.
// Each problem: {check, file, message}. Failed checks go back to the model as a fix round.
import { missingClasses } from './look.js';

const JS_FILE = /\.(jsx?|tsx?|mjs|cjs)$/i;
const NODE_BUILTINS = new Set(['assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console', 'constants', 'crypto', 'dgram', 'diagnostics_channel', 'dns', 'domain', 'events', 'fs', 'http', 'http2', 'https', 'inspector', 'module', 'net', 'os', 'path', 'perf_hooks', 'process', 'punycode', 'querystring', 'readline', 'repl', 'stream', 'string_decoder', 'sqlite', 'sys', 'test', 'timers', 'tls', 'trace_events', 'tty', 'url', 'util', 'v8', 'vm', 'wasi', 'worker_threads', 'zlib']);
const PY_STDLIB = new Set(('__future__ abc argparse array ast asyncio base64 bisect builtins calendar collections concurrent configparser contextlib contextvars copy csv ctypes dataclasses datetime decimal difflib email enum errno fnmatch fractions functools gc getpass glob gzip hashlib heapq hmac html http imaplib importlib inspect io ipaddress itertools json keyword logging lzma math mimetypes multiprocessing numbers operator os pathlib pickle platform pprint queue random re sched secrets select shelve shlex shutil signal smtplib socket socketserver sqlite3 ssl stat statistics string struct subprocess sys tempfile textwrap threading time timeit tkinter token tomllib traceback types typing unicodedata unittest urllib uuid venv warnings weakref xml zipfile zoneinfo').split(' '));
// Import name -> package name on PyPI, for the common cases where they differ.
const PY_PACKAGE = { dotenv: 'python-dotenv', jwt: 'pyjwt', yaml: 'pyyaml', PIL: 'pillow', bs4: 'beautifulsoup4', sklearn: 'scikit-learn', cv2: 'opencv-python', multipart: 'python-multipart', jose: 'python-jose', dateutil: 'python-dateutil', psycopg2: 'psycopg2-binary', starlette: 'fastapi', pydantic: 'fastapi', pydantic_core: 'fastapi', anyio: 'fastapi' };
const VITE_BUILTIN_ENV = new Set(['MODE', 'DEV', 'PROD', 'SSR', 'BASE_URL', 'NODE_ENV']);
const RESOLVE_EXT = ['', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.json', '.css', '/index.js', '/index.jsx', '/index.ts', '/index.tsx'];

const dirname = p => (p.lastIndexOf('/') >= 0 ? p.slice(0, p.lastIndexOf('/')) : '');
function join(base, rel) {
  const out = [];
  for (const part of (base ? base.split('/') : []).concat(rel.split('/'))) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!out.length) return null; out.pop(); } else out.push(part);
  }
  return out.join('/');
}
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
function nearest(files, path, name) {
  let dir = dirname(path);
  for (;;) {
    const p = (dir ? dir + '/' : '') + name;
    if (files[p] != null) return p;
    if (!dir) return null;
    dir = dirname(dir);
  }
}
function pkgName(spec) {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}
function jsImports(src) {
  const out = [];
  const code = stripComments(src);
  const re = /(?:\bimport\s+(?:[^'"`;]*?\sfrom\s+)?|\bexport\s+[^'"`;]*?\sfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*)(['"])([^'"\n]+)\1/g;
  let m;
  while ((m = re.exec(code))) out.push(m[2]);
  return out;
}
function viteRoot(files, path) {
  // A file under frontend/ in a Vite project resolves "/x" from the folder holding index.html.
  const html = nearest(files, path, 'index.html');
  return html ? dirname(html) : '';
}

function checkLocalImports(files, problems) {
  for (const p of Object.keys(files)) {
    if (JS_FILE.test(p)) {
      for (const spec of jsImports(files[p])) {
        if (!(spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('@/'))) continue;
        const clean = spec.split(/[?#]/)[0];
        const base = clean.startsWith('/') ? join(viteRoot(files, p), clean.slice(1)) : clean.startsWith('@/') ? join(viteRoot(files, p), 'src/' + clean.slice(2)) : join(dirname(p), clean);
        if (base == null || !RESOLVE_EXT.some(e => files[base + e] != null)) {
          const pub = clean.startsWith('/') ? join(viteRoot(files, p), 'public/' + clean.slice(1)) : null;
          if (!(pub && files[pub] != null)) problems.push({ check: 'imports', file: p, message: 'imports "' + spec + '", but that file does not exist.' });
        }
      }
    } else if (/\.html?$/i.test(p)) {
      const re = /<(?:script|link)\b[^>]*\s(?:src|href)\s*=\s*["']([^"']+)["']/gi;
      let m;
      while ((m = re.exec(files[p]))) {
        const ref = m[1].split(/[?#]/)[0];
        if (!ref || /^(?:[a-z]+:|\/\/|#|data:)/i.test(ref) || /\.(ico|png|svg|jpe?g|webp|gif)$/i.test(ref)) continue;
        const base = ref.startsWith('/') ? join(dirname(p), ref.slice(1)) : join(dirname(p), ref);
        const pub = ref.startsWith('/') ? join(dirname(p), 'public/' + ref.slice(1)) : null;
        if (base == null || (files[base] == null && !(pub && files[pub] != null))) problems.push({ check: 'imports', file: p, message: 'links to "' + m[1] + '", but that file does not exist.' });
      }
    } else if (/\.py$/i.test(p)) {
      const re = /^\s*from\s+(\.+)([\w.]*)\s+import\s/gm;
      let m;
      while ((m = re.exec(files[p]))) {
        let dir = dirname(p);
        for (let i = 1; i < m[1].length; i++) dir = dirname(dir);
        const mod = m[2] ? join(dir, m[2].replace(/\./g, '/')) : dir;
        if (mod == null || (files[mod + '.py'] == null && files[mod + '/__init__.py'] == null && m[2])) problems.push({ check: 'imports', file: p, message: 'imports "' + m[1] + m[2] + '", but that module does not exist.' });
      }
    }
  }
}

// A component file nothing imports is a feature that was never wired in (a ConfirmDelete.jsx while delete
// never asks first). Only components: pages and utilities may be entry points or kept on purpose.
function checkUnusedComponents(files, problems) {
  const used = new Set();
  for (const p of Object.keys(files)) {
    if (!JS_FILE.test(p)) continue;
    for (const spec of jsImports(files[p])) {
      if (!(spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('@/'))) continue;
      const clean = spec.split(/[?#]/)[0];
      const base = clean.startsWith('/') ? join(viteRoot(files, p), clean.slice(1)) : clean.startsWith('@/') ? join(viteRoot(files, p), 'src/' + clean.slice(2)) : join(dirname(p), clean);
      if (base == null) continue;
      const hit = RESOLVE_EXT.map(e => base + e).find(x => files[x] != null);
      if (hit) used.add(hit);
    }
  }
  for (const p of Object.keys(files)) {
    if (!/(^|\/)components\/(?:[^/]+\/)*[A-Z][\w-]*\.(jsx|tsx)$/.test(p) || /\.(test|spec|stories)\./.test(p) || used.has(p)) continue;
    problems.push({ check: 'imports', file: p, message: 'is a component that no file imports, so the app never shows it. Use it where it belongs (for example in App.jsx), or delete the file if it is not needed.' });
  }
}

// Text a model leaves in place of a screen it did not build ("This section is under construction").
const PLACEHOLDER = /\b(under construction|not (?:yet )?implemented|to be implemented|lorem ipsum|work in progress|(?:this|the) (?:section|page|view|screen|feature) is (?:still )?(?:being built|empty|coming)|placeholder (?:text|content|section|page))\b/i;
const UI_FILE = /\.(jsx|tsx|vue|svelte|html?)$/;
function checkPlaceholders(files, problems) {
  for (const p of Object.keys(files)) {
    if (!UI_FILE.test(p) || /(^|\/)(backend|server|api|test|tests|__tests__)\//.test(p) || /\.(test|spec|stories)\./.test(p)) continue;
    const text = String(files[p]).replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    const m = PLACEHOLDER.exec(text);
    if (!m) continue;
    problems.push({ check: 'unfinished', file: p, message: 'shows a placeholder ("' + m[1] + '") instead of a working screen. Build that part for real with the app\'s data, or take it out of the navigation so every section the user can open works.' });
  }
}

function checkPackages(files, problems) {
  const localPy = new Set(Object.keys(files).filter(p => /\.py$/.test(p)).map(p => p.split('/')[0].replace(/\.py$/, '')));
  for (const p of Object.keys(files)) {
    if (JS_FILE.test(p) && !/(^|\/)(vite|vitest|jest|eslint|postcss|tailwind)\.config\./.test(p)) {
      const pj = nearest(files, p, 'package.json');
      if (!pj) continue;   // a plain script with no package.json uses CDN or nothing
      let deps;
      try { const j = JSON.parse(files[pj]); deps = Object.assign({}, j.dependencies, j.devDependencies, j.peerDependencies); } catch (e) { problems.push({ check: 'packages', file: pj, message: 'is not valid JSON.' }); continue; }
      for (const spec of jsImports(files[p])) {
        if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('@/') || /^[a-z]+:/.test(spec) || /^https?:/.test(spec)) continue;
        const name = pkgName(spec);
        if (NODE_BUILTINS.has(name) || NODE_BUILTINS.has(spec)) continue;
        if (!(name in deps)) problems.push({ check: 'packages', file: p, message: 'uses the package "' + name + '", which is missing from ' + pj + '.' });
      }
    } else if (/\.py$/.test(p)) {
      const req = nearest(files, p, 'requirements.txt');
      if (!req) continue;
      const have = new Set(files[req].split('\n').map(l => l.split('#')[0].trim().split(/[<>=!~;\[ ]/)[0].toLowerCase().replace(/_/g, '-')).filter(Boolean));
      const re = /^\s*(?:from\s+([A-Za-z_][\w]*)[\w.]*\s+import|import\s+([A-Za-z_][\w]*))/gm;
      let m;
      while ((m = re.exec(files[p]))) {
        const mod = m[1] || m[2];
        if (PY_STDLIB.has(mod) || localPy.has(mod) || mod === 'tests') continue;
        const pkg = (PY_PACKAGE[mod] || mod).toLowerCase().replace(/_/g, '-');
        if (!have.has(pkg)) problems.push({ check: 'packages', file: p, message: 'imports "' + mod + '", but ' + (PY_PACKAGE[mod] || mod) + ' is missing from ' + req + '.' });
      }
    }
  }
}

function checkPorts(files, problems) {
  let backend = null, where = '';
  for (const p of Object.keys(files)) {
    if (!/^(server|backend|api)\/.*\.(js|ts|mjs)$/.test(p)) continue;
    const m = /process\.env\.PORT\s*(?:\|\||\?\?)\s*(\d{2,5})/.exec(files[p]) || /\.listen\(\s*(\d{2,5})/.exec(files[p]);
    if (m) { backend = m[1]; where = p; break; }
  }
  const env = files['.env.example'];
  if (env && backend) {
    const m = /^\s*PORT\s*=\s*(\d+)/m.exec(env);
    if (m && m[1] !== backend) problems.push({ check: 'ports', file: '.env.example', message: 'sets PORT=' + m[1] + ', but ' + where + ' defaults to ' + backend + '.' });
  }
  if (!backend) return;
  for (const p of Object.keys(files)) {
    if (/^(server|backend|api|test|tests)\//.test(p) || !/\.(jsx?|tsx?|mjs|html)$/.test(p)) continue;
    const re = /https?:\/\/(?:localhost|127\.0\.0\.1):(\d{2,5})/g;
    let m;
    while ((m = re.exec(files[p]))) {
      if (m[1] === backend) continue;
      if (/vite\.config/.test(p) && /\$\{/.test(files[p].slice(m.index - 5, m.index + 40))) continue;
      if (['5173', '4173'].includes(m[1]) && !/fetch|axios|proxy|API/i.test(files[p].slice(Math.max(0, m.index - 80), m.index))) continue;
      problems.push({ check: 'ports', file: p, message: 'calls the backend on port ' + m[1] + ', but the backend listens on ' + backend + ' (' + where + ').' });
    }
  }
}

function checkEnv(files, problems) {
  const examples = Object.keys(files).filter(p => /(^|\/)\.env\.example$/.test(p));
  const declared = new Set();
  examples.forEach(p => files[p].split('\n').forEach(l => { const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(l); if (m) declared.add(m[1]); }));
  const used = new Map();
  const add = (name, file) => { if (!VITE_BUILTIN_ENV.has(name) && !used.has(name)) used.set(name, file); };
  for (const p of Object.keys(files)) {
    if (/(^|\/)(test|tests)\//.test(p) || /\.(test|spec)\./.test(p)) continue;
    const src = files[p];
    let m;
    if (JS_FILE.test(p)) {
      const re = /process\.env\.([A-Za-z_][A-Za-z0-9_]*)|process\.env\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]|import\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g;
      while ((m = re.exec(src))) add(m[1] || m[2] || m[3], p);
    } else if (/\.py$/.test(p)) {
      const re = /os\.environ\.get\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]|os\.environ\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]|os\.getenv\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g;
      while ((m = re.exec(src))) add(m[1] || m[2] || m[3], p);
    }
  }
  if (!used.size) return;
  if (!examples.length) { problems.push({ check: 'env', file: '.env.example', message: 'is missing. The code reads ' + Array.from(used.keys()).join(', ') + '.' }); return; }
  used.forEach((file, name) => { if (!declared.has(name)) problems.push({ check: 'env', file: file, message: 'reads the environment variable ' + name + ', which is missing from .env.example.' }); });
}

function checkReadme(files, problems) {
  const readme = files['README.md'];
  if (!readme) return;
  const scripts = new Set();
  Object.keys(files).filter(p => /(^|\/)package\.json$/.test(p)).forEach(p => { try { Object.keys(JSON.parse(files[p]).scripts || {}).forEach(s => scripts.add(s)); } catch (e) { /* reported elsewhere */ } });
  const seen = new Set();
  let m;
  const re = /\bnpm\s+(?:run\s+([\w:.-]+)|(start|test))\b/g;
  while ((m = re.exec(readme))) {
    const s = m[1] || m[2];
    if (seen.has(s)) continue;
    seen.add(s);
    if (!scripts.has(s)) problems.push({ check: 'readme', file: 'README.md', message: 'says "npm ' + (m[1] ? 'run ' : '') + s + '", but no package.json has a "' + s + '" script.' });
  }
  const re2 = /\bpython3?\s+(?!-m\b)([\w./-]+\.py)\b/g;
  while ((m = re2.exec(readme))) if (files[m[1]] == null) problems.push({ check: 'readme', file: 'README.md', message: 'runs "' + m[1] + '", but that file does not exist.' });
  if (/pip install -r requirements\.txt/.test(readme) && files['requirements.txt'] == null) problems.push({ check: 'readme', file: 'README.md', message: 'installs requirements.txt, but that file does not exist.' });
}

/** Run every check. Returns the problems (at most 20). */
// What a JavaScript file exports: names, whether it has a default, and whether it can't be known
// (export * or CommonJS), in which case nothing is reported.
function exportsOf(src) {
  const code = stripComments(src), names = new Set();
  let def = /\bexport\s+default\b/.test(code), open = /\bexport\s*\*\s*from\b|\bmodule\.exports\b|\bexports\.[\w$]+\s*=/.test(code);
  let m;
  const decl = /\bexport\s+(?:declare\s+)?(?:async\s+)?(?:function\s*\*?|class|const|let|var|enum|type|interface)\s+([A-Za-z_$][\w$]*)/g;
  while ((m = decl.exec(code))) names.add(m[1]);
  const destr = /\bexport\s+(?:const|let|var)\s*\{([^}]*)\}/g;
  while ((m = destr.exec(code))) m[1].split(',').forEach(x => { const n = x.split(':').pop().split('=')[0].trim(); if (n) names.add(n); });
  const list = /\bexport\s*(?:type\s*)?\{([^}]*)\}/g;
  while ((m = list.exec(code))) m[1].split(',').forEach(x => { const n = x.trim().split(/\s+as\s+/).pop().trim(); if (n === 'default') def = true; else if (n) names.add(n); });
  const starAs = /\bexport\s*\*\s*as\s+([A-Za-z_$][\w$]*)/g;
  while ((m = starAs.exec(code))) names.add(m[1]);
  return { names: names, def: def, open: open };
}
// A named import the other file doesn't export: in the browser preview the name is just undefined, so the app
// fails later with "Cannot read properties of undefined". Only local files; packages are not checked.
function checkNamedImports(files, problems) {
  const cache = {};
  for (const p of Object.keys(files)) {
    if (!JS_FILE.test(p) || /(^|\/)node_modules\//.test(p)) continue;
    const code = stripComments(files[p]);
    const re = /\bimport\s+(?!type\b)([A-Za-z_$][\w$]*)?\s*,?\s*(?:\{([^}]*)\})?\s*from\s*(['"])(\.{1,2}\/[^'"\n]+)\3/g;
    let m;
    while ((m = re.exec(code))) {
      const spec = m[4].split(/[?#]/)[0], base = join(dirname(p), spec);
      if (base == null) continue;
      const target = RESOLVE_EXT.map(e => base + e).find(x => files[x] != null && JS_FILE.test(x));
      if (!target) continue;
      const ex = cache[target] || (cache[target] = exportsOf(files[target]));
      if (ex.open) continue;
      const missing = [];
      if (m[1] && !ex.def) missing.push('a default export (' + m[1] + ')');
      (m[2] || '').split(',').forEach(x => {
        const n = x.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
        if (n && n !== 'default' && !ex.names.has(n)) missing.push('"' + n + '"');
        if (n === 'default' && !ex.def) missing.push('a default export');
      });
      if (missing.length) problems.push({ check: 'imports', file: p, message: 'imports ' + missing.join(', ') + ' from "' + m[4] + '", but ' + target + ' does not export ' + (missing.length > 1 ? 'them' : 'it') +
        (ex.names.size ? ' (it exports ' + Array.from(ex.names).slice(0, 8).join(', ') + (ex.def ? ' and a default' : '') + ')' : ex.def ? ' (it only has a default export)' : '') + '. The name would be undefined.' });
    }
  }
}

// Class names in the markup that no CSS defines: those parts show unstyled, the usual sign that HTML and CSS
// were written apart. Only in projects with Forge UI (new ones), where every class is the kit's or the app's own.
function checkClasses(files, problems) {
  if (!Object.keys(files).some(p => /(^|\/)forge-ui\.css$/.test(p))) return;
  const byFile = {};
  missingClasses(files).forEach(([n, p]) => { (byFile[p] = byFile[p] || []).push('.' + n); });
  for (const p of Object.keys(byFile)) {
    const c = byFile[p], many = c.length > 1;
    problems.push({ check: 'styles', file: p, message: 'uses the class' + (many ? 'es ' : ' ') + c.slice(0, 12).join(', ') + (c.length > 12 ? ' and ' + (c.length - 12) + ' more' : '') +
      ', but no CSS defines ' + (many ? 'them, so those parts show' : 'it, so that part shows') + ' unstyled. Add rules to the app\'s CSS, or use the Forge UI class that fits.' });
  }
}

// IDs a script looks up that no page or script has: the script and the page were written apart (a long answer cut
// in two, a page rewritten later) and the names drifted, so the buttons and pop-ups do nothing.
const ID_NAME = '([A-Za-z][\\w:-]*)';
const ID_DEFS = [
  new RegExp('\\bid\\s*=\\s*["\']' + ID_NAME + '["\']', 'g'),                      // id="x" in HTML, JSX and template strings
  new RegExp('\\bid\\s*=\\s*\\{\\s*["\'`]' + ID_NAME + '["\'`]\\s*\\}', 'g'),        // id={'x'}
  new RegExp('\\.id\\s*=\\s*["\'`]' + ID_NAME + '["\'`]', 'g'),                     // el.id = 'x'
  new RegExp('setAttribute\\(\\s*["\']id["\']\\s*,\\s*["\'`]' + ID_NAME + '["\'`]', 'g')
];
const ID_USES = [
  new RegExp('getElementById\\(\\s*["\'`]' + ID_NAME + '["\'`]\\s*\\)', 'g'),
  /querySelector(?:All)?\(\s*["'`]#([A-Za-z][\w-]*)(?=[\s"'`.:[>+~,)])/g
];
const SERVER_DIR = /(^|\/)(node_modules|dist|build|backend|server|api|tests?)\//;
export function missingIds(files) {
  const paths = Object.keys(files).filter(p => !/(^|\/)node_modules\//.test(p));
  const scripts = paths.filter(p => /\.(m?js|jsx|tsx?|vue|svelte)$/.test(p) && !SERVER_DIR.test(p) && !/\.(test|spec)\./.test(p));
  const pages = paths.filter(p => /\.(html?|vue|svelte|jsx|tsx)$/.test(p));
  const have = new Set();
  for (const p of new Set(pages.concat(scripts))) {
    const text = stripComments(String(files[p] || ''));
    for (const re of ID_DEFS) for (const m of text.matchAll(re)) have.add(m[1]);
  }
  const out = [];
  for (const p of scripts) {
    const text = stripComments(String(files[p] || '')), used = new Set();
    for (const re of ID_USES) for (const m of text.matchAll(re)) used.add(m[1]);
    const missing = Array.from(used).filter(id => !have.has(id));
    if (missing.length) out.push({ file: p, missing: missing, used: used.size });
  }
  return { have: have, files: out };
}
function checkIds(files, problems) {
  const r = missingIds(files);
  if (!r.have.size && !r.files.length) return;
  // The same name written another way: menuToggle in the script, menu-toggle on the page.
  const squash = s => s.toLowerCase().replace(/[-_:]/g, '');
  const near = new Map(Array.from(r.have).map(id => [squash(id), id]));
  for (const f of r.files) {
    // One missing lookup can be an element the script makes later; two, or every one, is a mismatch.
    if (f.missing.length < 2 && f.missing.length < f.used) continue;
    const named = f.missing.slice(0, 10).map(id => '#' + id + (near.has(squash(id)) ? ' (the page has #' + near.get(squash(id)) + ')' : ''));
    problems.push({ check: 'ids', file: f.file, message: 'looks up ' + (f.missing.length === f.used ? 'every element ID it uses, but none of them is' : f.missing.length + ' of its ' + f.used + ' element IDs, but they are not') +
      ' on the page: ' + named.join(', ') + (f.missing.length > 10 ? ' and ' + (f.missing.length - 10) + ' more' : '') +
      '. Those buttons, forms and pop-ups do nothing. Use the exact IDs the page has, or add these IDs to the page, so the script and the page match.' });
  }
}

export function runChecks(files) {
  const problems = [];
  const tasks = [checkLocalImports, checkNamedImports, checkUnusedComponents, checkPlaceholders, checkPackages, checkPorts, checkEnv, checkReadme, checkClasses, checkIds];
  for (const t of tasks) {
    try { t(files, problems); } catch (e) { /* a check must never break the run */ }
  }
  const seen = new Set();
  return problems.filter(p => { const k = p.file + '|' + p.message; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 20);
}
