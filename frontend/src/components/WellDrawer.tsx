import { useMemo, useState } from "react";
import { Badge } from "@/components/reui/badge";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useApi, type WellDetail, type WellRow } from "@/api";
import { ALERT_LABEL, fmt, fmtDate, wellAge } from "@/format";
import { HoursChart, METRIC, RateChart, type Metric } from "./charts";
import { Delta, SeverityBadge, StatusBadge } from "./domain";

const RANGES = [
  { value: "30", label: "30 d" },
  { value: "60", label: "60 d" },
  { value: "120", label: "120 d" },
];

function Stat({ label, value, unit, children }: { label: string; value: string; unit?: string; children?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="tnum text-lg font-semibold tracking-tight">
        {value}
        {unit && <span className="ml-1 text-[11px] font-normal text-muted-foreground">{unit}</span>}
      </div>
      {children}
    </div>
  );
}

export function WellDrawer({
  wellId,
  row,
  asOf,
  onClose,
}: {
  wellId: string | null;
  row?: WellRow;
  asOf?: string;
  onClose: () => void;
}) {
  const [range, setRange] = useState("60");
  const [view, setView] = useState<"chart" | "table">("chart");
  const { data, loading, error } = useApi<WellDetail>(
    wellId && asOf ? `/api/wells/${encodeURIComponent(wellId)}?days=120&date=${asOf}` : null,
  );
  const d = data && data.well.id === wellId ? data : undefined;
  const series = useMemo(() => (d ? d.series.slice(-Number(range)) : []), [d, range]);
  const w = d?.well;

  return (
    <Sheet open={!!wellId} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="gap-1.5 border-b p-5 pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="text-lg font-semibold">{w?.name ?? row?.name ?? wellId}</SheetTitle>
            {row && <StatusBadge status={row.status} />}
            {(w?.is_synthetic ?? true) && (
              <Badge variant="secondary" radius="full" size="sm">
                Synthetic
              </Badge>
            )}
          </div>
          <SheetDescription className="text-xs">
            {w
              ? `${w.id} · ${w.county} County, ${w.state} · ${w.sub_basin} Basin · ${w.formation} · ${w.lift_type} · ${fmt(
                  w.lateral_length_ft,
                )} ft lateral · online ${wellAge(w.first_prod_date, d!.as_of)}`
              : wellId}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-5 p-5">
          {row && (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Oil, as-of day" value={fmt(row.oil)} unit="bbl/d" />
              <Stat label="Oil 3-day vs 30-day" value={fmt(row.oil_3d)} unit={`/ ${fmt(row.oil_30d)}`}>
                <Delta pct={row.oil_change_pct} />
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
            <ul className="space-y-1.5 rounded-lg border bg-muted/40 p-3">
              {row.alerts.map((a) => (
                <li key={a.kind} className="flex items-start gap-2 text-[13px]">
                  <SeverityBadge severity={a.severity} />
                  <span>
                    <span className="font-medium">{ALERT_LABEL[a.kind]}:</span> {a.message}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <Separator />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Production vs 30-day trend</h3>
            <div className="flex items-center gap-2">
              <ToggleGroup
                variant="outline"
                size="sm"
                spacing={0}
                value={[range]}
                onValueChange={(v: string[]) => v[0] && setRange(v[0])}
                aria-label="Date range"
              >
                {RANGES.map((r) => (
                  <ToggleGroupItem key={r.value} value={r.value} className="px-2 text-xs">
                    {r.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <ToggleGroup
                variant="outline"
                size="sm"
                spacing={0}
                value={[view]}
                onValueChange={(v: string[]) => v[0] && setView(v[0] as "chart" | "table")}
                aria-label="Chart or table view"
              >
                <ToggleGroupItem value="chart" className="px-2 text-xs">Chart</ToggleGroupItem>
                <ToggleGroupItem value="table" className="px-2 text-xs">Table</ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>

          {error && <p className="text-sm text-destructive">Couldn't load this well: {error}</p>}
          {loading && !d && (
            <div className="space-y-3">
              <Skeleton className="h-[150px]" />
              <Skeleton className="h-[150px]" />
              <Skeleton className="h-[150px]" />
            </div>
          )}

          {d && view === "chart" && (
            <div className="space-y-4">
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
            <div className="max-h-[520px] overflow-auto rounded-lg border">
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
            <>
              <Separator />
              <div>
                <h3 className="mb-2 text-sm font-semibold">Alert history, last 120 days</h3>
                {d.alerts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No alerts in this window.</p>
                ) : (
                  <ul className="divide-y rounded-lg border">
                    {d.alerts.slice(0, 25).map((a) => (
                      <li key={`${a.alert_date}-${a.kind}`} className="flex items-start gap-3 px-3 py-2 text-[13px]">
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
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
