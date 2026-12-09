import { useState } from "react";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Overview } from "@/api";
import { METRIC, RateChart, type Metric } from "./charts";

/** Field total for one stream at a time, with its trailing 30-day average. */
export function FieldTrend({ data }: { data?: Overview }) {
  const [metric, setMetric] = useState<Metric>("oil");

  const series = (data?.series ?? []).map((p, i, all) => {
    const win = all.slice(Math.max(0, i - 29), i + 1);
    const avg = win.length >= 7 ? win.reduce((s, x) => s + x[metric], 0) / win.length : null;
    return { date: p.date, [metric]: p[metric], avg30: avg };
  });

  return (
    <Card size="sm" className="gap-2">
      <CardHeader>
        <CardTitle className="text-sm font-semibold">Field production, 120 days</CardTitle>
        <CardDescription className="text-xs">Sum of all {data?.wells ?? ""} wells · dashed line is the 30-day average</CardDescription>
        <CardAction>
          <ToggleGroup
            variant="outline"
            size="sm"
            spacing={0}
            value={[metric]}
            onValueChange={(v: string[]) => v[0] && setMetric(v[0] as Metric)}
            aria-label="Stream"
          >
            {(Object.keys(METRIC) as Metric[]).map((m) => (
              <ToggleGroupItem key={m} value={m} className="gap-1.5 px-2.5 text-xs">
                <span className="size-2 rounded-full" style={{ background: METRIC[m].color }} aria-hidden />
                {METRIC[m].label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </CardAction>
      </CardHeader>
      <CardContent>
        {data ? (
          <RateChart data={series} metric={metric} avgKey="avg30" className="h-[200px] w-full" />
        ) : (
          <Skeleton className="h-[200px]" />
        )}
      </CardContent>
    </Card>
  );
}
