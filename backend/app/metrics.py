"""Numbers for Grafana (Prometheus text at /api/metrics) and the admin console's Monitoring page.

Only counts and timings: never prompts, code, emails, keys, or anything per person.

Nothing here wakes the database. A scrape every minute only reads what is in memory, so Neon can
still sleep; the database size and user count are refreshed (at most every 15 minutes) right after a
request that used the database anyway.

The Monitoring page's charts come from a per-minute history kept in memory for 24 hours. It starts
again when the server restarts; Grafana keeps the long history.
"""
import base64
import ctypes
import hashlib
import hmac
import secrets
import sys
import threading
import time
from collections import deque

from . import __version__

STARTED = time.time()
BUCKETS = (0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0)   # request time, seconds
# Long by design, so left out of the request-time numbers.
LONG_ROUTES = {"/api/ai/stream", "/api/admin/database/backup"}
# Asked by monitors all the time: left out of the Monitoring page's traffic chart, and never mark the
# database as in use.
QUIET_ROUTES = {"/api/health", "/api/metrics"}
DB_REFRESH_S = 15 * 60
HISTORY_MINUTES = 24 * 60

_lock = threading.Lock()
_http: dict[tuple[str, str, str], int] = {}          # (method, route, "2xx") -> requests
_lat = {"buckets": [0] * len(BUCKETS), "sum": 0.0, "count": 0}
_ai: dict[tuple[str, str], int] = {}                 # (mode, outcome) -> answers
_tokens: dict[tuple[str, str], int] = {}             # (mode, "in"/"out") -> tokens (estimated when the provider gives none)
_counts = {"fallbacks": 0}
_errors: dict[str, int] = {}                         # "server" / "web" / "desktop" -> errors recorded
_db = {"size": None, "limit": None, "users": None, "at": 0.0, "busy": False}
_scrapes: deque[float] = deque(maxlen=1500)
_history: deque[dict] = deque(maxlen=HISTORY_MINUTES)
_minute = {"t": None, "requests": 0, "errors": 0, "ai_ok": 0, "ai_failed": 0, "durations": []}

# The scrape token: METRICS_TOKEN on the server, or one made in the admin console (only its SHA-256 is
# kept, in app_settings). None = not read from the database yet.
TOKEN_SETTING = "metrics_token_sha256"
_token = {"sha256": None, "tried": 0.0}


# ---------------------------------------------------------------- memory
def memory_mb() -> float | None:
    """This process's memory (resident set), in MB."""
    try:
        with open("/proc/self/status", encoding="ascii") as f:   # Linux (Render, Docker)
            for line in f:
                if line.startswith("VmRSS:"):
                    return round(int(line.split()[1]) / 1024, 1)
    except OSError:
        pass
    if sys.platform == "win32":   # local development on Windows
        try:
            from ctypes import wintypes

            class Counters(ctypes.Structure):
                _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD)] + [
                    (n, ctypes.c_size_t) for n in ("PeakWorkingSetSize", "WorkingSetSize", "QuotaPeakPagedPoolUsage",
                                                   "QuotaPagedPoolUsage", "QuotaPeakNonPagedPoolUsage",
                                                   "QuotaNonPagedPoolUsage", "PagefileUsage", "PeakPagefileUsage")]
            c = Counters()
            c.cb = ctypes.sizeof(Counters)
            k32, psapi = ctypes.windll.kernel32, ctypes.windll.psapi
            k32.GetCurrentProcess.restype = wintypes.HANDLE
            psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(Counters), wintypes.DWORD]
            if psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(c), c.cb):
                return round(c.WorkingSetSize / 1048576, 1)
        except Exception:  # noqa: BLE001 - memory is a nice-to-have
            return None
    return None


# ---------------------------------------------------------------- per-minute history
def _roll(now: float) -> None:
    """Close the current minute (and any quiet minutes since) into the history. Call with _lock held."""
    t = int(now // 60) * 60
    cur = _minute["t"]
    if cur == t:
        return
    if cur is not None:
        d = sorted(_minute["durations"])
        p95 = round(d[min(len(d) - 1, int(len(d) * 0.95))] * 1000) if d else None
        mem = memory_mb()
        _history.append({"t": cur, "requests": _minute["requests"], "errors": _minute["errors"], "p95_ms": p95,
                         "ai_ok": _minute["ai_ok"], "ai_failed": _minute["ai_failed"], "memory_mb": mem})
        gap = min((t - cur) // 60 - 1, HISTORY_MINUTES)
        for i in range(int(gap)):
            _history.append({"t": cur + 60 * (i + 1), "requests": 0, "errors": 0, "p95_ms": None,
                             "ai_ok": 0, "ai_failed": 0, "memory_mb": mem})
    _minute.update(t=t, requests=0, errors=0, ai_ok=0, ai_failed=0, durations=[])


# ---------------------------------------------------------------- recording
def observe_request(method: str, route: str | None, status: int, seconds: float) -> None:
    route = route or "unmatched"
    cls = f"{status // 100}xx"
    now = time.time()
    with _lock:
        key = (method, route, cls)
        _http[key] = _http.get(key, 0) + 1
        if route not in LONG_ROUTES:
            for i, b in enumerate(BUCKETS):
                if seconds <= b:
                    _lat["buckets"][i] += 1
            _lat["sum"] += seconds
            _lat["count"] += 1
        _roll(now)
        if route not in QUIET_ROUTES and method != "OPTIONS":
            _minute["requests"] += 1
            if status >= 500:
                _minute["errors"] += 1
            if route not in LONG_ROUTES and len(_minute["durations"]) < 2000:
                _minute["durations"].append(seconds)


def observe_answer(mode: str, outcome: str, usage: dict | None = None) -> None:
    """An AI answer ended: outcome is "ok", "stopped" (the person left) or an error code."""
    with _lock:
        key = (mode, outcome)
        _ai[key] = _ai.get(key, 0) + 1
        for kind in ("in", "out"):
            n = int((usage or {}).get(kind) or 0)
            if n:
                _tokens[(mode, kind)] = _tokens.get((mode, kind), 0) + n
        _roll(time.time())
        if outcome == "ok":
            _minute["ai_ok"] += 1
        elif outcome != "stopped":
            _minute["ai_failed"] += 1


def observe_fallback() -> None:
    with _lock:
        _counts["fallbacks"] += 1


def observe_error(source: str) -> None:
    with _lock:
        _errors[source] = _errors.get(source, 0) + 1


def used_database(route: str | None) -> None:
    """A request used the database, so it is awake: refresh the size and user count if they are old."""
    if not route or route in QUIET_ROUTES or route == "/api/errors":
        return
    with _lock:
        if _db["busy"] or time.time() - _db["at"] < DB_REFRESH_S:
            return
        _db["busy"] = True
    threading.Thread(target=_refresh_db, name="forge-metrics-db", daemon=True).start()


def _refresh_db() -> None:
    from sqlalchemy import func, select

    from . import dbusage
    from .db import engine
    from .models import User
    try:
        with engine.connect() as conn:
            size = dbusage.size_bytes(conn)
            users = conn.execute(select(func.count()).select_from(User)).scalar()
        with _lock:
            _db.update(size=size, limit=dbusage.limit_bytes(), users=users)
    except Exception:  # noqa: BLE001 - try again after the next database request
        pass
    finally:
        with _lock:
            _db.update(at=time.time(), busy=False)


def note_database_size(size: int | None) -> None:
    """The admin pages measure the size anyway: keep the newest value."""
    from . import dbusage
    if size is None:
        return
    with _lock:
        _db.update(size=size, limit=dbusage.limit_bytes())


# ---------------------------------------------------------------- the scrape token
def _sha(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def stored_token_hash() -> str | None:
    """The console's token hash; "" when there is none. Read from the database once, then kept."""
    if _token["sha256"] is None and time.time() - _token["tried"] > 600:
        _token["tried"] = time.time()
        try:
            from .db import SessionLocal
            from .models import AppSetting
            with SessionLocal() as db:
                row = db.get(AppSetting, TOKEN_SETTING)
                _token["sha256"] = (row.value if row and isinstance(row.value, str) else "") or ""
        except Exception:  # noqa: BLE001 - asked again in 10 minutes
            return None
    return _token["sha256"]


def set_token_hash(value: str) -> None:
    """A new or removed token starts the "last read by Grafana" record again, so the console only says
    Connected once Grafana has read with the current token."""
    with _lock:
        if _token.get("sha256") is not None and _token["sha256"] != value:
            _scrapes.clear()
        _token["sha256"] = value


def new_token() -> tuple[str, str]:
    """A new scrape token and its SHA-256 (the only part that is stored)."""
    token = "fm_" + secrets.token_urlsafe(32)
    return token, _sha(token)


def enabled(env_token: str) -> bool:
    return bool(env_token.strip()) or bool(stored_token_hash())


def token_ok(header: str | None, env_token: str) -> bool:
    """Accepts "Bearer <token>", or Basic auth with the token as the password (any user name)."""
    if not header:
        return False
    scheme, _, value = header.partition(" ")
    token = ""
    if scheme.lower() == "bearer":
        token = value.strip()
    elif scheme.lower() == "basic":
        try:
            token = base64.b64decode(value.strip(), validate=True).decode("utf-8").partition(":")[2]
        except Exception:  # noqa: BLE001
            return False
    if not token:
        return False
    env_token = env_token.strip()
    if env_token and hmac.compare_digest(token.encode("utf-8"), env_token.encode("utf-8")):
        return True
    stored = stored_token_hash()
    return bool(stored) and hmac.compare_digest(_sha(token), stored)


def note_scrape() -> None:
    with _lock:
        _scrapes.append(time.time())


# ---------------------------------------------------------------- output
def _label(v: str) -> str:
    return str(v).replace("\\", "\\\\").replace("\n", "\\n").replace('"', '\\"')


def _labels(**kw) -> str:
    return "{" + ",".join(f'{k}="{_label(v)}"' for k, v in kw.items()) + "}"


def _num(v) -> str:
    if isinstance(v, float):
        return repr(v) if v == v else "NaN"
    return str(v)


def render(live: dict) -> str:
    """Prometheus text format (version 0.0.4). `live` holds gauges read at scrape time."""
    out: list[str] = []

    def metric(name, kind, help_, samples):
        out.append(f"# HELP {name} {help_}")
        out.append(f"# TYPE {name} {kind}")
        for labels, value in samples:
            out.append(f"{name}{labels} {_num(value)}")

    with _lock:
        http = sorted(_http.items())
        lat = {"buckets": list(_lat["buckets"]), "sum": _lat["sum"], "count": _lat["count"]}
        ai = sorted(_ai.items())
        tokens = sorted(_tokens.items())
        fallbacks = _counts["fallbacks"]
        errors = sorted(_errors.items())
        db = dict(_db)

    metric("forge_build_info", "gauge", "Forge API version (always 1).", [(_labels(version=__version__), 1)])
    metric("forge_process_start_time_seconds", "gauge", "When the server started, Unix time.", [("", round(STARTED, 3))])
    mem = memory_mb()
    if mem is not None:
        metric("forge_process_resident_memory_bytes", "gauge", "Server memory in use.", [("", int(mem * 1048576))])
    metric("forge_http_requests_total", "counter", "Requests by route and status class.",
           [(_labels(method=m, route=r, status=s), n) for (m, r, s), n in http])
    rows = [(_labels(le=_num(b)), lat["buckets"][i]) for i, b in enumerate(BUCKETS)]
    rows.append((_labels(le="+Inf"), lat["count"]))
    out.append("# HELP forge_http_request_duration_seconds Time to answer a request (not AI answers or backups).")
    out.append("# TYPE forge_http_request_duration_seconds histogram")
    for labels, value in rows:
        out.append(f"forge_http_request_duration_seconds_bucket{labels} {value}")
    out.append(f"forge_http_request_duration_seconds_sum {round(lat['sum'], 6)}")
    out.append(f"forge_http_request_duration_seconds_count {lat['count']}")
    metric("forge_ai_answers_total", "counter", "AI answers by mode and outcome (ok, stopped, or an error code).",
           [(_labels(mode=m, outcome=o), n) for (m, o), n in ai])
    metric("forge_ai_tokens_total", "counter", "AI tokens by mode, in (prompt) and out (answer).",
           [(_labels(mode=m, kind=k), n) for (m, k), n in tokens])
    metric("forge_ai_fallbacks_total", "counter", "Times Forge Cloud switched to the next model.", [("", fallbacks)])
    metric("forge_ai_answers_running", "gauge", "AI answers streaming now.", [("", live.get("answers_running", 0))])
    metric("forge_ai_queue_waiting", "gauge", "People waiting in the Forge Cloud queue.", [("", live.get("queue", 0))])
    metric("forge_errors_total", "counter", "Errors recorded in the admin console's error log, by source.",
           [(_labels(source=s), n) for s, n in errors])
    if db["size"] is not None:
        metric("forge_database_size_bytes", "gauge", "Database size (refreshed at most every 15 minutes).", [("", db["size"])])
    if db["limit"]:
        metric("forge_database_size_limit_bytes", "gauge", "The database plan's size limit.", [("", db["limit"])])
    if db["users"] is not None:
        metric("forge_users", "gauge", "Accounts (refreshed with the database size).", [("", db["users"])])
    return "\n".join(out) + "\n"


def snapshot() -> dict:
    """For the admin console's Monitoring page."""
    now = time.time()
    with _lock:
        _roll(now)
        history = list(_history)
        cur = dict(_minute)
        recent = [t for t in _scrapes if now - t < 86400]
        ai = dict(_ai)
        errors = dict(_errors)
        db = dict(_db)
    d = sorted(cur["durations"])
    history.append({"t": cur["t"], "requests": cur["requests"], "errors": cur["errors"],
                    "p95_ms": round(d[min(len(d) - 1, int(len(d) * 0.95))] * 1000) if d else None,
                    "ai_ok": cur["ai_ok"], "ai_failed": cur["ai_failed"], "memory_mb": memory_mb(), "partial": True})
    failed: dict[str, int] = {}
    for (_mode, outcome), n in ai.items():
        if outcome not in ("ok", "stopped"):
            failed[outcome] = failed.get(outcome, 0) + n
    return {
        "started_at": STARTED, "now": now, "history": history,
        "ai": {"ok": sum(n for (_m, o), n in ai.items() if o == "ok"),
               "stopped": sum(n for (_m, o), n in ai.items() if o == "stopped"), "failed": failed},
        "errors": errors,
        "scrapes": {"last": recent[-1] if recent else None, "count_24h": len(recent)},
        "database": {"size": db["size"], "limit": db["limit"], "users": db["users"],
                     "measured_at": db["at"] or None},
    }


def reset_for_tests() -> None:
    with _lock:
        _http.clear()
        _ai.clear()
        _tokens.clear()
        _errors.clear()
        _history.clear()
        _scrapes.clear()
        _counts["fallbacks"] = 0
        _lat.update(buckets=[0] * len(BUCKETS), sum=0.0, count=0)
        _minute.update(t=None, requests=0, errors=0, ai_ok=0, ai_failed=0, durations=[])
    _token.update(sha256=None, tried=0.0)
