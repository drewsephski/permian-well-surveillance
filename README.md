# Permian Well Surveillance

A production engineer's morning starts with one question: which of my wells are slipping, and why? This is my take on a dashboard that answers it fast.

It tracks daily oil, gas and water for a field of Permian wells, compares each well's last 3 days to its prior 30, and flags the ones that dropped off. Then Claude writes a short morning summary: which wells to look at first, what the numbers show, and what to check given how each well is produced (ESP, rod pump, gas lift or flowing).

**Live demo: [permian-well-surveillance.vercel.app](https://permian-well-surveillance.vercel.app)**

> This is an independent project, not affiliated with Occidental Petroleum (Oxy) or any other operator. Every well in it is synthetic.

**Status:** the backend (42 tests), the dashboard, the Terraform and the GitHub Actions pipeline are done. The live demo runs on Vercel with Neon Postgres. The AWS deploy is next: [docs/AWS-SETUP.md](docs/AWS-SETUP.md) walks through it.

## Why the data is synthetic

Public Permian data from the Texas RRC and New Mexico OCD is monthly and mostly reported by lease. Surveillance pretty much lives on daily, per-well numbers, and operators don't publish those. So I generate them. Each well follows an Arps decline curve, its gas and water ratios creep up as it ages, and it runs into the stuff engineers actually chase: downtime, ESP failures, rod pump wear, gas-lift problems, water breakthrough and paraffin. A given well on a given date always comes out the same, so the data is repeatable.

## How it works

```mermaid
flowchart LR
  subgraph Daily["Every morning, 06:00 Central"]
    EB[EventBridge Scheduler] --> ING[Ingest Lambda]
    ING -- "summary job" --> Q[(SQS queue)]
    Q --> WK[Worker Lambda]
    Q -. "3 failures" .-> DLQ[(Dead-letter queue)]
    WK --> CL[Claude API]
  end
  ING --> DB[(RDS PostgreSQL)]
  WK --> DB
  U((Engineer)) --> CF[CloudFront]
  CF -- "/" --> S3[S3: React app]
  CF -- "/api/*" --> GW[API Gateway]
  GW --> API[FastAPI Lambda]
  API --> DB
  SM[Secrets Manager] -.-> API
  SM -.-> ING
  SM -.-> WK
  GH[GitHub Actions] -- "OIDC role: terraform apply, S3 sync" --> CF
```

Every morning a scheduled job loads the new day and recalculates alerts. It drops a job on an SQS queue, and a worker calls Claude and saves the summary. The React app reads everything through a read-only API. Secrets live in Secrets Manager, logs go to CloudWatch, infrastructure is Terraform, and GitHub Actions deploys through OIDC, so no AWS keys sit in the repo.

A few decisions I made on purpose:

- Comparing a 3-day average to the prior 30 days means one bad meter reading doesn't flag a well.
- If a well is down, I skip its oil and gas drop alerts for that day. One dead well shouldn't fire three alerts.
- The ingest catches up on any days it missed and is safe to run twice.
- The public API has no write endpoints, since the demo has no login.
- No Claude key? The worker writes a rule-based summary in the same format, with causes and checks from a per-lift-type checklist, so the dashboard still works.

## The dashboard

- **Morning summary** from Claude (or the rule-based fallback): the wells to look at first, the numbers behind each, likely causes and checks for that lift type.
- **KPI tiles** for field oil, gas and water against their 30-day averages, plus counts of flagged and down wells.
- **Map** of both sub-basins, with wells colored by status.
- **Well table** you can filter (needs attention, downtime, all), sort and search.
- **Well drawer**: oil, gas and water each charted against a dashed 30-day average, hours on production, alert history, and a table view of the same numbers.

React 19, TypeScript, Tailwind v4, shadcn/ui (Base UI) and ReUI components, Recharts through shadcn's chart wrapper, MapLibre with CARTO basemaps. Light and dark themes.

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

In a second terminal, start the dashboard (it proxies `/api` to the API on port 8000):

```bash
cd frontend
pnpm install
pnpm dev                              # http://localhost:5173
```

## Deploying

Terraform lives in `infra/`. `infra/bootstrap` is run once by hand: it creates the state bucket and the GitHub OIDC deploy role. `infra/app` is everything else, applied by GitHub Actions on every push to `main` after the tests pass. [docs/AWS-SETUP.md](docs/AWS-SETUP.md) covers the budget alert, the admin login, costs (about $18–19 a month gross, mostly the database, and $0 while new-account credits last) and teardown.

Built with React, TypeScript, Tailwind, FastAPI, PostgreSQL, AWS (Lambda, RDS, SQS, EventBridge, S3, CloudFront) and Terraform. MIT licensed.
