from datetime import timedelta

from conftest import AS_OF


def test_seed_loaded_180_days(seeded_db):
    assert seeded_db["wells_created"] == 40
    assert seeded_db["first_date"] == AS_OF - timedelta(days=179)
    assert seeded_db["rows_upserted"] > 6000
    assert seeded_db["summary_queued"] is True


def test_health(client):
    assert client.get("/api/health").json() == {"ok": True}


def test_overview(client):
    body = client.get("/api/overview").json()
    assert body["as_of"] == AS_OF.isoformat()
    assert body["wells"] == 40
    assert body["today"]["oil"] > 0
    assert body["avg_30d"]["oil"] > 0
    assert len(body["series"]) == 120
    assert body["last_ingest"]["status"] == "succeeded"
    assert body["last_ingest"]["trigger"] == "seed"


def test_wells_list_has_metrics_and_status(client):
    body = client.get("/api/wells").json()
    wells = body["wells"]
    assert len(wells) == 40
    w = wells[0]
    for key in ("oil", "gas", "water", "oil_30d", "oil_change_pct", "water_cut", "spark", "status"):
        assert key in w
    assert len(w["spark"]) == 30
    statuses = {w["status"] for w in wells}
    assert statuses <= {"ok", "watch", "alert", "down"}
    flagged = [w for w in wells if w["alerts"]]
    assert all(w["status"] != "ok" for w in flagged)


def test_wells_status_matches_alert_table(client):
    overview = client.get("/api/overview").json()
    wells = client.get("/api/wells").json()["wells"]
    assert sum(1 for w in wells if w["alerts"]) == overview["flagged_wells"]


def test_well_detail_series_and_trailing_average(client):
    well_id = client.get("/api/wells").json()["wells"][0]["id"]
    body = client.get(f"/api/wells/{well_id}?days=90").json()
    series = body["series"]
    assert len(series) == 90
    assert series[-1]["date"] == AS_OF.isoformat()
    # trailing average = mean of the 30 prior days, computed in SQL
    full = client.get(f"/api/wells/{well_id}?days=120").json()["series"]
    last = full[-1]
    prior = [d["oil"] for d in full[-31:-1]]
    assert abs(last["oil_avg30"] - sum(prior) / 30) < 0.05


def test_unknown_well_404(client):
    assert client.get("/api/wells/NOPE").status_code == 404


def test_historical_date_param(client):
    d = (AS_OF - timedelta(days=10)).isoformat()
    assert client.get(f"/api/wells?date={d}").json()["as_of"] == d


def test_rules_summary_then_api(client):
    from app.summary import process_summary

    result = process_summary(AS_OF)
    assert result["status"] == "complete" and result["model"] == "rules-v1"
    again = process_summary(AS_OF)
    assert again["status"] == "skipped"  # idempotent: SQS may deliver twice

    body = client.get("/api/summary").json()["summary"]
    assert body["status"] == "complete"
    assert body["summary_date"] == AS_OF.isoformat()
    content = body["content"]
    assert set(content) == {"headline", "field_status", "priorities", "watchlist", "caveats"}


def test_ingest_is_idempotent(seeded_db, client):
    from app import db
    from app.ingest import run_ingest

    before = db.query_one("SELECT count(*) AS n FROM daily_production")["n"]
    alerts_before = db.query_one("SELECT count(*) AS n FROM alerts")["n"]
    run_ingest(trigger="manual", through=AS_OF)
    assert db.query_one("SELECT count(*) AS n FROM daily_production")["n"] == before
    assert db.query_one("SELECT count(*) AS n FROM alerts")["n"] == alerts_before


def test_ingest_catches_up_missed_days(seeded_db, client):
    from app import db
    from app.ingest import run_ingest

    result = run_ingest(trigger="schedule", through=AS_OF + timedelta(days=2))
    assert result["first_date"] == AS_OF + timedelta(days=1)
    assert result["rows_upserted"] == 80  # 2 days x 40 wells
    assert db.query_one(
        "SELECT status FROM ai_summaries WHERE summary_date = :d", d=AS_OF + timedelta(days=2)
    )["status"] == "queued"
