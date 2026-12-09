# Deploying to AWS, step by step

You do every step in this file yourself, in your own terminal and your own browser. Nothing here needs your password, root credentials or card details to be shared with anyone (or any tool).

Each step says what the AWS service is, why it's here, and what it's closest to if you're used to Vercel / Neon / Trigger.dev.

---

## 0. What it will cost

Before anything is created, here's the bill for the app stack in `us-east-1`, at demo traffic:

| Item | Monthly, before free tier/credits |
|---|---|
| RDS PostgreSQL `db.t4g.micro`, single AZ | ~$11.68 |
| RDS storage, 20 GB gp3 | ~$2.30 |
| Public IPv4 address on the database | ~$3.65 |
| Secrets Manager, 2 secrets | ~$0.80 |
| Lambda, API Gateway, SQS, EventBridge Scheduler, CloudFront, S3, CloudWatch | ~$0 (inside the always-free allowances at this traffic) |
| **Total, gross** | **~$18–19** |
| Claude API (one summary a day, Opus 5.5 at $4 / $20 per million tokens) | ~$1–3, billed by Anthropic, not AWS |

What you actually pay depends on your account:

- **Accounts created on or after July 15, 2025** are on the AWS Free plan: up to $200 in credits for 6 months, and `db.t4g.micro` with 20 GB is free-tier eligible. This stack should cost $0 out of pocket while the credits last. ([AWS Free Tier FAQ](https://aws.amazon.com/free/faqs/), [the Free plan announcement](https://aws.amazon.com/blogs/aws/aws-free-tier-update-new-customers-can-get-started-and-explore-aws-with-up-to-200-in-credits/), [RDS free tier](https://aws.amazon.com/rds/free/))
- **Older accounts** get 12 months of free tier from sign-up (750 RDS hours and 20 GB a month). After that, expect the gross number above.

Check which one you have under **Billing and Cost Management → Free Tier** (or **Credits**) in the console.

There is **no NAT gateway** in this design (that alone would be ~$32/month). The trade-off is explained in [infra/app/database.tf](../infra/app/database.tf).

To stop all charges later: `terraform destroy` in `infra/app` (see step 9).

---

## 1. Lock down the account and set a budget alert (first, before anything else)

**What:** AWS Budgets emails you when spend crosses a line. **Why first:** it's the seatbelt for everything after it.

1. Sign in to the console as the root user (only for this step and step 2).
2. Turn on MFA for root: account menu (top right) → **Security credentials** → **Assign MFA device**.
3. **Billing and Cost Management → Budgets → Create budget**:
   - Choose **Use a template → Monthly cost budget**.
   - Amount: **$10**.
   - Email: yours.
   - This creates alerts at 85% and 100% of actual spend and 100% of forecasted spend.
4. Optional but useful: also create a **Zero spend budget** from the templates. It emails you the first time anything costs a cent.

Your AWS CLI is currently signed in as the **root** user. After step 2, run `aws logout` (or delete the root session) and use the SSO profile instead. Root should be for billing and account recovery only.

---

## 2. Create a day-to-day admin login (IAM Identity Center)

**What:** IAM Identity Center gives you a normal user with a login page and short-lived CLI credentials. **Closest equivalent:** signing in to Vercel with your account, rather than sharing a master token.

1. Console → **IAM Identity Center** → **Enable** (pick your home region, e.g. us-east-1).
2. **Users → Add user** (your name and email). Accept the invite email and set a password + MFA.
3. **Permission sets → Create → Predefined → AdministratorAccess**.
4. **AWS accounts →** select your account → **Assign users or groups →** your user + AdministratorAccess.
5. Copy the **AWS access portal URL** from the Identity Center dashboard.
6. In your terminal:

```bash
aws configure sso
```

Answer with the portal URL, region `us-east-1`, pick the account and AdministratorAccess role, and name the profile `pws`. Then check it works:

```bash
aws sts get-caller-identity --profile pws
```

It should show an `assumed-role/AWSReservedSSO_AdministratorAccess...` ARN, not `root`. From now on:

```bash
export AWS_PROFILE=pws
```

When the session expires, run `aws sso login`.

---

## 3. Bootstrap: Terraform state bucket + GitHub OIDC deploy role (free)

**What it creates:**

- An S3 bucket for Terraform state (versioned, encrypted, private). *Equivalent:* the project state Terraform Cloud or Vercel keeps for you.
- An OIDC identity provider for GitHub, and a role `pws-github-deploy` that only workflow runs on `main` of `drewsephski/permian-well-surveillance` can assume. *Equivalent:* Vercel's GitHub integration. The difference is that there's no stored token: each run gets credentials that expire within the hour.
- The role's permissions are scoped to resources named `pws-*` wherever AWS allows it ([infra/bootstrap/deploy_policy.tf](../infra/bootstrap/deploy_policy.tf)). It can't read secret values and can't edit itself.

```bash
cd infra/bootstrap
terraform init
terraform plan        # read it: ~6 resources, none of them billable
terraform apply
terraform output      # state_bucket and deploy_role_arn
```

The bootstrap state is a local file (gitignored). If you lose it, nothing breaks; the resources can be re-imported.

---

## 4. Tell GitHub Actions where to deploy

These are repository *variables*, not secrets. They're not sensitive: a role ARN is useless without the OIDC trust.

```bash
gh variable set AWS_DEPLOY_ROLE_ARN --body "$(terraform -chdir=infra/bootstrap output -raw deploy_role_arn)"
gh variable set TF_STATE_BUCKET     --body "$(terraform -chdir=infra/bootstrap output -raw state_bucket)"
gh variable set AWS_REGION          --body "us-east-1"
```

Until `AWS_DEPLOY_ROLE_ARN` exists, the deploy job is skipped and CI only runs tests.

---

## 5. First deploy (this is the step that starts costing money)

Re-read the table in step 0, then trigger the workflow:

```bash
gh workflow run ci-deploy --ref main
gh run watch
```

(Or just push to `main`.) The `deploy` job:

1. assumes `pws-github-deploy` through OIDC,
2. builds the Lambda zip (arm64 wheels),
3. `terraform apply`s [infra/app](../infra/app): RDS, 4 Lambdas, HTTP API, SQS + dead-letter queue, the daily schedule, S3 + CloudFront, alarms. The first apply takes ~10–15 minutes, mostly RDS and CloudFront.
4. invokes the `pws-migrate` Lambda (runs SQL migrations, seeds 180 days on first deploy) and then `pws-ingest`,
5. builds the React app, syncs it to S3 and invalidates CloudFront.

The run summary prints the site URL. You can also get it with:

```bash
cd infra/app
cp backend.hcl.example backend.hcl   # put your account id in the bucket name
terraform init -backend-config=backend.hcl
terraform output site_url
```

**What each piece is:**

| AWS | What it does here | Closest equivalent |
|---|---|---|
| Lambda | Runs the FastAPI app, the daily ingest, the summary worker and migrations | Vercel Functions |
| API Gateway (HTTP API) | Public HTTPS front door for the API Lambda, with rate limits | Vercel's routing to functions |
| RDS PostgreSQL | The database | Neon |
| SQS (+ dead-letter queue) | Hands the slow LLM job from the ingest to the worker; retries failures | Trigger.dev / Inngest queue |
| EventBridge Scheduler | Runs the ingest at 06:00 Central every day | Vercel Cron |
| Secrets Manager | DB password (created and rotated by RDS) and the Anthropic key | Vercel env vars (sensitive) |
| S3 + CloudFront | Hosts the built React app; CloudFront also forwards `/api/*` to API Gateway | Vercel's edge network |
| CloudWatch | Logs from every Lambda, plus alarms | Vercel logs / monitoring |

---

## 6. Add your Anthropic API key

Until you do this, the worker writes the rule-based summary (the dashboard says "Rules"). Terraform made an empty secret; you put the value in from your terminal, so the key never touches git, Terraform state or GitHub.

```bash
read -rs ANTHROPIC_KEY   # paste the key, press Enter (nothing is echoed or saved to history)
aws secretsmanager put-secret-value \
  --secret-id pws/anthropic-api-key \
  --secret-string "$ANTHROPIC_KEY"
unset ANTHROPIC_KEY
```

Then regenerate today's summary with Claude:

```bash
aws lambda invoke --function-name pws-ingest \
  --payload '{"trigger":"manual","force_summary":true}' \
  --cli-binary-format raw-in-base64-out /dev/stdout
```

The ingest puts a job on SQS, and within a minute the worker writes the summary. Watch it happen:

```bash
aws logs tail /aws/lambda/pws-worker --follow
```

Reload the site: the badge should say **AI**.

---

## 7. Optional: alarm emails

```bash
cd infra/app
terraform apply -var alarm_email=you@example.com
```

Confirm the subscription email from AWS. The alarms fire on Lambda errors, a summary job landing in the dead-letter queue, or the daily ingest not running for 26 hours.

Note: if you apply from your laptop, CI's next run would remove the email again unless you also set it there. To keep it, add `TF_VAR_alarm_email` as a repository variable and pass it in the workflow.

---

## 8. Day-to-day

- Every push to `main` runs tests, then deploys.
- Logs: `aws logs tail /aws/lambda/pws-api --since 1h`
- Run the ingest by hand: `aws lambda invoke --function-name pws-ingest --payload '{"trigger":"manual"}' --cli-binary-format raw-in-base64-out /dev/stdout`
- Check spend: **Billing → Bills**, or `aws ce get-cost-and-usage --time-period Start=2026-12-01,End=2026-12-31 --granularity MONTHLY --metrics UnblendedCost`

---

## 9. Tear it down

```bash
cd infra/app
terraform destroy      # removes everything billable, including the database and its data
```

The state bucket and deploy role from step 3 cost nothing. Remove them too if you want: `terraform destroy` in `infra/bootstrap`. The bucket has `prevent_destroy`; delete that line first.
