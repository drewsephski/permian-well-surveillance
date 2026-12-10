"""Tiny Postgres layer on pg8000 (pure Python, so the Lambda zip needs no native driver).

Connections are reused across invocations of a warm Lambda. Lambda sends one request at a time
to an execution environment, so that is a pool of size 1. Locally, uvicorn runs sync endpoints on
a thread pool, so the connection is kept per thread (a pg8000 connection is not thread-safe).
"""

from __future__ import annotations

import ssl
import threading
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pg8000.exceptions
import pg8000.native

from .config import _secret_json, db_config

_CA_BUNDLE = Path(__file__).with_name("rds-global-bundle.pem")
_local = threading.local()


def _connect() -> pg8000.native.Connection:
    try:
        return _open()
    except pg8000.exceptions.DatabaseError as exc:
        # RDS rotates the managed master password (every 7 days by default). If the cached
        # secret is stale, Postgres answers 28P01 (invalid password): re-read it and retry once.
        if not (exc.args and isinstance(exc.args[0], dict) and exc.args[0].get("C") == "28P01"):
            raise
        _secret_json.cache_clear()
        return _open()


def _open() -> pg8000.native.Connection:
    cfg = db_config()
    ssl_context = None
    if cfg.ssl == "verify":
        # Verify the server certificate against Amazon's RDS CA bundle (downloaded at build).
        ssl_context = ssl.create_default_context(cafile=str(_CA_BUNDLE))
    elif cfg.ssl == "system":
        # Managed Postgres with a publicly trusted certificate (Neon): verify with the system CAs.
        ssl_context = ssl.create_default_context()
    elif cfg.ssl == "require":
        ssl_context = ssl.create_default_context()
        ssl_context.check_hostname = False
        ssl_context.verify_mode = ssl.CERT_NONE
    return pg8000.native.Connection(
        user=cfg.user,
        password=cfg.password,
        host=cfg.host,
        port=cfg.port,
        database=cfg.database,
        ssl_context=ssl_context,
        timeout=15,
    )


def connection() -> pg8000.native.Connection:
    conn = getattr(_local, "conn", None)
    if conn is None:
        conn = _local.conn = _connect()
    else:
        try:
            conn.run("SELECT 1")
        except Exception:
            reset()
            conn = _local.conn = _connect()
    return conn


def reset() -> None:
    conn = getattr(_local, "conn", None)
    if conn is not None:
        try:
            conn.close()
        except Exception:
            pass
    _local.conn = None


def query(sql: str, **params: Any) -> list[dict[str, Any]]:
    """Run SQL with :named params and return rows as dicts."""
    conn = connection()
    rows = conn.run(sql, **params)
    if not conn.columns:
        return []
    names = [c["name"] for c in conn.columns]
    return [dict(zip(names, row, strict=True)) for row in rows or []]


def query_one(sql: str, **params: Any) -> dict[str, Any] | None:
    rows = query(sql, **params)
    return rows[0] if rows else None


def execute(sql: str, **params: Any) -> None:
    connection().run(sql, **params)


@contextmanager
def transaction() -> Iterator[pg8000.native.Connection]:
    conn = connection()
    conn.run("BEGIN")
    try:
        yield conn
    except Exception:
        conn.run("ROLLBACK")
        raise
    else:
        conn.run("COMMIT")


def executemany(conn: pg8000.native.Connection, sql: str, rows: Sequence[dict[str, Any]]) -> None:
    stmt = conn.prepare(sql)
    try:
        for row in rows:
            stmt.run(**row)
    finally:
        stmt.close()
