"""AI morning summary: turn the day's alerts into a short, ranked briefing.

The worker Lambda calls `process_summary(date)`. It gathers only facts that are already in
Postgres (alerts, recent vs baseline rates, lift type), asks Claude to explain them in plain
language as structured JSON, and stores the result. If no API key is configured it writes a
rules-based summary in the same shape, so the dashboard always has something to show.
"""

from __future__ import annotations

import json
import time
from datetime import date, timedelta

from . import db
from .config import anthropic_api_key, claude_model
from .ingest import log

SUMMARY_SCHEMA = {
    "type": "object",
    "properties": {
        "headline": {"type": "string"},
        "field_status": {"type": "string"},
        "priorities": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "well_id": {"type": "string"},
                    "well_name": {"type": "string"},
                    "severity": {"type": "string", "enum": ["high", "medium"]},
                    "issue": {"type": "string"},
                    "evidence": {"type": "string"},
                    "likely_causes": {"type": "array", "items": {"type": "string"}},
                    "suggested_checks": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["well_id", "well_name", "severity", "issue", "evidence",
                             "likely_causes", "suggested_checks"],
                "additionalProperties": False,
            },
        },
        "watchlist": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"well_id": {"type": "string"}, "note": {"type": "string"}},
                "required": ["well_id", "note"],
                "additionalProperties": False,
            },
        },
        "caveats": {"type": "string"},
    },
    "required": ["headline", "field_status", "priorities", "watchlist", "caveats"],
    "additionalProperties": False,
}

SYSTEM_PROMPT = """You write the daily morning surveillance summary for production engineers \
responsible for a set of Permian Basin horizontal wells.

You receive JSON with field totals and every well that raised an exception alert on the \
production day, including recent (3-day) and baseline (30-day) rates, lift type, and the last \
7 days of production.

How to write it:
- Rank priorities by business impact: estimated lost oil (bbl/d) first, then severity. At most \
6 priorities; put the rest in the watchlist with a one-line note.
- Explain each issue in plain language a busy engineer can act on before the 7 a.m. call. Cite \
the numbers you were given. Never invent readings, causes stated as fact, or wells.
- Suggest likely causes and the next checks that fit the lift type (for example ESP: amps, \
intake pressure, VFD trip history; rod pump: dynamometer card, fluid level, pump-off \
controller; gas lift: injection rate and casing pressure; flowing: tubing and choke, paraffin). \
Phrase causes as possibilities to confirm, not diagnoses.
- Downtime with zero or near-zero hours is usually the most urgent because the well makes no oil.
- The headline is one sentence. field_status is one or two sentences comparing field oil, gas \
and water to the 30-day baseline.
- caveats: one sentence noting this is generated from synthetic demo data and rule-based \
alerts, and should be confirmed in the field."""

LOST_OIL_SQL = """
WITH recent AS (
  SELECT well_id, avg(oil_bbl) AS oil_3d, avg(gas_mcf) AS gas_3d, avg(water_bbl) AS water_3d
  FROM daily_production WHERE prod_date BETWEEN CAST(:d AS date) - 2 AND :d GROUP BY well_id
), base AS (
  SELECT well_id, avg(oil_bbl) AS oil_30d, avg(gas_mcf) AS gas_30d, avg(water_bbl) AS water_30d
  FROM daily_production WHERE prod_date BETWEEN CAST(:d AS date) - 32 AND CAST(:d AS date) - 3 AND hours_on >= 12
  GROUP BY well_id
)
SELECT w.id AS well_id, w.name, w.lift_type, w.formation, w.county, w.state,
       round(r.oil_3d, 0) AS oil_3d, round(b.oil_30d, 0) AS oil_30d,
       round(r.gas_3d, 0) AS gas_3d, round(b.gas_30d, 0) AS gas_30d,
       round(r.water_3d, 0) AS water_3d, round(b.water_30d, 0) AS water_30d,
       round(greatest(b.oil_30d - r.oil_3d, 0), 0) AS est_lost_oil_bbl_d
FROM wells w JOIN recent r ON r.well_id = w.id JOIN base b ON b.well_id = w.id
WHERE w.id = ANY(CAST(:ids AS text[]))
"""


def _num(x):
    return None if x is None else float(x)


def build_context(summary_date: date) -> dict:
    alerts = db.query(
        """SELECT well_id, kind, severity, message, current, baseline, pct_change
           FROM alerts WHERE alert_date = :d ORDER BY well_id""",
        d=summary_date,
    )
    ids = sorted({a["well_id"] for a in alerts})
    wells = {r["well_id"]: r for r in db.query(LOST_OIL_SQL, d=summary_date, ids=ids)} if ids else {}
    recent_rows = db.query(
        """SELECT well_id, prod_date, oil_bbl, gas_mcf, water_bbl, hours_on FROM daily_production
           WHERE well_id = ANY(CAST(:ids AS text[])) AND prod_date BETWEEN :a AND :d
           ORDER BY well_id, prod_date""",
        ids=ids, a=summary_date - timedelta(days=6), d=summary_date,
    ) if ids else []
    field = db.query_one(
        """SELECT
             sum(oil_bbl) FILTER (WHERE prod_date = :d) AS oil_today,
             sum(gas_mcf) FILTER (WHERE prod_date = :d) AS gas_today,
             sum(water_bbl) FILTER (WHERE prod_date = :d) AS water_today,
             sum(oil_bbl) FILTER (WHERE prod_date BETWEEN CAST(:d AS date) - 30 AND CAST(:d AS date) - 1) / 30 AS oil_30d,
             sum(gas_mcf) FILTER (WHERE prod_date BETWEEN CAST(:d AS date) - 30 AND CAST(:d AS date) - 1) / 30 AS gas_30d,
             sum(water_bbl) FILTER (WHERE prod_date BETWEEN CAST(:d AS date) - 30 AND CAST(:d AS date) - 1) / 30 AS water_30d,
             count(DISTINCT well_id) FILTER (WHERE prod_date = :d) AS wells_reporting
           FROM daily_production WHERE prod_date BETWEEN CAST(:d AS date) - 30 AND :d""",
        d=summary_date,
    ) or {}

    by_well: dict[str, dict] = {}
    for a in alerts:
        w = wells.get(a["well_id"], {})
        entry = by_well.setdefault(a["well_id"], {
            "well_id": a["well_id"],
            "well_name": w.get("name"),
            "lift_type": w.get("lift_type"),
            "formation": w.get("formation"),
            "location": f"{w.get('county')} County, {w.get('state')}" if w else None,
            "oil_bbl_d": {"recent_3d": _num(w.get("oil_3d")), "baseline_30d": _num(w.get("oil_30d"))},
            "gas_mcf_d": {"recent_3d": _num(w.get("gas_3d")), "baseline_30d": _num(w.get("gas_30d"))},
            "water_bbl_d": {"recent_3d": _num(w.get("water_3d")), "baseline_30d": _num(w.get("water_30d"))},
            "est_lost_oil_bbl_d": _num(w.get("est_lost_oil_bbl_d")) or 0.0,
            "alerts": [],
            "last_7_days": [],
        })
        entry["alerts"].append({"kind": a["kind"], "severity": a["severity"], "detail": a["message"]})
    for r in recent_rows:
        by_well[r["well_id"]]["last_7_days"].append({
            "date": r["prod_date"].isoformat(), "oil": _num(r["oil_bbl"]), "gas": _num(r["gas_mcf"]),
            "water": _num(r["water_bbl"]), "hours_on": _num(r["hours_on"]),
        })

    flagged = sorted(
        by_well.values(),
        key=lambda w: (
            -max(2 if a["severity"] == "high" else 1 for a in w["alerts"]),
            -w["est_lost_oil_bbl_d"],
        ),
    )
    return {
        "production_date": summary_date.isoformat(),
        "field": {k: round(float(v), 1) if v is not None else None for k, v in field.items()},
        "flagged_wells": flagged,
    }


def rules_summary(ctx: dict) -> dict:
    """Deterministic fallback when no LLM key is set (also used in tests)."""
    flagged = ctx["flagged_wells"]
    f = ctx["field"]
    oil_pct = (
        100 * (f["oil_today"] - f["oil_30d"]) / f["oil_30d"]
        if f.get("oil_today") is not None and f.get("oil_30d") else None
    )
    priorities = []
    for w in flagged[:6]:
        top = max(w["alerts"], key=lambda a: a["severity"] == "high")
        priorities.append({
            "well_id": w["well_id"],
            "well_name": w["well_name"] or w["well_id"],
            "severity": top["severity"],
            "issue": top["kind"].replace("_", " ").capitalize(),
            "evidence": "; ".join(a["detail"] for a in w["alerts"]),
            "likely_causes": [],
            "suggested_checks": ["Confirm with the field and review the last 7 days of data."],
        })
    lost = sum(w["est_lost_oil_bbl_d"] for w in flagged)
    return {
        "headline": (
            f"{len(flagged)} wells flagged; about {lost:,.0f} bbl/d of oil below baseline."
            if flagged else "No exceptions today: all wells within normal ranges."
        ),
        "field_status": (
            f"Field oil {f.get('oil_today') or 0:,.0f} bbl/d, "
            f"{oil_pct:+.1f}% vs the 30-day average." if oil_pct is not None else ""
        ),
        "priorities": priorities,
        "watchlist": [
            {"well_id": w["well_id"], "note": w["alerts"][0]["detail"]} for w in flagged[6:]
        ],
        "caveats": "Rule-based summary (no LLM configured) from synthetic demo data.",
    }


def claude_summary(ctx: dict, api_key: str) -> tuple[dict, dict]:
    import anthropic

    client = anthropic.Anthropic(api_key=api_key, timeout=90.0, max_retries=2)
    response = client.beta.messages.create(
        model=claude_model(),
        max_tokens=16000,
        system=SYSTEM_PROMPT,
        messages=[{
            "role": "user",
            "content": "Production data for today's summary:\n\n" + json.dumps(ctx, indent=1),
        }],
        output_config={
            "effort": "medium",
            "format": {"type": "json_schema", "schema": SUMMARY_SCHEMA},
        },
        # If a safety classifier declines, the API retries on a fallback model in the same call.
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
    )
    if response.stop_reason == "refusal":
        raise RuntimeError("model declined to write the summary")
    if response.stop_reason == "max_tokens":
        raise RuntimeError("summary hit max_tokens before finishing")
    text = next(b.text for b in response.content if b.type == "text")
    meta = {
        "model": response.model,
        "input_tokens": response.usage.input_tokens,
        "output_tokens": response.usage.output_tokens,
    }
    return json.loads(text), meta


def process_summary(summary_date: date, force: bool = False) -> dict:
    existing = db.query_one(
        "SELECT status FROM ai_summaries WHERE summary_date = :d", d=summary_date
    )
    if existing and existing["status"] == "complete" and not force:
        log("summary_skipped", summary_date=summary_date, reason="already complete")
        return {"summary_date": summary_date, "status": "skipped"}

    started = time.monotonic()
    ctx = build_context(summary_date)
    key = anthropic_api_key()
    try:
        if key:
            content, meta = claude_summary(ctx, key)
        else:
            content, meta = rules_summary(ctx), {"model": "rules-v1"}
    except Exception as exc:
        db.execute(
            """INSERT INTO ai_summaries (summary_date, status, error) VALUES (:d, 'failed', :e)
               ON CONFLICT (summary_date) DO UPDATE SET status = 'failed', error = :e""",
            d=summary_date, e=str(exc)[:2000],
        )
        log("summary_failed", summary_date=summary_date, error=str(exc))
        raise

    db.execute(
        """INSERT INTO ai_summaries (summary_date, status, model, content, input_tokens,
                                     output_tokens, completed_at)
           VALUES (:d, 'complete', :m, CAST(:c AS jsonb), :it, :ot, now())
           ON CONFLICT (summary_date) DO UPDATE SET status = 'complete', model = :m,
             content = CAST(:c AS jsonb), input_tokens = :it, output_tokens = :ot,
             error = NULL, completed_at = now()""",
        d=summary_date, m=meta["model"], c=json.dumps(content),
        it=meta.get("input_tokens"), ot=meta.get("output_tokens"),
    )
    result = {
        "summary_date": summary_date, "status": "complete", "model": meta["model"],
        "flagged_wells": len(ctx["flagged_wells"]),
        "input_tokens": meta.get("input_tokens"), "output_tokens": meta.get("output_tokens"),
        "duration_ms": round((time.monotonic() - started) * 1000),
    }
    log("summary_complete", **result)
    return result
