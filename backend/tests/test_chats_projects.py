import json
import uuid

from .conftest import register


def test_chat_upsert_messages_and_isolation(client, user):
    chat_id = str(uuid.uuid4())
    r = client.post("/api/chats", json={"id": chat_id, "title": "First", "mode": "code"}, headers=user)
    assert r.status_code == 201
    project_id = r.json()["project_id"]
    assert project_id

    # Same id again updates instead of duplicating.
    r = client.post("/api/chats", json={"id": chat_id, "title": "Renamed", "mode": "code"}, headers=user)
    assert r.status_code == 200 and r.json()["title"] == "Renamed"
    assert r.json()["project_id"] == project_id
    assert len(client.get("/api/chats", headers=user).json()) == 1

    m1, m2 = str(uuid.uuid4()), str(uuid.uuid4())
    assert client.post(f"/api/chats/{chat_id}/messages", headers=user,
                       json={"id": m1, "seq": 0, "role": "user", "content": "Build a to-do app"}).status_code == 201
    assert client.post(f"/api/chats/{chat_id}/messages", headers=user,
                       json={"id": m2, "seq": 1, "role": "ai", "content": "Working",
                             "meta": {"steps": [{"label": "Planning"}]}}).status_code == 201
    r = client.post(f"/api/chats/{chat_id}/messages", headers=user,
                    json={"id": m2, "seq": 1, "role": "ai", "content": "Done", "meta": {"time": "4s"}})
    assert r.status_code == 200
    msgs = client.get(f"/api/chats/{chat_id}/messages", headers=user).json()
    assert [m["content"] for m in msgs] == ["Build a to-do app", "Done"]
    assert msgs[1]["meta"] == {"time": "4s"}

    # Another user can't see, change, or overwrite this chat.
    other, _ = register(client)
    assert client.get(f"/api/chats/{chat_id}", headers=other).status_code == 404
    assert client.get(f"/api/chats/{chat_id}/messages", headers=other).status_code == 404
    assert client.post("/api/chats", json={"id": chat_id, "title": "Stolen"}, headers=other).status_code == 404
    assert client.get(f"/api/projects/{project_id}/files", headers=other).status_code == 404
    assert client.get("/api/chats", headers=other).json() == []


def test_message_version_ref_must_belong_to_chat_project(client, user):
    chat = client.post("/api/chats", json={"title": "A", "mode": "code"}, headers=user).json()
    other_chat = client.post("/api/chats", json={"title": "B", "mode": "code"}, headers=user).json()
    v = client.post(f"/api/projects/{other_chat['project_id']}/versions", headers=user,
                    json={"files": {"index.html": "<h1>B</h1>"}}).json()["version"]
    r = client.post(f"/api/chats/{chat['id']}/messages", headers=user,
                    json={"role": "ai", "content": "x", "version_ref": v["id"]})
    assert r.status_code == 422


def test_versions_dedupe_trim_restore_and_delete(client, user):
    chat = client.post("/api/chats", json={"title": "App", "mode": "code"}, headers=user).json()
    pid = chat["project_id"]
    assert client.get(f"/api/projects/{pid}/files", headers=user).json() == {"version_no": 0, "files": {}}

    r = client.post(f"/api/projects/{pid}/versions", headers=user,
                    json={"files": {"index.html": "<h1>v1</h1>", "style.css": "body{}"}})
    assert r.status_code == 201 and r.json()["version"]["version_no"] == 1

    # Saving the same content again creates nothing.
    r = client.post(f"/api/projects/{pid}/versions", headers=user, json={"files": {"index.html": "<h1>v1</h1>"}})
    assert r.status_code == 200 and r.json()["created"] is False

    # Changed files only: style.css is kept from the previous version.
    client.post(f"/api/projects/{pid}/versions", headers=user, json={"files": {"index.html": "<h1>v2</h1>"}})
    files = client.get(f"/api/projects/{pid}/files", headers=user).json()
    assert files == {"version_no": 2, "files": {"index.html": "<h1>v2</h1>", "style.css": "body{}"}}

    # Delete a file.
    client.post(f"/api/projects/{pid}/versions", headers=user, json={"deleted": ["style.css"]})
    assert client.get(f"/api/projects/{pid}/files", headers=user).json()["files"] == {"index.html": "<h1>v2</h1>"}

    # VERSIONS_KEPT=3 in tests: after v4 only v2..v4 remain.
    client.post(f"/api/projects/{pid}/versions", headers=user, json={"files": {"index.html": "<h1>v4</h1>"}})
    nos = [v["version_no"] for v in client.get(f"/api/projects/{pid}/versions", headers=user).json()]
    assert nos == [4, 3, 2]
    assert client.get(f"/api/projects/{pid}/files?version=1", headers=user).status_code == 404

    # Restore v3 (index.html v2 without style.css) as a new version.
    r = client.post(f"/api/projects/{pid}/restore/3", headers=user)
    assert r.json()["version"]["version_no"] == 5
    assert client.get(f"/api/projects/{pid}/files", headers=user).json()["files"] == {"index.html": "<h1>v2</h1>"}

    # Deleting the chat deletes its project.
    assert client.delete(f"/api/chats/{chat['id']}", headers=user).status_code == 204
    assert client.get(f"/api/projects/{pid}", headers=user).status_code == 404


def test_unused_blobs_are_cleaned_up(client, user):
    from sqlalchemy import select

    from app.db import SessionLocal
    from app.models import FileBlob

    unique = f"<p>{uuid.uuid4()}</p>"
    pid = client.post("/api/chats", json={"title": "GC"}, headers=user).json()["project_id"]
    client.post(f"/api/projects/{pid}/versions", headers=user, json={"files": {"a.html": unique}})
    with SessionLocal() as db:
        assert db.scalar(select(FileBlob.sha256).where(FileBlob.content == unique))
    client.post(f"/api/projects/{pid}/versions", headers=user, json={"files": {"a.html": "replaced"}})
    for i in range(3):  # push the old version out of the kept window
        client.post(f"/api/projects/{pid}/versions", headers=user, json={"files": {"a.html": f"r{i}"}})
    with SessionLocal() as db:
        assert db.scalar(select(FileBlob.sha256).where(FileBlob.content == unique)) is None


def test_bad_paths_and_limits(client, user):
    pid = client.post("/api/chats", json={"title": "Limits"}, headers=user).json()["project_id"]
    for bad in ["../secret", "/etc/passwd", "C:/win.ini", "a//b", "a/./b"]:
        r = client.post(f"/api/projects/{pid}/versions", headers=user, json={"files": {bad: "x"}})
        assert r.status_code == 422, bad
    r = client.post(f"/api/projects/{pid}/versions", headers=user, json={"files": {"big.txt": "x" * 3000}})
    assert r.status_code == 413  # MAX_FILE_BYTES=2000 in tests
    ok = client.post(f"/api/projects/{pid}/versions", headers=user, json={"files": {"src\\app.js": "1"}})
    assert ok.status_code == 201
    assert "src/app.js" in client.get(f"/api/projects/{pid}/files", headers=user).json()["files"]


def test_mock_stream(client, user):
    body = {"mode": "mock", "messages": [{"role": "user", "content": "Write a report"}]}
    with client.stream("POST", "/api/ai/stream", json=body, headers=user) as r:
        assert r.status_code == 200
        events = [json.loads(line[6:]) for line in r.iter_lines() if line.startswith("data: ")]
    assert events[-1]["type"] == "done"
    text = "".join(e["text"] for e in events if e["type"] == "delta")
    assert "Mock answer" in text

    code = {"mode": "mock", "purpose": "code", "messages": [{"role": "user", "content": "A timer"}]}
    with client.stream("POST", "/api/ai/stream", json=code, headers=user) as r:
        text = "".join(json.loads(l[6:]).get("text", "") for l in r.iter_lines() if l.startswith("data: "))
    assert "```html" in text and "</html>" in text

    quota = {"mode": "mock", "messages": [{"role": "user", "content": "Go [mock:quota]"}]}
    with client.stream("POST", "/api/ai/stream", json=quota, headers=user) as r:
        events = [json.loads(l[6:]) for l in r.iter_lines() if l.startswith("data: ")]
    assert events[-1]["type"] == "error" and events[-1]["code"] == "quota_exceeded" and events[-1]["resets_at"]

    assert client.post("/api/ai/stream", json=body).status_code == 401


def test_deleting_a_chat_removes_everything_it_holds(client, user):
    from sqlalchemy import func, select

    from app.db import SessionLocal
    from app.models import AgentRun, Message, RunStep

    chat_id = str(uuid.uuid4())
    pid = client.post("/api/chats", json={"id": chat_id, "title": "Todo", "mode": "code"}, headers=user).json()["project_id"]
    client.post(f"/api/chats/{chat_id}/messages", headers=user, json={"id": str(uuid.uuid4()), "seq": 0, "role": "user", "content": "Build it"})
    run_id = str(uuid.uuid4())
    assert client.post("/api/runs", headers=user, json={"id": run_id, "chat_id": chat_id, "project_id": pid,
                                                        "goal": "Build a to-do app", "plan": ["API", "UI"]}).status_code == 201
    client.post(f"/api/projects/{pid}/versions", headers=user, json={"files": {"index.html": "<h1>x</h1>"}, "run_id": run_id})

    assert client.delete(f"/api/chats/{chat_id}", headers=user).status_code == 204
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(AgentRun).where(AgentRun.goal == "Build a to-do app")) == 0
        assert db.scalar(select(func.count()).select_from(RunStep).where(RunStep.run_id == uuid.UUID(run_id))) == 0
        assert db.scalar(select(func.count()).select_from(Message).where(Message.chat_id == uuid.UUID(chat_id))) == 0
    assert client.get(f"/api/runs/{run_id}", headers=user).status_code == 404
    assert client.get(f"/api/projects/{pid}", headers=user).status_code == 404
