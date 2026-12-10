import uuid

import pytest

from .conftest import register


def test_run_lifecycle_and_isolation(client, user):
    chat_id = str(uuid.uuid4())
    assert client.post("/api/chats", json={"id": chat_id, "title": "Todo", "mode": "code"}, headers=user).status_code == 201
    run_id = str(uuid.uuid4())
    r = client.post("/api/runs", headers=user, json={
        "id": run_id, "chat_id": chat_id, "goal": "Build a to-do app",
        "plan": ["Create the database", "  Backend: tasks API ", "Frontend: task list"]})
    assert r.status_code == 201, r.text
    run = r.json()
    assert run["status"] == "planning" and [s["title"] for s in run["steps"]][1] == "Backend: tasks API"
    # Creating again with the same id returns the same run.
    assert client.post("/api/runs", headers=user, json={"id": run_id, "goal": "x"}).status_code == 200

    # The plan can change while planning, then not after the run starts.
    r = client.patch(f"/api/runs/{run_id}", headers=user, json={"plan": ["Schema", "API", "UI", "README"]})
    assert len(r.json()["steps"]) == 4
    assert client.patch(f"/api/runs/{run_id}", headers=user, json={"status": "running"}).json()["status"] == "running"
    assert client.patch(f"/api/runs/{run_id}", headers=user, json={"plan": ["Other"]}).status_code == 409

    r = client.patch(f"/api/runs/{run_id}/steps/0", headers=user, json={"status": "running", "model": "forge:auto"})
    assert r.status_code == 200 and r.json()["started_at"]
    r = client.patch(f"/api/runs/{run_id}/steps/0", headers=user, json={
        "status": "done", "files_changed": ["server/db.js"], "tokens_in": 1200, "tokens_out": 3400})
    assert r.json()["finished_at"] and r.json()["files_changed"] == ["server/db.js"]
    assert client.patch(f"/api/runs/{run_id}/steps/9", headers=user, json={"status": "done"}).status_code == 404

    # Pausing keeps the reason and reset time; running again clears them.
    r = client.patch(f"/api/runs/{run_id}", headers=user, json={
        "status": "paused", "paused_reason": "quota_exceeded", "resets_at": "2026-12-10T00:00:00Z", "current_step": 1})
    assert r.json()["paused_reason"] == "quota_exceeded" and r.json()["resets_at"].startswith("2026-12-10")
    assert client.patch(f"/api/runs/{run_id}", headers=user, json={"status": "running"}).json()["paused_reason"] is None

    listed = client.get(f"/api/runs?chat_id={chat_id}", headers=user).json()
    assert [x["id"] for x in listed] == [run_id]
    assert client.get("/api/runs?status_is=running", headers=user).json()[0]["current_step"] == 1

    other, _ = register(client)
    assert client.get(f"/api/runs/{run_id}", headers=other).status_code == 404
    assert client.patch(f"/api/runs/{run_id}", headers=other, json={"status": "cancelled"}).status_code == 404
    assert client.post("/api/runs", headers=other, json={"id": run_id}).status_code == 404
    assert client.post("/api/runs", headers=other, json={"chat_id": chat_id}).status_code == 404
    assert client.get("/api/runs", headers=other).json() == []


def test_run_validation(client, user):
    assert client.post("/api/runs", headers=user, json={"plan": ["x"] * 31}).status_code == 422
    rid = client.post("/api/runs", headers=user, json={"plan": ["a"]}).json()["id"]
    assert client.patch(f"/api/runs/{rid}", headers=user, json={"status": "flying"}).status_code == 422


def test_search_off_by_default(client, user):
    assert client.get("/api/ai/models", headers=user).json()["search"] is False
    r = client.post("/api/search", headers=user, json={"query": "ev market india"})
    assert r.status_code == 503


def test_search_with_provider(client, user, monkeypatch):
    from app.routers import search as s

    async def fake(query, n):
        return "searxng", s._clean([
            {"title": "A", "url": "https://a.example/1", "snippet": "  first   result "},
            {"title": "dup", "url": "https://a.example/1"},
            {"title": "bad", "url": "javascript:alert(1)"},
            {"title": "B", "url": "https://b.example/2"}], n)

    monkeypatch.setattr(s, "run_search", fake)
    monkeypatch.setattr(s, "provider_name", lambda: "searxng")
    assert client.get("/api/ai/models", headers=user).json()["search"] is True
    r = client.post("/api/search", headers=user, json={"query": "ev market india", "max_results": 5})
    assert r.status_code == 200
    data = r.json()
    assert [x["url"] for x in data["results"]] == ["https://a.example/1", "https://b.example/2"]
    assert data["results"][0]["snippet"] == "first result"
    assert client.post("/api/search", headers=user, json={"query": "x"}).status_code == 422
