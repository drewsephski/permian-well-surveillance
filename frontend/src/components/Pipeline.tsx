import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApi, type IngestRun } from "@/api";
import { fmt, fmtDate, fmtTime } from "@/format";
import { cn } from "@/lib/utils";
import { ErrorState, LoadingLabel } from "./states";

// The card describes the stack this copy is actually running on. `VITE_HOSTING` is set at
// build time in vite.config.ts: "vercel" on a Vercel build, "aws" everywhere else.
const AWS = {
  description: "Serverless on AWS, provisioned with Terraform, deployed by GitHub Actions over OIDC.",
  steps: [
    { name: "EventBridge Scheduler", note: "06:00 CT daily" },
    { name: "Ingest Lambda", note: "new day of production, rules → alerts" },
    { name: "RDS PostgreSQL", note: "wells, daily_production, alerts" },
    { name: "SQS", note: "summary job, with dead-letter queue" },
    { name: "Worker Lambda", note: "calls Claude, stores JSON summary" },
    { name: "API Gateway + Lambda", note: "FastAPI, read-only" },
    { name: "CloudFront + S3", note: "this page" },
  ],
};

const VERCEL = {
  description:
    "This copy runs on Vercel with Neon Postgres. The AWS version (Lambda, RDS, SQS) is defined in Terraform in the repo.",
  steps: [
    { name: "Vercel Cron", note: "around 06:00 CT daily" },
    { name: "Ingest function", note: "new day of production, rules → alerts" },
    { name: "Neon PostgreSQL", note: "wells, daily_production, alerts" },
    { name: "Summary", note: "written in the same run, stored as JSON" },
    { name: "Vercel Function", note: "FastAPI, read-only" },
    { name: "Vercel CDN", note: "this page" },
  ],
};

const { description: DESCRIPTION, steps: STEPS } = import.meta.env.VITE_HOSTING === "vercel" ? VERCEL : AWS;

export function Pipeline() {
  const { data: res, error, loading, retry } = useApi<{ runs: IngestRun[] }>("/api/ingest-runs?limit=6");
  const data = res?.runs;
  const failed = !!error && !data;
  return (
    <Card>
      <CardHeader>
        <CardTitle>How the data gets here</CardTitle>
        <CardDescription>{DESCRIPTION}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-x-16 gap-y-8 lg:grid-cols-[2fr_3fr]">
        <ol className="text-[13px]">
          {STEPS.map((s, i) => (
            <li key={s.name} className="relative pb-3 pl-5 last:pb-0">
              {i < STEPS.length - 1 && <span aria-hidden className="absolute top-2 -bottom-2 left-[3px] w-px bg-border" />}
              <span aria-hidden className="absolute top-1.5 left-0 size-[7px] rounded-full bg-muted-foreground" />
              <span className="font-medium">{s.name}</span>{" "}
              <span className="text-muted-foreground">{s.note}</span>
            </li>
          ))}
        </ol>
        <div className="min-w-0" aria-busy={loading && !data}>
          {loading && !data && !failed && <LoadingLabel>Loading recent ingest runs…</LoadingLabel>}
          <Table className="text-[13px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-8 pl-0">Recent ingest runs</TableHead>
                <TableHead className="h-8">Trigger</TableHead>
                <TableHead className="h-8">Days</TableHead>
                <TableHead className="h-8 text-right">Rows</TableHead>
                <TableHead className="h-8 text-right">Alerts</TableHead>
                <TableHead className="h-8 pr-0 text-right">Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!data &&
                !failed &&
                Array.from({ length: 3 }, (_, i) => (
                  <TableRow key={i} className="hover:bg-transparent" aria-hidden>
                    {["w-28", "w-14", "w-24", "ml-auto w-10", "ml-auto w-8", "ml-auto w-16"].map((w, j) => (
                      <TableCell key={j} className="first:pl-0 last:pr-0">
                        <Skeleton className={cn("h-4", w)} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              {(data ?? []).map((r) => (
                <TableRow key={r.id} className="hover:bg-transparent">
                  <TableCell className="pl-0">{fmtTime(r.started_at)}</TableCell>
                  <TableCell className="text-muted-foreground capitalize">{r.trigger}</TableCell>
                  <TableCell className="tnum text-muted-foreground">
                    {r.first_date && r.last_date
                      ? r.first_date === r.last_date
                        ? fmtDate(r.last_date)
                        : `${fmtDate(r.first_date)} – ${fmtDate(r.last_date)}`
                      : "–"}
                  </TableCell>
                  <TableCell className="tnum text-right">{fmt(r.rows_upserted)}</TableCell>
                  <TableCell className="tnum text-right">{fmt(r.alerts_created)}</TableCell>
                  <TableCell
                    className={cn(
                      "pr-0 text-right capitalize",
                      r.status === "failed" ? "font-medium text-delta-bad" : "text-muted-foreground",
                    )}
                  >
                    {r.status}
                  </TableCell>
                </TableRow>
              ))}
              {data && data.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="pl-0 text-muted-foreground">
                    No runs yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          {failed && (
            <ErrorState
              className="pt-4"
              title="Recent runs couldn't load"
              error={error}
              onRetry={retry}
              retrying={loading}
            />
          )}
        </div>
      </CardContent>
    </Card>
  );
}
