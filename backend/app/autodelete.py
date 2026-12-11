"""Auto-delete: chats and projects nobody changed for 30, 60 or 90 days (the admin's choice), once a day.

"Changed" is the newest of the chat's and its project's last change: a message, a rename, a saved version.
The free server sleeps when nobody uses it, so instead of a timer that may never fire, every server start and
every hour checks whether a day has passed since the last run.
"""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import exists, func, or_, select

from . import appsettings
from .db import SessionLocal
from .models import AuditEntry, Chat, Project
from .storage import delete_project, remove_chat

log = logging.getLogger("forge.autodelete")

CHOICES = (30, 60, 90)
EVERY = timedelta(hours=23, minutes=30)   # a little under a day, so an hourly check doesn't slip a day
BATCH = 100
MAX_PER_RUN = 5000                         # the rest goes in the next hour's run


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _days(value) -> int:
    return value if value in CHOICES else 90


def _stale_chats(cutoff: datetime):
    """Chats whose own last change and their project's are both older than the cutoff."""
    return (select(Chat.id).outerjoin(Project, Project.id == Chat.project_id)
            .where(Chat.updated_at < cutoff, or_(Project.id.is_(None), Project.updated_at < cutoff)))


def _stale_projects(cutoff: datetime):
    """Projects with no chat that nobody changed since the cutoff (made from the API or a template)."""
    return select(Project.id).where(Project.updated_at < cutoff, ~exists().where(Chat.project_id == Project.id))


def preview(days: int, now: datetime | None = None) -> dict:
    """How many chats and projects auto-delete would remove now with this many days."""
    cutoff = (now or _now()) - timedelta(days=_days(days))
    with SessionLocal() as db:
        by_mode = dict(db.execute(select(Chat.mode, func.count()).where(Chat.id.in_(_stale_chats(cutoff)))
                                  .group_by(Chat.mode)).all())
        loose = db.scalar(select(func.count()).select_from(_stale_projects(cutoff).subquery())) or 0
    code = by_mode.pop("code", 0)
    return {"chats": sum(by_mode.values()), "projects": code + loose}


def run(now: datetime | None = None) -> dict:
    """Delete what is stale now. Returns what went: Agent chats, and projects (Code chats with their files, and
    projects without a chat)."""
    a = appsettings.get_all()
    days = _days(a["auto_delete_days"])
    now = now or _now()
    cutoff = now - timedelta(days=days)
    gone = {"chats": 0, "projects": 0}
    done = 0
    with SessionLocal() as db:
        while done < MAX_PER_RUN:
            ids = db.scalars(_stale_chats(cutoff).limit(BATCH)).all()
            if not ids:
                break
            for chat in db.scalars(select(Chat).where(Chat.id.in_(ids))).all():
                code = chat.mode == "code"
                remove_chat(db, chat)
                gone["projects" if code else "chats"] += 1
            db.commit()
            done += len(ids)
        while done < MAX_PER_RUN:
            ids = db.scalars(_stale_projects(cutoff).limit(BATCH)).all()
            if not ids:
                break
            for project in db.scalars(select(Project).where(Project.id.in_(ids))).all():
                delete_project(db, project)
                gone["projects"] += 1
            db.commit()
            done += len(ids)
        if gone["chats"] or gone["projects"]:
            db.add(AuditEntry(actor_id=None, actor_email="Forge", action="auto_delete.run",
                              detail=dict(gone, days=days)))
            db.commit()
    more = done >= MAX_PER_RUN
    appsettings.save({"auto_delete_state": {"at": now.isoformat(), "days": days, "more": more, **gone}})
    if gone["chats"] or gone["projects"]:
        log.info("auto-delete removed %s chats and %s projects (older than %s days)", gone["chats"], gone["projects"], days)
    return gone


def run_if_due() -> dict | None:
    a = appsettings.get_all()
    if not a["auto_delete"]:
        return None
    state = a["auto_delete_state"] or {}
    try:
        last = datetime.fromisoformat(state["at"]) if state.get("at") else None
    except (TypeError, ValueError):
        last = None
    if last is not None and not state.get("more") and _now() - last < EVERY:
        return None
    return run()


async def keep_running(first_wait: float = 120, every: float = 3600) -> None:
    """Started with the server: checks after two minutes (start-up stays quick), then every hour."""
    await asyncio.sleep(first_wait)
    while True:
        try:
            await asyncio.to_thread(run_if_due)
        except Exception:  # noqa: BLE001 - try again in an hour
            log.exception("auto-delete failed; it will try again in an hour")
        await asyncio.sleep(every)
