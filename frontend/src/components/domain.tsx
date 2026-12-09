import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { Line, LineChart, YAxis } from "recharts";
import type { Severity, Status } from "@/api";
import { STATUS_META } from "@/format";
import { cn } from "@/lib/utils";

export function StatusIcon({ status, className }: { status: Status; className?: string }) {
  const m = STATUS_META[status];
  return (
    <svg viewBox="0 0 12 12" aria-hidden className={cn("size-2.5 shrink-0", className)}>
      <path d={m.shape} fill={m.color} />
    </svg>
  );
}

/** Well status always ships as shape + label, never color alone. */
export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap", className)}>
      <StatusIcon status={status} />
      {STATUS_META[status].label}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground">
      <StatusIcon status={severity === "high" ? "down" : "watch"} />
      {severity === "high" ? "High" : "Medium"}
    </span>
  );
}

/** Change vs average. Only an adverse move of 10% or more is colored, so red always means "look here". */
export function Delta({
  pct,
  upIsGood = true,
  className,
}: {
  pct: number | null;
  upIsGood?: boolean;
  className?: string;
}) {
  if (pct == null) return <span className={cn("text-muted-foreground", className)}>–</span>;
  const adverse = (upIsGood ? -pct : pct) >= 10;
  return (
    <span className={cn("tnum", adverse ? "font-medium text-delta-bad" : "text-foreground", className)}>
      {pct > 0 ? "+" : pct < 0 ? "−" : ""}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

const sparkConfig = { v: { label: "Value", color: "var(--avg)" } } satisfies ChartConfig;

/** shadcn ChartContainer sparkline: one series, no axes, end dot marks today. */
export function Sparkline({
  values,
  color = "var(--avg)",
  className = "h-7 w-24",
  label,
}: {
  values: number[];
  color?: string;
  className?: string;
  label?: string;
}) {
  if (values.length < 2) return <span className="text-muted-foreground">–</span>;
  const data = values.map((v, i) => ({ i, v }));
  const last = data.length - 1;
  return (
    <ChartContainer
      config={{ v: { ...sparkConfig.v, color } }}
      className={cn("aspect-auto", className)}
      initialDimension={{ width: 96, height: 28 }}
      role="img"
      aria-label={label}
    >
      <LineChart data={data} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
        <YAxis hide domain={["dataMin", "dataMax"]} />
        <Line
          dataKey="v"
          type="monotone"
          stroke="var(--color-v)"
          strokeWidth={1.25}
          isAnimationActive={false}
          dot={(p: { index?: number; cx?: number; cy?: number }) =>
            p.index === last ? (
              <circle key="end" cx={p.cx} cy={p.cy} r={2} fill="var(--foreground)" />
            ) : (
              <g key={p.index} />
            )
          }
        />
      </LineChart>
    </ChartContainer>
  );
}
