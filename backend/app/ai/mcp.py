"""A small client for online MCP servers (Model Context Protocol, "Streamable HTTP" transport).

Forge's server calls the MCP server for the person: the web app and the desktop app both go through it, so it works
the same everywhere and nothing has to be installed. Each operation opens its own short session (initialize, then
tools/list or tools/call), which keeps the server stateless and its memory small on the free plan.

Safety:
- Only public https addresses (secrets.check_base_url), checked again after connecting, so a name that resolves to a
  private address later still can't reach Forge's own network. Redirects are never followed.
- Answers are capped in size and time; tool results are text for the model, never run.
- The person's token is sent only to the address they typed, and never logged.
The older "HTTP+SSE" transport (a separate /sse stream) isn't supported."""
import ipaddress
import json
import time
from dataclasses import dataclass, field

import httpx

from ..config import get_settings
from .secrets import UnsafeUrl, check_base_url

PROTOCOL = "2025-06-18"
CLIENT_INFO = {"name": "Forge", "version": "1.0"}
TIMEOUT = httpx.Timeout(25.0, connect=10.0)
MAX_BYTES = 2_000_000          # one answer from the MCP server
MAX_RESULT_CHARS = 12_000      # what the model gets from one tool call
MAX_TOOLS = 100
MAX_PAGES = 5


class McpError(Exception):
    """Something the person can act on, in plain words."""

    def __init__(self, message: str, kind: str = "error"):
        super().__init__(message)
        self.kind = kind          # error | auth | unsafe | transport | timeout


@dataclass
class Tool:
    name: str
    description: str = ""
    params: dict = field(default_factory=dict)       # the inputSchema, cut to what the model needs
    read_only: bool = False
    destructive: bool = False

    def as_json(self) -> dict:
        return {"name": self.name, "description": self.description, "params": self.params,
                "read_only": self.read_only, "destructive": self.destructive}


@dataclass
class CallResult:
    text: str
    is_error: bool
    truncated: bool
    ms: int


def _private(ip: str) -> bool:
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    if a.version == 6 and a.ipv4_mapped:
        a = a.ipv4_mapped
    return not a.is_global


def _headers(token: str, header: str, session: str | None) -> dict:
    h = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream", "MCP-Protocol-Version": PROTOCOL,
         "User-Agent": "Forge-MCP-client/1.0"}
    if token:
        name = (header or "Authorization").strip() or "Authorization"
        h[name] = ("Bearer " + token) if name.lower() == "authorization" and not token.lower().startswith(("bearer ", "basic ")) else token
    if session:
        h["Mcp-Session-Id"] = session
    return h


def _cut_schema(schema) -> dict:
    """The tool's input schema with only what helps the model: property names, types, short descriptions, enums."""
    if not isinstance(schema, dict):
        return {}
    props = schema.get("properties") if isinstance(schema.get("properties"), dict) else {}
    required = [r for r in schema.get("required", []) if isinstance(r, str)] if isinstance(schema.get("required"), list) else []
    out = {}
    for name, p in list(props.items())[:25]:
        if not isinstance(p, dict):
            continue
        t = p.get("type")
        if isinstance(t, list):
            t = next((x for x in t if x != "null"), "string")
        item = {"type": t if isinstance(t, str) else ("object" if "properties" in p else "string")}
        d = p.get("description")
        if isinstance(d, str) and d.strip():
            item["description"] = " ".join(d.split())[:160]
        if isinstance(p.get("enum"), list):
            item["enum"] = [e for e in p["enum"] if isinstance(e, (str, int, float))][:12]
        if name in required:
            item["required"] = True
        out[str(name)[:64]] = item
    return out


def _tool(raw) -> Tool | None:
    if not isinstance(raw, dict) or not isinstance(raw.get("name"), str) or not raw["name"].strip():
        return None
    ann = raw.get("annotations") if isinstance(raw.get("annotations"), dict) else {}
    desc = raw.get("description") if isinstance(raw.get("description"), str) else ""
    return Tool(name=raw["name"].strip()[:64], description=" ".join(desc.split())[:400], params=_cut_schema(raw.get("inputSchema")),
                read_only=ann.get("readOnlyHint") is True, destructive=ann.get("destructiveHint") is True)


def result_text(result) -> tuple[str, bool]:
    """A tools/call result as text for the model: text parts as they are, other parts named."""
    if not isinstance(result, dict):
        return "", True
    parts = []
    for c in result.get("content") or []:
        if not isinstance(c, dict):
            continue
        kind = c.get("type")
        if kind == "text" and isinstance(c.get("text"), str):
            parts.append(c["text"])
        elif kind == "resource" and isinstance(c.get("resource"), dict):
            r = c["resource"]
            parts.append(r["text"] if isinstance(r.get("text"), str) else f"[file: {r.get('uri', '')}]")
        elif kind == "resource_link":
            parts.append(f"[link: {c.get('name') or ''} {c.get('uri') or ''}]".strip())
        elif kind in ("image", "audio"):
            parts.append(f"[{kind} the tool returned; Forge can't show it here]")
    if not parts and result.get("structuredContent") is not None:
        parts.append(json.dumps(result["structuredContent"], ensure_ascii=False)[:MAX_RESULT_CHARS + 1])
    return "\n\n".join(parts).strip(), result.get("isError") is True


class Session:
    """One short MCP session with one server."""

    def __init__(self, url: str, token: str = "", header: str = "", transport: httpx.AsyncBaseTransport | None = None):
        self.url, self.token, self.header = url, token, header
        self.transport = transport
        self.session: str | None = None
        self.next_id = 1

    async def __aenter__(self):
        try:
            self.url = check_base_url(self.url)
        except UnsafeUrl as e:
            raise McpError(str(e), "unsafe") from e
        self.http = httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False, transport=self.transport)
        try:
            init = await self.request("initialize", {"protocolVersion": PROTOCOL, "capabilities": {}, "clientInfo": CLIENT_INFO})
            if not isinstance(init, dict) or "protocolVersion" not in init:
                raise McpError("That address answered, but not like an MCP server. Check the URL (it often ends in /mcp).")
            await self.notify("notifications/initialized")
        except BaseException:
            await self.http.aclose()
            raise
        return self

    async def __aexit__(self, *exc):
        if self.session:      # be polite: end the session (best effort)
            try:
                await self.http.delete(self.url, headers=_headers(self.token, self.header, self.session), timeout=5.0)
            except Exception:  # noqa: BLE001 - the work is done either way
                pass
        await self.http.aclose()

    async def notify(self, method: str) -> None:
        await self._post({"jsonrpc": "2.0", "method": method}, expect=None)

    async def request(self, method: str, params: dict | None = None):
        rid = self.next_id
        self.next_id += 1
        body = {"jsonrpc": "2.0", "id": rid, "method": method}
        if params is not None:
            body["params"] = params
        msg = await self._post(body, expect=rid)
        if not isinstance(msg, dict):
            raise McpError("The MCP server didn't answer.")
        if "error" in msg:
            err = msg["error"] if isinstance(msg["error"], dict) else {}
            raise McpError(f"The MCP server said: {str(err.get('message') or 'error')[:300]}")
        return msg.get("result")

    async def _post(self, body: dict, expect):
        try:
            async with self.http.stream("POST", self.url, json=body, headers=_headers(self.token, self.header, self.session)) as r:
                self._check_peer(r)
                if r.status_code in (401, 403):
                    raise McpError("The MCP server refused the sign-in. Check the token (or the header name). Servers that only "
                                   "allow signing in with a browser window (OAuth) can't be added with a token.", "auth")
                if r.status_code in (301, 302, 303, 307, 308):
                    raise McpError("The MCP server sent Forge to another address. Use the final address instead.", "transport")
                if expect is None and r.status_code in (200, 202, 204):
                    return None
                if r.status_code in (404, 405) and expect == 1 and self.url.rstrip("/").endswith("/sse"):
                    raise McpError("This server uses the older SSE connection, which Forge doesn't support. Try its address "
                                   "ending in /mcp instead.", "transport")
                if r.status_code >= 400:
                    raise McpError(f"The MCP server answered with an error ({r.status_code}). Check the address.", "transport")
                sid = r.headers.get("mcp-session-id")
                if sid and expect == 1:
                    self.session = sid[:200]
                kind = r.headers.get("content-type", "").split(";")[0].strip().lower()
                if kind == "text/event-stream":
                    return await self._from_events(r, expect)
                data = await self._read(r)
        except httpx.TimeoutException as e:
            raise McpError("The MCP server took too long to answer.", "timeout") from e
        except httpx.HTTPError as e:
            raise McpError(f"Forge couldn't reach the MCP server ({type(e).__name__}).", "transport") from e
        if not data.strip():
            return None
        try:
            msg = json.loads(data)
        except ValueError as e:
            raise McpError("That address didn't answer with MCP (JSON-RPC). Check the URL.") from e
        if isinstance(msg, list):      # a batch: find our answer
            msg = next((m for m in msg if isinstance(m, dict) and m.get("id") == expect), None)
        return msg

    def _check_peer(self, r: httpx.Response) -> None:
        """After connecting: the address really used must still be public (a changed DNS answer can't reach inside)."""
        if get_settings().private_urls_allowed:
            return
        stream = r.extensions.get("network_stream")
        addr = stream.get_extra_info("server_addr") if stream is not None else None
        if addr and _private(addr[0]):
            raise McpError("That server is on a private network, which the Forge server can't call.", "unsafe")

    async def _read(self, r: httpx.Response) -> bytes:
        out = bytearray()
        async for chunk in r.aiter_bytes():
            out += chunk
            if len(out) > MAX_BYTES:
                raise McpError("The MCP server's answer was too large.")
        return bytes(out)

    async def _from_events(self, r: httpx.Response, expect):
        """A Server-Sent Events answer: read events until the one answering our request."""
        size, buf = 0, ""
        async for line in r.aiter_lines():
            size += len(line) + 1
            if size > MAX_BYTES:
                raise McpError("The MCP server's answer was too large.")
            if line.startswith("data:"):
                buf += line[5:].lstrip() + "\n"
            elif line == "" and buf:
                try:
                    msg = json.loads(buf)
                except ValueError:
                    msg = None
                buf = ""
                if isinstance(msg, dict) and msg.get("id") == expect and ("result" in msg or "error" in msg):
                    return msg
        if buf:
            try:
                msg = json.loads(buf)
                if isinstance(msg, dict) and msg.get("id") == expect:
                    return msg
            except ValueError:
                pass
        raise McpError("The MCP server closed the connection without answering.")

    async def list_tools(self) -> list[Tool]:
        tools, cursor = [], None
        for _ in range(MAX_PAGES):
            res = await self.request("tools/list", {"cursor": cursor} if cursor else {})
            if not isinstance(res, dict):
                break
            for raw in res.get("tools") or []:
                t = _tool(raw)
                if t and all(x.name != t.name for x in tools):
                    tools.append(t)
            cursor = res.get("nextCursor")
            if not cursor or len(tools) >= MAX_TOOLS:
                break
        return tools[:MAX_TOOLS]

    async def call(self, name: str, args: dict) -> CallResult:
        t0 = time.monotonic()
        res = await self.request("tools/call", {"name": name, "arguments": args})
        text, is_error = result_text(res)
        truncated = len(text) > MAX_RESULT_CHARS
        return CallResult(text=text[:MAX_RESULT_CHARS] if truncated else text, is_error=is_error, truncated=truncated,
                          ms=int((time.monotonic() - t0) * 1000))


async def list_tools(url: str, token: str = "", header: str = "", transport=None) -> list[Tool]:
    async with Session(url, token, header, transport) as s:
        return await s.list_tools()


async def call_tool(url: str, name: str, args: dict, token: str = "", header: str = "", transport=None) -> CallResult:
    async with Session(url, token, header, transport) as s:
        return await s.call(name, args)
