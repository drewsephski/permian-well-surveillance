import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useApi, type WellDetail, type WellRow } from "@/api";
import { ALERT_LABEL, fmt, fmtDate, wellAge } from "@/format";
import { HoursChart, METRIC, RateChart, type Metric } from "./charts";
import { Delta, SeverityBadge, StatusBadge } from "./domain";
import { ErrorState, LoadingLabel } from "./states";

const RANGES = [
  { value: "30", label: "30 d" },
  { value: "60", label: "60 d" },
  { value: "120", label: "120 d" },
];

function Stat({ label, value, unit, children }: { label: string; value: string; unit?: string; children?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="tnum mt-0.5 text-xl font-medium tracking-tight">
        {value}
        {unit && <span className="ml-1 text-xs tracking-normal font-normal text-muted-foreground">{unit}</span>}
      </div>
      {children}
    </div>
  );
}

export function WellDrawer({
  wellId: openId,
  row: openRow,
  rowPending = false,
  asOf,
  onClose,
}: {
  wellId: string | null;
  row?: WellRow;
  /** The well list is still loading, so `row` may yet arrive (a shared ?well= link, say). */
  rowPending?: boolean;
  asOf?: string;
  onClose: () => void;
}) {
  // Keep showing the last well while the sheet slides shut, instead of emptying it mid-animation.
  const last = useRef({ id: openId, row: openRow });
  if (openId) last.current = { id: openId, row: openRow };
  const wellId = openId ?? last.current.id;
  const row = openId ? openRow : last.current.row;

  const [range, setRange] = useState("60");
  const [view, setView] = useState<"chart" | "table">("chart");
  const { data, loading, error, retry } = useApi<WellDetail>(
    wellId && asOf ? `/api/wells/${encodeURIComponent(wellId)}?days=120&date=${asOf}` : null,
  );
  const d = data && data.well.id === wellId ? data : undefined;
  const series = useMemo(() => (d ? d.series.slice(-Number(range)) : []), [d, range]);
  const w = d?.well;
  const notFound = error?.status === 404;
  const pending = !d && !error; // also covers the moment before the overview gives us a date

  return (
    <Sheet open={!!openId} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto bg-clip-border p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="gap-1.5 p-6 pr-12 pb-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <SheetTitle className="text-xl font-medium tracking-tight">{w?.name ?? row?.name ?? wellId}</SheetTitle>
            {row && <StatusBadge status={row.status} />}
          </div>
          {/* The list row already knows most of this line, so show it while the detail loads
              and hold two lines of height: the header then doesn't push the charts down. */}
          <SheetDescription className="max-w-[70ch] text-[13px] leading-relaxed sm:min-h-[2lh]">
            {w
              ? `${w.is_synthetic ? "Synthetic well " : ""}${w.id} · ${w.county} County, ${w.state} · ${w.sub_basin} Basin · ${w.formation} · ${w.lift_type} · ${fmt(
                  w.lateral_length_ft,
                )} ft lateral · online ${wellAge(w.first_prod_date, d!.as_of)}`
              : row
                ? `${row.id} · ${row.county} County, ${row.state} · ${row.sub_basin} Basin · ${row.formation} · ${row.lift_type}`
                : notFound
                  ? "Not in this field"
                  : "Well details"}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-8 p-6" aria-busy={pending}>
          {!row && rowPending && !notFound && (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" aria-hidden>
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i}>
                  <Skeleton className="my-0.5 h-3 w-20" />
                  <Skeleton className="mt-1.5 h-6 w-24" />
                </div>
              ))}
            </div>
          )}
          {row && (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Oil, as-of day" value={fmt(row.oil)} unit="bbl/d" />
              <Stat label="Oil 3-day vs 30-day" value={fmt(row.oil_3d)} unit={`/ ${fmt(row.oil_30d)}`}>
                <Delta pct={row.oil_change_pct} className="text-xs" />
              </Stat>
              <Stat label="Water cut" value={row.water_cut != null ? `${row.water_cut.toFixed(0)}%` : "–"}>
                <span className="text-xs text-muted-foreground">
                  30-day {row.water_cut_30d != null ? `${row.water_cut_30d.toFixed(0)}%` : "–"}
                </span>
              </Stat>
              <Stat label="Hours on" value={fmt(row.hours_on, 1)} unit="of 24" />
            </div>
          )}

          {row && row.alerts.length > 0 && (
            <ul className="divide-y border-y">
              {row.alerts.map((a) => (
                <li key={a.kind} className="flex items-baseline gap-4 py-2.5 text-[13px]">
                  <SeverityBadge severity={a.severity} />
                  <span>
                    <span className="font-medium">{ALERT_LABEL[a.kind]}:</span> {a.message}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {notFound ? (
            <div className="space-y-3 text-sm">
              <p>
                <span className="font-medium">No well has the ID “{wellId}”.</span>{" "}
                <span className="text-muted-foreground">The link may be old, or the ID mistyped.</span>
              </p>
              <Button variant="outline" size="sm" onClick={onClose}>
                Back to all wells
              </Button>
            </div>
          ) : (
          <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-medium">Production vs 30-day trend</h3>
            <div className="flex items-center gap-4">
              <ToggleGroup
                size="sm"
                spacing={1}
                value={[range]}
                onValueChange={(v: string[]) => v[0] && setRange(v[0])}
                disabled={!d}
                aria-label="Date range"
              >
                {RANGES.map((r) => (
                  <ToggleGroupItem key={r.value} value={r.value} className="px-2 text-xs">
                    {r.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <ToggleGroup
                size="sm"
                spacing={1}
                value={[view]}
                onValueChange={(v: string[]) => v[0] && setView(v[0] as "chart" | "table")}
                disabled={!d}
                aria-label="Chart or table view"
              >
                <ToggleGroupItem value="chart" className="px-2 text-xs">Chart</ToggleGroupItem>
                <ToggleGroupItem value="table" className="px-2 text-xs">Table</ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>

          {error && !d && (
            <ErrorState title="This well's history couldn't load" error={error} onRetry={retry} retrying={loading} />
          )}
          {pending && (
            // same heights as the three rate charts and the hours chart they stand in for
            <div className="space-y-4">
              <LoadingLabel>Loading production history…</LoadingLabel>
              <Skeleton className="h-[150px]" />
              <Skeleton className="h-[150px]" />
              <Skeleton className="h-[150px]" />
              <div>
                <Skeleton className="mb-1 h-4 w-36" />
                <Skeleton className="h-[90px]" />
              </div>
            </div>
          )}

          {d && view === "chart" && (
            <div className="settle-in space-y-4">
              {(["oil", "gas", "water"] as Metric[]).map((m) => (
                <section key={m} aria-label={`${METRIC[m].label} rate, last ${range} days`}>
                  <RateChart data={series as never} metric={m} avgKey={`${m}_avg30`} />
                </section>
              ))}
              <section aria-label="Hours on production per day">
                <div className="mb-1 text-xs text-muted-foreground">Hours on production</div>
                <HoursChart data={series} />
              </section>
            </div>
          )}

          {d && view === "table" && (
            <div className="max-h-[520px] overflow-auto border-y">
              <Table className="text-xs">
                <TableHeader className="sticky top-0 bg-popover">
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Oil bbl</TableHead>
                    <TableHead className="text-right">Oil 30d avg</TableHead>
                    <TableHead className="text-right">Gas mcf</TableHead>
                    <TableHead className="text-right">Water bbl</TableHead>
                    <TableHead className="text-right">Hours on</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...series].reverse().map((p) => (
                    <TableRow key={p.date}>
                      <TableCell>{fmtDate(p.date, { weekday: "short" })}</TableCell>
                      <TableCell className="tnum text-right">{fmt(p.oil)}</TableCell>
                      <TableCell className="tnum text-right text-muted-foreground">{fmt(p.oil_avg30)}</TableCell>
                      <TableCell className="tnum text-right">{fmt(p.gas)}</TableCell>
                      <TableCell className="tnum text-right">{fmt(p.water)}</TableCell>
                      <TableCell className="tnum text-right">{fmt(p.hours_on, 1)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {d && (
              <div>
                <h3 className="mb-2 text-[15px] font-medium">Alert history, last 120 days</h3>
                {d.alerts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No alerts in this window.</p>
                ) : (
                  <ul className="divide-y border-y">
                    {d.alerts.slice(0, 25).map((a) => (
                      <li key={`${a.alert_date}-${a.kind}`} className="flex items-baseline gap-4 py-2.5 text-[13px]">
                        <span className="tnum w-14 shrink-0 text-xs text-muted-foreground">{fmtDate(a.alert_date)}</span>
                        <SeverityBadge severity={a.severity} />
                        <span className="min-w-0">
                          <span className="font-medium">{ALERT_LABEL[a.kind]}</span>{" "}
                          <span className="text-muted-foreground">{a.message}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
          )}
          </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
