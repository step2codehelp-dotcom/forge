# FORGE.md

Project rules for Forge. Forge sends this file with every request, so the style stays the same when the model changes. Edit it any time.

## Stack

- Frontend: React 19 with Vite 8 (`client/`)
- Backend: Express 5 on Node.js 22.13+ (`server/`)
- Database: Postgres 17 in Docker (`docker-compose.yml`), through the `pg` package

## How to run

- `docker compose up -d` (database), then `npm install` and `npm run dev` (starts the API and the frontend together)
- Frontend: http://localhost:5173 · API: http://localhost:3001
- `npm test` runs the smoke tests in `test/`

## Folder layout

- `client/` React frontend (Vite). `client/src/App.jsx` is the main screen, `client/src/api.js` holds every API call.
- `server/` Express API. `server/app.js` has the routes, `server/db.js` the database, `server/index.js` starts the server.
- `test/` smoke tests (Node's built-in test runner).

## Rules

- Every API route starts with `/api`. The frontend calls relative paths such as `/api/items`; Vite forwards them to the API in development.
- Use the `pg` pool from `server/db.js` with `$1` placeholders. Change tables in `migrate()` in `server/db.js`. Routes are async; Express 5 catches their errors.
- Use plain CSS files (no Tailwind or CSS frameworks) so the browser preview works.
- React function components and hooks. One component per file in `client/src/components/` when a screen grows.
- Add every new npm package to `package.json` with an exact version.
- Every setting comes from an environment variable and is listed in `.env.example`.
- Keep `/api/health` and the smoke test working.

## Environment variables

| Name | Meaning |
|---|---|
| `PORT` | API port, default 3001 |
| `DATABASE_URL` | Postgres connection string |
