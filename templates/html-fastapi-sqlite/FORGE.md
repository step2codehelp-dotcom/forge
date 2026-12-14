# FORGE.md

Project rules for Forge. Forge sends this file with every request, so the style stays the same when the model changes. Edit it any time.

## Stack

- Frontend: plain HTML, CSS and JavaScript (`frontend/`), no build step
- Backend: Python 3.11+ with FastAPI, run by Uvicorn (`backend/`)
- Database: SQLite through Python's built-in `sqlite3` (file in `data/`)

## How to run

- `pip install -r requirements.txt`, then `python run.py`
- App and API: http://localhost:8000 (API under `/api`)
- `python -m pytest` runs the smoke tests in `tests/`

## Folder layout

- `frontend/` the web page: `index.html`, `style.css`, `app.js`
- `backend/main.py` the API routes, `backend/db.py` the database, `backend/seed.py` loads the sample data in `backend/sample-data.json`
- `run.py` starts the server, `tests/` smoke tests

## Rules

- Every API route starts with `/api`. The page calls relative paths such as `/api/items`.
- API shapes: a list route returns a JSON array, create and update return the saved object, delete returns 204. (The browser preview answers /api calls with sample data in these shapes.)
- Use `sqlite3` with `?` placeholders. Create tables in `backend/db.py`.
- Plain JavaScript in `frontend/` (no frameworks, no build step). Build DOM with `textContent`, never `innerHTML` with user data.
- Pydantic models for request bodies.
- Add every new Python package to `requirements.txt` with an exact version (`==`).
- Every setting comes from an environment variable and is listed in `.env.example`.
- Keep `/api/health` and the smoke tests working.

## Look

- The design comes from Forge UI (`frontend/forge-ui.css`) and its theme (`frontend/theme.css`), described in `DESIGN.md`. Plain elements already look finished; build screens from its classes (`.header`, `.card`, `.grid`, `.list`, `.empty`, `.badge`, `.alert`...).
- Do not edit `forge-ui.css`. Change colours, fonts and corners in `theme.css`. This app's own styles go in `frontend/style.css`, using the theme variables (`var(--accent)`, `var(--surface)`...), never hard-coded colours.
- Icons come from Forge UI: `<i class="icon icon-plus" aria-hidden="true"></i>` (the names are listed in `forge-ui.css`). Never emoji or symbols as icons. One accent colour; no glows, glass blur, gradient text or eyebrow labels.

## Backend

- Validate every input with Pydantic models (`Field(min_length=..., max_length=...)`). Bad input is answered with `{ "error": "..." }` by the handlers in `backend/main.py`.
- Status codes: `201` created, `204` deleted, `404` when a record is missing (`HTTPException(404, "Item not found.")`), `409` for duplicates. Never send tracebacks to the browser.
- Keep the routes of one resource together. When the app has more than one resource, use an `APIRouter` per resource in `backend/routes/`.
- Store `created_at` and return it as `createdAt`. Lists come newest first.
- Sample data lives in `backend/sample-data.json`, keyed by API path (`{ "expenses": [...] }` for `/api/expenses`) with the field names the API returns. An endpoint that works something out (totals, stats, a chart's numbers, such as `/api/analytics/summary`) gets its answer there too, keyed by its path (`"analytics/summary": { ... }`), because the preview has no server to compute it. `python -m backend.seed` loads it into the database and the browser preview starts with it, so the app never opens empty. Write 6 to 10 realistic records, and update this file and `backend/seed.py` whenever the data model changes.

## Environment variables

| Name | Meaning |
|---|---|
| `PORT` | App port, default 8000 |
| `DATABASE_FILE` | SQLite file, default `data/app.db` |
