import * as maplibregl from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre finds its worker relative to its own module URL, which Vite's bundling moves.
// Point it at the worker file explicitly so dev and production builds both resolve it.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import type { WellRow } from "@/api";
import { fmt, STATUS_META } from "@/format";

maplibregl.setWorkerUrl(workerUrl);

const STYLES = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function toGeoJSON(wells: WellRow[], selected: string | null): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: wells.map((w) => ({
      type: "Feature",
      id: w.id,
      geometry: { type: "Point", coordinates: [w.longitude, w.latitude] },
      properties: {
        id: w.id,
        name: w.name,
        status: w.status,
        rank: STATUS_META[w.status].rank,
        oil: w.oil ?? 0,
        change: w.oil_change_pct,
        lift: w.lift_type,
        selected: w.id === selected,
      },
    })),
  };
}

export function WellMap({
  wells,
  wellsState = "ready",
  selected,
  onSelect,
  theme,
}: {
  wells: WellRow[];
  /** Where the well list is: the basemap can be up before the wells are. */
  wellsState?: "loading" | "error" | "ready";
  selected: string | null;
  onSelect: (id: string) => void;
  theme: "light" | "dark";
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const data = useRef({ wells, selected });
  data.current = { wells, selected };
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [basemap, setBasemap] = useState<"loading" | "error" | "ready">("loading");

  // create the map once per theme (style swap re-adds layers)
  useEffect(() => {
    if (!el.current) return;
    setBasemap("loading");
    const m = new maplibregl.Map({
      container: el.current,
      style: STYLES[theme],
      bounds: [[-104.9, 30.9], [-101.1, 33.2]],
      fitBoundsOptions: { padding: 24 },
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      // The map sits mid-page: without this the wheel zooms it and a one-finger swipe pans it,
      // so the page stops scrolling whenever the pointer or a thumb lands here.
      cooperativeGestures: true,
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.current = m;
    m.on("error", (e) => {
      console.error("[map]", e.error?.message ?? e);
      // an error before the style has loaded means there is no basemap to draw on
      if (!m.isStyleLoaded()) setBasemap((s) => (s === "loading" ? "error" : s));
    });
    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });

    m.on("load", () => {
      setBasemap("ready");
      const statusColor: maplibregl.ExpressionSpecification = [
        "match", ["get", "status"],
        "down", cssVar("--status-critical"),
        "alert", cssVar("--status-serious"),
        "watch", cssVar("--status-warning"),
        cssVar("--status-good"),
      ];
      m.addSource("wells", { type: "geojson", data: toGeoJSON(data.current.wells, data.current.selected) });
      m.addLayer({
        id: "wells-selected",
        type: "circle",
        source: "wells",
        filter: ["==", ["get", "selected"], true],
        paint: {
          "circle-radius": 13,
          "circle-color": "rgba(0,0,0,0)",
          "circle-stroke-color": cssVar("--foreground"),
          "circle-stroke-width": 2,
        },
      });
      m.addLayer({
        id: "wells",
        type: "circle",
        source: "wells",
        layout: { "circle-sort-key": ["get", "rank"] },
        paint: {
          "circle-radius": ["match", ["get", "status"], "ok", 5, 7],
          "circle-color": statusColor,
          "circle-stroke-color": cssVar("--card"),
          "circle-stroke-width": 2,
        },
      });
      m.on("mouseenter", "wells", () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", "wells", () => {
        m.getCanvas().style.cursor = "";
        popup.remove();
      });
      m.on("mousemove", "wells", (e: maplibregl.MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties as Record<string, string | number>;
        const meta = STATUS_META[p.status as keyof typeof STATUS_META];
        const change = p.change === "null" || p.change == null ? "–" : `${Number(p.change) > 0 ? "+" : ""}${Number(p.change).toFixed(0)}%`;
        popup
          .setLngLat((f.geometry as Point).coordinates as [number, number])
          .setHTML(
            `<div style="font-weight:600">${p.name}</div>
             <div style="color:var(--muted-foreground)">${p.id} · ${p.lift}</div>
             <div style="margin-top:4px"><svg viewBox="0 0 12 12" width="10" height="10" style="display:inline" aria-hidden="true"><path d="${meta.shape}" fill="${meta.color}"/></svg> ${meta.label}
             · ${fmt(Number(p.oil))} bbl/d · ${change} vs 30d</div>`,
          )
          .addTo(m);
      });
      m.on("click", "wells", (e: maplibregl.MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id;
        if (id) onSelectRef.current(String(id));
      });
    });
    return () => {
      popup.remove();
      m.remove();
      map.current = null;
    };
  }, [theme]);

  useEffect(() => {
    const src = map.current?.getSource("wells") as maplibregl.GeoJSONSource | undefined;
    src?.setData(toGeoJSON(wells, selected));
    const w = wells.find((x) => x.id === selected);
    if (w && map.current) map.current.easeTo({ center: [w.longitude, w.latitude], duration: 600 });
  }, [wells, selected]);

  return (
    <div className="relative h-full overflow-hidden rounded-lg">
      {/* inline style: maplibre's unlayered .maplibregl-map {position: relative} beats Tailwind utilities */}
      <div
        ref={el}
        style={{ position: "absolute", inset: 0 }}
        aria-label="Map of wells colored by status"
        aria-busy={basemap === "loading" || wellsState === "loading"}
        role="region"
      />
      {basemap === "loading" && <Skeleton className="absolute inset-0 rounded-none" />}
      {basemap === "error" && (
        <div className="absolute inset-0 grid place-items-center bg-muted p-6 text-center text-sm text-muted-foreground">
          The basemap couldn't load. The well table below has the same wells.
        </div>
      )}
      {basemap === "ready" && wellsState !== "ready" && (
        <div
          role="status"
          className="absolute top-2.5 left-2.5 flex items-center gap-2 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground"
        >
          {wellsState === "loading" ? (
            <>
              <Spinner className="size-3.5 text-muted-foreground" />
              Loading wells…
            </>
          ) : (
            "Wells couldn't load"
          )}
        </div>
      )}
    </div>
  );
}
