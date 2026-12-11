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
import { ErrorState } from "@/components/states";
import { WellDrawer } from "@/components/WellDrawer";
import { WellTable } from "@/components/WellTable";
import { fmtDate, relTime, STATUS_META } from "@/format";

const WellMap = lazy(() => import("@/components/WellMap").then((m) => ({ default: m.WellMap })));

const REPO_URL = "https://github.com/drewsephski/permian-well-surveillance";
const FOOTER_LINK =
  "rounded-sm text-foreground underline underline-offset-4 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring";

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
  const summary = useApi<{ summary: Summary | null }>(asOf ? `/api/summary?date=${asOf}` : null, {
    // the worker usually finishes within a minute of the ingest: pick the result up without a reload
    pollWhile: (d) => d.summary?.status === "queued",
  });
  const rows = wells.data?.wells ?? [];
  const failed = !!overview.error && !overview.data;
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
                {asOf ? fmtDate(asOf, { weekday: "short", year: "numeric" }) : failed ? "Data unavailable" : "Loading…"}{" "}
                · Independent demo, synthetic data
              </p>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
              {last && (
                <span className="hidden md:inline">
                  Last ingest {relTime(last.finished_at ?? last.started_at)} ·{" "}
                  <span className={last.status === "failed" ? "text-destructive" : undefined}>{last.status}</span>
                </span>
              )}
              <a
                href={REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="rounded-sm underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                Source<span className="hidden sm:inline"> on GitHub</span>
              </a>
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

        <main
          className="mx-auto max-w-[1280px] space-y-14 px-4 pt-8 pb-14 sm:px-8 sm:pt-10"
          aria-busy={overview.loading && !overview.data}
        >
          {failed ? (
            // Everything below hangs off the overview, so one message replaces the whole dashboard
            // instead of five skeletons that would pulse forever.
            <ErrorState
              align="center"
              className="mx-auto max-w-sm py-24"
              title="The dashboard couldn't load"
              error={overview.error}
              onRetry={overview.retry}
              retrying={overview.loading}
            />
          ) : (
            <>
          <KpiTiles data={overview.data} />

          <div className="grid gap-x-12 gap-y-14 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <SummaryCard
                summary={summary.data?.summary}
                loading={summary.loading || !asOf}
                error={summary.data ? undefined : summary.error}
                onRetry={summary.retry}
                onSelectWell={setSelected}
              />
            </div>
            <Card className="lg:col-span-7 lg:self-start">
              <CardHeader>
                <CardTitle>Well map</CardTitle>
                <CardDescription>Synthetic wells, placed at real county centroids</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="h-[360px] sm:h-[440px]">
                  <Suspense fallback={<Skeleton className="h-full" />}>
                    <WellMap
                      wells={rows}
                      wellsState={wells.data ? "ready" : wells.error ? "error" : "loading"}
                      selected={selected}
                      onSelect={setSelected}
                      theme={theme}
                    />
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
              {wells.error && !wells.data ? (
                <ErrorState
                  className="py-6"
                  title="The well list couldn't load"
                  error={wells.error}
                  onRetry={wells.retry}
                  retrying={wells.loading}
                />
              ) : (
                <WellTable
                  wells={rows}
                  loading={!wells.data}
                  expectedRows={overview.data?.flagged_wells}
                  selected={selected}
                  onSelect={setSelected}
                />
              )}
            </CardContent>
          </Card>

          <FieldTrend data={overview.data} />
          <Pipeline />
            </>
          )}
        </main>

        <footer className="mx-auto max-w-[1280px] px-4 pb-10 text-xs leading-relaxed text-muted-foreground sm:px-8">
          <div className="border-t pt-6">
          <p className="max-w-[90ch]">
          Independent portfolio demo built on synthetic, Permian-shaped data. Well names, IDs and production are
          generated; only county locations are real. Not affiliated with, endorsed by, or using data from Occidental
          Petroleum or any operator.
          </p>
          <p className="mt-3">
            Built by Drew Sepeczi ·{" "}
            <a href={REPO_URL} target="_blank" rel="noreferrer" className={FOOTER_LINK}>
              Source and write-up on GitHub
            </a>{" "}
            ·{" "}
            <a href="/api/docs" target="_blank" rel="noreferrer" className={FOOTER_LINK}>
              API docs
            </a>
          </p>
          </div>
        </footer>

        <WellDrawer
          wellId={failed ? null : selected}
          row={selectedRow}
          rowPending={!wells.data && !wells.error}
          asOf={asOf}
          onClose={() => setSelected(null)}
        />
      </div>
    </TooltipProvider>
  );
}
