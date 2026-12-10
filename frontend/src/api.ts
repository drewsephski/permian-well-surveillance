import { useCallback, useEffect, useRef, useState } from "react";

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

/** A failed request, with the HTTP status when the server answered at all. */
export class ApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const TIMEOUT_MS = 20_000;
const cache = new Map<string, Promise<unknown>>();

async function request<T>(path: string, fresh: boolean): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      // a hung request should become an error the user can retry, not a skeleton that never ends
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: fresh ? "no-cache" : "default",
    });
  } catch (e) {
    const timedOut = e instanceof DOMException && e.name === "TimeoutError";
    throw new ApiError(timedOut ? "The request timed out" : "Couldn't reach the server");
  }
  if (!r.ok) {
    const detail = await r
      .json()
      .then((b: { detail?: unknown }) => (typeof b.detail === "string" ? b.detail : null))
      .catch(() => null);
    throw new ApiError(detail ?? `The server answered ${r.status}`, r.status);
  }
  return r.json();
}

/** One in-flight or settled request per path, shared by every caller. `fresh` replaces it. */
export function getJson<T>(path: string, fresh = false): Promise<T> {
  if (fresh || !cache.has(path)) {
    const p = request<T>(path, fresh);
    p.catch(() => cache.get(path) === p && cache.delete(path));
    cache.set(path, p);
  }
  return cache.get(path) as Promise<T>;
}

export interface ApiState<T> {
  data?: T;
  error?: ApiError;
  /** A request is in flight: the first load, a retry, or a load for a new path. */
  loading: boolean;
  /** Fetch again, skipping the cache. Does nothing while a request is already in flight. */
  retry: () => void;
}

/**
 * Fetch JSON for `path` (null = wait). `pollWhile` re-fetches every `pollMs` for as long as it
 * returns true for the latest data, e.g. while a summary job is still queued.
 */
export function useApi<T>(
  path: string | null,
  opts: { pollWhile?: (data: T) => boolean; pollMs?: number } = {},
): ApiState<T> {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: ApiError; loading: boolean }>({
    path,
    loading: !!path,
  });
  const [attempt, setAttempt] = useState(0);
  const inFlight = useRef(false);
  const lastAttempt = useRef(0);
  const { pollWhile, pollMs = 5000 } = opts;
  const pollRef = useRef(pollWhile);
  pollRef.current = pollWhile;

  useEffect(() => {
    if (!path) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fresh = attempt !== lastAttempt.current;
    lastAttempt.current = attempt;

    let polls = 0;
    const pollAgain = () => {
      // stop after ~5 minutes so a job that never finishes doesn't poll forever
      if (polls++ < 60) timer = setTimeout(() => (document.hidden ? pollAgain() : load(true, true)), pollMs);
    };

    const load = (skipCache: boolean, quiet: boolean) => {
      inFlight.current = true;
      // keep what's on screen while re-fetching the same path; drop it when the path changes
      // (a retry also keeps the error, so its button can show progress instead of the view flickering)
      if (!quiet)
        setState((s) => (s.path === path ? { ...s, loading: true } : { path, loading: true }));
      getJson<T>(path, skipCache)
        .then((data) => {
          if (!live) return;
          setState({ path, data, loading: false });
          if (pollRef.current?.(data)) pollAgain();
        })
        .catch((error: ApiError) => {
          if (!live) return;
          if (quiet) pollAgain(); // a failed background poll keeps the data already shown
          else setState({ path, error, loading: false });
        })
        .finally(() => {
          if (live) inFlight.current = false;
        });
    };
    load(fresh, false);

    return () => {
      live = false;
      inFlight.current = false;
      clearTimeout(timer);
    };
  }, [path, attempt, pollMs]);

  const retry = useCallback(() => {
    if (!inFlight.current) setAttempt((n) => n + 1);
  }, []);

  // a state left over from the previous path must not leak into this render
  const fresh = state.path === path;
  return {
    data: fresh ? state.data : undefined,
    error: fresh ? state.error : undefined,
    loading: fresh ? state.loading : !!path,
    retry,
  };
}
