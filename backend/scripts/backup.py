"""Database backup with a restore check (plan section 18).

  python scripts/backup.py dump  <database_url> <out.dump>
      Dumps the database with pg_dump (custom format). The row count of every table is taken in the
      same snapshot as the dump and written to <out.dump>.counts.json, so they match exactly even
      while people use the app.

  python scripts/backup.py check <restored_database_url> <out.dump.counts.json>
      After pg_restore into an empty database: checks that every table is there with the same number
      of rows and the same migration version. Exits with 1 if anything differs.

Use a direct (not pooled) connection string for dump: pg_dump needs one session for the whole snapshot.
pg_dump must be the same major version as the server or newer. Set PG_BIN to its folder if it's not on PATH.
"""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import psycopg
from psycopg import sql


def _tool(name: str) -> str:
    folder = os.environ.get("PG_BIN")
    if folder:
        for candidate in (Path(folder) / name, Path(folder) / (name + ".exe")):
            if candidate.exists():
                return str(candidate)
    found = shutil.which(name)
    if not found:
        sys.exit(f"{name} was not found. Install the PostgreSQL client tools or set PG_BIN.")
    return found


def _plain(url: str) -> str:
    """psycopg and pg_dump want postgresql://, not SQLAlchemy's postgresql+psycopg://."""
    return url.replace("postgresql+psycopg://", "postgresql://", 1).replace("postgres://", "postgresql://", 1)


def _tables(cur) -> list[str]:
    cur.execute("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")
    return [r[0] for r in cur.fetchall()]


def _counts(cur) -> dict:
    counts = {}
    for t in _tables(cur):
        cur.execute(sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(t)))
        counts[t] = cur.fetchone()[0]
    migration = None
    if "alembic_version" in counts:
        cur.execute("SELECT version_num FROM alembic_version")
        row = cur.fetchone()
        migration = row[0] if row else None
    return {"tables": counts, "migration": migration}


def dump(url: str, out: str) -> None:
    url = _plain(url)
    with psycopg.connect(url, autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute("BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY")
            cur.execute("SELECT pg_export_snapshot()")
            snapshot = cur.fetchone()[0]
            info = _counts(cur)   # same snapshot as the dump below
            r = subprocess.run([_tool("pg_dump"), "--format=custom", "--no-owner", "--no-acl",
                                f"--snapshot={snapshot}", f"--file={out}", f"--dbname={url}"])
            if r.returncode != 0:
                sys.exit(f"pg_dump failed with exit code {r.returncode}")
        conn.rollback()
    info["file_bytes"] = Path(out).stat().st_size
    Path(out + ".counts.json").write_text(json.dumps(info, indent=1), encoding="utf-8")
    rows = sum(info["tables"].values())
    print(f"Dumped {len(info['tables'])} tables, {rows} rows, {info['file_bytes'] / 1e6:.1f} MB, migration {info['migration']}")


def check(url: str, counts_file: str) -> None:
    expected = json.loads(Path(counts_file).read_text(encoding="utf-8"))
    with psycopg.connect(_plain(url)) as conn, conn.cursor() as cur:
        got = _counts(cur)
    problems = []
    for t, n in expected["tables"].items():
        if t not in got["tables"]:
            problems.append(f"table {t} is missing")
        elif got["tables"][t] != n:
            problems.append(f"table {t}: {got['tables'][t]} rows, expected {n}")
    if got["migration"] != expected["migration"]:
        problems.append(f"migration {got['migration']}, expected {expected['migration']}")
    if problems:
        print("Restore check FAILED:\n- " + "\n- ".join(problems))
        sys.exit(1)
    print(f"Restore check passed: {len(expected['tables'])} tables, {sum(expected['tables'].values())} rows, "
          f"migration {expected['migration']}")


if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] not in ("dump", "check"):
        sys.exit(__doc__)
    (dump if sys.argv[1] == "dump" else check)(sys.argv[2], sys.argv[3])
