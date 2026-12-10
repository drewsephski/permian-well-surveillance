import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import type { ApiError, Summary } from "@/api";
import { fmtDate, fmtTime } from "@/format";
import { cn } from "@/lib/utils";
import { SeverityBadge } from "./domain";
import { ErrorState, LoadingLabel } from "./states";

export function SummaryCard({
  summary,
  loading,
  error,
  onRetry,
  onSelectWell,
}: {
  summary?: Summary | null;
  loading: boolean;
  error?: ApiError;
  onRetry?: () => void;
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
              ? `Being written for ${fmtDate(summary.summary_date)}`
              : summary
                ? `Production day ${fmtDate(summary.summary_date)}`
                : "Written each morning after the scheduled ingest"}
        </CardDescription>
      </CardHeader>

      <CardContent aria-busy={loading && !summary}>
          {error && (
            <ErrorState title="The summary couldn't load" error={error} onRetry={onRetry} retrying={loading} />
          )}
          {loading && !summary && !error && (
            <div className="pb-2">
              <LoadingLabel>Loading the morning summary…</LoadingLabel>
              <Skeleton className="h-6 w-11/12" />
              <Skeleton className="mt-2 h-6 w-3/5" />
              <Skeleton className="mt-4 h-4 w-4/5" />
              <div className="mt-5 divide-y border-y">
                {[0, 1].map((i) => (
                  <div key={i} className="py-3.5">
                    <Skeleton className="h-4 w-2/5" />
                    <Skeleton className="mt-2 h-4 w-full" />
                    <Skeleton className="mt-1.5 h-4 w-2/3" />
                  </div>
                ))}
              </div>
            </div>
          )}
          {summary?.status === "queued" && !c && (
            <p role="status" className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground">
              <Spinner className="mt-1 size-3.5 shrink-0" />
              <span>
                <span className="text-foreground">Writing today's summary.</span> It usually lands within a minute
                of the ingest, and this card updates by itself.
              </span>
            </p>
          )}
          {summary?.status === "failed" && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Today's summary failed to generate and will be retried. The well table is still current.
            </p>
          )}
          {!loading && !error && !summary && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              No summary for this production day yet. One is written each morning after the scheduled ingest.
            </p>
          )}

          {c && (
            <div className="settle-in">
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
                                className="text-left text-[13px] font-medium rounded-sm outline-none underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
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
                        <button className="font-medium rounded-sm outline-none underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onSelectWell(w.well_id)}>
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
