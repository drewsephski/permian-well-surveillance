"""Integration tests run against a real Postgres (docker-compose locally, a service
container in GitHub Actions). They are skipped if no database is reachable."""

import os
from datetime import date

import pytest

TEST_DB_URL = os.environ.get("TEST_DATABASE_URL", "postgresql://pws:pws@localhost:5433/pws_test")
AS_OF = date(2026, 12, 1)


@pytest.fixture(scope="session")
def seeded_db():
    import pg8000.native

    admin_url = TEST_DB_URL.rsplit("/", 1)[0] + "/postgres"
    from urllib.parse import urlparse

    u = urlparse(admin_url)
    try:
        admin = pg8000.native.Connection(
            user=u.username, password=u.password, host=u.hostname, port=u.port or 5432,
            database="postgres", timeout=3,
        )
    except Exception as exc:  # pragma: no cover
        pytest.skip(f"Postgres not reachable: {exc}")
    name = urlparse(TEST_DB_URL).path.lstrip("/")
    admin.run(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
    admin.run(f'CREATE DATABASE "{name}"')
    admin.close()

    os.environ["DATABASE_URL"] = TEST_DB_URL
    os.environ.pop("ANTHROPIC_API_KEY", None)
    os.environ.pop("ANTHROPIC_SECRET_ARN", None)
    os.environ.pop("SUMMARY_QUEUE_URL", None)
    from app import db
    from app.ingest import run_ingest
    from app.migrate import migrate

    db.reset()
    migrate()
    result = run_ingest(trigger="seed", through=AS_OF)
    yield result
    db.reset()


@pytest.fixture()
def client(seeded_db):
    from fastapi.testclient import TestClient

    from app.api import app

    return TestClient(app)
