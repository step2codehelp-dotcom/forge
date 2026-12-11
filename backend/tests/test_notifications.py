"""The bell: shared with you, shared with your team, someone joined your team, your role changed, you were removed,
the team was deleted. Each person sees only their own, and can mark them read."""
from .conftest import register


def bell(client, h):
    r = client.get("/api/notifications", headers=h)
    assert r.status_code == 200
    return r.json()


def test_notifications(client):
    owner, od = register(client)
    friend, fd = register(client)
    other, _ = register(client)
    assert bell(client, friend) == {"items": [], "unread": 0}
    assert client.get("/api/notifications").status_code == 401

    # Shared with you by email.
    chat = client.post("/api/chats", headers=owner, json={"title": "Budget plan", "mode": "agent"}).json()
    assert client.post(f"/api/chats/{chat['id']}/shares", headers=owner, json={"email": fd["user"]["email"]}).status_code == 200
    b = bell(client, friend)
    assert b["unread"] == 1
    n = b["items"][0]
    assert (n["kind"], n["actor"], n["chat_id"], n["title"], n["mode"], n["read"]) == \
        ("shared", od["user"]["email"], chat["id"], "Budget plan", "agent", False)
    # Taking access away and giving it again soon after doesn't ring twice.
    client.delete(f"/api/chats/{chat['id']}/shares/{fd['user']['email']}", headers=owner)
    client.post(f"/api/chats/{chat['id']}/shares", headers=owner, json={"email": fd["user"]["email"]})
    assert bell(client, friend)["unread"] == 1
    # An email with no account yet: nothing to ring.
    assert client.post(f"/api/chats/{chat['id']}/shares", headers=owner, json={"email": "nobody-yet@example.com"}).status_code == 200

    # Someone joins your team: its admins hear about it.
    team = client.post("/api/teams", headers=owner, json={"name": "Study group"}).json()
    client.post("/api/teams/join", headers=friend, json={"code": team["invite_code"]})
    joined = bell(client, owner)["items"][0]
    assert (joined["kind"], joined["actor"], joined["team"], joined["team_id"]) == ("joined", fd["user"]["email"], "Study group", team["id"])

    # Shared with your team: everyone in it but the person who shared it.
    proj = client.post("/api/chats", headers=owner, json={"title": "Click counter", "mode": "code"}).json()
    client.put(f"/api/chats/{proj['id']}/teams/{team['id']}", headers=owner)
    n = bell(client, friend)["items"][0]
    assert (n["kind"], n["title"], n["team"], n["mode"]) == ("team_shared", "Click counter", "Study group", "code")
    assert all(x["kind"] != "team_shared" for x in bell(client, owner)["items"])

    # Your role changed.
    client.patch(f"/api/teams/{team['id']}/members/{fd['user']['id']}", headers=owner, json={"role": "view"})
    n = bell(client, friend)["items"][0]
    assert (n["kind"], n["role"]) == ("role", "view")

    # Others never see your bell.
    assert bell(client, other) == {"items": [], "unread": 0}

    # Marking read: one, then all.
    b = bell(client, friend)
    assert b["unread"] == 3
    r = client.post("/api/notifications/read", headers=friend, json={"ids": [b["items"][0]["id"]]})
    assert r.json()["unread"] == 2
    assert client.post("/api/notifications/read", headers=other, json={"ids": [b["items"][1]["id"]]}).json()["unread"] == 0
    assert bell(client, friend)["unread"] == 2   # someone else can't mark yours
    assert client.post("/api/notifications/read", headers=friend, json={}).json()["unread"] == 0
    assert all(x["read"] for x in bell(client, friend)["items"])

    # Removed from the team, and later the team is deleted: the name is kept, the link isn't.
    client.delete(f"/api/teams/{team['id']}/members/{fd['user']['id']}", headers=owner)
    n = bell(client, friend)["items"][0]
    assert (n["kind"], n["team"], n["team_id"]) == ("removed", "Study group", None)
    client.post("/api/teams/join", headers=friend, json={"code": team["invite_code"]})
    client.delete(f"/api/teams/{team['id']}", headers=owner)
    n = bell(client, friend)["items"][0]
    assert (n["kind"], n["team"], n["team_id"]) == ("team_deleted", "Study group", None)

    # A deleted chat takes its lines with it.
    client.delete(f"/api/chats/{chat['id']}", headers=owner)
    assert all(x["chat_id"] != chat["id"] for x in bell(client, friend)["items"])
