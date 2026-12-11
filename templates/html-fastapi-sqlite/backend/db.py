"""SQLite database (Python's built-in sqlite3)."""
import os
import sqlite3
from pathlib import Path


def database_file() -> str:
    return os.environ.get("DATABASE_FILE", "data/app.db")


def connect(path: str | None = None) -> sqlite3.Connection:
    path = path or database_file()
    if path != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """CREATE TABLE IF NOT EXISTS items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            done INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )"""
    )
    conn.commit()
    return conn
