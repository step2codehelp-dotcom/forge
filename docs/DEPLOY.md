# Deploying Forge (free tier)

This puts Forge online for testing at ₹0 with three free accounts: GitHub (the code), Neon (the database) and Render, which runs two separate services from one Blueprint (`render.yaml`):

| Part | Service | Free plan limits that matter |
|---|---|---|
| Database | **Neon** Postgres | 1 GB storage, 100 CU-hours a month, sleeps after 5 minutes idle (wakes in about a second). Never expires. |
| API (FastAPI) | **Render** web service `forge-api` | 0.1 CPU, 512 MB RAM, sleeps after 15 minutes idle (about a minute to wake), 750 hours a month, no disk. |
| Website: home page, `/app/`, `/admin/` | **Render** static site `forge-web` | Served from Render's CDN and never sleeps. Uses none of the 750 hours. |

Check each provider's pricing page before you rely on these numbers; free plans change.

**Why Neon and Render?** Neon only stores data: it can't run the Python API or serve web pages. Render runs the API, which holds the secrets (database password, provider keys) and talks to Neon and the AI providers, and it serves the website's files. Because the website is a static site, the home page opens instantly even while the free API is asleep.

**Bandwidth.** A free Render workspace includes 5 GB of outbound traffic a month (Dec 2026), shared by `forge-api` and `forge-web`. Forge's pages are small (the app is about 100 KB on a first visit, then cached), so a group of 10 testers uses a small part of it. If the workspace goes over with no payment method linked, Render suspends the free services until the next month, so check **Billing → Usage** now and then. If traffic grows, move the website to Cloudflare Pages, which has no bandwidth limit (section 3b).

Render deploys from GitHub, so step 0 puts the code there. After that, every `git push` updates the API and the website on its own.

---

## 0. GitHub (the code)

1. On github.com, click **New repository**. Name it, for example, `forge`, choose **Private** (to offer the Windows app, you'll make it public in section 8), and don't add a README, .gitignore or license (the project has them).
2. In PowerShell, from this `forge` folder (it must be the repository root, so that `render.yaml` and `.github/` are at the top):

```powershell
git init -b main
```

```powershell
git add .
```

3. Before the first commit, check that no secrets or installed packages are included. This must print nothing:

```powershell
git status --short | Select-String -Pattern '\.env$|\.venv|node_modules|\.db$|target/'
```

   `backend/.env` holds the database password, the sign-in secret and the encryption key: it stays on your PC and its values go into Render instead. The `.env.example` files are safe to push.
4. Commit and push (replace `YOUR-NAME`). The first push opens a browser window to sign in to GitHub:

```powershell
git commit -m "Forge v2"
```

```powershell
git remote add origin https://github.com/YOUR-NAME/forge.git
```

```powershell
git push -u origin main
```

5. On GitHub, open the repository and check that `backend/.env` is **not** there.

Later changes: `git add .`, `git commit -m "what changed"`, `git push`. Render redeploys what changed on its own: `forge-api` for changes under `backend/`, `forge-web` for changes under `frontend/` or `templates/`.

**If a secret is ever pushed by mistake,** deleting the file is not enough: it stays in the history. Change the secret right away (reset the Neon password, create new provider keys), then update it in Render.

## 1. Neon (database)

1. Sign up at neon.tech and create a project. **The Neon region and the Render region must match**, because each API request makes several database round trips (from India to US East that is about 1 second per request). `render.yaml` uses Render **ohio**, which matches Neon **AWS US East 2 (Ohio)**. For users in India, Neon **AWS Asia Pacific (Singapore)** with Render `region: singapore` is faster; a Neon project's region can't be changed later, so create a new project if you switch.
2. On the project dashboard, open **Connect**:
   - Turn **Connection pooling on** and copy the connection string. Its host contains `-pooler`. This is `DATABASE_URL`.
   - Turn pooling **off** and copy that string too. This is `MIGRATION_DATABASE_URL` (optional, used only for schema changes).
3. Keep both strings secret. They contain the database password.

The app creates its tables itself on first start (Alembic migrations), so there is nothing to run in Neon.

## 2. Render (API and website)

1. Sign up at render.com with GitHub.
2. Click **New → Blueprint** and pick your repository. Render reads `render.yaml` and proposes three free services: the web services `forge-api` and `forge-tex` (Paper mode's PDF maker) and the static site `forge-web`.
3. Fill in the values it asks for:
   - `DATABASE_URL`: the pooled Neon string.
   - `MIGRATION_DATABASE_URL`: the direct Neon string, or leave it empty.
   - `CORS_ORIGINS` (forge-api) and `VITE_API_URL` (forge-web): **leave both empty.** Each needs the other service's address, which exists only after the first deploy. You set them in step 3.
   - `JWT_SECRET` and `ENCRYPTION_KEY` are generated for you. Never change `ENCRYPTION_KEY` later: users' saved keys can't be read without it.
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD`: your admin account (password at least 12 characters). Forge creates it at start-up, so you never sign up for it. Keep the password in a password manager, not in a file in the repository.
   - `SIGNUP_MODE`: `open` lets anyone create an account; `invite` means only you add people (in the admin console). You can switch it later in the console.
   - `PLATFORM_MODELS`: leave it empty and set up Forge Cloud in the admin console instead (section 5). It is still read while the console has no models: the Forge Cloud models in fallback order, for example `openrouter/qwen/qwen3-coder:free,groq/openai/gpt-oss-120b` with `OPENROUTER_API_KEY` and `GROQ_API_KEY`.
   - `MOCK_AI=1` also offers the "Forge test model", which uses no quota. This is only the starting value: turn it off in the admin console (Limits and access) once real models work.
   - Memory: the AI gateway (LiteLLM) adds about 250 MB, so the service uses about 355 MB of the free 512 MB at rest and about 390 MB under load (measured in Phase 6). On the free plan's tenth of a CPU, the gateway can take up to a minute to load after the service wakes up. The first answer after a wake-up waits for it.
4. Click **Apply** and wait for both services to deploy (a few minutes).
5. Open forge-api's address (shown at the top of its page, for example `https://forge-api-xxxx.onrender.com`) followed by `/api/health?db=1`. You should see `"status":"ok"` and `"database":"ok"`.

If the build fails on the Python version, add an environment variable `PYTHON_VERSION` with a full 3.12 version that Render lists as supported (for example `3.12.11`), then redeploy.

## 3. Connect the website and the API

1. Copy forge-api's address from the top of its page in Render, for example `https://forge-api-xxxx.onrender.com`.
2. Open **forge-web → Environment**, set `VITE_API_URL` to that address (no slash at the end), and choose **Save, rebuild, and deploy**. The address is built into the site, so it needs this rebuild.
3. Copy forge-web's address, for example `https://forge-web-xxxx.onrender.com`.
4. Open **forge-api → Environment** and set `CORS_ORIGINS` to forge-web's address plus the Windows app, comma-separated. Save, and Render redeploys.

```
https://forge-web-xxxx.onrender.com,http://tauri.localhost
```

The home page is at forge-web's address, the app at `/app/` and the admin console at `/admin/`. `render.yaml` also gives the site its security headers and long caching for `/assets/`.

5. Paper mode's **View the PDF** (optional): copy forge-tex's address and set it as `TEX_URL` on **forge-api → Environment**. Without it, finished papers offer Open in Overleaf and the LaTeX ZIP instead. `TEX_TOKEN` is copied from forge-tex for you. forge-tex's first build takes a few minutes: it downloads Tectonic and the LaTeX packages for every venue. Check it at its address followed by `/health` (`"engine": "Tectonic 0.17.0"`).

- **Your own domain:** add it under **forge-web → Settings → Custom Domains**, then add it to `CORS_ORIGINS` too.
- **Windows download button:** nothing to set. The home page asks GitHub for the newest Windows release each visit (section 8), so a new version needs no redeploy. Until there is one, the button says the Windows app is on its way. If your repository isn't `step2codehelp-dotcom/forge`, set `VITE_DESKTOP_REPO` on forge-web to yours (`owner/name`).

## 3b. Optional: the website on Cloudflare Pages instead

Cloudflare Pages has no bandwidth limit, so use it if your traffic outgrows Render's 5 GB a month.

1. At dash.cloudflare.com, open **Workers & Pages → Create → Pages → Connect to Git**, and pick the same repository.
2. Build settings: framework preset **Vite** (or None), root directory `frontend`, build command `npm run build`, output directory `dist`.
3. Environment variables (Production): `VITE_API_URL` = forge-api's address, `NODE_VERSION` = `22`, and the optional `VITE_DESKTOP_REPO` and `VITE_SENTRY_DSN`.
4. Save and deploy. The site is at `https://<project>.pages.dev`. Its security headers come from `frontend/public/_headers`.
5. Put the Pages address in forge-api's `CORS_ORIGINS` instead of forge-web's.
6. To stop running forge-web, delete its block from `render.yaml` and push, then delete the service in Render (**forge-web → Settings → Delete**).

Preview deployments get their own random addresses, and the API refuses them unless you add them to `CORS_ORIGINS`.

## 4. Try it

1. Open forge-web's address and click **Try in browser**. The first request may take up to a minute while Render wakes up. The sign-in screen says so.
2. Sign in (or create an account, if sign-up is open), pick **Forge Cloud** (or **Forge test model**) in the model menu, and send a message in Agent or Code mode.
3. To use your own provider, open **Models and keys** (the key button), pick the provider, paste the key and choose a model.
4. Reload the page and sign in on another browser: your chats and files come back from the database.

## 5. Admin console

Open forge-web's address followed by `/admin/` (for example `https://forge-web-xxxx.onrender.com/admin/`) and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Admins also get an **Admin console** link in the app's sidebar. Every admin action is checked on the server, and the console never shows anyone's chats, files or own keys: only usage numbers.

- **Forge Cloud**: add a key for any provider (OpenAI, Anthropic, Groq, OpenRouter, Gemini, your own vLLM or OpenAI-compatible server and 40 more), press **Test**, then tick the models everyone can use. Keys are encrypted with `ENCRYPTION_KEY`; only their last four characters are shown. People see these models in the app's model menu, under **Auto**, in the order you set. Their cost is yours.
- **Users**: search, see each person's Forge Cloud use, add accounts (Forge makes a password you hand over), reset passwords, turn accounts off or on, make admins, delete accounts.
- **Limits and access**: prompts per day, tokens per day, tokens per month and answers at once, for everyone and per person (empty = no limit). Sign-up open or invite-only; allow or hide **My key** and **Local**; the Forge test model.
- **System**: maintenance mode with a message (people can read their chats but can't start answers; you still can), plus database, gateway, queue, memory and settings checks.
- **Monitoring**: requests, server errors, response time, memory (against Render's 512 MB) and AI answers for the last hour, 6 hours or 24 hours, with a **Numbers** table of every value. The numbers live in the server's memory, so they start again after a restart or redeploy; connect Grafana (section 5b) to keep 14 days. This page never wakes the database.
- **Errors**: errors from the server, the website and the Windows app, the same error listed once with a count, its stack trace and where it happened. **Mark fixed** removes one; the newest 200 are kept. Prompts, code, keys and email addresses are removed before anything is saved. The **Errors** menu item shows how many came in during the last 24 hours.
- **Audit log**: every change made in the console, who made it and when. Passwords and keys are never written to it.
- **Database**: how full the database is (a warning shows on every console page from 80%), each table's rows and size, **Download backup** (one JSON file with every table except sign-in sessions; it holds password hashes and encrypted keys, so keep it private), and deleting data one table at a time or all at once. Deleting asks for `DELETE` and your admin password, keeps admin accounts, settings, Forge Cloud keys and the audit log, and can't be undone.
- **Password requests**: "Forgot password?" on the sign-in screen sends a request that appears at the top of **Users** (and, with `RESEND_API_KEY`, in the `SUPPORT_EMAIL` inbox). **Make temporary password** shows the password and a ready-to-send email; at their next sign-in Forge asks them to choose their own.

Forgot the admin password: set `ADMIN_PASSWORD` to a new one and `ADMIN_PASSWORD_RESET=1` on Render, let it redeploy once, then delete `ADMIN_PASSWORD_RESET`. If `ADMIN_EMAIL` belongs to an account that already exists, Forge makes it the admin with `ADMIN_PASSWORD`.

## 5b. Uptime monitor, error log and Grafana

**Uptime monitor** (free, for example UptimeRobot). It emails you when the site is down. Create three HTTP monitors:

| Monitor | Address | Every | Why |
|---|---|---|---|
| API | `https://<your-service>.onrender.com/api/health` | 10 minutes | Alerts you when the API is down. It also keeps the free Render service awake (it sleeps after 15 minutes idle, and the next visitor waits about a minute). |
| Database | `https://<your-service>.onrender.com/api/health?db=1` | 60 minutes | Answers 503 when the API can't reach Neon. Each check wakes Neon for about 5 minutes, which uses about 15 of the 100 free CU-hours a month at this rate. |
| Website | forge-web's address, for example `https://forge-web-xxxx.onrender.com/` | 30 minutes | Alerts you if the website is down. |

- The API monitor uses about 744 of Render's 750 free hours a month, so it only works for **one** free web service. Static sites such as forge-web don't use these hours.
- `/api/health` without `?db=1` does not touch the database, so Neon can still sleep between the hourly checks.

**Error log** (built in, nothing to set up). Errors from the API, the website and the Windows app appear in the admin console under **Errors**. The website and the app send at most 5 a page, and the API accepts at most 10 a minute from one address.

**Sentry** (optional, free plan with a monthly limit). Only if you want error emails and Sentry's tools as well. Create a Sentry account, then two projects: **FastAPI** for the API and **Browser JavaScript** for the web app. Each project has a DSN (Settings, Client Keys).

- Render: set `SENTRY_DSN` to the FastAPI project's DSN.
- forge-web (Render → Environment): set `VITE_SENTRY_DSN` to the browser project's DSN, then redeploy it (it is read when the site is built).

What leaves Forge, to Sentry or into the error log: the error, its stack trace and the request's method and path. Never prompts or code, provider keys, sign-in tokens or cookies, email addresses, local variable values, console output or anything typed. Text that looks like a key is masked.

### Monitoring with Grafana (optional, free)

Grafana Cloud's **free plan has no time limit**: it keeps 14 days of history and allows 10,000 series (Forge uses a few hundred). When you sign up you get a 14-day trial of the paid plan; after it ends the account moves to the free plan by itself and keeps working. The admin console's **Monitoring** page works without Grafana; Grafana adds history past restarts, a bigger dashboard and email alerts.

Grafana reads `/api/metrics` on your API once a minute. It only sees totals (requests per route, errors, response times, memory, AI answers and tokens per mode, database size, number of accounts): never chats, prompts, emails or anything about one person. Reading it never wakes the database. It does keep Render awake, like the API monitor above, so it uses no extra hours.

1. Create a free account at [grafana.com](https://grafana.com) and a stack (any name and region).
2. Admin console, **Monitoring**, **Grafana**: press **Make a token** and copy it (it is shown once). Copy the **Address for Grafana** too: `https://<your-service>.onrender.com/api/metrics`.
3. In Grafana: **Connections**, **Add new connection**, search for **Metrics Endpoint**, and create a scrape job:
   - Name: `forge`
   - Scrape job URL: the address from step 2
   - Scrape interval: 1 minute
   - Authentication: **Bearer**, with the token from step 2 (or **Basic** with any username and the token as the password)
   - Press **Test connection**, then **Save scrape job**. Within a few minutes the console's Grafana card says **Connected**.
4. **Dashboards**, **New**, **Import**: upload [`docs/grafana/forge-dashboard.json`](grafana/forge-dashboard.json) and pick your stack's Prometheus data source (`grafanacloud-<stack>-prom`).
5. Copy the dashboard's address and paste it in the console (**Add the dashboard link**), so **Open in Grafana** takes you straight there.
6. Optional alerts: **Alerting**, **Alert rules**, **New alert rule**, with the Prometheus data source and one of these queries. Grafana emails your account's address.

| Alert | Query | Fire when |
|---|---|---|
| API not answering | `absent_over_time(forge_build_info[5m])` | it has a value (no numbers for 5 minutes) |
| Memory nearly full | `max(forge_process_resident_memory_bytes)` | above `450000000` (Render stops the service at 512 MB) |
| Database nearly full | `max(forge_database_size_bytes) / max(forge_database_size_limit_bytes)` | above `0.8` |
| Server errors | `sum(increase(forge_http_requests_total{status="5xx"}[15m]))` | above `5` |
| AI answers failing | `sum(increase(forge_ai_answers_total{outcome!~"ok\|stopped"}[15m]))` | above `10` |

Lost the token or think someone has it: **Make a new token** (the old one stops working at once) and paste the new one into the scrape job. **Remove** turns `/api/metrics` off (it answers 404). Instead of a console token you can set `METRICS_TOKEN` on Render; the console then shows "Set on the server".

## 6. Load testing the deployed API (optional)

Run this from your PC, not from Render:

```powershell
cd forge\loadtest
.\.venv\Scripts\locust -f locustfile.py --headless -u 30 -r 1 -t 10m --host https://<your-service>.onrender.com --csv results\render --html results\render.html
```

Each run creates about 30 test accounts and a few thousand rows in Neon. A 10-minute run uses roughly 0.2 CU-hours. Expect slower responses than a local run: the free plan has a tenth of one CPU.

## 7. Weekly database backup

Neon's free plan keeps only a short history, so Forge backs up the database every Saturday with a GitHub Action (`.github/workflows/backup.yml`). Each run:

1. Dumps the database with `pg_dump`. The row count of every table is taken from the same snapshot.
2. Restores the dump into an empty Postgres inside the job and checks that every table has exactly the same number of rows. If not, the run fails, nothing is kept, and GitHub emails you.
3. Encrypts the dump with your passphrase (AES-256) and keeps it:
   - **without Cloudflare**: as a file on the run (Actions, the run, **Artifacts**) for 90 days. The row counts are encrypted too.
   - **with Cloudflare R2** (optional, free up to 10 GB): in your R2 bucket, kept as long as you like.

Until the two secrets below are set, each run only says "Backups are off" and passes.

**Set it up once (required):**

1. Make a long random passphrase and keep it in your password manager. **Without it, the backups can't be opened**, and GitHub won't show it to you again. The repository is public, so anyone signed in to GitHub can download a run's files: the passphrase is what keeps them private. The run refuses one shorter than 20 characters. This makes a good one in PowerShell:

```powershell
-join ((48..57) + (65..90) + (97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ })
```

2. GitHub repository, **Settings, Secrets and variables, Actions**, **New repository secret**:

| Secret | Value |
|---|---|
| `NEON_DIRECT_URL` | Neon's **direct** connection string (Neon, **Connect**, turn off **Connection pooling**; the host has no `-pooler`): `pg_dump` needs one session for the whole snapshot. |
| `BACKUP_PASSPHRASE` | The passphrase from step 1. |

3. **Actions** tab, **Weekly database backup**, **Run workflow**. Check that it passes and that the run has a file under **Artifacts**.

**Keep backups in Cloudflare R2 instead (optional):**

1. Cloudflare dashboard, **R2**: create a bucket, for example `forge-backups`. Under **Manage API tokens**, create a token with **Object Read & Write** on that bucket only. Note the Access Key ID, the Secret Access Key and your Account ID.
2. In the bucket's settings, add a lifecycle rule: delete objects with the prefix `backups/` after 60 days. That keeps about 8 weekly backups.
3. Add four more repository secrets: `R2_ACCOUNT_ID` (your Account ID), `R2_BUCKET` (the bucket name), `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` (from the token). Set all four or none.
4. Run the workflow again and check that a file appears in the bucket under `backups/`.

GitHub pauses scheduled workflows in a repository with no commits for 60 days. If that happens, re-enable it in the Actions tab.

**Restore a backup** (on Windows; you need [GnuPG](https://gnupg.org) or Git for Windows, and the PostgreSQL 18 command line tools):

1. Get the backup:
   - from a run: Actions, **Weekly database backup**, the run, **Artifacts**, download and unzip it. It holds `forge.dump.gpg` and `forge.dump.counts.json.gpg`.
   - from R2: download the `.dump.gpg` file and its `.counts.json`.
2. Decrypt it (it asks for the passphrase). For a backup from a run, decrypt the row counts too:

```powershell
gpg -o forge.dump -d forge.dump.gpg
```

```powershell
gpg -o forge.dump.counts.json -d forge.dump.counts.json.gpg
```

3. In Neon, create a new branch or an empty database to restore into, and copy its **direct** connection string. Never restore over the live database: check the copy first.
4. Restore and check:

```powershell
pg_restore --no-owner --no-acl --exit-on-error --dbname="<direct connection string>" forge.dump
```

```powershell
cd forge\backend
```

```powershell
.\.venv\Scripts\python scripts\backup.py check "<direct connection string>" <path to the .counts.json file>
```

5. When the check passes, point Render's `DATABASE_URL` at the restored database (its **pooled** connection string) and redeploy.

## 8. Windows desktop app (optional)

The Windows app is the same Forge, signed in to the same `forge-api`, so accounts and chats are shared with the website. It adds what a web page can't do: projects in `Documents\Forge Projects`, a **Run** button for commands (it asks first), local AI models with Ollama, keys kept in Windows Credential Manager, an offline copy of chats and one-click Undo. GitHub builds the installer (`.github/workflows/desktop-release.yml`), so you don't need Rust on your PC. More detail: `desktop/README.md`, Release.

**First, make the repository public.** People download the installer, and installed apps look for updates, from the repository's GitHub Releases. GitHub lets only people with access to a private repository download those, so with a private repository nobody else can install or update the app. Change it under **Settings → General → Danger Zone → Change visibility**. The code holds no secrets (step 0 checked), but anyone can read it. Keeping the code private would mean publishing the installers from a separate public repository, which needs a change to the release workflow (not set up). GitHub Actions is free for public repositories.

1. **Make the update signing key** (once, on your PC). Pick a password when asked. Back up both files and never commit them (`desktop/.gitignore` ignores them). If you lose the key, installed apps can't be updated.

```powershell
cd forge\desktop
```

```powershell
npm install
```

```powershell
npx tauri signer generate -w "$HOME\.tauri\forge-updater.key"
```

2. **Add the settings on GitHub:** the repository's **Settings → Secrets and variables → Actions**.

| Name | Kind | Value |
|---|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | Secret | The whole text of `forge-updater.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Secret | Its password |
| `TAURI_UPDATER_PUBKEY` | Variable | The whole text of `forge-updater.key.pub` |
| `FORGE_API_URL` | Variable | forge-api's address, for example `https://forge-api-xxxx.onrender.com` (no slash at the end) |

3. **Check `CORS_ORIGINS`** on forge-api includes `http://tauri.localhost` (step 3 adds it). The installed app loads from that address.
4. **Releases build themselves.** Every push to `main` that changes the app (`frontend/`, `desktop/` or `templates/`) starts the "Desktop release" run in the **Actions** tab. You can also start it there by hand (**Run workflow**). It takes about 15 minutes:
   - picks the next version: the first two numbers from `desktop/src-tauri/Cargo.toml` (now `0.4`), the last one up by one from the newest release (0.4.1, 0.4.2 ...). Put `0.5.0` in `Cargo.toml` to start 0.5.
   - checks the settings, runs the Rust tests and builds the installer with `FORGE_API_URL`
   - signs the update and publishes "Forge for Windows 0.4.x" with `Forge_0.4.x_x64-setup.exe`, the same file as `Forge-Setup.exe`, the `.sig` file and `latest.json`
5. **Installed apps update themselves.** A few seconds after it starts, Forge checks for a newer release and shows **Restart and update**.
6. **The Download button finds it too.** The home page asks GitHub for the newest release, so the button always offers the latest installer. `https://github.com/OWNER/REPO/releases/latest/download/Forge-Setup.exe` is a link that never changes, for anywhere else.

Every change to the app goes out to everyone this way, so try it in the browser first. To pause automatic releases, add the variable `DESKTOP_AUTO_RELEASE` = `off` (Settings → Secrets and variables → Actions → Variables); **Run workflow** still makes one when you want it.

**What your users see:** the app runs on Windows 10 and 11, 64-bit. Without a paid code-signing certificate, Windows shows "Windows protected your PC" the first time; **More info → Run anyway** gets past it (a certificate removes it: `desktop/README.md`, Release step 8). They sign in with the same account as on the website, or use the app without an account, and then everything stays on that PC.

**If the run fails,** open it in the Actions tab: the first failing step says what's missing, for example "Set the FORGE_API_URL variable". Nothing is published by a failed run; the next push or **Run workflow** tries the same version again.

## 9. Google Forms and Sheets (optional)

In Agent mode, "make a Google Form for event registration" gives a form card, and any spreadsheet gets a **Google Sheets** button. With a Google sign-in client set up, **Create in Google** makes the real Form or Sheet in the person's own Google Drive. Without it, Forge gives the no-setup way: an Apps Script to paste into script.google.com for forms, and an Excel file to import for sheets.

Forge asks Google only for `drive.file`: it can open and change **only the files it makes**, nothing else in the person's Drive. The sign-in happens in Google's own window, and the access lasts about an hour, kept in the browser's memory only (not saved, not sent to forge-api).

1. Go to [console.cloud.google.com](https://console.cloud.google.com), sign in with your Google account and create a project (for example "Forge").
2. **APIs & Services → Library:** turn on **Google Sheets API** and **Google Forms API**.
3. **Google Auth Platform → Branding** (older consoles: "OAuth consent screen"): app name "Forge", your support email. **Audience:** External. **Data Access:** add the scope `.../auth/drive.file`.
4. **Clients → Create client → Web application.** Under **Authorised JavaScript origins** add the website's address, for example `https://forge-web-xxxx.onrender.com`, and `http://localhost:5173` for local use. No redirect URIs are needed. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`).
5. Put it in forge-api's `GOOGLE_CLIENT_ID` on Render (and in `backend/.env` locally), then redeploy or restart.

**Testing vs. published:** while the app's status is "Testing", only the Google accounts you add under **Audience → Test users** can sign in, and Google shows them an "unverified app" notice. To open it to everyone, press **Publish app**; Google may ask you to verify the app's name, home page and privacy policy before the notice goes away. The desktop app uses the no-setup way (Google's sign-in window can't open inside it).

## 10. Tools: online MCP servers (nothing to set up)

People connect online MCP servers (for example GitHub's, `https://api.githubcopilot.com/mcp/` with a personal access token) in **Settings → Tools**, and Agent mode can use their tools. Every call is shown first and runs only when the person allows it; only tools that just read can be "always allowed".

- **Works on the free plan.** Forge's server makes the calls with the HTTP client it already has: no Docker, no new package, and almost no extra memory. The web app and the desktop app (signed in) use the same server, so tools work in both. Without an account the desktop app asks people to sign in.
- **Safe by default.** Only public `https://` addresses; private and internal addresses are refused (checked again after connecting), redirects aren't followed, and answers are capped in size and time. Tokens are encrypted with `ENCRYPTION_KEY` like provider keys and never sent back.
- **Not yet:** servers that only allow signing in through a browser window (OAuth, such as Notion's) and the older SSE-only servers.
- **Turn it off** for everyone in the admin console: Settings → What people can use → Tools.

## Environment variables

| Variable | Where | Meaning |
|---|---|---|
| `ENVIRONMENT` | forge-api | `production` turns off the API docs pages and requires a real `JWT_SECRET`. |
| `DATABASE_URL` | forge-api | Neon pooled connection string. Locally it defaults to a SQLite file. |
| `MIGRATION_DATABASE_URL` | forge-api | Optional Neon direct connection string for migrations. |
| `JWT_SECRET` | forge-api | Signs sign-in tokens. Changing it signs everyone out. |
| `CORS_ORIGINS` | forge-api | Comma-separated web app addresses allowed to call the API. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | forge-api | The admin account, made or updated at start-up. Password at least 12 characters in production. |
| `ADMIN_PASSWORD_RESET` | forge-api | `1` sets the admin's password to `ADMIN_PASSWORD` at the next start and signs the admin out everywhere. Remove it afterwards. |
| `SIGNUP_MODE` | forge-api | `open` (anyone can sign up) or `invite` (only the admin adds people). Starting value: the admin console can change it. |
| `MOCK_AI` | forge-api | `1` also offers the Forge test model (test answers, no quota). Starting value: the admin console can change it. |
| `ENCRYPTION_KEY` | forge-api | Encrypts users' saved provider keys. Comma-separate several to rotate: the first encrypts, all decrypt. Required in production. |
| `PLATFORM_MODELS` | forge-api | Used only while the admin console has no Forge Cloud models. Models in fallback order (LiteLLM names). Add `@N` to cap a model's output tokens, e.g. `groq/llama-3.3-70b-versatile@4000`. |
| `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY` | forge-api | Forge's own keys for the Forge Cloud models. |
| `VLLM_BASE_URL`, `VLLM_API_KEY` | forge-api | Your own GPU server (vLLM) for `hosted_vllm/...` Forge Cloud models. |
| `DAILY_QUOTA` | forge-api | Forge Cloud prompts per person per day (default 20) until the admin console sets limits. Failed prompts don't count. |
| `PLATFORM_RPM` | forge-api | Forge Cloud requests per minute for everyone together (default 15). Extra requests wait in a queue for up to `QUEUE_MAX_WAIT_S` (default 120). |
| `MAX_OUTPUT_TOKENS`, `MAX_STREAMS_PER_USER` | forge-api | Longest answer (default 16000) and answers one person can stream at once (default 2; the admin console can change it). |
| `SENTRY_DSN` | forge-api | Optional Sentry project for API errors, as well as the built-in error log. Empty = none are sent to Sentry. |
| `METRICS_TOKEN` | forge-api | Optional token for Grafana to read `/api/metrics`. Usually left empty: make one in the admin console (Monitoring) instead. Empty and no console token = `/api/metrics` is off. |
| `SUPPORT_EMAIL` | forge-api | Shown on the sign-in screen's "Forgot password" page; new requests are emailed here when `RESEND_API_KEY` is set. |
| `RESEND_API_KEY` | forge-api | Optional [Resend](https://resend.com) key for that email. Sign up with the `SUPPORT_EMAIL` address: Resend's test sender only delivers to its own account's address. Render's free plan blocks SMTP, so Forge uses Resend's HTTP API. |
| `DB_SIZE_LIMIT_MB` | forge-api | The database plan's storage, for the admin console's Database page and its 80% warning. Empty = Neon free (1 GB). |
| `SENTRY_TRACES_RATE` | forge-api | Share of requests to time in Sentry, 0 to 1 (default 0: errors only). |
| `SEARXNG_URL` | forge-api | Your SearXNG server, for web search in the Agent's Sources tab. Free if you host it. |
| `TAVILY_API_KEY`, `EXA_API_KEY`, `SERPER_API_KEY` | forge-api | Or one of these search services instead. With no search set up, the Sources tab is hidden. |
| `TMDB_API_KEY` | forge-api | Films now in cinemas for Agent mode's live apps (free key from themoviedb.org, v3 key or v4 read token). Empty: the agent offers a search on the booking site instead. |
| `GOOGLE_CLIENT_ID` | forge-api | Agent mode's **Create in Google** for forms and spreadsheets (section 9). Public, not a secret. Empty: the no-setup way. |
| `OSM_TOOLS`, `NOMINATIM_URL`, `OVERPASS_URL` | forge-api | Real places for Agent mode's live apps, from OpenStreetMap with no key (on by default). The public servers are for light use: point these at your own copies, or set `OSM_TOOLS=false`, for a busy site. |
| `TEX_URL` | forge-api | forge-tex's address: Paper mode shows and downloads the paper as a PDF in its venue's format. Empty: papers offer Open in Overleaf instead. |
| `TEX_TOKEN` | forge-api, forge-tex | The same random value on both (render.yaml makes it): only forge-api may ask forge-tex for PDFs. |
| `TEX_PER_HOUR`, `TEX_TIMEOUT_S` | forge-api | PDFs per person per hour (default 20) and how long to wait for one (default 240 s, as forge-tex may be asleep). |
| `SEARCH_TIMEOUT_S` | forge-api | How long one web search may take (default 12 seconds). |
| `ALLOW_PRIVATE_URLS` | forge-api | `1` lets "My key" base URLs point at private networks (for self-hosting inside a company). Off in production by default. |
| `VITE_API_URL` | forge-web | forge-api's address, which the website calls. Built into the site: redeploy forge-web after changing it. |
| `VITE_SENTRY_DSN` | forge-web | Optional Sentry project for web app errors, as well as the built-in error log. Empty = none are sent to Sentry. |
| `VITE_DESKTOP_REPO` | forge-web | The GitHub repository (`owner/name`) whose newest Windows release the home page offers. Default `step2codehelp-dotcom/forge`. `VITE_DESKTOP_DOWNLOAD_URL` with `VITE_DESKTOP_VERSION` sets a fixed link instead. |
| `NODE_VERSION`, `SKIP_INSTALL_DEPS` | forge-web | Set by `render.yaml`: Node 22, and the build command installs exactly what `package-lock.json` lists. |
