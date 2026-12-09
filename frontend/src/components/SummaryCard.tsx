import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Summary } from "@/api";
import { fmtDate, fmtTime } from "@/format";
import { cn } from "@/lib/utils";
import { SeverityBadge } from "./domain";

export function SummaryCard({
  summary,
  loading,
  onSelectWell,
}: {
  summary?: Summary | null;
  loading: boolean;
  onSelectWell: (id: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const c = summary?.content;
  const isAi = !!summary?.model && !summary.model.startsWith("rules");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Morning summary</CardTitle>
        <CardDescription>
          {summary?.completed_at
            ? `${isAi ? "AI summary" : "Rule-based summary"} for ${fmtDate(summary.summary_date)}, written ${fmtTime(summary.completed_at)}`
            : summary?.status === "queued"
              ? `Queued for ${fmtDate(summary.summary_date)}`
              : summary
                ? `Production day ${fmtDate(summary.summary_date)}`
                : "Written each morning after the scheduled ingest"}
        </CardDescription>
      </CardHeader>

      <CardContent>
          {loading && !summary && (
            <div className="space-y-2 pb-2">
              <Skeleton className="h-5 w-4/5" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          )}
          {summary?.status === "queued" && !c && (
            <p className="text-sm text-muted-foreground">
              The summary job is in the SQS queue. The worker usually finishes within a minute of the ingest.
            </p>
          )}
          {summary?.status === "failed" && (
            <p className="text-sm text-muted-foreground">
              Today's summary failed to generate and will be retried. The well table is still current.
            </p>
          )}
          {!loading && !summary && <p className="text-sm text-muted-foreground">No summary yet.</p>}

          {c && (
            <div>
              <p className="text-xl leading-snug font-medium tracking-tight text-balance">{c.headline}</p>
              {c.field_status && (
                <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{c.field_status}</p>
              )}

              {c.priorities.length > 0 && (
                <ol className="mt-5 divide-y border-y">
                  {c.priorities.map((p, i) => {
                    const expanded = open === p.well_id;
                    const hasDetail = p.likely_causes.length > 0 || p.suggested_checks.length > 0;
                    return (
                      <li key={p.well_id} className="py-3.5">
                        <div className="flex items-start gap-2">
                          <span className="tnum w-4 shrink-0 text-[13px] text-muted-foreground">
                            {i + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-3">
                              <button
                                className="text-left text-[13px] font-medium underline-offset-4 hover:underline"
                                onClick={() => onSelectWell(p.well_id)}
                              >
                                {p.well_name}
                              </button>
                              <SeverityBadge severity={p.severity} />
                            </div>
                            <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                              <span className="text-foreground">{p.issue}.</span> {p.evidence}
                            </p>
                            {hasDetail && (
                              <Button
                                variant="ghost"
                                size="xs"
                                className="-mb-1 -ml-2 mt-1 text-muted-foreground"
                                aria-expanded={expanded}
                                onClick={() => setOpen(expanded ? null : p.well_id)}
                              >
                                Causes & checks
                                <ChevronDownIcon className={cn("transition-transform", expanded && "rotate-180")} />
                              </Button>
                            )}
                            {expanded && (
                              <div className="mt-3 grid gap-4 text-[13px] leading-snug sm:grid-cols-2">
                                {p.likely_causes.length > 0 && (
                                  <div>
                                    <div className="mb-1 text-xs text-muted-foreground">Possible causes</div>
                                    <ul className="space-y-1">
                                      {p.likely_causes.map((x) => <li key={x}>{x}</li>)}
                                    </ul>
                                  </div>
                                )}
                                {p.suggested_checks.length > 0 && (
                                  <div>
                                    <div className="mb-1 text-xs text-muted-foreground">Suggested checks</div>
                                    <ul className="space-y-1">
                                      {p.suggested_checks.map((x) => <li key={x}>{x}</li>)}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}

              {c.watchlist.length > 0 && (
                <div className="mt-5">
                  <div className="mb-1 text-xs text-muted-foreground">Watchlist</div>
                  <ul className="space-y-1">
                    {c.watchlist.map((w) => (
                      <li key={w.well_id} className="text-[13px] leading-snug">
                        <button className="font-medium underline-offset-4 hover:underline" onClick={() => onSelectWell(w.well_id)}>
                          {w.well_id}
                        </button>{" "}
                        <span className="text-muted-foreground">{w.note}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
      </CardContent>

      {c && (
        <CardFooter className="leading-relaxed">
          {c.caveats}
          {isAi && summary?.model ? ` Model: ${summary.model}.` : ""}
        </CardFooter>
      )}
    </Card>
  );
}
