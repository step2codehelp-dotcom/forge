"""The bell in the app: your notifications, newest first, and marking them read."""
import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..bell import prune
from ..db import get_db
from ..deps import get_current_user
from ..models import Notification, User, utcnow

router = APIRouter(prefix="/api/notifications", tags=["notifications"])
SHOW = 30


def _unread(db: Session, user: User) -> int:
    return db.scalar(select(func.count()).select_from(Notification)
                     .where(Notification.user_id == user.id, Notification.read_at.is_(None))) or 0


@router.get("")
def notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prune(db, user.id)
    db.commit()
    rows = db.scalars(select(Notification).where(Notification.user_id == user.id)
                      .order_by(Notification.created_at.desc()).limit(SHOW)).all()
    return {"items": [{"id": str(n.id), "kind": n.kind, "actor": n.actor, "chat_id": str(n.chat_id) if n.chat_id else None,
                       "team_id": str(n.team_id) if n.team_id else None, "title": n.title, "mode": n.mode,
                       "team": n.team_name, "role": n.role, "read": n.read_at is not None,
                       "created_at": n.created_at.isoformat().replace("+00:00", "Z")} for n in rows],
            "unread": _unread(db, user)}


class ReadIn(BaseModel):
    ids: list[uuid.UUID] | None = Field(default=None, max_length=100)   # none: all of them


@router.post("/read")
def mark_read(body: ReadIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = update(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None))
    if body.ids is not None:
        q = q.where(Notification.id.in_(body.ids))
    db.execute(q.values(read_at=utcnow()))
    db.commit()
    return {"unread": _unread(db, user)}
