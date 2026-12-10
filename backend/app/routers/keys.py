"""Users' own provider keys ("My key"). Stored encrypted; only the last 4 characters ever leave the server."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import appsettings
from ..ai import registry
from ..ai.secrets import KeyStoreUnavailable, UnsafeUrl, check_base_url, decrypt, encrypt, last4
from ..db import get_db
from ..deps import get_current_user
from ..models import ApiKey, User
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
