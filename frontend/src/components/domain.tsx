import { Badge } from "@/components/reui/badge";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { Line, LineChart, YAxis } from "recharts";
import type { Severity, Status } from "@/api";
import { STATUS_META } from "@/format";
import { cn } from "@/lib/utils";

/** Well status always ships as icon + label, never color alone. */
export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  const m = STATUS_META[status];
  return (
    <Badge variant="outline" radius="full" className={cn("gap-1.5 bg-card", className)}>
      <span aria-hidden className="text-[9px] leading-none" style={{ color: m.color }}>
        {m.icon}
      </span>
      {m.label}
    </Badge>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return severity === "high" ? (
    <Badge variant="destructive-light" radius="full">▲ High</Badge>
  ) : (
    <Badge variant="warning-light" radius="full">◆ Medium</Badge>
  );
}

export function Delta({
  pct,
  upIsGood = true,
  className,
}: {
  pct: number | null;
  upIsGood?: boolean;
  className?: string;
}) {
  if (pct == null) return <span className="text-muted-foreground">–</span>;
  const flat = Math.abs(pct) < 0.5;
  const good = upIsGood ? pct >= 0 : pct <= 0;
  return (
    <span
      className={cn(
        "tnum text-xs font-medium",
        flat ? "text-muted-foreground" : good ? "text-delta-good" : "text-delta-bad",
        className,
      )}
    >
      {flat ? "± " : pct > 0 ? "▲ " : "▼ "}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

const sparkConfig = { v: { label: "Value", color: "var(--oil)" } } satisfies ChartConfig;

/** shadcn ChartContainer sparkline: one series, no axes, end dot marks today. */
export function Sparkline({
  values,
  color = "var(--oil)",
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
          strokeWidth={1.5}
          isAnimationActive={false}
          dot={(p: { index?: number; cx?: number; cy?: number }) =>
            p.index === last ? (
              <circle key="end" cx={p.cx} cy={p.cy} r={2.5} fill="var(--color-v)" stroke="var(--card)" strokeWidth={1.5} />
            ) : (
              <g key={p.index} />
            )
          }
        />
      </LineChart>
    </ChartContainer>
  );
}
