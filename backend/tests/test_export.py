"""CSV downloads in the admin console: by day, person and team; numbers and emails only; safe in a spreadsheet."""
import csv
import io
import uuid

from .conftest import register

ADMIN = {"email": "admin@example.com", "password": "admin-test-password-123"}   # from conftest.py


def _admin(client):
    r = client.post("/api/auth/login", json=ADMIN)
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def _rows(r):
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    return list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))


def test_usage_csv(client):
    admin = _admin(client)
    h, data = register(client)
    uid = uuid.UUID(data["user"]["id"])
    team = client.post("/api/teams", headers=h, json={"name": "=HYPERLINK(\"x\")"}).json()
    from app.db import SessionLocal
    from app.models import Usage
    with SessionLocal() as db:
        db.add(Usage(user_id=uid, mode="platform", provider="groq", model="m", tokens_in=100, tokens_out=50,
                     team_id=uuid.UUID(team["id"])))
        db.add(Usage(user_id=uid, mode="byok", provider="openai", model="x", tokens_in=20, tokens_out=10))
        db.commit()

    assert client.get("/api/admin/export/usage.csv", headers=h).status_code == 403
    days = _rows(client.get("/api/admin/export/usage.csv?by=day&days=7", headers=admin))
    assert days[0][:3] == ["date_utc", "prompts", "tokens_in"] and len(days) == 8
    assert int(days[-1][1]) >= 1 and int(days[-1][5]) >= 1
    hours = _rows(client.get(f"/api/admin/export/usage.csv?by=day&period=day&user_id={uid}", headers=admin))
    assert hours[0][0] == "hour_utc" and len(hours) == 25 and sum(int(r[1]) for r in hours[1:]) == 1

    people = _rows(client.get("/api/admin/export/usage.csv?by=person", headers=admin))
    me = next(r for r in people if r[0] == data["user"]["email"])
    assert people[0][:2] == ["email", "role"] and me[6:9] == ["1", "100", "50"] and me[10] == "1"
    assert any(r[0] == ADMIN["email"] for r in people)   # everyone, also people with no use

    teams = _rows(client.get("/api/admin/export/usage.csv?by=team&period=month", headers=admin))
    row = next(r for r in teams[1:] if "HYPERLINK" in r[0])
    assert row[0].startswith("'=") and row[3] == "1" and row[5] == "1"   # a formula-looking name stays text
    members = _rows(client.get(f"/api/admin/export/usage.csv?by=person&team_id={team['id']}", headers=admin))
    assert members[0][:2] == ["email", "team_role"] and members[1][1] == "admin" and members[1][2] == "1"

    assert client.get(f"/api/admin/export/usage.csv?user_id={uuid.uuid4()}", headers=admin).status_code == 404
    audit = client.get("/api/admin/audit", headers=admin).json()["items"][0]
    assert audit["action"] == "export.usage" and audit["target"] == "by person"
