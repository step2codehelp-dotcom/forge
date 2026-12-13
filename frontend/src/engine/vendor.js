// npm packages for the browser preview, downloaded once by Forge's own page and handed to the preview inline.
//
// The preview runs in a sandboxed frame without allow-same-origin. Such a frame has an opaque origin, and
// browsers give it no HTTP cache: every reload of the preview downloaded React again from esm.sh (1.2 MB for
// the development build, 20 seconds on a slow day), and Forge took the slow start for a blank page. Forge's
// page fetches each package's files once instead (the browser caches them between visits too) and gives the
// preview the same files as data: URLs, with every import between them rewritten, so a reload starts at once.
// Anything that can't be inlined in time is left out: the preview then loads it from esm.sh itself.

const ESM_ORIGIN = 'https://esm.sh';
const MAX_FILES = 120;          // files in one package's module graph
const MAX_BYTES = 16e6;         // and their size together
// Static imports and exports, side-effect imports and import("...") with a plain string.
const SPEC_RE = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(["'])([^"'\s]+)\2/g;

const texts = new Map();    // file url -> Promise<string>
const done = new Map();     // file url -> its data: URL, with its imports rewritten (final)
const graphs = new Map();   // package url -> Promise<string|null>

let fetchImpl = (url) => fetch(url, { credentials: 'omit' });
/** Tests: replace fetch and forget everything downloaded. */
export function setFetch(fn) { fetchImpl = fn; texts.clear(); done.clear(); graphs.clear(); }

function fetchText(url) {
  let p = texts.get(url);
  if (!p) {
    // { text, url }: url is where it ended up after redirects (esm.sh sends "react@^19" on to "react@19.1.0").
    p = Promise.resolve(fetchImpl(url)).then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
      return r.text().then(t => ({ text: t, url: r.url && onEsm(r.url) ? r.url : url }));
    });
    p.catch(() => texts.delete(url));   // a failed download is tried again next time
    texts.set(url, p);
  }
  return p;
}

/** A JavaScript module as a data: URL (base64 of its UTF-8 bytes). */
export function toDataUrl(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return 'data:text/javascript;base64,' + btoa(bin);
}

const onEsm = u => u.startsWith(ESM_ORIGIN + '/');

/**
 * The esm.sh files a module imports: Map(specifier as written -> absolute URL). esm.sh writes them as "/pkg@1/...",
 * a full esm.sh URL, or "./x.mjs" / "../x.mjs"; a relative one without .mjs or .js is text in a string (React's
 * warnings quote `import MyComponent from "./MyComponent"`), not an import.
 */
export function esmImports(text, base) {
  const out = new Map();
  let m;
  SPEC_RE.lastIndex = 0;
  while ((m = SPEC_RE.exec(text))) {
    const spec = m[3];
    if (out.has(spec) || spec.startsWith('//')) continue;
    if (!(spec.startsWith('/') || onEsm(spec) || (/^\.\.?\//.test(spec) && /\.m?js$/.test(spec)))) continue;
    let abs;
    try { abs = new URL(spec, base).href; } catch (e) { continue; }
    if (onEsm(abs)) out.set(spec, abs);
  }
  return out;
}

// 1. Download the whole module graph (files already inlined are not opened again).
// 2. Write it bottom-up: each file gets its dependencies' data: URLs. An import cycle can't be written
//    that way, so a package with one is left to the preview to load itself.
async function inlineGraph(entry) {
  const nodes = new Map();
  const seen = new Set([entry]);
  let queue = [entry], bytes = 0;
  while (queue.length) {
    const batch = queue.filter(u => !done.has(u));
    queue = [];
    const got = await Promise.allSettled(batch.map(fetchText));
    batch.forEach((u, i) => {
      // A file that can't be downloaded keeps its esm.sh URL: the page loads it itself if it really needs it.
      if (got[i].status === 'rejected') { if (u === entry) throw got[i].reason; nodes.set(u, { url: u }); return; }
      const text = got[i].value.text;
      bytes += text.length;
      const specs = esmImports(text, got[i].value.url);   // relative imports resolve from where the file really is
      nodes.set(u, { text: text, specs: specs });
      specs.forEach(abs => { if (!seen.has(abs)) { seen.add(abs); queue.push(abs); } });
    });
    if (seen.size > MAX_FILES || bytes > MAX_BYTES) throw new Error('package too big to inline');
  }
  const visiting = new Set();
  const emit = u => {
    if (done.has(u)) return done.get(u);
    if (visiting.has(u)) throw new Error('import cycle at ' + u);
    visiting.add(u);
    const n = nodes.get(u), map = new Map();
    if (n.url) return n.url;   // not downloaded (and not kept in done, so it is tried again next time)
    n.specs.forEach((abs, spec) => map.set(spec, emit(abs)));
    const out = map.size ? n.text.replace(SPEC_RE, (all, pre, q, spec) => (map.has(spec) ? pre + q + map.get(spec) + q : all)) : n.text;
    const d = toDataUrl(out);
    visiting.delete(u);
    done.set(u, d);
    return d;
  };
  return emit(entry);
}

/** Start inlining one package (an esm.sh URL). Resolves to its data: URL, or null when it can't be inlined. */
export function inlinePackage(url) {
  url = String(url || '');
  if (!onEsm(url)) return Promise.resolve(null);
  if (done.has(url)) return Promise.resolve(done.get(url));
  let p = graphs.get(url);
  if (!p) {
    p = inlineGraph(url).catch(() => { graphs.delete(url); return null; });
    graphs.set(url, p);
  }
  return p;
}

/** Download packages in the background, for a preview that comes later. */
export function prefetchPackages(urls) {
  (urls || []).forEach(u => { inlinePackage(u); });
}

/** The data: URL of a package that is already inlined, or null. */
export function inlinedPackage(url) {
  return done.get(String(url || '')) || null;
}

/**
 * Inline these packages, waiting at most `wait` ms. Resolves to a Map url -> data: URL with the ones that
 * finished; the rest stay out of it (and keep downloading for next time).
 */
export async function inlinePackages(urls, wait) {
  const list = [...new Set((urls || []).map(String).filter(onEsm))];
  const out = new Map();
  if (!list.length) return out;
  let timer = null;
  const timeout = new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, wait == null ? 30000 : wait)); });
  await Promise.race([Promise.all(list.map(inlinePackage)), timeout]);
  clearTimeout(timer);
  list.forEach(u => { const d = done.get(u); if (d) out.set(u, d); });
  return out;
}
