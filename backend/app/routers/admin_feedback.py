"""Admin console: the Feedback page. Thumbs up and down on AI answers, per model, per mode and per day.
Only counts: the feedback table holds no questions or answers."""
from datetime import timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import require_admin
from ..models import Feedback
from .admin import _now
from .feedback import REASONS

router = APIRouter(prefix="/api/admin/feedback", tags=["admin"], dependencies=[Depends(require_admin)])
SOURCES = {"platform": "Forge Cloud", "byok": "My key", "local": "Local", "mock": "Test model"}


def _count() -> dict:
    return {"up": 0, "down": 0, "reasons": {r: 0 for r in REASONS}}


def _add(c: dict, rating: str, reason: str | None) -> None:
    c["up" if rating == "up" else "down"] += 1
    if rating == "down" and reason in c["reasons"]:
        c["reasons"][reason] += 1


@router.get("")
def feedback(days: int = Query(default=30, ge=7, le=90), db: Session = Depends(get_db)):
    """Ratings over the last N days (UTC), by day, by model and by mode."""
    now = _now()
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    first = today - timedelta(days=days - 1)
    series = {(first + timedelta(days=i)).date().isoformat(): _count() for i in range(days)}
    total, by_mode, by_model = _count(), {"agent": _count(), "code": _count()}, {}
    rows = db.execute(select(Feedback.created_at, Feedback.mode, Feedback.source, Feedback.model, Feedback.rating,
                             Feedback.reason).where(Feedback.created_at >= first).limit(200_000)).all()
    for at, mode, source, model, rating, reason in rows:
        at = (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)
        day = series.get(at.date().isoformat())
        if day is None:
            continue
        for c in (day, total, by_mode.get(mode) or by_mode["agent"]):
            _add(c, rating, reason)
        key = (source, model or "")
        m = by_model.get(key)
        if m is None:
            m = by_model[key] = dict(_count(), model=model or "Unknown model", source=source,
                                     source_name=SOURCES.get(source, source))
        _add(m, rating, reason)
    return {
        "days": days,
        "start": first.date().isoformat(),
        "today": today.date().isoformat(),
        "total": total,
        "modes": by_mode,
        "models": sorted(by_model.values(), key=lambda m: (-(m["up"] + m["down"]), m["model"])),
        "series": [dict(c, date=d) for d, c in series.items()],
    }
