// Builds the shared frontend for the Windows app (Tauri runs this before `tauri build`).
//
// Inside the installed app the page's own address is http://tauri.localhost, so a relative /api
// would go nowhere: the build needs the Forge server's address in VITE_API_URL. Without it this
// stops, instead of making an app that can't sign in.
// The output goes to desktop/frontend-dist, so the web app's frontend/dist is never touched.
//
// Usage (from forge/desktop):
//   $env:VITE_API_URL = "https://forge-api.onrender.com"; npm run tauri build
//   node scripts/build-frontend.mjs --check     only checks VITE_API_URL
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const frontend = join(here, '..', '..', 'frontend');
const out = join(here, '..', 'frontend-dist');

/** Returns an error message, or null when the address is usable. */
export function checkApiUrl(value) {
  const v = String(value || '').trim();
  if (!v) return 'Set VITE_API_URL to the Forge server\'s address first, for example:\n  $env:VITE_API_URL = "https://forge-api.onrender.com"; npm run tauri build';
  let u;
  try { u = new URL(v); } catch (e) { return 'VITE_API_URL is not a valid address: ' + v; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return 'VITE_API_URL must start with https:// (http:// only for a server on this PC): ' + v;
  if (u.username || u.password || u.search || u.hash) return 'VITE_API_URL must be only the server\'s address, without a user name, ? or #: ' + v;
  if (/\/api\/?$/.test(u.pathname)) return 'Leave /api off the end of VITE_API_URL (Forge adds it): ' + v;
  return null;
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: frontend, stdio: 'inherit', shell: process.platform === 'win32', env: process.env });
  if (r.status !== 0) process.exit(r.status || 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const problem = checkApiUrl(process.env.VITE_API_URL);
  if (problem) { console.error('\n' + problem + '\n'); process.exit(1); }
  console.log('Forge server for this build: ' + process.env.VITE_API_URL.trim());
  console.log('It must allow http://tauri.localhost in CORS_ORIGINS, or the app can\'t reach it.');
  if (process.argv.includes('--check')) process.exit(0);
  if (!existsSync(join(frontend, 'node_modules'))) run('npm', ['ci']);
  run('npm', ['run', 'templates']);
  run('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir']);
}
