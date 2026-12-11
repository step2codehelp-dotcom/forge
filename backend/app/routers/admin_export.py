"""CSV downloads for the admin console: Forge Cloud and own-key use by day (or hour), by person or by team, for a
period (UTC), for billing and reports. Numbers, emails and team names only, never prompts, titles or files. Opens in
Excel or Google Sheets. Every download is written to the audit log."""
import csv
import io
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select, true
from sqlalchemy.orm import Session

from ..ai import pricing
from ..db import get_db
from ..deps import require_admin
from ..models import Chat, Team, TeamChat, TeamMember, Usage, User
from .admin import _now, _usage_period, audit, usage_report

router = APIRouter(prefix="/api/admin/export", tags=["admin"], dependencies=[Depends(require_admin)])


def _cell(v):
    """A spreadsheet shows text starting with = + - @ as a formula; a team name or email must stay text."""
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + v
    return v


def _csv(header: list[str], rows: list[list]) -> str:
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\r\n")
    w.writerow(header)
    for r in rows:
        w.writerow([_cell(v) for v in r])
    return "﻿" + out.getvalue()   # the BOM makes Excel read it as UTF-8


def _date(dt) -> str:
    return dt.date().isoformat() if dt else ""


@router.get("/usage.csv")
def usage_csv(by: Literal["day", "person", "team"] = "day",
              period: Literal["days", "day", "month"] = "days", days: int = Query(default=30, ge=7, le=90),
              date: str | None = Query(default=None, max_length=10), month: str | None = Query(default=None, max_length=7),
              user_id: uuid.UUID | None = None, team_id: uuid.UUID | None = None,
              admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """by=day: one row per day (per hour for a single day), for everyone, one person (user_id) or one team (team_id).
    by=person: everyone, including people with no use; with team_id, the team's members and their use on its work.
    by=team: every team."""
    now = _now()
    per = _usage_period(period, days, date, month, now)
    where, scope = true(), "everyone"
    if user_id:
        u = db.get(User, user_id)
        if u is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found.")
        where, scope = Usage.user_id == u.id, u.email
    if team_id:
        t = db.get(Team, team_id)
        if t is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found.")
        where, scope = Usage.team_id == t.id, "team " + t.name
    money = lambda v: f"{v:.6f}"   # noqa: E731 - estimated US dollars

    if by == "day":
        rep = usage_report(db, where, per)
        hourly = per["unit"] == "hour"
        body = _csv([("hour_utc" if hourly else "date_utc"), "prompts", "tokens_in", "tokens_out", "estimated_cost_usd",
                     "own_key_answers", "own_key_tokens"],
                    [[b["t"], b["prompts"], b["tokens_in"], b["tokens_out"], money(b["cost"]), b["own_answers"], b["own_tokens"]]
                     for b in rep["buckets"]])
    elif by == "person":
        rep = usage_report(db, where, per)
        zero = {"prompts": 0, "tokens_in": 0, "tokens_out": 0, "cost": 0.0, "own_answers": 0, "own_tokens": 0}
        if team_id:
            people = db.execute(select(User, TeamMember.role).join(TeamMember, TeamMember.user_id == User.id)
                                .where(TeamMember.team_id == team_id).order_by(User.email)).all()
            head = ["email", "team_role"]
            first = lambda u, extra: [u.email, extra]   # noqa: E731
        else:
            people = [(u, None) for u in db.scalars(select(User).order_by(User.email))]
            head = ["email", "role", "plan", "status", "joined_utc", "last_active_utc"]
            first = lambda u, _: [u.email, u.role, u.plan, "turned off" if u.disabled else "active",  # noqa: E731
                                  _date(u.created_at), _date(u.last_seen_at)]
        rows = []
        for u, extra in people:
            x = rep["people"].get(u.id, zero)
            rows.append(first(u, extra) + [x["prompts"], x["tokens_in"], x["tokens_out"], money(x["cost"]),
                                           x["own_answers"], x["own_tokens"]])
        body = _csv(head + ["prompts", "tokens_in", "tokens_out", "estimated_cost_usd", "own_key_answers", "own_key_tokens"], rows)
    else:
        price = pricing.prices()
        use: dict = {}
        for tid, mode, model, t_in, t_out, extra in db.execute(
                select(Usage.team_id, Usage.mode, Usage.model, Usage.tokens_in, Usage.tokens_out, Usage.extra_part)
                .where(Usage.team_id.is_not(None), Usage.created_at >= per["start"], Usage.created_at < per["end"],
                       Usage.mode.in_(("platform", "byok"))).limit(400_000)):
            x = use.setdefault(tid, {"prompts": 0, "tokens_in": 0, "tokens_out": 0, "cost": 0.0, "own_answers": 0})
            if mode == "platform":
                x["prompts"] += 0 if extra else 1
                x["tokens_in"] += int(t_in or 0)
                x["tokens_out"] += int(t_out or 0)
                x["cost"] += price.cost(model, int(t_in or 0), int(t_out or 0))
            else:
                x["own_answers"] += 1
        members = dict(db.execute(select(TeamMember.team_id, func.count()).group_by(TeamMember.team_id)).all())
        shared = dict(db.execute(select(TeamChat.team_id, func.count()).join(Chat, Chat.id == TeamChat.chat_id)
                                 .group_by(TeamChat.team_id)).all())
        rows = []
        for t, email in db.execute(select(Team, User.email).outerjoin(User, User.id == Team.created_by).order_by(Team.name)).all():
            x = use.get(t.id, {"prompts": 0, "tokens_in": 0, "tokens_out": 0, "cost": 0.0, "own_answers": 0})
            rows.append([t.name, email or "", _date(t.created_at), members.get(t.id, 0), shared.get(t.id, 0),
                         x["prompts"], x["tokens_in"], x["tokens_out"], money(x["cost"]), x["own_answers"]])
        body = _csv(["team", "made_by", "created_utc", "people", "shared_items", "prompts", "tokens_in", "tokens_out",
                     "estimated_cost_usd", "own_key_answers"], rows)

    what = per.get("date") or per.get("month") or f"last {per['days']} days"
    audit(db, admin, "export.usage", f"by {by}", scope=scope, period=what)
    db.commit()
    name = f"forge-usage-by-{by}-{per['start'].date().isoformat()}.csv"
    return Response(body, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})
