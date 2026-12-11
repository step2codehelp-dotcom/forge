"""Admin console: the database page (size and the 80% warning, table sizes, backup, deleting data) and
"forgot password" requests. Every route needs the admin role, checked on the server (deps.require_admin).
"""
import base64
import json
import uuid
from collections.abc import Iterator
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import Table, delete, exists, func, select, text, update
from sqlalchemy.orm import Session

from .. import __version__, appsettings, dbusage, metrics
from ..ai import limits
from ..db import engine, get_db
from ..deps import client_ip, require_admin
from ..models import (
    AgentRun, ApiKey, AuditEntry, Base, Chat, ChatLock, ErrorReport, Feedback, FileBlob, GuardrailEvent, Message, PasswordRequest,
    Project, ProjectVersion, RefreshToken, RunStep, Share, Team, TeamChat, TeamMember, Usage, User, VersionFile,
)
from ..ratelimit import failed_logins
from ..security import verify_password
from .admin import _iso, _now, audit, give_temp_password

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])

# What each table holds, shown on the database page.
ABOUT = {
    "users": "Accounts",
    "refresh_tokens": "Sign-in sessions",
    "projects": "Projects",
    "project_versions": "Saved versions of projects",
    "version_files": "Which files each version has",
    "file_blobs": "File contents (each stored once)",
    "chats": "Chats",
    "messages": "Chat messages",
    "agent_runs": "Agent runs",
    "run_steps": "Steps of agent runs",
    "api_keys": "People's own provider keys (encrypted)",
    "usage": "Usage history (quota counts come from it)",
    "platform_keys": "Forge Cloud provider keys (encrypted)",
    "platform_models": "Forge Cloud models",
    "app_settings": "Console settings",
    "audit_log": "Audit log",
    "password_requests": "Forgot-password requests",
    "error_reports": "Error log (Errors page)",
    "guardrail_events": "Guardrail log (what was stopped or hidden, never the text)",
    "feedback": "Thumbs up and down on answers (never the text)",
    "shares": "Who a chat or project is shared with (view only), by email",
    "teams": "Teams people made",
    "team_members": "Who is in each team, and their role",
    "team_chats": "Which chats and projects are shared with each team",
    "chat_locks": "Who is changing a team's chat or project with AI right now",
}

# Tables the admin can empty, what else goes with them, and what a click deletes. Settings, Forge Cloud keys
# and models, sessions and the audit log are not offered: they are managed elsewhere or must stay.
CLEARABLE: dict[str, dict] = {
    "chats": {"also": ["messages", "agent_runs", "run_steps", "shares", "team_chats", "chat_locks"],
              "what": "Every chat, with its messages and agent runs. Projects and their files stay."},
    "messages": {"also": [], "what": "Every chat message. The chats themselves stay, empty."},
    "agent_runs": {"also": ["run_steps"], "what": "Every agent run and its steps. Chats and projects stay."},
    "run_steps": {"also": [], "what": "The steps of every agent run."},
    "projects": {"also": ["project_versions", "version_files", "file_blobs"],
                 "what": "Every project with all its saved versions and files. Chats stay, without their project."},
    "file_blobs": {"also": [], "what": "Only file contents no saved version uses any more. Safe to run any time."},
    "usage": {"also": [], "what": "Usage history. Today's and this month's quota counts start again from zero."},
    "api_keys": {"also": [], "what": "Every provider key people saved for themselves (My key). They add them again."},
    "password_requests": {"also": [], "what": "Every forgot-password request, open or answered."},
    "error_reports": {"also": [], "what": "Every error in the error log."},
    "guardrail_events": {"also": [], "what": "Every entry in the guardrail log. The guardrails themselves stay."},
    "feedback": {"also": [], "what": "Every thumbs up and down. People's chats stay."},
    "shares": {"also": [], "what": "Every share: nobody sees other people's chats or projects any more. The chats stay."},
    "teams": {"also": ["team_members", "team_chats"],
              "what": "Every team, its members and what was shared with it. Everyone's chats and projects stay."},
    "users": {"also": ["chats", "messages", "agent_runs", "run_steps", "projects", "project_versions", "version_files",
                       "file_blobs", "api_keys", "usage", "refresh_tokens", "password_requests", "guardrail_events",
                       "feedback", "shares", "team_members", "team_chats", "chat_locks"],
              "what": "Every account that is not an admin, with all their chats, projects, keys and usage. Admin accounts stay."},
}
ALL_ORDER = ["chats", "projects", "usage", "api_keys", "password_requests", "error_reports", "guardrail_events", "feedback",
             "shares", "teams", "users", "file_blobs"]
SKIP_IN_BACKUP = {"refresh_tokens"}   # sign-in sessions: useless in a backup, and better not copied


def _tables() -> list[Table]:
    return list(Base.metadata.sorted_tables)


def _table_sizes(conn) -> dict[str, int]:
    if engine.dialect.name != "postgresql":
        return {}
    rows = conn.execute(text(
        "SELECT c.relname, pg_total_relation_size(c.oid) FROM pg_class c "
        "JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' AND n.nspname = current_schema()"))
    return {name: size for name, size in rows}


# ---------------------------------------------------------------- the warning shown on every console page
@router.get("/alerts")
def alerts(db: Session = Depends(get_db)):
    with engine.connect() as conn:
        size = dbusage.size_bytes(conn)
    requests_open = db.scalar(select(func.count()).select_from(PasswordRequest).where(PasswordRequest.status == "open")) or 0
    day_ago = _now() - timedelta(days=1)
    errors_day = db.scalar(select(func.count()).select_from(ErrorReport).where(ErrorReport.last_seen >= day_ago)) or 0
    metrics.note_database_size(size)
    budget = limits.budget_status() if appsettings.get("budget_month") is not None else None
    return {"database": dbusage.summary(size), "password_requests_open": requests_open, "errors_24h": errors_day,
            "budget": budget}


# ---------------------------------------------------------------- database page
@router.get("/database")
def database():
    with engine.connect() as conn:
        size = dbusage.size_bytes(conn)
        sizes = _table_sizes(conn)
        tables = []
        for t in _tables():
            rows = conn.execute(select(func.count()).select_from(t)).scalar() or 0
            c = CLEARABLE.get(t.name)
            tables.append({"name": t.name, "about": ABOUT.get(t.name, ""), "rows": rows, "size_bytes": sizes.get(t.name),
                           "clearable": c is not None, "also": c["also"] if c else [], "what": c["what"] if c else ""})
        try:
            migration = conn.execute(text("SELECT version_num FROM alembic_version")).scalar()
        except Exception:  # noqa: BLE001
            migration = None
    tables.sort(key=lambda x: (-(x["size_bytes"] or 0), -x["rows"], x["name"]))
    return {"usage": dbusage.summary(size), "engine": engine.dialect.name, "migration": migration, "tables": tables,
            "all_what": "Everything people made: every chat, project, file, usage record, saved key and request, and every "
                        "account except admin accounts. Settings, Forge Cloud keys and models, and the audit log stay."}


# ---------------------------------------------------------------- backup: one JSON file with every table
def _jsonable(v):
    if isinstance(v, uuid.UUID):
        return str(v)
    if isinstance(v, datetime):
        return (v if v.tzinfo else v.replace(tzinfo=timezone.utc)).isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, Decimal):
        return str(v)
    if isinstance(v, bytes | bytearray | memoryview):
        return base64.b64encode(bytes(v)).decode("ascii")
    return v


def _backup_stream(tables: list[Table], migration: str | None) -> Iterator[str]:
    head = {"format": "forge-backup", "version": 1, "created_at": _iso(_now()), "app_version": __version__,
            "engine": engine.dialect.name, "migration": migration,
            "note": "Every Forge table except sign-in sessions. Holds password hashes and encrypted keys: keep it private."}
    yield json.dumps(head, ensure_ascii=False)[:-1] + ',"tables":{'
    with engine.connect() as conn:
        for i, t in enumerate(tables):
            cols = [c.name for c in t.columns]
            yield ("," if i else "") + "\n" + json.dumps(t.name) + ':{"columns":' + json.dumps(cols) + ',"rows":['
            result = conn.execution_options(stream_results=True, yield_per=500).execute(select(t))
            first = True
            while chunk := result.fetchmany(500):
                parts = [json.dumps([_jsonable(v) for v in row], ensure_ascii=False, separators=(",", ":")) for row in chunk]
                yield ("" if first else ",") + "\n" + ",\n".join(parts)
                first = False
            yield "]}"
    yield "\n}}\n"


@router.get("/database/backup")
def backup(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    tables = [t for t in _tables() if t.name not in SKIP_IN_BACKUP]
    with engine.connect() as conn:
        try:
            migration = conn.execute(text("SELECT version_num FROM alembic_version")).scalar()
        except Exception:  # noqa: BLE001
            migration = None
    audit(db, admin, "data.backup", tables=len(tables))
    db.commit()
    name = f"forge-backup-{_now():%Y-%m-%d-%H%M}.json"
    return StreamingResponse(_backup_stream(tables, migration), media_type="application/json",
                             headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})


# ---------------------------------------------------------------- deleting data
class ClearBody(BaseModel):
    tables: list[str] = Field(default_factory=list, max_length=20)
    all: bool = False
    confirm: str = Field(max_length=20)          # must be DELETE
    password: str = Field(min_length=1, max_length=128)   # the admin's own password, asked again


def _n(db: Session, stmt) -> int:
    return db.execute(stmt.execution_options(synchronize_session=False)).rowcount or 0


def _clear_unused_blobs(db: Session) -> dict:
    return {"file_blobs": _n(db, delete(FileBlob).where(~exists().where(VersionFile.sha256 == FileBlob.sha256)))}


def _clear_run_steps(db: Session, runs=None) -> int:
    return _n(db, delete(RunStep).where(RunStep.run_id.in_(runs)) if runs is not None else delete(RunStep))


def _clear_agent_runs(db: Session, runs=None) -> dict:
    steps = _clear_run_steps(db, runs)
    where = ProjectVersion.run_id.in_(runs) if runs is not None else ProjectVersion.run_id.is_not(None)
    _n(db, update(ProjectVersion).where(where).values(run_id=None))
    n = _n(db, delete(AgentRun).where(AgentRun.id.in_(runs)) if runs is not None else delete(AgentRun))
    return {"run_steps": steps, "agent_runs": n}


def _clear_chats(db: Session) -> dict:
    out = {"messages": _n(db, delete(Message)), "shares": _n(db, delete(Share)), "team_chats": _n(db, delete(TeamChat)),
           "chat_locks": _n(db, delete(ChatLock))}
    out.update(_clear_agent_runs(db))
    out["chats"] = _n(db, delete(Chat))
    return out


def _clear_projects(db: Session) -> dict:
    _n(db, update(Message).where(Message.version_ref.is_not(None)).values(version_ref=None))
    _n(db, update(Chat).where(Chat.project_id.is_not(None)).values(project_id=None))
    _n(db, update(AgentRun).where(AgentRun.project_id.is_not(None)).values(project_id=None))
    out = {"version_files": _n(db, delete(VersionFile)), "project_versions": _n(db, delete(ProjectVersion)),
           "projects": _n(db, delete(Project))}
    out.update(_clear_unused_blobs(db))
    return out


def _clear_users(db: Session) -> dict:
    """Every non-admin account and everything it owns, children first."""
    people = select(User.id).where(User.role != "admin")
    their_chats = select(Chat.id).where(Chat.user_id.in_(people))
    their_runs = select(AgentRun.id).where(AgentRun.user_id.in_(people))
    their_projects = select(Project.id).where(Project.user_id.in_(people))
    their_versions = select(ProjectVersion.id).where(ProjectVersion.project_id.in_(their_projects))
    out = {"messages": _n(db, delete(Message).where(Message.chat_id.in_(their_chats)))}
    _n(db, update(Message).where(Message.version_ref.in_(their_versions)).values(version_ref=None))
    out["version_files"] = _n(db, delete(VersionFile).where(VersionFile.version_id.in_(their_versions)))
    _n(db, update(Chat).where(Chat.project_id.in_(their_projects)).values(project_id=None))
    _n(db, update(AgentRun).where(AgentRun.project_id.in_(their_projects)).values(project_id=None))
    _n(db, update(AgentRun).where(AgentRun.chat_id.in_(their_chats)).values(chat_id=None))
    out["project_versions"] = _n(db, delete(ProjectVersion).where(ProjectVersion.project_id.in_(their_projects)))
    out.update(_clear_agent_runs(db, their_runs))
    out["shares"] = _n(db, delete(Share).where(Share.chat_id.in_(their_chats)))
    out["team_chats"] = _n(db, delete(TeamChat).where(TeamChat.chat_id.in_(their_chats) | TeamChat.shared_by.in_(people)))
    out["chat_locks"] = _n(db, delete(ChatLock).where(ChatLock.chat_id.in_(their_chats) | ChatLock.user_id.in_(people)))
    out["team_members"] = _n(db, delete(TeamMember).where(TeamMember.user_id.in_(people)))
    _n(db, update(Team).where(Team.created_by.in_(people)).values(created_by=None))
    _n(db, delete(Team).where(~exists().where(TeamMember.team_id == Team.id)))   # nobody left in it
    out["chats"] = _n(db, delete(Chat).where(Chat.user_id.in_(people)))
    out["projects"] = _n(db, delete(Project).where(Project.user_id.in_(people)))
    for model, key in ((Usage, "usage"), (ApiKey, "api_keys"), (RefreshToken, "refresh_tokens"),
                       (PasswordRequest, "password_requests"), (GuardrailEvent, "guardrail_events"),
                       (Feedback, "feedback")):
        out[key] = _n(db, delete(model).where(model.user_id.in_(people)))
    _n(db, update(AuditEntry).where(AuditEntry.actor_id.in_(people)).values(actor_id=None))
    out["users"] = _n(db, delete(User).where(User.role != "admin"))
    out.update(_clear_unused_blobs(db))
    return out


CLEAR = {
    "chats": _clear_chats,
    "messages": lambda db: {"messages": _n(db, delete(Message))},
    "agent_runs": _clear_agent_runs,
    "run_steps": lambda db: {"run_steps": _clear_run_steps(db)},
    "projects": _clear_projects,
    "file_blobs": _clear_unused_blobs,
    "usage": lambda db: {"usage": _n(db, delete(Usage))},
    "api_keys": lambda db: {"api_keys": _n(db, delete(ApiKey))},
    "password_requests": lambda db: {"password_requests": _n(db, delete(PasswordRequest))},
    "error_reports": lambda db: {"error_reports": _n(db, delete(ErrorReport))},
    "guardrail_events": lambda db: {"guardrail_events": _n(db, delete(GuardrailEvent))},
    "feedback": lambda db: {"feedback": _n(db, delete(Feedback))},
    "shares": lambda db: {"shares": _n(db, delete(Share))},
    "teams": lambda db: {"team_chats": _n(db, delete(TeamChat)), "team_members": _n(db, delete(TeamMember)),
                         "teams": _n(db, delete(Team))},
    "users": _clear_users,
}


def _reclaim_space(tables: set[str]) -> bool:
    """Give the freed space back so the size (and the 80% warning) drops. Postgres keeps deleted rows' space
    until VACUUM FULL; it locks each table for a moment, which is fine at this size."""
    known = {t.name for t in _tables()}
    try:
        with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            if engine.dialect.name == "postgresql":
                for name in sorted(tables & known):   # names from the table list only, never from the request
                    conn.execute(text(f'VACUUM (FULL, ANALYZE) "{name}"'))
            elif engine.dialect.name == "sqlite":
                conn.execute(text("VACUUM"))
        return True
    except Exception:  # noqa: BLE001 - the rows are deleted either way; the space comes back later
        return False


@router.post("/database/clear")
def clear(body: ClearBody, request: Request, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if body.confirm.strip() != "DELETE":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Type DELETE to confirm.")
    targets = ALL_ORDER if body.all else list(dict.fromkeys(body.tables))
    unknown = [t for t in targets if t not in CLEAR]
    if not targets or unknown:
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            "Choose what to delete." if not targets else f"“{unknown[0][:40]}” can't be emptied here.")
    key = f"pw|{admin.id}|{client_ip(request)}"
    if failed_logins.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Wait 15 minutes and try again.")
    if not verify_password(admin.password_hash, body.password):
        failed_logins.hit(key)
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your password is not right.")
    failed_logins.reset(key)
    deleted: dict[str, int] = {}
    for t in targets:
        for name, n in CLEAR[t](db).items():
            deleted[name] = deleted.get(name, 0) + n
    audit(db, admin, "data.delete", "all" if body.all else ", ".join(targets)[:300],
          deleted={k: v for k, v in deleted.items() if v})
    db.commit()
    reclaimed = _reclaim_space({k for k, v in deleted.items() if v})
    with engine.connect() as conn:
        size = dbusage.size_bytes(conn)
    return {"deleted": deleted, "space_reclaimed": reclaimed, "usage": dbusage.summary(size)}


# ---------------------------------------------------------------- forgot-password requests
def _request_json(r: PasswordRequest, u: User | None) -> dict:
    return {"id": str(r.id), "email": r.email, "note": r.note, "status": r.status,
            "created_at": _iso(r.created_at), "handled_at": _iso(r.handled_at), "handled_by": r.handled_by,
            "account": None if u is None else {"id": str(u.id), "role": u.role, "disabled": u.disabled}}


@router.get("/password-requests")
def password_requests(show: Literal["open", "all"] = "open", limit: int = Query(default=100, ge=1, le=500),
                      db: Session = Depends(get_db)):
    q = select(PasswordRequest)
    if show == "open":
        q = q.where(PasswordRequest.status == "open")
    rows = db.scalars(q.order_by(PasswordRequest.created_at.desc()).limit(limit)).all()
    emails = {r.email for r in rows}
    users = {u.email.lower(): u for u in db.scalars(select(User).where(func.lower(User.email).in_(emails)))} if emails else {}
    open_n = db.scalar(select(func.count()).select_from(PasswordRequest).where(PasswordRequest.status == "open")) or 0
    return {"open": open_n, "items": [_request_json(r, users.get(r.email)) for r in rows]}


def _request_or_404(db: Session, request_id: uuid.UUID) -> PasswordRequest:
    r = db.get(PasswordRequest, request_id)
    if r is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That request isn't there any more.")
    return r


@router.post("/password-requests/{request_id}/reset")
def answer_request(request_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Make a temporary password for the account that asked. The app asks them for a new one at sign-in."""
    r = _request_or_404(db, request_id)
    u = db.scalar(select(User).where(func.lower(User.email) == r.email))
    if u is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            "No account has this email. Dismiss the request, or add the account on the Users page.")
    if u.id == admin.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This is your own account: change your password under Account.")
    password = give_temp_password(db, admin, u, via="request")
    db.commit()
    return {"password": password, "email": u.email, "disabled": u.disabled}


@router.post("/password-requests/{request_id}/dismiss")
def dismiss_request(request_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = _request_or_404(db, request_id)
    if r.status == "open":
        r.status, r.handled_at, r.handled_by = "dismissed", _now(), admin.email
        audit(db, admin, "password_request.dismiss", r.email)
        db.commit()
    return _request_json(r, db.scalar(select(User).where(func.lower(User.email) == r.email)))
