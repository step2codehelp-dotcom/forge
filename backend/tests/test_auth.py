import uuid

from .conftest import register


def test_health_does_not_need_login(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    assert "database" not in r.json()
    assert client.get("/api/health?db=1").json()["database"] == "ok"


def test_health_reports_database_down_with_503(client, monkeypatch):
    import app.main as main

    class Down:
        def connect(self):
            raise OSError("database unreachable")

    monkeypatch.setattr(main, "engine", Down())
    r = client.get("/api/health?db=1")
    assert r.status_code == 503
    assert r.json()["database"] == "unreachable"
    assert client.get("/api/health").status_code == 200   # the cheap check doesn't touch the database


def test_register_login_me(client):
    email = f"Mixed-{uuid.uuid4().hex[:8]}@Example.com"
    headers, data = register(client, email=email)
    assert data["user"]["email"] == email.lower()
    assert client.get("/api/me", headers=headers).json()["email"] == email.lower()

    r = client.post("/api/auth/login", json={"email": email.upper(), "password": "correct-horse-battery"})
    assert r.status_code == 200
    assert r.json()["refresh_token"] != data["refresh_token"]


def test_duplicate_email_and_short_password(client):
    email = f"dup-{uuid.uuid4().hex[:8]}@example.com"
    register(client, email=email)
    assert client.post("/api/auth/register", json={"email": email, "password": "another-password"}).status_code == 409
    assert client.post("/api/auth/register", json={"email": "x@example.com", "password": "short"}).status_code == 422


def test_wrong_password_and_lockout(client):
    email = f"lock-{uuid.uuid4().hex[:8]}@example.com"
    register(client, email=email)
    for _ in range(10):
        r = client.post("/api/auth/login", json={"email": email, "password": "wrong-password"})
        assert r.status_code == 401
    r = client.post("/api/auth/login", json={"email": email, "password": "correct-horse-battery"})
    assert r.status_code == 429


def test_no_token_or_bad_token(client):
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers={"Authorization": "Bearer nonsense"}).status_code == 401


def test_refresh_rotates_and_detects_reuse(client):
    _, data = register(client)
    first = data["refresh_token"]
    r = client.post("/api/auth/refresh", json={"refresh_token": first})
    assert r.status_code == 200
    second = r.json()["refresh_token"]
    assert client.get("/api/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"}).status_code == 200

    # Re-using the first token signs the user out everywhere, so the second stops working too.
    assert client.post("/api/auth/refresh", json={"refresh_token": first}).status_code == 401
    assert client.post("/api/auth/refresh", json={"refresh_token": second}).status_code == 401


def test_logout_revokes_refresh_token(client):
    _, data = register(client)
    assert client.post("/api/auth/logout", json={"refresh_token": data["refresh_token"]}).status_code == 204
    assert client.post("/api/auth/refresh", json={"refresh_token": data["refresh_token"]}).status_code == 401


def test_refresh_token_works_only_once_even_when_raced(client):
    from datetime import datetime, timezone

    from sqlalchemy import update

    from app.db import SessionLocal
    from app.models import RefreshToken
    from app.security import hash_token

    _, data = register(client)
    token = data["refresh_token"]
    # Simulate another request that rotated this token between our read and our update.
    with SessionLocal() as db:
        db.execute(update(RefreshToken).where(RefreshToken.token_hash == hash_token(token))
                   .values(revoked_at=datetime.now(timezone.utc)))
        db.commit()
    assert client.post("/api/auth/refresh", json={"refresh_token": token}).status_code == 401
