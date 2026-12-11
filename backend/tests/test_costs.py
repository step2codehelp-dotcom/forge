"""Estimated Forge Cloud cost: prices per million tokens, cost per person, the daily cost limit, and the
admin's per-person usage history."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest

from .conftest import register

ADMIN = {"email": "admin@example.com", "password": "admin-test-password-123"}   # from conftest.py


@pytest.fixture()
def admin(client):
    r = client.post("/api/auth/login", json=ADMIN)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(autouse=True)
def clean(client):
    yield
    from app import appsettings
    from app.ai import pricing
    from app.db import SessionLocal
    from app.models import AppSetting, PlatformModelRow
    with SessionLocal() as db:
        db.query(PlatformModelRow).delete()
        db.query(AppSetting).delete()
        db.commit()
    appsettings.clear_cache()
    pricing.clear_cache()


def add_usage(uid, *rows):
    from app.db import SessionLocal
    from app.models import Usage
    with SessionLocal() as db:
        for mode, provider, model, t_in, t_out, at in rows:
            db.add(Usage(user_id=uid, mode=mode, provider=provider, model=model, tokens_in=t_in, tokens_out=t_out, created_at=at))
        db.commit()


def test_prices_costs_and_the_daily_cost_limit(client, admin):
    from app.ai import limits, pricing
    from app.ai.errors import GatewayError
    from app.db import SessionLocal
    from app.models import PlatformModelRow

    headers, data = register(client)
    uid = uuid.UUID(data["user"]["id"])
    s = client.get("/api/admin/settings", headers=admin).json()
    assert (s["price_in"], s["price_out"], s["limit_cost_day"]) == (0.5, 1.5, None)

    # One model has its own price; the other uses the default ($0.50 in, $1.50 out per million tokens).
    with SessionLocal() as db:
        db.add(PlatformModelRow(provider="openai_compatible", model="pricey", position=1, price_in=10.0, price_out=None))
        db.commit()
    pricing.clear_cache()
    now = datetime.now(timezone.utc)
    add_usage(uid,
              ("platform", "openai_compatible", "openai/pricey", 100_000, 10_000, now),      # 1.00 + 0.015
              ("platform", "openrouter", "openrouter/x:free", 200_000, 100_000, now),         # 0.10 + 0.15
              ("platform", "openrouter", "openrouter/x:free", 1_000_000, 0, now - timedelta(days=40)),  # earlier
              ("byok", "groq", "groq/llama", 500_000, 500_000, now))                         # their own key: no cost
    u = next(x for x in client.get("/api/admin/users?q=" + data["user"]["email"], headers=admin).json()["items"])
    assert u["usage"]["prompts_day"] == 2 and u["usage"]["tokens_day"] == 410_000
    assert u["usage"]["cost_day"] == pytest.approx(1.265)

    # The person sees what they used against a limit; no limit yet.
    q = client.get("/api/ai/quota", headers=headers).json()
    assert q["cost_day"] == {"limit": None, "used": pytest.approx(1.265), "left": None, "warn_at": 0.8, "stop_at": 0.97}

    # A daily cost limit for everyone: Forge Cloud stops for the day at 97% of it ($1.265 is 97.3% of $1.30).
    assert client.patch("/api/admin/settings", headers=admin, json={"limit_cost_day": 1.30}).status_code == 200
    with pytest.raises(GatewayError) as e:
        limits.reserve_prompt(uid)
    assert e.value.code == "quota_exceeded" and "97% of today's Forge Cloud limit ($1.30)" in e.value.message
    assert e.value.resets_at is not None
    # At 96% it still answers ($1.265 of $1.32).
    client.patch("/api/admin/settings", headers=admin, json={"limit_cost_day": 1.32})
    limits.release_prompt(limits.reserve_prompt(uid))

    # A higher limit for this person wins over the default, and they can go on.
    r = client.patch(f"/api/admin/users/{uid}", headers=admin, json={"limit_cost_day": 2})
    assert r.status_code == 200 and r.json()["limits"]["limit_cost_day"] == 2
    row = limits.reserve_prompt(uid)
    limits.release_prompt(row)
    q = client.get("/api/ai/quota", headers=headers).json()
    assert q["cost_day"]["limit"] == 2 and q["cost_day"]["left"] == pytest.approx(0.735)

    # Raising the default price changes every estimate (the model with its own input price keeps it).
    client.patch("/api/admin/settings", headers=admin, json={"price_in": 1, "price_out": 3})
    q = client.get("/api/ai/quota", headers=headers).json()
    assert q["cost_day"]["used"] == pytest.approx(1.0 + 0.03 + 0.2 + 0.3)

    # Prices can't be negative.
    assert client.patch("/api/admin/settings", headers=admin, json={"price_in": -1}).status_code == 422


def test_model_prices_in_the_admin_list(client, admin):
    from app.db import SessionLocal
    from app.models import PlatformModelRow
    with SessionLocal() as db:
        row = PlatformModelRow(provider="openai_compatible", model="m1", position=1)
        db.add(row)
        db.commit()
        mid = str(row.id)
    r = client.patch(f"/api/admin/models/{mid}", headers=admin, json={"price_in": 0.2, "price_out": 0.8})
    assert r.status_code == 200 and (r.json()["price_in"], r.json()["price_out"]) == (0.2, 0.8)
    m = next(x for x in client.get("/api/admin/models", headers=admin).json() if x["id"] == mid)
    assert (m["price_in"], m["price_out"]) == (0.2, 0.8)
    r = client.patch(f"/api/admin/models/{mid}", headers=admin, json={"price_in": None, "price_out": None})
    assert (r.json()["price_in"], r.json()["price_out"]) == (None, None)            # back to the default price


def test_a_persons_usage_history(client, admin):
    headers, data = register(client)
    uid = uuid.UUID(data["user"]["id"])
    now = datetime.now(timezone.utc)
    add_usage(uid,
              ("platform", "openrouter", "openrouter/a:free", 1_000_000, 0, now),
              ("platform", "openrouter", "openrouter/a:free", 0, 1_000_000, now - timedelta(days=2)),
              ("platform", "openrouter", "openrouter/a:free", 5, 5, now - timedelta(days=45)),   # outside 30 days
              ("byok", "groq", "groq/llama", 300, 200, now))
    r = client.get(f"/api/admin/users/{uid}/usage", headers=admin)
    assert r.status_code == 200
    d = r.json()
    assert d["user"]["id"] == str(uid) and len(d["days"]) == 30
    assert d["days"][-1]["date"] == now.date().isoformat()
    today, two_ago = d["days"][-1], d["days"][-3]
    assert (today["prompts"], today["tokens_in"], today["cost"]) == (1, 1_000_000, 0.5)
    assert (today["own_answers"], today["own_tokens"]) == (1, 500)
    assert (two_ago["prompts"], two_ago["tokens_out"], two_ago["cost"]) == (1, 1_000_000, 1.5)
    assert sum(x["prompts"] for x in d["days"]) == 2
    assert d["models"] == [{"model": "openrouter/a:free", "name": "a:free", "prompts": 2, "tokens_in": 1_000_000,
                            "tokens_out": 1_000_000, "cost": 2.0, "price_in": 0.5, "price_out": 1.5}]
    assert d["own_keys"] == [{"provider": "groq", "name": "Groq", "answers": 1, "tokens": 500}]
    assert d["price_default"] == {"in": 0.5, "out": 1.5} and d["limits"]["limit_cost_day"] is None
    assert len(client.get(f"/api/admin/users/{uid}/usage?days=7", headers=admin).json()["days"]) == 7
    assert d["period"]["kind"] == "days" and d["period"]["days"] == 30 and d["period"]["today"] == now.date().isoformat()
    assert d["totals"]["prompts"] == 2 and d["totals"]["cost"] == 2.0 and d["totals"]["own_answers"] == 1
    # Only admins.
    assert client.get(f"/api/admin/users/{uid}/usage", headers=headers).status_code == 403
    assert client.get(f"/api/admin/users/{uuid.uuid4()}/usage", headers=admin).status_code == 404


def test_a_persons_usage_for_one_day_by_hour_and_for_a_month(client, admin):
    _, data = register(client)
    uid = uuid.UUID(data["user"]["id"])
    now = datetime.now(timezone.utc)
    day = (now - timedelta(days=40)).replace(hour=0, minute=0, second=0, microsecond=0)
    add_usage(uid,
              ("platform", "openrouter", "openrouter/a:free", 1_000_000, 0, day + timedelta(hours=10, minutes=30)),
              ("platform", "openrouter", "openrouter/a:free", 0, 1_000_000, day + timedelta(hours=14, minutes=5)),
              ("platform", "openrouter", "openrouter/a:free", 2_000_000, 0, day + timedelta(days=1, hours=9)),  # the next day
              ("byok", "groq", "groq/llama", 300, 200, day + timedelta(hours=14, minutes=50)))
    d = client.get(f"/api/admin/users/{uid}/usage?period=day&date={day.date().isoformat()}", headers=admin).json()
    assert d["period"] == {"kind": "day", "unit": "hour", "date": day.date().isoformat(), "current": False,
                           "start": day.date().isoformat(), "end": day.date().isoformat(),
                           "today": now.date().isoformat(), "this_month": now.strftime("%Y-%m")}
    assert len(d["buckets"]) == 24 and d["days"] == []
    assert d["buckets"][10]["t"] == day.strftime("%Y-%m-%dT10:00Z") and d["buckets"][10]["cost"] == 0.5
    assert (d["buckets"][14]["prompts"], d["buckets"][14]["cost"], d["buckets"][14]["own_answers"]) == (1, 1.5, 1)
    assert d["totals"] == {"prompts": 2, "tokens_in": 1_000_000, "tokens_out": 1_000_000, "own_answers": 1,
                           "own_tokens": 500, "cost": 2.0}
    assert d["models"][0]["prompts"] == 2 and d["own_keys"][0]["answers"] == 1
    # The whole month of that day, by day.
    m = client.get(f"/api/admin/users/{uid}/usage?period=month&month={day.strftime('%Y-%m')}", headers=admin).json()
    nxt = (day.replace(day=1) + timedelta(days=32)).replace(day=1)
    in_month = [x for x in (day, day + timedelta(days=1)) if x < nxt]
    assert m["period"]["kind"] == "month" and m["period"]["current"] is False
    assert len(m["buckets"]) == (nxt - day.replace(day=1)).days and m["buckets"][0]["date"] == day.replace(day=1).date().isoformat()
    assert m["totals"]["prompts"] == 1 + len(in_month)
    # Today and this month are the defaults; the future is today; bad dates are refused.
    t = client.get(f"/api/admin/users/{uid}/usage?period=day", headers=admin).json()
    assert t["period"]["date"] == now.date().isoformat() and t["period"]["current"] is True
    f = client.get(f"/api/admin/users/{uid}/usage?period=day&date=2999-01-01", headers=admin).json()
    assert f["period"]["date"] == now.date().isoformat()
    cm = client.get(f"/api/admin/users/{uid}/usage?period=month", headers=admin).json()
    assert cm["period"]["month"] == now.strftime("%Y-%m") and cm["buckets"][-1]["date"] == now.date().isoformat()
    assert client.get(f"/api/admin/users/{uid}/usage?period=day&date=2026-13-40", headers=admin).status_code == 422
    assert client.get(f"/api/admin/users/{uid}/usage?period=week", headers=admin).status_code == 422


def test_a_long_document_counts_as_one_prompt(client, admin, monkeypatch):
    """Agent writes a long document in parts: the first part is a prompt, the later parts are not, while
    their tokens and cost still count. The document id works only for its owner, for an hour, for 10 parts."""
    from app.ai import limits
    from app.ai.errors import GatewayError
    from app.db import SessionLocal
    from app.models import Usage

    headers, data = register(client)
    uid = uuid.UUID(data["user"]["id"])
    assert client.patch(f"/api/admin/users/{uid}", headers=admin, json={"limit_prompts_day": 2}).status_code == 200

    def part(doc=None, owner=uid):
        row = limits.reserve_prompt(owner, doc)
        limits.finish_usage(row, user_id=owner, mode="platform", provider="p", model="m", tokens_in=1000, tokens_out=2000)
        return row

    doc = uuid.uuid4()
    part(doc)
    part(doc)
    q = client.get("/api/ai/quota", headers=headers).json()
    assert (q["used"], q["left"]) == (1, 1)                 # two parts, one prompt
    assert q["tokens_day"]["used"] == 6000                   # both parts' tokens count
    assert q["cost_day"]["used"] == pytest.approx(0.007)     # and both parts' cost ($0.50 in, $1.50 out)

    part()                                                   # an ordinary prompt: the last one today
    with pytest.raises(GatewayError) as e:
        limits.reserve_prompt(uid)
    assert e.value.code == "quota_exceeded"
    part(doc)                                                # but the document already started can finish
    with pytest.raises(GatewayError):
        limits.reserve_prompt(uid, uuid.uuid4())             # a new document is a new prompt
    assert client.get("/api/ai/quota", headers=headers).json()["used"] == 2

    # Someone else's document id is just a prompt for them.
    other_headers, other = register(client)
    part(doc, uuid.UUID(other["user"]["id"]))
    assert client.get("/api/ai/quota", headers=other_headers).json()["used"] == 1

    # At most 10 parts for one prompt; after that each part counts.
    client.patch(f"/api/admin/users/{uid}", headers=admin, json={"limit_prompts_day": 100})
    big = uuid.uuid4()
    for _ in range(11):
        part(big)
    assert client.get("/api/ai/quota", headers=headers).json()["used"] == 4

    # A document started longer ago than the window (an hour; none here): its next part counts.
    old = uuid.uuid4()
    part(old)
    # Every part so far is "too old". A window below zero, not zero: on Windows two quick clock reads can be equal.
    monkeypatch.setitem(limits.GROUPS["agent"], "window", timedelta(seconds=-5))
    part(old)
    monkeypatch.undo()
    assert client.get("/api/ai/quota", headers=headers).json()["used"] == 6

    # The daily cost limit still stops a later part.
    client.patch(f"/api/admin/users/{uid}", headers=admin, json={"limit_cost_day": 0.01})
    with pytest.raises(GatewayError) as e:
        limits.reserve_prompt(uid, big)
    assert "of today's Forge Cloud limit" in e.value.message

    # The admin sees the document as one prompt, with all of its tokens.
    r = client.get(f"/api/admin/users/{uid}/usage?period=day", headers=admin).json()
    assert r["totals"]["prompts"] == 6 and r["totals"]["tokens_in"] == 17_000
    assert client.get("/api/admin/overview", headers=admin).status_code == 200
    with SessionLocal() as db:
        assert db.query(Usage).filter(Usage.user_id == uid, Usage.extra_part.is_(True)).count() == 11


def test_a_code_build_counts_as_one_prompt(client, admin):
    """Code builds an app as a plan, steps, retries and fixes: one prompt for up to 30 answers in 3 hours."""
    from app.ai import limits
    from app.ai.errors import GatewayError

    headers, data = register(client)
    uid = uuid.UUID(data["user"]["id"])
    assert client.patch(f"/api/admin/users/{uid}", headers=admin, json={"limit_prompts_day": 1}).status_code == 200

    def answer(build, purpose="code"):
        row = limits.reserve_prompt(uid, build, purpose)
        limits.finish_usage(row, user_id=uid, mode="platform", provider="p", model="m", tokens_in=100, tokens_out=100)

    build = uuid.uuid4()
    for _ in range(30):            # the plan, 7 steps and many fixes: still the one prompt of today
        answer(build)
    q = client.get("/api/ai/quota", headers=headers).json()
    assert (q["used"], q["left"]) == (1, 0) and q["tokens_day"]["used"] == 6000
    with pytest.raises(GatewayError) as e:
        answer(build)              # the 31st answer is a new prompt, and there is none left
    assert e.value.code == "quota_exceeded"

    # A long document keeps its own, smaller allowance: 10 answers.
    client.patch(f"/api/admin/users/{uid}", headers=admin, json={"limit_prompts_day": 100})
    doc = uuid.uuid4()
    for _ in range(11):
        answer(doc, "agent")
    assert client.get("/api/ai/quota", headers=headers).json()["used"] == 3
