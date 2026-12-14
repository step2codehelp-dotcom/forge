// Bringing an existing project into Forge: from a ZIP file or a GitHub repository (engine/github.js).
// The same rules as the desktop app's "Open folder" (desktop/src-tauri/src/importer.rs): build output,
// caches, binary files and secret files such as .env are left out, so they never reach a model. The
// limits are the server's (backend/app/config.py), so an imported project always saves.

export const LIMITS = { files: 500, bytes: 5000000, fileBytes: 500000 };

export const SKIP_DIRS = ['node_modules', '.git', 'dist', 'build', '.venv', 'venv', '__pycache__', '.pytest_cache',
  '.mypy_cache', '.ruff_cache', '.tox', '.next', '.nuxt', '.svelte-kit', '.turbo', '.parcel-cache',
  '.cache', 'coverage', '.gradle', 'target', '.idea', '.vs', '__MACOSX', '.forge'];

const BINARY_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'ico', 'webp', 'avif', 'tif', 'tiff', 'psd', 'pdf', 'zip',
  'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'tar', 'exe', 'dll', 'so', 'dylib', 'bin', 'obj', 'o',
  'a', 'lib', 'class', 'jar', 'war', 'pyc', 'pyo', 'pyd', 'whl', 'woff', 'woff2', 'ttf', 'otf',
  'eot', 'mp3', 'mp4', 'm4a', 'wav', 'ogg', 'flac', 'mov', 'avi', 'mkv', 'webm', 'sqlite',
  'sqlite3', 'db', 'mdb', 'accdb', 'xlsx', 'xls', 'docx', 'doc', 'pptx', 'ppt', 'node', 'wasm',
  'pdb', 'ilk', 'exp', 'msi', 'dmg', 'iso', 'img', 'heic', 'ds_store']);

const extOf = name => (name.lastIndexOf('.') > 0 ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '');

/** .env, .env.local, private keys... but not .env.example / .env.sample / .env.template. */
export function isSecretFile(name) {
  const n = String(name).toLowerCase();
  if (n === '.env' || (n.startsWith('.env.') && !/\.(example|sample|template|dist)$/.test(n))) return true;
  return ['pem', 'key', 'p12', 'pfx', 'jks', 'keystore'].includes(extOf(n)) ||
    ['id_rsa', 'id_ed25519', '.npmrc', '.pypirc', 'credentials.json', '.ds_store', 'thumbs.db'].includes(n);
}

/** A clean relative path ("a/b.txt"), or null for one that could step outside the project. */
export function cleanPath(p) {
  const parts = String(p || '').replace(/\\/g, '/').split('/').filter(x => x && x !== '.');
  if (!parts.length || parts.some(x => x === '..' || /[\u0000-\u001f]/.test(x)) || /^[a-z]:$/i.test(parts[0])) return null;
  return parts.join('/');
}

/** Why a file is left out: 'dir', 'secret', 'binary', 'large' or null to keep it. */
export function skipReason(path, size) {
  const parts = path.split('/'), name = parts[parts.length - 1];
  if (parts.slice(0, -1).some(d => SKIP_DIRS.includes(d))) return 'dir';
  if (isSecretFile(name)) return 'secret';
  if (BINARY_EXT.has(extOf(name))) return 'binary';
  if (size != null && size > LIMITS.fileBytes) return 'large';
  return null;
}

/** Text of a file's bytes, or null when they are not UTF-8 text (a binary file without a telling name). */
export function decodeText(bytes) {
  if (!bytes) return null;
  const head = bytes.subarray(0, Math.min(bytes.length, 8000));
  for (let i = 0; i < head.length; i++) if (head[i] === 0) return null;
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch (e) { return null; }
}

/** The folder every path starts with ("repo-main/" in a GitHub ZIP), or ''. */
export function commonRoot(paths) {
  if (!paths.length) return '';
  const first = paths[0].split('/')[0];
  return paths.every(p => p.startsWith(first + '/')) ? first + '/' : '';
}

// Files a person looks at first come first, so a project over the limits keeps its own code.
const rank = p => (p.split('/').length - 1) * 10 + (/^(readme|package\.json|requirements\.txt|index\.html|forge\.md)/i.test(p.split('/').pop()) ? 0 : 1) +
  (/(^|\/)(tests?|docs?|examples?|fixtures|vendor|third_party|assets|static|public)\//i.test(p) ? 30 : 0);

/**
 * Pick the files to keep from [{ path, size, read: async () => Uint8Array | string }].
 * Returns { files: { path: text }, skipped: { dir, secret, binary, large, limit }, root, total }.
 */
export async function pickFiles(entries, o) {
  const opts = o || {};
  const skipped = { dir: 0, secret: 0, binary: 0, large: 0, limit: 0 };
  const list = [];
  entries.forEach(e => {
    const p = cleanPath(e.path);
    if (p) list.push(Object.assign({}, e, { path: p }));
  });
  const root = opts.keepRoot ? '' : commonRoot(list.map(e => e.path));
  const keep = [];
  list.forEach(e => {
    const path = e.path.slice(root.length);
    if (!path) return;
    const why = skipReason(path, e.size);
    if (why) skipped[why]++;
    else keep.push(Object.assign({}, e, { path: path }));
  });
  keep.sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path));
  const files = {};
  let bytes = 0, count = 0, done = 0;
  const step = Math.max(1, opts.concurrency || 6);
  for (let i = 0; i < keep.length; i += step) {
    if (count >= LIMITS.files) { skipped.limit += keep.length - i; break; }
    const batch = keep.slice(i, i + step);
    const texts = await Promise.all(batch.map(async e => {
      const raw = await e.read();
      return typeof raw === 'string' ? raw : decodeText(raw);
    }));
    batch.forEach((e, j) => {
      const t = texts[j];
      if (t == null) { skipped.binary++; return; }
      const size = new TextEncoder().encode(t).length;
      if (size > LIMITS.fileBytes) { skipped.large++; return; }
      if (count >= LIMITS.files || bytes + size > LIMITS.bytes) { skipped.limit++; return; }
      files[e.path] = t; bytes += size; count++;
    });
    done += batch.length;
    if (opts.onProgress) opts.onProgress(done, keep.length);
  }
  return { files: files, skipped: skipped, root: root, total: bytes };
}

/** One line about what was left out, or ''. */
export function skippedNote(s) {
  const out = [];
  if (s.binary) out.push(s.binary + ' binary file' + (s.binary === 1 ? '' : 's') + ' (images, fonts and the like)');
  if (s.secret) out.push(s.secret + ' secret file' + (s.secret === 1 ? '' : 's') + ' such as .env');
  if (s.large) out.push(s.large + ' file' + (s.large === 1 ? '' : 's') + ' over ' + LIMITS.fileBytes / 1000 + ' KB');
  if (s.limit) out.push(s.limit + ' more file' + (s.limit === 1 ? '' : 's') + ' over Forge\'s limit of ' + LIMITS.files + ' files and ' + LIMITS.bytes / 1000000 + ' MB');
  return out.length ? 'Left out: ' + out.join(', ') + '.' : '';
}

/** A project's files from a ZIP file's bytes. JSZip is passed in (it is loaded only when needed). */
export async function filesFromZip(data, JSZip, o) {
  let zip;
  try { zip = await JSZip.loadAsync(data); } catch (e) { throw new Error('This is not a ZIP file Forge can open.'); }
  const entries = [];
  zip.forEach((path, f) => {
    if (f.dir) return;
    const size = f._data && typeof f._data.uncompressedSize === 'number' ? f._data.uncompressedSize : null;
    entries.push({ path: path, size: size, read: () => f.async('uint8array') });
  });
  if (!entries.length) throw new Error('The ZIP file is empty.');
  return pickFiles(entries, o);
}

/** The file to open first in the editor. */
export function firstFile(files) {
  const paths = Object.keys(files);
  return ['README.md', 'index.html', 'src/App.jsx', 'src/App.tsx', 'src/main.js', 'main.py', 'app.py'].find(p => files[p] != null) ||
    paths.find(p => /(^|\/)README\.md$/i.test(p)) || paths.sort()[0] || null;
}
