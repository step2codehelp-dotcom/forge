# Forge for Windows

The desktop app (plan Phase 4, tasks 34–40, and the desktop side of Phase 5, tasks 41–46).
It is a Tauri 2 shell around the same web frontend as the browser app (`forge/frontend`),
plus the things a web page can't do:

| Plan task | What it does | Rust module |
|---|---|---|
| 34 | Window that loads the shared frontend (`/app/`) | `lib.rs`, `tauri.conf.json` |
| 35 | Project folders in `Documents\Forge Projects\<name>`; every file path is checked to stay inside its project | `paths.rs`, `commands.rs` |
| 36, 46 | Run button: shows the exact command first, checks the command policy (plan 9.4), runs it and streams the output; Allow once / Always allow / Deny saved per project | `runner.rs`, `policy.rs` |
| 37 | Ollama (or any OpenAI-compatible server) called from Rust, streamed. No CORS or `OLLAMA_ORIGINS` needed | `ai_local.rs` |
| 38 | Keys in Windows Credential Manager: the sign-in token, **My keys** kept on this PC (called from Rust, never through the Forge server), and the key for your own AI server | `keychain.rs`, `ai_local.rs`, `frontend/src/desktop-keys.js`, `frontend/src/desktop-session.js` |
| 39 | Local SQLite copy of the backend's tables: all data with no account, and a copy of the account's chats for offline use when signed in | `db.rs`, `frontend/src/no-account.js`, `frontend/src/desktop-offline.js` |
| 40 | NSIS installer, GitHub Actions release, signed auto-update | `tauri.conf.json`, `../.github/workflows/desktop-release.yml` |
| 41 | Open an existing folder with the import rules (plan section 10) | `importer.rs` |
| 42 | Code map of functions, classes and exports (tree-sitter: JS, TS/TSX, Python) | `codemap.rs` |
| 43 | Agent tools `search`, `read_file`, `list_files` | `tools.rs` |
| 44 | Collects what the model needs to draft `FORGE.md` | `forgemd.rs` |
| 45 | `forge: before step N` Git checkpoints and one-click Undo; deleted files go to the Recycle Bin | `gitops.rs` |

The web app calls all of this through one file, [`forge/frontend/src/desktop.js`](../frontend/src/desktop.js).
That file lists every command, and `cargo test` checks the list.

## Set up (once)

You need:
- Windows 10 or 11
- WebView2, which comes with Windows 11
- Visual Studio Build Tools 2022 with "Desktop development with C++"
- Node.js 22 or newer
- Rust (stable, MSVC)

To install Rust, download `rustup-init.exe` from https://rustup.rs and run it:

```powershell
.\rustup-init.exe -y --default-toolchain stable --profile minimal
```

Open a new terminal so `cargo` is on your PATH. Then install the Tauri CLI for this folder:

```powershell
cd forge\desktop
```

```powershell
npm install
```

## Develop

1. Start the backend and the frontend as described in `forge/README.md`. The frontend runs on http://localhost:5173.
2. In a third terminal, from `forge\desktop`, run:

```powershell
npm run tauri dev
```

The first build takes a few minutes, and later builds take seconds. The window opens http://localhost:5173/app/, so frontend changes reload as usual. Rust changes rebuild and restart the app. `tauri dev` doesn't start Vite itself: `beforeDevCommand` is left empty so the shared dev server is never restarted.

Right-click in the window and choose **Inspect** to open DevTools (dev builds only).

## Test

```powershell
npm test
```

This runs `cargo test`. Its 64 tests cover:
- the command allowlist and blocklist
- path scoping, including `..`, drive letters, reserved names, and junctions that point outside
- the import rules
- Git checkpoints and undo, including byte-exact line endings
- the SQLite mirror
- the agent tools, the code map and FORGE.md collection
- the command runner (a real `cmd.exe` process, its output streams, and stopping the whole process tree)
- the local AI stream parsers and their error messages (auth, credit, rate limits, a missing model)
- the window guard
- the check that `desktop.js` lists every command

One more test writes a throw-away entry to the real Credential Manager and deletes it again. Run it on its own:

```powershell
cargo test --manifest-path src-tauri\Cargo.toml keychain -- --ignored
```

## Build an installer on your PC

Inside the installed app the page's own address is `http://tauri.localhost`, so a relative `/api` would go nowhere: the build needs the Forge server's address in `VITE_API_URL`. `npm run tauri build` first runs `scripts/build-frontend.mjs`. That script stops when `VITE_API_URL` is missing, ends in `/api`, or isn't `https://` (`http://` is allowed only for a server on this PC). Then it builds the frontend into `desktop/frontend-dist`, which is what the installer bundles. The web app's `frontend/dist` is never touched.

```powershell
cd forge\desktop
```

```powershell
$env:VITE_API_URL = "https://forge-api.onrender.com"; npm run tauri build
```

That server must list `http://tauri.localhost` in its `CORS_ORIGINS` (see Release, step 3), or the app can't reach it. To check an address without building:

```powershell
node scripts/build-frontend.mjs --check
```

The installer is written to `src-tauri\target\release\bundle\nsis\Forge_<version>_x64-setup.exe`.

Notes on the installer:
- It installs for the current user, so no admin prompt.
- It downloads WebView2 if the PC doesn't have it.
- The first build downloads NSIS and the WebView2 bootstrapper into `%LOCALAPPDATA%\tauri`.

To bundle a frontend you built yourself, skip the script with an override:

```powershell
npm run tauri build -- --config C:/path/to/override.json
```

where `override.json` is `{"build":{"beforeBuildCommand":null,"frontendDist":"../../some/dist"}}`.

The `frontendDist` path must be relative to `src-tauri`. Tauri reads an absolute Windows path such as `C:/…` as a URL, and the window stays blank. The window guard blocks that `file:` URL; set `FORGE_DEBUG_NAV=1` to log every navigation decision to the console.

Local builds have no updater key, so `updates.check()` answers `{ configured: false }`.

### If the installer step fails

- **`failed to bundle project: timeout: global` while "Downloading … nsis-3.13.zip".** The Tauri bundler stops after 30 seconds on the first address it tries. It doesn't try GitHub's other download addresses, so one unreachable address on your network is enough to fail every time. Seen on this PC: `185.199.109.133` is unreachable, and the other three answer in about a second. Fixes:
  - Try another network.
  - Point the bundler at a mirror of the same files with `TAURI_BUNDLER_TOOLS_GITHUB_MIRROR_TEMPLATE`, for example `https://your-mirror/<owner>/<repo>/releases/download/<version>/<asset>`. The bundler still checks each file's pinned SHA-1.
- **Microsoft Defender quarantines `nsis_tauri_utils`.** This is Tauri's own NSIS plugin (`tauri-apps/nsis-tauri-utils` v0.6.1). On this PC Defender reported it as `Trojan:Win32/Suschil!rfn`. Plugin DLLs are often flagged by mistake, but deciding to trust it is yours: check it in Windows Security › Protection history, or report it to Microsoft as a false positive. You can also build the installer on GitHub Actions with the release workflow and never build it on this PC.

## Release (your steps)

Nothing below has been done for you. No keys, accounts, releases or certificates were created.

1. **Make the updater signing key** (once). Updates are only installed when their signature matches this key.

   ```powershell
   npx tauri signer generate -w "$HOME\.tauri\forge-updater.key"
   ```

   Pick a password when asked. It writes:
   - `forge-updater.key`: the private key. Keep it secret and back it up. If you lose it, installed apps can't be updated.
   - `forge-updater.key.pub`: the public key.

   Never commit either file. `desktop/.gitignore` ignores `*.key` and `*.key.pub`.

2. **Add the settings to GitHub.** In the repository, go to **Settings › Secrets and variables › Actions**.
   - Secrets:
     - `TAURI_SIGNING_PRIVATE_KEY`: the whole text of `forge-updater.key`
     - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password
   - Variables:
     - `TAURI_UPDATER_PUBKEY`: the whole text of `forge-updater.key.pub`
     - `FORGE_API_URL`: the backend address, for example `https://forge-api.onrender.com`

3. **Let the app call the backend.** Add `http://tauri.localhost` to `CORS_ORIGINS` on the backend (on Render: Environment). Windows installs load the app from that address. For example:

   ```
   CORS_ORIGINS=https://forge-web-xxxx.onrender.com,http://tauri.localhost
   ```

4. **The workflow** is `forge/.github/workflows/desktop-release.yml`. It must sit in `.github/workflows/` at the root of the repository. If the repository root is a folder above `forge/`, move the file there and add `forge/` in front of the paths in it.

5. **Releases.** The workflow runs after every push to `main` that changes the app (`frontend/`, `desktop/` or `templates/`), and by hand with **Run workflow**. It:
   1. picks the version: `major.minor` from `desktop/src-tauri/Cargo.toml`, and the next patch after the newest `desktop-v*` tag (0.4.1, 0.4.2 ...). To start 0.5, set `version = "0.5.0"`.
   2. builds the frontend with `FORGE_API_URL`
   3. runs `cargo test`
   4. turns on signed updates with your public key
   5. drafts a release with the installer, its `.sig` file and `latest.json`, adds a copy of the installer named `Forge-Setup.exe`, then publishes it

   The variable `DESKTOP_AUTO_RELEASE` = `off` stops the release after each push; **Run workflow** still works.

6. **Updates.** Installed apps read `https://github.com/<owner>/<repo>/releases/latest/download/latest.json`, so publishing a release is what makes the update available. The web app checks with `updates.check()` a few seconds after start and offers **Restart and update**, which calls `updates.install()`. The installer runs in passive mode and Forge restarts.

7. **Home page download button.** `frontend/src/home.js` asks the GitHub API for the newest published `desktop-v*` release of `VITE_DESKTOP_REPO` (default `step2codehelp-dotcom/forge`) and links its installer, so it needs no change per version. `https://github.com/<owner>/<repo>/releases/latest/download/Forge-Setup.exe` always downloads the newest one.

8. **Optional: a Windows code-signing certificate.** Without one, SmartScreen shows "Windows protected your PC / Unknown publisher" the first time someone runs the installer; **More info › Run anyway** gets past it.
   - Signing needs an OV or EV certificate, or Azure Trusted Signing.
   - To use one, set `bundle.windows.certificateThumbprint`, or `bundle.windows.signCommand`, in `tauri.conf.json`.
   - The updater signature in step 1 is separate and works without it.

## Where things are kept

| What | Where |
|---|---|
| New projects | `Documents\Forge Projects\<name>` |
| Local database (chats, projects, versions, runs, command decisions, settings; when signed in, an offline copy of the account's chats, kept apart per account) | `%APPDATA%\ai.forge.desktop\forge.db` |
| Secrets | Windows Credential Manager, service `Forge`: `session:refresh` (the sign-in), `provider:key-<provider>` (My keys kept on this PC) and `provider:openai-server` (the key for your own AI server) |
| Which My keys are on this PC, with their model and last 4 characters (no keys) | `localStorage`, `forge.pcKeys` |
| Which chats the offline copy already holds (hashes, no content) | `localStorage`, `forge.copied.<account id>` |
| Your own AI server's URL and model, and the key's last 4 characters (no key) | `localStorage`, `forge.localServer` |
| Files removed by Undo or deletes | Recycle Bin |

## Security rules

- **Folder scope.** Every file command takes a project id and a path relative to that project's folder. These are refused:
  - `..`, absolute paths, drive letters and `:` streams
  - Windows reserved names (`CON`, `NUL`, `COM1`…), and trailing dots or spaces
  - links or junctions that point outside the folder

  Writes inside `.git` are refused. Writes are atomic: a temporary file is renamed over the old one.
- **Which folders can be projects.** These can't be opened as projects:
  - drive roots
  - Windows, Program Files and ProgramData
  - AppData
  - your home, Documents, Desktop and Downloads folders themselves
  - the Forge Projects folder itself

  Existing folders are only opened through the Windows folder picker. JavaScript can't open an arbitrary path.
- **Import rules** (section 10). These are skipped:
  - `node_modules`, `.git`, `dist`, `build`, virtual environments, caches
  - everything in `.gitignore`
  - files over 1 MB
  - binary files
  - secrets: `.env*` (except `.env.example`), keys and certificates

  A warning appears above about 300 files or 50,000 lines. The agent tools, code map and FORGE.md collector see the same files. `.env` values are never read.
- **Command policy** (9.4, `policy.rs`):
  - **Blocked:**
    - recursive deletes (`rm -rf`, `rd /s`, `Remove-Item -Recurse`, `rimraf`…)
    - disk and system tools (`format`, `diskpart`, `reg`, `shutdown`…)
    - `git push --force`, `curl … | sh`, and similar
    - commands that touch paths outside the project

    Wrappers are unpacked first: `cmd /c`, `powershell -Command`, `bash -c`, `npx`, `start`.
  - **Allowlist** (approve once or always per project): `npm install`, `npm run <script>`, `pip install -r requirements.txt`, `pytest`, and so on.
  - **Everything else** needs approval every time.

  Decisions are saved per project. The approval comes from the Forge page, which shows the exact command, `cmd.exe /d /s /c "<command>"`, and the folder first.
- **Who can call the commands.** Only Forge's own pages can call them. These were tested in the running app:
  - **Preview iframe.** Generated apps run in the preview iframe (`sandbox` without `allow-same-origin`). Tauri rejects their calls, because their origin is `null`. That holds even when the page forces Tauri's postMessage fallback.
  - **The window.** It is created in `lib.rs` (the config entry has `"create": false`) with a guard. Only the bundled app (`http://tauri.localhost`), or the dev server under `tauri dev`, may load in it. Links to other sites open in the default browser. `file:` and `data:` pages are refused.
  - **Popups.** Popups of Forge's own pages (such as the preview's "Open in new tab") open without IPC. Other popups are denied.
- **Keys.** Names are `session:<name>` (the page may read these back, for example the login refresh token) or `provider:<id>` (write-only: only Rust reads them, to call that server). The page only ever sees the last 4 characters of provider keys.
- **Undo** never rewrites history:
  1. it commits a snapshot of the current state
  2. it restores the checkpoint's files
  3. it commits `forge: undo to before step N`

  Files created after the checkpoint go to the Recycle Bin. When Forge creates the repository it sets `core.autocrlf=false`, so files come back byte for byte.
- `withGlobalTauri` is on and `csp` is null. The frontend's previews need inline scripts and blob URLs, and only Forge's own commands are exposed to the page; no plugin APIs are.

## How the web app uses it (`frontend/src/desktop-ui.js`)

`app.js` creates the desktop UI in `init()`. In a browser it returns `{ enabled: false }` and every hook is skipped, so the web app is unchanged. In the desktop app:

| What the user gets | How | Hook in `app.js` |
|---|---|---|
| Local data per account | `app.useAccount(user.id)` at start | `init()` |
| Ollama without `OLLAMA_ORIGINS` | Ollama is called from Rust (`ai.localStream`). Test connection uses `ai.status`. | `localStream()` in `runLive` and `streamModel`; `testOllama`; `localPaneHTML` |
| A real project folder | A Code chat gets `Documents\Forge Projects\<title>` on its first AI change, or from **Save to Documents\Forge Projects** in the Run tab. After every save the changed files are written (`fs.writeFiles`). Files the AI deleted go to the Recycle Bin; files added outside Forge are left alone. The chat-to-project map is the `forge.chatProjects` setting. | `saveState()` |
| A checkpoint before every AI change | `git.checkpoint` (`forge: before step N`) before each build step and each edit | `runStepAt`, `runEdit` |
| **Undo last AI change** | `git.undo`, then the editor reloads the restored files | Run tab |
| Run buttons | Each README command gets **Run**, and a box takes any other command. The flow is preview, then **Allow once** / **Always allow** / **Deny** (or the refusal reason), then live output, a button for the local URL it prints, **Stop**, and **Fix with AI** when it fails. | `renderRun` |
| **Open folder** (sidebar) | `projects.openFolder` and `fs.snapshot`, into a new Code chat linked to that folder | `onClick`, `deskOpenFolder` |
| Code map and lookups (tasks 42, 43) | For a chat with a folder, `frontend/src/desktop-agent.js` adds rules to the system prompt so the model can write `<<<FIND>>>text<<<END FIND>>>`, `<<<READ path="…" lines="10-80">>>` and `<<<LIST path="…">>>`. Forge runs them with `tools.search`, `tools.readFile` and `tools.listFiles` and continues the same turn with the results (at most 4 rounds and 6 lookups per answer). A file it reads that the editor didn't have is loaded, so EDIT blocks can apply to it. Projects with 40 files or more (or 40,000 characters or more) also get `codemap.build(projectId, 16000).text` in the prompt. | `turnWithRetries` (`deskTurn`) |
| FORGE.md for opened folders (task 44) | After **Open folder**, when there is no `FORGE.md`, Forge sends `forgemd.context(projectId).prompt` to the chosen model and shows the draft in the chat with **Save FORGE.md** and **Don't save**. Saving makes a checkpoint first, so Undo takes it away again. The Run tab offers **Draft FORGE.md** while a project has none. | `deskOpenFolder`, `runForgeMd`, `msgHTML`, `resume` |
| Run-fix loop (task 46) | After a change or a build, Forge runs the project's check: `npm test` when `package.json` has a real test script, `python -m pytest` for pytest projects, otherwise the last command the model wrote in a `RUN` block. The chat (and the Run tab) shows **Allow `npm test` for this project?** with **Allow once** / **Always allow** / **Deny**. One OK covers the whole loop. When the check fails, the agent gets the end of the output, fixes the code and runs it again, at most 3 fix rounds. Missing packages are installed once (`npm install`, `pip install -r requirements.txt`) without using a round. Servers (`npm start`, `npm run dev`, `uvicorn` and similar) are never run by the loop, and checks stop after 5 minutes (installs after 10). Stopping the agent removes the approval box and stops the command. | `runEdit`, `runBuild` (`deskTests`) |
| No account | **Use Forge without an account** on the sign-in screen. `frontend/src/no-account.js` gives `main.js` an object with the same methods as `api.js`, backed by the local database (`db.*`), so `sync.js` saves chats, messages, versions and runs on this computer. Local models (Ollama, or your own AI server below) and **My keys** kept on this PC work; Forge Cloud and web search ask you to sign in. **Sign in** in the sidebar leaves this mode, and the chats stay for next time. | `main.js`, `auth.js`, `defaultModelId()` |
| Sign-in in Credential Manager (task 38) | The login's refresh token is kept in Credential Manager (`session:refresh`), not in `localStorage`. `desktopTokenStore()` keeps it in memory for `api.js`, writes every change in order (tokens rotate on each refresh), moves a token left in `localStorage` by an older version, and falls back to `localStorage` if Credential Manager can't be used. Sign out waits for the delete. | `main.js` (`setTokenStore`), `api.js` |
| Your own AI server (task 38) | **Models and keys → Local → Your own AI server**: any OpenAI-compatible URL (LM Studio, vLLM, llama.cpp, NVIDIA NIM, a company gateway), a model name and an optional key. The key goes to Credential Manager as `provider:openai-server`; Rust reads it and adds it to each request, and the page only gets its last 4 characters back. A key is only sent to the server it was saved for: change the URL to another server without typing a key and Forge removes the old one. **Test connection** lists `{url}/models`; **Use this server** adds **Your server · <model>** to the model menu. It works with or without an account. | `modelList`, `localStream`, `localPaneHTML` |
| **My keys** on this PC (task 38) | **Models and keys → My keys**. Signed in, each key has a choice: **Keep the key: On this PC** (Windows Credential Manager, `provider:key-<provider>`; Forge calls the provider from Rust and the key never reaches the Forge server) or **On the Forge server** (encrypted, works on the web and other devices, plan sections 7.1 and 14). Without an account only **On this PC** is offered. New keys default to this PC; a key already on the server defaults to the server, so **Update key** updates that one. On this PC: OpenAI, Anthropic, Gemini, Mistral, DeepSeek, Groq, OpenRouter, Together, xAI and NVIDIA NIM (their OpenAI-compatible APIs, `frontend/src/desktop-keys.js`); Bedrock, Azure, Vertex and the others stay server-only. Saving runs a short test call. The model menu shows **My key on this PC · <provider> · <model>**; the page only ever gets the last 4 characters. | `keyProviders`, `modelList`, `localStream`, `keysPaneHTML`, `saveKey` |
| Offline copy when signed in (task 39) | `frontend/src/desktop-offline.js` wraps the server API. Every chat, message and version the server accepts is also written to the local database, in a part kept for that account (`useAccount(user.id)`), and the first online load copies what is missing (`forge.copied.<id>` skips unchanged chats). When the server can't be reached, reads come from that copy, so Forge opens with your chats, messages and files even when browser storage was cleared or full. Writes still need the server: they wait in the browser copy and sync when it is back, as on the web. | `main.js` (`withOfflineCopy`), `sync.js` (`keepCopy`) |
| Update banner | `updates.check()` 4 seconds after start; **Restart and update** calls `updates.install()` | `init()` |

Links to other sites need no change: the window guard opens them in the default browser.

Everything in the plan's desktop tasks is wired. The release itself (signing, updater key, the GitHub release, `CORS_ORIGINS` on the server) is yours: see Release.

Every function throws `DesktopError { code, message }`. The codes are:
- `invalid`, `not_found`, `forbidden`, `too_large`
- `blocked`: the command policy refused it
- `needs_approval`: the command must be approved first
- `spawn`, `update`, `internal`

## Not done yet

- **Your own AI server with a real server.** Save, test, use, answers, key removal and the key never reaching the page were tested in the running app against a stand-in OpenAI-compatible server that checks the key. Not yet tried with LM Studio, vLLM or a real gateway.
- **My keys on this PC with real providers.** Save, the test call, the model menu, answers, a wrong key, removal and the key never reaching the page were tested in the running app against a stand-in OpenAI-compatible server that checks the key (`frontend/tests/desktop-keys.test.mjs` covers the logic). Not yet tried with OpenAI, Anthropic or the other real APIs; Anthropic and Gemini go through their OpenAI-compatible endpoints, which may differ in small ways.
- **The sign-in with a real account.** The local backend's sign-in answered 500 for every account during testing, so a real sign-in, refresh and sign-out in the desktop app is not tried yet. `frontend/tests/desktop-session.test.mjs` covers the token store. The signed-in parts were checked without it: the **Keep the key** choice in the running app with a stand-in server list, and the offline copy against the real local database with a stand-in server (online load, copy, then an offline start with browser storage removed: chats, messages, a 300 KB file and versions came back; the test data was removed). `frontend/tests/desktop-offline.test.mjs` covers the rest.
- **The agent tools with a real model.** Lookups, FORGE.md drafting and the run-fix loop are tested end to end with a scripted model on a 100-file repo (`frontend/tests/desktop-agent.test.mjs` covers the logic). They are not yet tried with Forge Cloud or Ollama. For a 100-file project the prompts are about 25,000 to 30,000 characters; `ai.localStream` sizes Ollama's `num_ctx` to fit (up to 32,768 tokens), but small local models may still follow the FIND / READ / LIST format poorly.
- **Code signing.** See Release, step 8.
- **Mac and Linux builds.** The code is portable, but only Windows is built and tested.
