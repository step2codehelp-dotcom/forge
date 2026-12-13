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

## Environment variables

| Name | Meaning |
|---|---|
| `PORT` | API port, default 3001 |
| `DATABASE_URL` | Postgres connection string |
