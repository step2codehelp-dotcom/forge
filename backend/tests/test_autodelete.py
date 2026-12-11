"""Auto-delete: the admin's switch and days, what counts as a change, what goes and what stays."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest

from .conftest import register

ADMIN = {"email": "admin@example.com", "password": "admin-test-password-123"}   # from conftest.py


@pytest.fixture()
def admin(client):
    r = client.post("/api/auth/login", json=ADMIN)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(autouse=True)
def clean(client):
    yield
    from app import appsettings
    from app.db import SessionLocal
    from app.models import AppSetting
    with SessionLocal() as db:
        db.query(AppSetting).filter(AppSetting.key.in_(("auto_delete", "auto_delete_days", "auto_delete_state"))).delete()
        db.commit()
    appsettings.clear_cache()


def new_chat(client, h, mode="agent", files=None):
    chat_id = str(uuid.uuid4())
    r = client.post("/api/chats", json={"id": chat_id, "title": f"{mode} chat", "mode": mode}, headers=h)
    assert r.status_code == 201, r.text
    client.post(f"/api/chats/{chat_id}/messages", headers=h,
                json={"id": str(uuid.uuid4()), "seq": 0, "role": "user", "content": "hello", "meta": {}})
    if files:
        assert client.post(f"/api/projects/{r.json()['project_id']}/versions", headers=h, json={"files": files}).status_code == 201
    return chat_id, r.json()["project_id"]


def age(chat_id=None, project_id=None, days=0):
    """Make a chat or a project look unchanged for `days` days."""
    from app.db import SessionLocal
    from app.models import Chat, Project
    at = datetime.now(timezone.utc) - timedelta(days=days)
    with SessionLocal() as db:
        if chat_id:
            db.get(Chat, uuid.UUID(chat_id)).updated_at = at
        if project_id:
            db.get(Project, uuid.UUID(project_id)).updated_at = at
        db.commit()


def exists(chat_id=None, project_id=None) -> bool:
    from app.db import SessionLocal
    from app.models import Chat, Project
    with SessionLocal() as db:
        return (db.get(Chat, uuid.UUID(chat_id)) if chat_id else db.get(Project, uuid.UUID(project_id))) is not None


def test_settings_and_what_people_see(client, admin):
    h, _ = register(client)
    assert client.get("/api/ai/models", headers=h).json()["auto_delete"] == {"on": False}
    r = client.patch("/api/admin/settings", headers=admin, json={"auto_delete": True, "auto_delete_days": 30})
    assert r.status_code == 200 and (r.json()["auto_delete"], r.json()["auto_delete_days"]) == (True, 30)
    assert client.patch("/api/admin/settings", headers=admin, json={"auto_delete_days": 45}).status_code == 422
    assert client.get("/api/ai/models", headers=h).json()["auto_delete"] == {"on": True, "days": 30}
    audit = client.get("/api/admin/audit", headers=admin).json()["items"]
    assert any(e["action"] == "auto_delete.on" and e["detail"]["days"] == 30 for e in audit)
    # Only the admin sees the console side.
    assert client.get("/api/admin/auto-delete", headers=h).status_code == 403


def test_what_goes_and_what_stays(client, admin):
    from app import autodelete
    h, _ = register(client)
    before = autodelete.preview(30)

    old_agent, old_agent_p = new_chat(client, h, "agent")
    age(old_agent, old_agent_p, days=40)
    old_code, old_code_p = new_chat(client, h, "code", files={"index.html": "<h1>hi</h1>"})
    age(old_code, old_code_p, days=40)
    fresh, fresh_p = new_chat(client, h, "agent")
    age(fresh, fresh_p, days=20)                         # 20 days: not yet
    files_changed, files_changed_p = new_chat(client, h, "code")
    age(files_changed, days=40)                          # the chat is old, but its files changed today
    loose = client.post("/api/projects", headers=h, json={"name": "From a template"}).json()["id"]
    age(project_id=loose, days=31)

    # The chat list says when each chat last changed, its files included.
    listed = {c["id"]: c for c in client.get("/api/chats", headers=h).json()}
    assert listed[files_changed]["changed_at"] > listed[files_changed]["updated_at"]
    assert listed[old_agent]["changed_at"] == listed[old_agent]["updated_at"]

    st = client.get("/api/admin/auto-delete?days=30", headers=admin).json()
    assert st["on"] is False and st["for_days"] == 30
    assert st["would_delete"] == {"chats": before["chats"] + 1, "projects": before["projects"] + 2}
    assert client.get("/api/admin/auto-delete?days=60", headers=admin).json()["would_delete"]["chats"] == autodelete.preview(60)["chats"]

    # Off: nothing runs, and Run now says to turn it on.
    assert autodelete.run_if_due() is None
    assert client.post("/api/admin/auto-delete/run", headers=admin).status_code == 400
    assert exists(old_agent)

    client.patch("/api/admin/settings", headers=admin, json={"auto_delete": True, "auto_delete_days": 30})
    gone = autodelete.run_if_due()
    assert gone["chats"] >= 1 and gone["projects"] >= 2
    assert not exists(old_agent) and not exists(project_id=old_agent_p)
    assert not exists(old_code) and not exists(project_id=old_code_p)
    assert not exists(project_id=loose)
    assert exists(fresh) and exists(files_changed) and exists(project_id=files_changed_p)
    assert autodelete.run_if_due() is None               # once a day
    st = client.get("/api/admin/auto-delete", headers=admin).json()
    assert st["on"] and st["days"] == 30 and st["last_run"]["chats"] == gone["chats"]
    audit = client.get("/api/admin/audit", headers=admin).json()["items"]
    assert any(e["action"] == "auto_delete.run" and e["actor"] == "Forge" for e in audit)

    # Run now works any time it is on, and finds nothing more.
    r = client.post("/api/admin/auto-delete/run", headers=admin)
    assert r.status_code == 200 and r.json() == {"chats": 0, "projects": 0}
    assert exists(fresh)
