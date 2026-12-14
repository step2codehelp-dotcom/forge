"""Forge Cloud balancing: several keys per model, each key's limits, and limits shared by copies of the server."""
import asyncio
import json
import time
import uuid
from collections import deque

import pytest

from . import fake_provider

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
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(autouse=True)
def clean_state(client):
    """Each test starts with no Forge Cloud keys or models and empty limits."""
    from app import appsettings
    from app.ai import limits, platform
    from app.db import SessionLocal
    from app.models import AiLine, AiRest, AiStart, AiStream, AppSetting, PlatformExtraKey, PlatformKey, PlatformModelRow, RateHit

    def reset():
        with SessionLocal() as db:
            for model in (PlatformModelRow, PlatformExtraKey, PlatformKey, AppSetting, AiStart, AiLine, AiStream, AiRest, RateHit):
                db.query(model).delete()
            db.commit()
        appsettings.clear_cache()
        platform.clear_cache()
        limits.cooldowns.clear()
        limits.streams.clear()
        limits.deploys.clear()
    reset()
    fake_provider.Handler.requests.clear()
    yield
    reset()


def stream(client, headers, **body):
    body.setdefault("messages", [{"role": "user", "content": body.pop("prompt", "hello")}])
    with client.stream("POST", "/api/ai/stream", json=body, headers=headers) as r:
        assert r.status_code == 200, r.read()
        return [json.loads(line[6:]) for line in r.iter_lines() if line.startswith("data: ")]


def setup_cloud(client, admin, fake, first, *more, models=("fake-coder",)):
    r = client.put("/api/admin/keys/openai_compatible", headers=admin, json={"values": {"api_base": fake + "/v1", "api_key": first}})
    assert r.status_code == 200, r.text
    for k in more:
        r = client.post("/api/admin/keys/openai_compatible/more", headers=admin, json={"values": {"api_base": fake + "/v1", "api_key": k}})
        assert r.status_code == 200, r.text
    r = client.post("/api/admin/models", headers=admin, json={"provider": "openai_compatible", "models": list(models)})
    return {m["model"]: m for m in r.json()["models"]}


def chat_auths():
    return [r["auth"] for r in fake_provider.Handler.requests if r["path"].endswith("/chat/completions")]


def kinds(events, kind):
    return [e for e in events if e["type"] == kind]


# ---------------------------------------------------------------- several keys for one model
def test_requests_are_spread_across_a_models_keys(client, admin, user, fake):
    models = setup_cloud(client, admin, fake, "sk-first-key-0001", "sk-second-key-0002", "sk-third-key-0003")
    assert models["fake-coder"]["keys"] == 3

    for _ in range(3):
        events = stream(client, user, mode="platform", model="openai_compatible:fake-coder")
        assert events[-1]["type"] == "done" and not kinds(events, "notice")
    assert sorted(chat_auths()) == ["Bearer sk-first-key-0001", "Bearer sk-second-key-0002", "Bearer sk-third-key-0003"]

    # The admin sees each key once (last four characters only) and how much each one did today.
    p = next(x for x in client.get("/api/admin/providers", headers=admin).json()["providers"] if x["id"] == "openai_compatible")
    assert [k["last4"] for k in p["more_keys"]] == ["0002", "0003"]
    assert "sk-second-key-0002" not in json.dumps(p)
    health = client.get("/api/admin/health", headers=admin).json()["forge_cloud"]
    assert sorted((k["key"], k["today"]) for k in health["keys"]) == [("key ••0001", 1), ("key ••0002", 1), ("key ••0003", 1)]
    assert health["shared_state"] is False   # tests run on SQLite: one copy, limits in memory

    # The same key twice is refused; a removed key is no longer used.
    r = client.post("/api/admin/keys/openai_compatible/more", headers=admin,
                    json={"values": {"api_base": fake + "/v1", "api_key": "sk-second-key-0002"}})
    assert r.status_code == 409
    for k in p["more_keys"]:
        assert client.delete(f"/api/admin/keys/openai_compatible/more/{k['id']}", headers=admin).status_code == 204
    fake_provider.Handler.requests.clear()
    stream(client, user, mode="platform", model="openai_compatible:fake-coder")
    assert chat_auths() == ["Bearer sk-first-key-0001"]
    actions = [e["action"] for e in client.get("/api/admin/audit", headers=admin).json()["items"]]
    assert "key.add_more" in actions and "key.remove_more" in actions


def test_a_failing_key_quietly_hands_over_to_the_models_next_key(client, admin, user, fake):
    setup_cloud(client, admin, fake, "sk-busykey-0001", "sk-good-key-0002")
    events = stream(client, user, mode="platform", model="openai_compatible:fake-coder")
    assert events[-1]["type"] == "done" and "fake provider" in "".join(e["text"] for e in kinds(events, "delta"))
    assert not kinds(events, "notice"), "the same model on another key: nothing to tell the person"
    assert len(kinds(events, "start")) == 1
    assert chat_auths() == ["Bearer sk-busykey-0001", "Bearer sk-good-key-0002"]

    # Only that key rests: the model itself is still available.
    menu = client.get("/api/ai/models", headers=user).json()["platform"]["models"]
    assert "resting" not in menu[0]
    fake_provider.Handler.requests.clear()
    stream(client, user, mode="platform", model="openai_compatible:fake-coder")
    assert chat_auths() == ["Bearer sk-good-key-0002"], "the resting key is skipped without asking the provider"


def test_a_model_whose_keys_all_fail_switches_model_with_one_notice(client, admin, user, fake):
    setup_cloud(client, admin, fake, "sk-first-key-0001", "sk-second-key-0002", models=("busy-coder", "fake-coder"))
    events = stream(client, user, mode="platform", model="openai_compatible:busy-coder")
    notices = kinds(events, "notice")
    assert len(notices) == 1 and notices[0]["text"] == "busy-coder is getting too many requests, so Forge Cloud switched to fake-coder."
    assert events[-1]["type"] == "done"
    assert [e["model"] for e in kinds(events, "start")] == ["openai/busy-coder", "openai/fake-coder"]
    menu = {m["name"]: m for m in client.get("/api/ai/models", headers=user).json()["platform"]["models"]}
    assert menu["busy-coder"]["resting"]["code"] == "rate_limited" and "resting" not in menu["fake-coder"]


def test_a_keys_per_minute_limit_is_kept_before_the_provider_refuses(client, admin, user, fake):
    models = setup_cloud(client, admin, fake, "sk-first-key-0001", "sk-second-key-0002", models=("fake-coder", "second-model"))
    r = client.patch(f"/api/admin/models/{models['fake-coder']['id']}", headers=admin, json={"rpm": 1, "rpd": 500})
    assert r.json()["rpm"] == 1 and r.json()["rpd"] == 500
    for _ in range(2):   # one request on each key
        events = stream(client, user, mode="platform", model="openai_compatible:fake-coder")
        assert not kinds(events, "notice") and kinds(events, "start")[0]["model"] == "openai/fake-coder"
    assert sorted(chat_auths()) == ["Bearer sk-first-key-0001", "Bearer sk-second-key-0002"]

    # Both keys used their minute: the next model answers, and the person is told why.
    fake_provider.Handler.requests.clear()
    events = stream(client, user, mode="platform", model="openai_compatible:fake-coder")
    notice = kinds(events, "notice")[0]
    assert notice["code"] == "rate_limited" and notice["text"].startswith("fake-coder is getting too many requests (back in about")
    assert notice["text"].endswith("so Forge Cloud is using second-model.")
    assert [r["body"]["model"] for r in fake_provider.Handler.requests if r["body"]] == ["second-model"]

    health = client.get("/api/admin/health", headers=admin).json()["forge_cloud"]
    coder = [k for k in health["keys"] if k["model"] == "fake-coder"]
    assert [(k["minute"], k["rpm"], k["rpd"]) for k in coder] == [(1, 1, 500), (1, 1, 500)]
    assert client.patch(f"/api/admin/models/{models['fake-coder']['id']}", headers=admin, json={"rpm": None}).json()["rpm"] is None


def test_the_picker_waits_briefly_for_the_chosen_model(client):
    from app.ai import balance, limits
    from app.ai.gateway import Target

    def targets():
        return [Target(model="a", provider="x", label="A", deploy="a#1", group="a", rpm=1),
                Target(model="b", provider="x", label="B", deploy="b#1", group="b")]

    async def run():
        limits.deploys.starts["a#1"] = deque([time.time() - 55])   # A frees up in about 5 seconds
        p = balance.Picker(targets())
        t, wait = await p.next()
        assert t is None and 0 < wait <= balance.SHORT_WAIT
        t, wait = await p.next()   # it waited once already: now the next model goes
        assert t.group == "b" and wait == 0

        limits.deploys.clear()
        limits.deploys.starts["a#1"] = deque([time.time() - 10])   # A frees up in 50 seconds: no wait
        t, _ = await balance.Picker(targets()).next()
        assert t.group == "b"

        limits.deploys.clear()
        limits.deploys.starts["a#1"] = deque([time.time() - 20])
        only = balance.Picker(targets()[:1])                        # nothing else to use: wait for the key
        t, wait = await only.next()
        assert t is None and 35 < wait <= 41
        assert only.why_passed("a")[0] == "rate_limited"
    asyncio.run(run())


def test_more_keys_from_the_servers_settings(monkeypatch):
    from app.ai import registry
    from app.config import get_settings
    s = get_settings()
    monkeypatch.setattr(s, "platform_models", "groq/llama-3.3-70b-versatile,hosted_vllm/coder")
    monkeypatch.setattr(s, "groq_api_key", "gsk-one-1111, gsk-two-2222")
    monkeypatch.setattr(s, "vllm_base_url", "https://gpu-a.example.com/v1,https://gpu-b.example.com/v1")
    monkeypatch.setattr(s, "vllm_api_key", "")
    groq, vllm = registry.env_platform_models()
    assert [d.tag for d in groq.deployments()] == ["key ••1111", "key ••2222"]
    assert [d.kwargs for d in vllm.deployments()] == [
        {"api_key": "forge-no-key", "api_base": "https://gpu-a.example.com/v1"},
        {"api_key": "forge-no-key", "api_base": "https://gpu-b.example.com/v1"}]
    assert [d.tag for d in vllm.deployments()] == ["gpu-a.example.com", "gpu-b.example.com"]
    assert len({d.key for d in groq.deployments() + vllm.deployments()}) == 4
    assert all("gsk" not in d.key for d in groq.deployments()), "the key itself is never part of the name"


# ---------------------------------------------------------------- several copies of the server
def test_copies_of_the_server_share_limits_through_the_database(client, user):
    """Two objects of each kind stand for two copies of the server: what one counts, the other sees."""
    from app.ai import limits, shared
    from app.ai.errors import GatewayError

    a, b = shared.DbCooldowns(), shared.DbCooldowns()
    a.cool("m#1", "rate_limited", None)
    assert b.skip("m#1") and b.resting("m#1")[1] == "rate_limited"
    a.cool("m#1", "rate_limited", None)   # a second failure soon after: a longer rest
    assert shared.DbCooldowns().snapshot()["m#1"][0] - time.time() > 100   # (b reads again after 2 seconds)
    b.ok("m#1")
    b.clear()
    assert not shared.DbCooldowns().skip("m#1")

    d1, d2 = shared.DbDeploys(), shared.DbDeploys()
    assert d1.take("k#1", 2, None) == 0 and d2.take("k#1", 2, None) == 0
    assert d1.take("k#1", 2, None) > 55, "the third request this minute waits for the first to be a minute old"
    assert d2.usage(["k#1"])["k#1"][:2] == (2, 2)
    assert d2.take("k#2", None, None) == 0 and d1.usage(["k#2"])["k#2"][1] == 1   # no limits: only counted
    d1.clear()

    s1, s2 = shared.DbStreams(), shared.DbStreams()
    uid = uuid.uuid4()
    with s1.hold(uid, 1):
        with pytest.raises(GatewayError):
            with s2.hold(uid, 1):
                pass
        assert s2.running() == 1
    with s2.hold(uid, 1):   # the first answer ended: there's room again
        pass
    assert s1.running() == 0

    g1, g2 = shared.DbGate(1), shared.DbGate(1)
    asyncio.run(g1.acquire(5))                 # this minute's one request
    with pytest.raises(GatewayError):
        asyncio.run(g2.acquire(5))             # the next has to wait about a minute: more than it may
    assert g1.waiting() == 0, "a request that gave up leaves the line"

    w1, w2 = shared.DbWindow("test", 2, 60), shared.DbWindow("test", 2, 60)
    w1.hit("x")
    w2.hit("x")
    assert w1.blocked("x") and w2.blocked("x")
    w2.reset("x")
    assert not w1.blocked("x")

    # A prompt is counted under a database lock for the person, in one session.
    uid = uuid.UUID(client.get("/api/me", headers=user).json()["id"])
    real = limits.SHARED
    limits.SHARED = True
    try:
        row = limits.reserve_prompt(uid)
        assert limits.quota_status(uid)["used"] == 1
        limits.release_prompt(row)
    finally:
        limits.SHARED = real
    assert limits.quota_status(uid)["used"] == 0
