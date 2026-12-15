"""Settings the admin changes in the console at run time: sign-up, access, limits and maintenance.

Stored one row per setting in `app_settings`; anything not saved yet falls back to a default from the
server's environment. Read often (every AI request), so the values are cached for a few seconds and
the cache is cleared whenever the admin saves.
"""
import threading
import time
from datetime import datetime, timezone

from sqlalchemy import select

from .config import get_settings
from .db import SessionLocal
from .models import AppSetting

LIMIT_KEYS = ("limit_prompts_day", "limit_tokens_day", "limit_tokens_month", "limit_streams", "limit_cost_day")
NULLABLE_KEYS = LIMIT_KEYS + ("budget_month", "alert_cost_day", "code_model")   # null = no limit / no alert / none
CACHE_SECONDS = 10.0

_lock = threading.Lock()
_cache: tuple[float, dict] | None = None


def defaults() -> dict:
    s = get_settings()
    return {
        "signup": s.signup_mode if s.signup_mode in ("open", "invite") else "open",
        "allow_byok": True,             # users may use their own provider keys ("My key")
        "allow_local": True,            # show local models (Ollama); the browser calls them, so this only hides them
        "test_model": bool(s.mock_ai),  # offer the "Forge test model"; MOCK_AI is only the starting value
        "maintenance": False,
        "maintenance_message": "",
        # Forge Cloud defaults for everyone. None = no limit.
        "limit_prompts_day": s.daily_quota,
        "limit_tokens_day": None,
        "limit_tokens_month": None,
        "limit_streams": s.max_streams_per_user,
        "limit_cost_day": None,         # estimated US dollars a day; Forge Cloud stops for the person at it
        # The budget for everyone together (app/budget.py): estimated US dollars a month. Alerts by email at 80%;
        # Forge Cloud pauses for everyone at 97% until the 1st (UTC). None = no budget.
        "budget_month": None,
        "alert_cost_day": None,         # email when one day's Forge Cloud cost (everyone) passes this many dollars
        "alert_state": None,            # which alerts were sent: {"day", "warn", "paused"}; set by app/budget.py
        # The estimated price of Forge Cloud models without their own price, in US dollars per million tokens.
        "price_in": 0.5,
        "price_out": 1.5,
        # Guardrails page (app/ai/guardrails.py reads it, with defaults for anything missing). None = never set: off.
        "guardrails": None,
        "allow_share": True,            # people may give others view-only access to a chat or project
        "allow_mcp": True,              # people may connect online MCP servers (Agent mode's tools)
        # The Forge Cloud model Code mode tries first ("provider:model", as the model menu sends it). None = the primary.
        # Agent mode keeps the primary; the other models stay fallbacks in their order.
        "code_model": None,
        # Auto-delete (app/autodelete.py): chats and projects nobody changed for this many days, once a day.
        "auto_delete": False,
        "auto_delete_days": 90,
        "auto_delete_state": None,      # the last run: {"at", "chats", "projects"}
    }


def get_all() -> dict:
    global _cache
    now = time.monotonic()
    cached = _cache
    if cached and now - cached[0] < CACHE_SECONDS:
        return dict(cached[1])
    values = defaults()
    with SessionLocal() as db:
        for row in db.scalars(select(AppSetting)):
            if row.key in values:
                values[row.key] = row.value
    _cache = (now, values)
    return dict(values)


def get(key: str):
    return get_all()[key]


def save(changes: dict) -> dict:
    """Save some settings. Unknown keys are ignored. Returns all settings afterwards."""
    known = defaults()
    with _lock, SessionLocal() as db:
        for key, value in changes.items():
            if key not in known:
                continue
            row = db.get(AppSetting, key)
            if row is None:
                db.add(AppSetting(key=key, value=value, updated_at=datetime.now(timezone.utc)))
            else:
                row.value, row.updated_at = value, datetime.now(timezone.utc)
        db.commit()
    clear_cache()
    return get_all()


def clear_cache() -> None:
    global _cache
    _cache = None


def effective_limits(user) -> dict:
    """This person's Forge Cloud limits: their own where the admin set one, otherwise the default."""
    base = get_all()
    return {k: (getattr(user, k) if getattr(user, k, None) is not None else base[k]) for k in LIMIT_KEYS}
