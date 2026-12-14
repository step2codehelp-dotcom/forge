# FORGE.md

Project rules for Forge. Forge sends this file with every request, so the style stays the same when the model changes. Edit it any time.

## Stack

- Frontend: React 19 with Vite 8 (`frontend/`)
- Backend: Express 5 on Node.js 22.13+ (`backend/`)
- Database: Postgres 17 in Docker (`docker-compose.yml`), through the `pg` package

## How to run

- `docker compose up -d` (database), then `npm install` and `npm run dev` (starts the API and the frontend together)
- Frontend: http://localhost:5173 · API: http://localhost:3001
- `npm test` runs the smoke tests in `test/`

## Folder layout

- `frontend/` React frontend (Vite). `frontend/src/App.jsx` is the main screen, `frontend/src/api.js` holds every API call.
- `backend/` Express API. `backend/app.js` has the routes, `backend/db.js` the database, `backend/index.js` starts the server.
- `test/` smoke tests (Node's built-in test runner).

## Rules

- Every API route starts with `/api`. The frontend calls relative paths such as `/api/items`; Vite forwards them to the API in development.
- Use the `pg` pool from `backend/db.js` with `$1` placeholders. Change tables in `migrate()` in `backend/db.js`. Routes are async; Express 5 catches their errors.
- Use plain CSS files (no Tailwind or CSS frameworks) so the browser preview works.
- React function components and hooks. One component per file in `frontend/src/components/` when a screen grows.
- Add every new npm package to `package.json` with an exact version.
- Every setting comes from an environment variable and is listed in `.env.example`.
- Keep `/api/health` and the smoke test working.
- API shapes: a list route returns a JSON array, create and update return the saved object, delete returns 204. (The browser preview answers /api calls with sample data in these shapes.)

## Look

- The design comes from Forge UI (`frontend/src/forge-ui.css`) and its theme (`frontend/src/theme.css`), described in `DESIGN.md`. Plain elements already look finished; build screens from its classes (`.header`, `.card`, `.grid`, `.list`, `.empty`, `.badge`, `.alert`...).
- Do not edit `forge-ui.css`. Change colours, fonts and corners in `theme.css`. This app's own styles go in `frontend/src/App.css`, using the theme variables (`var(--accent)`, `var(--surface)`...), never hard-coded colours.
- Icons come from Forge UI: `<i class="icon icon-plus" aria-hidden="true"></i>` (the names are listed in `forge-ui.css`). Never emoji or symbols as icons. One accent colour; no glows, glass blur, gradient text or eyebrow labels.

## Backend

- Validate every input on the server: required fields, types and lengths. Answer `400` with `{ "error": "..." }` that says what to fix.
- Status codes: `201` created, `204` deleted, `404` when a record is missing, `409` for duplicates, `500` only for real crashes. Never send stack traces to the browser.
- Every error is JSON shaped `{ "error": "message" }`; `frontend/src/api.js` shows that message to the person.
- Keep the routes of one resource together. When the app has more than one resource, put each in `backend/routes/<name>.js` and mount it in `backend/app.js`.
- Store `created_at` (and `updated_at` when records change) and return them as `createdAt` / `updatedAt`. Lists come newest first.
- Sample data lives in `backend/sample-data.json`, keyed by API path (`{ "expenses": [...] }` for `/api/expenses`) with the field names the API returns. An endpoint that works something out (totals, stats, a chart's numbers, such as `/api/analytics/summary`) gets its answer there too, keyed by its path (`"analytics/summary": { ... }`), because the preview has no server to compute it. `npm run seed` loads it into the database and the browser preview starts with it, so the app never opens empty. Write 6 to 10 realistic records, and update this file and `backend/seed.js` whenever the data model changes.

## Environment variables

| Name | Meaning |
|---|---|
| `PORT` | API port, default 3001 |
| `DATABASE_URL` | Postgres connection string |
