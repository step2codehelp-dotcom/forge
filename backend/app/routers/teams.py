"""Teams people make themselves (a class, a small business).

Anyone signed in can create a team and becomes its admin. The admin shares an invite code or link; whoever joins gets
the role the admin picked for the link (Can edit or Can view). People can be in several teams. Chats and projects stay
private until their owner shares them with a team. "Can view" members read them; "Can edit" members also continue
them. Whoever presses Send pays with their own Forge Cloud prompts or their own key: keys are never shared.

One AI change at a time per chat or project: the app takes the lock before it sends and renews it while it works.
The others see who is changing it (and what step it is on), watch the files update, and their Send waits.
"""
import re
import secrets
import uuid
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..access import chat_for
from ..ai import limits
from ..bell import notify
from ..db import get_db
from ..deps import get_current_user
from ..models import Chat, ChatLock, Project, Team, TeamChat, TeamMember, User, utcnow

router = APIRouter(prefix="/api", tags=["teams"])

MAX_MEMBERS = 50          # people in one team
MAX_TEAMS = 20            # teams one person can be in
CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # no 0/O or 1/I: easy to read out and type
CODE_LEN = 10
LOCK_FOR = timedelta(seconds=60)   # the app renews it every 20 seconds while it works
ROLES = ("admin", "edit", "view")
ROLE_NAMES = {"admin": "Admin", "edit": "Can edit", "view": "Can view"}


class TeamIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class TeamPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    join_role: Literal["edit", "view"] | None = None


class RoleIn(BaseModel):
    role: Literal["admin", "edit", "view"]


class JoinIn(BaseModel):
    code: str = Field(min_length=4, max_length=300)   # the code, or the whole invite link


class LockIn(BaseModel):
    note: str = Field(default="", max_length=400)   # what the AI is doing, such as "Step 2 of 4: Add a reset button"


# ---------------------------------------------------------------- helpers
def _clean_name(name: str) -> str:
    name = " ".join(name.split())[:80]
    if not name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Give the team a name.")
    return name


def _new_code(db: Session) -> str:
    while True:
        code = "".join(secrets.choice(CODE_CHARS) for _ in range(CODE_LEN))
        if db.scalar(select(Team.id).where(Team.invite_code == code)) is None:
            return code


def _code_from(text: str) -> str:
    """The code from what people paste: the code itself (any case, with spaces or dashes) or the invite link."""
    m = re.search(r"#join/([A-Za-z0-9-]+)", text)
    raw = m.group(1) if m else text
    return re.sub(r"[^A-Za-z0-9]", "", raw).upper()[:16]


def _member(db: Session, team_id: uuid.UUID, user_id: uuid.UUID) -> TeamMember | None:
    return db.get(TeamMember, (team_id, user_id))


def _team_for(db: Session, user: User, team_id: uuid.UUID, admin: bool = False) -> tuple[Team, TeamMember]:
    team = db.get(Team, team_id)
    me = _member(db, team_id, user.id) if team is not None else None
    if me is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found.")
    if admin and me.role != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the team's admin can do that.")
    return team, me


def _count(db: Session, team_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(TeamMember).where(TeamMember.team_id == team_id)) or 0


def _admins(db: Session, team_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(TeamMember)
                     .where(TeamMember.team_id == team_id, TeamMember.role == "admin")) or 0


def _summary(db: Session, team: Team, role: str) -> dict:
    out = {"id": str(team.id), "name": team.name, "role": role, "members": _count(db, team.id),
           "items": db.scalar(select(func.count()).select_from(TeamChat).where(TeamChat.team_id == team.id)) or 0,
           "created_at": team.created_at.isoformat()}
    if role == "admin":
        out.update(invite_code=team.invite_code, join_role=team.join_role)
    if team.limit_cost_day is not None:   # a site admin set a daily limit on the team's Forge Cloud use
        lim = limits.team_cost_status(team.id)
        if lim:
            out["limit"] = {"cost_day": lim["limit"], "used_today": lim["used"], "warn_at": lim["warn_at"], "stop_at": lim["stop_at"]}
    return out


def _unshare_owner(db: Session, team_id: uuid.UUID, user_id: uuid.UUID) -> None:
    """Someone left the team: what they shared with it leaves too, and nobody is mid-change on it as them."""
    theirs = select(Chat.id).where(Chat.user_id == user_id)
    db.execute(delete(TeamChat).where(TeamChat.team_id == team_id, TeamChat.chat_id.in_(theirs))
               .execution_options(synchronize_session=False))


# ---------------------------------------------------------------- your teams
@router.get("/teams")
def my_teams(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Team, TeamMember.role).join(TeamMember, TeamMember.team_id == Team.id)
                      .where(TeamMember.user_id == user.id).order_by(Team.name)).all()
    return {"teams": [_summary(db, t, role) for t, role in rows]}


@router.post("/teams", status_code=status.HTTP_201_CREATED)
def create_team(body: TeamIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if (db.scalar(select(func.count()).select_from(TeamMember).where(TeamMember.user_id == user.id)) or 0) >= MAX_TEAMS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"You can be in at most {MAX_TEAMS} teams. Leave one first.")
    team = Team(name=_clean_name(body.name), created_by=user.id, invite_code=_new_code(db))
    db.add(team)
    db.flush()
    db.add(TeamMember(team_id=team.id, user_id=user.id, role="admin"))
    db.commit()
    return _summary(db, team, "admin")


@router.get("/teams/{team_id}")
def read_team(team_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    team, me = _team_for(db, user, team_id)
    members = db.execute(select(TeamMember, User.email).join(User, User.id == TeamMember.user_id)
                         .where(TeamMember.team_id == team.id)
                         .order_by((TeamMember.role != "admin"), TeamMember.joined_at)).all()
    items = db.execute(select(TeamChat, Chat.title, Chat.mode, Chat.user_id, User.email, Chat.updated_at, Project.updated_at)
                       .join(Chat, Chat.id == TeamChat.chat_id).join(User, User.id == Chat.user_id)
                       .outerjoin(Project, Project.id == Chat.project_id)
                       .where(TeamChat.team_id == team.id).order_by(Chat.updated_at.desc())).all()
    out = _summary(db, team, me.role)
    out["members"] = [{"user_id": str(m.user_id), "email": email, "role": m.role, "joined_at": m.joined_at.isoformat(),
                       "you": m.user_id == user.id} for m, email in members]
    out["items"] = [{"chat_id": str(tc.chat_id), "title": title, "mode": mode, "owner": email, "yours": owner == user.id,
                     "shared_at": tc.shared_at.isoformat(),
                     "changed_at": max(c, p).isoformat() if p else c.isoformat()}
                    for tc, title, mode, owner, email, c, p in items]
    return out


@router.patch("/teams/{team_id}")
def update_team(team_id: uuid.UUID, body: TeamPatch, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    team, me = _team_for(db, user, team_id, admin=True)
    if body.name is not None:
        team.name = _clean_name(body.name)
    if body.join_role is not None:
        team.join_role = body.join_role
    db.commit()
    return _summary(db, team, me.role)


@router.post("/teams/{team_id}/code")
def new_code(team_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """A new invite code: the old code and link stop working. People already in the team stay."""
    team, me = _team_for(db, user, team_id, admin=True)
    team.invite_code = _new_code(db)
    db.commit()
    return _summary(db, team, me.role)


@router.delete("/teams/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_team(team_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """The team, its members and what was shared with it go. Everyone's chats and projects stay with their owners."""
    team, _ = _team_for(db, user, team_id, admin=True)
    notify(db, db.scalars(select(TeamMember.user_id).where(TeamMember.team_id == team.id, TeamMember.user_id != user.id)),
           "team_deleted", actor=user.email, team=team, keep_team=False)
    db.delete(team)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- joining
@router.get("/teams/join/{code}")
def join_preview(code: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    team = db.scalar(select(Team).where(Team.invite_code == _code_from(code)))
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This invite doesn't work any more. Ask the team's admin for a new one.")
    return {"id": str(team.id), "name": team.name, "members": _count(db, team.id), "role": team.join_role,
            "member": _member(db, team.id, user.id) is not None}


@router.post("/teams/join")
def join(body: JoinIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    team = db.scalar(select(Team).where(Team.invite_code == _code_from(body.code)))
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This invite doesn't work any more. Ask the team's admin for a new one.")
    me = _member(db, team.id, user.id)
    if me is not None:
        return _summary(db, team, me.role)
    if _count(db, team.id) >= MAX_MEMBERS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"This team is full ({MAX_MEMBERS} people).")
    if (db.scalar(select(func.count()).select_from(TeamMember).where(TeamMember.user_id == user.id)) or 0) >= MAX_TEAMS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"You can be in at most {MAX_TEAMS} teams. Leave one first.")
    db.add(TeamMember(team_id=team.id, user_id=user.id, role=team.join_role))
    notify(db, db.scalars(select(TeamMember.user_id).where(TeamMember.team_id == team.id, TeamMember.role == "admin",
                                                           TeamMember.user_id != user.id)),
           "joined", actor=user.email, team=team, role=team.join_role)
    try:
        db.commit()
    except IntegrityError:   # the same click twice
        db.rollback()
    me = _member(db, team.id, user.id)
    return _summary(db, team, me.role if me else team.join_role)


# ---------------------------------------------------------------- members
@router.patch("/teams/{team_id}/members/{user_id}")
def set_role(team_id: uuid.UUID, user_id: uuid.UUID, body: RoleIn, user: User = Depends(get_current_user),
             db: Session = Depends(get_db)):
    team, _ = _team_for(db, user, team_id, admin=True)
    m = _member(db, team.id, user_id)
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "They aren't in this team.")
    if m.role == "admin" and body.role != "admin" and _admins(db, team.id) <= 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A team needs an admin. Make someone else admin first.")
    if m.role != body.role and user_id != user.id:
        notify(db, [user_id], "role", actor=user.email, team=team, role=body.role)
    m.role = body.role
    db.commit()
    return {"user_id": str(user_id), "role": m.role}


@router.delete("/teams/{team_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(team_id: uuid.UUID, user_id: uuid.UUID, user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    """The admin removes someone, or you leave. What they shared with the team leaves with them."""
    team, me = _team_for(db, user, team_id, admin=user_id != user.id)
    m = _member(db, team.id, user_id)
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "They aren't in this team.")
    if m.role == "admin" and _admins(db, team.id) <= 1:
        if _count(db, team.id) > 1:
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                "You're the team's only admin. Make someone else admin first, or delete the team.")
        db.delete(team)   # the last person left: nothing remains to keep
        db.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    _unshare_owner(db, team.id, user_id)
    if user_id != user.id:
        notify(db, [user_id], "removed", actor=user.email, team=team, keep_team=False)
    db.delete(m)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- sharing a chat or project with a team
@router.get("/chats/{chat_id}/teams")
def chat_teams(chat_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Your teams, and which of them this chat is shared with (for the Share dialog)."""
    chat, _ = chat_for(db, user, chat_id, "owner")
    shared = set(db.scalars(select(TeamChat.team_id).where(TeamChat.chat_id == chat.id)))
    rows = db.execute(select(Team, TeamMember.role).join(TeamMember, TeamMember.team_id == Team.id)
                      .where(TeamMember.user_id == user.id).order_by(Team.name)).all()
    return {"teams": [dict(_summary(db, t, role), shared=t.id in shared) for t, role in rows]}


@router.put("/chats/{chat_id}/teams/{team_id}")
def share_with_team(chat_id: uuid.UUID, team_id: uuid.UUID, user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    chat, _ = chat_for(db, user, chat_id, "owner")
    team, _ = _team_for(db, user, team_id)
    if db.get(TeamChat, (team.id, chat.id)) is None:
        db.add(TeamChat(team_id=team.id, chat_id=chat.id, shared_by=user.id))
        notify(db, db.scalars(select(TeamMember.user_id).where(TeamMember.team_id == team.id, TeamMember.user_id != user.id)),
               "team_shared", actor=user.email, chat=chat, team=team)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
    return {"team_id": str(team.id), "shared": True}


@router.delete("/chats/{chat_id}/teams/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
def unshare_with_team(chat_id: uuid.UUID, team_id: uuid.UUID, user: User = Depends(get_current_user),
                      db: Session = Depends(get_db)):
    """The owner stops sharing it, or the team's admin takes it out of the team."""
    row = db.get(TeamChat, (team_id, chat_id))
    chat = db.get(Chat, chat_id)
    me = _member(db, team_id, user.id)
    if row is None or chat is None or me is None or (chat.user_id != user.id and me.role != "admin"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "It isn't shared with that team.")
    db.delete(row)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- one AI change at a time
def _lock_out(db: Session, lock: ChatLock | None, user: User) -> dict | None:
    if lock is None or lock.until.replace(tzinfo=None) < utcnow().replace(tzinfo=None):
        return None
    email = db.scalar(select(User.email).where(User.id == lock.user_id))
    return {"by": email, "you": lock.user_id == user.id, "note": lock.note, "since": lock.started_at.isoformat()}


def _live(db: Session, user: User, chat: Chat) -> dict:
    project_changed = db.scalar(select(Project.updated_at).where(Project.id == chat.project_id)) if chat.project_id else None
    changed = max(chat.updated_at, project_changed) if project_changed else chat.updated_at
    db.expire_all()
    return {"changed_at": changed.isoformat(), "lock": _lock_out(db, db.get(ChatLock, chat.id), user)}


@router.get("/chats/{chat_id}/live")
def live(chat_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Asked every few seconds while a team's chat is open: when it last changed and who is changing it now."""
    chat, _ = chat_for(db, user, chat_id)
    return _live(db, user, chat)


@router.post("/chats/{chat_id}/lock")
def take_lock(chat_id: uuid.UUID, body: LockIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Start (or keep) changing this chat with AI. held is false while someone else is changing it."""
    chat, _ = chat_for(db, user, chat_id, "edit")
    now, note = utcnow(), " ".join(body.note.split())[:200]
    until = now + LOCK_FOR
    # Renew your own lock, or take one that ran out. Both are a single UPDATE, so two people can't both win.
    if not db.execute(update(ChatLock).where(ChatLock.chat_id == chat.id, ChatLock.user_id == user.id)
                      .values(until=until, note=note)).rowcount:
        taken = db.execute(update(ChatLock).where(ChatLock.chat_id == chat.id, ChatLock.until < now)
                           .values(user_id=user.id, started_at=now, until=until, note=note)).rowcount
        if not taken and db.get(ChatLock, chat.id) is None:
            db.add(ChatLock(chat_id=chat.id, user_id=user.id, started_at=now, until=until, note=note))
            try:
                db.commit()
            except IntegrityError:   # someone else took it this moment
                db.rollback()
    db.commit()
    out = _live(db, user, chat)
    out["held"] = bool(out["lock"] and out["lock"]["you"])
    return out


@router.delete("/chats/{chat_id}/lock", status_code=status.HTTP_204_NO_CONTENT)
def drop_lock(chat_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat, _ = chat_for(db, user, chat_id)
    db.execute(delete(ChatLock).where(ChatLock.chat_id == chat.id, ChatLock.user_id == user.id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
