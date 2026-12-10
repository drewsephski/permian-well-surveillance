"""The cron route is the only thing on the public API that writes, so its guard is tested
on its own, with the ingest replaced by a stub: no database needed."""

import pytest
from fastapi.testclient import TestClient

from app.handlers import vercel


@pytest.fixture()
def calls(monkeypatch):
    seen = []
    monkeypatch.setattr(vercel, "ingest", lambda event, ctx: seen.append(event) or {"ok": True})
    return seen


def test_closed_when_no_secret_is_configured(monkeypatch, calls):
    monkeypatch.delenv("CRON_SECRET", raising=False)
    client = TestClient(vercel.app)
    assert client.get("/api/cron/ingest").status_code == 401
    assert client.get("/api/cron/ingest", headers={"Authorization": "Bearer "}).status_code == 401
    assert calls == []


def test_rejects_missing_or_wrong_secret(monkeypatch, calls):
    monkeypatch.setenv("CRON_SECRET", "s3cret-for-tests-only")
    client = TestClient(vercel.app)
    assert client.get("/api/cron/ingest").status_code == 401
    assert client.get("/api/cron/ingest", headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.get("/api/cron/ingest", headers={"Authorization": "s3cret-for-tests-only"}).status_code == 401
    assert calls == []


def test_runs_the_ingest_with_the_right_secret(monkeypatch, calls):
    monkeypatch.setenv("CRON_SECRET", "s3cret-for-tests-only")
    client = TestClient(vercel.app)
    res = client.get("/api/cron/ingest", headers={"Authorization": "Bearer s3cret-for-tests-only"})
    assert res.status_code == 200
    assert res.json() == {"ok": True}
    assert calls == [{"trigger": "schedule"}]


def test_route_stays_out_of_the_public_docs():
    assert "/api/cron/ingest" not in vercel.app.openapi()["paths"]
