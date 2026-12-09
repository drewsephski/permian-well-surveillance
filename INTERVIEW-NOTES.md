# Interview notes

Personal prep for the Oxy Full-Stack Software Engineer interview (req JR111543). Everything below describes only what this project actually does. **Don't use the AWS parts until you've done the deploy in [docs/AWS-SETUP.md](docs/AWS-SETUP.md) yourself.** The answers are true once you have, and not before.

---

## 60–90 second walkthrough

> "This is a well surveillance dashboard for a production engineer's morning. Forty synthetic Permian wells, Midland and Delaware basins, with daily oil, gas and water. I generate the data because public RRC and OCD data is monthly and by lease, and surveillance needs daily per-well numbers. Each well follows an Arps decline with realistic failure events: ESP trips, rod pump wear, gas-lift problems, water breakthrough.
>
> Every morning an EventBridge schedule runs an ingest Lambda. It loads the new day into Postgres on RDS and recomputes alerts: a well gets flagged when its 3-day average drops 15% below its trailing 30 days, when water cut climbs 8 points, or when it's down most of the day. Then it drops a job on SQS, and a worker Lambda asks Claude for a summary: which wells to look at first, the numbers behind it, and what to check given the lift type. That comes back as structured JSON, and if there's no API key it falls back to a rule-based summary in the same shape.
>
> The front end is React and TypeScript on S3 behind CloudFront. CloudFront also routes /api to a FastAPI app on Lambda, so there's one origin and no CORS. All of it is Terraform, and GitHub Actions deploys it through OIDC, so there are no AWS keys in GitHub. The thing I'd point at is the alert logic: comparing 3 days to 30 so one bad meter reading doesn't page anyone, and suppressing drop alerts when a well is simply down."

(Demo order: the summary card → click the top well → drawer charts with the 30-day dashed line → the well table filters → "How the data gets here" panel.)

---

## "Tell me about your AWS experience."

Fill the bracket with your real background, then keep the rest as is:

> "Most of my production work has been on [Vercel, Neon and similar managed platforms], so before this I hadn't owned an AWS deployment end to end. For this project I did: I set up the account myself with a budget alert and SSO, and wrote the Terraform for Lambda, API Gateway, RDS Postgres, SQS with a dead-letter queue, EventBridge Scheduler, Secrets Manager, S3 and CloudFront. GitHub Actions deploys it through an OIDC role scoped to this repo's main branch, with least-privilege roles for each function. I'd call it solid hands-on experience with the core serverless services on a small system, not years of running AWS at scale. Mapping it onto what I already knew was quick, though: Lambda is Vercel Functions, RDS is Neon, SQS plus EventBridge is Trigger.dev."

Don't claim: production AWS at a job, VPC design you didn't do, EKS/ECS, multi-account setups, or certifications.

---

## Likely follow-ups

**How did you handle IAM / least privilege?**
Each Lambda has its own role. The API can only write its logs and read the DB secret. The ingest can also send to the one SQS queue. The worker can read from that queue and read the Anthropic secret. The CI role trusts only GitHub's OIDC token for `repo:drewsephski/permian-well-surveillance:ref:refs/heads/main`. Its permissions are limited to resources named `pws-*` wherever AWS supports it. It can't read secret values and has an explicit deny on modifying itself. Where a service can't be scoped by name (CloudFront, API Gateway creation) I left a comment saying so rather than pretending.

**Why Lambda and not Fargate or EC2?**
Traffic is tiny and spiky: one scheduled job a day and a handful of dashboard reads. Lambda costs nothing idle and needs no patching. I'd move to Fargate if requests got long-running (over 15 minutes), needed steady high concurrency where per-request pricing loses, or needed a persistent process like websockets or a connection pool. EC2 only if I needed control of the host or special hardware. The FastAPI app runs unchanged under uvicorn, so moving it to a container is a Dockerfile, not a rewrite.

**How are secrets handled?**
Nothing secret is in git, Terraform state or GitHub. RDS generates and rotates the database password in Secrets Manager. The code re-reads it if Postgres rejects a stale cached password after a rotation. Terraform creates the Anthropic secret empty, and I put the value in once from the CLI. Lambda environment variables hold only ARNs. The DB connection is TLS with certificate verification against the RDS CA bundle.

**How does a change get to production?**
Push to main. GitHub Actions runs ruff + pytest against a real Postgres service, the TypeScript build, and `terraform fmt`/`validate`. If all pass, the deploy job assumes the AWS role through OIDC and builds the Lambda zip. Then it runs `terraform apply`, invokes the migration Lambda (forward-only SQL migrations under an advisory lock), runs the ingest, syncs the built front end to S3 and invalidates CloudFront. Pull requests run the same checks without deploying.

**How would this scale?**
- More wells and history: the production table is keyed (well, date) with a date index. The next steps are partitioning by month, and pre-aggregated daily field totals instead of computing them per request.
- More users: CloudFront already caches API responses for minutes because the data changes daily. Past that I'd add RDS Proxy (Lambda connection storms are the classic failure) or move the API to Fargate with a connection pool.
- Real data feeds: SCADA/historian data arriving through Kinesis or S3 drops instead of the synthetic generator. The ingest is already idempotent and catches up missed days.
- Security for real data: Lambdas in private subnets with VPC endpoints and a NAT for the LLM call, plus a private database and SSO in front of the app. I chose a public, TLS-only database here on purpose, to avoid ~$32/month of NAT for a demo.

**Why synthetic data, and is it realistic?**
Daily per-well data isn't public (RRC/OCD are monthly, mostly by lease). The generator uses Arps hyperbolic decline, GOR and WOR that rise with age, and failure modes that depend on the lift type. It's deterministic per well and date, so tests and demos repeat exactly. Everything is labeled synthetic, and only county locations are real.

**What would you do next?**
Engineer feedback on alerts ("this was a known workover, mute it"), per-well thresholds, a deferment/lost-oil report by cause, and an eval set for the summaries so model or prompt changes can be compared against real engineer judgments.
