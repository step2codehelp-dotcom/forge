"""Users' own provider keys ("My key"). Stored encrypted; only the last 4 characters ever leave the server.

A saved key can also list the provider's chat models and be tested, both with the person's own key."""
import asyncio
import dataclasses
import hashlib
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .. import appsettings
from ..ai import catalog, gateway, registry
from ..ai.errors import GatewayError
from ..ratelimit import SlidingWindow
from ..ai.secrets import KeyStoreUnavailable, UnsafeUrl, check_base_url, decrypt, encrypt, last4
from ..db import get_db
from ..deps import get_current_user
from ..models import ApiKey, Usage, User
from ..schemas import KeyIn, KeyOut

router = APIRouter(prefix="/api/keys", tags=["keys"])

MAX_VALUE = 4096


def provider_or_404(provider_id: str) -> registry.Provider:
    provider = registry.get_provider(provider_id)
    if provider is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Forge doesn't offer that provider.")
    return provider


def clean_values(provider: registry.Provider, sent: dict[str, str], old_ciphertext: str | None) -> dict[str, str]:
    """Check a key form (users' keys and the admin's Forge Cloud keys). An empty secret field keeps the saved one."""
    known = {f.name: f for f in provider.fields}
    unknown = set(sent) - set(known)
    if unknown:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Unknown field: {sorted(unknown)[0]}")
    try:
        old = decrypt(old_ciphertext) if old_ciphertext else {}
    except KeyStoreUnavailable:
        old = {}
    values: dict[str, str] = {}
    for name, f in known.items():
        v = (sent.get(name) or "").strip()
        if len(v) > MAX_VALUE:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{f.label} is too long.")
        if not v and f.secret and old.get(name):
            v = old[name]                      # empty secret field = keep the saved one
        if not v:
            if f.required:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Enter the {f.label}.")
            continue
        if f.url:
            try:
                v = check_base_url(v)
            except UnsafeUrl as e:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from None
        values[name] = v
    return values


def secret_of(provider: registry.Provider, values: dict[str, str]) -> str:
    return next((values[f.name] for f in provider.fields if f.secret and values.get(f.name)), "")


def public_values(provider: registry.Provider, values: dict[str, str]) -> dict[str, str]:
    return _public(provider, values)


def _public(provider: registry.Provider, values: dict[str, str]) -> dict[str, str]:
    return {f.name: values[f.name] for f in provider.fields if not f.secret and values.get(f.name)}


def _out(row: ApiKey) -> KeyOut:
    provider = registry.get_provider(row.provider)
    try:
        values = decrypt(row.ciphertext) if provider else {}
    except KeyStoreUnavailable:
        values = {}
    return KeyOut(provider=row.provider, last4=row.last4, created_at=row.created_at,
                  values=_public(provider, values) if provider else {})


@router.get("", response_model=list[KeyOut])
def list_keys(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(ApiKey).where(ApiKey.user_id == user.id).order_by(ApiKey.provider)).all()
    return [_out(r) for r in rows if registry.get_provider(r.provider)]


# ---------------------------------------------------------------- how much each key was used
BALANCE_TTL = 60                                            # a provider's balance is asked at most once a minute,
BALANCE_TTL_FRESH = 10                                      # or every 10 seconds right after an answer
_balances: dict[tuple, tuple[float, dict | None, str]] = {}


async def _balance(user: User, provider: registry.Provider, row: ApiKey, fresh: bool) -> tuple[dict | None, str]:
    cache_key = (user.id, provider.id, hashlib.sha256(row.ciphertext.encode()).hexdigest()[:16])
    hit = _balances.get(cache_key)
    if hit and time.monotonic() - hit[0] < (BALANCE_TTL_FRESH if fresh else BALANCE_TTL):
        return hit[1], hit[2]
    try:
        out, err = await catalog.balance(provider, decrypt(row.ciphertext)), ""
    except catalog.ListError as e:
        out, err = None, str(e)
    except KeyStoreUnavailable:
        out, err = None, "Keys can't be read on this server right now."
    if len(_balances) > 2000:
        _balances.clear()
    _balances[cache_key] = (time.monotonic(), out, err)
    return out, err


@router.get("/usage")
async def key_usage(fresh: bool = False, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """For each saved key: answers and tokens that went through Forge today and this month (UTC), and what
    the provider says is left, for the providers that tell a normal key (OpenRouter, DeepSeek)."""
    rows = [r for r in db.scalars(select(ApiKey).where(ApiKey.user_id == user.id)) if registry.get_provider(r.provider)]
    now = datetime.now(timezone.utc)
    day = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month = day.replace(day=1)

    def counted(since: datetime) -> dict[str, dict]:
        q = (select(Usage.provider, func.count(), func.coalesce(func.sum(Usage.tokens_in + Usage.tokens_out), 0))
             .where(Usage.user_id == user.id, Usage.mode == "byok", Usage.created_at >= since).group_by(Usage.provider))
        return {p: {"requests": int(n), "tokens": int(t)} for p, n, t in db.execute(q)}

    today, this_month = counted(day), counted(month)
    balances = await asyncio.gather(*(_balance(user, registry.get_provider(r.provider), r, fresh) for r in rows))
    zero = {"requests": 0, "tokens": 0}
    return {"providers": {r.provider: {"today": today.get(r.provider, zero), "month": this_month.get(r.provider, zero),
                                       "balance": b, "balance_error": err}
                          for r, (b, err) in zip(rows, balances)}}


@router.put("/{provider_id}", response_model=KeyOut)
def save_key(provider_id: str, body: KeyIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not appsettings.get("allow_byok"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your admin turned off personal keys here.")
    provider = provider_or_404(provider_id)
    row = db.get(ApiKey, (user.id, provider_id))
    values = clean_values(provider, body.values, row.ciphertext if row else None)
    secret = secret_of(provider, values)
    try:
        ciphertext = encrypt(values)
    except KeyStoreUnavailable as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from None
    if row is None:
        row = ApiKey(user_id=user.id, provider=provider_id, ciphertext=ciphertext, last4=last4(secret) if secret else "",
                     created_at=datetime.now(timezone.utc))
        db.add(row)
    else:
        row.ciphertext, row.last4, row.created_at = ciphertext, last4(secret) if secret else "", datetime.now(timezone.utc)
    db.commit()
    return KeyOut(provider=provider_id, last4=row.last4, created_at=row.created_at, values=_public(provider, values))


@router.delete("/{provider_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_key(provider_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(delete(ApiKey).where(ApiKey.user_id == user.id, ApiKey.provider == provider_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- model list and test, with the person's own key
lookups = SlidingWindow(limit=20, window_seconds=60)       # provider calls per person (lists come from the cache)
LIST_TTL = 600                                              # a provider's model list is kept 10 minutes
_lists: dict[tuple, tuple[float, catalog.Listed]] = {}


def _saved_key(db: Session, user: User, provider_id: str) -> tuple[registry.Provider, ApiKey, dict]:
    provider = provider_or_404(provider_id)
    row = db.get(ApiKey, (user.id, provider_id))
    if row is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Save your {provider.name} key first.")
    try:
        return provider, row, decrypt(row.ciphertext)
    except KeyStoreUnavailable as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from None


def _use_lookup(user: User) -> None:
    if lookups.blocked(str(user.id)):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many checks in a minute. Try again shortly.")
    lookups.hit(str(user.id))


async def _list(user: User, provider: registry.Provider, row: ApiKey, values: dict, fresh: bool = False) -> catalog.Listed:
    """The provider's chat models for this key: from the cache, or asked again (a new key is a new cache entry)."""
    cache_key = (user.id, provider.id, hashlib.sha256(row.ciphertext.encode()).hexdigest()[:16])
    hit = _lists.get(cache_key)
    if hit and not fresh and time.monotonic() - hit[0] < LIST_TTL:
        return hit[1]
    _use_lookup(user)
    listed = await catalog.list_models(provider, values)          # raises catalog.ListError
    if len(_lists) > 2000:
        _lists.clear()
    _lists[cache_key] = (time.monotonic(), listed)
    return listed


@router.get("/{provider_id}/models")
async def key_models(provider_id: str, fresh: bool = False, user: User = Depends(get_current_user),
                     db: Session = Depends(get_db)):
    """Every chat model the saved key can use, for the model picker in Models and keys."""
    provider, row, values = _saved_key(db, user, provider_id)
    suggested = [{"id": m.id, "name": m.name or m.id, "code": m.code} for m in provider.models]
    try:
        listed = await _list(user, provider, row, values, fresh)
    except catalog.ListError as e:
        return {"listed": False, "models": [], "message": str(e), "error": True, "suggested": suggested}
    return {"listed": listed.listed, "models": listed.models, "message": listed.message, "error": False,
            "suggested": suggested}


class KeyTest(BaseModel):
    model: str = Field(default="", max_length=200)


@router.post("/{provider_id}/test")
async def test_key(provider_id: str, body: KeyTest, user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    """Free check when the provider has a model list (and whether the chosen model is in it); otherwise a
    one-word answer from the chosen model."""
    provider, row, values = _saved_key(db, user, provider_id)
    model = body.model.strip()
    if catalog.can_list(provider, values):
        try:
            listed = await _list(user, provider, row, values, fresh=True)
        except catalog.ListError as e:
            return {"ok": False, "model_ok": None, "detail": str(e)}
        ids = {m["id"] for m in listed.models}
        detail = f"Key works · {len(ids)} chat model{'' if len(ids) == 1 else 's'} available"
        if model and listed.listed and model not in ids:
            return {"ok": True, "model_ok": False,
                    "detail": f"{detail}, but \u201c{model}\u201d isn't one of them. Pick a model from the list."}
        return {"ok": True, "model_ok": True if model else None, "detail": detail}
    if not model:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Enter a {provider.name} model to test the key with.")
    _use_lookup(user)
    from .ai import _byok_target      # the same target an answer uses
    try:
        target = dataclasses.replace(await _byok_target(user.id, provider.id, model), max_tokens=5)
        async for _kind, _data in gateway.stream_target(target, [{"role": "user", "content": "Reply with the word OK."}]):
            pass
    except GatewayError as e:
        return {"ok": False, "model_ok": False if e.code == "model_not_found" else None, "detail": e.message}
    return {"ok": True, "model_ok": True, "detail": f"Key works · {model} answered"}
