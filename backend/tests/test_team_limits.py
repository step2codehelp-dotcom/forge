"""A daily Forge Cloud cost limit for a team's shared work, set by a site admin: Forge Cloud stops on the team's
chats and projects at 97% of it, people's own chats keep working, and the team sees the limit."""
import uuid
from datetime import datetime, timezone

import pytest

from .conftest import register

ADMIN = {"email": "admin@example.com", "password": "admin-test-password-123"}   # from conftest.py


def test_team_daily_cost_limit(client):
    from app.ai import limits
    from app.ai.errors import GatewayError
    from app.db import SessionLocal
    from app.models import Usage

    admin = {"Authorization": "Bearer " + client.post("/api/auth/login", json=ADMIN).json()["access_token"]}
    h, data = register(client)
    uid = uuid.UUID(data["user"]["id"])
    team = client.post("/api/teams", headers=h, json={"name": "Night class"}).json()
    tid = uuid.UUID(team["id"])
    with SessionLocal() as db:   # $0.50 of Forge Cloud today on the team's work (default prices: $0.50 per million in)
        db.add(Usage(user_id=uid, mode="platform", provider="groq", model="m", tokens_in=1_000_000, tokens_out=0,
                     team_id=tid, created_at=datetime.now(timezone.utc)))
        db.commit()

    # No limit yet: it answers, and the team shows no limit.
    limits.release_prompt(limits.reserve_prompt(uid, team_id=tid))
    assert "limit" not in client.get(f"/api/teams/{tid}", headers=h).json()

    # Only a site admin sets it; not below zero; the team must exist.
    assert client.patch(f"/api/admin/teams/{tid}", headers=h, json={"limit_cost_day": 1}).status_code == 403
    assert client.patch(f"/api/admin/teams/{tid}", headers=admin, json={"limit_cost_day": -1}).status_code == 422
    assert client.patch(f"/api/admin/teams/{uuid.uuid4()}", headers=admin, json={"limit_cost_day": 1}).status_code == 404

    # $0.50 is 100% of a $0.50 limit: Forge Cloud stops on the team's work, with the team's name in the message.
    r = client.patch(f"/api/admin/teams/{tid}", headers=admin, json={"limit_cost_day": 0.5})
    assert r.status_code == 200 and r.json()["limit_cost_day"] == 0.5
    with pytest.raises(GatewayError) as e:
        limits.reserve_prompt(uid, team_id=tid)
    assert e.value.code == "quota_exceeded" and 'The team "Night class" has used 100%' in e.value.message
    assert e.value.resets_at is not None
    limits.release_prompt(limits.reserve_prompt(uid))   # their own chats still work

    # The team, the admin's team page and the teams list show the limit and today's use.
    mine = client.get(f"/api/teams/{tid}", headers=h).json()["limit"]
    assert mine["cost_day"] == 0.5 and mine["used_today"] == pytest.approx(0.5) and mine["stop_at"] == 0.97
    page = client.get(f"/api/admin/teams/{tid}/usage", headers=admin).json()["team"]["limit"]
    assert page["cost_day"] == 0.5 and page["used_today"] == pytest.approx(0.5)
    row = next(t for t in client.get("/api/admin/teams", headers=admin).json()["teams"] if t["id"] == str(tid))
    assert row["limit_cost_day"] == 0.5

    # Just under 97% ($0.50 of $0.52 is 96%): it answers.
    client.patch(f"/api/admin/teams/{tid}", headers=admin, json={"limit_cost_day": 0.52})
    limits.release_prompt(limits.reserve_prompt(uid, team_id=tid))

    # Taking the limit away, and every change is in the audit log.
    assert client.patch(f"/api/admin/teams/{tid}", headers=admin, json={"limit_cost_day": None}).json()["limit_cost_day"] is None
    limits.release_prompt(limits.reserve_prompt(uid, team_id=tid))
    log = [x for x in client.get("/api/admin/audit", headers=admin).json()["items"] if x["action"] == "team.limits"]
    assert len(log) == 3 and log[0]["target"] == "Night class"
