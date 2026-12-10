import { Skeleton } from "@/components/ui/skeleton";
import type { Overview } from "@/api";
import { fmt } from "@/format";
import { cn } from "@/lib/utils";
import { Delta } from "./domain";
import { LoadingLabel } from "./states";

function pct(today: number | null, avg: number | null) {
  return today == null || !avg ? null : (100 * (today - avg)) / avg;
}

function Kpi({
  label,
  value,
  unit,
  delta,
  upIsGood,
  note,
}: {
  label: string;
  value: string;
  unit: string;
  delta?: number | null;
  upIsGood?: boolean;
  note?: string;
}) {
  return (
    <div className="min-w-0 last:col-span-2 sm:last:col-span-1">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd>
        <div className="tnum mt-1 text-[28px] leading-9 font-medium tracking-tight whitespace-nowrap">
          {value}
          <span className="ml-1.5 text-[13px] font-normal tracking-normal text-muted-foreground">{unit}</span>
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {delta !== undefined && <Delta pct={delta} upIsGood={upIsGood} className="mr-1.5" />}
          {note}
        </div>
      </dd>
    </div>
  );
}

const GRID = "grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3 lg:grid-cols-5";

/** Field totals for the day. The 30 and 120-day history lives in the field production chart. */
export function KpiTiles({ data }: { data?: Overview }) {
  if (!data) {
    return (
      <div className={GRID}>
        <LoadingLabel>Loading field totals…</LoadingLabel>
        {Array.from({ length: 5 }, (_, i) => (
          // the same three lines as a tile (label, value, note) at the same height, so nothing shifts
          <div key={i} className="h-[83.5px] min-w-0 last:col-span-2 sm:last:col-span-1" aria-hidden>
            <Skeleton className="mt-1 h-3 w-16" />
            <Skeleton className="mt-3.5 h-7 w-28" />
            <Skeleton className="mt-3 h-3 w-24" />
          </div>
        ))}
      </div>
    );
  }
  const { today, avg_30d: avg } = data;
  const wc = today.oil != null && today.water != null ? (100 * today.water) / (today.oil + today.water) : null;
  return (
    <dl className={cn(GRID, "settle-in")}>
      <Kpi label="Oil" value={fmt(today.oil)} unit="bbl/d" delta={pct(today.oil, avg.oil)} note="vs 30-day avg" />
      <Kpi label="Gas" value={fmt(today.gas)} unit="mcf/d" delta={pct(today.gas, avg.gas)} note="vs 30-day avg" />
      <Kpi
        label="Water"
        value={fmt(today.water)}
        unit="bbl/d"
        delta={pct(today.water, avg.water)}
        upIsGood={false}
        note={wc != null ? `vs avg · ${wc.toFixed(0)}% water cut` : "vs 30-day avg"}
      />
      <Kpi
        label="Wells needing attention"
        value={`${data.flagged_wells}`}
        unit={`of ${data.wells}`}
        note={`${data.high_severity_wells} high severity`}
      />
      <Kpi
        label="Wells with downtime"
        value={`${data.wells_with_downtime}`}
        unit="today"
        note="under 20 of 24 hours on"
      />
    </dl>
  );
}
