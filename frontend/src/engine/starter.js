// start.cmd (Windows) and start.sh (Mac, Linux): one command that sets up what a downloaded project
// needs the first time (Python's virtual environment or the npm packages, .env, the database, sample
// data) and then runs it and opens the browser. Made by Forge from the project's files, not by the model,
// so they work the same every time. When the project's shape isn't one Forge knows, there is no script
// and the Run tab shows the README's steps.
import { findEntry } from './preview.js';

const PY_MIN = [3, 11];
const NODE_DEFAULT_MIN = [18, 0];

function envPort(files, fallback) {
  const m = /^\s*PORT\s*=\s*["']?(\d{2,5})/m.exec(files['.env.example'] || '');
  return m ? +m[1] : fallback;
}
function nodeMin(pkg) {
  const m = /(\d+)(?:\.(\d+))?/.exec((pkg.engines && pkg.engines.node) || '');
  return m ? [+m[1], +(m[2] || 0)] : NODE_DEFAULT_MIN;
}
/** The name shown in the window: letters, digits, spaces and a few safe marks only. */
function label(name) { return String(name || 'the app').replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'the app'; }

/** How to start the project, or null when Forge can't tell. */
export function startPlan(files) {
  const f = files || {}, has = p => f[p] != null;
  const pyReq = has('requirements.txt') ? 'requirements.txt' : null;
  if (has('package.json') && pyReq) return null;   // two runtimes: the README says how
  if (has('package.json')) {
    let pkg;
    try { pkg = JSON.parse(f['package.json']); } catch (e) { return null; }
    const s = pkg.scripts || {};
    const script = s.dev ? 'dev' : s.start ? 'start' : null;
    if (!script) return null;
    const vite = /\bvite\b/.test(s[script]) || (/npm:dev:frontend|npm run dev:frontend/.test(s[script]) && /\bvite\b/.test(s['dev:frontend'] || ''));
    const vcfg = f['vite.config.js'] || f['vite.config.mjs'] || f['vite.config.ts'] || '';
    const vport = (/server\s*:\s*\{[^}]*\bport\s*:\s*(\d{2,5})/.exec(vcfg) || [])[1];
    return {
      kind: 'node', min: nodeMin(pkg), script: script, seed: !!s.seed,
      docker: has('docker-compose.yml') || has('docker-compose.yaml') || has('compose.yml') || has('compose.yaml'),
      // The page to open: Vite's own port, or the server's PORT from .env.
      port: vite ? +(vport || 5173) : null, defaultPort: envPort(f, 3000)
    };
  }
  if (pyReq) {
    let run;
    if (has('run.py')) run = ['run.py'];
    else if (has('backend/main.py') && /fastapi/i.test(f[pyReq])) run = ['-m', 'uvicorn', 'backend.main:app', '--reload', '--port', '{PORT}'];
    else if (has('main.py')) run = ['main.py'];
    else if (has('app.py')) run = ['app.py'];
    else return null;
    const seed = has('backend/seed.py') && has('backend/__init__.py') ? ['-m', 'backend.seed'] : has('seed.py') ? ['seed.py'] : null;
    return { kind: 'python', req: pyReq, run: run, seed: seed, defaultPort: envPort(f, 8000) };
  }
  const entry = findEntry(f);
  if (!entry || /node_modules|dist\//.test(entry)) return null;
  const slash = entry.lastIndexOf('/');
  return { kind: 'static', dir: slash < 0 ? '.' : entry.slice(0, slash), page: entry.slice(slash + 1) };
}

/** What the person needs installed, in words. */
export function startNeeds(plan) {
  if (!plan) return '';
  if (plan.kind === 'python') return 'Python ' + PY_MIN.join('.') + ' or newer';
  if (plan.kind === 'node') return 'Node.js ' + plan.min.join('.') + ' or newer' + (plan.docker ? ' and Docker Desktop' : '');
  return '';
}

// ---------------------------------------------------------------- Windows: start.cmd
const NODE_CHECK = min => 'node -e "const [a,b]=process.versions.node.split(\'.\').map(Number);process.exit(a>' + min[0] + '||(a===' + min[0] + '&&b>=' + min[1] + ')?0:1)"';
const PY_CHECK = 'import sys; sys.exit(0 if sys.version_info >= (' + PY_MIN.join(', ') + ') else 1)';

function cmdScript(plan, name) {
  const n = label(name), L = [];
  const add = (...x) => L.push(...x);
  add('@echo off', 'rem Starts ' + n + ': the first time it sets up what the app needs, then it runs the app.',
    'rem Made by Forge. Double-click this file, or run it in a terminal in this folder.',
    'setlocal', 'cd /d "%~dp0"', 'title ' + n, 'echo.', 'echo   ' + n + ' - made with Forge', 'echo.');
  const envAndPort = def => add(
    'set "FIRST="', 'if exist ".env" goto :have_env', 'if not exist ".env.example" goto :have_env',
    'copy /y ".env.example" ".env" >nul', 'set "FIRST=1"', ':have_env',
    // APP_PORT, not PORT: the app reads PORT itself, and a PORT set here would reach it.
    'set "APP_PORT=' + def + '"',
    'if exist ".env" for /f "usebackq eol=# tokens=1,* delims== " %%a in (".env") do if /i "%%a"=="PORT" set "APP_PORT=%%b"');
  const startLines = url => add('echo.', 'echo   Starting the app. It opens in your browser at ' + url,
    'echo   Keep this window open while you use the app. Close it to stop the app.', 'echo.');
  if (plan.kind === 'python') {
    const VPY = '".venv\\Scripts\\python.exe"';
    add('rem Python ' + PY_MIN.join('.') + ' or newer',
      'set "PY="',
      'where py >nul 2>nul && py -3 -c "' + PY_CHECK + '" >nul 2>nul && set "PY=py -3"',
      'if not defined PY where python >nul 2>nul && python -c "' + PY_CHECK + '" >nul 2>nul && set "PY=python"',
      'if not defined PY goto :need_python',
      'set "Q=-q"',
      'if exist ".venv\\Scripts\\python.exe" goto :have_venv',
      'echo   Setting up Python for this app. This happens only the first time.',
      '%PY% -m venv .venv', 'if errorlevel 1 goto :fail', 'set "Q="', ':have_venv',
      'echo   Installing the packages the app needs...',
      VPY + ' -m pip install --disable-pip-version-check %Q% -r "' + plan.req + '"', 'if errorlevel 1 goto :fail_install');
    envAndPort(plan.defaultPort);
    if (plan.seed) add('if not defined FIRST goto :run', 'echo   Adding sample data...', VPY + ' ' + plan.seed.join(' '),
      'if errorlevel 1 echo   The sample data could not be added. The app starts anyway.', ':run');
    startLines('http://localhost:%APP_PORT%');
    add('call :open_when_ready %APP_PORT% /', VPY + ' ' + plan.run.map(a => a === '{PORT}' ? '%APP_PORT%' : a).join(' '), 'if errorlevel 1 goto :fail_run', 'goto :eof');
  } else if (plan.kind === 'node') {
    add('rem Node.js ' + plan.min.join('.') + ' or newer',
      'where node >nul 2>nul || goto :need_node', NODE_CHECK(plan.min) + ' || goto :need_node');
    if (plan.docker) add('rem The database runs in Docker',
      'where docker >nul 2>nul || goto :need_docker', 'docker info >nul 2>nul || goto :docker_off',
      'echo   Starting the database...', 'docker compose up -d --wait', 'if errorlevel 1 goto :fail');
    add('echo   Installing the packages the app needs. The first time this takes a few minutes...',
      'call npm install --no-audit --no-fund', 'if errorlevel 1 goto :fail_install');
    envAndPort(plan.defaultPort);
    if (plan.port) add('set "APP_PORT=' + plan.port + '"');
    if (plan.seed) add('if not defined FIRST goto :run', 'echo   Adding sample data...', 'call npm run seed',
      'if errorlevel 1 echo   The sample data could not be added. The app starts anyway.', ':run');
    startLines('http://localhost:%APP_PORT%');
    add('call :open_when_ready %APP_PORT% /', 'call npm run ' + plan.script, 'if errorlevel 1 goto :fail_run', 'goto :eof');
  } else {
    const dir = plan.dir.replace(/\//g, '\\');
    add('set "PY="', 'where py >nul 2>nul && set "PY=py -3"',
      'if not defined PY where python >nul 2>nul && python -c "import sys" >nul 2>nul && set "PY=python"',
      'if not defined PY goto :open_file');
    startLines('http://localhost:8080/' + plan.page);
    add('call :open_when_ready 8080 /' + plan.page, '%PY% -m http.server 8080 --bind 127.0.0.1 --directory "' + dir + '"', 'if errorlevel 1 goto :fail_run', 'goto :eof',
      ':open_file', 'echo   Opening the app in your browser...',
      'start "" "' + (plan.dir === '.' ? '' : dir + '\\') + plan.page + '"', 'goto :eof');
  }
  add('',
    ':open_when_ready',
    'rem Opens the page once the app answers on its port.',
    'if defined FORGE_NO_BROWSER exit /b 0',
    'start "" /b powershell -NoProfile -ExecutionPolicy Bypass -Command "for($i=0;$i -lt 240;$i++){try{$c=New-Object Net.Sockets.TcpClient(\'localhost\',%1);$c.Close();Start-Process \'http://localhost:%1%~2\';break}catch{Start-Sleep -Milliseconds 500}}"',
    'exit /b 0',
    '',
    ':need_python',
    'echo   This app needs Python ' + PY_MIN.join('.') + ' or newer, and it was not found.',
    'echo   1. Install it from https://www.python.org/downloads/',
    'echo      On the first screen of the installer, tick "Add python.exe to PATH".',
    'echo   2. Then double-click start.cmd again.',
    'if not defined FORGE_NO_BROWSER start "" "https://www.python.org/downloads/"',
    'goto :stop',
    ':need_node',
    'echo   This app needs Node.js ' + (plan.min || NODE_DEFAULT_MIN).join('.') + ' or newer, and it was not found.',
    'echo   1. Install the LTS version from https://nodejs.org',
    'echo   2. Then double-click start.cmd again.',
    'if not defined FORGE_NO_BROWSER start "" "https://nodejs.org/en/download"',
    'goto :stop',
    ':need_docker',
    'echo   This app keeps its data in Postgres, which runs in Docker, and Docker was not found.',
    'echo   1. Install Docker Desktop from https://www.docker.com/products/docker-desktop/',
    'echo   2. Start Docker Desktop, then double-click start.cmd again.',
    'if not defined FORGE_NO_BROWSER start "" "https://www.docker.com/products/docker-desktop/"',
    'goto :stop',
    ':docker_off',
    'echo   Docker is installed but not running.',
    'echo   Start Docker Desktop, wait until it says it is running, then double-click start.cmd again.',
    'goto :stop',
    ':fail_install',
    'echo.',
    'echo   The packages could not be installed. Check your internet connection, then try again.',
    'goto :stop',
    ':fail_run',
    'echo.',
    'echo   The app stopped with an error. The message above says why.',
    'echo   Paste it into Forge, in the Run tab under "Got an error?", and Forge fixes the code.',
    'goto :stop',
    ':fail',
    'echo.',
    'echo   Something went wrong. The message above says what.',
    ':stop',
    'echo.',
    'pause',
    'exit /b 1');
  return L.join('\r\n') + '\r\n';   // cmd.exe needs Windows line endings
}

// ---------------------------------------------------------------- Mac and Linux: start.sh
function shScript(plan, name) {
  const n = label(name), L = [];
  const add = (...x) => L.push(...x);
  add('#!/bin/sh', '# Starts ' + n + ': the first time it sets up what the app needs, then it runs the app.',
    '# Made by Forge. Run it in a terminal, in this folder:  sh start.sh',
    'cd "$(dirname "$0")" || exit 1',
    'say() { printf \'  %s\\n\' "$1"; }',
    'stop() { echo; say "$1"; [ -n "$2" ] && say "$2"; echo; exit 1; }',
    '# Opens the page once the app answers.',
    'open_when_ready() {',
    '  [ -n "$FORGE_NO_BROWSER" ] && return 0',
    '  ( i=0',
    '    while [ $i -lt 240 ]; do',
    '      if command -v curl >/dev/null 2>&1; then curl -s -o /dev/null "$1" && break; else sleep 5; break; fi',
    '      i=$((i + 1)); sleep 0.5',
    '    done',
    '    if [ "$(uname)" = Darwin ]; then open "$1"; elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$1" >/dev/null 2>&1; fi',
    '  ) &',
    '}',
    'echo', 'say "' + n + ' - made with Forge"', 'echo');
  const envAndPort = def => add('FIRST=',
    'if [ ! -f .env ] && [ -f .env.example ]; then cp .env.example .env; FIRST=1; fi',
    'APP_PORT=$(sed -n \'s/^[[:space:]]*PORT[[:space:]]*=[[:space:]]*//p\' .env 2>/dev/null | tr -d "\\r\\"\' " | head -n 1)',
    'APP_PORT=${APP_PORT:-' + def + '}');
  const startLines = url => add('echo', 'say "Starting the app. It opens in your browser at ' + url + '"',
    'say "Keep this terminal open while you use the app. Press Ctrl+C to stop it."', 'echo');
  const RUN_FAIL = '|| stop "The app stopped with an error. The message above says why." "Paste it into Forge, in the Run tab under Got an error?, and Forge fixes the code."';
  if (plan.kind === 'python') {
    add('PY=',
      'for c in python3 python py; do',
      '  if command -v "$c" >/dev/null 2>&1 && "$c" -c \'' + PY_CHECK + '\' 2>/dev/null; then PY="$c"; break; fi',
      'done',
      '[ -n "$PY" ] || stop "This app needs Python ' + PY_MIN.join('.') + ' or newer, and it was not found." "Install it from https://www.python.org/downloads/ and run sh start.sh again."',
      'venv_py() { if [ -x .venv/bin/python ]; then echo .venv/bin/python; elif [ -f .venv/Scripts/python.exe ]; then echo .venv/Scripts/python.exe; fi; }',
      'Q=-q',
      'if [ -z "$(venv_py)" ]; then',
      '  say "Setting up Python for this app. This happens only the first time."',
      '  "$PY" -m venv .venv || stop "Python could not set up the app." "On Ubuntu or Debian, install what it needs with: sudo apt install python3-venv"',
      '  Q=',
      'fi',
      'VPY=$(venv_py)',
      'say "Installing the packages the app needs..."',
      '"$VPY" -m pip install --disable-pip-version-check $Q -r "' + plan.req + '" || stop "The packages could not be installed. Check your internet connection, then try again."');
    envAndPort(plan.defaultPort);
    if (plan.seed) add('if [ -n "$FIRST" ]; then say "Adding sample data..."; "$VPY" ' + plan.seed.join(' ') + ' || say "The sample data could not be added. The app starts anyway."; fi');
    startLines('http://localhost:$APP_PORT');
    add('open_when_ready "http://localhost:$APP_PORT/"', '"$VPY" ' + plan.run.map(a => a === '{PORT}' ? '"$APP_PORT"' : a).join(' ') + ' ' + RUN_FAIL);
  } else if (plan.kind === 'node') {
    const need = '"This app needs Node.js ' + plan.min.join('.') + ' or newer." "Install the LTS version from https://nodejs.org and run sh start.sh again."';
    add('command -v node >/dev/null 2>&1 || stop ' + need,
      NODE_CHECK(plan.min) + ' || stop ' + need);
    if (plan.docker) add('command -v docker >/dev/null 2>&1 || stop "This app keeps its data in Postgres, which runs in Docker, and Docker was not found." "Install Docker Desktop from https://www.docker.com/products/docker-desktop/, start it, then run sh start.sh again."',
      'docker info >/dev/null 2>&1 || stop "Docker is installed but not running." "Start Docker Desktop, wait until it says it is running, then run sh start.sh again."',
      'say "Starting the database..."',
      'docker compose up -d --wait || stop "The database could not start. The message above says why."');
    add('say "Installing the packages the app needs. The first time this takes a few minutes..."',
      'npm install --no-audit --no-fund || stop "The packages could not be installed. Check your internet connection, then try again."');
    envAndPort(plan.defaultPort);
    if (plan.port) add('APP_PORT=' + plan.port);
    if (plan.seed) add('if [ -n "$FIRST" ]; then say "Adding sample data..."; npm run seed || say "The sample data could not be added. The app starts anyway."; fi');
    startLines('http://localhost:$APP_PORT');
    add('open_when_ready "http://localhost:$APP_PORT/"', 'npm run ' + plan.script + ' ' + RUN_FAIL);
  } else {
    const page = (plan.dir === '.' ? '' : plan.dir + '/') + plan.page;
    add('PY=',
      'for c in python3 python py; do',
      '  if command -v "$c" >/dev/null 2>&1 && "$c" -c \'import sys\' 2>/dev/null; then PY="$c"; break; fi',
      'done',
      'if [ -n "$PY" ]; then');
    startLines('http://localhost:8080/' + plan.page);
    add('  open_when_ready "http://localhost:8080/' + plan.page + '"',
      '  "$PY" -m http.server 8080 --bind 127.0.0.1 --directory "' + plan.dir + '" ' + RUN_FAIL,
      'else',
      '  say "Opening the app in your browser..."',
      '  if [ "$(uname)" = Darwin ]; then open "' + page + '"; else xdg-open "' + page + '" >/dev/null 2>&1 || say "Open ' + page + ' in your browser."; fi',
      'fi');
  }
  return L.join('\n') + '\n';
}

/** { 'start.cmd', 'start.sh' } for the project, or null. Files the project already has are left to it. */
export function starterFiles(files, name) {
  const plan = startPlan(files);
  if (!plan) return null;
  const out = {};
  if (files['start.cmd'] == null) out['start.cmd'] = cmdScript(plan, name);
  if (files['start.sh'] == null) out['start.sh'] = shScript(plan, name);
  return out;
}

const QUICK = '## Quick start\n\nOn Windows, double-click **start.cmd**. On Mac or Linux, open a terminal in this folder and run `sh start.sh`.\n' +
  'The first start installs what the app needs, which can take a few minutes; later starts are quick. It opens the app in your browser.\n\n';
/** The README with a quick start before its first section, unless it already mentions the scripts. */
export function readmeWithStart(readme) {
  const t = String(readme || '');
  if (!t.trim() || /start\.cmd|start\.sh/.test(t)) return t;
  const i = t.search(/^## /m);
  return i < 0 ? t.replace(/\s*$/, '\n\n') + QUICK.trimEnd() + '\n' : t.slice(0, i) + QUICK + t.slice(i);
}

/** The files for the ZIP: the project, plus the start scripts and the README's quick start. */
export function withStarter(files, name) {
  const add = starterFiles(files, name);
  if (!add || !Object.keys(add).length) return { files: files, exec: [] };
  const out = Object.assign({}, files, add);
  if (files['README.md'] != null) out['README.md'] = readmeWithStart(files['README.md']);
  return { files: out, exec: add['start.sh'] ? ['start.sh'] : [] };
}
