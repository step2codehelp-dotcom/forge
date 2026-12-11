"""Share: view-only access by email. Only people given access can open it, nobody but the owner can change it,
and the admin can turn sharing off."""
import json
import uuid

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
        db.query(AppSetting).filter(AppSetting.key == "allow_share").delete()
        db.commit()
    appsettings.clear_cache()


def agent_chat(client, h):
    chat_id = str(uuid.uuid4())
    r = client.post("/api/chats", json={"id": chat_id, "title": "EV market deck", "mode": "agent"}, headers=h)
    project = r.json()["project_id"]
    for seq, (role, text) in enumerate((("user", "Make a deck on EVs"), ("ai", "Here is your deck."))):
        client.post(f"/api/chats/{chat_id}/messages", headers=h,
                    json={"id": str(uuid.uuid4()), "seq": seq, "role": role, "content": text, "meta": {"kind": "x"}})
    ws = json.dumps({"slides": [{"title": "EVs in India"}], "doc": "# Report"})
    client.post(f"/api/projects/{project}/versions", headers=h, json={"files": {".forge/workspace.json": ws}})
    return chat_id, project


def friend_email():
    return f"friend-{uuid.uuid4().hex[:8]}@example.com"


def test_share_with_someone_who_signs_up_later(client):
    owner, _ = register(client)
    chat_id, project = agent_chat(client, owner)
    email = friend_email()
    r = client.post(f"/api/chats/{chat_id}/shares", headers=owner, json={"email": "  " + email.upper() + " "})
    assert r.status_code == 200 and r.json()["people"] == [{"email": email, "has_account": False, "added_at": r.json()["people"][0]["added_at"]}]

    friend, _ = register(client, email=email)          # signs up after being given access
    listed = client.get("/api/shared", headers=friend).json()
    assert listed["on"] is True and [i["id"] for i in listed["items"]] == [chat_id]
    assert listed["items"][0]["mode"] == "agent" and listed["items"][0]["owner"].endswith("@example.com")
    assert client.get(f"/api/chats/{chat_id}/shares", headers=owner).json()["people"][0]["has_account"] is True

    data = client.get(f"/api/shared/{chat_id}", headers=friend).json()
    assert data["chat"]["title"] == "EV market deck" and [m["content"] for m in data["messages"]] == ["Make a deck on EVs", "Here is your deck."]
    assert json.loads(data["files"][".forge/workspace.json"])["slides"][0]["title"] == "EVs in India"

    # View only: the friend can't change, list or rate anything of the owner's.
    ai_msg = data["messages"][1]["id"]
    assert client.post(f"/api/chats/{chat_id}/messages", headers=friend,
                       json={"id": str(uuid.uuid4()), "seq": 9, "role": "user", "content": "hi"}).status_code == 404
    assert client.post("/api/chats", headers=friend, json={"id": chat_id, "title": "mine now", "mode": "agent"}).status_code == 404
    assert client.get(f"/api/chats/{chat_id}/messages", headers=friend).status_code == 404
    assert client.post(f"/api/projects/{project}/versions", headers=friend, json={"files": {"a.txt": "x"}}).status_code == 404
    assert client.get(f"/api/projects/{project}/files", headers=friend).status_code == 404
    assert client.delete(f"/api/chats/{chat_id}", headers=friend).status_code == 404
    assert client.put(f"/api/feedback/{ai_msg}", headers=friend, json={"rating": "up", "source": "platform"}).status_code == 404
    assert client.post(f"/api/chats/{chat_id}/shares", headers=friend, json={"email": friend_email()}).status_code == 404
    assert client.get(f"/api/chats/{chat_id}/shares", headers=friend).status_code == 404

    # Remove access: gone from the list, and the link stops working.
    assert client.delete(f"/api/chats/{chat_id}/shares/{email.upper()}", headers=owner).status_code == 204
    assert client.get("/api/shared", headers=friend).json()["items"] == []
    r = client.get(f"/api/shared/{chat_id}", headers=friend)
    assert r.status_code == 404 and "Ask the owner" in r.json()["detail"]


def test_only_people_given_access(client):
    owner, odata = register(client)
    chat_id, _ = agent_chat(client, owner)
    stranger, _ = register(client)
    r = client.get(f"/api/shared/{chat_id}", headers=stranger)
    assert r.status_code == 404 and "Ask the owner" in r.json()["detail"]
    assert client.get(f"/api/shared/{uuid.uuid4()}", headers=stranger).status_code == 404
    assert client.get(f"/api/shared/{chat_id}", headers=owner).status_code == 404   # your own: open it normally
    assert client.get(f"/api/shared/{chat_id}").status_code == 401
    assert client.post(f"/api/chats/{chat_id}/shares", headers=owner, json={"email": "not-an-email"}).status_code == 422
    assert client.post(f"/api/chats/{chat_id}/shares", headers=owner, json={"email": odata["user"]["email"]}).status_code == 400
    email = friend_email()
    for _ in range(2):   # adding the same person twice is fine
        assert len(client.post(f"/api/chats/{chat_id}/shares", headers=owner, json={"email": email}).json()["people"]) == 1
    friend, _ = register(client, email=email)
    assert client.get(f"/api/shared/{chat_id}", headers=friend).status_code == 200
    # Deleting the chat ends the share.
    assert client.delete(f"/api/chats/{chat_id}", headers=owner).status_code == 204
    assert client.get("/api/shared", headers=friend).json()["items"] == []
    assert client.get(f"/api/shared/{chat_id}", headers=friend).status_code == 404


def test_admin_can_turn_sharing_off(client, admin):
    owner, _ = register(client)
    chat_id, _ = agent_chat(client, owner)
    email = friend_email()
    client.post(f"/api/chats/{chat_id}/shares", headers=owner, json={"email": email})
    friend, _ = register(client, email=email)
    assert client.get("/api/ai/models", headers=owner).json()["allow_share"] is True

    assert client.patch("/api/admin/settings", headers=admin, json={"allow_share": False}).json()["allow_share"] is False
    assert client.get("/api/ai/models", headers=owner).json()["allow_share"] is False
    r = client.post(f"/api/chats/{chat_id}/shares", headers=owner, json={"email": friend_email()})
    assert r.status_code == 403 and "turned off sharing" in r.json()["detail"]
    assert client.get("/api/shared", headers=friend).json() == {"on": False, "items": []}
    assert client.get(f"/api/shared/{chat_id}", headers=friend).status_code == 403
    assert client.get(f"/api/chats/{chat_id}/shares", headers=owner).status_code == 200   # the owner still sees who
    assert client.delete(f"/api/chats/{chat_id}/shares/{email}", headers=owner).status_code == 204   # and can remove

    client.patch("/api/admin/settings", headers=admin, json={"allow_share": True})
    assert client.get(f"/api/shared/{chat_id}", headers=friend).status_code == 404   # removed while off
