"""Grafana metrics (/api/metrics), the Monitoring page, and the admin console's error log."""
import base64
import json
import logging
import re

import pytest
from fastapi.testclient import TestClient

from app import errorlog, metrics
from app.routers import monitor

ADMIN = {"email": "admin@example.com", "password": "admin-test-password-123"}


@pytest.fixture()
def admin(client):
    r = client.post("/api/auth/login", json=ADMIN)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(autouse=True)
def fresh(client):
    metrics.reset_for_tests()
    monitor.per_ip._hits.clear()
    monitor.everyone._hits.clear()
    yield
    from app.db import SessionLocal
    from app.models import AppSetting, ErrorReport
    errorlog._pool.submit(lambda: None).result()
    with SessionLocal() as db:
        db.query(ErrorReport).delete()
        db.query(AppSetting).filter(AppSetting.key == metrics.TOKEN_SETTING).delete()
        db.commit()
    metrics.reset_for_tests()


def settle():
    """Error reports are written on a background thread: wait for it."""
    errorlog._pool.submit(lambda: None).result()


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


# ---------------------------------------------------------------- /api/metrics
def test_metrics_are_off_until_a_token_is_made(client, admin):
    assert client.get("/api/metrics").status_code == 404

    r = client.post("/api/admin/monitoring/token", headers=admin)
    assert r.status_code == 200
    token = r.json()["token"]
    assert token.startswith("fm_") and r.json()["endpoint"].endswith("/api/metrics")

    assert client.get("/api/metrics").status_code == 401
    assert client.get("/api/metrics", headers=bearer("fm_wrong")).status_code == 401
    ok = client.get("/api/metrics", headers=bearer(token))
    assert ok.status_code == 200 and ok.headers["content-type"].startswith("text/plain")
    body = ok.text
    assert 'forge_build_info{version="' in body
    assert 'forge_http_requests_total{method="POST",route="/api/admin/monitoring/token",status="2xx"} 1' in body
    assert "forge_http_request_duration_seconds_bucket{le=\"+Inf\"}" in body
    # Every sample line is "name{labels} number".
    for line in body.splitlines():
        assert line.startswith("# ") or re.fullmatch(r'[a-z_]+(\{[^}]*\})? -?[0-9.e+]+', line), line

    basic = base64.b64encode(f"grafana:{token}".encode()).decode()
    assert client.get("/api/metrics", headers={"Authorization": f"Basic {basic}"}).status_code == 200

    # Shown once: only a hash is stored, and the audit log never holds the token.
    assert token not in json.dumps(client.get("/api/admin/audit", headers=admin).json())
    m = client.get("/api/admin/monitoring", headers=admin).json()
    assert m["grafana"]["token_from"] == "console"
    assert m["grafana"]["scrapes_24h"] == 2 and m["grafana"]["last_scrape"]

    # A new token replaces the old one; removing it turns metrics off again.
    new = client.post("/api/admin/monitoring/token", headers=admin).json()["token"]
    g = client.get("/api/admin/monitoring", headers=admin).json()["grafana"]
    assert g["scrapes_24h"] == 0 and g["last_scrape"] is None   # "Connected" waits for the new token
    assert client.get("/api/metrics", headers=bearer(token)).status_code == 401
    assert client.get("/api/metrics", headers=bearer(new)).status_code == 200
    assert client.delete("/api/admin/monitoring/token", headers=admin).status_code == 204
    assert client.get("/api/metrics", headers=bearer(new)).status_code == 404
    actions = [e["action"] for e in client.get("/api/admin/audit", headers=admin).json()["items"]]
    assert "metrics.token_create" in actions and "metrics.token_delete" in actions


def test_monitoring_and_errors_are_for_admins_only(client, user):
    assert client.get("/api/admin/monitoring", headers=user).status_code == 403
    assert client.post("/api/admin/monitoring/token", headers=user).status_code == 403
    assert client.get("/api/admin/errors", headers=user).status_code == 403
    assert client.post("/api/admin/errors/clear", headers=user).status_code == 403


def test_ai_answers_and_the_minute_history(client, admin, user):
    token = client.post("/api/admin/monitoring/token", headers=admin).json()["token"]
    with client.stream("POST", "/api/ai/stream", headers=user,
                       json={"mode": "mock", "messages": [{"role": "user", "content": "hello"}]}) as r:
        assert r.status_code == 200
        r.read()
    body = client.get("/api/metrics", headers=bearer(token)).text
    assert 'forge_ai_answers_total{mode="mock",outcome="ok"} 1' in body
    assert re.search(r'forge_ai_tokens_total\{mode="mock",kind="out"\} [1-9]', body)

    m = client.get("/api/admin/monitoring", headers=admin).json()
    assert m["ai"]["ok"] == 1 and m["ai"]["failed"] == {}
    now = m["history"][-1]
    assert now["partial"] is True and now["ai_ok"] == 1 and now["requests"] >= 2
    assert m["live"]["answers_running"] == 0 and m["server"]["uptime_s"] >= 0


def test_dashboard_link(client, admin):
    r = client.put("/api/admin/monitoring/dashboard", headers=admin, json={"url": "javascript:alert(1)"})
    assert r.status_code == 422
    url = "https://example.grafana.net/d/forge/forge"
    assert client.put("/api/admin/monitoring/dashboard", headers=admin, json={"url": url}).status_code == 200
    assert client.get("/api/admin/monitoring", headers=admin).json()["grafana"]["dashboard_url"] == url
    assert client.put("/api/admin/monitoring/dashboard", headers=admin, json={"url": ""}).status_code == 200


# ---------------------------------------------------------------- the error log
def test_client_errors_are_masked_and_counted_once(client, admin):
    report = {"source": "web", "kind": "TypeError", "release": "1.0",
              "message": "x is undefined for ann@example.com, key sk-abcdefghijklmnop123 at row 12",
              "stack": "TypeError: x is undefined\n    at paint (https://forge.example/assets/app-1.js:10:5)",
              "where": "/app/?token=abc#chat"}
    assert client.post("/api/errors", json=report).status_code == 204
    report["message"] = report["message"].replace("row 12", "row 40")   # same error, other numbers
    assert client.post("/api/errors", json=report).status_code == 204
    settle()

    data = client.get("/api/admin/errors", headers=admin).json()
    assert len(data["errors"]) == 1 and data["last_24h"] == 1
    e = data["errors"][0]
    assert e["count"] == 2 and e["source"] == "web" and e["where"] == "/app/" and e["kind"] == "TypeError"
    text = json.dumps(data)
    assert "ann@example.com" not in text and "sk-abcdefghijklmnop123" not in text and "token=abc" not in text
    assert client.get("/api/admin/alerts", headers=admin).json()["errors_24h"] == 1

    assert client.delete(f"/api/admin/errors/{e['id']}", headers=admin).status_code == 204
    assert client.delete(f"/api/admin/errors/{e['id']}", headers=admin).status_code == 404
    assert client.get("/api/admin/errors", headers=admin).json()["errors"] == []


def test_empty_error_reports_are_refused(client, admin):
    assert client.post("/api/errors", json={}).status_code == 422
    assert client.post("/api/errors", json={"kind": "TypeError", "message": "  ", "stack": ""}).status_code == 422
    assert client.get("/api/admin/errors", headers=admin).json()["errors"] == []


def test_error_reports_are_rate_limited(client):
    codes = [client.post("/api/errors", json={"message": f"failure {i}"}).status_code for i in range(12)]
    assert codes[:10] == [204] * 10 and codes[10:] == [429, 429]
    assert client.post("/api/errors", json={"source": "phone"}).status_code == 422


def test_server_errors_and_logged_errors_go_to_the_log(admin):
    from app.main import app

    def boom():
        raise RuntimeError("broke for bob@example.com")

    app.add_api_route("/api/test-boom", boom, methods=["GET"])
    try:
        with TestClient(app, raise_server_exceptions=False) as c:
            assert c.get("/api/test-boom").status_code == 500
            try:
                raise ValueError("the provider said no")
            except ValueError:
                logging.getLogger("forge.ai").exception("AI stream failed")
            settle()
            data = c.get("/api/admin/errors", headers=admin).json()
            token = c.post("/api/admin/monitoring/token", headers=admin).json()["token"]
            body = c.get("/api/metrics", headers=bearer(token)).text
    finally:
        app.router.routes[:] = [r for r in app.router.routes if getattr(r, "path", "") != "/api/test-boom"]

    by_kind = {e["kind"]: e for e in data["errors"]}
    boom_row = by_kind["RuntimeError"]
    assert boom_row["source"] == "server" and boom_row["where"] == "GET /api/test-boom"
    assert "in boom" in boom_row["stack"] and "bob@example.com" not in json.dumps(data)
    assert by_kind["ValueError"]["where"] == "forge.ai: AI stream failed"
    assert 'forge_errors_total{source="server"} 2' in body
    assert 'route="/api/test-boom",status="5xx"' in body


def test_the_log_keeps_the_newest_errors(admin, client, monkeypatch):
    monkeypatch.setattr(errorlog, "MAX_ROWS", 3)
    for i in range(5):
        errorlog.record("server", f"Error{chr(65 + i)}", "failed", wait=True)
    kinds = [e["kind"] for e in client.get("/api/admin/errors", headers=admin).json()["errors"]]
    assert kinds == ["ErrorE", "ErrorD", "ErrorC"]
    assert client.post("/api/admin/errors/clear", headers=admin).json() == {"removed": 3}
