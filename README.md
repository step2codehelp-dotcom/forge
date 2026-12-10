# Forge v2: Phases 1 to 3 and 6, plus the admin console

Forge is an AI agent and coding agent. Phase 1 turned the single-file demo into a real web app with accounts, a database and a server. Phase 2 adds real AI models through one gateway: **Forge Cloud** (free models with a daily quota), **My key** (the user's own provider key, stored encrypted) and **Local** (Ollama on the user's computer). It also adds a home page and new sign-in screens. Phase 3 adds the coding agent: it plans an app, you approve the plan, and it builds the project step by step from a starter template. Phase 6 hardens it for real users: load tests, error reports, uptime checks and weekly backups. The admin console (`/admin/`) lets one admin account run the server: Forge Cloud keys and models, users, limits, sign-up, maintenance and health. The desktop app (Phases 4 and 5) is built separately in `desktop/`.

```
forge/
  backend/     FastAPI API: accounts, chats, projects with versions, AI gateway (LiteLLM), encrypted keys
  frontend/    Vite: home page (/), the web app (/app/) with sign-in, sync and the model menu, and the admin console (/admin/)
  templates/   Starter projects the coding agent builds on (bundled into the web app at build time)
  loadtest/    Locust script that simulates people using the app, plus memory measurements
  .github/     Weekly database backup to Cloudflare R2 (GitHub Actions)
  docs/        DEPLOY.md: free deployment on Neon + Render (forge-api and the forge-web website)
  render.yaml  Render Blueprint for the API
```

## What Phase 1 includes

- **Accounts:** create account, sign in, sign out. Passwords are hashed with Argon2. Short-lived access tokens plus single-use refresh tokens; reusing an old refresh token signs the account out everywhere. Repeated wrong passwords are blocked for 15 minutes.
- **Chats and messages** saved to the database. Each user only ever sees their own (other users' records return "not found").
- **Projects with version history:** every save keeps only the files that changed. Identical file contents are stored once. The last 10 versions are kept, older ones are removed with any file contents nothing else uses. Any kept version can be restored.
- **Mock AI stream** (server-sent events) with test error cases: put `[mock:quota]` or `[mock:error]` in a message.
- **Web app:** the v1 look and features, now with a sign-in screen. Changes save to the server about a second after you make them. A copy stays in the browser, so the app opens without a connection and sends what's missing when the server is back. The sidebar shows the save status.
- **Security fix:** "Open in new tab" now runs the generated app in a sandboxed frame. Before, it ran with Forge's own origin and could read the saved sign-in token.

Not yet: the Windows desktop app (Phase 4). The home page's Download button says the app is on its way until `VITE_DESKTOP_DOWNLOAD_URL` is set.

## What Phase 2 includes

- **Pages:** a home page at `/` with **Try in browser** and **Download for Windows**, and the app at `/app/`. The app has new sign-in and create-account screens with a password strength meter. **Try in browser** opens on Create account, or goes straight into the app when you're already signed in.
- **AI gateway** (`POST /api/ai/stream`): every cloud model goes through LiteLLM 1.113.0, pinned because 1.82.7 and 1.82.8 were compromised releases. Events: `queue` (place in line), `status`, `start` (which model answers), `notice` (switched model), `delta`, `done` (with today's quota) and `error`.
- **Forge Cloud:** the models the admin picks in the admin console, or else `PLATFORM_MODELS`, in fallback order. A busy model is skipped until its `Retry-After` passes, and the next one answers. 20 prompts per person per day; a prompt counts only if an answer arrived. 15 requests a minute for everyone together, with a fair queue for up to 2 minutes.
- **My key:** 12 featured providers (OpenAI, Anthropic, Gemini, Azure OpenAI, Bedrock, Mistral, DeepSeek, Groq, OpenRouter, Together, xAI, Sarvam), your own servers (vLLM, NVIDIA NIM, any OpenAI-compatible URL) and about 30 more. Keys are encrypted with `ENCRYPTION_KEY` and never sent back to the browser; only the last 4 characters are shown. In production, base URLs on private networks are refused. A key that needs no secret is sent a placeholder, so the server's own keys are never used for it.
- **Local:** the browser calls Ollama directly. "Test connection" checks that Ollama runs and has the model.
- **Error codes:** `quota_exceeded`, `rate_limited`, `auth_failed`, `model_not_found`, `provider_down`, `context_too_long`, `content_refused`, `network`, plus `resets_at` when the provider says when to retry. Keys are removed from error text.
- **Paused, not failed:** any of those errors shows a **Paused** box with the reason and reset time. Switch model if needed and press **Continue**: a cut-off answer is continued, otherwise the request runs again.
- **Removed:** the old demo's direct browser calls to OpenAI, Anthropic and Google, and the keys it kept in the browser (deleted on first start).

## What Phase 3 includes

- **Plan first:** in Code mode, a new request gets a short plan (a checklist and a starter template). Press **Approve and build**, **Edit plan** to change the steps or template, or type to ask for a different plan.
- **Starter templates** in `templates/`: React + Express + SQLite (the default), HTML + FastAPI + SQLite, React + Express + Postgres (with docker-compose), and a plain HTML/CSS/JS page. Each has a README with Windows and Mac/Linux commands, a `FORGE.md` with the project's rules, tests and a seed script.
- **Step by step:** each step is one model request. The model answers with whole files (`<<<FILE path="...">>>`) or exact search-and-replace edits (`<<<EDIT>>>`). Files appear in the editor while they are written and are saved when each block ends. An edit that doesn't match exactly once is asked for again as a whole file, up to 3 times.
- **After the last step:** checks for missing local imports and packages, port mismatches, missing `.env.example` entries and README commands, then the browser preview. Problems found are sent back to the model to fix, up to 3 rounds.
- **Pause and continue:** when a model runs out of quota, hits a rate limit or fails, the step's unfinished work is thrown away and the build pauses with the reason and reset time. **Continue** (with the same model, another model, your key or a local one) starts that step again. A build left running when the page closed shows as **Interrupted**, with the finished steps kept. **Stop** works the same way.
- **Saved on the server:** each build is a run with its steps' status, model and token counts, and every finished step saves a project version. Saves go out in the background, in order, so the build never waits for them.
- **Editor:** CodeMirror with a file tree. You can edit any file; **Run** refreshes the preview.
- **Preview:** plain pages are shown as they are; React frontends are compiled in the browser (Sucrase, packages from esm.sh). It runs in a sandboxed frame. Errors and failed requests show under the preview with **Fix with AI**. Calls to the project's own backend are expected to fail there and are only noted.
- **Run tab:** how to run the project on your PC (Download ZIP plus the README's commands, with Copy), the check results with **Fix with AI**, and a box to paste an error from your terminal.
- **Follow-up changes:** once there are files, a message changes the project instead of planning a new one.
- **Agent mode:** web search for the Sources tab when the server has a search service set up (see `SEARXNG_URL` and the keys in `backend/.env.example`), and downloads as PowerPoint, Word and Excel (with formulas and a chart).
- **Samples** are labelled as samples and played back without AI. The old simulated demo mode is gone.

## What Phase 6 includes

- **Load test** updated for Phase 3: each simulated user also builds apps step by step (a run, 3 steps, a status update and a saved version per step, plus the starter template's files). Run at 30, 50 and 60 users; results below.
- **Error reports** to Sentry, off unless `SENTRY_DSN` (API) or `VITE_SENTRY_DSN` (web app) is set. A report has the error, its stack trace and the request's method and path. Prompts, code, provider keys, sign-in tokens, cookies, email addresses, local variables, console output and typing are never sent, and text that looks like a key is masked. Tests check this with a real Sentry client.
- **Uptime checks:** `/api/health` for the API and `/api/health?db=1`, which now answers 503 when the database can't be reached, so any uptime monitor raises an alert. Setup in [docs/DEPLOY.md](docs/DEPLOY.md), section 5b.
- **Weekly backup** (`.github/workflows/backup.yml`): dumps Neon, restores the dump into an empty Postgres and checks that every table has exactly the same number of rows (counted in the same snapshot as the dump), then encrypts it and uploads it to Cloudflare R2. The restore steps are in [docs/DEPLOY.md](docs/DEPLOY.md), section 7. The check also runs on its own: `backend/scripts/backup.py`.
- **Memory:** measured with and without LiteLLM, and under load with answers streaming through LiteLLM. `MALLOC_ARENA_MAX=2` is set in `render.yaml` to keep memory flat on Linux.

Not done yet, because they need the deployed app or your accounts: the load test against Render, the test with 5 to 10 real people, and turning on Sentry, the uptime monitor and the backup (each needs an account and secrets in your name).

## What the admin console includes

- **One admin account, no sign-up:** made at start-up from `ADMIN_EMAIL` and `ADMIN_PASSWORD`. If the address already has an account, it becomes the admin with that password. `ADMIN_PASSWORD_RESET=1` resets a forgotten password at the next start. The last admin can't be removed, and admins can't turn off or delete their own account.
- **Forge Cloud for everyone:** the admin saves a key for any of the 40+ providers (encrypted, last 4 characters shown, **Test** button), fetches the provider's model list and ticks models. People see them in the app's model menu, which now has a search box, the model on the left, its provider on the right and **Auto** at the top. Picking a model tries it first, then the others in order.
- **Users:** search, filters, Forge Cloud use per person, add accounts with a generated password, reset passwords, turn accounts off (signed out at once) or on, make admins, delete.
- **Limits:** prompts per day, tokens per day, tokens per month and answers at once, as defaults plus per-person overrides. Empty means no limit.
- **Access:** sign-up open or invite-only (`SIGNUP_MODE` is the starting value), allow or hide My key and Local, and the Forge test model.
- **Maintenance mode:** a banner and message in the app and on the sign-in screen; people can't start answers, the admin still can.
- **System health:** database (response time, size against Neon's 1 GB, schema version, row counts), AI gateway, queue, resting models, memory and settings.
- **Audit log** of every admin change. Passwords and keys are never written to it.
- **Privacy:** the admin sees usage numbers only, never chats, files or people's own keys. Every check runs on the server (`/api/admin/*` needs the admin role).
- **For everyone:** a **Change password** form under Models and keys → Account.

## Run it on your PC (Windows)

You need Python 3.12 and Node.js 22 or newer.

**Backend** (first time):

```powershell
cd forge\backend
```

```powershell
py -3.12 -m venv .venv
```

```powershell
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
```

Start it (creates `forge.db` and serves http://127.0.0.1:8000 with the test model on):

```powershell
.\.venv\Scripts\python run_dev.py
```

**Frontend**, in a second terminal:

```powershell
cd forge\frontend
```

```powershell
npm install
```

```powershell
npm run dev
```

Open http://localhost:5173 for the home page, or http://localhost:5173/app/ for the app. Sign in with the demo account from `backend/.env` (`DEMO_EMAIL` / `DEMO_PASSWORD`; `run_dev.py` creates it on start), or create your own account (any `@example.com` address works locally). Pick **Forge Cloud** or **Forge test model** in the model menu. The API docs are at http://127.0.0.1:8000/api/docs.

**Try real model paths without any account:** start the fake provider in a third terminal (`.\.venv\Scripts\python tests\fake_provider.py 11500` in `forge\backend`). It speaks the OpenAI API at `http://127.0.0.1:11500/v1` and Ollama's API at `http://127.0.0.1:11500`. Set `PLATFORM_MODELS=hosted_vllm/busy-model,hosted_vllm/fake-coder` and `VLLM_BASE_URL=http://127.0.0.1:11500/v1` in `backend/.env` to see Forge Cloud fall back from a busy model. Put `[fake:429]`, `[fake:quota]`, `[fake:401]` or `[fake:cut]` in a message to force errors.

**Use Neon instead of the local SQLite file:** copy `backend/.env.example` to `backend/.env` (if you haven't), paste your Neon pooled connection string into the `DATABASE_URL=` line (remove the `#`), and restart `run_dev.py`. It creates the tables and the demo account in Neon.

## Tests

```powershell
cd forge\backend
```

```powershell
.\.venv\Scripts\python -m pytest -q
```

Frontend (block parser, project checks, preview builder):

```powershell
cd forge\frontend
```

```powershell
npm test
```

## Load test

Start a separate backend on port 8001 with its own SQLite database (so test accounts don't go into Neon), in its own terminal:

```powershell
cd forge\backend; $env:DATABASE_URL="sqlite:///./loadtest.db"; $env:PORT="8001"; .\.venv\Scripts\python run_dev.py
```

Then run 30 simulated users for 10 minutes:

```powershell
cd forge\loadtest
```

```powershell
py -3.12 -m venv .venv
```

```powershell
.\.venv\Scripts\python -m pip install locust psutil
```

```powershell
.\.venv\Scripts\locust -f locustfile.py --headless -u 30 -r 3 -t 10m --host http://127.0.0.1:8001 --csv results\run --html results\report.html
```

Each simulated user signs up, then repeatedly sends a prompt, streams the mock answer, saves both messages and the changed files, builds an app step by step (a run with 3 steps, each with status updates and a saved version), reloads its chat list, looks at version history and refreshes its session, with 3 to 8 seconds of thinking time between actions.

To stream the answers through LiteLLM instead of the test model (for a memory check), point the load-test backend at a fake provider, raise its limits (`PLATFORM_RPM`, `DAILY_QUOTA`), and set `$env:FORGE_LOAD_MODE="platform"` before running Locust. `python idle_memory.py ..\backend` measures a fresh API process with and without LiteLLM loaded.

## Deploy for free

See [docs/DEPLOY.md](docs/DEPLOY.md).

## API (Phase 1)

| Method | Path | What it does |
|---|---|---|
| GET | `/api/health` | Uptime check. Add `?db=1` to also check the database. |
| POST | `/api/auth/register`, `/api/auth/login` | Returns an access token, a refresh token and the user. |
| POST | `/api/auth/refresh`, `/api/auth/logout` | Rotates or revokes a refresh token. |
| GET | `/api/me` | The signed-in user. |
| GET, POST | `/api/chats` | List chats; create one, or update it if the id exists. A new chat gets its own project. |
| GET, PATCH, DELETE | `/api/chats/{id}` | Read, rename or delete a chat (deleting it deletes its project). |
| GET, POST | `/api/chats/{id}/messages` | List messages; add one, or update it if the id exists. |
| GET, POST | `/api/projects` | List or create projects. |
| GET | `/api/projects/{id}/files?version=N` | All files of the latest (or a given) version. |
| GET, POST | `/api/projects/{id}/versions` | Version history; save changed or deleted files as a new version. |
| POST | `/api/projects/{id}/restore/{N}` | Restore version N as a new version. |
| POST | `/api/ai/stream` | Streams an answer. Body: `mode` (`platform`, `byok` or `mock`), `provider` and `model` for `byok`, `messages`, `purpose`. |
| GET | `/api/ai/models` | Forge Cloud models and quota, and every provider with its form fields, suggested models and whether you saved a key. |
| GET | `/api/ai/quota` | Today's Forge Cloud prompts: `limit`, `used`, `left`, `resets_at`. Also in `/api/me`. |
| GET | `/api/keys` | Your saved keys: provider, last 4 characters, non-secret fields. |
| PUT, DELETE | `/api/keys/{provider}` | Save (encrypted) or remove a key. Leave a secret field empty to keep the saved one. |

## Phase 1 test results (9 Dec 2026, on a 16-thread Windows PC)

| Check | Result |
|---|---|
| Backend tests | 14 passed on SQLite and 14 passed on a local Postgres |
| Neon | Migration created all 13 tables on Neon (Postgres 18.7); sign-in, chat save and file versions work through the web app |
| Load test: 30 users for 10 minutes, local backend with SQLite | 11,019 requests, 1 failed (0.01%, a Windows connection reset on the load-test side; the server logged no errors). Median 13 ms, 95th percentile 38 ms, 99th percentile 83 ms |
| Server resources during the load test | Peak memory 108 MB (Render free allows 512 MB). CPU averaged 23% of one core, peaking at 44% |

What this does not prove yet:

- **Render free has 0.1 CPU**, about a tenth of one core. This test used about a quarter of a core of a fast desktop CPU, so 30 people working this actively on the free plan would see slow responses while requests queue. The simulated users act every 3 to 8 seconds; real users who wait for real AI answers send far fewer requests. Run the same test against the deployed API (docs/DEPLOY.md, step 6) to get the real number.
- **Keep the API and the database in the same region.** From India to the Neon database in US East, each request took about 1 second because it makes several database round trips. On Render in the same region as Neon, those round trips take about a millisecond each.

## Phase 2 test results (9 Dec 2026)

- **Backend tests:** 28 pass on SQLite and on a local Postgres, including 14 gateway tests against a fake provider. They cover: every error code, `Retry-After` turned into a reset time, a stream cut mid-answer, Forge Cloud fallback and cooldown, the daily quota (failed prompts not counted), the queue, the per-user stream cap, key encryption and rotation, private-URL refusal, and that a key never appears in responses or the database.
- **In the browser** (fake provider, Neon database): Local (Ollama API), Forge Cloud and My key all built and previewed the same app. A forced 429 showed the Paused box. After switching model, Continue finished the answer.
- **Not checked yet:** real provider keys and a real Ollama install (none on the test PC).
- **LiteLLM cost:** importing it takes about 7 s of CPU and 214 MB on the test PC. The server loads it in the background at start-up, and one offline warm-up request cuts the first real answer from about 5 s to under 1 s. On Render's free tenth of a CPU, expect up to a minute after each wake-up.

## Phase 3 test results (9 Dec 2026)

- **Backend tests:** 32 pass. **Frontend tests:** 12 pass (block parser, the checks against all templates and broken projects, the preview builder).
- **Templates on the test PC:** React + Express + SQLite passed its tests, build and dev server. HTML + FastAPI + SQLite passed pytest and served pages. React + Express + Postgres passed its tests and build; its database was not run (no Docker on the test PC).
- **In the browser** (Forge test model, Neon database): plan, edit plan, approve, the template's 18 files, step-by-step build with live files, a planted preview error found and fixed in one round, a forced quota error at step 2 paused the build, and **Continue** finished it after a page reload. **Stop**, and a reload in the middle of a build (shown as Interrupted), both kept the finished steps. A follow-up change, the Run tab, a pasted error, ZIP, PowerPoint, Word and Excel downloads all worked.
- **Fixed during testing:** the React preview loaded two copies of React from esm.sh (hooks failed); a template checkpoint took 10 s because each file was a separate database write (now one); the build waited for every save; two saves could create the same chat or version at once.
- **Not checked yet:** real models writing real projects, web search with a real search service, the templates on a clean PC, and **Open in new tab** in a normal browser (the test browser opens new tabs in place of the current one).

## Phase 6 test results (9 Dec 2026, on a 16-thread Windows PC)

Load test against a local backend with a local Postgres 16 (not Neon), 4 minutes per run, with users building apps step by step:

| Users | Requests | Failed | Median | 95th percentile | 99th percentile | Peak memory | CPU (one core) |
|---|---|---|---|---|---|---|---|
| 30 | 8,668 | 0 | 18 ms | 57 ms | 100 ms | 385 MB | 39% average |
| 50 | 14,267 | 1 (0.01%) | 25 ms | 110 ms | 220 ms | 390 MB | 63% average, 98% peak |
| 60 | 16,983 | 0 | 27 ms | 110 ms | 170 ms | 385 MB | 74% average, 105% peak |

- The one failure was a Windows connection reset on the load-test side; the server logged no errors in any run. Memory stayed flat in every run (no leak).
- **Streaming through LiteLLM** (30 users, 3 minutes, a fake provider): 904 answers, none failed, first token after 29 ms (median) and 130 ms (99th percentile). Peak memory 391 MB.
- **Idle memory:** 103 MB without LiteLLM, 355 MB with it. LiteLLM takes about 250 MB, more than Phase 2's estimate of 214 MB. Render's free plan allows 512 MB, so the API fits with about 120 MB to spare. This was measured on Windows; check it on Render (Metrics tab) after deploying.
- **CPU:** 60 very active users used three quarters of one fast desktop core. Render's free plan has a tenth of a core, so at this pace it would queue requests well before 60 users. Real users who wait for real AI answers send far fewer requests; the load test against Render (docs/DEPLOY.md, step 6) gives the real number.
- **Backup:** a dump taken while the 60-user test was writing gave 13 tables and 51,915 rows; restored into an empty database, every count matched exactly. Deleting one row from the copy made the check fail, as it should. Encrypting and decrypting with GnuPG returned an identical file. The GitHub Action itself hasn't run yet: it needs the repository on GitHub and your secrets.
- **Error reports:** with a real Sentry client and a test transport, an error raised in a request with a fake provider key, a sign-in token and a prompt was reported without any of them.
- **Tests:** 36 backend and 14 frontend tests pass.
