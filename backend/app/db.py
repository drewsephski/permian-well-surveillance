"""Tiny Postgres layer on pg8000 (pure Python, so the Lambda zip needs no native driver).

Connections are reused across invocations of a warm Lambda. With ~1 request at a time per
execution environment that is the same pattern as a pool of size 1.
"""

from __future__ import annotations

import ssl
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pg8000.native

from .config import db_config

_CA_BUNDLE = Path(__file__).with_name("rds-global-bundle.pem")
_conn: pg8000.native.Connection | None = None


def _connect() -> pg8000.native.Connection:
    cfg = db_config()
    ssl_context = None
    if cfg.ssl == "verify":
        # Verify the server certificate against Amazon's RDS CA bundle (downloaded at build).
        ssl_context = ssl.create_default_context(cafile=str(_CA_BUNDLE))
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
    global _conn
    if _conn is None:
        _conn = _connect()
    else:
        try:
            _conn.run("SELECT 1")
        except Exception:
            reset()
            _conn = _connect()
    return _conn


def reset() -> None:
    global _conn
    if _conn is not None:
        try:
            _conn.close()
        except Exception:
            pass
    _conn = None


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
