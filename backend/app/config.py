"""Runtime settings.

Locally everything comes from environment variables (DATABASE_URL, ANTHROPIC_API_KEY).
On AWS, Lambda environment variables only hold *pointers* (secret ARNs, hostnames); the
secret values themselves are read from AWS Secrets Manager at cold start and cached for the
life of the Lambda execution environment.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from functools import lru_cache
from urllib.parse import unquote, urlparse
from zoneinfo import ZoneInfo

FIELD_TZ = ZoneInfo("America/Chicago")  # Permian ops run on Central time


@dataclass(frozen=True)
class DbConfig:
    host: str
    port: int
    database: str
    user: str
    password: str
    ssl: str  # 'disable' | 'verify'


@lru_cache(maxsize=8)
def _secret_json(arn: str) -> dict:
    import boto3  # provided by the Lambda runtime; only needed on AWS

    value = boto3.client("secretsmanager").get_secret_value(SecretId=arn)["SecretString"]
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return {"value": value}


def db_config() -> DbConfig:
    url = os.environ.get("DATABASE_URL")
    if url:
        u = urlparse(url)
        return DbConfig(
            host=u.hostname or "localhost",
            port=u.port or 5432,
            database=(u.path or "/pws").lstrip("/"),
            user=unquote(u.username or ""),
            password=unquote(u.password or ""),
            ssl=os.environ.get("DB_SSL", "disable"),
        )
    secret = _secret_json(os.environ["DB_SECRET_ARN"])  # RDS-managed master secret
    return DbConfig(
        host=os.environ["DB_HOST"],
        port=int(os.environ.get("DB_PORT", "5432")),
        database=os.environ.get("DB_NAME", "pws"),
        user=secret["username"],
        password=secret["password"],
        ssl=os.environ.get("DB_SSL", "verify"),
    )


def anthropic_api_key() -> str | None:
    key = os.environ.get("ANTHROPIC_API_KEY")
    if key:
        return key
    arn = os.environ.get("ANTHROPIC_SECRET_ARN")
    if not arn:
        return None
    try:
        secret = _secret_json(arn)
    except Exception:  # secret exists but has no value yet -> fall back to rules summary
        return None
    key = secret.get("ANTHROPIC_API_KEY") or secret.get("value")
    return key or None


def claude_model() -> str:
    return os.environ.get("CLAUDE_MODEL", "claude-opus-5-5")


def summary_queue_url() -> str | None:
    return os.environ.get("SUMMARY_QUEUE_URL")


def field_today() -> date:
    """Calendar date in the field's time zone."""
    return datetime.now(FIELD_TZ).date()


def latest_production_day() -> date:
    """Morning reports cover the previous 24 hours, so the newest complete day is yesterday."""
    return field_today() - timedelta(days=1)
