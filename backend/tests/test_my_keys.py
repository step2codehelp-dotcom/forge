"""My keys: the provider's model list and the Test button, both with the person's own saved key."""
import pytest

from . import fake_provider
from .conftest import register


@pytest.fixture()
def fake():
    server, url = fake_provider.start()
    yield url
    server.shutdown()


@pytest.fixture(autouse=True)
def fresh_limits():
    from app.routers import keys
    keys._lists.clear()
    keys.lookups._hits.clear()
    yield
    keys._lists.clear()
    keys.lookups._hits.clear()


def save(client, headers, fake, key="sk-my-own-key-4321"):
    r = client.put("/api/keys/openai_compatible", headers=headers,
                   json={"values": {"api_base": fake + "/v1", "api_key": key}})
    assert r.status_code == 200, r.text


def test_model_list_and_test_need_a_saved_key(client, user):
    r = client.get("/api/keys/openai_compatible/models", headers=user)
    assert r.status_code == 400 and "Save your" in r.json()["detail"]
    assert client.post("/api/keys/openai_compatible/test", headers=user, json={}).status_code == 400
    assert client.get("/api/keys/openai_compatible/models").status_code == 401
    assert client.get("/api/keys/no-such-provider/models", headers=user).status_code == 404


def test_the_providers_models_and_the_test(client, user, fake):
    save(client, user, fake)
    fake_provider.Handler.requests.clear()
    listed = client.get("/api/keys/openai_compatible/models", headers=user).json()
    assert listed["listed"] and not listed["error"] and [m["id"] for m in listed["models"]] == ["fake-coder"]
    assert fake_provider.Handler.requests[-1]["auth"] == "Bearer sk-my-own-key-4321"   # the person's own key

    # A second look within 10 minutes comes from the cache, not the provider.
    n = len(fake_provider.Handler.requests)
    client.get("/api/keys/openai_compatible/models", headers=user)
    assert len(fake_provider.Handler.requests) == n

    # Test: the key works, and says whether the chosen model is one of the provider's.
    r = client.post("/api/keys/openai_compatible/test", headers=user, json={"model": "fake-coder"}).json()
    assert r["ok"] and r["model_ok"] and "1 chat model available" in r["detail"]
    r = client.post("/api/keys/openai_compatible/test", headers=user,
                    json={"model": "NVIDIA: Nemotron 3.5 Embed 1B (free)"}).json()
    assert r["ok"] and r["model_ok"] is False and "isn't one of them" in r["detail"]

    # Someone else can't use this key, and never sees it.
    other, _ = register(client)
    assert client.get("/api/keys/openai_compatible/models", headers=other).status_code == 400
    assert "sk-my-own-key-4321" not in client.get("/api/keys", headers=user).text


def test_a_key_the_provider_refuses(client, user, fake, monkeypatch):
    from app.ai import catalog

    async def refused(provider, values):
        raise catalog.ListError("The provider didn't accept this key.")
    monkeypatch.setattr(catalog, "list_models", refused)
    save(client, user, fake)
    listed = client.get("/api/keys/openai_compatible/models", headers=user).json()
    assert listed["error"] and listed["models"] == [] and "didn't accept" in listed["message"]
    r = client.post("/api/keys/openai_compatible/test", headers=user, json={"model": "fake-coder"}).json()
    assert r == {"ok": False, "model_ok": None, "detail": "The provider didn't accept this key."}


def test_lookups_are_rate_limited(client, user, fake):
    save(client, user, fake)
    codes = [client.post("/api/keys/openai_compatible/test", headers=user, json={}).status_code for _ in range(21)]
    assert codes[:20] == [200] * 20 and codes[20] == 429
