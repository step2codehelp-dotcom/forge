"""Admin console API. Every route needs the admin role, checked here on the server (deps.require_admin).

The admin manages Forge Cloud's shared provider keys and models, users, limits, sign-up, maintenance,
and sees the server's health and an audit log of admin changes. The admin sees usage numbers only,
never users' chats, files or their own provider keys.
"""
import re
import secrets as pysecrets
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, func, select, text, true, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import __version__, appsettings, dbusage, metrics, notify
from ..ai import catalog, gateway, limits, platform, pricing, registry
from ..ai.errors import GatewayError
from ..ai.secrets import KeyStoreUnavailable, decrypt, encrypt, last4
from ..config import get_settings
from ..db import engine, get_db
from ..deps import require_admin
from ..models import (
    AuditEntry, Chat, PasswordRequest, PlatformExtraKey, PlatformKey, PlatformModelRow, Project, RefreshToken, Usage,
    User,
)
from ..schemas import KeyIn
from ..security import hash_password
from . import search
from .keys import clean_values, provider_or_404, public_values, secret_of

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])
settings = get_settings()
STARTED = time.time()
MODEL_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@+\-]{0,198}$")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat().replace("+00:00", "Z")


def audit(db: Session, admin: User, action: str, target: str = "", **detail) -> None:
    """Record an admin change. Callers commit. Never pass secret values."""
    db.add(AuditEntry(actor_id=admin.id, actor_email=admin.email, action=action, target=target[:320], detail=detail))


def _forget_cached_models() -> None:
    platform.clear_cache()
    limits.cooldowns.clear()


# ---------------------------------------------------------------- overview and health
def _forge_cloud_source() -> tuple[str, list[registry.PlatformModel]]:
    admin_models = platform.admin_models()
    if admin_models:
        return "admin", admin_models
    env = registry.env_platform_models()
    return ("env" if env else "none"), env


@router.get("/overview")
def overview(db: Session = Depends(get_db)):
    now = _now()
    day = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month = day.replace(day=1)
    users = db.execute(select(
        func.count(),
        func.count().filter(User.role == "admin"),
        func.count().filter(User.disabled.is_(True)),
        func.count().filter(User.last_seen_at >= now - timedelta(hours=24)),
        func.count().filter(User.created_at >= now - timedelta(days=7)),
    ).select_from(User)).one()
    tokens = Usage.tokens_in + Usage.tokens_out
    use = db.execute(select(
        func.count().filter(Usage.created_at >= day, Usage.extra_part.is_(False)),   # a long document is one prompt
        func.coalesce(func.sum(tokens).filter(Usage.created_at >= day), 0),
        func.coalesce(func.sum(tokens), 0),
    ).where(Usage.mode == "platform", Usage.created_at >= month)).one()
    all_today = db.scalar(select(func.count()).select_from(Usage).where(Usage.created_at >= day)) or 0
    source, models = _forge_cloud_source()
    a = appsettings.get_all()
    requests_open = db.scalar(select(func.count()).select_from(PasswordRequest).where(PasswordRequest.status == "open")) or 0
    return {
        "users": {"total": users[0], "admins": users[1], "disabled": users[2], "active_24h": users[3], "new_7d": users[4]},
        "password_requests_open": requests_open,
        "forge_cloud": {"prompts_today": use[0], "tokens_today": int(use[1]), "tokens_month": int(use[2]),
                        "source": source, "models": len(models)},
        "answers_today_all_sources": all_today,
        "maintenance": a["maintenance"], "signup": a["signup"],
        "gateway_loaded": gateway.is_loaded(),
        "queue": limits.gate.waiting(),
    }



@router.get("/overview/trends")
def overview_trends(days: int = Query(default=30, ge=7, le=90), db: Session = Depends(get_db)):
    """The Overview page's charts: everyone's use by day (UTC) for the last N days, the same numbers for the N days
    before (to compare), how many people were active and signed up each day, where answers came from, the most
    used models and the people with the most Forge Cloud use. Numbers and emails only, never prompts or titles."""
    now = _now()
    per = _usage_period("days", days, None, None, now)
    first, end = per["start"], per["end"]
    before = dict(per, start=first - timedelta(days=days), end=first)
    rep, prev = usage_report(db, true(), per), usage_report(db, true(), before)
    series = {b["t"]: b for b in rep["buckets"]}
    for b in series.values():
        b.update({"active": 0, "signups": 0, "answers": 0})

    def day_of(at: datetime) -> str:
        return (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).astimezone(timezone.utc).date().isoformat()

    # Active people (anyone with an answer that day) and answers from every source: Forge Cloud, own keys, the test model.
    who: dict[str, set] = {}
    active_now, active_before = set(), set()
    sources = {"platform": 0, "byok": 0, "mock": 0}
    rows = db.execute(select(Usage.created_at, Usage.user_id, Usage.mode, Usage.extra_part)
                      .where(Usage.created_at >= before["start"], Usage.created_at < end).limit(400_000)).all()
    for at, uid, mode, extra in rows:
        key = day_of(at)
        if key not in series:
            active_before.add(uid)
            continue
        active_now.add(uid)
        who.setdefault(key, set()).add(uid)
        if not extra:
            series[key]["answers"] += 1
            sources[mode if mode in sources else "mock"] += 1
    for key, people in who.items():
        series[key]["active"] = len(people)
    signups_before = 0
    for (at,) in db.execute(select(User.created_at).where(User.created_at >= before["start"], User.created_at < end)).all():
        key = day_of(at)
        if key in series:
            series[key]["signups"] += 1
        else:
            signups_before += 1

    # The people with the most Forge Cloud use in the period (cost, then prompts).
    top = sorted(rep["people"].items(), key=lambda kv: (-kv[1]["cost"], -kv[1]["prompts"], -kv[1]["own_answers"]))[:6]
    emails = dict(db.execute(select(User.id, User.email).where(User.id.in_([uid for uid, _ in top]))).all()) if top else {}
    buckets = list(series.values())
    totals = dict(rep["totals"], active=len(active_now), signups=sum(b["signups"] for b in buckets),
                  answers=sum(b["answers"] for b in buckets))
    previous = dict(prev["totals"], active=len(active_before), signups=signups_before)
    return {"period": period_json(per, now), "buckets": buckets, "totals": totals, "previous": previous,
            "sources": sources, "models": rep["models"], "own_keys": rep["own_keys"],
            "top_people": [{"id": str(uid), "email": emails.get(uid), **x} for uid, x in top if uid in emails]}


def _database_health() -> dict:
    out: dict = {"ok": False, "engine": engine.dialect.name}
    try:
        t0 = time.perf_counter()
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            out["latency_ms"] = round((time.perf_counter() - t0) * 1000, 1)
            out["ok"] = True
            out["size_bytes"] = dbusage.size_bytes(conn)
            metrics.note_database_size(out["size_bytes"])
            if engine.dialect.name == "postgresql":
                out["server_version"] = conn.execute(text("SHOW server_version")).scalar()
            try:
                out["migration"] = conn.execute(text("SELECT version_num FROM alembic_version")).scalar()
            except Exception:  # noqa: BLE001
                out["migration"] = None
            counts = {}
            for name, model in (("users", User), ("chats", Chat), ("projects", Project), ("usage_rows", Usage)):
                counts[name] = conn.execute(select(func.count()).select_from(model)).scalar()
            out["rows"] = counts
    except Exception as e:  # noqa: BLE001 - report it, don't crash the health page
        out["error"] = type(e).__name__ + ": the database didn't answer."
    out["neon"] = dbusage.on_neon()
    if dbusage.limit_bytes():
        out["size_limit_bytes"] = dbusage.limit_bytes()
    return out


def _deploy_health(models: list[registry.PlatformModel]) -> tuple[list[dict], list[dict], int]:
    """Each model on each of its keys: requests this minute and today, its limits, and whether it rests."""
    snap = limits.cooldowns.snapshot()
    deps = [(m, d, len(m.deployments())) for m in models for d in m.deployments()]
    use = limits.deploys.usage([d.key for _m, d, _n in deps])
    keys, resting = [], []
    for m, d, n in deps:
        minute, day, _first = use.get(d.key, (0, 0, None))
        entry = {"model": m.label, "model_id": m.key, "key": d.tag, "keys": n, "rpm": m.rpm, "rpd": m.rpd,
                 "minute": minute, "today": day}
        if d.key in snap:
            until, code = snap[d.key]
            entry["resting"] = {"until": _iso(datetime.fromtimestamp(until, timezone.utc)), "reason": code}
            resting.append({"model": m.label + (" · " + d.tag if n > 1 else ""), "until": entry["resting"]["until"],
                            "reason": code})
        keys.append(entry)
    capacity = sum(m.rpm for m, _d, _n in deps if m.rpm)
    return keys, resting, capacity


@router.get("/health")
def health():
    source, models = _forge_cloud_source()
    keys, resting, capacity = _deploy_health(models)
    return {
        "database": _database_health(),
        "gateway": {"loaded": gateway.is_loaded(), "preload": settings.gateway_preload},
        "forge_cloud": {"source": source, "models": [{"id": m.key, "name": m.label, "provider": m.provider_name} for m in models],
                        "queue": limits.gate.waiting(), "rpm": max(limits.gate.rpm, capacity),
                        "answers_running": limits.streams.running(), "resting": resting, "keys": keys,
                        # Several copies of the server share the queue and limits through the database.
                        "shared_state": limits.SHARED},
        "server": {"version": __version__, "environment": settings.environment, "python": sys.version.split()[0],
                   "uptime_s": int(time.time() - STARTED), "memory_mb": metrics.memory_mb()},
        "features": {"error_reports": bool(settings.sentry_dsn.strip()), "web_search": search.provider_name(),
                     "encryption_key_set": bool(settings.encryption_key.strip()),
                     "private_urls_allowed": settings.private_urls_allowed, "mock_ai_env": settings.mock_ai},
    }


@router.post("/health/clear-cooldowns")
def clear_cooldowns(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    limits.cooldowns.clear()
    audit(db, admin, "forge_cloud.clear_resting")
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- settings: sign-up, access, limits, maintenance
class SettingsPatch(BaseModel):
    signup: Literal["open", "invite"] | None = None
    allow_byok: bool | None = None
    allow_local: bool | None = None
    allow_mcp: bool | None = None
    test_model: bool | None = None
    maintenance: bool | None = None
    maintenance_message: str | None = Field(default=None, max_length=500)
    # For limits an explicit null means "no limit"; leaving a field out keeps it.
    limit_prompts_day: int | None = Field(default=None, ge=0, le=1_000_000)
    limit_tokens_day: int | None = Field(default=None, ge=0, le=10**12)
    limit_tokens_month: int | None = Field(default=None, ge=0, le=10**13)
    limit_streams: int | None = Field(default=None, ge=1, le=50)
    limit_cost_day: float | None = Field(default=None, ge=0, le=100_000)    # estimated US dollars a day
    # Everyone together (app/budget.py): a monthly budget that pauses Forge Cloud, and a daily alert amount.
    budget_month: float | None = Field(default=None, ge=0, le=10_000_000)
    alert_cost_day: float | None = Field(default=None, ge=0, le=1_000_000)
    # Estimated price of Forge Cloud models without their own, in US dollars per million tokens.
    price_in: float | None = Field(default=None, ge=0, le=10_000)
    price_out: float | None = Field(default=None, ge=0, le=10_000)
    allow_share: bool | None = None
    code_model: str | None = Field(default=None, max_length=300)   # a Forge Cloud model id; null = use the primary
    auto_delete: bool | None = None
    auto_delete_days: Literal[30, 60, 90] | None = None


@router.get("/settings")
def get_settings_(admin: User = Depends(require_admin)):
    return appsettings.get_all()


@router.get("/budget")
def budget_(admin: User = Depends(require_admin)):
    """The monthly budget for everyone and the alerts: used today and this month, paused or not, and whether
    alert emails can be sent (SUPPORT_EMAIL and RESEND_API_KEY on the server)."""
    return dict(limits.budget_status(fresh=True), email=notify.enabled(), email_to_set=bool(get_settings().support_email.strip()))


@router.patch("/settings")
def patch_settings(body: SettingsPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    before = appsettings.get_all()
    changes = {}
    for key in body.model_fields_set:
        value = getattr(body, key)
        if value is None and key not in appsettings.NULLABLE_KEYS:
            continue
        if key == "maintenance_message":
            value = value.strip()
        if before.get(key) != value:
            changes[key] = value
    if not changes:
        return before
    after = appsettings.save(changes)
    pricing.clear_cache()
    limits.clear_totals()
    if "auto_delete" in changes:
        audit(db, admin, "auto_delete.on" if changes["auto_delete"] else "auto_delete.off", days=after["auto_delete_days"])
    if "maintenance" in changes:
        audit(db, admin, "maintenance.on" if changes["maintenance"] else "maintenance.off",
              message=after["maintenance_message"][:200])
    rest = {k: {"from": before.get(k), "to": v} for k, v in changes.items() if k not in ("maintenance", "auto_delete")}
    if rest:
        audit(db, admin, "settings.update", changes=rest)
    db.commit()
    return after


# ---------------------------------------------------------------- Forge Cloud: provider keys
def _key_json(provider: registry.Provider, row: PlatformKey | None) -> dict | None:
    if row is None:
        return None
    try:
        values = decrypt(row.ciphertext)
        readable = True
    except KeyStoreUnavailable:
        values, readable = {}, False
    return {"last4": row.last4, "status": row.status if readable else "failed",
            "status_detail": row.status_detail if readable else "This key can't be read (ENCRYPTION_KEY changed). Save it again.",
            "checked_at": _iso(row.checked_at), "updated_at": _iso(row.updated_at),
            "values": public_values(provider, values)}


def _more_json(provider: registry.Provider, row: PlatformExtraKey) -> dict:
    try:
        values, readable = decrypt(row.ciphertext), True
    except KeyStoreUnavailable:
        values, readable = {}, False
    return {"id": str(row.id), "last4": row.last4, "status": row.status if readable else "failed",
            "status_detail": row.status_detail if readable else "This key can't be read (ENCRYPTION_KEY changed). Add it again.",
            "checked_at": _iso(row.checked_at), "values": public_values(provider, values)}


def _key_counts(db: Session) -> dict[str, int]:
    """Keys per provider: the first key plus any more."""
    counts = {p: 1 for p in db.scalars(select(PlatformKey.provider))}
    for p, n in db.execute(select(PlatformExtraKey.provider, func.count()).group_by(PlatformExtraKey.provider)):
        if p in counts:
            counts[p] += n
    return counts


def _model_json(row: PlatformModelRow, keys: dict[str, int] | set[str]) -> dict:
    provider = registry.get_provider(row.provider)
    n = keys.get(row.provider, 0) if isinstance(keys, dict) else int(row.provider in keys)
    return {"id": str(row.id), "provider": row.provider, "provider_name": provider.name if provider else row.provider,
            "model": row.model, "label": row.label, "enabled": row.enabled, "position": row.position,
            "max_output": row.max_output, "has_key": n > 0, "keys": n, "rpm": row.rpm, "rpd": row.rpd,
            "price_in": row.price_in, "price_out": row.price_out,
            "menu_id": platform.model_id(row.provider, row.model)}


def _models_json(db: Session) -> list[dict]:
    keys = _key_counts(db)
    rows = db.scalars(select(PlatformModelRow).order_by(PlatformModelRow.position, PlatformModelRow.created_at)).all()
    return [_model_json(r, keys) for r in rows]


@router.get("/providers")
def providers(db: Session = Depends(get_db)):
    keys = {k.provider: k for k in db.scalars(select(PlatformKey))}
    more: dict[str, list[PlatformExtraKey]] = {}
    for k in db.scalars(select(PlatformExtraKey).order_by(PlatformExtraKey.created_at)):
        more.setdefault(k.provider, []).append(k)
    source, models = _forge_cloud_source()
    out = []
    for p in registry.ALL:
        out.append({
            "id": p.id, "name": p.name, "section": p.section, "note": p.note, "model_placeholder": p.model_placeholder,
            "fields": [{"name": f.name, "label": f.label, "secret": f.secret, "required": f.required,
                        "placeholder": f.placeholder} for f in p.fields],
            "suggested": [{"id": m.id, "name": m.name or m.id, "code": m.code} for m in p.models],
            "listable": p.id in catalog.OPENAI_STYLE or p.id in ("anthropic", "gemini")
                        or (any(f.name == "api_base" for f in p.fields) and p.id not in ("azure", "bedrock")),
            "key": _key_json(p, keys.get(p.id)),
            "more_keys": [_more_json(p, k) for k in more.get(p.id, [])] if p.id in keys else [],
        })
    return {
        "providers": out,
        "models": _models_json(db),
        "source": source,
        "in_use": [{"id": m.key, "name": m.label, "provider": m.provider_name} for m in models],
        "env_configured": bool(registry.env_platform_models()),
    }


@router.put("/keys/{provider_id}")
def save_key(provider_id: str, body: KeyIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    provider = provider_or_404(provider_id)
    row = db.get(PlatformKey, provider_id)
    values = clean_values(provider, body.values, row.ciphertext if row else None)
    secret = secret_of(provider, values)
    try:
        ciphertext = encrypt(values)
    except KeyStoreUnavailable as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from None
    if row is None:
        row = PlatformKey(provider=provider_id)
        db.add(row)
    row.ciphertext, row.last4 = ciphertext, last4(secret) if secret else ""
    row.status, row.status_detail, row.checked_at, row.updated_at = "untested", "", None, _now()
    audit(db, admin, "key.save", provider_id, provider=provider.name)
    db.commit()
    _forget_cached_models()
    return _key_json(provider, row)


@router.delete("/keys/{provider_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_key(provider_id: str, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    provider = provider_or_404(provider_id)
    removed = db.execute(delete(PlatformModelRow).where(PlatformModelRow.provider == provider_id)).rowcount
    more = db.execute(delete(PlatformExtraKey).where(PlatformExtraKey.provider == provider_id)).rowcount
    db.execute(delete(PlatformKey).where(PlatformKey.provider == provider_id))
    audit(db, admin, "key.delete", provider_id, provider=provider.name, models_removed=removed, more_keys_removed=more)
    db.commit()
    _forget_cached_models()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _saved_values(db: Session, provider_id: str) -> tuple[registry.Provider, PlatformKey, dict]:
    provider = provider_or_404(provider_id)
    row = db.get(PlatformKey, provider_id)
    if row is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Add a {provider.name} key first.")
    try:
        return provider, row, decrypt(row.ciphertext)
    except KeyStoreUnavailable as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from None


async def _try_key(db: Session, provider: registry.Provider, values: dict) -> tuple[bool, str]:
    """Free check when the provider has a model list; otherwise a one-word answer from its first model."""
    ok, detail = False, ""
    if catalog.can_list(provider, values):
        try:
            listed = await catalog.list_models(provider, values)
            n = len(listed.models)
            ok, detail = True, f"Key works · {n} model{'' if n == 1 else 's'} available"
        except catalog.ListError as e:
            detail = str(e)
    else:
        first = db.scalar(select(PlatformModelRow).where(PlatformModelRow.provider == provider.id)
                          .order_by(PlatformModelRow.position))
        if first is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                f"{provider.name} has no model list to check the key with. Add a model, then test again.")
        pm = platform.build(provider, values, first.model)
        target = gateway.Target(model=pm.litellm_model, provider=provider.id, label=pm.label, kwargs=dict(pm.extra), max_tokens=5)
        try:
            async for _kind, _data in gateway.stream_target(target, [{"role": "user", "content": "Reply with the word OK."}]):
                pass
            ok, detail = True, f"Key works · {first.model} answered"
        except GatewayError as e:
            detail = e.message
    return ok, detail


@router.post("/keys/{provider_id}/test")
async def test_key(provider_id: str, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    provider, row, values = _saved_values(db, provider_id)
    ok, detail = await _try_key(db, provider, values)
    row.status, row.status_detail, row.checked_at = ("ok" if ok else "failed"), detail[:300], _now()
    audit(db, admin, "key.test", provider_id, provider=provider.name, result="ok" if ok else "failed")
    db.commit()
    return _key_json(provider, row)


# More keys for a provider: each has its own quota at the provider, and Forge Cloud spreads requests across them.
MAX_MORE_KEYS = 20


def _same_key(a: dict, b: dict) -> bool:
    return {k: v for k, v in a.items() if v} == {k: v for k, v in b.items() if v}


@router.post("/keys/{provider_id}/more")
def add_more_key(provider_id: str, body: KeyIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    provider, _row, first = _saved_values(db, provider_id)
    rows = db.scalars(select(PlatformExtraKey).where(PlatformExtraKey.provider == provider_id)).all()
    if len(rows) >= MAX_MORE_KEYS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"{provider.name} already has {MAX_MORE_KEYS + 1} keys.")
    values = clean_values(provider, body.values, None)
    others = [first]
    for r in rows:
        try:
            others.append(decrypt(r.ciphertext))
        except KeyStoreUnavailable:
            pass
    if any(_same_key(values, o) for o in others):
        raise HTTPException(status.HTTP_409_CONFLICT, "This key is already saved.")
    secret = secret_of(provider, values)
    try:
        ciphertext = encrypt(values)
    except KeyStoreUnavailable as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from None
    row = PlatformExtraKey(provider=provider_id, ciphertext=ciphertext, last4=last4(secret) if secret else "")
    db.add(row)
    audit(db, admin, "key.add_more", provider_id, provider=provider.name, last4=row.last4)
    db.commit()
    _forget_cached_models()
    return _more_json(provider, row)


def _more_or_404(db: Session, provider_id: str, key_id: uuid.UUID) -> PlatformExtraKey:
    row = db.get(PlatformExtraKey, key_id)
    if row is None or row.provider != provider_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That key isn't saved any more.")
    return row


@router.delete("/keys/{provider_id}/more/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_more_key(provider_id: str, key_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    provider = provider_or_404(provider_id)
    row = _more_or_404(db, provider_id, key_id)
    audit(db, admin, "key.remove_more", provider_id, provider=provider.name, last4=row.last4)
    db.delete(row)
    db.commit()
    _forget_cached_models()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/keys/{provider_id}/more/{key_id}/test")
async def test_more_key(provider_id: str, key_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    provider = provider_or_404(provider_id)
    row = _more_or_404(db, provider_id, key_id)
    try:
        values = decrypt(row.ciphertext)
    except KeyStoreUnavailable as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from None
    ok, detail = await _try_key(db, provider, values)
    row.status, row.status_detail, row.checked_at = ("ok" if ok else "failed"), detail[:300], _now()
    audit(db, admin, "key.test", provider_id, provider=provider.name, result="ok" if ok else "failed", last4=row.last4)
    db.commit()
    return _more_json(provider, row)


@router.get("/keys/{provider_id}/models")
async def provider_models(provider_id: str, db: Session = Depends(get_db)):
    provider, _row, values = _saved_values(db, provider_id)
    suggested = [{"id": m.id, "name": m.name or m.id, "code": m.code} for m in provider.models]
    try:
        listed = await catalog.list_models(provider, values)
    except catalog.ListError as e:
        return {"listed": False, "models": [], "message": str(e), "error": True, "suggested": suggested}
    return {"listed": listed.listed, "models": listed.models, "message": listed.message, "error": False,
            "suggested": suggested}


# ---------------------------------------------------------------- Forge Cloud: models in the menu
class ModelsAdd(BaseModel):
    provider: str = Field(max_length=64)
    models: list[str] = Field(min_length=1, max_length=200)


class ModelPatch(BaseModel):
    enabled: bool | None = None
    label: str | None = Field(default=None, max_length=200)
    max_output: int | None = Field(default=None, ge=16, le=1_000_000)   # explicit null = provider default
    # US dollars per million tokens; explicit null = the default price.
    price_in: float | None = Field(default=None, ge=0, le=10_000)
    price_out: float | None = Field(default=None, ge=0, le=10_000)
    # The provider's limits per key; explicit null = no limit.
    rpm: int | None = Field(default=None, ge=1, le=100_000)
    rpd: int | None = Field(default=None, ge=1, le=10_000_000)


class ModelOrder(BaseModel):
    ids: list[uuid.UUID] = Field(max_length=1000)


@router.get("/models")
def list_platform_models(db: Session = Depends(get_db)):
    return _models_json(db)


@router.post("/models")
def add_models(body: ModelsAdd, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    provider = provider_or_404(body.provider)
    if db.get(PlatformKey, provider.id) is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Add a {provider.name} key first.")
    existing = set(db.scalars(select(PlatformModelRow.model).where(PlatformModelRow.provider == provider.id)))
    position = (db.scalar(select(func.max(PlatformModelRow.position))) or 0) + 1
    added = []
    for raw in body.models:
        model = raw.strip()
        if not MODEL_ID.match(model):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"“{model[:60]}” isn't a valid model id.")
        if model in existing:
            continue
        existing.add(model)
        db.add(PlatformModelRow(provider=provider.id, model=model, position=position))
        position += 1
        added.append(model)
    if added:
        audit(db, admin, "model.add", provider.id, provider=provider.name, models=added[:50], count=len(added))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Some of these models were just added. Reload and try again.") from None
    _forget_cached_models()
    return {"added": added, "models": _models_json(db)}


def _model_or_404(db: Session, model_id: uuid.UUID) -> PlatformModelRow:
    row = db.get(PlatformModelRow, model_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That model isn't in the list any more.")
    return row


@router.patch("/models/{model_id}")
def patch_model(model_id: uuid.UUID, body: ModelPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _model_or_404(db, model_id)
    changes = {}
    for key in body.model_fields_set:
        value = getattr(body, key)
        if key == "enabled" and value is not None and value != row.enabled:
            changes["enabled"] = value
        elif key == "label" and value is not None and value.strip() != row.label:
            changes["label"] = value.strip()
        elif key == "max_output" and value != row.max_output:
            changes["max_output"] = value
        elif key in ("price_in", "price_out", "rpm", "rpd") and value != getattr(row, key):
            changes[key] = value
    for k, v in changes.items():
        setattr(row, k, v)
    if changes:
        audit(db, admin, "model.update", f"{row.provider}:{row.model}", changes=changes)
        db.commit()
        _forget_cached_models()
        pricing.clear_cache()
    return _model_json(row, _key_counts(db))


@router.delete("/models/{model_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_model(model_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _model_or_404(db, model_id)
    audit(db, admin, "model.remove", f"{row.provider}:{row.model}")
    db.delete(row)
    db.commit()
    _forget_cached_models()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/models/order")
def order_models(body: ModelOrder, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = {r.id: r for r in db.scalars(select(PlatformModelRow))}
    for i, mid in enumerate(body.ids):
        if mid in rows:
            rows[mid].position = i + 1
    audit(db, admin, "model.reorder", count=len(body.ids))
    db.commit()
    _forget_cached_models()
    return _models_json(db)


# ---------------------------------------------------------------- users
class UserCreate(BaseModel):
    email: EmailStr
    password: str | None = Field(default=None, min_length=8, max_length=128)   # empty: Forge makes one
    role: Literal["user", "admin"] = "user"


class UserPatch(BaseModel):
    role: Literal["user", "admin"] | None = None
    disabled: bool | None = None
    # Explicit null = use the default for everyone.
    limit_prompts_day: int | None = Field(default=None, ge=0, le=1_000_000)
    limit_tokens_day: int | None = Field(default=None, ge=0, le=10**12)
    limit_tokens_month: int | None = Field(default=None, ge=0, le=10**13)
    limit_streams: int | None = Field(default=None, ge=1, le=50)
    limit_cost_day: float | None = Field(default=None, ge=0, le=100_000)


def _temp_password() -> str:
    return pysecrets.token_urlsafe(12)   # 16 characters


def _user_json(u: User, usage: dict) -> dict:
    return {"id": str(u.id), "email": u.email, "role": u.role, "disabled": u.disabled,
            "must_change_password": u.must_change_password,
            "created_at": _iso(u.created_at), "last_seen_at": _iso(u.last_seen_at),
            "limits": {k: getattr(u, k) for k in appsettings.LIMIT_KEYS},
            "usage": usage}


def _user_or_404(db: Session, user_id: uuid.UUID) -> User:
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That user doesn't exist any more.")
    return u


def _active_admins(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(User).where(User.role == "admin", User.disabled.is_(False))) or 0


def _sign_out_everywhere(db: Session, user_id: uuid.UUID) -> None:
    db.execute(update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
               .values(revoked_at=_now()))


@router.get("/users")
def list_users(q: str = Query(default="", max_length=320), show: Literal["all", "admins", "disabled", "active"] = "all",
               sort: Literal["created", "last_seen", "email"] = "created",
               offset: int = Query(default=0, ge=0), limit: int = Query(default=50, ge=1, le=200),
               db: Session = Depends(get_db)):
    query = select(User)
    if q.strip():
        query = query.where(func.lower(User.email).contains(q.strip().lower()))
    if show == "admins":
        query = query.where(User.role == "admin")
    elif show == "disabled":
        query = query.where(User.disabled.is_(True))
    elif show == "active":
        query = query.where(User.last_seen_at >= _now() - timedelta(hours=24))
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    order = {"created": User.created_at.desc(), "email": User.email.asc(),
             "last_seen": User.last_seen_at.desc().nulls_last()}[sort]
    users = db.scalars(query.order_by(order, User.id).offset(offset).limit(limit)).all()
    usage = limits.usage_counts(db, [u.id for u in users]) if users else {}
    return {"total": total, "items": [_user_json(u, usage[u.id]) for u in users],
            "defaults": {k: v for k, v in appsettings.get_all().items() if k in appsettings.LIMIT_KEYS}}


@router.post("/users", status_code=status.HTTP_201_CREATED)
def create_user(body: UserCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "There is already an account with this email.")
    password = body.password or _temp_password()
    user = User(email=email, password_hash=hash_password(password), role=body.role)
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "There is already an account with this email.") from None
    audit(db, admin, "user.create", email, role=body.role)
    db.commit()
    return {"user": _user_json(user, limits.empty_usage()),
            "password": None if body.password else password}


@router.patch("/users/{user_id}")
def patch_user(user_id: uuid.UUID, body: UserPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = _user_or_404(db, user_id)
    changes = {}
    for key in body.model_fields_set:
        value = getattr(body, key)
        if key in ("role", "disabled") and value is None:
            continue
        if getattr(u, key) != value:
            changes[key] = value
    losing_admin = (u.is_admin and not u.disabled) and (changes.get("role") == "user" or changes.get("disabled") is True)
    if losing_admin and u.id == admin.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't turn off or remove admin from your own account.")
    if losing_admin and _active_admins(db) <= 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Forge needs at least one admin. Make someone else admin first.")
    for k, v in changes.items():
        setattr(u, k, v)
    if changes.get("disabled") is True:
        _sign_out_everywhere(db, u.id)
    if changes:
        audit(db, admin, "user.update", u.email, changes=changes)
        db.commit()
    usage = limits.usage_counts(db, [u.id])[u.id]
    return _user_json(u, usage)


def give_temp_password(db: Session, admin: User, u: User, via: str = "users") -> str:
    """New temporary password: signs them out everywhere, the app asks for a new password at their next
    sign-in, and any open "forgot password" request from them is marked done. Callers commit."""
    password = _temp_password()
    u.password_hash = hash_password(password)
    u.must_change_password = True
    _sign_out_everywhere(db, u.id)
    db.execute(update(PasswordRequest)
               .where(PasswordRequest.status == "open",
                      (PasswordRequest.user_id == u.id) | (PasswordRequest.email == u.email.lower()))
               .values(status="done", handled_at=_now(), handled_by=admin.email)
               .execution_options(synchronize_session=False))
    audit(db, admin, "user.reset_password", u.email, via=via)
    return password


_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_MONTH = re.compile(r"^\d{4}-\d{2}$")


def _usage_period(period: str, days: int, date: str | None, month: str | None, now: datetime) -> dict:
    """The time the user page shows (UTC): a day (by hour), a month or the last N days (by day)."""
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    try:
        if period == "day":
            d = datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=timezone.utc) if date and _DATE.match(date) else today
            d = min(d, today)
            return {"kind": "day", "start": d, "end": d + timedelta(days=1), "unit": "hour",
                    "date": d.date().isoformat(), "current": d == today}
        if period == "month":
            first_now = today.replace(day=1)
            m = datetime.strptime(month, "%Y-%m").replace(tzinfo=timezone.utc) if month and _MONTH.match(month) else first_now
            m = min(m, first_now)
            nxt = (m + timedelta(days=32)).replace(day=1)
            return {"kind": "month", "start": m, "end": min(nxt, today + timedelta(days=1)), "unit": "day",
                    "month": m.strftime("%Y-%m"), "current": m == first_now}
    except ValueError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Use a date like 2026-12-11 or a month like 2026-12.")
    return {"kind": "days", "start": today - timedelta(days=days - 1), "end": today + timedelta(days=1), "unit": "day",
            "days": days, "current": True}


def usage_report(db: Session, where, per: dict) -> dict:
    """Use matching `where` in a period (see _usage_period): Forge Cloud prompts, tokens and estimated cost by hour
    or day, the Forge Cloud models used, answers with people's own keys (no cost to the admin), and the same
    numbers for each person (the team page). Numbers only."""
    first, end, hourly = per["start"], per["end"], per["unit"] == "hour"
    price = pricing.prices()
    names = {m.litellm_model: m.label for m in registry.platform_models()}
    series = {}
    t = first
    while t < end:
        key = t.strftime("%Y-%m-%dT%H:00Z") if hourly else t.date().isoformat()
        b = {"t": key, "prompts": 0, "tokens_in": 0, "tokens_out": 0, "cost": 0.0, "own_answers": 0, "own_tokens": 0}
        if not hourly:
            b["date"] = key
        series[key] = b
        t += timedelta(hours=1) if hourly else timedelta(days=1)
    by_model: dict[str, dict] = {}
    own: dict[str, dict] = {}
    people: dict = {}
    rows = db.execute(select(Usage.created_at, Usage.mode, Usage.provider, Usage.model, Usage.tokens_in, Usage.tokens_out,
                             Usage.extra_part, Usage.user_id)
                      .where(where, Usage.created_at >= first, Usage.created_at < end,
                             Usage.mode.in_(("platform", "byok")))
                      .limit(200_000)).all()
    for at, mode, provider, model, t_in, t_out, extra, uid in rows:
        at = (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)
        b = series.get(at.strftime("%Y-%m-%dT%H:00Z") if hourly else at.date().isoformat())
        if b is None:
            continue
        t_in, t_out = int(t_in or 0), int(t_out or 0)
        who = people.setdefault(uid, {"prompts": 0, "tokens_in": 0, "tokens_out": 0, "cost": 0.0, "own_answers": 0, "own_tokens": 0})
        if mode == "platform":
            cost = price.cost(model, t_in, t_out)
            for x in (b, who):
                x["prompts"] += 0 if extra else 1   # later parts of a long document: no prompt
                x["tokens_in"] += t_in
                x["tokens_out"] += t_out
                x["cost"] += cost
            if model == "pending":      # an answer still running
                continue
            p_in, p_out = price.of(model)
            m = by_model.setdefault(model, {"model": model, "name": names.get(model) or model.split("/", 1)[-1],
                                            "prompts": 0, "tokens_in": 0, "tokens_out": 0, "cost": 0.0,
                                            "price_in": p_in, "price_out": p_out})
            m["prompts"] += 0 if extra else 1
            m["tokens_in"] += t_in
            m["tokens_out"] += t_out
            m["cost"] += cost
        else:
            for x in (b, who):
                x["own_answers"] += 1
                x["own_tokens"] += t_in + t_out
            provider_info = registry.get_provider(provider)
            o = own.setdefault(provider, {"provider": provider, "name": provider_info.name if provider_info else provider,
                                          "answers": 0, "tokens": 0})
            o["answers"] += 1
            o["tokens"] += t_in + t_out
    buckets = list(series.values())
    for x in buckets + list(by_model.values()) + list(people.values()):
        x["cost"] = round(x["cost"], 6)
    totals = {k: sum(b[k] for b in buckets) for k in ("prompts", "tokens_in", "tokens_out", "own_answers", "own_tokens")}
    totals["cost"] = round(sum(b["cost"] for b in buckets), 6)
    return {"buckets": buckets, "totals": totals, "people": people,
            "models": sorted(by_model.values(), key=lambda m: (-m["cost"], -m["prompts"])),
            "own_keys": sorted(own.values(), key=lambda o: -o["answers"])}


def period_json(per: dict, now: datetime) -> dict:
    first, end = per["start"], per["end"]
    out = {k: v for k, v in per.items() if k not in ("start", "end")}
    out.update({"start": first.date().isoformat(), "end": (end - timedelta(seconds=1)).date().isoformat(),
                "today": now.date().isoformat(), "this_month": now.strftime("%Y-%m")})
    return out


@router.get("/users/{user_id}/usage")
def user_usage(user_id: uuid.UUID, days: int = Query(default=30, ge=7, le=90),
               period: Literal["days", "day", "month"] = "days", date: str | None = Query(default=None, max_length=10),
               month: str | None = Query(default=None, max_length=7), db: Session = Depends(get_db)):
    """One person's use for the user page, for a day (by hour, UTC), a month or the last N days (by day):
    Forge Cloud prompts, tokens and estimated cost, which Forge Cloud models they used, and answers from their
    own keys (no cost to the admin)."""
    u = _user_or_404(db, user_id)
    now = _now()
    per = _usage_period(period, days, date, month, now)
    rep = usage_report(db, Usage.user_id == u.id, per)
    a = appsettings.get_all()
    return {"user": _user_json(u, limits.usage_counts(db, [u.id])[u.id]),
            "limits": appsettings.effective_limits(u),
            "defaults": {k: a[k] for k in appsettings.LIMIT_KEYS},
            "price_default": {"in": a["price_in"], "out": a["price_out"]},
            "period": period_json(per, now),
            "buckets": rep["buckets"],
            "totals": rep["totals"],
            "days": [] if per["unit"] == "hour" else rep["buckets"],
            "models": rep["models"],
            "own_keys": rep["own_keys"]}


@router.post("/users/{user_id}/reset-password")
def reset_password(user_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = _user_or_404(db, user_id)
    if u.id == admin.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Change your own password under Account.")
    password = give_temp_password(db, admin, u)
    db.commit()
    return {"password": password, "email": u.email}


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = _user_or_404(db, user_id)
    if u.id == admin.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't delete your own account.")
    if u.is_admin and not u.disabled and _active_admins(db) <= 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Forge needs at least one admin.")
    email = u.email
    db.delete(u)   # chats, projects, runs, keys and usage go with it (ON DELETE CASCADE)
    audit(db, admin, "user.delete", email)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- audit log
@router.get("/audit")
def audit_log(offset: int = Query(default=0, ge=0), limit: int = Query(default=100, ge=1, le=500),
              db: Session = Depends(get_db)):
    total = db.scalar(select(func.count()).select_from(AuditEntry)) or 0
    rows = db.scalars(select(AuditEntry).order_by(AuditEntry.created_at.desc()).offset(offset).limit(limit)).all()
    return {"total": total, "items": [{"id": str(r.id), "actor": r.actor_email, "action": r.action, "target": r.target,
                                       "detail": r.detail or {}, "created_at": _iso(r.created_at)} for r in rows]}
