import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { fmt, fmtCompact, fmtDate } from "@/format";

export type Metric = "oil" | "gas" | "water";

export const METRIC: Record<Metric, { label: string; unit: string; color: string }> = {
  oil: { label: "Oil", unit: "bbl/d", color: "var(--oil)" },
  gas: { label: "Gas", unit: "mcf/d", color: "var(--gas)" },
  water: { label: "Water", unit: "bbl/d", color: "var(--water)" },
};

const dateTick = (v: string) => fmtDate(v);
const dateLabel = (v: unknown) => fmtDate(String(v), { weekday: "short", year: "numeric" });

/**
 * Daily rate as a soft area with the trailing 30-day average as a dashed line.
 * One measure per chart (small multiples), never a second y-axis.
 */
export function RateChart({
  data,
  metric,
  avgKey,
  className = "h-[150px] w-full",
  showLegend = true,
}: {
  data: Record<string, string | number | null>[];
  metric: Metric;
  avgKey?: string;
  className?: string;
  showLegend?: boolean;
}) {
  const m = METRIC[metric];
  const config = {
    [metric]: { label: `${m.label} (${m.unit})`, color: m.color },
    ...(avgKey ? { [avgKey]: { label: "30-day avg", color: "var(--avg)" } } : {}),
  } satisfies ChartConfig;
  const gid = `fill-${metric}`;

  return (
    <ChartContainer config={config} className={className} initialDimension={{ width: 600, height: 150 }}>
      <ComposedChart data={data} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={`var(--color-${metric})`} stopOpacity={0.28} />
            <stop offset="95%" stopColor={`var(--color-${metric})`} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="date"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={40}
          tickFormatter={dateTick}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={44}
          tickMargin={4}
          tickFormatter={(v: number) => fmtCompact(v)}
          domain={[0, "auto"]}
        />
        <ChartTooltip
          cursor={{ strokeDasharray: "3 3" }}
          content={
            <ChartTooltipContent
              indicator="line"
              labelFormatter={dateLabel}
              formatter={(value, name, item) => (
                <div className="flex w-full items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <span className="h-2.5 w-1 rounded-[2px]" style={{ background: item.color }} />
                    {config[name as keyof typeof config]?.label ?? name}
                  </span>
                  <span className="tnum font-medium text-foreground">{fmt(Number(value))}</span>
                </div>
              )}
            />
          }
        />
        <Area
          dataKey={metric}
          type="monotone"
          stroke={`var(--color-${metric})`}
          strokeWidth={2}
          fill={`url(#${gid})`}
          isAnimationActive={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
        />
        {avgKey && (
          <Line
            dataKey={avgKey}
            type="monotone"
            stroke={`var(--color-${avgKey})`}
            strokeWidth={1.5}
            strokeDasharray="4 3"
            dot={false}
            isAnimationActive={false}
            activeDot={false}
          />
        )}
        {showLegend && avgKey && (
          <ChartLegend verticalAlign="top" align="right" content={<ChartLegendContent className="justify-end pt-0 pb-2" />} />
        )}
      </ComposedChart>
    </ChartContainer>
  );
}

const hoursConfig = { hours_on: { label: "Hours on", color: "var(--avg)" } } satisfies ChartConfig;

/** Hours on production per day; days under 20 h (downtime) are highlighted. */
export function HoursChart({ data }: { data: { date: string; hours_on: number }[] }) {
  return (
    <ChartContainer config={hoursConfig} className="h-[90px] w-full" initialDimension={{ width: 600, height: 90 }}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap={1}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={40} tickFormatter={dateTick} />
        <YAxis tickLine={false} axisLine={false} width={44} tickMargin={4} domain={[0, 24]} ticks={[0, 12, 24]} />
        <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" labelFormatter={dateLabel} />} />
        <Bar dataKey="hours_on" radius={[2, 2, 0, 0]} isAnimationActive={false}>
          {data.map((p) => (
            <Cell
              key={p.date}
              fill={p.hours_on < 20 ? "var(--status-serious)" : "var(--color-hours_on)"}
              fillOpacity={p.hours_on < 20 ? 1 : 0.45}
            />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
