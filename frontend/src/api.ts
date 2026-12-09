import { useEffect, useState } from "react";

export type Status = "ok" | "watch" | "alert" | "down";
export type Severity = "high" | "medium";
export type AlertKind = "oil_drop" | "gas_drop" | "water_cut_rise" | "downtime";

export interface WellAlert {
  kind: AlertKind;
  severity: Severity;
  message: string;
}

export interface WellRow {
  id: string;
  name: string;
  sub_basin: "Midland" | "Delaware";
  county: string;
  state: string;
  formation: string;
  lift_type: string;
  latitude: number;
  longitude: number;
  first_prod_date: string;
  oil: number | null;
  gas: number | null;
  water: number | null;
  hours_on: number | null;
  oil_3d: number | null;
  oil_30d: number | null;
  oil_change_pct: number | null;
  gas_change_pct: number | null;
  water_cut: number | null;
  water_cut_30d: number | null;
  spark: number[];
  alerts: WellAlert[];
  status: Status;
}

export interface IngestRun {
  id: number;
  trigger: "schedule" | "manual" | "seed";
  started_at: string;
  finished_at: string | null;
  status: "running" | "succeeded" | "failed";
  first_date: string | null;
  last_date: string | null;
  rows_upserted: number;
  alerts_created: number;
}

export interface Overview {
  as_of: string;
  wells: number;
  flagged_wells: number;
  high_severity_wells: number;
  wells_with_downtime: number;
  today: { oil: number | null; gas: number | null; water: number | null };
  avg_30d: { oil: number | null; gas: number | null; water: number | null };
  series: { date: string; oil: number; gas: number; water: number; wells_down: number }[];
  last_ingest: IngestRun | null;
}

export interface SeriesPoint {
  date: string;
  oil: number;
  gas: number;
  water: number;
  hours_on: number;
  oil_avg30: number | null;
  gas_avg30: number | null;
  water_avg30: number | null;
}

export interface WellDetail {
  as_of: string;
  well: Omit<WellRow, "oil" | "gas" | "water" | "spark" | "alerts" | "status"> & {
    lateral_length_ft: number;
    is_synthetic: boolean;
  };
  series: SeriesPoint[];
  alerts: (WellAlert & { alert_date: string })[];
}

export interface SummaryPriority {
  well_id: string;
  well_name: string;
  severity: Severity;
  issue: string;
  evidence: string;
  likely_causes: string[];
  suggested_checks: string[];
}

export interface Summary {
  summary_date: string;
  status: "queued" | "complete" | "failed";
  model: string | null;
  content: {
    headline: string;
    field_status: string;
    priorities: SummaryPriority[];
    watchlist: { well_id: string; note: string }[];
    caveats: string;
  } | null;
  input_tokens: number | null;
  output_tokens: number | null;
  queued_at: string;
  completed_at: string | null;
}

const cache = new Map<string, Promise<unknown>>();

export function getJson<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    const p = fetch(path).then(async (r) => {
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      return r.json();
    });
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return cache.get(path) as Promise<T>;
}

export function useApi<T>(path: string | null) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({
    loading: !!path,
  });
  useEffect(() => {
    if (!path) return;
    let live = true;
    setState((s) => ({ data: s.data, loading: true }));
    getJson<T>(path)
      .then((data) => live && setState({ data, loading: false }))
      .catch((e: Error) => live && setState({ error: e.message, loading: false }));
    return () => {
      live = false;
    };
  }, [path]);
  return state;
}
