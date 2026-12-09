import { ChevronDownIcon, SparklesIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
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
    <Card className="h-full min-h-0 gap-3">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          Morning summary
          <Badge variant={isAi ? "info-light" : "secondary"} radius="full" size="sm">
            {isAi && <SparklesIcon />}
            {isAi ? "AI" : "Rules"}
          </Badge>
        </CardTitle>
        <CardDescription className="text-xs">
          {summary
            ? `Production day ${fmtDate(summary.summary_date, { weekday: "short" })}${
                summary.completed_at ? ` · written ${fmtTime(summary.completed_at)}` : ""
              }`
            : "Written each morning after the scheduled ingest"}
        </CardDescription>
        {summary?.status === "queued" && (
          <CardAction>
            <Badge variant="warning-light" radius="full">Queued</Badge>
          </CardAction>
        )}
      </CardHeader>

      <CardContent className="min-h-0 flex-1 p-0">
        <ScrollArea className="h-full max-h-[560px] px-4">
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
            <div className="pb-1">
              <p className="text-[15px] leading-snug font-semibold text-balance">{c.headline}</p>
              {c.field_status && (
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{c.field_status}</p>
              )}

              {c.priorities.length > 0 && (
                <ol className="mt-3 space-y-2">
                  {c.priorities.map((p, i) => {
                    const expanded = open === p.well_id;
                    const hasDetail = p.likely_causes.length > 0 || p.suggested_checks.length > 0;
                    return (
                      <li key={p.well_id} className="rounded-lg border bg-muted/40 px-3 py-2.5">
                        <div className="flex items-start gap-2.5">
                          <span className="tnum mt-0.5 w-4 shrink-0 text-xs font-semibold text-muted-foreground">
                            {i + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <button
                                className="text-left text-[13px] font-semibold underline-offset-2 hover:underline"
                                onClick={() => onSelectWell(p.well_id)}
                              >
                                {p.well_name}
                              </button>
                              <SeverityBadge severity={p.severity} />
                            </div>
                            <p className="mt-1 text-[13px] leading-snug">{p.issue}</p>
                            <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{p.evidence}</p>
                            {hasDetail && (
                              <Button
                                variant="ghost"
                                size="xs"
                                className="-ml-2 mt-1 text-muted-foreground"
                                aria-expanded={expanded}
                                onClick={() => setOpen(expanded ? null : p.well_id)}
                              >
                                Causes & checks
                                <ChevronDownIcon className={cn("transition-transform", expanded && "rotate-180")} />
                              </Button>
                            )}
                            {expanded && (
                              <div className="mt-1 grid gap-3 text-xs leading-snug sm:grid-cols-2">
                                {p.likely_causes.length > 0 && (
                                  <div>
                                    <div className="mb-1 font-medium text-muted-foreground">Possible causes</div>
                                    <ul className="list-disc space-y-0.5 pl-4">
                                      {p.likely_causes.map((x) => <li key={x}>{x}</li>)}
                                    </ul>
                                  </div>
                                )}
                                {p.suggested_checks.length > 0 && (
                                  <div>
                                    <div className="mb-1 font-medium text-muted-foreground">Suggested checks</div>
                                    <ul className="list-disc space-y-0.5 pl-4">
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
                <div className="mt-3">
                  <div className="mb-1 text-xs font-medium text-muted-foreground">Watchlist</div>
                  <ul className="space-y-1">
                    {c.watchlist.map((w) => (
                      <li key={w.well_id} className="text-xs leading-snug">
                        <button className="font-medium hover:underline" onClick={() => onSelectWell(w.well_id)}>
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
        </ScrollArea>
      </CardContent>

      {c && (
        <CardFooter className="border-t py-2.5 text-[11px] leading-snug text-muted-foreground">
          {c.caveats}
          {isAi && summary?.model ? ` Model: ${summary.model}.` : ""}
        </CardFooter>
      )}
    </Card>
  );
}
