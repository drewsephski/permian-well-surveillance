"""Vercel entry point: the same FastAPI app as everywhere else, plus the daily ingest.

AWS runs the ingest from EventBridge Scheduler, which nothing on the internet can call.
Vercel Cron can only make an HTTP request, so here the ingest is a route. Vercel sends
`Authorization: Bearer $CRON_SECRET` with every cron request; anything else gets a 401,
and with no secret configured the route is closed to everyone.
"""

from __future__ import annotations

import hmac
import os
from typing import Annotated

from fastapi import Header, HTTPException

from ..api import app
from .lambdas import ingest

__all__ = ["app"]


@app.get("/api/cron/ingest", include_in_schema=False)
def cron_ingest(authorization: Annotated[str | None, Header()] = None):
    secret = os.environ.get("CRON_SECRET")
    expected = f"Bearer {secret}".encode()
    if not secret or not hmac.compare_digest((authorization or "").encode(), expected):
        raise HTTPException(401, "Unauthorized")
    # No SUMMARY_QUEUE_URL on Vercel, so the summary is written in this same request.
    return ingest({"trigger": "schedule"}, None)
