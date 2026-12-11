"""The admin console's error log: errors from the server, the website and the Windows app, kept in the
database so the admin can read them without a Sentry account.

The same error is one row with a count. At most MAX_ROWS rows are kept (the oldest go first). What is
stored is masked like the Sentry reports (monitoring.mask) and email addresses are hidden too: no
prompts, code, keys, tokens, emails or local variable values.

Writing happens on one background thread, so reporting never slows a request, and it never raises.
"""
import hashlib
import logging
import re
import threading
import traceback
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from . import __version__, metrics, monitoring

MAX_ROWS = 200
SOURCES = ("server", "web", "desktop")
EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
NUMBERS_RE = re.compile(r"\b\d+\b|0x[0-9a-f]+|[0-9a-f]{8}-[0-9a-f-]{27}", re.I)
APP_DIR = str(Path(__file__).resolve().parent)

_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="forge-errorlog")
_local = threading.local()


def clean(text, limit: int) -> str:
    text = monitoring.mask(str(text or ""))
    text = EMAIL_RE.sub("[email]", text)
    return text[:limit]


def fingerprint(source: str, kind: str, where: str, detail: str) -> str:
    """The same error from the same place is one row: numbers and ids don't make it a new one."""
    key = "|".join((source, kind, where, NUMBERS_RE.sub("#", detail)[:300]))
    return hashlib.sha256(key.encode("utf-8")).hexdigest()[:40]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _write(source: str, kind: str, message: str, stack: str, where: str, release: str, detail: str) -> None:
    from .db import SessionLocal
    from .models import ErrorReport

    _local.busy = True
    try:
        fp = fingerprint(source, kind, where, detail)
        for _attempt in range(2):
            with SessionLocal() as db:
                row = db.scalar(select(ErrorReport).where(ErrorReport.fingerprint == fp))
                now = _now()
                if row:
                    row.count += 1
                    row.last_seen = now
                    row.message, row.stack, row.release = message, stack, release
                else:
                    db.add(ErrorReport(fingerprint=fp, source=source, kind=kind, message=message, stack=stack,
                                       where=where, release=release, count=1, first_seen=now, last_seen=now))
                try:
                    db.commit()
                except IntegrityError:   # the same new error arrived twice at once: count it on the other row
                    db.rollback()
                    continue
                total = db.scalar(select(func.count()).select_from(ErrorReport)) or 0
                if total > MAX_ROWS:
                    old = db.scalars(select(ErrorReport.id).order_by(ErrorReport.last_seen.desc()).offset(MAX_ROWS)).all()
                    db.execute(delete(ErrorReport).where(ErrorReport.id.in_(old)))
                    db.commit()
                break
    except Exception:  # noqa: BLE001 - the database may be the thing that failed; the metric still counts it
        pass
    finally:
        _local.busy = False


def record(source: str, kind: str, message: str, stack: str = "", where: str = "", release: str = "",
           detail: str | None = None, wait: bool = False) -> None:
    """Add an error (or count it again). `detail` decides what counts as the same error."""
    if source not in SOURCES:
        source = "web"
    kind = clean(kind, 120) or "Error"
    message = clean(message, 1000)
    stack = clean(stack, 8000)
    where = clean(where, 300)
    release = clean(release, 64)
    metrics.observe_error(source)
    fut = _pool.submit(_write, source, kind, message, stack, where, release,
                       detail if detail is not None else message + "\n" + stack[:400])
    if wait:
        fut.result(timeout=10)


def _top_frame(exc: BaseException) -> str:
    """The deepest stack frame in Forge's own code: file and function, no line numbers."""
    top = ""
    for frame in traceback.extract_tb(exc.__traceback__):
        if frame.filename.startswith(APP_DIR):
            top = Path(frame.filename).name + ":" + frame.name
    return top


def report_exception(exc: BaseException, where: str = "", wait: bool = False) -> None:
    """A server error. Never raises."""
    try:
        if getattr(_local, "busy", False):
            return
        lines = traceback.format_exception(type(exc), exc, exc.__traceback__)
        stack = "".join(lines[-60:])
        kind = type(exc).__name__
        record("server", kind, str(exc), stack, where, __version__,
               detail=kind + " " + _top_frame(exc), wait=wait)
    except Exception:  # noqa: BLE001
        pass


class _LogHandler(logging.Handler):
    """Errors Forge logs with log.exception(...) (an AI answer that failed, a start-up problem ...)."""

    def emit(self, record: logging.LogRecord) -> None:
        if record.exc_info and record.exc_info[1] is not None and not getattr(_local, "busy", False):
            report_exception(record.exc_info[1], where=f"{record.name}: {record.getMessage()[:120]}")


def install_log_handler() -> None:
    log = logging.getLogger("forge")
    if not any(isinstance(h, _LogHandler) for h in log.handlers):
        log.addHandler(_LogHandler(level=logging.ERROR))
