"""Forge Cloud limits kept in the database, so every copy of the server sees the same ones.

Render can run forge-api as several copies behind its load balancer (a paid plan). Each request can then
land on any copy, so the queue, each person's running answers, resting model keys, the per-key request
counts and the sign-in limits can't live in one copy's memory. These classes keep them in the database,
with the same methods as the in-memory ones in limits.py (which a single copy uses: Render free, tests).

"Check, then count" happens while holding a Postgres advisory lock for the transaction, so two copies
can't both take the last place. Everything a check needs is read in that same transaction, so a check
never waits for a second database connection. SQLite has no such locks; a lock in this process does the
same there. If the database fails, a request goes ahead rather than everyone being stopped: the
provider's own limits still apply.
"""
import asyncio
import logging
import os
import random
import socket
import threading
import time
import uuid
from contextlib import contextmanager, nullcontext
from datetime import datetime, timezone

from sqlalchemy import delete, func, select, text, update
from sqlalchemy.exc import IntegrityError

from ..config import get_settings
from ..db import SessionLocal
from ..models import AiLine, AiRest, AiStart, AiStream, RateHit
from .errors import GatewayError

log = logging.getLogger("forge.ai")

# This copy of the server: Render names each instance; elsewhere the host and process.
INSTANCE = (os.environ.get("RENDER_INSTANCE_ID") or f"{socket.gethostname()}-{os.getpid()}")[:60] + "-" + uuid.uuid4().hex[:6]
TICKET_TTL = 15.0     # a queue place nobody checked on for this long is dropped (its server went away)
STREAM_TTL = 90.0     # an answer whose server stopped checking in for this long no longer counts
BEAT = 30.0           # how often this server checks in for its running answers
REST_CACHE_S = 2.0    # resting keys are read at most this often per copy (a copy that rests a key sees it at once)
DAY = 86400.0

_sqlite_lock = threading.Lock()   # SQLite: one "check, then count" at a time in this process
_warned: set[str] = set()


def _warn(what: str) -> None:
    if what not in _warned:   # once per kind: a database that is down shouldn't fill the log
        _warned.add(what)
        log.exception("shared limits: %s failed; letting requests through", what)


@contextmanager
def locked(name: str):
    """A session whose transaction holds the named lock until it commits (on every copy of the server)."""
    sqlite = get_settings().is_sqlite
    with (_sqlite_lock if sqlite else nullcontext()), SessionLocal() as db:
        if not sqlite:
            db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:n))"), {"n": "forge:" + name})
        yield db
        db.commit()


def user_locked(user_id: uuid.UUID):
    """Held while a person's Forge Cloud prompt is checked and counted."""
    return locked("quota:" + str(user_id))


def _prune(db, now: float) -> None:
    if random.random() < 0.02:   # now and then: rows nothing counts any more
        db.execute(delete(AiStart).where(AiStart.at < now - DAY - 3600))
        db.execute(delete(AiLine).where(AiLine.seen_at < now - 600))
        db.execute(delete(RateHit).where(RateHit.at < now - 2 * 3600))


def eta(starts: list[float], pos: int, rpm: int, window: float, now: float) -> float:
    """Seconds until place `pos` in line may start, given this window's start times (oldest first)."""
    free = rpm - len(starts)
    need = pos + 1 - max(free, 0)
    if need <= 0:
        return 0.0
    rounds, idx = divmod(need - 1, rpm)
    base = starts[idx] if idx < len(starts) else now
    return max(0.0, base + window * (rounds + 1) - now)


# ---------------------------------------------------------------- the Forge Cloud queue
class DbGate:
    """At most `rpm` Forge Cloud requests start in any 60 seconds, across all copies; the rest wait in line."""
    shared = True

    def __init__(self, rpm: int, window: float = 60.0):
        self.rpm = max(1, rpm)
        self.window = window

    def _try(self, ticket: uuid.UUID, joined: float, cap: int, inline: bool) -> tuple[int, float, bool]:
        """(places ahead, seconds to wait, may start now). The first try adds no row when there's room."""
        now = time.time()
        with locked("gate") as db:
            starts = list(db.scalars(select(AiStart.at).where(AiStart.kind == "gate", AiStart.at > now - self.window)
                                     .order_by(AiStart.at)))
            pos = db.scalar(select(func.count()).select_from(AiLine).where(
                AiLine.created_at < joined, AiLine.seen_at >= now - TICKET_TTL, AiLine.ticket != ticket)) or 0
            if pos < cap - len(starts):
                db.add(AiStart(kind="gate", at=now))
                if inline:
                    db.execute(delete(AiLine).where(AiLine.ticket == ticket))
                _prune(db, now)
                return pos, 0.0, True
            if inline:
                db.execute(update(AiLine).where(AiLine.ticket == ticket).values(seen_at=now))
            else:
                db.add(AiLine(ticket=ticket, created_at=joined, seen_at=now))
            return pos, eta(starts, pos, cap, self.window, now), False

    def _leave(self, ticket: uuid.UUID) -> None:
        try:
            with SessionLocal() as db:
                db.execute(delete(AiLine).where(AiLine.ticket == ticket))
                db.commit()
        except Exception:  # noqa: BLE001 - the place expires by itself
            _warn("leaving the queue")

    async def wait(self, max_wait: float = 120.0, poll: float = 1.0, rpm: int | None = None):
        """Async generator: yields (position, eta_seconds) while waiting; finishes once this request may start."""
        cap = max(self.rpm, rpm or 0)
        ticket, joined, last, inline = uuid.uuid4(), time.time(), None, False
        try:
            while True:
                try:
                    pos, wait_s, ok = await asyncio.to_thread(self._try, ticket, joined, cap, inline)
                except Exception:  # noqa: BLE001
                    _warn("the queue")
                    return
                if ok:
                    inline = False   # its row went with the start
                    return
                inline = True
                if time.time() - joined >= max_wait or wait_s > max_wait:
                    raise GatewayError("rate_limited", "Forge Cloud is very busy right now. Try again in a few minutes, "
                                                       "or switch to My key or Local.")
                report = (pos + 1, round(wait_s))
                if report != last:
                    last = report
                    yield report
                await asyncio.sleep(min(poll, wait_s + 0.005))
        finally:
            if inline:
                self._leave(ticket)

    async def acquire(self, max_wait: float = 120.0) -> None:
        async for _ in self.wait(max_wait):
            pass

    def waiting(self) -> int:
        try:
            with SessionLocal() as db:
                return db.scalar(select(func.count()).select_from(AiLine).where(AiLine.seen_at >= time.time() - TICKET_TTL)) or 0
        except Exception:  # noqa: BLE001
            return 0


# ---------------------------------------------------------------- answers running per person
class DbStreams:
    """How many answers each person is streaming, on every copy of the server."""
    shared = True

    def __init__(self):
        self.active: dict[uuid.UUID, int] = {}   # this copy's own, for its check-ins
        self._beat: threading.Thread | None = None

    def _heartbeat(self) -> None:
        while True:
            time.sleep(BEAT)
            if not self.active:
                continue
            try:
                with SessionLocal() as db:
                    db.execute(update(AiStream).where(AiStream.instance == INSTANCE).values(seen_at=time.time()))
                    db.commit()
            except Exception:  # noqa: BLE001
                _warn("checking in running answers")

    @contextmanager
    def hold(self, user_id: uuid.UUID, limit: int):
        row_id: uuid.UUID | None = uuid.uuid4()
        try:
            with locked("streams:" + str(user_id)) as db:
                now = time.time()
                db.execute(delete(AiStream).where(AiStream.user_id == user_id, AiStream.seen_at < now - STREAM_TTL))
                running = db.scalar(select(func.count()).select_from(AiStream).where(AiStream.user_id == user_id)) or 0
                if running >= limit:
                    raise GatewayError("rate_limited", f"You already have {limit} answers running. Wait for one to finish.")
                db.add(AiStream(id=row_id, user_id=user_id, instance=INSTANCE, started_at=now, seen_at=now))
        except GatewayError:
            raise
        except Exception:  # noqa: BLE001
            _warn("counting running answers")
            row_id = None
        if self._beat is None:
            self._beat = threading.Thread(target=self._heartbeat, name="forge-streams-beat", daemon=True)
            self._beat.start()
        self.active[user_id] = self.active.get(user_id, 0) + 1
        try:
            yield
        finally:
            self.active[user_id] -= 1
            if not self.active[user_id]:
                del self.active[user_id]
            if row_id is not None:
                try:
                    with SessionLocal() as db:
                        db.execute(delete(AiStream).where(AiStream.id == row_id))
                        db.commit()
                except Exception:  # noqa: BLE001 - it expires by itself
                    _warn("ending a running answer")

    def running(self) -> int:
        try:
            with SessionLocal() as db:
                return db.scalar(select(func.count()).select_from(AiStream).where(AiStream.seen_at >= time.time() - STREAM_TTL)) or 0
        except Exception:  # noqa: BLE001
            return sum(self.active.values())

    def clear(self) -> None:
        self.active.clear()
        with SessionLocal() as db:
            db.execute(delete(AiStream))
            db.commit()


# ---------------------------------------------------------------- resting model keys
class DbCooldowns:
    """Model keys that failed lately rest until a reset time (see limits.rest_until), on every copy."""
    shared = True

    def __init__(self):
        self._snap: tuple[float, dict[str, tuple[float, str]]] | None = None

    def snapshot(self) -> dict[str, tuple[float, str]]:
        """Every key resting now: {key: (until, code)}."""
        now = time.time()
        kept = self._snap
        if kept is None or now - kept[0] >= REST_CACHE_S:
            try:
                with SessionLocal() as db:
                    rows = {k: (u, c) for k, u, c in db.execute(select(AiRest.key, AiRest.until, AiRest.code).where(AiRest.until > now))}
            except Exception:  # noqa: BLE001
                _warn("reading resting models")
                rows = kept[1] if kept else {}
            kept = self._snap = (now, rows)
        return {k: v for k, v in kept[1].items() if v[0] > now}

    def skip(self, key: str) -> bool:
        return key in self.snapshot()

    def resting(self, key: str) -> tuple[datetime, str] | None:
        entry = self.snapshot().get(key)
        return (datetime.fromtimestamp(entry[0], timezone.utc), entry[1]) if entry else None

    def soonest(self, keys: list[str]) -> tuple[datetime | None, str]:
        snap = self.snapshot()
        entries = [snap[k] for k in keys if k in snap]
        if not entries:
            return None, "provider_down"
        t, code = min(entries)
        return datetime.fromtimestamp(t, timezone.utc), code

    def cool(self, key: str, code: str, resets_at: datetime | None) -> None:
        from .limits import rest_until
        try:
            for _ in range(2):   # two copies adding the same key at once: the second one updates
                with SessionLocal() as db:
                    row = db.get(AiRest, key)
                    now = time.time()
                    if row is None:
                        row = AiRest(key=key, strikes=0, last_at=0.0)
                        db.add(row)
                    row.strikes = (row.strikes or 0) + 1 if now - (row.last_at or 0) < 3600 else 1
                    row.last_at, row.code = now, code[:32]
                    row.until = rest_until(code, resets_at, row.strikes, now)
                    try:
                        db.commit()
                    except IntegrityError:
                        db.rollback()
                        continue
                    self._snap = None   # this copy sees it at once
                    return
        except Exception:  # noqa: BLE001
            _warn("resting a model")

    def ok(self, key: str) -> None:
        try:
            with SessionLocal() as db:
                db.execute(update(AiRest).where(AiRest.key == key, AiRest.strikes > 0).values(strikes=0))
                db.commit()
        except Exception:  # noqa: BLE001
            _warn("clearing a model's failures")

    def clear(self) -> None:
        with SessionLocal() as db:
            db.execute(delete(AiRest))
            db.commit()
        self._snap = None


# ---------------------------------------------------------------- requests per model key
class DbDeploys:
    """Requests each model key started this minute and today (UTC), for its per-minute and per-day limits."""
    shared = True

    @staticmethod
    def _usage(db, keys: list[str], now: float) -> dict[str, tuple[int, int, float | None]]:
        minute, day = now - 60, now - now % DAY
        rows = db.execute(
            select(AiStart.kind, func.count().filter(AiStart.at > minute), func.count().filter(AiStart.at >= day),
                   func.min(AiStart.at).filter(AiStart.at > minute))
            .where(AiStart.kind.in_(keys), AiStart.at >= min(minute, day)).group_by(AiStart.kind)).all()
        return {k: (int(m or 0), int(d or 0), first) for k, m, d, first in rows}

    def usage(self, keys: list[str]) -> dict[str, tuple[int, int, float | None]]:
        """{key: (this minute, today, oldest start this minute)}; keys with no requests are left out."""
        if not keys:
            return {}
        try:
            with SessionLocal() as db:
                return self._usage(db, keys, time.time())
        except Exception:  # noqa: BLE001
            _warn("reading request counts")
            return {}

    def take(self, key: str, rpm: int | None, rpd: int | None) -> float:
        """Count a request for this key: 0 when it may go now, else the seconds until it may (nothing counted)."""
        from .limits import deploy_wait
        now = time.time()
        try:
            if not (rpm or rpd):   # no limits: only counted (for the admin's numbers and spreading the load)
                with SessionLocal() as db:
                    db.add(AiStart(kind=key, at=now))
                    _prune(db, now)
                    db.commit()
                return 0.0
            with locked("deploy:" + key) as db:
                wait = deploy_wait(self._usage(db, [key], now).get(key), rpm, rpd, now)
                if wait <= 0:
                    db.add(AiStart(kind=key, at=now))
                    _prune(db, now)
                return wait
        except Exception:  # noqa: BLE001
            _warn("counting a request")
            return 0.0

    def clear(self) -> None:
        with SessionLocal() as db:
            db.execute(delete(AiStart).where(AiStart.kind != "gate"))
            db.commit()


# ---------------------------------------------------------------- sign-in limits
class DbWindow:
    """Like ratelimit.SlidingWindow (at most `limit` hits per key in a window), on every copy."""

    def __init__(self, name: str, limit: int, window_seconds: float):
        self.name, self.limit, self.window = name, limit, window_seconds

    def _key(self, key: str) -> str:
        return (self.name + ":" + key)[:400]

    def blocked(self, key: str) -> bool:
        try:
            with SessionLocal() as db:
                n = db.scalar(select(func.count()).select_from(RateHit)
                              .where(RateHit.key == self._key(key), RateHit.at > time.time() - self.window)) or 0
            return n >= self.limit
        except Exception:  # noqa: BLE001
            _warn("reading a sign-in limit")
            return False

    def hit(self, key: str) -> None:
        try:
            with SessionLocal() as db:
                now = time.time()
                db.add(RateHit(key=self._key(key), at=now))
                _prune(db, now)
                db.commit()
        except Exception:  # noqa: BLE001
            _warn("counting a sign-in attempt")

    def reset(self, key: str) -> None:
        try:
            with SessionLocal() as db:
                db.execute(delete(RateHit).where(RateHit.key == self._key(key)))
                db.commit()
        except Exception:  # noqa: BLE001
            _warn("resetting a sign-in limit")
