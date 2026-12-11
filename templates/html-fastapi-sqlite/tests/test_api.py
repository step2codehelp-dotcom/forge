import os

os.environ["DATABASE_FILE"] = ":memory:"

from fastapi.testclient import TestClient  # noqa: E402

from backend.main import app  # noqa: E402

client = TestClient(app)


def test_health():
    assert client.get("/api/health").json() == {"status": "ok"}


def test_items():
    r = client.post("/api/items", json={"title": "Test"})
    assert r.status_code == 201
    item = r.json()
    assert client.patch(f"/api/items/{item['id']}", json={"done": True}).json()["done"] is True
    assert client.get("/api/items").json()[0]["title"] == "Test"
    assert client.delete(f"/api/items/{item['id']}").status_code == 204


def test_page():
    assert "My list" in client.get("/").text
