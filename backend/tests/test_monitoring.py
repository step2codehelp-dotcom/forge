"""Error reports: off without a DSN, and nothing private in what would be sent."""
import json
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from app import monitoring

FAKE_KEY = "sk-proj-" + "A1b2C3d4E5f6G7h8I9j0" * 2
FAKE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXZhbHVlLTEyMzQ"
# Built from parts: Sentry attaches a few lines of source code around each frame, and a literal
# written next to the route below would show up there as code, not as request data.
PROMPT = " ".join(["my", "secret", "prompt"])


def test_off_without_dsn():
    assert monitoring.init(SimpleNamespace(sentry_dsn="", environment="test", sentry_traces_rate=0.0), "x") is False


def test_scrub_removes_private_data():
    event = {
        "request": {"url": "https://api.example.com/api/ai/stream?token=abc", "method": "POST",
                    "data": {"messages": [{"content": "my secret prompt"}]}, "cookies": {"s": "1"},
                    "query_string": "token=abc",
                    "headers": {"Authorization": "Bearer " + FAKE_JWT, "Cookie": "s=1", "User-Agent": "test"}},
        "user": {"email": "someone@example.com", "ip_address": "1.2.3.4"},
        "exception": {"values": [{"type": "ValueError", "value": f"bad key {FAKE_KEY} for postgresql://u:pw@host/db",
                                  "stacktrace": {"frames": [{"function": "f", "vars": {"api_key": FAKE_KEY}}]}}]},
        "breadcrumbs": {"values": [{"message": "called with " + FAKE_KEY, "data": {"body": "prompt"}}]},
        "extra": {"anything": FAKE_KEY},
    }
    out = json.dumps(monitoring.scrub(event))
    for private in (FAKE_KEY, FAKE_JWT, "my secret prompt", "someone@example.com", "1.2.3.4", "pw@host", "token=abc"):
        assert private not in out, private
    assert "User-Agent" in out and "ValueError" in out and "[hidden]" in out


def test_end_to_end_report_has_no_private_data():
    sentry_sdk = pytest.importorskip("sentry_sdk")
    from sentry_sdk.transport import Transport

    sent = []

    class Capture(Transport):
        def capture_envelope(self, envelope):
            sent.append(envelope.serialize().decode("utf-8", "replace"))

    sentry_sdk.init(dsn="https://public@o0.ingest.sentry.io/0", transport=Capture, data_collection=monitoring.DATA_COLLECTION,
                    max_request_body_size="never", before_send=monitoring.scrub)
    try:
        app = FastAPI()

        @app.post("/boom")
        async def boom(request: Request):
            body = await request.json()
            api_key = body["key"]   # a local variable holding a secret
            raise RuntimeError("provider refused key " + api_key)

        client = TestClient(app, raise_server_exceptions=False)
        r = client.post("/boom", json={"key": FAKE_KEY, "prompt": PROMPT},
                        headers={"Authorization": "Bearer " + FAKE_JWT})
        assert r.status_code == 500
        sentry_sdk.flush(2)
    finally:
        sentry_sdk.get_client().close()
        sentry_sdk.init(dsn=None)

    report = "\n".join(sent)
    assert "RuntimeError" in report, "the error was not reported"
    for private in (FAKE_KEY, FAKE_JWT, PROMPT):
        assert private not in report, private
