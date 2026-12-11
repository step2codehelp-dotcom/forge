"""Chats and their messages. IDs may come from the client, so saving is safe to repeat."""
import json
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..deps import get_current_user
from ..models import AgentRun, Chat, Message, Project, ProjectVersion, RunStep, User, utcnow
from ..schemas import ChatIn, ChatOut, ChatPatch, MessageIn, MessageOut
from ..storage import delete_project

router = APIRouter(prefix="/api/chats", tags=["chats"])
settings = get_settings()


def own_chat(db: Session, user: User, chat_id: uuid.UUID) -> Chat:
    chat = db.get(Chat, chat_id)
    if chat is None or chat.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Chat not found.")
    return chat


def _rename_project(db: Session, chat: Chat) -> None:
    """A chat's project follows the chat title (the first message names both)."""
    project = db.get(Project, chat.project_id) if chat.project_id else None
    if project is not None and project.name != chat.title:
        project.name = chat.title
        project.updated_at = utcnow()


@router.get("", response_model=list[ChatOut])
def list_chats(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(select(Chat).where(Chat.user_id == user.id).order_by(Chat.updated_at.desc())).all()


@router.post("", response_model=ChatOut, status_code=status.HTTP_201_CREATED)
def create_chat(body: ChatIn, response: Response, user: User = Depends(get_current_user),
                db: Session = Depends(get_db)):
    """Create a chat (and its project). If the id already exists for this user, update it instead."""
    if body.id is not None:
        existing = db.get(Chat, body.id)
        if existing is not None:
            if existing.user_id != user.id:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Chat not found.")
            existing.title, existing.mode, existing.updated_at = body.title, body.mode, utcnow()
            _rename_project(db, existing)
            db.commit()
            response.status_code = status.HTTP_200_OK
            return existing

    project_id = body.project_id
    if project_id is not None:
        project = db.get(Project, project_id)
        if project is None or project.user_id != user.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found.")
    else:
        project = Project(user_id=user.id, name=body.title)
        db.add(project)
        db.flush()
        project_id = project.id
    chat = Chat(id=body.id or uuid.uuid4(), user_id=user.id, project_id=project_id, title=body.title, mode=body.mode)
    db.add(chat)
    try:
        db.commit()
    except IntegrityError:
        # Another request created this chat a moment ago (two saves at once). Answer with that one.
        db.rollback()
        existing = db.get(Chat, body.id) if body.id is not None else None
        if existing is None or existing.user_id != user.id:
            raise
        response.status_code = status.HTTP_200_OK
        return existing
    return chat


@router.get("/{chat_id}", response_model=ChatOut)
def read_chat(chat_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return own_chat(db, user, chat_id)


@router.patch("/{chat_id}", response_model=ChatOut)
def update_chat(chat_id: uuid.UUID, body: ChatPatch, user: User = Depends(get_current_user),
                db: Session = Depends(get_db)):
    chat = own_chat(db, user, chat_id)
    if body.title is not None:
        chat.title = body.title
    if body.mode is not None:
        chat.mode = body.mode
    chat.updated_at = utcnow()
    _rename_project(db, chat)
    db.commit()
    return chat


@router.delete("/{chat_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_chat(chat_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = own_chat(db, user, chat_id)
    project = db.get(Project, chat.project_id) if chat.project_id else None
    # Everything the chat holds goes: its messages, and its agent runs (the request, plan and steps).
    runs = db.scalars(select(AgentRun.id).where(AgentRun.chat_id == chat.id)).all()
    if runs:
        db.execute(update(ProjectVersion).where(ProjectVersion.run_id.in_(runs)).values(run_id=None))
        db.execute(delete(RunStep).where(RunStep.run_id.in_(runs)))
        db.execute(delete(AgentRun).where(AgentRun.id.in_(runs)))
    db.execute(delete(Message).where(Message.chat_id == chat.id))
    db.delete(chat)
    db.flush()
    if project is not None:
        others = db.scalar(select(Chat.id).where(Chat.project_id == project.id).limit(1))
        if others is None:
            delete_project(db, project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{chat_id}/messages", response_model=list[MessageOut])
def list_messages(chat_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = own_chat(db, user, chat_id)
    return db.scalars(select(Message).where(Message.chat_id == chat.id)
                      .order_by(Message.seq, Message.created_at)).all()


@router.post("/{chat_id}/messages", response_model=MessageOut, status_code=status.HTTP_201_CREATED)
def save_message(chat_id: uuid.UUID, body: MessageIn, response: Response,
                 user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Add a message, or update it if this id was saved before."""
    chat = own_chat(db, user, chat_id)
    size = len(body.content.encode("utf-8")) + len(json.dumps(body.meta, ensure_ascii=False).encode("utf-8"))
    if size > settings.max_message_bytes:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "This message is too large to save.")
    if body.version_ref is not None:
        version = db.get(ProjectVersion, body.version_ref)
        if version is None or version.project_id != chat.project_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "version_ref is not a version of this chat's project.")
    now = utcnow()
    msg = db.get(Message, body.id) if body.id else None
    if msg is not None:
        if msg.chat_id != chat.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Message not found.")
        msg.seq, msg.role, msg.content = body.seq, body.role, body.content
        msg.model, msg.version_ref, msg.meta, msg.updated_at = body.model, body.version_ref, body.meta, now
        response.status_code = status.HTTP_200_OK
    else:
        msg = Message(id=body.id or uuid.uuid4(), chat_id=chat.id, seq=body.seq, role=body.role,
                      content=body.content, model=body.model, version_ref=body.version_ref, meta=body.meta)
        db.add(msg)
    chat.updated_at = now
    db.commit()
    return msg
