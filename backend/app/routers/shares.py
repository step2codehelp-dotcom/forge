"""Share: the owner of a chat or project gives view-only access to people by email, and copies a link to send them
themselves (Forge sends no email). The link opens only for people given access, once they sign in with that email.
Agent chats show their messages and their documents, slides and sheets (which can be downloaded); Code projects show
their files and preview only. Nobody but the owner can change anything."""
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import appsettings
from ..bell import notify
from ..db import get_db
from ..deps import get_current_user
from ..models import Chat, Message, Project, Share, User
from ..storage import latest_version, version_contents
from .chats import own_chat

router = APIRouter(prefix="/api", tags=["shares"])

MAX_PEOPLE = 50
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")
NO_ACCESS = "You don't have access to this. Ask the owner to give access to the email you signed in with."


class ShareIn(BaseModel):
    email: str = Field(max_length=320)


def _sharing_on() -> None:
    if not appsettings.get("allow_share"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your admin turned off sharing on this server.")


def _people(db: Session, chat: Chat) -> dict:
    rows = db.execute(select(Share.email, Share.created_at, User.id).outerjoin(User, User.email == Share.email)
                      .where(Share.chat_id == chat.id).order_by(Share.created_at)).all()
    return {"people": [{"email": e, "has_account": uid is not None, "added_at": at.isoformat()} for e, at, uid in rows]}


@router.get("/chats/{chat_id}/shares")
def people(chat_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _people(db, own_chat(db, user, chat_id))


@router.post("/chats/{chat_id}/shares")
def give_access(chat_id: uuid.UUID, body: ShareIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = own_chat(db, user, chat_id)
    _sharing_on()
    email = body.email.strip().lower()
    if not EMAIL.match(email):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "That doesn't look like an email address.")
    if email == user.email:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That's your own email: you already have this.")
    if db.scalar(select(Share.id).where(Share.chat_id == chat.id, Share.email == email)) is None:
        if (db.scalar(select(func.count()).select_from(Share).where(Share.chat_id == chat.id)) or 0) >= MAX_PEOPLE:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"You can share one chat with up to {MAX_PEOPLE} people.")
        db.add(Share(chat_id=chat.id, owner_id=user.id, email=email))
        notify(db, [db.scalar(select(User.id).where(User.email == email))], "shared", actor=user.email, chat=chat)
        try:
            db.commit()
        except IntegrityError:   # the same email added twice at once
            db.rollback()
    return _people(db, chat)


@router.delete("/chats/{chat_id}/shares/{email}", status_code=status.HTTP_204_NO_CONTENT)
def remove_access(chat_id: uuid.UUID, email: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = own_chat(db, user, chat_id)   # removing access works even when sharing is turned off
    share = db.scalar(select(Share).where(Share.chat_id == chat.id, Share.email == email.strip().lower()))
    if share is not None:
        db.delete(share)
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/shared")
def shared_with_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Chats and projects other people shared with this account's email."""
    if not appsettings.get("allow_share"):
        return {"on": False, "items": []}
    rows = db.execute(select(Chat, User.email, Share.created_at, Project.updated_at)
                      .join(Share, Share.chat_id == Chat.id).join(User, User.id == Chat.user_id)
                      .outerjoin(Project, Project.id == Chat.project_id)
                      .where(Share.email == user.email, Chat.user_id != user.id)
                      .order_by(Share.created_at.desc()).limit(500)).all()
    return {"on": True, "items": [{
        "id": str(c.id), "title": c.title, "mode": c.mode, "owner": owner, "shared_at": at.isoformat(),
        "changed_at": (max(c.updated_at, p) if p else c.updated_at).isoformat(),
    } for c, owner, at, p in rows]}


def _shared_chat(db: Session, user: User, chat_id: uuid.UUID) -> tuple[Chat, str]:
    _sharing_on()
    row = db.execute(select(Chat, User.email).join(User, User.id == Chat.user_id).join(Share, Share.chat_id == Chat.id)
                     .where(Chat.id == chat_id, Share.email == user.email)).first()
    if row is None or row[0].user_id == user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NO_ACCESS)
    return row[0], row[1]


@router.get("/shared/{chat_id}")
def open_shared(chat_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """One shared chat, view only: its messages and its project's files as they are now."""
    chat, owner = _shared_chat(db, user, chat_id)
    msgs = db.scalars(select(Message).where(Message.chat_id == chat.id).order_by(Message.seq, Message.created_at)).all()
    version = latest_version(db, chat.project_id) if chat.project_id else None
    return {
        "chat": {"id": str(chat.id), "title": chat.title, "mode": chat.mode, "owner": owner,
                 "created_at": chat.created_at.isoformat(), "updated_at": chat.updated_at.isoformat()},
        "messages": [{"id": str(m.id), "role": m.role, "content": m.content, "model": m.model, "meta": m.meta or {}}
                     for m in msgs],
        "files": version_contents(db, version) if version is not None else {},
    }
