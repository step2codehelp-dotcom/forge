"""Online MCP servers (Settings → Tools): the small client and the routes, against a pretend MCP server."""
import asyncio
import json

import httpx
import pytest

from app import appsettings
from app.ai import mcp
from app.config import get_settings
from app.routers import mcp as routes

from .conftest import register

URL = "https://tools.example.com/mcp"
TOOLS = [
    {"name": "get_weather", "description": "Today's weather for a city.",
     "inputSchema": {"type": "object", "properties": {"city": {"type": "string", "description": "City name"}}, "required": ["city"]},
     "annotations": {"readOnlyHint": True}},
    {"name": "create_note", "description": "Save a note.", "inputSchema": {"type": "object", "properties": {"text": {"type": ["string", "null"]}}},
     "annotations": {"destructiveHint": False}},
    {"name": "delete_all", "description": "Delete every note.", "annotations": {"readOnlyHint": True, "destructiveHint": True}},
]


def fake_server(sse=False, token=None, seen=None):
    """A pretend MCP server: JSON or Server-Sent Events answers, an optional token, and a session id to send back."""
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request)
        if token and request.headers.get("authorization") != "Bearer " + token:
            return httpx.Response(401, json={"error": "unauthorized"})
        if request.method == "DELETE":
            return httpx.Response(200)
        body = json.loads(request.content)
        method = body.get("method")
        if method != "initialize" and request.headers.get("mcp-session-id") != "s-1":
            return httpx.Response(400, json={"error": "no session"})
        if "id" not in body:
            return httpx.Response(202)
        if method == "initialize":
            result = {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}}, "serverInfo": {"name": "fake", "version": "1"}}
        elif method == "tools/list":
            result = {"tools": TOOLS}
        elif method == "tools/call":
            p = body["params"]
            if p["name"] == "get_weather":
                result = {"content": [{"type": "text", "text": f"Sunny in {p['arguments'].get('city')}, 31°C"}]}
            else:
                result = {"content": [{"type": "text", "text": "Not allowed"}], "isError": True}
        else:
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "error": {"code": -32601, "message": "no such method"}})
        msg = {"jsonrpc": "2.0", "id": body["id"], "result": result}
        headers = {"Mcp-Session-Id": "s-1"} if method == "initialize" else {}
        if sse:
            text = 'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\n' + "data: " + json.dumps(msg) + "\n\n"
            return httpx.Response(200, text=text, headers={**headers, "Content-Type": "text/event-stream"})
        return httpx.Response(200, json=msg, headers=headers)
    return httpx.MockTransport(handler)


def run(coro):
    return asyncio.run(coro)


@pytest.mark.parametrize("sse", [False, True])
def test_the_client_lists_tools_and_calls_one(sse):
    seen = []
    tools = run(mcp.list_tools(URL, "secret-token", transport=fake_server(sse, "secret-token", seen)))
    assert [t.name for t in tools] == ["get_weather", "create_note", "delete_all"]
    assert tools[0].params == {"city": {"type": "string", "description": "City name", "required": True}}
    assert tools[1].params == {"text": {"type": "string"}}, "a [type, null] list is its real type"
    assert (tools[0].read_only, tools[2].destructive) == (True, True)
    assert seen[0].headers["authorization"] == "Bearer secret-token"
    assert seen[1].headers["mcp-session-id"] == "s-1", "the session id goes back with every request"
    assert seen[-1].method == "DELETE", "the session is ended"
    r = run(mcp.call_tool(URL, "get_weather", {"city": "Chennai"}, "secret-token", transport=fake_server(sse, "secret-token")))
    assert (r.text, r.is_error, r.truncated) == ("Sunny in Chennai, 31°C", False, False)
    bad = run(mcp.call_tool(URL, "create_note", {}, "secret-token", transport=fake_server(sse, "secret-token")))
    assert (bad.text, bad.is_error) == ("Not allowed", True)


def test_a_custom_header_carries_the_token_as_it_is():
    seen = []
    run(mcp.list_tools(URL, "abc123", "X-API-Key", transport=fake_server(seen=seen)))
    assert seen[0].headers["x-api-key"] == "abc123" and "authorization" not in seen[0].headers


def test_problems_are_explained():
    with pytest.raises(mcp.McpError) as e:
        run(mcp.list_tools(URL, "wrong", transport=fake_server(token="secret-token")))
    assert e.value.kind == "auth" and "token" in str(e.value)
    page = httpx.MockTransport(lambda r: httpx.Response(200, text="<html>hello</html>", headers={"Content-Type": "text/html"}))
    with pytest.raises(mcp.McpError, match="didn't answer with MCP"):
        run(mcp.list_tools(URL, transport=page))
    moved = httpx.MockTransport(lambda r: httpx.Response(302, headers={"Location": "http://169.254.169.254/"}))
    with pytest.raises(mcp.McpError, match="another address"):
        run(mcp.list_tools(URL, transport=moved))
    huge = httpx.MockTransport(lambda r: httpx.Response(200, content=b"x" * (mcp.MAX_BYTES + 10), headers={"Content-Type": "application/json"}))
    with pytest.raises(mcp.McpError, match="too large"):
        run(mcp.list_tools(URL, transport=huge))
    old = httpx.MockTransport(lambda r: httpx.Response(405))
    with pytest.raises(mcp.McpError, match="older SSE"):
        run(mcp.list_tools("https://tools.example.com/sse", transport=old))


def test_private_and_plain_http_addresses_are_refused_on_a_live_server(monkeypatch):
    monkeypatch.setattr(get_settings(), "allow_private_urls", False)
    ok = fake_server()
    with pytest.raises(mcp.McpError, match="https"):
        run(mcp.list_tools("http://tools.example.com/mcp", transport=ok))
    with pytest.raises(mcp.McpError, match="private network"):
        run(mcp.list_tools("https://127.0.0.1/mcp", transport=ok))
    assert mcp._private("10.0.0.5") and mcp._private("::ffff:192.168.1.2") and not mcp._private("8.8.8.8")


def test_results_become_text_for_the_model():
    text, err = mcp.result_text({"content": [{"type": "text", "text": "a"}, {"type": "image", "data": "..."},
                                             {"type": "resource", "resource": {"uri": "file:///x", "text": "b"}}]})
    assert text == "a\n\n[image the tool returned; Forge can't show it here]\n\nb" and not err
    assert mcp.result_text({"content": [], "structuredContent": {"n": 1}}) == ('{"n": 1}', False)
    big = httpx.MockTransport(lambda r: fake_server().handler(r) if json.loads(r.content or b"{}").get("method") != "tools/call" else
                              httpx.Response(200, json={"jsonrpc": "2.0", "id": json.loads(r.content)["id"],
                                                        "result": {"content": [{"type": "text", "text": "z" * 20000}]}}))
    r = run(mcp.call_tool(URL, "get_weather", {}, transport=big))
    assert len(r.text) == mcp.MAX_RESULT_CHARS and r.truncated


def test_servers_are_added_listed_used_and_removed(client, user, monkeypatch):
    monkeypatch.setattr(routes, "TRANSPORT", fake_server(token="secret-token"))
    r = client.post("/api/mcp/servers", json={"name": "My Notes", "url": URL, "token": "wrong"}, headers=user)
    assert r.status_code == 400 and "token" in r.json()["detail"], "saved only when Forge could connect"
    r = client.post("/api/mcp/servers", json={"name": "My Notes", "url": URL, "token": "secret-token"}, headers=user)
    assert r.status_code == 201, r.text
    s = r.json()
    assert (s["slug"], s["token"], s["last4"], len(s["tools"]), s["enabled"]) == ("my_notes", True, "oken", 3, True)
    assert "secret-token" not in r.text, "the token never comes back"
    assert client.post("/api/mcp/servers", json={"name": "Again", "url": URL, "token": "secret-token"}, headers=user).status_code == 409
    for bad in ("Host", "Content-Length", "X-Forwarded-For", "bad header"):
        r = client.post("/api/mcp/servers", json={"name": "H", "url": URL + "?h", "token": "secret-token", "header": bad}, headers=user)
        assert r.status_code == 422, bad
    listed = client.get("/api/mcp/servers", headers=user).json()
    assert listed["allowed"] is True and [x["id"] for x in listed["servers"]] == [s["id"]]
    other, _ = register(client)
    assert client.get("/api/mcp/servers", headers=other).json()["servers"] == []
    assert client.post(f"/api/mcp/servers/{s['id']}/call", json={"tool": "get_weather", "args": {}}, headers=other).status_code == 404

    r = client.post(f"/api/mcp/servers/{s['id']}/call", json={"tool": "get_weather", "args": {"city": "Madurai"}}, headers=user)
    assert r.json() == {"ok": True, "text": "Sunny in Madurai, 31°C", "is_error": False, "truncated": False, "ms": r.json()["ms"]}
    assert client.post(f"/api/mcp/servers/{s['id']}/call", json={"tool": "nope", "args": {}}, headers=user).status_code == 404
    big = {"text": "x" * (routes.MAX_ARGS + 1)}
    assert client.post(f"/api/mcp/servers/{s['id']}/call", json={"tool": "get_weather", "args": big}, headers=user).status_code == 413
    # Only read-only tools that delete nothing can be always allowed.
    r = client.patch(f"/api/mcp/servers/{s['id']}", json={"allowed": ["get_weather", "create_note", "delete_all"]}, headers=user)
    assert r.json()["allowed"] == ["get_weather"]
    r = client.patch(f"/api/mcp/servers/{s['id']}", json={"enabled": False}, headers=user)
    assert r.json()["enabled"] is False
    assert client.post(f"/api/mcp/servers/{s['id']}/call", json={"tool": "get_weather", "args": {}}, headers=user).status_code == 409
    assert client.post(f"/api/mcp/servers/{s['id']}/refresh", headers=user).json()["allowed"] == ["get_weather"]
    # A failed call is an answer the model can read, not a crash.
    monkeypatch.setattr(routes, "TRANSPORT", fake_server(token="rotated"))
    client.patch(f"/api/mcp/servers/{s['id']}", json={"enabled": True}, headers=user)
    r = client.post(f"/api/mcp/servers/{s['id']}/call", json={"tool": "get_weather", "args": {}}, headers=user).json()
    assert r["ok"] is False and r["kind"] == "auth"
    assert client.delete(f"/api/mcp/servers/{s['id']}", headers=user).status_code == 204
    assert client.get("/api/mcp/servers", headers=user).json()["servers"] == []


def test_the_admin_can_turn_tools_off(client, user, monkeypatch):
    monkeypatch.setattr(routes, "TRANSPORT", fake_server())
    appsettings.save({"allow_mcp": False})
    try:
        r = client.post("/api/mcp/servers", json={"name": "Notes", "url": URL}, headers=user)
        assert r.status_code == 403 and "turned tools" in r.json()["detail"]
        assert client.get("/api/mcp/servers", headers=user).json()["allowed"] is False
        assert client.get("/api/ai/models", headers=user).json()["allow_mcp"] is False
    finally:
        appsettings.save({"allow_mcp": True})
    assert client.post("/api/mcp/servers", json={"name": "Notes", "url": URL}, headers=user).status_code == 201
