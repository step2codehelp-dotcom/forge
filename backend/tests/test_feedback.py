"""Thumbs up and down on answers: only for your own answers, one rating per answer, and the admin's counts."""
import uuid

import pytest

from .conftest import register

ADMIN = {"email": "admin@example.com", "password": "admin-test-password-123"}   # from conftest.py


@pytest.fixture()
def admin(client):
    r = client.post("/api/auth/login", json=ADMIN)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def chat_with_answer(client, h, mode="agent", text="Here is your answer."):
    chat_id, user_msg, ai_msg = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    assert client.post("/api/chats", json={"id": chat_id, "title": "Test", "mode": mode}, headers=h).status_code in (200, 201)
    for seq, (mid, role, content) in enumerate(((user_msg, "user", "a secret question"), (ai_msg, "ai", text))):
        r = client.post(f"/api/chats/{chat_id}/messages", headers=h,
                        json={"id": mid, "seq": seq, "role": role, "content": content, "model": "forge:auto", "meta": {}})
        assert r.status_code in (200, 201), r.text
    return chat_id, user_msg, ai_msg


def admin_counts(client, admin):
    r = client.get("/api/admin/feedback?days=7", headers=admin)
    assert r.status_code == 200, r.text
    return r.json()


def test_rate_change_and_remove(client, admin):
    h, _ = register(client)
    before = admin_counts(client, admin)["total"]
    _, _, ai_msg = chat_with_answer(client, h, mode="code")
    body = {"rating": "down", "reason": "format", "source": "platform", "model": "Groq · Llama 3.3 70B"}
    r = client.put(f"/api/feedback/{ai_msg}", json=body, headers=h)
    assert r.status_code == 200 and r.json() == {"rating": "down", "reason": "format"}
    assert client.put(f"/api/feedback/{ai_msg}", json=body, headers=h).status_code == 200   # the same click again
    data = admin_counts(client, admin)
    assert data["total"]["down"] == before["down"] + 1 and data["total"]["reasons"]["format"] == before["reasons"]["format"] + 1
    assert data["modes"]["code"]["down"] >= 1
    m = next(x for x in data["models"] if x["model"] == "Groq · Llama 3.3 70B")
    assert m["source_name"] == "Forge Cloud" and m["down"] >= 1
    assert data["series"][-1]["date"] == data["today"] and len(data["series"]) == 7

    # Change it to a thumbs up: the reason goes, and it still counts once.
    r = client.put(f"/api/feedback/{ai_msg}", json=dict(body, rating="up"), headers=h)
    assert r.json() == {"rating": "up", "reason": None}
    data = admin_counts(client, admin)
    assert data["total"]["down"] == before["down"] and data["total"]["up"] == before["up"] + 1

    assert client.delete(f"/api/feedback/{ai_msg}", headers=h).status_code == 204
    assert admin_counts(client, admin)["total"]["up"] == before["up"]


def test_only_your_own_answers(client):
    h, _ = register(client)
    other, _ = register(client)
    _, user_msg, ai_msg = chat_with_answer(client, h)
    body = {"rating": "up", "source": "byok", "model": "OpenAI · gpt-4o"}
    assert client.put(f"/api/feedback/{ai_msg}", json=body, headers=other).status_code == 404
    assert client.put(f"/api/feedback/{user_msg}", json=body, headers=h).status_code == 404   # your own question
    assert client.put(f"/api/feedback/{uuid.uuid4()}", json=body, headers=h).status_code == 404
    assert client.put(f"/api/feedback/{ai_msg}", json=dict(body, rating="meh"), headers=h).status_code == 422
    assert client.put(f"/api/feedback/{ai_msg}", json=dict(body, reason="rude"), headers=h).status_code == 422
    assert client.put(f"/api/feedback/{ai_msg}", json=body).status_code == 401


def test_no_text_is_kept_and_admin_only(client, admin):
    h, _ = register(client)
    chat_id, _, ai_msg = chat_with_answer(client, h, text="TOP-SECRET-ANSWER")
    client.put(f"/api/feedback/{ai_msg}", json={"rating": "down", "reason": "wrong", "source": "platform",
                                               "model": "  Forge   Cloud ·\tAuto  "}, headers=h)
    from app.db import SessionLocal
    from app.models import Feedback
    with SessionLocal() as db:
        fb = db.query(Feedback).filter(Feedback.message_id == uuid.UUID(ai_msg)).one()
        assert fb.model == "Forge Cloud · Auto" and fb.mode == "agent"
        assert not any("SECRET" in str(getattr(fb, c.name)) for c in Feedback.__table__.columns)
    assert client.get("/api/admin/feedback", headers=h).status_code == 403
    # Deleting the chat keeps the rating (it holds no text); deleting the person removes it.
    assert client.delete(f"/api/chats/{chat_id}", headers=h).status_code == 204
    with SessionLocal() as db:
        assert db.query(Feedback).filter(Feedback.message_id == uuid.UUID(ai_msg)).count() == 1
