"""Estimated Forge Cloud cost in US dollars: tokens times the admin's price per million tokens.

Each Forge Cloud model can have its own price; models without one (and models from PLATFORM_MODELS)
use the default price in the admin's settings. It is an estimate the admin sets, not the provider's bill.
"""
import threading
import time

from sqlalchemy import select

from .. import appsettings
from ..db import SessionLocal
from ..models import PlatformModelRow
from . import registry

CACHE_SECONDS = 10.0
_lock = threading.Lock()
_cache: tuple[float, "Prices"] | None = None


class Prices:
    """Prices per LiteLLM model name (what the usage table records), with the default for the rest."""

    def __init__(self, default: tuple[float, float], per_model: dict[str, tuple[float, float]]):
        self.default = default
        self.per_model = per_model

    def of(self, model: str) -> tuple[float, float]:
        if model in ("mock", "pending", "?"):
            return (0.0, 0.0)
        return self.per_model.get(model, self.default)

    def cost(self, model: str, tokens_in: int, tokens_out: int) -> float:
        p_in, p_out = self.of(model)
        return (tokens_in * p_in + tokens_out * p_out) / 1_000_000


def litellm_name(provider_id: str, model: str) -> str:
    provider = registry.get_provider(provider_id)
    return f"{provider.litellm}/{model}" if provider else model


def prices() -> Prices:
    global _cache
    now = time.monotonic()
    cached = _cache
    if cached and now - cached[0] < CACHE_SECONDS:
        return cached[1]
    a = appsettings.get_all()
    default = (float(a["price_in"] or 0), float(a["price_out"] or 0))
    per_model = {}
    with SessionLocal() as db:
        for row in db.scalars(select(PlatformModelRow)):
            if row.price_in is None and row.price_out is None:
                continue
            per_model[litellm_name(row.provider, row.model)] = (
                default[0] if row.price_in is None else float(row.price_in),
                default[1] if row.price_out is None else float(row.price_out))
    out = Prices(default, per_model)
    with _lock:
        _cache = (now, out)
    return out


def clear_cache() -> None:
    global _cache
    _cache = None
