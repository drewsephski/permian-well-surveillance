import type { AlertKind, Status } from "./api";

const nf0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export const fmt = (n: number | null | undefined, digits = 0) =>
  n == null ? "–" : (digits ? nf1 : nf0).format(n);

export const fmtCompact = (n: number) =>
  Math.abs(n) >= 10_000 ? `${nf1.format(n / 1000)}K` : nf0.format(n);

export const fmtPct = (n: number | null | undefined) =>
  n == null ? "–" : `${n > 0 ? "+" : n < 0 ? "−" : ""}${nf1.format(Math.abs(n))}%`;

export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = {}) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...opts,
  });
}

export function fmtTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Chicago",
    timeZoneName: "short",
  });
}

export function relTime(iso: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export const STATUS_META: Record<Status, { label: string; color: string; shape: string; rank: number }> = {
  down: { label: "Down", color: "var(--status-critical)", shape: "M2 2h8v8H2z", rank: 3 },
  alert: { label: "Alert", color: "var(--status-serious)", shape: "M6 1.5 11 10.5H1z", rank: 2 },
  watch: { label: "Watch", color: "var(--status-warning)", shape: "M6 .8 11.2 6 6 11.2 .8 6z", rank: 1 },
  ok: { label: "Normal", color: "var(--status-good)", shape: "M6 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", rank: 0 },
};

export const ALERT_LABEL: Record<AlertKind, string> = {
  oil_drop: "Oil drop",
  gas_drop: "Gas drop",
  water_cut_rise: "Water cut rise",
  downtime: "Downtime",
};

export function wellAge(firstProd: string, asOf: string) {
  const days = Math.round((Date.parse(asOf) - Date.parse(firstProd)) / 86_400_000);
  if (days < 365) return `${Math.round(days / 30.4)} mo`;
  return `${(days / 365).toFixed(1)} yr`;
}
