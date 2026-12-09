import { ArrowRightIcon } from "lucide-react";
import { Badge } from "@/components/reui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApi, type IngestRun } from "@/api";
import { fmt, fmtDate, fmtTime } from "@/format";

const STEPS = [
  { name: "EventBridge Scheduler", note: "06:00 CT daily" },
  { name: "Ingest Lambda", note: "new day of production, rules → alerts" },
  { name: "RDS PostgreSQL", note: "wells, daily_production, alerts" },
  { name: "SQS", note: "summary job, with dead-letter queue" },
  { name: "Worker Lambda", note: "calls Claude, stores JSON summary" },
  { name: "API Gateway + Lambda", note: "FastAPI, read-only" },
  { name: "CloudFront + S3", note: "this page" },
];

const RUN_BADGE = {
  succeeded: "success-light",
  failed: "destructive-light",
  running: "info-light",
} as const;

export function Pipeline() {
  const { data: res } = useApi<{ runs: IngestRun[] }>("/api/ingest-runs?limit=6");
  const data = res?.runs;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="text-sm font-semibold">How the data gets here</CardTitle>
        <CardDescription className="text-xs">
          Serverless on AWS, provisioned with Terraform, deployed by GitHub Actions over OIDC.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
          {STEPS.map((s, i) => (
            <li key={s.name} className="flex items-center gap-1.5">
              <div className="rounded-md border bg-muted/40 px-2 py-1">
                <div className="text-xs font-medium">{s.name}</div>
                <div className="text-[11px] text-muted-foreground">{s.note}</div>
              </div>
              {i < STEPS.length - 1 && <ArrowRightIcon className="size-3.5 text-muted-foreground" aria-hidden />}
            </li>
          ))}
        </ol>
        <div className="overflow-x-auto">
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-8">Recent ingest runs</TableHead>
                <TableHead className="h-8">Trigger</TableHead>
                <TableHead className="h-8">Days</TableHead>
                <TableHead className="h-8 text-right">Rows</TableHead>
                <TableHead className="h-8 text-right">Alerts</TableHead>
                <TableHead className="h-8">Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data ?? []).map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-muted-foreground">{fmtTime(r.started_at)}</TableCell>
                  <TableCell className="capitalize">{r.trigger}</TableCell>
                  <TableCell className="tnum">
                    {r.first_date && r.last_date
                      ? r.first_date === r.last_date
                        ? fmtDate(r.last_date)
                        : `${fmtDate(r.first_date)} – ${fmtDate(r.last_date)}`
                      : "–"}
                  </TableCell>
                  <TableCell className="tnum text-right">{fmt(r.rows_upserted)}</TableCell>
                  <TableCell className="tnum text-right">{fmt(r.alerts_created)}</TableCell>
                  <TableCell>
                    <Badge variant={RUN_BADGE[r.status]} radius="full" size="sm" className="capitalize">
                      {r.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
              {data && data.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-muted-foreground">
                    No runs yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
