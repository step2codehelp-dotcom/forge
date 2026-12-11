"""The bell in the app (notifications). Someone shared a chat or project with you or with your team, someone joined
your team, your role changed, you were removed, or a team you were in was deleted. Each one is for one person and
names only what they can already see (the item's title is shown only to people who now have access to it).

The caller commits. A notification never stops the action that made it: errors are logged and swallowed."""
import logging
import uuid
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .models import Chat, Notification, Team, utcnow

log = logging.getLogger(__name__)
KEEP = timedelta(days=60)      # older ones are removed
SAME = timedelta(hours=12)     # the same unread news again within this time isn't repeated (share, unshare, share)


def notify(db: Session, user_ids, kind: str, *, actor: str = "", chat: Chat | None = None, team: Team | None = None,
           team_name: str | None = None, role: str = "", keep_team: bool = True) -> None:
    """Add one notification for each person in user_ids. keep_team=False stores only the team's name (the team is
    being deleted, or the person is no longer in it)."""
    try:
        ids = list(dict.fromkeys(uid for uid in user_ids if uid))
        if not ids:
            return
        team_id = team.id if team is not None and keep_team else None
        since = utcnow() - SAME
        same = [Notification.kind == kind, Notification.read_at.is_(None), Notification.created_at >= since,
                Notification.actor == actor[:320], Notification.role == role,
                Notification.chat_id == chat.id if chat else Notification.chat_id.is_(None),
                Notification.team_id == team_id if team_id else Notification.team_id.is_(None)]
        for uid in ids:
            if db.scalar(select(Notification.id).where(Notification.user_id == uid, *same).limit(1)) is not None:
                continue
            db.add(Notification(id=uuid.uuid4(), user_id=uid, kind=kind, actor=actor[:320],
                                chat_id=chat.id if chat else None, team_id=team_id,
                                title=(chat.title if chat else "")[:200], mode=(chat.mode if chat else "")[:8],
                                team_name=(team.name if team is not None else team_name or "")[:80], role=role[:8]))
    except Exception:  # noqa: BLE001 - the bell must never stop sharing or joining
        log.exception("couldn't add a notification")


def prune(db: Session, user_id: uuid.UUID) -> None:
    db.execute(delete(Notification).where(Notification.user_id == user_id, Notification.created_at < utcnow() - KEEP))
