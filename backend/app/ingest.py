"""Daily ingest: land new production days, recompute alerts, queue the AI summary.

In a real deployment this step would pull yesterday's well tests / SCADA totals from the
field historian. Here it generates the synthetic day(s) instead. It always catches up from
the last loaded day, so a missed run heals itself the next morning, and every write is an
upsert, so running it twice is harmless.
"""

from __future__ import annotations

import json
import time
from collections import defaultdict
from datetime import date, timedelta

from . import db
from .config import latest_production_day
from .surveillance import Day, evaluate_well
from .synthetic import build_wells, generate_range

SEED_DAYS = 180
ALERT_HISTORY_DAYS = 60
LOOKBACK_DAYS = 3 + 30 + 5  # recent window + baseline + slack


def log(event: str, **fields) -> None:
    """One JSON line per event: CloudWatch Logs Insights can filter and chart these."""
    print(json.dumps({"event": event, **fields}, default=str))


def ensure_wells() -> int:
    if db.query_one("SELECT 1 AS x FROM wells LIMIT 1"):
        return 0
    wells = build_wells()
    with db.transaction() as conn:
        db.executemany(
            conn,
            """INSERT INTO wells (id, name, sub_basin, county, state, formation, lift_type,
                                  latitude, longitude, lateral_length_ft, first_prod_date)
               VALUES (:id, :name, :sub_basin, :county, :state, :formation, :lift_type,
                       :latitude, :longitude, :lateral_length_ft, :first_prod_date)
               ON CONFLICT (id) DO NOTHING""",
            [w.as_row() for w in wells],
        )
    return len(wells)


def upsert_production(rows: list[dict]) -> int:
    if not rows:
        return 0
    # One round trip per batch: arrays in, UNNEST into rows, upsert.
    for i in range(0, len(rows), 2000):
        chunk = rows[i : i + 2000]
        db.execute(
            """INSERT INTO daily_production (well_id, prod_date, oil_bbl, gas_mcf, water_bbl, hours_on)
               SELECT * FROM UNNEST(CAST(:w AS text[]), CAST(:d AS date[]), CAST(:o AS numeric[]),
                                    CAST(:g AS numeric[]), CAST(:wa AS numeric[]), CAST(:h AS numeric[]))
               ON CONFLICT (well_id, prod_date) DO UPDATE SET
                 oil_bbl = EXCLUDED.oil_bbl, gas_mcf = EXCLUDED.gas_mcf,
                 water_bbl = EXCLUDED.water_bbl, hours_on = EXCLUDED.hours_on""",
            w=[r["well_id"] for r in chunk],
            d=[r["prod_date"] for r in chunk],
            o=[r["oil_bbl"] for r in chunk],
            g=[r["gas_mcf"] for r in chunk],
            wa=[r["water_bbl"] for r in chunk],
            h=[r["hours_on"] for r in chunk],
        )
    return len(rows)


def recompute_alerts(first: date, last: date) -> int:
    """Re-evaluate every well for each day in [first, last] and replace those alerts."""
    rows = db.query(
        """SELECT well_id, prod_date, oil_bbl, gas_mcf, water_bbl, hours_on
           FROM daily_production WHERE prod_date BETWEEN :a AND :b ORDER BY well_id, prod_date""",
        a=first - timedelta(days=LOOKBACK_DAYS),
        b=last,
    )
    history: dict[str, list[Day]] = defaultdict(list)
    for r in rows:
        history[r["well_id"]].append(
            Day(r["prod_date"], float(r["oil_bbl"]), float(r["gas_mcf"]),
                float(r["water_bbl"]), float(r["hours_on"]))
        )
    alerts = []
    d = first
    while d <= last:
        for well_id, days in history.items():
            alerts.extend(a.as_row() for a in evaluate_well(well_id, days, d))
        d += timedelta(days=1)

    with db.transaction() as conn:
        conn.run("DELETE FROM alerts WHERE alert_date BETWEEN :a AND :b", a=first, b=last)
        db.executemany(
            conn,
            """INSERT INTO alerts (well_id, alert_date, kind, severity, metric, current,
                                   baseline, pct_change, message)
               VALUES (:well_id, :alert_date, :kind, :severity, :metric, :current,
                       :baseline, :pct_change, :message)""",
            alerts,
        )
    return len(alerts)


def queue_summary(summary_date: date) -> bool:
    """Mark a summary as queued unless one is already complete. Returns True if queued."""
    row = db.query_one(
        """INSERT INTO ai_summaries (summary_date, status) VALUES (:d, 'queued')
           ON CONFLICT (summary_date) DO UPDATE SET status = 'queued', queued_at = now(), error = NULL
           WHERE ai_summaries.status <> 'complete'
           RETURNING summary_date""",
        d=summary_date,
    )
    return row is not None


def run_ingest(trigger: str = "schedule", through: date | None = None) -> dict:
    through = through or latest_production_day()
    started = time.monotonic()
    run = db.query_one(
        "INSERT INTO ingest_runs (trigger) VALUES (:t) RETURNING id", t=trigger
    )
    run_id = run["id"]
    try:
        wells_created = ensure_wells()
        last = db.query_one("SELECT max(prod_date) AS d FROM daily_production")["d"]
        first = (last + timedelta(days=1)) if last else through - timedelta(days=SEED_DAYS - 1)
        if first > through:
            first = through  # nothing new; still refresh today's alerts

        rows = generate_range(build_wells(), first, through)
        upserted = upsert_production(rows)

        alerts_from = max(first, through - timedelta(days=ALERT_HISTORY_DAYS - 1))
        alerts = recompute_alerts(alerts_from, through)
        queued = queue_summary(through)

        db.execute(
            """UPDATE ingest_runs SET finished_at = now(), status = 'succeeded', first_date = :a,
                      last_date = :b, rows_upserted = :r, alerts_created = :al WHERE id = :id""",
            a=first, b=through, r=upserted, al=alerts, id=run_id,
        )
        result = {
            "run_id": run_id, "trigger": trigger, "first_date": first, "last_date": through,
            "wells_created": wells_created, "rows_upserted": upserted,
            "alerts_created": alerts, "summary_queued": queued,
            "duration_ms": round((time.monotonic() - started) * 1000),
        }
        log("ingest_succeeded", **result)
        return result
    except Exception as exc:
        db.reset()
        db.execute(
            "UPDATE ingest_runs SET finished_at = now(), status = 'failed', error = :e WHERE id = :id",
            e=str(exc)[:2000], id=run_id,
        )
        log("ingest_failed", run_id=run_id, error=str(exc))
        raise
