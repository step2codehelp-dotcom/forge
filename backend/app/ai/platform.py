"""Forge Cloud models the admin set up in the console: a provider key (encrypted) plus the models chosen from it.

A provider can have more keys (platform_extra_keys): every model of that provider then runs on each of them,
and Forge Cloud spreads requests across the keys (see routers/ai.py).

When the admin has turned on at least one usable model here, Forge Cloud uses only these. Until then it
uses PLATFORM_MODELS and the key settings from the server's environment (registry.env_platform_models).
"""
import logging
import threading
import time

from sqlalchemy import select

from ..db import SessionLocal
from ..models import PlatformExtraKey, PlatformKey, PlatformModelRow
from . import registry
from .secrets import KeyStoreUnavailable, decrypt

log = logging.getLogger("forge.ai")

NO_KEY = "forge-no-key"   # sent when a self-hosted server needs no key, so LiteLLM never falls back to server env keys
CACHE_SECONDS = 15.0

_lock = threading.Lock()
_cache: tuple[float, list[registry.PlatformModel]] | None = None


def model_id(provider_id: str, model: str) -> str:
    """The id the model menu sends back for an admin-chosen model."""
    return f"{provider_id}:{model}"


SELF_HOSTED = {"vllm", "openai_compatible"}


def key_kwargs(provider: registry.Provider, values: dict[str, str]) -> dict[str, str]:
    """A saved key's settings as LiteLLM arguments."""
    kwargs = {f.name: values[f.name] for f in provider.fields if values.get(f.name)}
    if any(f.name == "api_key" for f in provider.fields) and not kwargs.get("api_key"):
        kwargs["api_key"] = NO_KEY
    return kwargs


def build(provider: registry.Provider, values: dict[str, str], model: str, label: str = "",
          max_output: int | None = None, more: list[dict[str, str]] = (), rpm: int | None = None,
          rpd: int | None = None) -> registry.PlatformModel:
    known = registry.find_model(provider, model)
    return registry.PlatformModel(
        litellm_model=f"{provider.litellm}/{model}",
        max_output=max_output or (known.max_output if known else None),
        extra=key_kwargs(provider, values),
        id=model_id(provider.id, model),
        name=label or (known.name if known and known.name else model),
        provider_id=provider.id,
        # People see this next to the model; a URL-based server reads better as "Self-hosted".
        provider_name="Self-hosted" if provider.id in SELF_HOSTED else provider.name,
        pool=tuple(key_kwargs(provider, v) for v in more),
        rpm=rpm or None, rpd=rpd or None,
    )


def _read(ciphertext: str, provider: str) -> dict | None:
    try:
        return decrypt(ciphertext)
    except KeyStoreUnavailable:
        log.error("A Forge Cloud key for %s can't be read (ENCRYPTION_KEY changed?); it is skipped.", provider)
        return None


def _load() -> list[registry.PlatformModel]:
    out: list[registry.PlatformModel] = []
    with SessionLocal() as db:
        keys = {k.provider: k for k in db.scalars(select(PlatformKey))}
        more_keys: dict[str, list[PlatformExtraKey]] = {}
        for k in db.scalars(select(PlatformExtraKey).order_by(PlatformExtraKey.created_at)):
            more_keys.setdefault(k.provider, []).append(k)
        rows = db.scalars(select(PlatformModelRow).where(PlatformModelRow.enabled.is_(True))
                          .order_by(PlatformModelRow.position, PlatformModelRow.created_at)).all()
    values_by_provider: dict[str, list[dict]] = {}
    for row in rows:
        provider = registry.get_provider(row.provider)
        key = keys.get(row.provider)
        if provider is None or key is None:
            continue
        if row.provider not in values_by_provider:
            read = [_read(k.ciphertext, row.provider) for k in [key, *more_keys.get(row.provider, [])]]
            values_by_provider[row.provider] = [v for v in read if v is not None]
        values = values_by_provider[row.provider]
        if not values:
            continue
        out.append(build(provider, values[0], row.model, row.label, row.max_output, values[1:], row.rpm, row.rpd))
    return out


def admin_models() -> list[registry.PlatformModel]:
    global _cache
    now = time.monotonic()
    cached = _cache
    if cached and now - cached[0] < CACHE_SECONDS:
        return list(cached[1])
    with _lock:
        models = _load()
        _cache = (time.monotonic(), models)
    return list(models)


def clear_cache() -> None:
    global _cache
    _cache = None
