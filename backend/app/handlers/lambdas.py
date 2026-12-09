"""AWS Lambda entry points. One zip, four handlers:

  api      API Gateway HTTP API -> FastAPI (via Mangum)
  ingest   EventBridge Scheduler (daily) -> load production, alerts -> SQS job
  worker   SQS -> AI morning summary -> Postgres
  migrate  invoked by the deploy pipeline -> run SQL migrations, seed on first deploy
"""

from __future__ import annotations

import json
from datetime import date

from mangum import Mangum

from ..api import app
from ..config import summary_queue_url
from ..ingest import log, run_ingest
from ..migrate import migrate
from ..summary import process_summary

_mangum = Mangum(app, lifespan="off")


def api(event, context):
    return _mangum(event, context)


def _send_summary_job(summary_date: date, force: bool = False) -> None:
    url = summary_queue_url()
    if not url:
        process_summary(summary_date, force=force)  # local / no queue: do it inline
        return
    import boto3

    body = {"summary_date": summary_date.isoformat(), "force": force}
    boto3.client("sqs").send_message(QueueUrl=url, MessageBody=json.dumps(body))
    log("summary_job_sent", **body)


def ingest(event, context):
    event = event or {}
    through = date.fromisoformat(event["through"]) if event.get("through") else None
    result = run_ingest(trigger=event.get("trigger", "schedule"), through=through)
    if result["summary_queued"] or event.get("force_summary"):
        _send_summary_job(result["last_date"], force=bool(event.get("force_summary")))
    return json.loads(json.dumps(result, default=str))


def worker(event, context):
    """SQS batch handler. Reports failures per message so only failed jobs are retried."""
    failures = []
    for record in event.get("Records", []):
        try:
            body = json.loads(record["body"])
            process_summary(date.fromisoformat(body["summary_date"]), force=body.get("force", False))
        except Exception as exc:
            log("worker_message_failed", message_id=record.get("messageId"), error=str(exc))
            failures.append({"itemIdentifier": record["messageId"]})
    return {"batchItemFailures": failures}


def migrate_handler(event, context):
    applied = migrate()
    seeded = None
    from .. import db

    if not db.query_one("SELECT 1 AS x FROM daily_production LIMIT 1"):
        seeded = ingest({"trigger": "seed"}, context)
    return {"applied": applied, "seeded": seeded}
