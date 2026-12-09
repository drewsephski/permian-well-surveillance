"""Read-only HTTP API for the dashboard (FastAPI; runs on Lambda through Mangum).

There are deliberately no write endpoints: the public demo has no auth, so data only
changes through the scheduled ingest and the queue worker, which nothing on the internet
can call.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from . import db

app = FastAPI(
    title="Permian Well Surveillance API",
    description="Independent demo on synthetic data. Not affiliated with any operator.",
    version="0.1.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)
app.add_middleware(GZipMiddleware, minimum_size=1000)


def _f(x):
    return None if x is None else float(x)


def _as_of(requested: date | None) -> date:
    if requested:
        return requested
    row = db.query_one("SELECT max(prod_date) AS d FROM daily_production")
    if not row or row["d"] is None:
        raise HTTPException(503, "No production data loaded yet")
    return row["d"]


def _cached(payload, max_age: int = 300) -> JSONResponse:
    # Data changes once a day, so let CloudFront and the browser cache briefly.
    return JSONResponse(payload, headers={"Cache-Control": f"public, max-age={max_age}"})


@app.get("/api/health")
def health():
    db.query("SELECT 1 AS ok")
    return {"ok": True}


@app.get("/api/overview")
def overview(as_of: Annotated[date | None, Query(alias="date")] = None):
    d = _as_of(as_of)
    series = db.query(
        """SELECT prod_date, sum(oil_bbl) AS oil, sum(gas_mcf) AS gas, sum(water_bbl) AS water,
                  count(*) FILTER (WHERE hours_on < 20) AS wells_down
           FROM daily_production WHERE prod_date BETWEEN :a AND :d
           GROUP BY prod_date ORDER BY prod_date""",
        a=d - timedelta(days=119), d=d,
    )
    counts = db.query_one(
        """SELECT count(DISTINCT well_id) AS flagged,
                  count(DISTINCT well_id) FILTER (WHERE severity = 'high') AS high,
                  count(DISTINCT well_id) FILTER (WHERE kind = 'downtime') AS downtime
           FROM alerts WHERE alert_date = :d""",
        d=d,
    )
    wells = db.query_one("SELECT count(*) AS n FROM wells")["n"]
    last_run = db.query_one(
        """SELECT id, trigger, started_at, finished_at, status, first_date, last_date,
                  rows_upserted, alerts_created
           FROM ingest_runs ORDER BY started_at DESC LIMIT 1"""
    )
    today = next((s for s in series if s["prod_date"] == d), None)
    prior = [s for s in series if d - timedelta(days=30) <= s["prod_date"] < d]

    def avg(key):
        return sum(float(s[key]) for s in prior) / len(prior) if prior else None

    return _cached({
        "as_of": d.isoformat(),
        "wells": wells,
        "flagged_wells": counts["flagged"],
        "high_severity_wells": counts["high"],
        "wells_with_downtime": counts["downtime"],
        "today": {k: _f(today[k]) if today else None for k in ("oil", "gas", "water")},
        "avg_30d": {k: avg(k) for k in ("oil", "gas", "water")},
        "series": [
            {"date": s["prod_date"].isoformat(), "oil": _f(s["oil"]), "gas": _f(s["gas"]),
             "water": _f(s["water"]), "wells_down": s["wells_down"]}
            for s in series
        ],
        "last_ingest": {
            **last_run,
            "started_at": last_run["started_at"].isoformat(),
            "finished_at": last_run["finished_at"].isoformat() if last_run["finished_at"] else None,
            "first_date": last_run["first_date"].isoformat() if last_run["first_date"] else None,
            "last_date": last_run["last_date"].isoformat() if last_run["last_date"] else None,
        } if last_run else None,
    })


WELLS_SQL = """
WITH recent AS (
  SELECT well_id, avg(oil_bbl) AS oil_3d, avg(gas_mcf) AS gas_3d, avg(water_bbl) AS water_3d
  FROM daily_production WHERE prod_date BETWEEN CAST(:d AS date) - 2 AND :d GROUP BY well_id
), base AS (
  SELECT well_id, avg(oil_bbl) AS oil_30d, avg(gas_mcf) AS gas_30d, avg(water_bbl) AS water_30d
  FROM daily_production
  WHERE prod_date BETWEEN CAST(:d AS date) - 32 AND CAST(:d AS date) - 3 AND hours_on >= 12
  GROUP BY well_id
), spark AS (
  SELECT well_id, array_agg(oil_bbl ORDER BY prod_date) AS oil_30
  FROM daily_production WHERE prod_date BETWEEN CAST(:d AS date) - 29 AND :d GROUP BY well_id
), today_alerts AS (
  SELECT well_id,
         json_agg(json_build_object('kind', kind, 'severity', severity, 'message', message)
                  ORDER BY CASE severity WHEN 'high' THEN 0 ELSE 1 END, kind) AS alerts
  FROM alerts WHERE alert_date = :d GROUP BY well_id
)
SELECT w.id, w.name, w.sub_basin, w.county, w.state, w.formation, w.lift_type,
       w.latitude, w.longitude, w.first_prod_date,
       p.oil_bbl, p.gas_mcf, p.water_bbl, p.hours_on,
       r.oil_3d, b.oil_30d, r.gas_3d, b.gas_30d, r.water_3d, b.water_30d,
       s.oil_30, COALESCE(a.alerts, '[]'::json) AS alerts
FROM wells w
LEFT JOIN daily_production p ON p.well_id = w.id AND p.prod_date = :d
LEFT JOIN recent r ON r.well_id = w.id
LEFT JOIN base b ON b.well_id = w.id
LEFT JOIN spark s ON s.well_id = w.id
LEFT JOIN today_alerts a ON a.well_id = w.id
ORDER BY w.id
"""


def _pct(cur, base):
    if cur is None or not base:
        return None
    return round(100 * (float(cur) - float(base)) / float(base), 1)


def _water_cut(oil, water):
    if oil is None or water is None or float(oil) + float(water) == 0:
        return None
    return round(100 * float(water) / (float(oil) + float(water)), 1)


def _status(alerts: list[dict]) -> str:
    if any(a["kind"] == "downtime" and a["severity"] == "high" for a in alerts):
        return "down"
    if any(a["severity"] == "high" for a in alerts):
        return "alert"
    return "watch" if alerts else "ok"


@app.get("/api/wells")
def wells(as_of: Annotated[date | None, Query(alias="date")] = None):
    d = _as_of(as_of)
    out = []
    for r in db.query(WELLS_SQL, d=d):
        alerts = r["alerts"] if isinstance(r["alerts"], list) else []
        out.append({
            "id": r["id"], "name": r["name"], "sub_basin": r["sub_basin"],
            "county": r["county"], "state": r["state"], "formation": r["formation"],
            "lift_type": r["lift_type"], "latitude": r["latitude"], "longitude": r["longitude"],
            "first_prod_date": r["first_prod_date"].isoformat(),
            "oil": _f(r["oil_bbl"]), "gas": _f(r["gas_mcf"]), "water": _f(r["water_bbl"]),
            "hours_on": _f(r["hours_on"]),
            "oil_3d": _f(r["oil_3d"]), "oil_30d": _f(r["oil_30d"]),
            "oil_change_pct": _pct(r["oil_3d"], r["oil_30d"]),
            "gas_change_pct": _pct(r["gas_3d"], r["gas_30d"]),
            "water_cut": _water_cut(r["oil_bbl"], r["water_bbl"]),
            "water_cut_30d": _water_cut(r["oil_30d"], r["water_30d"]),
            "spark": [_f(x) for x in (r["oil_30"] or [])],
            "alerts": alerts,
            "status": _status(alerts),
        })
    return _cached({"as_of": d.isoformat(), "wells": out})


@app.get("/api/wells/{well_id}")
def well_detail(
    well_id: str,
    days: Annotated[int, Query(ge=14, le=365)] = 120,
    as_of: Annotated[date | None, Query(alias="date")] = None,
):
    d = _as_of(as_of)
    well = db.query_one("SELECT * FROM wells WHERE id = :id", id=well_id)
    if not well:
        raise HTTPException(404, "Well not found")
    # Trailing 30-day average via a window function; computed over a longer range so the
    # first plotted day already has a full 30-day lookback.
    series = db.query(
        """SELECT * FROM (
             SELECT prod_date, oil_bbl, gas_mcf, water_bbl, hours_on,
                    avg(oil_bbl) OVER w AS oil_avg30, avg(gas_mcf) OVER w AS gas_avg30,
                    avg(water_bbl) OVER w AS water_avg30
             FROM daily_production
             WHERE well_id = :id AND prod_date BETWEEN :a AND :d
             WINDOW w AS (ORDER BY prod_date ROWS BETWEEN 30 PRECEDING AND 1 PRECEDING)
           ) t WHERE prod_date > :start ORDER BY prod_date""",
        id=well_id, a=d - timedelta(days=days + 31), d=d, start=d - timedelta(days=days),
    )
    alerts = db.query(
        """SELECT alert_date, kind, severity, message FROM alerts
           WHERE well_id = :id AND alert_date BETWEEN :a AND :d
           ORDER BY alert_date DESC, severity""",
        id=well_id, a=d - timedelta(days=days), d=d,
    )
    return _cached({
        "as_of": d.isoformat(),
        "well": {**well, "first_prod_date": well["first_prod_date"].isoformat(),
                 "created_at": well["created_at"].isoformat()},
        "series": [
            {"date": s["prod_date"].isoformat(), "oil": _f(s["oil_bbl"]), "gas": _f(s["gas_mcf"]),
             "water": _f(s["water_bbl"]), "hours_on": _f(s["hours_on"]),
             "oil_avg30": _f(s["oil_avg30"]), "gas_avg30": _f(s["gas_avg30"]),
             "water_avg30": _f(s["water_avg30"])}
            for s in series
        ],
        "alerts": [{**a, "alert_date": a["alert_date"].isoformat()} for a in alerts],
    })


@app.get("/api/summary")
def summary(as_of: Annotated[date | None, Query(alias="date")] = None):
    d = _as_of(as_of)
    row = db.query_one(
        """SELECT summary_date, status, model, content, input_tokens, output_tokens,
                  queued_at, completed_at, error
           FROM ai_summaries WHERE summary_date <= :d ORDER BY summary_date DESC LIMIT 1""",
        d=d,
    )
    if not row:
        return _cached({"summary": None}, max_age=0)
    # A queued summary should be re-fetched soon; a finished one is stable for the day.
    max_age = 300 if row["status"] == "complete" else 0
    return _cached({
        "summary": {
            **row,
            "summary_date": row["summary_date"].isoformat(),
            "queued_at": row["queued_at"].isoformat(),
            "completed_at": row["completed_at"].isoformat() if row["completed_at"] else None,
            "error": None if row["status"] != "failed" else "Summary generation failed",
        }
    }, max_age=max_age)


@app.get("/api/ingest-runs")
def ingest_runs(limit: Annotated[int, Query(ge=1, le=50)] = 10):
    rows = db.query(
        """SELECT id, trigger, started_at, finished_at, status, first_date, last_date,
                  rows_upserted, alerts_created
           FROM ingest_runs ORDER BY started_at DESC LIMIT :n""",
        n=limit,
    )
    for r in rows:
        for k in ("started_at", "finished_at", "first_date", "last_date"):
            if r[k] is not None:
                r[k] = r[k].isoformat()
    return _cached({"runs": rows}, max_age=60)
