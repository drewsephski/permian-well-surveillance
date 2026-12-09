import { useState } from "react";
import type { Summary } from "../api";
import { fmtDate, fmtTime } from "../format";
import { Card, SeverityPill, Skeleton } from "./ui";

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
  const isAi = summary?.model && !summary.model.startsWith("rules");

  return (
    <Card
      className="flex h-full flex-col"
      title={
        <span className="flex items-center gap-2">
          Morning summary
          <span className="rounded-full border border-line px-1.5 py-px text-[10px] font-medium text-ink-2">
            {isAi ? "AI" : "Rules"}
          </span>
        </span>
      }
      subtitle={
        summary
          ? `Production day ${fmtDate(summary.summary_date, { weekday: "short" })}${
              summary.completed_at ? ` · written ${fmtTime(summary.completed_at)}` : ""
            }`
          : "Generated daily after the scheduled ingest"
      }
    >
      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {loading && !summary && (
          <div className="space-y-2 pt-1">
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}
        {summary?.status === "queued" && (
          <p className="pt-1 text-sm text-ink-2">
            Summary job is in the queue. The worker usually finishes within a minute of the ingest.
          </p>
        )}
        {summary?.status === "failed" && (
          <p className="pt-1 text-sm text-ink-2">
            Today's summary failed to generate. The job will be retried; the alerts table below is
            still current.
          </p>
        )}
        {!loading && !summary && <p className="pt-1 text-sm text-ink-2">No summary yet.</p>}

        {c && (
          <>
            <p className="text-[15px] leading-snug font-semibold text-balance">{c.headline}</p>
            {c.field_status && <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{c.field_status}</p>}

            {c.priorities.length > 0 && (
              <ol className="mt-3 space-y-2">
                {c.priorities.map((p, i) => {
                  const expanded = open === p.well_id;
                  return (
                    <li key={p.well_id} className="rounded-lg border border-line bg-page/40">
                      <div className="flex items-start gap-2.5 px-3 py-2.5">
                        <span className="tnum mt-px w-4 shrink-0 text-xs font-semibold text-ink-3">{i + 1}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <button
                              className="text-left text-[13px] font-semibold underline-offset-2 hover:underline"
                              onClick={() => onSelectWell(p.well_id)}
                            >
                              {p.well_name}
                            </button>
                            <SeverityPill severity={p.severity} />
                          </div>
                          <p className="mt-1 text-[13px] leading-snug">{p.issue}</p>
                          <p className="mt-0.5 text-xs leading-snug text-ink-2">{p.evidence}</p>
                          {(p.likely_causes.length > 0 || p.suggested_checks.length > 0) && (
                            <button
                              className="mt-1.5 text-xs font-medium text-ink-2 hover:text-ink"
                              aria-expanded={expanded}
                              onClick={() => setOpen(expanded ? null : p.well_id)}
                            >
                              {expanded ? "Hide checks ▴" : "Causes & checks ▾"}
                            </button>
                          )}
                          {expanded && (
                            <div className="mt-2 grid gap-2 text-xs leading-snug sm:grid-cols-2">
                              {p.likely_causes.length > 0 && (
                                <div>
                                  <div className="mb-1 font-medium text-ink-2">Possible causes</div>
                                  <ul className="list-disc space-y-0.5 pl-4">
                                    {p.likely_causes.map((x) => <li key={x}>{x}</li>)}
                                  </ul>
                                </div>
                              )}
                              {p.suggested_checks.length > 0 && (
                                <div>
                                  <div className="mb-1 font-medium text-ink-2">Suggested checks</div>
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
                <div className="mb-1 text-xs font-medium text-ink-2">Watchlist</div>
                <ul className="space-y-1">
                  {c.watchlist.map((w) => (
                    <li key={w.well_id} className="text-xs leading-snug">
                      <button className="font-medium hover:underline" onClick={() => onSelectWell(w.well_id)}>
                        {w.well_id}
                      </button>{" "}
                      <span className="text-ink-2">{w.note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="mt-3 border-t border-line pt-2 text-[11px] leading-snug text-ink-3">
              {c.caveats}
              {isAi && summary?.model ? ` Model: ${summary.model}.` : ""}
            </p>
          </>
        )}
      </div>
    </Card>
  );
}
