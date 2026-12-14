"""Phase 2: model list, encrypted keys, Forge Cloud quota/queue/fallback and error codes, against a fake provider."""
import asyncio
import json
import time
from collections import deque
from datetime import datetime, timedelta, timezone

import pytest

from . import fake_provider
from .conftest import register

pytestmark = pytest.mark.filterwarnings("ignore::DeprecationWarning")


@pytest.fixture(scope="module")
def fake():
    server, url = fake_provider.start()
    yield url
    server.shutdown()


@pytest.fixture()
def cfg(monkeypatch):
    """Settings for one test; Forge Cloud limits are reset before and after."""
    from app import appsettings
    from app.ai import limits
    from app.config import get_settings
    s = get_settings()
    limits.cooldowns.clear()
    limits.streams.active.clear()
    old_gate = limits.gate
    limits.gate = limits.PlatformGate(s.platform_rpm)

    def change(**kw):
        for k, v in kw.items():
            monkeypatch.setattr(s, k, v)
        appsettings.clear_cache()   # admin-console defaults come from these settings
    yield change
    limits.cooldowns.clear()
    limits.gate = old_gate
    monkeypatch.undo()
    appsettings.clear_cache()


def stream(client, headers, **body):
    body.setdefault("messages", [{"role": "user", "content": body.pop("prompt", "hello")}])
    with client.stream("POST", "/api/ai/stream", json=body, headers=headers) as r:
        assert r.status_code == 200, r.read()
        return [json.loads(line[6:]) for line in r.iter_lines() if line.startswith("data: ")]


def text_of(events):
    return "".join(e["text"] for e in events if e["type"] == "delta")


# ---------------------------------------------------------------- model list and keys
def test_model_list(client, user, cfg):
    data = client.get("/api/ai/models", headers=user).json()
    ids = {p["id"]: p for p in data["providers"]}
    for pid in ["openai", "anthropic", "gemini", "azure", "bedrock", "mistral", "deepseek", "groq", "openrouter",
                "together", "xai", "sarvam", "vllm", "nvidia_nim", "openai_compatible"]:
        assert pid in ids, pid
    for blocked in ["chatgpt", "github_copilot", "abliteration", "refuseless", "palm", "gigachat"]:
        assert blocked not in ids
    assert ids["openai"]["section"] == "featured" and ids["vllm"]["section"] == "selfhosted"
    assert any(m["code"] for m in ids["anthropic"]["models"])
    assert ids["gemini"]["note"]                          # free-tier data notice
    assert data["mock"] is True and data["platform"]["available"] is False
    assert data["platform"]["quota"]["limit"] == 20

    cfg(platform_models="mock,gemini/gemini-2.5-flash")
    data = client.get("/api/ai/models", headers=user).json()
    assert [m["id"] for m in data["platform"]["models"]] == ["mock", "gemini/gemini-2.5-flash"]
    assert "Gemini" in data["platform"]["notice"]
    assert client.get("/api/ai/models").status_code == 401


def test_keys_are_encrypted_and_private(client, user, cfg):
    from app.db import SessionLocal
    from app.models import ApiKey
    secret = "sk-test-abcdefgh1234"
    r = client.put("/api/keys/openai", headers=user, json={"values": {"api_key": secret}})
    assert r.status_code == 200, r.text
    assert r.json()["last4"] == "1234" and secret not in r.text
    listed = client.get("/api/keys", headers=user)
    assert [k["provider"] for k in listed.json()] == ["openai"] and secret not in listed.text
    models = client.get("/api/ai/models", headers=user).json()
    assert next(p for p in models["providers"] if p["id"] == "openai")["saved"] is True
    with SessionLocal() as db:
        rows = db.query(ApiKey).all()
        assert rows and all(secret not in row.ciphertext for row in rows)

    # Other users never see it.
    other, _ = register(client)
    assert client.get("/api/keys", headers=other).json() == []

    # Validation
    assert client.put("/api/keys/nope", headers=user, json={"values": {"api_key": "x"}}).status_code == 404
    assert client.put("/api/keys/openai", headers=user, json={"values": {"api_key": "x", "evil": "1"}}).status_code == 422
    assert client.put("/api/keys/groq", headers=user, json={"values": {}}).status_code == 422
    assert client.put("/api/keys/azure", headers=user,
                      json={"values": {"api_key": "k" * 20, "api_base": "ftp://x", "api_version": "1"}}).status_code == 422

    # Updating a non-secret field keeps the saved secret; URLs are shown back, keys never.
    r = client.put("/api/keys/vllm", headers=user, json={"values": {"api_base": "http://127.0.0.1:9/v1", "api_key": "vk-secret-9876"}})
    assert r.status_code == 200 and r.json()["values"] == {"api_base": "http://127.0.0.1:9/v1"}
    r = client.put("/api/keys/vllm", headers=user, json={"values": {"api_base": "http://127.0.0.1:10/v1", "api_key": ""}})
    assert r.json()["last4"] == "9876"

    # Private addresses are refused when the server doesn't allow them (the production default).
    cfg(allow_private_urls=False)
    r = client.put("/api/keys/vllm", headers=user, json={"values": {"api_base": "https://127.0.0.1/v1"}})
    assert r.status_code == 422 and "private" in r.json()["detail"]
    r = client.put("/api/keys/vllm", headers=user, json={"values": {"api_base": "http://example.com/v1"}})
    assert r.status_code == 422

    assert client.delete("/api/keys/openai", headers=user).status_code == 204
    assert [k["provider"] for k in client.get("/api/keys", headers=user).json()] == ["vllm"]


def test_secrets_rotation(cfg):
    from app.ai import secrets
    cfg(encryption_key="old-key")
    secrets._cipher.cache_clear()
    token = secrets.encrypt({"api_key": "abc"})
    cfg(encryption_key="new-key,old-key")      # rotate: new key first, old still decrypts
    secrets._cipher.cache_clear()
    assert secrets.decrypt(token) == {"api_key": "abc"}
    cfg(encryption_key="other-key")
    secrets._cipher.cache_clear()
    with pytest.raises(secrets.KeyStoreUnavailable):
        secrets.decrypt(token)
    cfg(encryption_key="test-encryption-key")
    secrets._cipher.cache_clear()
    with pytest.raises(secrets.UnsafeUrl):
        secrets.check_base_url("https://user:pw@example.com/v1")


# ---------------------------------------------------------------- My key
def test_my_key_streams_through_the_gateway(client, user, fake, cfg):
    fake_provider.Handler.requests.clear()
    r = client.put("/api/keys/openai_compatible", headers=user,
                   json={"values": {"api_base": fake + "/v1", "api_key": "sk-user-key-5555"}})
    assert r.status_code == 200
    events = stream(client, user, mode="byok", provider="openai_compatible", model="fake-coder", prompt="Build an app")
    types = [e["type"] for e in events]
    assert types[0] in ("status", "start") and types[-1] == "done", types
    assert "```html" in text_of(events)
    assert events[-1]["usage"]["out"] > 0 and "quota" not in events[-1]
    sent = fake_provider.Handler.requests[-1]
    assert sent["auth"] == "Bearer sk-user-key-5555" and sent["body"]["model"] == "fake-coder"
    assert sent["body"]["max_tokens"] == 16000

    # A saved key with no key value still never borrows a server key.
    client.put("/api/keys/vllm", headers=user, json={"values": {"api_base": fake + "/v1"}})
    events = stream(client, user, mode="byok", provider="vllm", model="fake-coder")
    assert events[-1]["type"] == "done"
    assert fake_provider.Handler.requests[-1]["auth"] == "Bearer forge-no-key"


def test_my_key_errors_become_codes(client, user, fake, cfg):
    events = stream(client, user, mode="byok", provider="groq", model="llama-3.3-70b-versatile")
    assert events[-1]["code"] == "auth_failed" and "Add your Groq key" in events[-1]["message"]

    client.put("/api/keys/openai_compatible", headers=user, json={"values": {"api_base": fake + "/v1", "api_key": "sk-x-12345678"}})
    expected = {"[fake:429]": "rate_limited", "[fake:quota]": "quota_exceeded", "[fake:401]": "auth_failed",
                "[fake:404]": "model_not_found", "[fake:500]": "provider_down", "[fake:context]": "context_too_long"}
    for trigger, code in expected.items():
        events = stream(client, user, mode="byok", provider="openai_compatible", model="fake-coder", prompt=f"hi {trigger}")
        err = events[-1]
        assert err["type"] == "error" and err["code"] == code, (trigger, err)
        assert err["partial"] is False and "sk-x-12345678" not in err["message"]
        if code == "rate_limited":
            wait = datetime.fromisoformat(err["resets_at"].replace("Z", "+00:00")) - datetime.now(timezone.utc)
            assert timedelta(seconds=3) < wait < timedelta(seconds=10)     # from Retry-After: 7
        if code == "quota_exceeded":
            assert err["resets_at"]

    # The connection drops mid-answer: the text so far arrives, then a clean error the app can resume from.
    events = stream(client, user, mode="byok", provider="openai_compatible", model="fake-coder", prompt="hi [fake:cut]")
    assert text_of(events) and events[-1]["type"] == "error" and events[-1]["partial"] is True
    assert events[-1]["code"] in ("network", "provider_down")

    events = stream(client, user, mode="byok", provider="openai_compatible", model="bad model!")
    assert events[-1]["code"] == "model_not_found"


# ---------------------------------------------------------------- Forge Cloud
def test_forge_cloud_falls_back_and_rests_busy_models(client, user, fake, cfg):
    cfg(platform_models="hosted_vllm/busy-model,hosted_vllm/good-model", vllm_base_url=fake + "/v1")
    events = stream(client, user, mode="platform", prompt="hello")
    starts = [e["model"] for e in events if e["type"] == "start"]
    assert starts == ["hosted_vllm/busy-model", "hosted_vllm/good-model"]
    assert any(e["type"] == "notice" for e in events)
    assert events[-1]["type"] == "done" and events[-1]["quota"]["used"] == 1
    # The note says why and which model took over, not just "busy".
    note = next(e for e in events if e["type"] == "notice")
    assert note["code"] == "rate_limited" and note["next"] == "good-model"
    assert note["text"] == "busy-model is getting too many requests, so Forge Cloud switched to good-model."
    # The busy model is skipped until its Retry-After passes, and the model list shows it resting.
    models = client.get("/api/ai/models", headers=user).json()["platform"]["models"]
    assert models[0]["resting"]["code"] == "rate_limited" and models[0]["resting"]["until"]
    assert "resting" not in models[1]
    events = stream(client, user, mode="platform", prompt="hello again")
    assert [e["model"] for e in events if e["type"] == "start"] == ["hosted_vllm/good-model"]
    note = next(e for e in events if e["type"] == "notice")
    assert note["text"].startswith("busy-model is getting too many requests (back in about ")
    assert note["text"].endswith(", so Forge Cloud is using good-model.")


def test_a_used_up_model_is_named_as_used_up(client, user, fake, cfg):
    cfg(platform_models="hosted_vllm/spent-model,hosted_vllm/good-model", vllm_base_url=fake + "/v1")
    events = stream(client, user, mode="platform", prompt="hello")
    note = next(e for e in events if e["type"] == "notice")
    assert note["code"] == "quota_exceeded" and "has used up its quota" in note["text"]


def test_code_mode_falls_back_to_the_biggest_models_first(client, user, fake, cfg):
    from app.ai import registry
    assert registry.model_tier("openrouter/nvidia/nemotron-3-nano-30b-a3b:free") == "small"
    assert registry.model_tier("openrouter/nvidia/nemotron-3-ultra-550b-a55b:free") == "large"
    assert registry.model_tier("openrouter/deepseek/deepseek-chat") == "large"
    assert registry.model_tier("openrouter/google/gemma-4-31b-it:free") == "standard"
    cfg(platform_models="hosted_vllm/busy-coder,hosted_vllm/tiny-nano,hosted_vllm/gemma-4-31b,hosted_vllm/qwen3-coder-480b",
        vllm_base_url=fake + "/v1")
    sizes = [m["size"] for m in client.get("/api/ai/models", headers=user).json()["platform"]["models"]]
    assert sizes == ["standard", "small", "standard", "large"]
    events = stream(client, user, mode="platform", model="hosted_vllm/busy-coder", purpose="code", prompt="build")
    # The chosen model first; after it the large one, then standard, and the small one last.
    assert [e["model"] for e in events if e["type"] == "start"] == ["hosted_vllm/busy-coder", "hosted_vllm/qwen3-coder-480b"]
    from app.ai import limits
    from app.routers.ai import _platform_targets
    limits.cooldowns.clear()
    # "Auto" in Code mode starts with the biggest model.
    assert [t.model for t in _platform_targets("auto", "code")] == [
        "hosted_vllm/qwen3-coder-480b", "hosted_vllm/busy-coder", "hosted_vllm/gemma-4-31b", "hosted_vllm/tiny-nano"]
    assert [t.model for t in _platform_targets("auto", "chat")][0] == "hosted_vllm/busy-coder", "other purposes keep the admin's order"


def test_art_director_sends_the_screenshot_only_to_models_that_can_see(client, user, fake, cfg):
    shot = "data:image/jpeg;base64,/9j/4AAQSkZJRg=="
    cfg(platform_models="hosted_vllm/text-coder,hosted_vllm/qwen2.5-vl-7b", vllm_base_url=fake + "/v1")
    models = client.get("/api/ai/models", headers=user).json()["platform"]["models"]
    assert [m["vision"] for m in models] == [False, True]
    fake_provider.Handler.requests.clear()
    events = stream(client, user, mode="platform", purpose="look",
                    messages=[{"role": "user", "content": "Review the app", "images": [shot]}])
    assert [e["model"] for e in events if e["type"] == "start"] == ["hosted_vllm/qwen2.5-vl-7b"]
    assert events[-1]["type"] == "done"
    content = fake_provider.Handler.requests[-1]["body"]["messages"][-1]["content"]
    assert content[0] == {"type": "text", "text": "Review the app"} and content[1]["image_url"]["url"] == shot
    # Other requests never carry pictures, even when a message has one.
    stream(client, user, mode="platform", messages=[{"role": "user", "content": "hello", "images": [shot]}])
    assert fake_provider.Handler.requests[-1]["body"]["messages"][-1]["content"] == "hello"
    # With no model that can see, the look stops with a clear error before it counts as a prompt.
    cfg(platform_models="hosted_vllm/text-coder", vllm_base_url=fake + "/v1")
    used = client.get("/api/ai/quota", headers=user).json()["used"]
    events = stream(client, user, mode="platform", purpose="look", messages=[{"role": "user", "content": "x", "images": [shot]}])
    assert events[-1]["type"] == "error" and "look at pictures" in events[-1]["message"]
    assert client.get("/api/ai/quota", headers=user).json()["used"] == used
    # Only picture data URLs are accepted: never a link the server would fetch.
    r = client.post("/api/ai/stream", headers=user, json={"purpose": "look", "messages": [
        {"role": "user", "content": "x", "images": ["https://example.com/a.png"]}]})
    assert r.status_code == 422


def test_forge_cloud_forced_429_pauses_without_using_quota(client, user, fake, cfg):
    cfg(platform_models="hosted_vllm/busy-a,hosted_vllm/spent-b", vllm_base_url=fake + "/v1")
    events = stream(client, user, mode="platform")
    err = events[-1]
    assert err["type"] == "error" and err["code"] in ("rate_limited", "quota_exceeded") and err["resets_at"]
    assert "busy" in err["message"] and err["partial"] is False
    time.sleep(0.3)   # usage is written in the background
    assert client.get("/api/ai/quota", headers=user).json()["used"] == 0     # failed prompts don't count
    # Both models are resting now: answered at once, without calling the provider.
    n = len(fake_provider.Handler.requests)
    err = stream(client, user, mode="platform")[-1]
    assert err["type"] == "error" and err["resets_at"] and len(fake_provider.Handler.requests) == n


def test_daily_quota(client, cfg):
    headers, _ = register(client)
    cfg(platform_models="mock", daily_quota=2)
    for _ in range(2):
        assert stream(client, headers, mode="platform")[-1]["type"] == "done"
    time.sleep(0.3)
    err = stream(client, headers, mode="platform")[-1]
    assert err["code"] == "quota_exceeded" and "My key or Local" in err["message"]
    assert err["resets_at"].endswith("T00:00:00Z")
    me = client.get("/api/me", headers=headers).json()
    assert me["quota"]["used"] == 2 and me["quota"]["left"] == 0
    # My key and test mode are not limited by the Forge Cloud quota.
    assert stream(client, headers, mode="mock")[-1]["type"] == "done"


def test_queue_reports_position_then_answers(client, user, cfg):
    from app.ai import limits
    cfg(platform_models="mock", platform_rpm=1)
    limits.gate = limits.PlatformGate(1, window=1.5)
    limits.gate.starts = deque([time.monotonic()])          # this minute's request is already used
    t = time.perf_counter()
    events = stream(client, user, mode="platform")
    queue = [e for e in events if e["type"] == "queue"]
    assert queue and queue[0]["position"] == 1 and queue[0]["eta_s"] >= 1
    assert events[-1]["type"] == "done" and time.perf_counter() - t >= 1.0


def test_queue_gives_up_after_max_wait(client, user, cfg):
    from app.ai import limits
    cfg(platform_models="mock", queue_max_wait_s=1)
    limits.gate = limits.PlatformGate(1, window=60)
    limits.gate.starts = deque([time.monotonic()])
    err = stream(client, user, mode="platform")[-1]
    assert err["code"] == "rate_limited" and "busy" in err["message"]
    time.sleep(0.3)
    assert client.get("/api/ai/quota", headers=user).json()["used"] == 0


def test_per_user_stream_cap(client, user, cfg):
    from app.ai import limits
    from app.security import decode_access_token
    cfg(max_streams_per_user=1)
    uid = decode_access_token(user["Authorization"].split()[1])
    with limits.streams.hold(uid, 1):
        err = stream(client, user, mode="mock")[-1]
    assert err["code"] == "rate_limited"
    assert stream(client, user, mode="mock")[-1]["type"] == "done"


def test_input_size_limit(client, user, cfg):
    cfg(max_input_chars=100)
    err = stream(client, user, mode="mock", prompt="x" * 200)[-1]
    assert err["code"] == "context_too_long"


# ---------------------------------------------------------------- units
def test_gate_is_fair_and_limits_per_window():
    from app.ai.limits import PlatformGate

    async def run():
        gate = PlatformGate(2, window=0.4)
        began = time.monotonic()
        order = []

        async def one(i):
            await gate.acquire(max_wait=5)
            order.append((i, round(time.monotonic() - began, 1)))

        tasks = []
        for i in range(5):
            tasks.append(asyncio.create_task(one(i)))
            await asyncio.sleep(0.01)
        await asyncio.gather(*tasks)
        return order

    started = dict(asyncio.run(run()))
    # 2 per window, first come first served: 0 and 1 at once, 2 and 3 one window later, 4 after two windows.
    assert started[0] < 0.2 and started[1] < 0.2
    assert 0.3 <= started[2] < 0.7 and 0.3 <= started[3] < 0.7
    assert started[4] >= 0.7


def test_normalize_reads_reset_times():
    from app.ai.errors import normalize

    class E(Exception):
        def __init__(self, msg, status=None, headers=None):
            super().__init__(msg)
            self.status_code, self.headers = status, headers

    now = datetime.now(timezone.utc)
    e = normalize(E("Too many requests", 429, {"retry-after": "30"}))
    assert e.code == "rate_limited" and timedelta(seconds=25) < e.resets_at - now < timedelta(seconds=35)
    e = normalize(E('Gemini quota exceeded per day "retryDelay": "41s"', 429))
    assert e.code == "quota_exceeded" and timedelta(seconds=35) < e.resets_at - now < timedelta(seconds=45)
    e = normalize(E("Rate limit reached. Please try again in 1m12.5s.", 429))
    assert e.code == "rate_limited" and timedelta(seconds=65) < e.resets_at - now < timedelta(seconds=80)
    reset_ms = str(int((now + timedelta(minutes=5)).timestamp() * 1000))
    e = normalize(E("Rate limit exceeded: free-models-per-day", 429, {"x-ratelimit-reset": reset_ms}))
    assert e.code == "quota_exceeded" and timedelta(minutes=4) < e.resets_at - now < timedelta(minutes=6)
    assert normalize(E("Payment required", 402)).code == "quota_exceeded"
    assert normalize(E("bad key sk-secret-777777", 401), secrets=["sk-secret-777777"]).message.count("sk-secret") == 0
    assert normalize(E("Your request was flagged by our content policy", 400)).code == "content_refused"
    assert normalize(E("The model `x` does not exist", 404)).code == "model_not_found"
    assert normalize(E("prompt is too long: 250000 tokens", 400)).code == "context_too_long"
    assert normalize(E("oops", 503)).code == "provider_down"


def test_gemini_quota_errors_name_the_limit():
    """Gemini's message names its limits after the links, past the short text: Forge keeps them, in words, and a
    limit per minute is a short wait rather than a quota used up until tomorrow."""
    from app.ai.errors import normalize

    class E(Exception):
        status_code = 429

    head = ("You exceeded your current quota, please check your plan and billing details. For more information on this error, "
            "head to: https://ai.google.dev/gemini-api/docs/rate-limits. To monitor your current usage, head to: "
            "https://ai.dev/rate-limit. \\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests")
    day = E('{"error": {"message": "' + head + '", "details": [{"violations": [{"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}')
    e = normalize(day)
    assert e.code == "quota_exceeded" and e.resets_at
    assert e.message.endswith("Limit reached: requests per day (free tier).)"), e.message
    assert "For more information" not in e.message
    minute = E('{"error": {"message": "' + head + '", "details": [{"violations": [{"quotaId": "GenerateContentInputTokensPerModelPerMinute-FreeTier"}]}]}}')
    e = normalize(minute)
    now = datetime.now(timezone.utc)
    assert e.code == "rate_limited" and e.resets_at - now <= timedelta(seconds=61)
    assert "Limit reached: input tokens per minute (free tier)." in e.message


def test_a_model_that_keeps_failing_rests_longer_each_time():
    import time as _time
    from app.ai import limits
    c = limits.Cooldowns()
    rest = lambda: c.until["m"][0] - _time.time()  # noqa: E731
    c.cool("m", "network", None)
    assert 55 < rest() <= 60
    c.cool("m", "network", None)
    assert 115 < rest() <= 120
    c.cool("m", "network", None)
    assert 235 < rest() <= 240
    for _ in range(10):
        c.cool("m", "network", None)
    assert rest() <= 1800, "never more than 30 minutes"
    c.ok("m")
    c.cool("m", "network", None)
    assert rest() <= 60, "a good answer starts the count again"
    c.cool("q", "quota_exceeded", None)
    assert 3590 < c.until["q"][0] - _time.time() <= 3600


def test_gemini_thinks_lightly_when_writing_code():
    """Gemini's thinking shares the answer's token limit: in Code it gets a low level, so a long file fits."""
    from app.ai import gateway
    t = gateway.Target(model="gemini/gemini-3.5-flash", provider="gemini", label="gemini-3.5-flash", kwargs={"api_key": "k"})
    out = gateway.for_purpose(t, "code")
    assert out.kwargs == {"api_key": "k", "reasoning_effort": "low"}
    assert t.kwargs == {"api_key": "k"}, "the shared target is not changed"
    assert gateway.for_purpose(gateway.Target(model="gemini/gemini-2.5-pro", provider="gemini", label="x"), "code").kwargs == {"reasoning_effort": "low"}
    assert gateway.for_purpose(t, "paper") is t, "papers keep the default"
    # The "latest" names stand for the newest models, which think too.
    for name in ("gemini/gemini-flash-latest", "gemini/gemini-pro-latest", "gemini/gemini-3.6-flash"):
        assert gateway.for_purpose(gateway.Target(model=name, provider="gemini", label=name), "code").kwargs == {"reasoning_effort": "low"}, name
    for name in ("gemini/gemma-4-31b-it", "openrouter/deepseek/deepseek-chat", "gemini/gemini-2.0-flash"):
        other = gateway.Target(model=name, provider="p", label=name)
        assert gateway.for_purpose(other, "code") is other


def test_my_key_moves_on_to_the_persons_next_model(client, user, fake, cfg):
    """My key: when the chosen model is out of quota or busy, the person's other models answer, in their order.
    One whose key isn't saved is skipped; with nobody left, the person sees the last model's error."""
    client.put("/api/keys/openai_compatible", headers=user, json={"values": {"api_base": fake + "/v1", "api_key": "sk-fallback-1234"}})
    client.delete("/api/keys/groq", headers=user)
    fallbacks = [{"provider": "openai_compatible", "model": "busy-model"}, {"provider": "groq", "model": "llama-3.3-70b-versatile"},
                 {"provider": "openai_compatible", "model": "fake-coder"}]
    events = stream(client, user, mode="byok", provider="openai_compatible", model="spent-model", fallbacks=fallbacks, prompt="hello")
    assert [e["model"] for e in events if e["type"] == "start"] == [
        "openai/spent-model", "openai/busy-model", "openai/fake-coder"], events
    notes = [e for e in events if e["type"] == "notice"]
    assert [n["code"] for n in notes] == ["quota_exceeded", "rate_limited"]
    assert notes[0]["text"].endswith("spent-model has used up its quota, so Forge switched to " + notes[0]["next"] + ", your next model.")
    assert events[-1]["type"] == "done" and text_of(events)
    # Nobody left: the error of the last one tried.
    events = stream(client, user, mode="byok", provider="openai_compatible", model="spent-model",
                    fallbacks=[{"provider": "openai_compatible", "model": "busy-model"}], prompt="hello")
    assert events[-1]["type"] == "error" and events[-1]["code"] == "rate_limited"
    assert events[-1]["message"].endswith("Your other models didn't answer either.")
    # No fallbacks: one model, as before. A bad request (too long) is not something another model fixes.
    events = stream(client, user, mode="byok", provider="openai_compatible", model="spent-model", prompt="hello")
    assert events[-1]["code"] == "quota_exceeded" and not any(e["type"] == "notice" for e in events)
    events = stream(client, user, mode="byok", provider="openai_compatible", model="fake-coder", fallbacks=fallbacks, prompt="hi [fake:context]")
    assert events[-1]["code"] == "context_too_long" and [e["type"] for e in events].count("start") == 1


def test_a_silent_model_keeps_the_connection_alive(client, user, fake, cfg):
    """A thinking model can say nothing for minutes: the server sends a comment line the app ignores, so proxies
    and the app don't take the quiet connection for a dead one."""
    cfg(keepalive_s=0.2)
    client.put("/api/keys/openai_compatible", headers=user, json={"values": {"api_base": fake + "/v1", "api_key": "sk-slow-1234"}})
    body = {"mode": "byok", "provider": "openai_compatible", "model": "fake-coder", "messages": [{"role": "user", "content": "hi [fake:slow]"}]}
    with client.stream("POST", "/api/ai/stream", json=body, headers=user) as r:
        lines = [line for line in r.iter_lines() if line]
    pings = [i for i, line in enumerate(lines) if line == ": ping"]
    first_text = next(i for i, line in enumerate(lines) if '"delta"' in line)
    assert len(pings) >= 2 and pings[0] < first_text, lines[:8]
    assert json.loads(lines[-1][6:])["type"] == "done"


def test_long_answers_for_models_that_allow_them(client, user, fake, cfg):
    """Models that can write long answers get their own limit, so a big file isn't cut in pieces; others keep the cap."""
    from app.ai import registry
    assert registry.long_output("gemini/gemini-3.6-flash") == 65_536 and registry.long_output("google/gemini-2.5-pro") == 65_536
    assert registry.long_output("anthropic/claude-sonnet-4-5") == 32_000 and registry.long_output("gpt-5-mini") == 32_768
    assert registry.long_output("fake-coder") is None and registry.long_output("gemini/gemma-4-31b-it") is None
    client.put("/api/keys/openai_compatible", headers=user, json={"values": {"api_base": fake + "/v1", "api_key": "sk-long-1234"}})
    stream(client, user, mode="byok", provider="openai_compatible", model="gemini-3.6-flash", prompt="hello")
    assert fake_provider.Handler.requests[-1]["body"]["max_tokens"] == 65_536
    cfg(long_output_tokens=40_000)
    stream(client, user, mode="byok", provider="openai_compatible", model="gemini-3.6-flash", prompt="hello")
    assert fake_provider.Handler.requests[-1]["body"]["max_tokens"] == 40_000


def test_an_empty_answer_moves_on_to_the_next_model(client, user, fake, cfg):
    """A thinking model that spent its whole limit thinking answers nothing: Forge Cloud asks the next model."""
    cfg(platform_models="hosted_vllm/silent-thinker,hosted_vllm/good-model", vllm_base_url=fake + "/v1")
    events = stream(client, user, mode="platform", prompt="hello")
    assert [e["model"] for e in events if e["type"] == "start"] == ["hosted_vllm/silent-thinker", "hosted_vllm/good-model"]
    note = next(e for e in events if e["type"] == "notice")
    assert note["code"] == "empty_answer"
    assert note["text"] == "silent-thinker sent back an empty answer, so Forge Cloud switched to good-model."
    assert "".join(e["text"] for e in events if e["type"] == "delta")
    assert events[-1]["type"] == "done"
    # With nobody left to ask, the user is told what happened.
    cfg(platform_models="hosted_vllm/silent-only", vllm_base_url=fake + "/v1")
    events = stream(client, user, mode="platform", prompt="hello")
    assert events[-1]["type"] == "error" and events[-1]["code"] == "empty_answer"
    assert events[-1]["message"] == "silent-only sent back an empty answer."
