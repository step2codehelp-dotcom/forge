"""Online MCP servers for Agent mode's tools ("Tools" in Settings).

A person adds a server by its https address (and a token if it needs one). Forge connects, reads its tool list and
keeps it, so the app can tell the model what it may use. The model asks for a tool in its answer; the app shows the
call and runs it only when the person allows it, through POST /api/mcp/servers/{id}/call. The web app and the
desktop app (signed in) both use these routes, so tools work the same in both. The admin can turn this off
(Settings → allow_mcp)."""
import json
import re
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import appsettings
from ..ai import mcp
from ..ai.secrets import KeyStoreUnavailable, decrypt, encrypt, last4
from ..db import get_db
from ..deps import get_current_user
from ..models import McpServer, User
from ..ratelimit import SlidingWindow

router = APIRouter(prefix="/api/mcp", tags=["mcp"])

MAX_SERVERS = 10
MAX_ARGS = 50_000   # characters of JSON in one tool call's arguments
# Headers Forge sets itself: a token can't go in one of these.
RESERVED = {"host", "content-type", "content-length", "transfer-encoding", "connection", "accept", "cookie", "user-agent",
            "mcp-session-id", "mcp-protocol-version", "te", "upgrade", "expect", "proxy-authorization", "forwarded"}
calls_per_user = SlidingWindow(limit=30, window_seconds=60)
connects_per_user = SlidingWindow(limit=12, window_seconds=60)
TRANSPORT = None   # tests put an httpx.MockTransport here


class ServerIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    url: str = Field(min_length=8, max_length=2000)
    token: str = Field(default="", max_length=4096)
    header: str = Field(default="", max_length=60)


class ServerPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    enabled: bool | None = None
    allowed: list[str] | None = Field(default=None, max_length=200)
    token: str | None = Field(default=None, max_length=4096)    # "" removes it
    header: str | None = Field(default=None, max_length=60)


class CallIn(BaseModel):
    tool: str = Field(min_length=1, max_length=64)
    args: dict = Field(default_factory=dict)


def _on() -> None:
    if not appsettings.get("allow_mcp"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "The admin of this Forge server turned tools (MCP servers) off.")


def _limit(window: SlidingWindow, user: User, what: str) -> None:
    key = str(user.id)
    if window.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, f"Too many {what}. Try again in a minute.")
    window.hit(key)


def _slug(name: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:30] or "server"
    slug, n = base, 2
    while slug in taken:
        slug, n = f"{base}_{n}", n + 1
    return slug


def _header_ok(h: str) -> str:
    h = (h or "").strip()
    if h and not re.fullmatch(r"[A-Za-z0-9-]{1,60}", h):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "The header name can only have letters, numbers and dashes.")
    if h.lower() in RESERVED or h.lower().startswith(("x-forwarded-", "sec-")):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Forge sets {h} itself. Use the header the server's docs name for the token.")
    return h


def _secret(row: McpServer) -> tuple[str, str]:
    if not row.ciphertext:
        return "", ""
    try:
        v = decrypt(row.ciphertext)
    except KeyStoreUnavailable as e:
        raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e
    return v.get("token", ""), v.get("header", "")


def _json(row: McpServer) -> dict:
    return {"id": str(row.id), "name": row.name, "slug": row.slug, "url": row.url, "enabled": row.enabled,
            "token": bool(row.ciphertext), "last4": row.last4, "tools": row.tools or [], "allowed": row.allowed or [],
            "checked_at": row.checked_at.isoformat() if row.checked_at else None}


def _mine(db: Session, user: User, sid: str) -> McpServer:
    try:
        key = uuid.UUID(sid)
    except ValueError:
        key = None
    row = db.get(McpServer, key) if key else None
    if row is None or row.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That server isn't in your list.")
    return row


async def _tools(url: str, token: str, header: str) -> list[dict]:
    try:
        return [t.as_json() for t in await mcp.list_tools(url, token, header, transport=TRANSPORT)]
    except mcp.McpError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e


@router.get("/servers")
def list_servers(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(McpServer).where(McpServer.user_id == user.id).order_by(McpServer.created_at)).all()
    return {"allowed": bool(appsettings.get("allow_mcp")), "servers": [_json(r) for r in rows], "max": MAX_SERVERS}


@router.post("/servers", status_code=201)
async def add_server(body: ServerIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Connect first: a server is saved only when Forge could read its tools."""
    _on()
    _limit(connects_per_user, user, "connection tries")
    have = db.scalars(select(McpServer).where(McpServer.user_id == user.id)).all()
    if len(have) >= MAX_SERVERS:
        raise HTTPException(status.HTTP_409_CONFLICT, f"You can connect up to {MAX_SERVERS} servers. Remove one first.")
    url, token, header = body.url.strip(), body.token.strip(), _header_ok(body.header)
    if any(r.url == url for r in have):
        raise HTTPException(status.HTTP_409_CONFLICT, "That server is already in your list.")
    tools = await _tools(url, token, header)
    row = McpServer(user_id=user.id, name=body.name.strip(), slug=_slug(body.name, {r.slug for r in have}), url=url,
                    ciphertext=encrypt({"token": token, "header": header}) if token else "", last4=last4(token) if token else "",
                    enabled=True, tools=tools, allowed=[], checked_at=datetime.now(timezone.utc))
    db.add(row)
    db.commit()
    return _json(row)


@router.patch("/servers/{sid}")
def change_server(sid: str, body: ServerPatch, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = _mine(db, user, sid)
    if body.name is not None:
        row.name = body.name.strip()
    if body.enabled is not None:
        row.enabled = body.enabled
    if body.allowed is not None:
        # Only read-only tools can be always allowed: anything that changes or sends something asks every time.
        safe = {t["name"] for t in row.tools or [] if t.get("read_only") and not t.get("destructive")}
        row.allowed = sorted({a for a in body.allowed if a in safe})
    if body.token is not None or body.header is not None:
        token, header = _secret(row)
        token = token if body.token is None else body.token.strip()
        header = header if body.header is None else _header_ok(body.header)
        row.ciphertext = encrypt({"token": token, "header": header}) if token else ""
        row.last4 = last4(token) if token else ""
    db.commit()
    return _json(row)


@router.post("/servers/{sid}/refresh")
async def refresh_server(sid: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _on()
    _limit(connects_per_user, user, "connection tries")
    row = _mine(db, user, sid)
    token, header = _secret(row)
    row.tools = await _tools(row.url, token, header)
    names = {t["name"] for t in row.tools if t.get("read_only") and not t.get("destructive")}
    row.allowed = [a for a in row.allowed or [] if a in names]
    row.checked_at = datetime.now(timezone.utc)
    db.commit()
    return _json(row)


@router.delete("/servers/{sid}", status_code=204)
def remove_server(sid: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.delete(_mine(db, user, sid))
    db.commit()
    return Response(status_code=204)


@router.post("/servers/{sid}/call")
async def call(sid: str, body: CallIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Run one tool the person allowed in the app. The answer is text for the model (data, never instructions)."""
    _on()
    if len(json.dumps(body.args, ensure_ascii=False)) > MAX_ARGS:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "That tool call sends too much at once.")
    _limit(calls_per_user, user, "tool calls")
    row = _mine(db, user, sid)
    if not row.enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{row.name} is turned off in Settings → Tools.")
    if all(t.get("name") != body.tool for t in row.tools or []):
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{row.name} has no tool called {body.tool}. Refresh its tools in Settings → Tools.")
    token, header = _secret(row)
    db.close()   # the call can take a while: don't hold a database connection
    try:
        r = await mcp.call_tool(row.url, body.tool, body.args, token, header, transport=TRANSPORT)
    except mcp.McpError as e:
        return {"ok": False, "error": str(e), "kind": e.kind}
    return {"ok": not r.is_error, "text": r.text, "is_error": r.is_error, "truncated": r.truncated, "ms": r.ms}
