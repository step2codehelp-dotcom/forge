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
- `backend/main.py` the API routes, `backend/db.py` the database, `backend/seed.py` sample data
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

## Environment variables

| Name | Meaning |
|---|---|
| `PORT` | App port, default 8000 |
| `DATABASE_FILE` | SQLite file, default `data/app.db` |
