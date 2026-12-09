import { MoonIcon, SunIcon } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/reui/badge";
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
import { fmtDate, relTime } from "@/format";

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
        <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2.5">
              <svg viewBox="0 0 24 24" className="size-6 text-oil" aria-hidden>
                <path fill="currentColor" d="M12 2c3.5 4.6 6 8.2 6 11.4A6 6 0 0 1 6 13.4C6 10.2 8.5 6.6 12 2Z" />
              </svg>
              <div>
                <h1 className="text-[15px] leading-tight font-semibold">Permian Well Surveillance</h1>
                <p className="text-xs text-muted-foreground">
                  {asOf ? `Production day ${fmtDate(asOf, { weekday: "long", year: "numeric" })}` : "Loading…"}
                </p>
              </div>
            </div>
            <Badge variant="warning-light" radius="full" className="hidden sm:inline-flex">
              Independent demo · synthetic data
            </Badge>
            <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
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

        <main className="mx-auto max-w-[1440px] space-y-4 px-4 py-5 sm:px-6">
          {overview.error && (
            <Card size="sm" className="border-destructive/40">
              <CardContent className="text-sm text-destructive">
                The API isn't responding ({overview.error}). Try again in a minute.
              </CardContent>
            </Card>
          )}

          <KpiTiles data={overview.data} />

          <div className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <SummaryCard summary={summary.data?.summary} loading={summary.loading || !asOf} onSelectWell={setSelected} />
            </div>
            <Card size="sm" className="gap-2 pb-0 lg:col-span-7">
              <CardHeader>
                <CardTitle className="text-sm font-semibold">Well map</CardTitle>
                <CardDescription className="text-xs">
                  Midland and Delaware basins · placed at real county centroids, wells are synthetic
                </CardDescription>
              </CardHeader>
              <CardContent className="min-h-[360px] flex-1 px-0">
                <Suspense fallback={<Skeleton className="h-full min-h-[360px] rounded-none" />}>
                  <WellMap wells={rows} selected={selected} onSelect={setSelected} theme={theme} />
                </Suspense>
              </CardContent>
            </Card>
          </div>

          <Card size="sm" className="gap-3 pb-0">
            <CardHeader>
              <CardTitle className="text-sm font-semibold">Wells</CardTitle>
              <CardDescription className="text-xs">
                Flagged when the 3-day average falls 15% or more below the trailing 30-day average, water cut climbs
                8+ points, or a well runs under 20 of 24 hours. Click a row for its history.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              {wells.data ? (
                <WellTable wells={rows} selected={selected} onSelect={setSelected} />
              ) : (
                <div className="space-y-2 px-4 pb-4">
                  {Array.from({ length: 6 }, (_, i) => (
                    <Skeleton key={i} className="h-10" />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <FieldTrend data={overview.data} />
            <Pipeline />
          </div>
        </main>

        <footer className="mx-auto max-w-[1440px] px-4 pt-2 pb-8 text-xs leading-relaxed text-muted-foreground sm:px-6">
          Independent portfolio demo built on synthetic, Permian-shaped data. Well names, IDs and production are
          generated; only county locations are real. Not affiliated with, endorsed by, or using data from Occidental
          Petroleum or any operator.
        </footer>

        <WellDrawer wellId={selected} row={selectedRow} asOf={asOf} onClose={() => setSelected(null)} />
      </div>
    </TooltipProvider>
  );
}
