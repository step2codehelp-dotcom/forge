<div align="center">

<a href="https://forge-web-2u4i.onrender.com/"><img src="docs/readme/hero.svg" width="100%" alt="Forge. You describe it. Forge builds it. The AI workspace for apps, slides and spreadsheets."></a>

<br>

<a href="https://forge-web-2u4i.onrender.com/app/?mode=signup"><img src="docs/readme/btn-try.svg" height="52" alt="Try it in your browser"></a>&nbsp;&nbsp;<a href="https://github.com/step2codehelp-dotcom/forge/releases/latest"><img src="docs/readme/btn-download.svg" height="52" alt="Download for Windows"></a>&nbsp;&nbsp;<a href="docs/DEPLOY.md"><img src="docs/readme/btn-deploy.svg" height="52" alt="Deploy your own"></a>

<br><br>

<img src="https://img.shields.io/badge/status-public%20beta-E6C07A?style=flat-square&labelColor=14110D" alt="Public beta">
<img src="https://img.shields.io/badge/Python-3.12-E6C07A?style=flat-square&logo=python&logoColor=E6C07A&labelColor=14110D" alt="Python 3.12">
<img src="https://img.shields.io/badge/FastAPI-backend-E6C07A?style=flat-square&logo=fastapi&logoColor=E6C07A&labelColor=14110D" alt="FastAPI">
<img src="https://img.shields.io/badge/Vite-web%20app-E6C07A?style=flat-square&logo=vite&logoColor=E6C07A&labelColor=14110D" alt="Vite">
<img src="https://img.shields.io/badge/Tauri%202-Windows%20app-E6C07A?style=flat-square&logo=tauri&logoColor=E6C07A&labelColor=14110D" alt="Tauri 2">
<img src="https://img.shields.io/badge/Postgres-Neon-E6C07A?style=flat-square&logo=postgresql&logoColor=E6C07A&labelColor=14110D" alt="Postgres on Neon">
<img src="https://img.shields.io/badge/hosted%20on-Render-E6C07A?style=flat-square&logo=render&logoColor=E6C07A&labelColor=14110D" alt="Hosted on Render">

</div>

<br>

<img src="docs/readme/demo.svg" width="100%" alt="Forge building a habit tracker: it plans the files, writes them, checks the code and opens a live preview.">

<p align="center"><sub>Forge plans, writes the files, checks them and opens a live preview, all while you watch.</sub></p>

<img src="docs/readme/divider.svg" width="100%" alt="">

## What is Forge?

Forge is an AI workspace and coding agent. Describe an app, a pitch deck or a budget sheet in plain words: Forge plans it, writes **real files**, runs them in a sandbox and shows you the result while it works. Then you edit the code, ask for changes, download it, or go back to any saved version.

**Paper mode** writes a research paper from your idea and notes, in the format and author guidelines of the venue you pick: IEEE, Springer (LNCS or journal), ACM, Elsevier, NeurIPS, ICML, ICLR, ACL or arXiv. It cites only real papers it finds on Semantic Scholar or OpenAlex, draws figures from the numbers in your notes, checks every claim against your notes and the cited abstracts (and stops if one isn't supported), and has a simulated peer reviewer score the draft and improve it. Download it as Word, PDF or LaTeX in the venue's official template, or open it straight in Overleaf.

It runs in the browser and as a **Windows app**, with free cloud models, your own API key from 40+ providers, or a model on your own PC.

<img src="docs/readme/stats.svg" width="100%" alt="40+ model providers. 20 free Forge Cloud prompts a day. 3 places to run the AI. 10 saved versions of every project.">

## Features

<table>
<tr>
<td width="33%" valign="top">

### Code with a live preview
HTML, CSS and JavaScript land in real files, run in a sandboxed frame and show up beside the chat while Forge types. Edit by hand any time.

</td>
<td width="33%" valign="top">

### Plan, then build
For a new app Forge drafts a plan and a starter template. You approve it, and it builds step by step, checks the code and fixes what it finds.

</td>
<td width="33%" valign="top">

### Any model
Free **Forge Cloud**, your own key for OpenAI, Anthropic, Gemini and 40 more, or Ollama on your PC. Switch in one click.

</td>
</tr>
<tr>
<td width="33%" valign="top">

### Never lose work to a limit
Out of quota halfway through? The answer **pauses** instead of failing. Pick another model and press **Continue**.

</td>
<td width="33%" valign="top">

### Slides, docs and sheets
Agent mode researches a topic, then makes something you can present or download as PowerPoint, Word or Excel.

</td>
<td width="33%" valign="top">

### Saved and versioned
Chats and projects sync to your account. Every save is a version, and the last ten of each project can be restored.

</td>
</tr>
<tr>
<td width="33%" valign="top">

### Keys stay private
Your keys are encrypted on the server and never sent back to the browser. Only the last four characters are shown.

</td>
<td width="33%" valign="top">

### A real Windows app
Projects in real folders, a Run button with a safety check, Git checkpoints with one-click Undo, and Ollama with no setup.

</td>
<td width="33%" valign="top">

### An admin console
Users, limits, Forge Cloud models and keys, maintenance mode, database usage with backups, monitoring charts, an error log and an audit log.

</td>
</tr>
</table>

## Pick where the AI runs

<table>
<tr>
<th width="33%">Forge Cloud</th>
<th width="33%">Your own key</th>
<th width="33%">Local</th>
</tr>
<tr>
<td valign="top">

**Free. Nothing to set up.**
Open models run for you. If one is busy, Forge moves to the next on its own.

- 20 prompts a day
- Failed prompts don't count

</td>
<td valign="top">

**Any model, your limits.**
OpenAI, Anthropic, Gemini and 40 more, or your own vLLM, NVIDIA NIM or OpenAI-style server.

- No Forge limit
- Encrypted, never shown again

</td>
<td valign="top">

**Private. Runs on your machine.**
The browser (or the Windows app) talks to Ollama directly, so prompts never reach the server.

- `ollama pull qwen2.5-coder:7b`

</td>
</tr>
</table>

<img src="docs/readme/providers.svg" width="100%" alt="Works with OpenAI, Anthropic, Gemini, Mistral, DeepSeek, Groq, OpenRouter, xAI, Azure OpenAI, Bedrock, Together, Sarvam, NVIDIA NIM, vLLM and Ollama.">

## How it works

<img src="docs/readme/flow.svg" width="100%" alt="1. Say what you want. 2. Watch it work. 3. Keep what it made.">

## Screenshots

<img src="docs/readme/screens/app.webp" width="100%" alt="The Forge workspace: a finished to-do app with its build steps on the left and the live preview on the right.">
<p align="center"><sub><b>The workspace.</b> Build steps and the answer on the left, the running app on the right.</sub></p>

<table>
<tr>
<td width="50%"><img src="docs/readme/screens/home.webp" alt="The Forge home page"><p align="center"><sub><b>Home page</b></sub></p></td>
<td width="50%"><img src="docs/readme/screens/signin.webp" alt="The sign-in screen with Forgot password"><p align="center"><sub><b>Sign in</b>, with "Forgot password?"</sub></p></td>
</tr>
<tr>
<td width="50%"><img src="docs/readme/screens/admin-overview.webp" alt="The admin console overview"><p align="center"><sub><b>Admin console</b>: overview</sub></p></td>
<td width="50%"><img src="docs/readme/screens/admin-database.webp" alt="The admin console database page"><p align="center"><sub><b>Admin console</b>: database usage, backup and delete</sub></p></td>
</tr>
</table>

<img src="docs/readme/divider.svg" width="100%" alt="">

## The admin console

One admin account (from `ADMIN_EMAIL` and `ADMIN_PASSWORD`) runs the server at `/admin/`:

- **Forge Cloud**: save keys for any provider, pick models and their order.
- **Users**: search, usage per person, add, turn off, make admin, reset passwords.
- **Password requests**: "Forgot password?" on the sign-in screen sends a request. You make a temporary password with a ready-to-send email, and at their next sign-in Forge asks them to choose their own.
- **Limits and access**: prompts and tokens per day or month, open or invite-only sign-up, maintenance mode.
- **Database**: how full it is, with a warning on every page from 80%; a one-file backup; deleting data per table or all at once.
- **Monitoring**: requests, errors, response time, memory and AI answers over 24 hours, with an optional free Grafana Cloud dashboard.
- **Errors**: errors from the server, website and Windows app, grouped with a count, with no prompts, keys or emails in them.
- **System and audit log**: live health checks, and every admin change with who made it.

The admin sees usage numbers only, never chats, files or people's own keys.

## Quick start (Windows)

You need **Python 3.12** and **Node.js 22** or newer.

**1. Backend**, in a first terminal:

```powershell
cd forge\backend
```

```powershell
py -3.12 -m venv .venv
```

```powershell
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
```

```powershell
.\.venv\Scripts\python run_dev.py
```

This creates `forge.db` and serves the API at http://127.0.0.1:8000 (docs at `/api/docs`), with the Forge test model turned on.

**2. Frontend**, in a second terminal:

```powershell
cd forge\frontend
```

```powershell
npm install
```

```powershell
npm run dev
```

Open http://localhost:5173 for the home page or http://localhost:5173/app/ for the app. Sign in with `DEMO_EMAIL` / `DEMO_PASSWORD` from `backend/.env`, or create an account (any `@example.com` address works locally), then pick **Forge Cloud** or **Forge test model**.

<details>
<summary><b>Try real model paths without any account</b></summary>

<br>

Start the fake provider in a third terminal, from `forge\backend`:

```powershell
.\.venv\Scripts\python tests\fake_provider.py 11500
```

It speaks the OpenAI API at `http://127.0.0.1:11500/v1` and Ollama's API at `http://127.0.0.1:11500`. Set `PLATFORM_MODELS=hosted_vllm/busy-model,hosted_vllm/fake-coder` and `VLLM_BASE_URL=http://127.0.0.1:11500/v1` in `backend/.env` to watch Forge Cloud fall back from a busy model. Put `[fake:429]`, `[fake:quota]`, `[fake:401]` or `[fake:cut]` in a message to force errors.

</details>

<details>
<summary><b>Use Neon instead of the local SQLite file</b></summary>

<br>

Copy `backend/.env.example` to `backend/.env`, paste your Neon pooled connection string into the `DATABASE_URL=` line, and restart `run_dev.py`. It creates the tables and the demo account in Neon.

</details>

## Project layout

```
forge/
├─ backend/     FastAPI: accounts, chats, versioned projects, AI gateway (LiteLLM), encrypted keys, admin API
├─ frontend/    Vite: home page (/), the app (/app/) and the admin console (/admin/)
├─ desktop/     Tauri 2 Windows app around the same frontend (Rust: files, runner, Git, Ollama, keychain)
├─ templates/   Starter projects the coding agent builds on
├─ loadtest/    Locust script and memory measurements
├─ docs/        Deploy guide, project history and the README's art
├─ .github/     Desktop release and weekly database backup (GitHub Actions)
└─ render.yaml  Render Blueprint: forge-api and the forge-web website
```

## Built with

| Part | Tools |
|---|---|
| API | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, LiteLLM, Argon2, JWT with rotating refresh tokens |
| Web app | Vite, plain JavaScript, CodeMirror, Sucrase for the React preview |
| Windows app | Tauri 2, Rust (git2, tree-sitter), WebView2, NSIS installer with signed auto-update |
| Data | Postgres on Neon; SQLite for local development and tests |
| Hosting | Render (API and website), GitHub Actions (desktop releases, weekly encrypted backups), optional Grafana Cloud and Sentry |

## Deploy your own

Forge runs free on **Neon** (database) and **Render** (API and website) from the Blueprint in [`render.yaml`](render.yaml). Every step, every setting and the Windows release are in **[docs/DEPLOY.md](docs/DEPLOY.md)**.

Every change to the app also makes a new Windows version: GitHub Actions builds and publishes it, installed apps offer **Restart and update**, and the website's Download button picks it up. How to build it on your PC: [desktop/README.md](desktop/README.md).

## Tests

```powershell
cd forge\backend; .\.venv\Scripts\python -m pytest -q
```

```powershell
cd forge\frontend; npm test
```

```powershell
cd forge\desktop\src-tauri; cargo test
```

<details>
<summary><b>API reference</b></summary>

<br>

The full, interactive list is at `/api/docs` on a running server. The main routes:

| Method | Path | What it does |
|---|---|---|
| GET | `/api/health` | Uptime check. Add `?db=1` to also check the database. |
| POST | `/api/auth/register`, `/api/auth/login` | Returns an access token, a refresh token and the user. |
| POST | `/api/auth/refresh`, `/api/auth/logout` | Rotates or revokes a refresh token. |
| POST | `/api/auth/password`, `/api/auth/forgot` | Change your password; ask the team for a temporary one. |
| GET | `/api/me` | The signed-in user. |
| GET, POST | `/api/chats` | List chats; create one, or update it if the id exists. |
| GET, PATCH, DELETE | `/api/chats/{id}` | Read, rename or delete a chat. |
| GET, POST | `/api/chats/{id}/messages` | List messages; add or update one. |
| GET, POST | `/api/projects` | List or create projects. |
| GET, POST | `/api/projects/{id}/versions` | Version history; save changed or deleted files as a new version. |
| GET | `/api/projects/{id}/files?version=N` | All files of the latest (or a given) version. |
| POST | `/api/projects/{id}/restore/{N}` | Restore version N as a new version. |
| POST | `/api/ai/stream` | Streams an answer (Forge Cloud, your key, or the test model). |
| GET | `/api/ai/models`, `/api/ai/quota` | Models and providers; today's Forge Cloud prompts. |
| GET, PUT, DELETE | `/api/keys`, `/api/keys/{provider}` | Your saved keys (encrypted; last 4 characters shown). |
| * | `/api/admin/*` | The admin console. Every route checks the admin role. |

</details>

## How it was built

Forge was built in phases: accounts and sync, the AI gateway, the coding agent, the Windows app, hardening for real users, and the admin console. What each phase added, with its test and load-test results, is in **[docs/HISTORY.md](docs/HISTORY.md)**.

Paper mode follows the pipeline of [PaperOrchestra](https://github.com/Ar9av/PaperOrchestra) (MIT; Song et al., 2026, arXiv:2604.05018): outline, plotting and verified literature search side by side, section writing, its AI failure-mode gate and claim checks, and a review loop with a devil's-advocate reviewer that keeps a revision only when the score doesn't drop. The LaTeX uses each venue's official class or style file; the NeurIPS, ICML, ICLR, ACL and Springer Nature files aren't included (they aren't in TeX Live and state no licence that allows it), so the README in each download says where to get them. The design rules and template checks for the apps Forge builds are adapted from [Impeccable](https://github.com/pbakaus/impeccable) (Apache-2.0).

<img src="docs/readme/divider.svg" width="100%" alt="">

<p align="center">
<a href="https://forge-web-2u4i.onrender.com/"><b>Try Forge</b></a> ·
<a href="https://github.com/step2codehelp-dotcom/forge/releases/latest"><b>Download for Windows</b></a> ·
<a href="docs/DEPLOY.md"><b>Deploy guide</b></a>
<br>
<sub>Forge is in public beta. Please use test data only.</sub>
</p>
