"""Thumbs up or down on an AI answer. Only the rating, a short reason, the model and the mode are kept: never
the question or the answer."""
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_current_user
from ..models import Chat, Feedback, Message, User, utcnow

router = APIRouter(prefix="/api/feedback", tags=["feedback"])

REASONS = ("wrong", "short", "format", "slow")


class FeedbackIn(BaseModel):
    rating: Literal["up", "down"]
    reason: Literal["wrong", "short", "format", "slow"] | None = None
    source: Literal["platform", "byok", "local", "mock"]
    model: str = Field(default="", max_length=200)   # the name the app shows, such as "Groq · Llama 3.3 70B"


def _own_answer(db: Session, user: User, message_id: uuid.UUID) -> tuple[Message, Chat]:
    row = db.execute(select(Message, Chat).join(Chat, Chat.id == Message.chat_id)
                     .where(Message.id == message_id, Chat.user_id == user.id)).first()
    if row is None or row[0].role != "ai":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Answer not found.")
    return row[0], row[1]


@router.put("/{message_id}")
def rate(message_id: uuid.UUID, body: FeedbackIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _, chat = _own_answer(db, user, message_id)
    reason = body.reason if body.rating == "down" else None
    values = {"mode": "code" if chat.mode == "code" else "agent", "source": body.source,
              "model": " ".join(body.model.split())[:120], "rating": body.rating, "reason": reason}
    fb = db.scalar(select(Feedback).where(Feedback.user_id == user.id, Feedback.message_id == message_id))
    if fb is None:
        db.add(Feedback(user_id=user.id, message_id=message_id, **values))
        try:
            db.commit()
        except IntegrityError:   # the same click arrived twice at once
            db.rollback()
            fb = db.scalar(select(Feedback).where(Feedback.user_id == user.id, Feedback.message_id == message_id))
    if fb is not None:
        for k, v in values.items():
            setattr(fb, k, v)
        fb.updated_at = utcnow()
        db.commit()
    return {"rating": body.rating, "reason": reason}


@router.delete("/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
def unrate(message_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    fb = db.scalar(select(Feedback).where(Feedback.user_id == user.id, Feedback.message_id == message_id))
    if fb is not None:
        db.delete(fb)
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
