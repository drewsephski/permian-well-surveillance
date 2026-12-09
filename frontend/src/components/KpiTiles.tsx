import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Overview } from "@/api";
import { fmt } from "@/format";
import { Delta, Sparkline } from "./domain";

function pct(today: number | null, avg: number | null) {
  return today == null || !avg ? null : (100 * (today - avg)) / avg;
}

function Tile({
  label,
  value,
  unit,
  delta,
  upIsGood,
  spark,
  color,
  note,
}: {
  label: string;
  value: string;
  unit?: string;
  delta?: number | null;
  upIsGood?: boolean;
  spark?: number[];
  color?: string;
  note?: string;
}) {
  return (
    <Card size="sm" className="gap-1">
      <CardHeader>
        <CardDescription className="text-xs">{label}</CardDescription>
      </CardHeader>
      <CardContent className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <CardTitle className="tnum text-2xl font-semibold tracking-tight">
            {value}
            {unit && <span className="ml-1 text-xs font-normal text-muted-foreground">{unit}</span>}
          </CardTitle>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            {delta !== undefined && <Delta pct={delta} upIsGood={upIsGood} />}
            {note && <span className="truncate">{note}</span>}
          </div>
        </div>
        {spark && <Sparkline values={spark} color={color} className="h-9 w-24" label={`${label}, last 30 days`} />}
      </CardContent>
    </Card>
  );
}

export function KpiTiles({ data }: { data?: Overview }) {
  if (!data) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-[100px] rounded-xl" />
        ))}
      </div>
    );
  }
  const last30 = data.series.slice(-30);
  const wc =
    data.today.oil != null && data.today.water != null
      ? (100 * data.today.water) / (data.today.oil + data.today.water)
      : null;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Tile
        label="Oil"
        value={fmt(data.today.oil)}
        unit="bbl/d"
        delta={pct(data.today.oil, data.avg_30d.oil)}
        note="vs 30-day avg"
        spark={last30.map((d) => d.oil)}
        color="var(--oil)"
      />
      <Tile
        label="Gas"
        value={fmt(data.today.gas)}
        unit="mcf/d"
        delta={pct(data.today.gas, data.avg_30d.gas)}
        note="vs 30-day avg"
        spark={last30.map((d) => d.gas)}
        color="var(--gas)"
      />
      <Tile
        label="Water"
        value={fmt(data.today.water)}
        unit="bbl/d"
        delta={pct(data.today.water, data.avg_30d.water)}
        upIsGood={false}
        note={wc != null ? `${wc.toFixed(0)}% water cut` : undefined}
        spark={last30.map((d) => d.water)}
        color="var(--water)"
      />
      <Tile
        label="Wells needing attention"
        value={`${data.flagged_wells}`}
        unit={`of ${data.wells}`}
        note={`${data.high_severity_wells} high severity`}
      />
      <Tile
        label="Wells with downtime"
        value={`${data.wells_with_downtime}`}
        unit="today"
        note="under 20 of 24 hours on"
        spark={last30.map((d) => d.wells_down)}
        color="var(--avg)"
      />
    </div>
  );
}
