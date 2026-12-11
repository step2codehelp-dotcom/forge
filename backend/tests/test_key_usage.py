"""My keys: how much each saved key was used through Forge, and what the provider says is left."""
from datetime import datetime, timedelta, timezone

import uuid

import httpx
import pytest

from .conftest import register


@pytest.fixture(autouse=True)
def fresh_cache():
    from app.routers import keys
    keys._balances.clear()
    yield
    keys._balances.clear()


@pytest.fixture()
def providers(monkeypatch):
    """OpenRouter's GET /api/v1/key and DeepSeek's GET /user/balance, answered here."""
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.host, request.url.path, request.headers.get("authorization")))
        if request.headers.get("authorization") == "Bearer refused":
            return httpx.Response(401, json={"error": {"message": "bad key"}})
        if request.url.host == "openrouter.ai" and request.url.path == "/api/v1/key":
            return httpx.Response(200, json={"data": {
                "limit": None, "limit_remaining": None, "effective_budget": None, "usage": 1.5, "usage_daily": 0.12,
                "usage_monthly": 0.9, "is_free_tier": True,
                "free_model_daily_requests": {"used": 12, "limit": 50, "remaining": 38}}})
        if request.url.host == "api.deepseek.com" and request.url.path == "/user/balance":
            return httpx.Response(200, json={"is_available": True, "balance_infos": [
                {"currency": "CNY", "total_balance": "110.00"}, {"currency": "USD", "total_balance": "4.50"}]})
        return httpx.Response(404)

    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    return seen


def test_usage_and_balance_for_each_saved_key(client, providers):
    from app.db import SessionLocal
    from app.models import Usage

    headers, data = register(client)
    for pid, key in (("openrouter", "sk-or-mine-1234"), ("deepseek", "sk-ds-mine-5678")):
        assert client.put(f"/api/keys/{pid}", headers=headers, json={"values": {"api_key": key}}).status_code == 200
    uid = uuid.UUID(str(data["user"]["id"]))
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        db.add_all([
            Usage(user_id=uid, mode="byok", provider="openrouter", model="openrouter/x", tokens_in=100, tokens_out=50, created_at=now),
            Usage(user_id=uid, mode="byok", provider="openrouter", model="openrouter/x", tokens_in=10, tokens_out=5, created_at=now),
            Usage(user_id=uid, mode="byok", provider="openrouter", model="openrouter/x", tokens_in=7, tokens_out=3,
                  created_at=now - timedelta(days=45)),                       # an earlier month: not counted
            Usage(user_id=uid, mode="platform", provider="openrouter", model="x", tokens_in=999, tokens_out=1, created_at=now),
        ])
        db.commit()

    out = client.get("/api/keys/usage", headers=headers).json()["providers"]
    o = out["openrouter"]
    assert o["today"] == {"requests": 2, "tokens": 165}
    assert o["month"] == {"requests": 2, "tokens": 165}         # 45 days ago is an earlier month
    assert o["balance"]["free_left"] == 38 and o["balance"]["free_limit"] == 50 and o["balance"]["free_tier"]
    assert o["balance"]["left"] is None and o["balance"]["spent_today"] == 0.12 and o["balance_error"] == ""
    d = out["deepseek"]
    assert d["today"] == {"requests": 0, "tokens": 0}
    assert d["balance"] == {"currency": "USD", "left": 4.5, "available": True}
    # Each provider was asked with the person's own key.
    assert ("openrouter.ai", "/api/v1/key", "Bearer sk-or-mine-1234") in providers
    assert ("api.deepseek.com", "/user/balance", "Bearer sk-ds-mine-5678") in providers

    # Within a minute the balance comes from the cache, not the provider.
    n = len(providers)
    client.get("/api/keys/usage", headers=headers)
    assert len(providers) == n

    # Someone else sees none of this, and signed-out requests are refused.
    other, _ = register(client)
    assert client.get("/api/keys/usage", headers=other).json() == {"providers": {}}
    assert client.get("/api/keys/usage").status_code == 401


def test_a_refused_key_and_a_provider_that_does_not_say(client, providers):
    headers, _ = register(client)
    client.put("/api/keys/openrouter", headers=headers, json={"values": {"api_key": "refused"}})
    client.put("/api/keys/groq", headers=headers, json={"values": {"api_key": "gsk-mine-0000"}})
    out = client.get("/api/keys/usage", headers=headers).json()["providers"]
    assert out["openrouter"]["balance"] is None and "didn't accept" in out["openrouter"]["balance_error"]
    assert out["groq"]["balance"] is None and out["groq"]["balance_error"] == ""   # Groq doesn't tell a key
    assert not any(host == "api.groq.com" for host, _, _ in providers)
