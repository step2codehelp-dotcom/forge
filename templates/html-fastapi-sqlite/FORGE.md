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
- Use `sqlite3` with `?` placeholders. Create tables in `backend/db.py`.
- Plain JavaScript in `frontend/` (no frameworks, no build step). Build DOM with `textContent`, never `innerHTML` with user data.
- Pydantic models for request bodies.
- Add every new Python package to `requirements.txt` with an exact version (`==`).
- Every setting comes from an environment variable and is listed in `.env.example`.
- Keep `/api/health` and the smoke tests working.

## Environment variables

| Name | Meaning |
|---|---|
| `PORT` | App port, default 8000 |
| `DATABASE_FILE` | SQLite file, default `data/app.db` |
