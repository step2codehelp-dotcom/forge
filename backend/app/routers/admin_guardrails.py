"""Admin console: the Guardrails page. Its settings, a test box, and the log of what was stopped or hidden."""
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import appsettings
from ..ai import guardrails
from ..db import get_db
from ..deps import require_admin
from ..models import GuardrailEvent, User
from .admin import _iso, _now, audit

router = APIRouter(prefix="/api/admin/guardrails", tags=["admin"], dependencies=[Depends(require_admin)])


class RuleIn(BaseModel):
    on: bool
    action: Literal["block", "hide", "warn"]
    scope: Literal["both", "agent", "code"]


class GuardrailsIn(BaseModel):
    on: bool
    admins_skip: bool = False
    hide_local: bool = True
    show_words: bool = False
    ai_topics: bool = True
    note: str = Field(default="", max_length=300)
    words: list[str] = Field(default_factory=list, max_length=500)
    categories: list[str] = Field(default_factory=list, max_length=60)
    pii_kinds: list[str] = Field(default_factory=list, max_length=40)
    rules: dict[str, RuleIn] = Field(default_factory=dict)


def _checked(body: GuardrailsIn) -> dict:
    unknown = ([r for r in body.rules if r not in guardrails.RULES] + [c for c in body.categories if c not in guardrails.CATEGORIES] +
               [k for k in body.pii_kinds if k not in guardrails.PII_KINDS])
    if unknown:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Unknown: " + ", ".join(unknown[:5]))
    for rid, r in body.rules.items():
        if r.action not in guardrails.RULES[rid]["actions"]:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                f"{guardrails.RULES[rid]['label']} can't use \u201c{r.action}\u201d.")
    return guardrails.normalize(body.model_dump())


def _page(cfg: dict) -> dict:
    return {
        "config": cfg,
        "rules": [{"id": k, "where": m["where"], "label": m["label"], "text": m["text"], "actions": list(m["actions"])}
                  for k, m in guardrails.RULES.items()],
        "categories": [{"id": k, "label": v[0], "text": v[1], "group": v[2]} for k, v in guardrails.CATEGORIES.items()],
        "pii_kinds": [{"id": k, "label": v} for k, v in guardrails.PII_KINDS.items()],
        "ai_available": guardrails.ai_available(),
        "presets": guardrails.presets(),
    }


@router.get("")
def get_guardrails():
    return _page(guardrails.config())


@router.put("")
def put_guardrails(body: GuardrailsIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    after = _checked(body)
    before = guardrails.config()
    appsettings.save({"guardrails": after})
    changes: dict = {}
    for k in ("on", "admins_skip", "hide_local", "show_words", "categories", "pii_kinds"):
        if before[k] != after[k]:
            changes[k] = after[k]
    if before["words"] != after["words"]:
        changes["words"] = f"{len(after['words'])} words"    # the list itself stays out of the audit log
    if before["note"] != after["note"]:
        changes["note"] = after["note"][:100]
    rules = {rid: r for rid, r in after["rules"].items() if r != before["rules"][rid]}
    if rules:
        changes["rules"] = rules
    if changes:
        action = "guardrails.on" if changes.get("on") is True else "guardrails.off" if changes.get("on") is False else "guardrails.update"
        audit(db, admin, action, changes=changes)
        db.commit()
    return _page(after)


class TestIn(BaseModel):
    text: str = Field(min_length=1, max_length=20000)
    where: Literal["in", "out"] = "in"
    purpose: Literal["agent", "code"] = "agent"
    config: GuardrailsIn | None = None     # the settings on screen, saved or not


@router.post("/test")
async def test_guardrails(body: TestIn):
    """What the guardrails would do with this text. Nothing is stored or logged."""
    cfg = _checked(body.config) if body.config else guardrails.config()
    cfg["on"] = True
    if body.where == "in":
        res = await guardrails.check_input(cfg, [{"role": "user", "content": body.text}], None, body.purpose)
        text, blocked, events, hidden, ai = res.messages[0]["content"], res.blocked, res.events, res.hidden, res.ai
    else:
        f = guardrails.OutputFilter(cfg, body.purpose)
        text = "".join(f.feed(body.text[i:i + 40]) for i in range(0, len(body.text), 40))
        text += await f.finish()
        blocked, events, hidden, ai = f.blocked, f.events, f.hidden, f.ai
    return {"blocked": blocked, "text": "" if blocked else text, "hidden": hidden, "ai": ai,
            "events": [{"rule": r, "label": guardrails.RULES[r]["label"], "action": a, "detail": _detail(d)} for r, a, d in events]}


def _detail(detail: str) -> str:
    parts = []
    for d in (detail or "").split(","):
        if d in ("topic", guardrails.BLOCKED_TOPIC):
            parts.append("Blocked topic (AI check)")
        elif d in guardrails.CATEGORIES:
            parts.append(guardrails.CATEGORIES[d][0])
        elif d in guardrails.PII_KINDS:
            parts.append(guardrails.PII_KINDS[d])
        else:
            parts.append({"secret": "Key or password", "word": "Blocked word", "rules": "", "delete": "Deletes files",
                          "miner": "Crypto miner", "keylogger": "Keylogger", "backdoor": "Backdoor",
                          "download": "Downloads and runs code"}.get(d, d))
    return ", ".join(p for p in parts if p)


@router.get("/events")
def guardrail_events(limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    total = db.scalar(select(func.count()).select_from(GuardrailEvent)) or 0
    rows = db.execute(select(GuardrailEvent, User.email).outerjoin(User, User.id == GuardrailEvent.user_id)
                      .order_by(GuardrailEvent.created_at.desc()).limit(limit).offset(offset)).all()
    since = _now() - timedelta(hours=24)
    by_action = dict(db.execute(select(GuardrailEvent.action, func.count()).where(GuardrailEvent.created_at >= since)
                                .group_by(GuardrailEvent.action)).all())
    by_rule = dict(db.execute(select(GuardrailEvent.rule, func.count()).where(GuardrailEvent.created_at >= since)
                              .group_by(GuardrailEvent.rule)).all())
    return {
        "items": [{"created_at": _iso(e.created_at), "user": email or "Deleted account", "user_id": str(e.user_id) if e.user_id else None,
                   "purpose": e.purpose, "rule": e.rule, "label": guardrails.RULES.get(e.rule, {}).get("label", e.rule),
                   "where": guardrails.RULES.get(e.rule, {}).get("where", "in"), "action": e.action, "detail": _detail(e.detail)}
                  for e, email in rows],
        "total": total,
        "day": {"by_action": by_action, "by_rule": by_rule},
    }
