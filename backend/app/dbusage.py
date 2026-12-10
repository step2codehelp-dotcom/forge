"""How full the database is: its size, the plan's limit, and when to warn the admin."""
from sqlalchemy import text
from sqlalchemy.engine import Connection

from .config import get_settings
from .db import engine

WARN_PERCENT = 80
CRITICAL_PERCENT = 95
NEON_FREE_BYTES = 1024 * 1024 * 1024   # Neon free plan: 1 GB per project (Oct 2026). DB_SIZE_LIMIT_MB overrides it.


def on_neon() -> bool:
    host = get_settings().sqlalchemy_url.split("@")[-1].split("/")[0]
    return "neon.tech" in host


def limit_bytes() -> int | None:
    mb = get_settings().db_size_limit_mb
    if mb > 0:
        return mb * 1024 * 1024
    return NEON_FREE_BYTES if on_neon() else None


def size_bytes(conn: Connection) -> int | None:
    if engine.dialect.name == "postgresql":
        return conn.execute(text("SELECT pg_database_size(current_database())")).scalar()
    if engine.dialect.name == "sqlite":
        pages = conn.execute(text("PRAGMA page_count")).scalar() or 0
        return pages * (conn.execute(text("PRAGMA page_size")).scalar() or 0)
    return None


def summary(size: int | None) -> dict:
    """Size, limit, percent used and level: ok | warn (80% or more) | critical (95% or more) | unknown."""
    limit = limit_bytes()
    out = {"size_bytes": size, "limit_bytes": limit, "percent": None, "level": "unknown",
           "warn_percent": WARN_PERCENT, "neon": on_neon()}
    if size is not None and limit:
        pct = round(size / limit * 100, 1)
        out["percent"] = pct
        out["level"] = "critical" if pct >= CRITICAL_PERCENT else "warn" if pct >= WARN_PERCENT else "ok"
    return out
