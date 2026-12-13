"""Add sample data:  python -m backend.seed"""
import json
from pathlib import Path

from .db import connect

# The same records the browser preview shows (see FORGE.md).
sample = json.loads((Path(__file__).parent / "sample-data.json").read_text(encoding="utf-8"))

db = connect()
n = db.execute("SELECT COUNT(*) FROM items").fetchone()[0]
if n:
    print(f"The database already has {n} items. Nothing added.")
else:
    # Oldest first, so the first record in the file is the newest in the app.
    db.executemany("INSERT INTO items (title, done) VALUES (?, ?)",
                   [(i["title"], 1 if i.get("done") else 0) for i in reversed(sample["items"])])
    db.commit()
    print(f"Added {len(sample['items'])} sample items.")
