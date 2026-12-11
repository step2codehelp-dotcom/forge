"""The admin console's Monitoring page (charts, Grafana connection) and Errors page (the error log)."""
import re
import time
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .. import metrics
from ..config import get_settings
from ..db import get_db
from ..deps import require_admin
from ..models import AppSetting, ErrorReport, User
from .admin import STARTED, _iso, _now, audit

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])
settings = get_settings()
DASHBOARD_SETTING = "grafana_dashboard_url"


def _setting(db: Session, key: str):
    row = db.get(AppSetting, key)
    return row.value if row else None


def _save_setting(db: Session, key: str, value) -> None:
    row = db.get(AppSetting, key)
    if row:
        row.value, row.updated_at = value, _now()
    else:
        db.add(AppSetting(key=key, value=value, updated_at=_now()))


def _ts(t: float | None) -> str | None:
    return _iso(datetime.fromtimestamp(t, timezone.utc)) if t else None


def _endpoint(request: Request) -> str:
    return str(request.base_url).rstrip("/") + "/api/metrics"


# ---------------------------------------------------------------- Monitoring
@router.get("/monitoring")
def monitoring(request: Request, db: Session = Depends(get_db)):
    from ..ai import limits
    snap = metrics.snapshot()
    stored = metrics.stored_token_hash()
    if stored is None:   # not read yet: this request has the database anyway
        row = _setting(db, metrics.TOKEN_SETTING)
        stored = row if isinstance(row, str) else ""
        metrics.set_token_hash(stored)
    token_from = "server" if settings.metrics_token.strip() else ("console" if stored else None)
    return {
        "server": {"started_at": _ts(STARTED), "uptime_s": int(time.time() - STARTED)},
        "live": {"memory_mb": metrics.memory_mb(), "answers_running": sum(limits.streams.active.values()),
                 "queue": limits.gate.waiting()},
        "history": snap["history"],
        "ai": snap["ai"],
        "errors": snap["errors"],
        "database": {**snap["database"], "measured_at": _ts(snap["database"]["measured_at"])},
        "grafana": {
            "token_from": token_from,
            "endpoint": _endpoint(request),
            "last_scrape": _ts(snap["scrapes"]["last"]),
            "scrapes_24h": snap["scrapes"]["count_24h"],
            "dashboard_url": _setting(db, DASHBOARD_SETTING) or "",
        },
    }


@router.post("/monitoring/token")
def create_token(request: Request, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """A new token for Grafana. Shown once; only its SHA-256 is stored. The old one stops working."""
    token, digest = metrics.new_token()
    _save_setting(db, metrics.TOKEN_SETTING, digest)
    audit(db, admin, "metrics.token_create", "grafana")
    db.commit()
    metrics.set_token_hash(digest)
    return {"token": token, "endpoint": _endpoint(request)}


@router.delete("/monitoring/token", status_code=status.HTTP_204_NO_CONTENT)
def delete_token(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    db.execute(delete(AppSetting).where(AppSetting.key == metrics.TOKEN_SETTING))
    audit(db, admin, "metrics.token_delete", "grafana")
    db.commit()
    metrics.set_token_hash("")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class DashboardIn(BaseModel):
    url: str = Field(default="", max_length=500)


@router.put("/monitoring/dashboard")
def set_dashboard(body: DashboardIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    url = body.url.strip()
    if url and not re.match(r"^https://[^\s/?#]+\.[^\s/?#]+(/[^\s]*)?$", url):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Paste the dashboard's address, starting with https://.")
    _save_setting(db, DASHBOARD_SETTING, url)
    audit(db, admin, "monitoring.dashboard", "grafana", url=url or "(removed)")
    db.commit()
    return {"dashboard_url": url}


# ---------------------------------------------------------------- Errors
def _error_json(e: ErrorReport) -> dict:
    return {"id": str(e.id), "source": e.source, "kind": e.kind, "message": e.message, "stack": e.stack,
            "where": e.where, "release": e.release, "count": e.count,
            "first_seen": _iso(e.first_seen), "last_seen": _iso(e.last_seen)}


@router.get("/errors")
def list_errors(db: Session = Depends(get_db)):
    rows = db.scalars(select(ErrorReport).order_by(ErrorReport.last_seen.desc()).limit(200)).all()
    day_ago = _now() - timedelta(days=1)
    last_day = db.scalar(select(func.count()).select_from(ErrorReport).where(ErrorReport.last_seen >= day_ago)) or 0
    return {"errors": [_error_json(e) for e in rows], "last_24h": last_day}


@router.delete("/errors/{error_id}", status_code=status.HTTP_204_NO_CONTENT)
def error_fixed(error_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.get(ErrorReport, error_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That error is not in the log any more.")
    audit(db, admin, "errors.fixed", row.kind, where=row.where, count=row.count)
    db.delete(row)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/errors/clear")
def clear_errors(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    n = db.execute(delete(ErrorReport)).rowcount or 0
    audit(db, admin, "errors.clear", "error log", removed=n)
    db.commit()
    return {"removed": n}
