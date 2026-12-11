"""The admin console's Teams page: every team people made, with numbers only. Who is in it, their roles, how many
chats and projects are shared with it, and the Forge Cloud prompts and cost of work on the team's things. Never
titles, messages or files. The admin can delete a team; everyone's chats and projects stay with their owners."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..ai import limits
from ..db import get_db
from ..deps import require_admin
from ..models import Chat, Team, TeamChat, TeamMember, Usage, User
from .admin import _iso, audit

router = APIRouter(prefix="/api/admin/teams", tags=["admin"], dependencies=[Depends(require_admin)])


def _counts(db: Session, model, team_ids) -> dict:
    """Rows per team in team_members or team_chats."""
    return dict(db.execute(select(model.team_id, func.count()).where(model.team_id.in_(team_ids))
                           .group_by(model.team_id)).all()) if team_ids else {}


@router.get("")
def teams(db: Session = Depends(get_db)):
    rows = db.execute(select(Team, User.email).outerjoin(User, User.id == Team.created_by)
                      .order_by(Team.created_at.desc())).all()
    ids = [t.id for t, _ in rows]
    members = _counts(db, TeamMember, ids)
    items = _counts(db, TeamChat, ids)
    use = limits.usage_by(db, Usage.team_id, ids)
    out = [{"id": str(t.id), "name": t.name, "creator": email, "created_at": _iso(t.created_at),
            "members": members.get(t.id, 0), "items": items.get(t.id, 0), **use[t.id]} for t, email in rows]
    total = {k: sum(x[k] for x in out) for k in ("members", "items", "prompts_day", "prompts_month")}
    total.update({k: round(sum(x[k] for x in out), 6) for k in ("cost_day", "cost_month")})
    return {"teams": out, "total": total}


@router.get("/{team_id}")
def team(team_id: uuid.UUID, db: Session = Depends(get_db)):
    t = db.get(Team, team_id)
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found.")
    creator = db.scalar(select(User.email).where(User.id == t.created_by)) if t.created_by else None
    rows = db.execute(select(TeamMember, User.email).join(User, User.id == TeamMember.user_id)
                      .where(TeamMember.team_id == t.id).order_by((TeamMember.role != "admin"), TeamMember.joined_at)).all()
    ids = [m.user_id for m, _ in rows]
    use = limits.usage_by(db, Usage.user_id, ids, where=(Usage.team_id == t.id,))
    shared = dict(db.execute(select(Chat.mode, func.count()).join(TeamChat, TeamChat.chat_id == Chat.id)
                             .where(TeamChat.team_id == t.id).group_by(Chat.mode)).all())
    return {"id": str(t.id), "name": t.name, "creator": creator, "created_at": _iso(t.created_at),
            "shared": {"chats": shared.get("agent", 0), "projects": shared.get("code", 0)},
            "usage": limits.usage_by(db, Usage.team_id, [t.id])[t.id],
            "members": [{"email": email, "role": m.role, "joined_at": _iso(m.joined_at), **use[m.user_id]} for m, email in rows]}


@router.delete("/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_team(team_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    t = db.get(Team, team_id)
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found.")
    name, members = t.name, db.scalar(select(func.count()).select_from(TeamMember).where(TeamMember.team_id == t.id)) or 0
    db.delete(t)   # its members and what was shared with it go too (ON DELETE CASCADE)
    audit(db, admin, "team.delete", name, members=members)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
