"""Teams: people make a team, others join with its code, chats and projects stay private until shared with it,
Can view members read and Can edit members change, one AI change at a time, and the admin's Teams page."""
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


def code_project(client, h, title="Click counter"):
    chat_id = str(uuid.uuid4())
    r = client.post("/api/chats", json={"id": chat_id, "title": title, "mode": "code"}, headers=h)
    project = r.json()["project_id"]
    client.post(f"/api/chats/{chat_id}/messages", headers=h,
                json={"id": str(uuid.uuid4()), "seq": 0, "role": "user", "content": "Build a click counter"})
    client.post(f"/api/projects/{project}/versions", headers=h, json={"files": {"index.html": "<h1>0</h1>"}})
    return chat_id, project


def make_team(client, h, name="  Class   10 B "):
    r = client.post("/api/teams", headers=h, json={"name": name})
    assert r.status_code == 201, r.text
    return r.json()


def test_create_join_roles_and_shared_work(client):
    owner, _ = register(client)
    editor, _ = register(client)
    viewer, _ = register(client)
    stranger, _ = register(client)

    team = make_team(client, owner)
    assert team["name"] == "Class 10 B" and team["role"] == "admin" and team["members"] == 1
    code = team["invite_code"]
    assert len(code) == 10 and team["join_role"] == "edit"

    # Join with the code typed loosely, or with the whole link. The link's role is what the admin picked.
    preview = client.get(f"/api/teams/join/{code.lower()}", headers=editor).json()
    assert preview["name"] == "Class 10 B" and preview["member"] is False and preview["role"] == "edit"
    assert client.post("/api/teams/join", headers=editor, json={"code": code[:5] + "-" + code[5:].lower()}).json()["role"] == "edit"
    assert client.patch(f"/api/teams/{team['id']}", headers=owner, json={"join_role": "view"}).status_code == 200
    joined = client.post("/api/teams/join", headers=viewer, json={"code": f"https://forge.example/app/#join/{code}"}).json()
    assert joined["role"] == "view" and "invite_code" not in joined
    assert client.post("/api/teams/join", headers=viewer, json={"code": "WRONGCODE1"}).status_code == 404

    # Private until shared: nobody else sees the project yet.
    chat_id, project = code_project(client, owner)
    for h in (editor, viewer):
        assert chat_id not in [c["id"] for c in client.get("/api/chats", headers=h).json()]
        assert client.get(f"/api/chats/{chat_id}/messages", headers=h).status_code == 404

    # Share with the team (owner only).
    assert client.put(f"/api/chats/{chat_id}/teams/{team['id']}", headers=editor).status_code == 404
    assert client.put(f"/api/chats/{chat_id}/teams/{team['id']}", headers=owner).status_code == 200
    mine = next(c for c in client.get("/api/chats", headers=owner).json() if c["id"] == chat_id)
    assert mine["role"] == "owner" and mine["teams"] == [team["id"]] and mine["owner"] is None
    listed = next(c for c in client.get("/api/chats", headers=editor).json() if c["id"] == chat_id)
    assert listed["role"] == "edit" and listed["owner"].endswith("@example.com") and listed["teams"] == [team["id"]]
    assert next(c for c in client.get("/api/chats", headers=viewer).json() if c["id"] == chat_id)["role"] == "view"
    assert chat_id not in [c["id"] for c in client.get("/api/chats", headers=stranger).json()]
    detail = client.get(f"/api/teams/{team['id']}", headers=viewer).json()
    assert [i["title"] for i in detail["items"]] == ["Click counter"] and len(detail["members"]) == 3
    assert "invite_code" not in detail

    # Can view: read only.
    assert client.get(f"/api/projects/{project}/files", headers=viewer).json()["files"] == {"index.html": "<h1>0</h1>"}
    assert len(client.get(f"/api/chats/{chat_id}/messages", headers=viewer).json()) == 1
    msg = {"id": str(uuid.uuid4()), "seq": 1, "role": "user", "content": "Add a reset button"}
    assert client.post(f"/api/chats/{chat_id}/messages", headers=viewer, json=msg).status_code == 403
    assert client.post(f"/api/projects/{project}/versions", headers=viewer, json={"files": {"a.js": "x"}}).status_code == 403
    assert client.post(f"/api/chats/{chat_id}/lock", headers=viewer, json={}).status_code == 403

    # Can edit: continue the chat, save versions, start runs. Not rename, delete or share it.
    assert client.post(f"/api/chats/{chat_id}/messages", headers=editor, json=msg).status_code == 201
    r = client.post(f"/api/projects/{project}/versions", headers=editor, json={"files": {"index.html": "<h1>0</h1><button>Reset</button>"}})
    assert r.status_code == 201 and r.json()["version"]["version_no"] == 2
    run = client.post("/api/runs", headers=editor, json={"chat_id": chat_id, "project_id": project, "goal": "reset", "plan": ["Add it"]})
    assert run.status_code == 201, run.text
    assert client.patch(f"/api/runs/{run.json()['id']}", headers=owner, json={"status": "done"}).status_code == 200
    same = client.post("/api/chats", headers=editor, json={"id": chat_id, "title": "Taken over", "mode": "code"})
    assert same.status_code == 200 and same.json()["title"] == "Click counter"
    assert client.patch(f"/api/chats/{chat_id}", headers=editor, json={"title": "x"}).status_code == 404
    assert client.delete(f"/api/chats/{chat_id}", headers=editor).status_code == 404
    assert client.post(f"/api/chats/{chat_id}/shares", headers=editor, json={"email": "a@example.com"}).status_code == 404
    assert client.get(f"/api/projects/{project}/files", headers=owner).json()["version_no"] == 2

    # Roles: only the admin changes them; the last admin can't step down.
    member_ids = {m["email"]: m["user_id"] for m in detail["members"]}
    viewer_id = next(m["user_id"] for m in detail["members"] if m["role"] == "view")
    owner_id = next(m["user_id"] for m in detail["members"] if m["role"] == "admin")
    assert client.patch(f"/api/teams/{team['id']}/members/{viewer_id}", headers=editor, json={"role": "edit"}).status_code == 403
    assert client.patch(f"/api/teams/{team['id']}/members/{owner_id}", headers=owner, json={"role": "edit"}).status_code == 400
    assert client.patch(f"/api/teams/{team['id']}/members/{viewer_id}", headers=owner, json={"role": "edit"}).status_code == 200
    assert client.post(f"/api/chats/{chat_id}/messages", headers=viewer,
                       json={"id": str(uuid.uuid4()), "seq": 2, "role": "user", "content": "now I can"}).status_code == 201
    assert len(member_ids) == 3

    # Removed from the team: the shared project is gone for them.
    assert client.delete(f"/api/teams/{team['id']}/members/{viewer_id}", headers=owner).status_code == 204
    assert client.get(f"/api/projects/{project}/files", headers=viewer).status_code == 404
    assert chat_id not in [c["id"] for c in client.get("/api/chats", headers=viewer).json()]

    # A new invite code: the old one stops working.
    fresh = client.post(f"/api/teams/{team['id']}/code", headers=owner).json()["invite_code"]
    assert fresh != code and client.get(f"/api/teams/join/{code}", headers=stranger).status_code == 404

    # The owner leaving would leave the team without an admin.
    assert client.delete(f"/api/teams/{team['id']}/members/{owner_id}", headers=owner).status_code == 400
    # Deleting the team: everyone's work stays with its owner, the others lose access.
    assert client.delete(f"/api/teams/{team['id']}", headers=editor).status_code == 403
    assert client.delete(f"/api/teams/{team['id']}", headers=owner).status_code == 204
    assert client.get(f"/api/chats/{chat_id}/messages", headers=editor).status_code == 404
    assert len(client.get(f"/api/chats/{chat_id}/messages", headers=owner).json()) == 3


def test_leaving_takes_your_shared_work_with_you(client):
    admin_h, admin_data = register(client)
    member, member_data = register(client)
    team = make_team(client, admin_h, "Shop")
    client.post("/api/teams/join", headers=member, json={"code": team["invite_code"]})
    chat_id, _ = code_project(client, member, "Price list")
    client.put(f"/api/chats/{chat_id}/teams/{team['id']}", headers=member)
    assert chat_id in [c["id"] for c in client.get("/api/chats", headers=admin_h).json()]
    # The team's admin can take something out of the team.
    other, _ = code_project(client, member, "Old site")
    client.put(f"/api/chats/{other}/teams/{team['id']}", headers=member)
    assert client.delete(f"/api/chats/{other}/teams/{team['id']}", headers=admin_h).status_code == 204

    me = member_data["user"]["id"]
    assert client.delete(f"/api/teams/{team['id']}/members/{me}", headers=member).status_code == 204
    assert chat_id not in [c["id"] for c in client.get("/api/chats", headers=admin_h).json()]
    assert client.get("/api/teams", headers=member).json()["teams"] == []
    # The last person leaving deletes the team.
    admin_id = admin_data["user"]["id"]
    assert client.delete(f"/api/teams/{team['id']}/members/{admin_id}", headers=admin_h).status_code == 204
    assert client.get("/api/teams", headers=admin_h).json()["teams"] == []


def test_one_ai_change_at_a_time(client):
    a, _ = register(client)
    b, _ = register(client)
    team = make_team(client, a, "Duo")
    client.post("/api/teams/join", headers=b, json={"code": team["invite_code"]})
    chat_id, _ = code_project(client, a)
    client.put(f"/api/chats/{chat_id}/teams/{team['id']}", headers=a)

    got = client.post(f"/api/chats/{chat_id}/lock", headers=a, json={"note": "Step 1 of 2: Add a reset button"}).json()
    assert got["held"] is True and got["lock"]["you"] is True
    wait = client.post(f"/api/chats/{chat_id}/lock", headers=b, json={}).json()
    assert wait["held"] is False and wait["lock"]["by"].endswith("@example.com") and wait["lock"]["note"].startswith("Step 1")
    seen = client.get(f"/api/chats/{chat_id}/live", headers=b).json()
    assert seen["lock"]["you"] is False and seen["changed_at"]
    # Renewing keeps it; dropping it lets the other person in.
    assert client.post(f"/api/chats/{chat_id}/lock", headers=a, json={"note": "Step 2 of 2"}).json()["lock"]["note"] == "Step 2 of 2"
    assert client.delete(f"/api/chats/{chat_id}/lock", headers=b).status_code == 204   # not theirs: nothing happens
    assert client.post(f"/api/chats/{chat_id}/lock", headers=b, json={}).json()["held"] is False
    assert client.delete(f"/api/chats/{chat_id}/lock", headers=a).status_code == 204
    assert client.post(f"/api/chats/{chat_id}/lock", headers=b, json={}).json()["held"] is True
    assert client.get(f"/api/chats/{chat_id}/live", headers=a).json()["lock"]["you"] is False

    # A lock nobody renews runs out.
    from datetime import timedelta

    from app.db import SessionLocal
    from app.models import ChatLock, utcnow
    with SessionLocal() as db:
        db.get(ChatLock, uuid.UUID(chat_id)).until = utcnow() - timedelta(seconds=1)
        db.commit()
    assert client.get(f"/api/chats/{chat_id}/live", headers=a).json()["lock"] is None
    assert client.post(f"/api/chats/{chat_id}/lock", headers=a, json={}).json()["held"] is True


def test_admin_teams_page_shows_numbers_only(client, admin):
    a, _ = register(client)
    b, b_data = register(client)
    team = make_team(client, a, "Robotics club")
    client.post("/api/teams/join", headers=b, json={"code": team["invite_code"]})
    chat_id, _ = code_project(client, a, "Secret robot plans")
    client.put(f"/api/chats/{chat_id}/teams/{team['id']}", headers=a)

    # b works on the team's project with Forge Cloud: the prompt counts for b and for the team.
    from app.db import SessionLocal
    from app.models import Usage
    from app.access import usage_team
    with SessionLocal() as db:
        b_id = uuid.UUID(b_data["user"]["id"])
        team_id = usage_team(db, b_id, uuid.UUID(chat_id))
        assert str(team_id) == team["id"]
        db.add(Usage(user_id=b_id, mode="platform", provider="groq", model="m", tokens_in=100, tokens_out=50, team_id=team_id))
        db.add(Usage(user_id=b_id, mode="platform", provider="groq", model="m", tokens_in=10, tokens_out=5))   # not the team's
        db.commit()

    assert client.get("/api/admin/teams", headers=a).status_code == 403
    page = client.get("/api/admin/teams", headers=admin).json()
    row = next(t for t in page["teams"] if t["id"] == team["id"])
    assert row["name"] == "Robotics club" and row["members"] == 2 and row["items"] == 1
    assert row["prompts_day"] == 1 and row["prompts_month"] == 1 and row["creator"].endswith("@example.com")
    # The team page, laid out like a person's: by day or hour, with each person's share.
    use = client.get(f"/api/admin/teams/{team['id']}/usage?period=days&days=7", headers=admin).json()
    assert use["team"]["people"] == 2 and use["team"]["shared"] == {"chats": 0, "projects": 1} and len(use["buckets"]) == 7
    assert use["totals"]["prompts"] == 1 and use["totals"]["tokens_in"] == 100 and use["former"] is None
    assert {m["id"]: m["prompts"] for m in use["members"]} == {b_data["user"]["id"]: 1, use["members"][0]["id"]: 0}
    assert use["members"][0]["role"] == "admin" and use["models"][0]["prompts"] == 1
    day = client.get(f"/api/admin/teams/{team['id']}/usage?period=day", headers=admin).json()
    assert len(day["buckets"]) == 24 and day["totals"]["prompts"] == 1
    assert client.get(f"/api/admin/teams/{team['id']}/usage", headers=a).status_code == 403
    assert client.get(f"/api/admin/teams/{uuid.uuid4()}/usage", headers=admin).status_code == 404
    assert "Secret robot plans" not in json.dumps(page) + json.dumps(use)   # numbers only

    # b leaves: their use stays with the team, shown apart from the people still in it.
    client.delete(f"/api/teams/{team['id']}/members/{b_data['user']['id']}", headers=b)
    use = client.get(f"/api/admin/teams/{team['id']}/usage", headers=admin).json()
    assert use["totals"]["prompts"] == 1 and use["former"]["prompts"] == 1 and len(use["members"]) == 1

    assert client.delete(f"/api/admin/teams/{team['id']}", headers=admin).status_code == 204
    assert client.get("/api/teams", headers=b).json()["teams"] == []
    assert len(client.get(f"/api/chats/{chat_id}/messages", headers=a).json()) == 1
    audit = client.get("/api/admin/audit", headers=admin).json()["items"][0]
    assert audit["action"] == "team.delete" and audit["target"] == "Robotics club"
