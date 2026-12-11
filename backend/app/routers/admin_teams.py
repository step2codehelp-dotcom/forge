"""The admin console's Teams page: every team people made, with numbers only. Who is in it, their roles, how many
chats and projects are shared with it, and the Forge Cloud prompts and cost of work on the team's things. Never
titles, messages or files. The admin can delete a team; everyone's chats and projects stay with their owners."""
import uuid
from typing import Literal

from pydantic import BaseModel, Field

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..ai import limits
from ..db import get_db
from ..deps import require_admin
from ..models import Chat, Team, TeamChat, TeamMember, Usage, User
from .admin import _iso, _now, _usage_period, audit, period_json, usage_report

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
            "members": members.get(t.id, 0), "items": items.get(t.id, 0), "limit_cost_day": t.limit_cost_day,
            **use[t.id]} for t, email in rows]
    total = {k: sum(x[k] for x in out) for k in ("members", "items", "prompts_day", "prompts_month")}
    total.update({k: round(sum(x[k] for x in out), 6) for k in ("cost_day", "cost_month")})
    return {"teams": out, "total": total}


@router.get("/{team_id}/usage")
def team_usage(team_id: uuid.UUID, days: int = Query(default=30, ge=7, le=90),
               period: Literal["days", "day", "month"] = "days", date: str | None = Query(default=None, max_length=10),
               month: str | None = Query(default=None, max_length=7), db: Session = Depends(get_db)):
    """The team page, laid out like a person's: work on the team's chats and projects for a day (by hour, UTC), a
    month or the last N days (by day). Forge Cloud prompts, tokens and estimated cost, the models used, answers
    from people's own keys, and the same numbers for each person in the team. Numbers only."""
    t = db.get(Team, team_id)
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found.")
    now = _now()
    per = _usage_period(period, days, date, month, now)
    rep = usage_report(db, Usage.team_id == t.id, per)
    creator = db.scalar(select(User.email).where(User.id == t.created_by)) if t.created_by else None
    rows = db.execute(select(TeamMember, User.email).join(User, User.id == TeamMember.user_id)
                      .where(TeamMember.team_id == t.id).order_by((TeamMember.role != "admin"), TeamMember.joined_at)).all()
    shared = dict(db.execute(select(Chat.mode, func.count()).join(TeamChat, TeamChat.chat_id == Chat.id)
                             .where(TeamChat.team_id == t.id).group_by(Chat.mode)).all())
    zero = {"prompts": 0, "tokens_in": 0, "tokens_out": 0, "cost": 0.0, "own_answers": 0, "own_tokens": 0}
    people = rep["people"]
    members = [{"id": str(m.user_id), "email": email, "role": m.role, "joined_at": _iso(m.joined_at), **people.pop(m.user_id, zero)}
               for m, email in rows]
    gone = dict(zero)   # use by people who have since left the team
    for x in people.values():
        for k in gone:
            gone[k] += x[k]
    gone["cost"] = round(gone["cost"], 6)
    today = limits.usage_by(db, Usage.team_id, [t.id], now=now)[t.id]
    return {"team": {"id": str(t.id), "name": t.name, "creator": creator, "created_at": _iso(t.created_at),
                     "people": len(rows), "admins": sum(1 for m, _ in rows if m.role == "admin"),
                     "shared": {"chats": shared.get("agent", 0), "projects": shared.get("code", 0)},
                     "limit": {"cost_day": t.limit_cost_day, "used_today": today["cost_day"],
                               "warn_at": limits.COST_WARN_AT, "stop_at": limits.COST_STOP_AT}},
            "period": period_json(per, now),
            "buckets": rep["buckets"],
            "totals": rep["totals"],
            "models": rep["models"],
            "own_keys": rep["own_keys"],
            "members": members,
            "former": gone if any(gone[k] for k in ("prompts", "own_answers", "tokens_in")) else None}


class TeamLimitIn(BaseModel):
    limit_cost_day: float | None = Field(default=None, ge=0, le=100_000)


@router.patch("/{team_id}")
def set_team_limit(team_id: uuid.UUID, body: TeamLimitIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """A daily Forge Cloud cost limit for the team's shared work (estimated US dollars, UTC day); null = no limit.
    People in the team are warned at 80%, and Forge Cloud stops on the team's chats and projects at 97%."""
    t = db.get(Team, team_id)
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found.")
    before = t.limit_cost_day
    t.limit_cost_day = round(body.limit_cost_day, 4) if body.limit_cost_day is not None else None
    if before != t.limit_cost_day:
        audit(db, admin, "team.limits", t.name, cost_day=t.limit_cost_day, before=before)
    db.commit()
    return {"id": str(t.id), "limit_cost_day": t.limit_cost_day}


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
