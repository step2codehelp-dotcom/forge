"""Admin console: auto-delete on the Limits and access page. How many chats and projects it would delete, when it
last ran, and a button to run it now. Turning it on and the number of days are ordinary settings."""
import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from .. import appsettings, autodelete
from ..db import get_db
from ..deps import require_admin
from ..models import User
from .admin import audit

router = APIRouter(prefix="/api/admin/auto-delete", tags=["admin"], dependencies=[Depends(require_admin)])


@router.get("")
async def status_(days: int | None = Query(default=None)):
    a = appsettings.get_all()
    days = days if days in autodelete.CHOICES else autodelete._days(a["auto_delete_days"])
    return {"on": bool(a["auto_delete"]), "days": autodelete._days(a["auto_delete_days"]),
            "would_delete": await asyncio.to_thread(autodelete.preview, days), "for_days": days,
            "last_run": a["auto_delete_state"]}


@router.post("/run")
async def run_now(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if not appsettings.get("auto_delete"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Turn auto-delete on first.")
    gone = await asyncio.to_thread(autodelete.run)
    audit(db, admin, "auto_delete.run_now", **gone)
    db.commit()
    return gone
