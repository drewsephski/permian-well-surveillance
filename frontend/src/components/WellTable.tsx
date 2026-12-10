import { ArrowDownIcon, ArrowUpIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { WellRow } from "@/api";
import { fmt, fmtPct, STATUS_META } from "@/format";
import { cn } from "@/lib/utils";
import { Delta, Sparkline, StatusBadge } from "./domain";
import { LoadingLabel } from "./states";

type Filter = "all" | "attention" | "down";
type Basin = "all" | "Midland" | "Delaware";
type SortKey = "status" | "name" | "oil" | "oil_change_pct" | "gas" | "water_cut" | "hours_on";

const COLS: { key: SortKey | null; label: string; align?: "right"; title?: string }[] = [
  { key: "status", label: "Status" },
  { key: "name", label: "Well" },
  { key: null, label: "Location · lift" },
  { key: "oil", label: "Oil bbl/d", align: "right", title: "Production on the as-of day" },
  { key: "oil_change_pct", label: "Oil vs 30d", align: "right", title: "3-day average vs trailing 30-day average" },
  { key: "gas", label: "Gas mcf/d", align: "right" },
  { key: "water_cut", label: "Water cut", align: "right" },
  { key: "hours_on", label: "Hours on", align: "right" },
  { key: null, label: "Oil, 30 days" },
  { key: null, label: "Why flagged" },
];

const BASINS = [
  { value: "all", label: "Both sub-basins" },
  { value: "Midland", label: "Midland Basin" },
  { value: "Delaware", label: "Delaware Basin" },
];

/** Bars shaped like a real row, so the table doesn't jump when the data lands. */
function SkeletonRow() {
  return (
    <TableRow className="hover:bg-transparent" aria-hidden>
      <TableCell className="pl-3"><Skeleton className="h-4 w-16" /></TableCell>
      <TableCell>
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-1.5 h-3 w-20" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-3 w-36" />
        <Skeleton className="mt-1.5 h-3 w-28" />
      </TableCell>
      {Array.from({ length: 5 }, (_, i) => (
        <TableCell key={i}><Skeleton className="ml-auto h-4 w-10" /></TableCell>
      ))}
      <TableCell><Skeleton className="h-7 w-[120px]" /></TableCell>
      <TableCell className="pr-3"><Skeleton className="h-3 w-48" /></TableCell>
    </TableRow>
  );
}

export function WellTable({
  wells,
  loading = false,
  expectedRows,
  selected,
  onSelect,
}: {
  wells: WellRow[];
  /** Wells are still on their way: filters are disabled and rows are placeholders. */
  loading?: boolean;
  /** How many rows the default filter will show, when the overview already knows. */
  expectedRows?: number;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("attention");
  const [basin, setBasin] = useState<Basin>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "status", dir: -1 });

  const counts = useMemo(
    () => ({
      all: wells.length,
      attention: wells.filter((w) => w.status !== "ok").length,
      down: wells.filter((w) => (w.hours_on ?? 24) < 20).length,
    }),
    [wells],
  );

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = wells.filter((w) => {
      if (filter === "attention" && w.status === "ok") return false;
      if (filter === "down" && (w.hours_on ?? 24) >= 20) return false;
      if (basin !== "all" && w.sub_basin !== basin) return false;
      if (needle && !`${w.name} ${w.id} ${w.county} ${w.formation} ${w.lift_type}`.toLowerCase().includes(needle))
        return false;
      return true;
    });
    const val = (w: WellRow): number | string => {
      if (sort.key === "status") return STATUS_META[w.status].rank * 1000 - (w.oil_change_pct ?? 0);
      if (sort.key === "name") return w.name;
      return w[sort.key] ?? -Infinity;
    };
    return out.sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
    });
  }, [wells, filter, basin, q, sort]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 pb-2">
        <ToggleGroup
          size="sm"
          spacing={1}
          className="-ml-2.5"
          value={[filter]}
          onValueChange={(v: string[]) => v[0] && setFilter(v[0] as Filter)}
          disabled={loading}
          aria-label="Filter wells"
        >
          {(
            [
              ["attention", "Needs attention"],
              ["down", "Downtime"],
              ["all", "All wells"],
            ] as const
          ).map(([key, label]) => (
            <ToggleGroupItem key={key} value={key} className="px-2.5 text-xs">
              {label}
              {!loading && <span className="tnum text-muted-foreground">{counts[key]}</span>}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Select items={BASINS} value={basin} onValueChange={(v) => v && setBasin(v as Basin)} disabled={loading}>
          <SelectTrigger size="sm" className="text-xs" aria-label="Sub-basin">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {BASINS.map((b) => (
              <SelectItem key={b.value} value={b.value} className="text-xs">
                {b.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative ml-auto w-full sm:w-64">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            disabled={loading}
            placeholder="Search well, county, formation…"
            className="h-7 pl-8 text-xs"
            aria-label="Search wells"
          />
        </div>
      </div>

      {/* rows bleed 12px past the text column so hover and selection have breathing room */}
      <div className="-mx-3" aria-busy={loading}>
      {loading && <LoadingLabel>Loading wells…</LoadingLabel>}
      <Table className="min-w-[1080px] text-[13px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {COLS.map((c) => (
              <TableHead
                key={c.label}
                title={c.title}
                className={cn("h-9 text-xs font-normal text-muted-foreground first:pl-3 last:pr-3", c.align === "right" && "text-right")}
                aria-sort={c.key && sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
              >
                {c.key ? (
                  <button
                    disabled={loading}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none",
                      c.align === "right" && "flex-row-reverse",
                    )}
                    onClick={() =>
                      setSort((s) => ({
                        key: c.key!,
                        dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : c.key === "name" ? 1 : -1,
                      }))
                    }
                  >
                    {c.label}
                    {sort.key === c.key ? (
                      sort.dir === 1 ? <ArrowUpIcon className="size-3" /> : <ArrowDownIcon className="size-3" />
                    ) : (
                      <span className="size-3" />
                    )}
                  </button>
                ) : (
                  c.label
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading &&
            Array.from({ length: Math.min(Math.max(expectedRows ?? 3, 1), 8) }, (_, i) => <SkeletonRow key={i} />)}
          {rows.map((w) => {
            const isSel = w.id === selected;
            const wcRise = w.water_cut != null && w.water_cut_30d != null ? w.water_cut - w.water_cut_30d : null;
            return (
              <TableRow
                key={w.id}
                onClick={() => onSelect(w.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(w.id);
                  }
                }}
                tabIndex={0}
                aria-selected={isSel}
                data-state={isSel ? "selected" : undefined}
                className="cursor-pointer focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <TableCell className="pl-3">
                  <StatusBadge status={w.status} />
                </TableCell>
                <TableCell>
                  <div className="font-medium">{w.name}</div>
                  <div className="text-xs text-muted-foreground">{w.id}</div>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  <div className="text-foreground/80">
                    {w.county}, {w.state} · {w.sub_basin}
                  </div>
                  <div>
                    {w.formation} · {w.lift_type}
                  </div>
                </TableCell>
                <TableCell className="tnum text-right font-medium">{fmt(w.oil)}</TableCell>
                <TableCell className="text-right">
                  <Delta pct={w.oil_change_pct} />
                </TableCell>
                <TableCell className="tnum text-right">{fmt(w.gas)}</TableCell>
                <TableCell className="tnum text-right">
                  {w.water_cut != null ? `${w.water_cut.toFixed(0)}%` : "–"}
                  {wcRise != null && Math.abs(wcRise) >= 3 && (
                    <div className={cn("text-xs", wcRise >= 8 ? "text-delta-bad" : "text-muted-foreground")}>
                      {fmtPct(wcRise).replace("%", " pts")}
                    </div>
                  )}
                </TableCell>
                <TableCell
                  className={cn("tnum text-right", (w.hours_on ?? 24) < 20 ? "font-semibold" : "text-muted-foreground")}
                >
                  {fmt(w.hours_on, 1)}
                </TableCell>
                <TableCell>
                  <Sparkline values={w.spark} label={`${w.name} oil, last 30 days`} />
                </TableCell>
                <TableCell className="max-w-[300px] pr-3 text-xs whitespace-normal text-muted-foreground">
                  {w.alerts.length ? (
                    <span className="line-clamp-2" title={w.alerts.map((a) => a.message).join("\n")}>
                      <span className="text-foreground/85">{w.alerts[0].message}</span>
                      {w.alerts.length > 1 && <span> · +{w.alerts.length - 1} more</span>}
                    </span>
                  ) : (
                    "–"
                  )}
                </TableCell>
              </TableRow>
            );
          })}
          {!loading && rows.length === 0 && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={COLS.length} className="py-10 text-center text-sm text-muted-foreground">
                {filter === "attention" && basin === "all" && !q.trim() ? (
                  "No wells need attention today."
                ) : (
                  <>
                    No wells match these filters.{" "}
                    <button
                      className="font-medium text-foreground underline underline-offset-4 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => {
                        setFilter("all");
                        setBasin("all");
                        setQ("");
                      }}
                    >
                      Show all wells
                    </button>
                  </>
                )}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      </div>
    </div>
  );
}
