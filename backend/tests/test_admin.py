"""Admin console: the admin account, access checks, users, limits, sign-up, maintenance and Forge Cloud keys/models."""
import json
import uuid

import pytest

from . import fake_provider
from .conftest import register

pytestmark = pytest.mark.filterwarnings("ignore::DeprecationWarning")

ADMIN = {"email": "admin@example.com", "password": "admin-test-password-123"}   # from conftest.py


@pytest.fixture(scope="module")
def fake():
    server, url = fake_provider.start()
    yield url
    server.shutdown()


@pytest.fixture()
def admin(client):
    r = client.post("/api/auth/login", json=ADMIN)
    assert r.status_code == 200, r.text
    assert r.json()["user"]["role"] == "admin"
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(autouse=True)
def clean_admin_state(client):
    """Each test starts with default settings and no Forge Cloud keys or models."""
    yield
    from app import appsettings
    from app.ai import limits, platform
    from app.db import SessionLocal
    from app.models import AppSetting, PlatformKey, PlatformModelRow
    with SessionLocal() as db:
        db.query(PlatformModelRow).delete()
        db.query(PlatformKey).delete()
        db.query(AppSetting).delete()
        db.commit()
    appsettings.clear_cache()
    platform.clear_cache()
    limits.cooldowns.clear()
    limits.streams.active.clear()


def stream(client, headers, **body):
    body.setdefault("messages", [{"role": "user", "content": body.pop("prompt", "hello")}])
    with client.stream("POST", "/api/ai/stream", json=body, headers=headers) as r:
        assert r.status_code == 200, r.read()
        return [json.loads(line[6:]) for line in r.iter_lines() if line.startswith("data: ")]


def user_id_of(client, headers):
    return client.get("/api/me", headers=headers).json()["id"]


# ---------------------------------------------------------------- the admin account and access
def test_admin_account_is_created_from_settings_and_nobody_else_gets_in(client, admin, user):
    me = client.get("/api/me", headers=admin).json()
    assert me["role"] == "admin" and me["email"] == ADMIN["email"]
    assert client.get("/api/me", headers=user).json()["role"] == "user"
    for method, path in (("get", "/api/admin/overview"), ("get", "/api/admin/users"), ("get", "/api/admin/health"),
                         ("patch", "/api/admin/settings"), ("get", "/api/admin/providers")):
        assert getattr(client, method)(path, headers=user, **({"json": {}} if method == "patch" else {})).status_code == 403
        assert getattr(client, method)(path, **({"json": {}} if method == "patch" else {})).status_code == 401
    assert client.get("/api/admin/overview", headers=admin).status_code == 200


def test_start_up_takes_over_a_registered_address_and_reset_works(client, monkeypatch):
    from app import bootstrap
    from app.config import get_settings
    s = get_settings()
    email = f"boss-{uuid.uuid4().hex[:8]}@example.com"
    _, data = register(client, email=email, password="squatter-password")
    monkeypatch.setattr(s, "admin_email", email)
    monkeypatch.setattr(s, "admin_password", "operator-password-1")
    assert bootstrap.ensure_admin() == "promoted"
    # The person who registered first is signed out and their password no longer works.
    assert client.post("/api/auth/refresh", json={"refresh_token": data["refresh_token"]}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "squatter-password"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "operator-password-1"}).json()["user"]["role"] == "admin"
    # Later starts leave a password changed in the console alone, unless ADMIN_PASSWORD_RESET is on.
    monkeypatch.setattr(s, "admin_password", "another-password-2")
    assert bootstrap.ensure_admin() == "ready"
    assert client.post("/api/auth/login", json={"email": email, "password": "another-password-2"}).status_code == 401
    monkeypatch.setattr(s, "admin_password_reset", True)
    assert bootstrap.ensure_admin() == "reset"
    assert client.post("/api/auth/login", json={"email": email, "password": "another-password-2"}).status_code == 200


def test_change_password_signs_out_other_sessions(client):
    email = f"pw-{uuid.uuid4().hex[:8]}@example.com"
    headers, first = register(client, email=email, password="old-password-1")
    r = client.post("/api/auth/password", headers=headers, json={"current_password": "wrong", "new_password": "new-password-2"})
    assert r.status_code == 400
    r = client.post("/api/auth/password", headers=headers, json={"current_password": "old-password-1", "new_password": "new-password-2"})
    assert r.status_code == 200 and r.json()["access_token"]
    assert client.post("/api/auth/refresh", json={"refresh_token": first["refresh_token"]}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": "new-password-2"}).status_code == 200


# ---------------------------------------------------------------- users
def test_admin_creates_resets_turns_off_and_deletes_users(client, admin):
    email = f"new-{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/admin/users", headers=admin, json={"email": email})
    assert r.status_code == 201
    temp = r.json()["password"]
    assert temp and len(temp) >= 12
    uid = r.json()["user"]["id"]
    login = client.post("/api/auth/login", json={"email": email, "password": temp})
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    found = client.get("/api/admin/users", headers=admin, params={"q": email[:12]}).json()
    assert found["total"] == 1 and found["items"][0]["email"] == email

    # Turned off: the open session stops working at once and signing in is refused.
    r = client.patch(f"/api/admin/users/{uid}", headers=admin, json={"disabled": True})
    assert r.status_code == 200 and r.json()["disabled"] is True
    assert client.get("/api/me", headers=headers).status_code == 401
    assert client.post("/api/auth/refresh", json={"refresh_token": login.json()["refresh_token"]}).status_code == 401
    r = client.post("/api/auth/login", json={"email": email, "password": temp})
    assert r.status_code == 403 and "turned off" in r.json()["detail"]
    client.patch(f"/api/admin/users/{uid}", headers=admin, json={"disabled": False})

    new_temp = client.post(f"/api/admin/users/{uid}/reset-password", headers=admin).json()["password"]
    assert client.post("/api/auth/login", json={"email": email, "password": temp}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email, "password": new_temp}).status_code == 200

    assert client.delete(f"/api/admin/users/{uid}", headers=admin).status_code == 204
    assert client.post("/api/auth/login", json={"email": email, "password": new_temp}).status_code == 401
    actions = [e["action"] for e in client.get("/api/admin/audit", headers=admin).json()["items"]]
    for a in ("user.create", "user.update", "user.reset_password", "user.delete"):
        assert a in actions
    assert temp not in json.dumps(client.get("/api/admin/audit", headers=admin).json())   # never logged


def test_the_last_admin_cannot_be_removed(client, admin):
    me = user_id_of(client, admin)
    for body in ({"disabled": True}, {"role": "user"}):
        r = client.patch(f"/api/admin/users/{me}", headers=admin, json=body)
        assert r.status_code == 400
    assert client.delete(f"/api/admin/users/{me}", headers=admin).status_code == 400
    assert client.post(f"/api/admin/users/{me}/reset-password", headers=admin).status_code == 400


# ---------------------------------------------------------------- sign-up, maintenance, access switches
def test_invite_only_sign_up(client, admin):
    assert client.get("/api/config").json()["signup"] == "open"
    client.patch("/api/admin/settings", headers=admin, json={"signup": "invite"})
    assert client.get("/api/config").json()["signup"] == "invite"
    r = client.post("/api/auth/register", json={"email": f"x-{uuid.uuid4().hex[:6]}@example.com", "password": "long-enough-1"})
    assert r.status_code == 403 and "admin" in r.json()["detail"]


def test_maintenance_pauses_users_but_not_the_admin(client, admin, user):
    client.patch("/api/admin/settings", headers=admin, json={"maintenance": True, "maintenance_message": "Upgrading the database."})
    cfg = client.get("/api/config").json()
    assert cfg["maintenance"] is True and cfg["maintenance_message"] == "Upgrading the database."
    err = stream(client, user, mode="mock")[-1]
    assert err["type"] == "error" and err["code"] == "maintenance" and err["message"] == "Upgrading the database."
    assert stream(client, admin, mode="mock")[-1]["type"] == "done"
    actions = [e["action"] for e in client.get("/api/admin/audit", headers=admin).json()["items"]]
    assert "maintenance.on" in actions


def test_access_switches(client, admin, user):
    client.patch("/api/admin/settings", headers=admin, json={"allow_byok": False, "test_model": False})
    models = client.get("/api/ai/models", headers=user).json()
    assert models["allow_byok"] is False and models["providers"] == [] and models["mock"] is False
    assert client.put("/api/keys/openai", headers=user, json={"values": {"api_key": "sk-test-123456"}}).status_code == 403
    assert stream(client, user, mode="byok", provider="openai", model="gpt-5")[-1]["code"] == "not_allowed"
    assert stream(client, user, mode="mock")[-1]["code"] == "model_not_found"


# ---------------------------------------------------------------- limits
def test_default_and_personal_limits(client, admin):
    from app.ai import limits
    from app.db import SessionLocal
    from app.models import Usage
    headers, data = register(client)
    uid = uuid.UUID(user_id_of(client, headers))

    client.patch("/api/admin/settings", headers=admin, json={"limit_prompts_day": 5, "limit_tokens_day": None})
    q = client.get("/api/ai/quota", headers=headers).json()
    assert q["limit"] == 5 and q["left"] == 5 and q["tokens_day"]["limit"] is None

    # A personal limit wins over the default.
    client.patch(f"/api/admin/users/{uid}", headers=admin, json={"limit_prompts_day": 1, "limit_tokens_month": 1000})
    row = limits.reserve_prompt(uid)
    limits.finish_usage(row, user_id=uid, mode="platform", provider="x", model="x", tokens_in=300, tokens_out=200)
    with pytest.raises(Exception) as e:
        limits.reserve_prompt(uid)
    assert e.value.code == "quota_exceeded" and "1 Forge Cloud prompts" in e.value.message

    # Tokens: no prompt limit any more, but this month's 1,000 tokens run out.
    client.patch(f"/api/admin/users/{uid}", headers=admin, json={"limit_prompts_day": 100})
    with SessionLocal() as db:
        db.add(Usage(user_id=uid, mode="platform", provider="x", model="x", tokens_in=400, tokens_out=200))
        db.commit()
    with pytest.raises(Exception) as e:
        limits.reserve_prompt(uid)
    assert e.value.code == "quota_exceeded" and "this month" in e.value.message and e.value.resets_at.day == 1
    q = client.get("/api/ai/quota", headers=headers).json()
    assert q["tokens_month"] == {"limit": 1000, "used": 1100, "left": 0, "resets_at": q["tokens_month"]["resets_at"]}

    users = client.get("/api/admin/users", headers=admin, params={"q": data["user"]["email"]}).json()
    mine = next(u for u in users["items"] if u["id"] == str(uid))
    assert mine["usage"]["prompts_day"] == 2 and mine["usage"]["tokens_month"] == 1100
    assert mine["limits"]["limit_tokens_month"] == 1000

    # Back to the default: the personal value is cleared with an explicit null.
    r = client.patch(f"/api/admin/users/{uid}", headers=admin, json={"limit_tokens_month": None})
    assert r.json()["limits"]["limit_tokens_month"] is None


def test_stream_limit_per_person(client, admin):
    from app.ai import limits
    headers, _ = register(client)
    uid = uuid.UUID(user_id_of(client, headers))
    client.patch(f"/api/admin/users/{uid}", headers=admin, json={"limit_streams": 1})
    with limits.streams.hold(uid, 1):
        err = stream(client, headers, mode="mock")[-1]
    assert err["code"] == "rate_limited"


# ---------------------------------------------------------------- Forge Cloud keys and models
def test_forge_cloud_keys_and_models_from_the_console(client, admin, user, fake):
    from app.ai import registry

    providers = client.get("/api/admin/providers", headers=admin).json()
    assert providers["source"] in ("env", "none") and providers["models"] == []
    assert client.post("/api/admin/models", headers=admin, json={"provider": "openai_compatible", "models": ["fake-coder"]}).status_code == 400

    r = client.put("/api/admin/keys/openai_compatible", headers=admin,
                   json={"values": {"api_base": fake + "/v1", "api_key": "sk-forge-shared-key-9876"}})
    assert r.status_code == 200 and r.json()["last4"] == "9876" and r.json()["status"] == "untested"
    assert "sk-forge-shared-key-9876" not in r.text

    # Testing a listable provider costs nothing: it reads the model list.
    r = client.post("/api/admin/keys/openai_compatible/test", headers=admin)
    assert r.json()["status"] == "ok" and "1 model available" in r.json()["status_detail"]
    listed = client.get("/api/admin/keys/openai_compatible/models", headers=admin).json()
    assert listed["listed"] and [m["id"] for m in listed["models"]] == ["fake-coder"]

    r = client.post("/api/admin/models", headers=admin, json={"provider": "openai_compatible", "models": ["fake-coder", "second-model"]})
    assert r.json()["added"] == ["fake-coder", "second-model"]
    second = next(m for m in r.json()["models"] if m["model"] == "second-model")
    client.patch(f"/api/admin/models/{second['id']}", headers=admin, json={"enabled": False})

    # Users now see the console's models (with the provider's name), and no longer the server's env list.
    menu = client.get("/api/ai/models", headers=user).json()["platform"]
    assert menu["available"] and menu["models"] == [{"id": "openai_compatible:fake-coder", "name": "fake-coder",
                                                     "provider": "Self-hosted", "vision": False, "size": "standard"}]
    pm = registry.platform_models()[0]
    assert pm.litellm_model == "openai/fake-coder" and pm.extra["api_base"] == fake + "/v1"

    # A Forge Cloud answer goes through the shared key and counts against the user's prompts.
    fake_provider.Handler.requests.clear()
    events = stream(client, user, mode="platform", model="openai_compatible:fake-coder", prompt="hello")
    assert events[-1]["type"] == "done", events[-1]
    assert fake_provider.Handler.requests[-1]["auth"] == "Bearer sk-forge-shared-key-9876"
    assert events[-1]["quota"]["used"] == 1

    # A model for Code mode: Code answers on "auto" go to it first, Agent answers keep the primary.
    client.patch(f"/api/admin/models/{second['id']}", headers=admin, json={"enabled": True})
    r = client.patch("/api/admin/settings", headers=admin, json={"code_model": "openai_compatible:second-model"})
    assert r.json()["code_model"] == "openai_compatible:second-model"
    assert client.get("/api/ai/models", headers=user).json()["platform"]["code_model"] == "openai_compatible:second-model"
    stream(client, user, mode="platform", model="auto", purpose="code", prompt="build it")
    assert fake_provider.Handler.requests[-1]["body"]["model"] == "second-model"
    stream(client, user, mode="platform", model="auto", purpose="agent", prompt="hi")
    assert fake_provider.Handler.requests[-1]["body"]["model"] == "fake-coder"
    # A code model that is switched off is ignored.
    client.patch(f"/api/admin/models/{second['id']}", headers=admin, json={"enabled": False})
    assert client.get("/api/ai/models", headers=user).json()["platform"]["code_model"] is None
    stream(client, user, mode="platform", model="auto", purpose="code", prompt="build it")
    assert fake_provider.Handler.requests[-1]["body"]["model"] == "fake-coder"
    assert client.patch("/api/admin/settings", headers=admin, json={"code_model": None}).json()["code_model"] is None

    # Removing the key removes its models; Forge Cloud falls back to the server's settings.
    assert client.delete("/api/admin/keys/openai_compatible", headers=admin).status_code == 204
    assert client.get("/api/admin/models", headers=admin).json() == []
    actions = [e["action"] for e in client.get("/api/admin/audit", headers=admin).json()["items"]]
    for a in ("key.save", "key.test", "model.add", "model.update", "key.delete"):
        assert a in actions
    assert "sk-forge-shared-key-9876" not in json.dumps(client.get("/api/admin/audit", headers=admin).json())


def test_health_and_overview(client, admin):
    h = client.get("/api/admin/health", headers=admin).json()
    assert h["database"]["ok"] is True and h["database"]["latency_ms"] >= 0 and h["database"]["migration"] == "0014"
    assert h["database"]["rows"]["users"] >= 1 and h["server"]["uptime_s"] >= 0
    assert h["features"]["encryption_key_set"] is True
    o = client.get("/api/admin/overview", headers=admin).json()
    assert o["users"]["total"] >= 1 and o["users"]["admins"] >= 1
    assert client.post("/api/admin/health/clear-cooldowns", headers=admin).json() == {"ok": True}


def test_overview_trends(client, admin):
    """The Overview charts: use by day for everyone, the period before to compare, and who used the most."""
    from datetime import datetime, timedelta, timezone

    from app.db import SessionLocal
    from app.models import Usage
    h, data = register(client)
    uid = uuid.UUID(data["user"]["id"])
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        db.add(Usage(user_id=uid, mode="platform", provider="groq", model="m", tokens_in=1000, tokens_out=500))
        db.add(Usage(user_id=uid, mode="platform", provider="groq", model="m", tokens_in=10, tokens_out=5, extra_part=True))
        db.add(Usage(user_id=uid, mode="byok", provider="openai", model="x", tokens_in=20, tokens_out=10))
        db.add(Usage(user_id=uid, mode="mock", provider="forge", model="test", tokens_in=1, tokens_out=1))
        db.add(Usage(user_id=uid, mode="platform", provider="groq", model="m", tokens_in=7, tokens_out=3,
                     created_at=now - timedelta(days=10)))   # the 7 days before
        db.commit()
    assert client.get("/api/admin/overview/trends", headers=h).status_code == 403
    t = client.get("/api/admin/overview/trends?days=7", headers=admin).json()
    assert len(t["buckets"]) == 7 and t["period"]["days"] == 7 and t["buckets"][-1]["t"] == now.date().isoformat()
    today = t["buckets"][-1]
    assert today["prompts"] >= 1 and today["active"] >= 1 and today["signups"] >= 1 and today["answers"] >= 3
    assert t["totals"]["prompts"] == sum(b["prompts"] for b in t["buckets"]) and t["totals"]["active"] >= 1
    assert t["previous"]["prompts"] >= 1 and t["previous"]["active"] >= 1
    assert t["sources"]["platform"] >= 1 and t["sources"]["byok"] >= 1 and t["sources"]["mock"] >= 1
    me = next(p for p in t["top_people"] if p["id"] == str(uid))
    assert me["email"] == data["user"]["email"] and me["prompts"] == 1 and me["tokens_in"] == 1010 and me["own_answers"] == 1
    assert client.get("/api/admin/overview/trends?days=3", headers=admin).status_code == 422
