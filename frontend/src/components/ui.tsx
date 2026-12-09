import type { ReactNode } from "react";
import type { Severity, Status } from "../api";
import { STATUS_META } from "../format";

export function Card({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-xl border border-line bg-surface ${className}`}>
      {(title || action) && (
        <header className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2">
          <div className="min-w-0">
            {title && <h2 className="text-[13px] font-semibold tracking-tight">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-ink-2">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

/** Status always ships as icon + label, never color alone. */
export function StatusBadge({ status, compact = false }: { status: Status; compact?: boolean }) {
  const m = STATUS_META[status];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink">
      <span aria-hidden style={{ color: m.color }} className="text-[10px] leading-none">
        {m.icon}
      </span>
      {!compact && m.label}
      {compact && <span className="sr-only">{m.label}</span>}
    </span>
  );
}

export function SeverityPill({ severity }: { severity: Severity }) {
  const high = severity === "high";
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] font-medium text-ink"
      style={{ background: `color-mix(in srgb, ${high ? "var(--critical)" : "var(--warning)"} 14%, transparent)` }}
    >
      <span aria-hidden style={{ color: high ? "var(--critical)" : "var(--warning)" }}>
        {high ? "▲" : "◆"}
      </span>
      {high ? "High" : "Medium"}
    </span>
  );
}

export function Sparkline({
  values,
  width = 96,
  height = 24,
  color = "var(--oil)",
  label,
}: {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
  label?: string;
}) {
  if (values.length < 2) return <span className="text-ink-3">–</span>;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const x = (i: number) => (i / (values.length - 1)) * (width - 4) + 2;
  const y = (v: number) => height - 2 - ((v - min) / (max - min || 1)) * (height - 4);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const last = values[values.length - 1];
  return (
    <svg width={width} height={height} role="img" aria-label={label} className="overflow-visible">
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(values.length - 1)} cy={y(last)} r={2.5} fill={color} stroke="var(--surface)" strokeWidth={1.5} />
    </svg>
  );
}

export function Delta({ pct, upIsGood = true }: { pct: number | null; upIsGood?: boolean }) {
  if (pct == null) return <span className="text-ink-3">–</span>;
  const good = upIsGood ? pct >= 0 : pct <= 0;
  const flat = Math.abs(pct) < 0.5;
  return (
    <span
      className={`tnum text-xs font-medium ${flat ? "text-ink-2" : good ? "text-delta-good" : "text-delta-bad"}`}
    >
      {flat ? "±" : pct > 0 ? "▲ " : "▼ "}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-surface-2 ${className}`} />;
}
