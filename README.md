# Permian Well Surveillance

A daily well surveillance dashboard for oil and gas production engineers. It shows wells on a list and a map, compares each well's oil, gas and water to its trailing 30-day average, flags the wells that are underperforming, and writes an AI morning summary that explains which wells need attention and why.

> **Independent demo, not affiliated with Occidental Petroleum (Oxy) or any other operator.** All well data is **synthetic**, generated to look like Permian Basin horizontal wells. No real operator data is used.

**Status:** in progress. The backend (API, scheduled ingest, flagging rules, AI summary worker, tests) works. The dashboard UI, Terraform and the AWS deployment are being built now.

## What it does

- **Exception-based surveillance.** Each well's last 3 days are compared to its prior 30 days. The app flags oil drops (15% or more is medium, 30% or more is high), gas drops, water-cut rises and downtime. Downtime hides that well's oil and gas drop flags for the same day, so one problem doesn't raise three alerts.
- **AI morning summary.** A worker sends the day's flagged wells to Claude and stores a ranked briefing as JSON: the issue, the evidence, likely causes and the next checks for each well's lift type. Without an API key it writes a rule-based summary in the same format.
- **Scheduled, idempotent ingest.** A daily job loads any new production days, recomputes alerts and queues the summary job. If a run is missed, the next one catches up, and running it twice changes nothing.

## Architecture (target)

```
EventBridge Scheduler (daily)
        │
        ▼
  Ingest Lambda ──► RDS PostgreSQL ◄── API Lambda (FastAPI) ◄── API Gateway ◄─┐
        │                ▲                                                    │
        ▼                │                                         CloudFront ┤
     SQS queue ──► Worker Lambda ──► Claude API                               │
                                                        S3 (React app) ◄──────┘
Secrets Manager: DB credentials and API key · CloudWatch: logs and alarms
Terraform: all infrastructure · GitHub Actions: tests, then deploy via OIDC (no stored AWS keys)
```

## Stack

| Layer | Tech |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, Recharts, MapLibre |
| API | Python, FastAPI, Mangum (on AWS Lambda) |
| Database | PostgreSQL (Amazon RDS), plain SQL migrations |
| Jobs | EventBridge Scheduler → Lambda → SQS → Lambda |
| AI | Claude API with structured JSON output |
| Infra / CI | Terraform, GitHub Actions with OIDC |

## Run it locally

Requires Docker, [uv](https://docs.astral.sh/uv/) and pnpm.

```bash
docker compose up -d                       # Postgres on localhost:5433
cd backend
uv sync
uv run python scripts/local_run.py         # migrate, load 180 days of synthetic data, write the summary
uv run uvicorn app.api:app --reload        # API on http://localhost:8000/api/docs
uv run pytest                              # tests (the API tests use the local Postgres)
```

Set `ANTHROPIC_API_KEY` before `local_run.py --force` to get a Claude-written summary instead of the rule-based one.

## Why the data is synthetic

Public Permian production data (Texas Railroad Commission, New Mexico OCD) is reported monthly, mostly per lease. Surveillance runs on daily, per-well numbers, which operators don't publish. So the app generates wells that follow Arps hyperbolic decline curves, with gas-oil and water-oil ratios that rise over time, daily noise, and realistic events: unplanned downtime, ESP failures, rod pump wear, gas-lift problems, water breakthrough and paraffin. Each day's numbers depend only on the well and the date, so the same day always comes out the same.

## License

[MIT](LICENSE)
