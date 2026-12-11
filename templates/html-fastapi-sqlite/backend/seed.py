"""Add sample data:  python -m backend.seed"""
from .db import connect

db = connect()
n = db.execute("SELECT COUNT(*) FROM items").fetchone()[0]
if n:
    print(f"The database already has {n} items. Nothing added.")
else:
    db.executemany("INSERT INTO items (title, done) VALUES (?, ?)",
                   [("Read the README", 1), ("Run python run.py", 0), ("Build something great", 0)])
    db.commit()
    print("Added 3 sample items.")
