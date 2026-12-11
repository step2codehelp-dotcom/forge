"""Who may open or change a chat and its project.

The owner can do anything. A chat its owner shared with a team can be opened by the team's members: "view" members
read it, "edit" members and the team's admins can also continue it (messages, files, versions, agent runs). Only the
owner renames, deletes or shares it. Anyone else gets "not found", so nobody can tell that it exists.
"""
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Chat, Project, TeamChat, TeamMember, User

VIEW_ONLY = "You can look at this but not change it. Ask the team's admin for “Can edit”."


def _best(roles) -> str | None:
    roles = list(roles)
    if not roles:
        return None
    return "edit" if any(r in ("edit", "admin") for r in roles) else "view"


def team_role(db: Session, user_id: uuid.UUID, chat_id: uuid.UUID) -> str | None:
    """The best role a person has on a chat through their teams: edit, view, or None."""
    return _best(db.scalars(select(TeamMember.role).join(TeamChat, TeamChat.team_id == TeamMember.team_id)
                            .where(TeamChat.chat_id == chat_id, TeamMember.user_id == user_id)))


def _check(role: str | None, need: str, what: str) -> None:
    if role is None or (need == "owner" and role != "owner"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{what} not found.")
    if need == "edit" and role == "view":
        raise HTTPException(status.HTTP_403_FORBIDDEN, VIEW_ONLY)


def chat_for(db: Session, user: User, chat_id: uuid.UUID, need: str = "view") -> tuple[Chat, str]:
    """The chat and the person's role on it (owner, edit or view). need: view, edit or owner."""
    chat = db.get(Chat, chat_id)
    role = None if chat is None else "owner" if chat.user_id == user.id else team_role(db, user.id, chat.id)
    _check(role, need, "Chat")
    return chat, role


def project_for(db: Session, user: User, project_id: uuid.UUID, need: str = "view") -> tuple[Project, str]:
    """The project and the person's role on it, through a team chat that uses it when it isn't theirs."""
    project = db.get(Project, project_id)
    if project is None:
        role = None
    elif project.user_id == user.id:
        role = "owner"
    else:
        role = _best(db.scalars(select(TeamMember.role)
                                .join(TeamChat, TeamChat.team_id == TeamMember.team_id)
                                .join(Chat, Chat.id == TeamChat.chat_id)
                                .where(Chat.project_id == project_id, TeamMember.user_id == user.id)))
    _check(role, need, "Project")
    return project, role


def usage_team(db: Session, user_id: uuid.UUID, chat_id: uuid.UUID | None) -> uuid.UUID | None:
    """The team an AI answer counts for: the first team the chat is shared with that the person is in."""
    if chat_id is None:
        return None
    return db.scalar(select(TeamChat.team_id).join(TeamMember, TeamMember.team_id == TeamChat.team_id)
                     .where(TeamChat.chat_id == chat_id, TeamMember.user_id == user_id)
                     .order_by(TeamChat.shared_at).limit(1))
