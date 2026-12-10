"""Admin console: the database page, backup, deleting data, and forgot-password requests."""
import json
import uuid

import pytest

from .conftest import register

pytestmark = pytest.mark.filterwarnings("ignore::DeprecationWarning")

ADMIN = {"email": "admin@example.com", "password": "admin-test-password-123"}   # from conftest.py


@pytest.fixture()
def admin(client):
    r = client.post("/api/auth/login", json=ADMIN)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(autouse=True)
def reset_limits():
    from app.ratelimit import failed_logins, forgot_requests
    forgot_requests._hits.clear()
    failed_logins._hits.clear()
    yield
    from app.db import SessionLocal
    from app.models import PasswordRequest
    with SessionLocal() as db:
        db.query(PasswordRequest).delete()
        db.commit()


def make_content(client, headers):
    """One project with a saved version, and one chat with a message in it."""
    pid = client.post("/api/projects", headers=headers, json={"name": "Demo"}).json()["id"]
    r = client.post(f"/api/projects/{pid}/versions", headers=headers,
                    json={"files": {"index.html": "<h1>hi " + uuid.uuid4().hex + "</h1>"}})
    assert r.status_code in (200, 201), r.text
    chat = client.post("/api/chats", headers=headers, json={"title": "Hello", "project_id": pid}).json()
    r = client.post(f"/api/chats/{chat['id']}/messages", headers=headers, json={"role": "user", "content": "hello"})
    assert r.status_code in (200, 201), r.text
    return pid, chat["id"]


# ---------------------------------------------------------------- access
def test_database_routes_are_admin_only(client, user):
    for method, path in (("GET", "/api/admin/database"), ("GET", "/api/admin/alerts"), ("GET", "/api/admin/database/backup"),
                         ("POST", "/api/admin/database/clear"), ("GET", "/api/admin/password-requests")):
        r = client.request(method, path, headers=user, json={} if method == "POST" else None)
        assert r.status_code == 403, (path, r.status_code)


# ---------------------------------------------------------------- database page
def test_database_page_lists_tables_with_rows_and_usage(client, admin, user):
    make_content(client, user)
    d = client.get("/api/admin/database", headers=admin).json()
    names = {t["name"]: t for t in d["tables"]}
    assert {"users", "chats", "messages", "projects", "file_blobs", "audit_log"} <= set(names)
    assert names["chats"]["rows"] >= 1 and names["chats"]["clearable"] and "messages" in names["chats"]["also"]
    assert not names["audit_log"]["clearable"] and not names["app_settings"]["clearable"]
    assert d["usage"]["size_bytes"] > 0
    assert d["usage"]["warn_percent"] == 80


def test_usage_level_warns_at_80_percent(monkeypatch):
    from app import dbusage
    monkeypatch.setattr(dbusage, "limit_bytes", lambda: 1000)
    assert dbusage.summary(500)["level"] == "ok"
    assert dbusage.summary(800)["level"] == "warn"
    assert dbusage.summary(960)["level"] == "critical"
    assert dbusage.summary(800)["percent"] == 80.0
    monkeypatch.setattr(dbusage, "limit_bytes", lambda: None)
    assert dbusage.summary(800)["level"] == "unknown"


def test_alerts_report_database_and_open_requests(client, admin):
    client.post("/api/auth/forgot", json={"email": "someone@example.com"})
    a = client.get("/api/admin/alerts", headers=admin).json()
    assert a["password_requests_open"] == 1
    assert a["database"]["size_bytes"] > 0


# ---------------------------------------------------------------- backup
def test_backup_is_one_json_file_with_every_table_but_sessions(client, admin, user):
    pid, chat_id = make_content(client, user)
    r = client.get("/api/admin/database/backup", headers=admin)
    assert r.status_code == 200
    assert "attachment" in r.headers["content-disposition"] and ".json" in r.headers["content-disposition"]
    data = json.loads(r.content)
    assert data["format"] == "forge-backup" and data["migration"]
    assert "refresh_tokens" not in data["tables"]
    chats = data["tables"]["chats"]
    ids = [row[chats["columns"].index("id")] for row in chats["rows"]]
    assert chat_id in ids
    assert pid in [row[0] for row in data["tables"]["projects"]["rows"]]
    log = client.get("/api/admin/audit", headers=admin).json()["items"]
    assert log[0]["action"] == "data.backup"


# ---------------------------------------------------------------- deleting data
def test_clear_needs_delete_and_the_admin_password(client, admin):
    r = client.post("/api/admin/database/clear", headers=admin, json={"tables": ["usage"], "confirm": "yes", "password": ADMIN["password"]})
    assert r.status_code == 400 and "DELETE" in r.json()["detail"]
    r = client.post("/api/admin/database/clear", headers=admin, json={"tables": ["usage"], "confirm": "DELETE", "password": "wrong"})
    assert r.status_code == 400 and "password" in r.json()["detail"]
    r = client.post("/api/admin/database/clear", headers=admin, json={"tables": ["audit_log"], "confirm": "DELETE", "password": ADMIN["password"]})
    assert r.status_code == 400
    r = client.post("/api/admin/database/clear", headers=admin, json={"tables": ["alembic_version"], "confirm": "DELETE", "password": ADMIN["password"]})
    assert r.status_code == 400


def test_clear_chats_keeps_projects_and_accounts(client, admin, user):
    pid, chat_id = make_content(client, user)
    r = client.post("/api/admin/database/clear", headers=admin, json={"tables": ["chats"], "confirm": "DELETE", "password": ADMIN["password"]})
    assert r.status_code == 200, r.text
    assert r.json()["deleted"]["chats"] >= 1 and r.json()["deleted"]["messages"] >= 1
    assert client.get("/api/chats", headers=user).json() == []
    assert client.get(f"/api/projects/{pid}/files", headers=user).status_code == 200
    assert client.get("/api/me", headers=user).status_code == 200
    log = client.get("/api/admin/audit", headers=admin).json()["items"]
    assert log[0]["action"] == "data.delete" and log[0]["target"] == "chats"


def test_clear_projects_removes_versions_and_unused_files(client, admin, user):
    pid, chat_id = make_content(client, user)
    r = client.post("/api/admin/database/clear", headers=admin, json={"tables": ["projects"], "confirm": "DELETE", "password": ADMIN["password"]})
    assert r.status_code == 200, r.text
    d = r.json()["deleted"]
    assert d["projects"] >= 1 and d["project_versions"] >= 1 and d["file_blobs"] >= 1
    assert client.get(f"/api/projects/{pid}/files", headers=user).status_code == 404
    chats = client.get("/api/chats", headers=user).json()
    assert [c for c in chats if c["id"] == chat_id][0]["project_id"] is None


def test_clear_users_keeps_admins(client, admin):
    headers, data = register(client)
    make_content(client, headers)
    r = client.post("/api/admin/database/clear", headers=admin, json={"tables": ["users"], "confirm": "DELETE", "password": ADMIN["password"]})
    assert r.status_code == 200, r.text
    assert r.json()["deleted"]["users"] >= 1
    users = client.get("/api/admin/users", headers=admin).json()
    assert users["total"] >= 1 and all(u["role"] == "admin" for u in users["items"])
    assert client.post("/api/auth/login", json={"email": data["user"]["email"], "password": "correct-horse-battery"}).status_code == 401
    assert client.get("/api/admin/database", headers=admin).status_code == 200   # the admin still works


def test_clear_all_deletes_everything_people_made(client, admin):
    headers, _ = register(client)
    make_content(client, headers)
    make_content(client, admin)
    client.post("/api/auth/forgot", json={"email": "x@example.com"})
    r = client.post("/api/admin/database/clear", headers=admin, json={"all": True, "confirm": "DELETE", "password": ADMIN["password"]})
    assert r.status_code == 200, r.text
    rows = {t["name"]: t["rows"] for t in client.get("/api/admin/database", headers=admin).json()["tables"]}
    for name in ("chats", "messages", "projects", "project_versions", "version_files", "file_blobs", "usage",
                 "api_keys", "password_requests", "agent_runs", "run_steps"):
        assert rows[name] == 0, name
    assert rows["users"] >= 1 and rows["audit_log"] >= 1


# ---------------------------------------------------------------- forgot password
def test_forgot_password_answers_the_same_for_any_email(client, admin):
    headers, data = register(client)
    a = client.post("/api/auth/forgot", json={"email": data["user"]["email"], "note": "lost it"})
    b = client.post("/api/auth/forgot", json={"email": "nobody-" + uuid.uuid4().hex[:6] + "@example.com"})
    assert a.status_code == b.status_code == 202
    assert a.json() == b.json()
    items = client.get("/api/admin/password-requests", headers=admin).json()["items"]
    mine = [i for i in items if i["email"] == data["user"]["email"]][0]
    assert mine["note"] == "lost it" and mine["account"]["role"] == "user"
    assert [i for i in items if i["email"].startswith("nobody-")][0]["account"] is None


def test_forgot_password_keeps_one_open_request_per_email_and_is_rate_limited(client, admin):
    for _ in range(3):
        assert client.post("/api/auth/forgot", json={"email": "Same@Example.com"}).status_code == 202
    assert client.get("/api/admin/password-requests", headers=admin).json()["open"] == 1
    client.post("/api/auth/forgot", json={"email": "other1@example.com"})
    client.post("/api/auth/forgot", json={"email": "other2@example.com"})
    r = client.post("/api/auth/forgot", json={"email": "other3@example.com"})
    assert r.status_code == 429


def test_answering_a_request_gives_a_temporary_password_that_must_be_changed(client, admin):
    headers, data = register(client)
    email = data["user"]["email"]
    client.post("/api/auth/forgot", json={"email": email})
    req = client.get("/api/admin/password-requests", headers=admin).json()["items"][0]
    r = client.post(f"/api/admin/password-requests/{req['id']}/reset", headers=admin)
    assert r.status_code == 200, r.text
    temp = r.json()["password"]
    assert client.get("/api/admin/password-requests", headers=admin).json()["open"] == 0
    # The old session can't be renewed, the old password no longer works, the temporary one does.
    assert client.post("/api/auth/refresh", json={"refresh_token": data["refresh_token"]}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "correct-horse-battery"}).status_code == 401
    login = client.post("/api/auth/login", json={"email": email, "password": temp})
    assert login.status_code == 200 and login.json()["user"]["must_change_password"] is True
    h = {"Authorization": f"Bearer {login.json()['access_token']}"}
    same = client.post("/api/auth/password", headers=h, json={"current_password": temp, "new_password": temp})
    assert same.status_code == 400
    changed = client.post("/api/auth/password", headers=h, json={"current_password": temp, "new_password": "my-own-password-9"})
    assert changed.status_code == 200 and changed.json()["user"]["must_change_password"] is False
    users = client.get("/api/admin/users?q=" + email, headers=admin).json()["items"]
    assert users[0]["must_change_password"] is False


def test_request_for_unknown_email_can_only_be_dismissed(client, admin):
    client.post("/api/auth/forgot", json={"email": "ghost@example.com"})
    req = client.get("/api/admin/password-requests", headers=admin).json()["items"][0]
    assert client.post(f"/api/admin/password-requests/{req['id']}/reset", headers=admin).status_code == 400
    r = client.post(f"/api/admin/password-requests/{req['id']}/dismiss", headers=admin)
    assert r.status_code == 200 and r.json()["status"] == "dismissed"
    assert client.get("/api/admin/password-requests", headers=admin).json()["open"] == 0


def test_users_page_reset_also_asks_for_a_new_password(client, admin):
    headers, data = register(client)
    uid = client.get("/api/me", headers=headers).json()["id"]
    temp = client.post(f"/api/admin/users/{uid}/reset-password", headers=admin).json()["password"]
    login = client.post("/api/auth/login", json={"email": data["user"]["email"], "password": temp})
    assert login.json()["user"]["must_change_password"] is True


def test_config_shows_the_support_email(client, monkeypatch):
    from app.routers import auth
    monkeypatch.setattr(auth.settings, "support_email", "help@example.com")
    assert client.get("/api/config").json()["support_email"] == "help@example.com"


def test_new_request_emails_the_team_when_set_up(client, monkeypatch):
    from app import notify
    from app.config import get_settings
    sent = []
    monkeypatch.setattr(get_settings(), "resend_api_key", "re_test")
    monkeypatch.setattr(get_settings(), "support_email", "help@example.com")
    monkeypatch.setattr(notify, "_send", lambda subject, text: sent.append((subject, text)))
    monkeypatch.setattr(notify.threading, "Thread", lambda target, args, daemon: type("T", (), {"start": lambda self: target(*args)})())
    client.post("/api/auth/forgot", json={"email": "mail-me@example.com", "note": "please"})
    client.post("/api/auth/forgot", json={"email": "mail-me@example.com"})   # same open request: no second email
    assert len(sent) == 1
    assert "mail-me@example.com" in sent[0][0] and "please" in sent[0][1]
