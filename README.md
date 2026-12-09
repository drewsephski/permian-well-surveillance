# Permian Well Surveillance

A production engineer's morning starts with one question: which of my wells are slipping, and why? This is my take on a dashboard that answers it fast.

It tracks daily oil, gas and water for a field of Permian wells, compares each well's last 3 days to its prior 30, and flags the ones that dropped off. Then Claude writes a short morning summary: which wells to look at first, what the numbers show, and what to check given how each well is produced (ESP, rod pump, gas lift or flowing).

> This is an independent project, not affiliated with Occidental Petroleum (Oxy) or any other operator. Every well in it is synthetic.

**Status:** still building. The backend works and has 35 passing tests. The dashboard, Terraform and the AWS deploy are in progress.

## Why the data is synthetic

Public Permian data from the Texas RRC and New Mexico OCD is monthly and mostly reported by lease. Surveillance pretty much lives on daily, per-well numbers, and operators don't publish those. So I generate them. Each well follows an Arps decline curve, its gas and water ratios creep up as it ages, and it runs into the stuff engineers actually chase: downtime, ESP failures, rod pump wear, gas-lift problems, water breakthrough and paraffin. A given well on a given date always comes out the same, so the data is repeatable.

## How it works

```
EventBridge (daily) → ingest Lambda → Postgres (RDS) ← FastAPI on Lambda ← API Gateway ← CloudFront → React on S3
                            ↓                ↑
                        SQS queue → worker Lambda → Claude
```

Every morning a scheduled job loads the new day and recalculates alerts. It drops a job on an SQS queue, and a worker calls Claude and saves the summary. The React app reads everything through a read-only API. Secrets live in Secrets Manager, logs go to CloudWatch, infrastructure is Terraform, and GitHub Actions deploys through OIDC, so no AWS keys sit in the repo.

A few decisions I made on purpose:

- Comparing a 3-day average to the prior 30 days means one bad meter reading doesn't flag a well.
- If a well is down, I skip its oil and gas drop alerts for that day. One dead well shouldn't fire three alerts.
- The ingest catches up on any days it missed and is safe to run twice.
- The public API has no write endpoints, since the demo has no login.
- No Claude key? The worker writes a rule-based summary in the same format, so the dashboard still works.

## Run it locally

You'll need Docker, [uv](https://docs.astral.sh/uv/) and pnpm.

```bash
docker compose up -d                  # Postgres on localhost:5433
cd backend
uv sync
uv run python scripts/local_run.py    # migrate, load 180 days of wells, write the summary
uv run uvicorn app.api:app --reload   # API docs at http://localhost:8000/api/docs
uv run pytest
```

Set `ANTHROPIC_API_KEY` and run `local_run.py --force` to get a summary from Claude instead of the rule-based one.

Built with React, TypeScript, Tailwind, FastAPI, PostgreSQL, AWS (Lambda, RDS, SQS, EventBridge, S3, CloudFront) and Terraform. MIT licensed.
