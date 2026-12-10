import os
import tempfile
import uuid
from pathlib import Path

import pytest

# Settings are read once at import, so set the test environment first.
_TMP = Path(tempfile.mkdtemp(prefix="forge-test-"))
# Tests use a fresh SQLite file unless FORGE_TEST_DATABASE_URL points at an empty test database
# (for example a local Postgres). DATABASE_URL itself is never used, so tests can't touch real data.
os.environ["DATABASE_URL"] = os.environ.get("FORGE_TEST_DATABASE_URL") or f"sqlite:///{(_TMP / 'test.db').as_posix()}"
os.environ["MIGRATION_DATABASE_URL"] = ""  # an empty env var also overrides any value in .env
os.environ["MOCK_AI"] = "1"
os.environ["MOCK_AI_TOKENS"] = "30"
os.environ["MOCK_AI_DELAY_MS"] = "0"
os.environ["GATEWAY_PRELOAD"] = "0"   # gateway tests load LiteLLM when they need it
os.environ["PLATFORM_MODELS"] = ""
os.environ["ENCRYPTION_KEY"] = "test-encryption-key"
os.environ["VERSIONS_KEPT"] = "3"
os.environ["MAX_FILE_BYTES"] = "2000"
os.environ["JWT_SECRET"] = "test-secret-that-is-long-enough-for-hs256-0123456789"
os.environ["ADMIN_EMAIL"] = "admin@example.com"          # test-only admin, created on start-up
os.environ["ADMIN_PASSWORD"] = "admin-test-password-123"
os.environ["ADMIN_PASSWORD_RESET"] = "0"
os.environ["SIGNUP_MODE"] = "open"

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="session", autouse=True)
def migrated_db():
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "alembic"))
    cfg.attributes["configure_logger"] = False
    command.upgrade(cfg, "head")
    yield


@pytest.fixture()
def client():
    from app.main import app
    with TestClient(app) as c:
        yield c


def register(client, email=None, password="correct-horse-battery"):
    email = email or f"user-{uuid.uuid4().hex[:10]}@example.com"
    r = client.post("/api/auth/register", json={"email": email, "password": password})
    assert r.status_code == 201, r.text
    data = r.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, data


@pytest.fixture()
def user(client):
    headers, data = register(client)
    return headers
