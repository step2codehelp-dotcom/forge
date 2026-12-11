"""The monthly budget for everyone and the cost alerts: an email once when today's cost passes the alert amount,
at 80% of the budget, and when Forge Cloud pauses for everyone (97%); raising the budget starts it again."""
import uuid
from datetime import datetime, timezone

import pytest

from .conftest import register

ADMIN = {"email": "admin@example.com", "password": "admin-test-password-123"}   # from conftest.py


@pytest.fixture(autouse=True)
def clean(client):
    yield
    from app import appsettings
    from app.ai import limits, pricing
    from app.db import SessionLocal
    from app.models import AppSetting
    with SessionLocal() as db:
        db.query(AppSetting).delete()
        db.commit()
    appsettings.clear_cache()
    pricing.clear_cache()
    limits.clear_totals()


def spend(uid, dollars):
    """Forge Cloud use today worth this many estimated dollars (default prices: $0.50 per million tokens in)."""
    from app.db import SessionLocal
    from app.models import Usage
    with SessionLocal() as db:
        db.add(Usage(user_id=uid, mode="platform", provider="groq", model="m", tokens_in=int(dollars * 2_000_000),
                     tokens_out=0, created_at=datetime.now(timezone.utc)))
        db.commit()


def test_budget_and_alerts(client, monkeypatch):
    from app import budget, notify
    from app.ai import limits
    from app.ai.errors import GatewayError

    sent = []
    monkeypatch.setattr(notify, "to_team", lambda subject, text: sent.append((subject, text)) or True)
    admin = {"Authorization": "Bearer " + client.post("/api/auth/login", json=ADMIN).json()["access_token"]}
    h, data = register(client)
    uid = uuid.UUID(data["user"]["id"])
    base = limits.cost_totals(fresh=True)   # other tests' use this month counts too

    # Nothing set: no alerts, no budget.
    assert budget.check_alerts() == []
    b = client.get("/api/admin/budget", headers=admin).json()
    assert b["budget_month"] is None and b["paused"] is False and b["email"] is False
    assert client.get("/api/admin/budget", headers=h).status_code == 403

    # A $1 budget on top of what's used, and an alert when today passes $0.30 more.
    r = client.patch("/api/admin/settings", headers=admin, json={"budget_month": round(base["month"] + 1, 6),
                                                                 "alert_cost_day": round(base["day"] + 0.3, 6)})
    assert r.status_code == 200
    assert client.patch("/api/admin/settings", headers=admin, json={"budget_month": -1}).status_code == 422

    spend(uid, 0.5)
    assert budget.check_alerts() == ["cost_alert.day"]
    assert "today passed" in sent[-1][0] and "This month so far" in sent[-1][1]
    assert budget.check_alerts() == []   # once a day

    spend(uid, 0.35)   # 85% of the budget
    assert budget.check_alerts() == ["cost_alert.warn"]
    assert "80% of this month's" in sent[-1][0]
    limits.clear_totals()
    limits.release_prompt(limits.reserve_prompt(uid))   # still answers

    spend(uid, 0.15)   # 100%: paused for everyone
    limits.clear_totals()
    with pytest.raises(GatewayError) as e:
        limits.reserve_prompt(uid)
    assert e.value.code == "quota_exceeded" and "paused for everyone until the 1st" in e.value.message
    assert e.value.resets_at is not None
    assert budget.check_alerts() == ["cost_alert.paused"]
    assert "is paused" in sent[-1][0] and "raise the budget" in sent[-1][1]
    assert budget.check_alerts() == []
    b = client.get("/api/admin/budget", headers=admin).json()
    assert b["paused"] is True and b["pct"] >= 0.97 and b["used_month"] == pytest.approx(base["month"] + 1)

    # Raising the budget starts Forge Cloud again at once.
    client.patch("/api/admin/settings", headers=admin, json={"budget_month": round(base["month"] + 2, 6)})
    limits.release_prompt(limits.reserve_prompt(uid))
    assert budget.check_alerts() == []   # 50% of the new budget

    # A new alert amount arms its alert again.
    client.patch("/api/admin/settings", headers=admin, json={"alert_cost_day": round(base["day"] + 0.9, 6)})
    assert budget.check_alerts() == ["cost_alert.day"]

    # Every alert is in the audit log (from Forge, with numbers only), and the budget can be taken away.
    log = [x for x in client.get("/api/admin/audit", headers=admin).json()["items"] if x["action"].startswith("cost_alert.")]
    assert [x["action"] for x in log] == ["cost_alert.day", "cost_alert.paused", "cost_alert.warn", "cost_alert.day"]
    assert all(x["actor"] == "Forge" and x["detail"]["emailed"] is True for x in log)
    client.patch("/api/admin/settings", headers=admin, json={"budget_month": None, "alert_cost_day": None})
    b = client.get("/api/admin/budget", headers=admin).json()
    assert b["budget_month"] is None and b["alert_cost_day"] is None and b["paused"] is False
    assert len(sent) == 4
