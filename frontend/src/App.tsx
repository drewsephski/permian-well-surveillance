import { MoonIcon, SunIcon } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useApi, type Overview, type Summary, type WellRow } from "@/api";
import { FieldTrend } from "@/components/FieldTrend";
import { KpiTiles } from "@/components/KpiTiles";
import { Pipeline } from "@/components/Pipeline";
import { SummaryCard } from "@/components/SummaryCard";
import { WellDrawer } from "@/components/WellDrawer";
import { WellTable } from "@/components/WellTable";
import { fmtDate, relTime, STATUS_META } from "@/format";

const WellMap = lazy(() => import("@/components/WellMap").then((m) => ({ default: m.WellMap })));

type Theme = "light" | "dark";

function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.classList.contains("dark") ? "dark" : "light",
  );
  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      localStorage.setItem("theme", next);
      return next;
    });
  }, []);
  return [theme, toggle];
}

function useSelectedWell(): [string | null, (id: string | null) => void] {
  const [id, setId] = useState<string | null>(() => new URLSearchParams(location.search).get("well"));
  const set = useCallback((next: string | null) => {
    setId(next);
    const url = new URL(location.href);
    if (next) url.searchParams.set("well", next);
    else url.searchParams.delete("well");
    history.replaceState(null, "", url);
  }, []);
  return [id, set];
}

export default function App() {
  const [theme, toggleTheme] = useTheme();
  const [selected, setSelected] = useSelectedWell();
  const overview = useApi<Overview>("/api/overview");
  const asOf = overview.data?.as_of;
  const wells = useApi<{ wells: WellRow[] }>(asOf ? `/api/wells?date=${asOf}` : null);
  const summary = useApi<{ summary: Summary | null }>(asOf ? `/api/summary?date=${asOf}` : null);
  const rows = wells.data?.wells ?? [];
  const selectedRow = rows.find((w) => w.id === selected);

  useEffect(() => {
    document.title = asOf ? `Permian Well Surveillance · ${fmtDate(asOf)}` : "Permian Well Surveillance";
  }, [asOf]);

  const last = overview.data?.last_ingest;

  return (
    <TooltipProvider>
      <div className="min-h-dvh bg-background text-foreground">
        <header className="sticky top-0 z-20 border-b bg-background">
          <div className="mx-auto flex max-w-[1280px] items-center gap-4 px-4 py-3 sm:px-8">
            <div className="min-w-0">
              <h1 className="text-[15px] leading-snug font-medium">Permian Well Surveillance</h1>
              <p className="text-xs text-muted-foreground">
                {asOf ? fmtDate(asOf, { weekday: "short", year: "numeric" }) : "Loading…"} · Independent demo, synthetic
                data
              </p>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
              {last && (
                <span className="hidden md:inline">
                  Last ingest {relTime(last.finished_at ?? last.started_at)} ·{" "}
                  <span className={last.status === "failed" ? "text-destructive" : undefined}>{last.status}</span>
                </span>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={toggleTheme}
                aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              >
                {theme === "dark" ? <SunIcon /> : <MoonIcon />}
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1280px] space-y-14 px-4 pt-8 pb-14 sm:px-8 sm:pt-10">
          {overview.error && (
            <p role="alert" className="text-sm text-destructive">
              The API isn't responding ({overview.error}). Try again in a minute.
            </p>
          )}

          <KpiTiles data={overview.data} />

          <div className="grid gap-x-12 gap-y-14 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <SummaryCard summary={summary.data?.summary} loading={summary.loading || !asOf} onSelectWell={setSelected} />
            </div>
            <Card className="lg:col-span-7 lg:self-start">
              <CardHeader>
                <CardTitle>Well map</CardTitle>
                <CardDescription>Synthetic wells, placed at real county centroids</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="h-[360px] sm:h-[440px]">
                  <Suspense fallback={<Skeleton className="h-full" />}>
                    <WellMap wells={rows} selected={selected} onSelect={setSelected} theme={theme} />
                  </Suspense>
                </div>
                <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground" aria-label="Map colors">
                  {(["down", "alert", "watch", "ok"] as const).map((s) => (
                    <li key={s} className="flex items-center gap-1.5">
                      <span className="size-2 rounded-full" style={{ background: STATUS_META[s].color }} aria-hidden />
                      {STATUS_META[s].label}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Wells</CardTitle>
              <CardDescription>
                Flagged when the 3-day average falls 15% or more below the trailing 30-day average, water cut climbs
                8+ points, or a well runs under 20 of 24 hours. Click a row for its history.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {wells.data ? (
                <WellTable wells={rows} selected={selected} onSelect={setSelected} />
              ) : (
                <div className="space-y-2">
                  {Array.from({ length: 6 }, (_, i) => (
                    <Skeleton key={i} className="h-10" />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <FieldTrend data={overview.data} />
          <Pipeline />
        </main>

        <footer className="mx-auto max-w-[1280px] px-4 pb-10 text-xs leading-relaxed text-muted-foreground sm:px-8">
          <div className="border-t pt-6">
          <p className="max-w-[90ch]">
          Independent portfolio demo built on synthetic, Permian-shaped data. Well names, IDs and production are
          generated; only county locations are real. Not affiliated with, endorsed by, or using data from Occidental
          Petroleum or any operator.
          </p>
          </div>
        </footer>

        <WellDrawer wellId={selected} row={selectedRow} asOf={asOf} onClose={() => setSelected(null)} />
      </div>
    </TooltipProvider>
  );
}
