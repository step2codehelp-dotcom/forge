"""Forge Cloud limits: a shared per-minute limit with a fair queue, per-user stream caps, resting model keys,
requests per model key, and each person's prompt and token allowance (set in the admin console).

One copy of the server keeps the queue, running answers and resting keys in memory (Render free runs one).
Several copies (Render instances behind its load balancer) keep them in the database instead, so every copy
sees the same: see shared.py and the shared_state setting. The daily quota is counted from the `usage`
table, so it survives restarts either way.
"""
import asyncio
import threading
import time
import uuid
from collections import deque
from contextlib import aclosing, asynccontextmanager, contextmanager, nullcontext
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, case, delete, func, select, update

from .. import appsettings
from ..config import get_settings
from ..db import SessionLocal
from ..models import Team, Usage, User
from . import pricing
from .errors import GatewayError, next_utc_midnight

DAY = 86400.0


def rest_until(code: str, resets_at: datetime | None, strikes: int, now: float) -> float:
    """When a model key that just failed may be tried again (Unix seconds).

    A key that fails again soon after it was let back in rests twice as long each time (1, 2, 4... minutes,
    at most 30), so a provider that is down does not cost every request a long wait for its timeout.
    """
    if resets_at is not None:
        t = resets_at.timestamp()
    else:
        base = {"quota_exceeded": 3600, "auth_failed": 600, "model_not_found": 600}.get(code)
        t = now + (base if base is not None else min(60 * 2 ** (max(strikes, 1) - 1), 1800))
    return min(max(t, now + 5), now + 24 * 3600)


def deploy_wait(use: tuple[int, int, float | None] | None, rpm: int | None, rpd: int | None, now: float) -> float:
    """Seconds until a model key may take another request under its limits (0 = now).

    `use` is (requests this minute, requests today, the oldest request this minute), from usage().
    """
    if use is None:
        return 0.0
    minute, day, first = use
    if rpd and day >= rpd:
        return max(1.0, (now - now % DAY + DAY) - now)          # the next UTC midnight
    if rpm and minute >= rpm:
        return max(0.5, (first or now) + 60.0 - now)
    return 0.0


class PlatformGate:
    """At most `rpm` Forge Cloud requests start in any 60 seconds. The rest wait in line, first come first served."""
    shared = False

    def __init__(self, rpm: int, window: float = 60.0):
        self.rpm = max(1, rpm)
        self.window = window
        self.starts: deque[float] = deque()
        self.line: list[object] = []

    def _prune(self, now: float) -> None:
        while self.starts and now - self.starts[0] >= self.window:
            self.starts.popleft()

    def _eta(self, pos: int, now: float, rpm: int) -> float:
        free = rpm - len(self.starts)
        need = pos + 1 - max(free, 0)          # slots that must free up before this place gets one
        if need <= 0:
            return 0.0
        rounds, idx = divmod(need - 1, rpm)
        base = self.starts[idx] if idx < len(self.starts) else now
        return max(0.0, base + self.window * (rounds + 1) - now)

    async def wait(self, max_wait: float = 120.0, poll: float = 1.0, rpm: int | None = None):
        """Async generator: yields (position, eta_seconds) while waiting in line; finishes once this request may start.

        `rpm` raises the limit for this request (more model keys = more requests a minute).
        Use it with contextlib.aclosing so leaving early (the user went away) frees the place in line.
        """
        cap = max(self.rpm, rpm or 0)
        ticket = object()
        self.line.append(ticket)
        began = time.monotonic()
        last = None
        try:
            while True:
                now = time.monotonic()
                self._prune(now)
                pos = self.line.index(ticket)
                if pos < cap - len(self.starts):
                    self.starts.append(now)
                    return
                eta = self._eta(pos, now, cap)
                if now - began >= max_wait or eta > max_wait:
                    raise GatewayError("rate_limited",
                                       "Forge Cloud is very busy right now. Try again in a few minutes, "
                                       "or switch to My key or Local.")
                report = (pos + 1, round(eta))
                if report != last:
                    last = report
                    yield report
                await asyncio.sleep(min(poll, eta + 0.005))   # wake right when the next slot frees
        finally:
            self.line.remove(ticket)

    async def acquire(self, max_wait: float = 120.0) -> None:
        async with aclosing(self.wait(max_wait)) as waiting:
            async for _ in waiting:
                pass

    def waiting(self) -> int:
        return len(self.line)


class StreamCounter:
    """How many answers each user is streaming right now."""
    shared = False

    def __init__(self):
        self.active: dict[uuid.UUID, int] = {}

    @contextmanager
    def hold(self, user_id: uuid.UUID, limit: int):
        if self.active.get(user_id, 0) >= limit:
            raise GatewayError("rate_limited", f"You already have {limit} answers running. Wait for one to finish.")
        self.active[user_id] = self.active.get(user_id, 0) + 1
        try:
            yield
        finally:
            self.active[user_id] -= 1
            if not self.active[user_id]:
                del self.active[user_id]

    def running(self) -> int:
        return sum(self.active.values())

    def clear(self) -> None:
        self.active.clear()


class Cooldowns:
    """Forge Cloud model keys that recently failed are skipped until their reset time (see rest_until).

    Keys are deployments (a model with one of its provider keys, registry.Deployment.key), so one key that is
    out of quota doesn't stop the model's other keys. A good answer clears the key's count of failures.
    """
    shared = False

    def __init__(self):
        self.until: dict[str, tuple[float, str]] = {}
        self.strikes: dict[str, tuple[int, float]] = {}   # key -> (failures in a row, when the last one was)

    def skip(self, key: str) -> bool:
        entry = self.until.get(key)
        if entry is None:
            return False
        if time.time() >= entry[0]:
            self.until.pop(key, None)
            return False
        return True

    def snapshot(self) -> dict[str, tuple[float, str]]:
        """Every key resting now: {key: (until, code)}."""
        now = time.time()
        return {k: v for k, v in list(self.until.items()) if v[0] > now}

    def cool(self, key: str, code: str, resets_at: datetime | None) -> None:
        now = time.time()
        n, last = self.strikes.get(key, (0, 0.0))
        n = n + 1 if now - last < 3600 else 1   # failures more than an hour apart start the count again
        self.strikes[key] = (n, now)
        self.until[key] = (rest_until(code, resets_at, n, now), code)

    def ok(self, key: str) -> None:
        """A good answer: the key starts again from one minute the next time it fails."""
        self.strikes.pop(key, None)

    def resting(self, key: str) -> tuple[datetime, str] | None:
        """Until when this key rests, and why (an error code), or None."""
        if not self.skip(key):
            return None
        t, code = self.until[key]
        return datetime.fromtimestamp(t, timezone.utc), code

    def soonest(self, keys: list[str]) -> tuple[datetime | None, str]:
        """When the first of these keys is usable again, and why they are resting."""
        snap = self.snapshot()
        entries = [snap[k] for k in keys if k in snap]
        if not entries:
            return None, "provider_down"
        t, code = min(entries)
        return datetime.fromtimestamp(t, timezone.utc), code

    def clear(self) -> None:
        self.until.clear()
        self.strikes.clear()


class Deploys:
    """Requests each model key started this minute and today (UTC), for its per-minute and per-day limits."""
    shared = False

    def __init__(self):
        self.starts: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _prune(self, key: str, now: float) -> deque[float]:
        q = self.starts.setdefault(key, deque())
        day = now - now % DAY
        while q and q[0] < day:
            q.popleft()
        return q

    def _usage(self, key: str, now: float) -> tuple[int, int, float | None] | None:
        q = self._prune(key, now)
        if not q:
            return None
        minute = [t for t in q if t > now - 60]
        return len(minute), len(q), (minute[0] if minute else None)

    def usage(self, keys: list[str]) -> dict[str, tuple[int, int, float | None]]:
        """{key: (this minute, today, oldest start this minute)}; keys with no requests today are left out."""
        now = time.time()
        with self._lock:
            out = {k: self._usage(k, now) for k in keys}
        return {k: v for k, v in out.items() if v is not None}

    def take(self, key: str, rpm: int | None, rpd: int | None) -> float:
        """Count a request for this key: 0 when it may go now, else the seconds until it may (nothing counted)."""
        now = time.time()
        with self._lock:
            wait = deploy_wait(self._usage(key, now), rpm, rpd, now) if (rpm or rpd) else 0.0
            if wait <= 0:
                self._prune(key, now).append(now)
                if len(self.starts) > 5000:   # keys that were removed: keep memory bounded
                    for k in [k for k, q in self.starts.items() if not q][:1000]:
                        del self.starts[k]
            return wait

    def clear(self) -> None:
        with self._lock:
            self.starts.clear()


settings = get_settings()


SHARED = settings.uses_shared_state
if SHARED:
    from . import shared as _shared
    gate = _shared.DbGate(settings.platform_rpm)
    streams = _shared.DbStreams()
    cooldowns = _shared.DbCooldowns()
    deploys = _shared.DbDeploys()
else:
    gate = PlatformGate(settings.platform_rpm)
    streams = StreamCounter()
    cooldowns = Cooldowns()
    deploys = Deploys()


async def off_loop(fn, *args):
    """Run a limits call: in a thread when it talks to the database, so the server keeps serving others."""
    if getattr(getattr(fn, "__self__", None), "shared", False):
        return await asyncio.to_thread(fn, *args)
    return fn(*args)


@asynccontextmanager
async def stream_slot(user_id: uuid.UUID, limit: int):
    """streams.hold for async code: with the database, counting doesn't hold up other requests."""
    holder = streams.hold(user_id, limit)
    if getattr(streams, "shared", False):
        await asyncio.to_thread(holder.__enter__)
        try:
            yield
        finally:
            await asyncio.to_thread(holder.__exit__, None, None, None)
    else:
        with holder:
            yield


def model_rest(keys: list[str]) -> tuple[datetime, str] | None:
    """A model rests when every one of its keys rests: until the first is back, and why."""
    if not keys:
        return None
    snap = cooldowns.snapshot()
    entries = [snap.get(k) for k in keys]
    if any(e is None for e in entries):
        return None
    t, code = min(entries)
    return datetime.fromtimestamp(t, timezone.utc), code


# ---------------------------------------------------------------- Forge Cloud allowance (Postgres counters)
def _day_start(now: datetime) -> datetime:
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


def _month_start(now: datetime) -> datetime:
    return _day_start(now).replace(day=1)


def next_month_start(now: datetime | None = None) -> datetime:
    m = _month_start(now or datetime.now(timezone.utc))
    return m.replace(year=m.year + 1, month=1) if m.month == 12 else m.replace(month=m.month + 1)


def empty_usage() -> dict:
    return {"prompts_day": 0, "tokens_day": 0, "tokens_month": 0, "cost_day": 0.0, "cost_month": 0.0}


def usage_counts(db, user_ids, now: datetime | None = None) -> dict:
    """Forge Cloud use per person: {user_id: {"prompts_day", "tokens_day", "tokens_month", "cost_day",
    "cost_month"}} in one query. Costs are estimates in US dollars from the admin's prices."""
    now = now or datetime.now(timezone.utc)
    day = _day_start(now)
    today = Usage.created_at >= day
    rows = db.execute(
        select(Usage.user_id, Usage.model,
               func.count(case((and_(today, Usage.extra_part.is_(False)), 1))),   # later parts of a document: no prompt
               func.coalesce(func.sum(case((today, Usage.tokens_in), else_=0)), 0),
               func.coalesce(func.sum(case((today, Usage.tokens_out), else_=0)), 0),
               func.coalesce(func.sum(Usage.tokens_in), 0),
               func.coalesce(func.sum(Usage.tokens_out), 0))
        .where(Usage.user_id.in_(list(user_ids)), Usage.mode == "platform", Usage.created_at >= _month_start(now))
        .group_by(Usage.user_id, Usage.model)).all()
    price = pricing.prices()
    out = {uid: empty_usage() for uid in user_ids}
    for uid, model, prompts, in_day, out_day, in_month, out_month in rows:
        u = out[uid]
        u["prompts_day"] += int(prompts)
        u["tokens_day"] += int(in_day) + int(out_day)
        u["tokens_month"] += int(in_month) + int(out_month)
        u["cost_day"] += price.cost(model, int(in_day), int(out_day))
        u["cost_month"] += price.cost(model, int(in_month), int(out_month))
    for u in out.values():
        u["cost_day"], u["cost_month"] = round(u["cost_day"], 6), round(u["cost_month"], 6)
    return out


def usage_by(db, column, keys, where=(), now: datetime | None = None) -> dict:
    """Forge Cloud use grouped by a column (a team, or a person within a team), like usage_counts:
    {key: {"prompts_day", "prompts_month", "tokens_day", "tokens_month", "cost_day", "cost_month"}}."""
    now = now or datetime.now(timezone.utc)
    keys = list(keys)
    out = {k: dict(empty_usage(), prompts_month=0) for k in keys}
    if not keys:
        return out
    today = Usage.created_at >= _day_start(now)
    first = Usage.extra_part.is_(False)
    rows = db.execute(
        select(column, Usage.model,
               func.count(case((and_(today, first), 1))),
               func.count(case((first, 1))),
               func.coalesce(func.sum(case((today, Usage.tokens_in), else_=0)), 0),
               func.coalesce(func.sum(case((today, Usage.tokens_out), else_=0)), 0),
               func.coalesce(func.sum(Usage.tokens_in), 0),
               func.coalesce(func.sum(Usage.tokens_out), 0))
        .where(column.in_(keys), Usage.mode == "platform", Usage.created_at >= _month_start(now), *where)
        .group_by(column, Usage.model)).all()
    price = pricing.prices()
    for key, model, p_day, p_month, in_day, out_day, in_month, out_month in rows:
        u = out[key]
        u["prompts_day"] += int(p_day)
        u["prompts_month"] += int(p_month)
        u["tokens_day"] += int(in_day) + int(out_day)
        u["tokens_month"] += int(in_month) + int(out_month)
        u["cost_day"] += price.cost(model, int(in_day), int(out_day))
        u["cost_month"] += price.cost(model, int(in_month), int(out_month))
    for u in out.values():
        u["cost_day"], u["cost_month"] = round(u["cost_day"], 6), round(u["cost_month"], 6)
    return out


def _left(limit, used):
    return None if limit is None else max(0, int(limit) - used)


# The daily cost limit: people are warned at 80% and Forge Cloud stops at 97%, leaving room for an answer
# that is already running (it can finish a little past the point where it started).
COST_WARN_AT = 0.80
COST_STOP_AT = 0.97


def _cost_left(limit, used):
    return None if limit is None else round(max(0.0, float(limit) - used), 6)


def _session(db=None):
    """The caller's session (kept open), or a new one."""
    return nullcontext(db) if db is not None else SessionLocal()


def quota_status(user_id: uuid.UUID, db=None) -> dict:
    """Prompts left today (limit/used/left keep their old meaning; None = no limit) plus token allowances."""
    now = datetime.now(timezone.utc)
    with _session(db) as db:
        user = db.get(User, user_id)
        lim = appsettings.effective_limits(user) if user else appsettings.effective_limits(object())
        used = usage_counts(db, [user_id], now)[user_id]
    return {
        "limit": lim["limit_prompts_day"], "used": used["prompts_day"],
        "left": _left(lim["limit_prompts_day"], used["prompts_day"]),
        "resets_at": next_utc_midnight(now).isoformat().replace("+00:00", "Z"),
        "tokens_day": {"limit": lim["limit_tokens_day"], "used": used["tokens_day"],
                       "left": _left(lim["limit_tokens_day"], used["tokens_day"])},
        "tokens_month": {"limit": lim["limit_tokens_month"], "used": used["tokens_month"],
                         "left": _left(lim["limit_tokens_month"], used["tokens_month"]),
                         "resets_at": next_month_start(now).isoformat().replace("+00:00", "Z")},
        # Estimated US dollars: the admin's prices times the tokens used.
        "cost_day": {"limit": lim["limit_cost_day"], "used": used["cost_day"],
                     "left": _cost_left(lim["limit_cost_day"], used["cost_day"]),
                     "warn_at": COST_WARN_AT, "stop_at": COST_STOP_AT},
        "cost_month": {"used": used["cost_month"]},
    }


def team_cost_status(team_id: uuid.UUID, db=None) -> dict | None:
    """Today's Forge Cloud cost on a team's shared work against its daily limit; None if the team has no limit."""
    with _session(db) as db:
        team = db.get(Team, team_id)
        if team is None or team.limit_cost_day is None:
            return None
        used = usage_by(db, Usage.team_id, [team_id])[team_id]["cost_day"]
        return {"name": team.name, "limit": float(team.limit_cost_day), "used": used,
                "left": _cost_left(team.limit_cost_day, used), "warn_at": COST_WARN_AT, "stop_at": COST_STOP_AT}


# All Forge Cloud use together, for the monthly budget: kept a few seconds so each answer doesn't add up the month.
TOTALS_SECONDS = 15.0
_totals: tuple[float, dict] | None = None


def clear_totals() -> None:
    global _totals
    _totals = None


def cost_totals(fresh: bool = False) -> dict:
    """Estimated Forge Cloud cost of everyone today and this month (UTC), in US dollars."""
    global _totals
    t = time.monotonic()
    kept = _totals
    if not fresh and kept and t - kept[0] < TOTALS_SECONDS:
        return dict(kept[1])
    now = datetime.now(timezone.utc)
    today = Usage.created_at >= _day_start(now)
    with SessionLocal() as db:
        rows = db.execute(
            select(Usage.model,
                   func.coalesce(func.sum(case((today, Usage.tokens_in), else_=0)), 0),
                   func.coalesce(func.sum(case((today, Usage.tokens_out), else_=0)), 0),
                   func.coalesce(func.sum(Usage.tokens_in), 0), func.coalesce(func.sum(Usage.tokens_out), 0))
            .where(Usage.mode == "platform", Usage.created_at >= _month_start(now)).group_by(Usage.model)).all()
    price = pricing.prices()
    day = month = 0.0
    for model, in_day, out_day, in_month, out_month in rows:
        day += price.cost(model, int(in_day), int(out_day))
        month += price.cost(model, int(in_month), int(out_month))
    out = {"day": round(day, 6), "month": round(month, 6), "day_key": now.date().isoformat(), "month_key": now.strftime("%Y-%m")}
    _totals = (t, out)
    return dict(out)


def budget_status(fresh: bool = False) -> dict:
    """The monthly budget for everyone: how much is used, and whether Forge Cloud is paused."""
    s = appsettings.get_all()
    tot, budget = cost_totals(fresh), s.get("budget_month")
    pct = (tot["month"] / float(budget) if budget else 1.0) if budget is not None else None
    return {"budget_month": budget, "alert_cost_day": s.get("alert_cost_day"), "used_month": tot["month"],
            "used_day": tot["day"], "pct": round(pct, 4) if pct is not None else None,
            "warn_at": COST_WARN_AT, "stop_at": COST_STOP_AT, "paused": pct is not None and pct >= COST_STOP_AT,
            "resets_at": next_month_start().isoformat().replace("+00:00", "Z")}


_quota_lock = threading.Lock()  # one server process: makes "check, then count" atomic


@contextmanager
def _person_lock(user_id: uuid.UUID):
    """Held while a prompt is checked and counted; gives the session to do it in (None: open your own).

    Several copies of the server: a database lock for the person, held by the session's transaction, so two
    copies can't both take the last prompt of the day. The checks run in that session, so holding the lock
    never waits for a second connection from the pool.
    """
    if SHARED:
        from .shared import user_locked
        with user_locked(user_id) as db:
            yield db
    else:
        with _quota_lock:
            yield None
KEEP_GOING = "Switch to My key or Local to keep going."


# One request can take several answers: Agent writes a long document in parts, and Code builds an app as a plan,
# steps, retries and fix rounds. Every answer carries the request's id (doc_id): the first answer counts as a
# prompt and the later ones don't (their tokens and cost still count, and the token and cost limits still stop
# them). The id only works for the person who started it, within a time window and for a number of answers;
# after that each answer counts.
GROUPS = {
    "agent": {"answers": 10, "window": timedelta(hours=1)},   # a long document: 8 parts at most
    "code": {"answers": 30, "window": timedelta(hours=3)},    # a build: the plan, up to 7 steps, retries and fixes
    "look": {"answers": 30, "window": timedelta(hours=3)},    # the art director's look at the build's screenshot
    "paper": {"answers": 40, "window": timedelta(hours=6)},   # a paper: outline, figures, sections, integrity fixes, 3 review rounds
}


def _later_part(user_id: uuid.UUID, doc_id: uuid.UUID, purpose: str | None, db=None) -> bool:
    rule = GROUPS.get(purpose or "agent", GROUPS["agent"])
    cutoff = datetime.now(timezone.utc) - rule["window"]
    with _session(db) as db:
        parts, started = db.execute(
            select(func.count(), func.count().filter(Usage.extra_part.is_(False), Usage.created_at >= cutoff))
            .where(Usage.user_id == user_id, Usage.doc_id == doc_id, Usage.mode == "platform")).one()
    return 0 < parts < rule["answers"] and started > 0


def reserve_prompt(user_id: uuid.UUID, doc_id: uuid.UUID | None = None, purpose: str | None = None,
                   team_id: uuid.UUID | None = None) -> uuid.UUID:
    """Count one Forge Cloud prompt now (so parallel requests can't slip past the limits).

    Token limits are checked before the answer starts; an answer already running may finish past them.
    With doc_id, a later answer of a long document or of a build doesn't count as a prompt (see GROUPS).
    """
    # Everyone's monthly budget: no need to hold the person's lock for it.
    if appsettings.get("budget_month") is not None and budget_status()["paused"]:
        raise GatewayError("quota_exceeded", "Forge Cloud has used this month's budget set by your Forge admin, so it's "
                           f"paused for everyone until the 1st (UTC). {KEEP_GOING}", next_month_start())
    appsettings.get_all(), pricing.prices()   # fresh in their caches, so the checks below need no other connection
    with _person_lock(user_id) as locked_db:
        extra = doc_id is not None and _later_part(user_id, doc_id, purpose, locked_db)
        q = quota_status(user_id, locked_db)
        if not extra and q["left"] is not None and q["left"] <= 0:
            raise GatewayError("quota_exceeded", f"You've used today's {q['limit']} Forge Cloud prompts. {KEEP_GOING}",
                               next_utc_midnight())
        if q["tokens_day"]["left"] is not None and q["tokens_day"]["left"] <= 0:
            raise GatewayError("quota_exceeded", f"You've used today's Forge Cloud token allowance. {KEEP_GOING}",
                               next_utc_midnight())
        cost = q["cost_day"]
        if cost["limit"] is not None and cost["used"] >= float(cost["limit"]) * COST_STOP_AT:
            raise GatewayError("quota_exceeded", f"You've used {round(cost['used'] / float(cost['limit']) * 100) if cost['limit'] else 100}% "
                               f"of today's Forge Cloud limit (${float(cost['limit']):.2f}), so Forge Cloud stops until "
                               f"tomorrow. {KEEP_GOING}", next_utc_midnight())
        if q["tokens_month"]["left"] is not None and q["tokens_month"]["left"] <= 0:
            raise GatewayError("quota_exceeded", f"You've used this month's Forge Cloud token allowance. {KEEP_GOING}",
                               next_month_start())
        team = team_cost_status(team_id, locked_db) if team_id else None
        if team and team["used"] >= team["limit"] * COST_STOP_AT:
            pct = round(team["used"] / team["limit"] * 100) if team["limit"] else 100
            raise GatewayError("quota_exceeded", f"The team \"{team['name']}\" has used {pct}% of today's Forge Cloud limit "
                               f"(${team['limit']:.2f}) for its shared work, so Forge Cloud stops on the team's chats and "
                               f"projects until tomorrow. Your own chats still work. {KEEP_GOING}", next_utc_midnight())
        row_id = uuid.uuid4()
        with _session(locked_db) as db:
            db.add(Usage(id=row_id, user_id=user_id, mode="platform", provider="pending", model="pending",
                         doc_id=doc_id, extra_part=extra, team_id=team_id))
            db.commit()   # with the lock's session: the count is saved and the lock let go together
    return row_id


def finish_usage(row_id: uuid.UUID | None, *, user_id: uuid.UUID, mode: str, provider: str, model: str,
                 tokens_in: int, tokens_out: int, team_id: uuid.UUID | None = None) -> None:
    with SessionLocal() as db:
        if row_id is not None:
            db.execute(update(Usage).where(Usage.id == row_id).values(
                provider=provider[:64], model=model[:128], tokens_in=tokens_in, tokens_out=tokens_out))
        else:
            db.add(Usage(user_id=user_id, mode=mode, provider=provider[:64], model=model[:128],
                         tokens_in=tokens_in, tokens_out=tokens_out, team_id=team_id))
        db.commit()


def release_prompt(row_id: uuid.UUID | None) -> None:
    """The request failed before any answer: don't count it against the quota."""
    if row_id is None:
        return
    with SessionLocal() as db:
        db.execute(delete(Usage).where(Usage.id == row_id))
        db.commit()
