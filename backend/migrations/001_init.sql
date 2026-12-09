-- 001: core surveillance schema.
-- Wells are the asset register; daily_production is one row per well per production day
-- (the "morning report" grain); alerts are exceptions computed from that data.

CREATE TABLE wells (
    id                 TEXT PRIMARY KEY,            -- e.g. 'SYN-MID-014'
    name               TEXT NOT NULL,
    basin              TEXT NOT NULL DEFAULT 'Permian',
    sub_basin          TEXT NOT NULL CHECK (sub_basin IN ('Midland', 'Delaware')),
    county             TEXT NOT NULL,
    state              CHAR(2) NOT NULL CHECK (state IN ('TX', 'NM')),
    formation          TEXT NOT NULL,
    lift_type          TEXT NOT NULL CHECK (lift_type IN ('ESP', 'Gas lift', 'Rod pump', 'Flowing')),
    latitude           DOUBLE PRECISION NOT NULL,
    longitude          DOUBLE PRECISION NOT NULL,
    lateral_length_ft  INTEGER NOT NULL,
    first_prod_date    DATE NOT NULL,
    is_synthetic       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE daily_production (
    well_id    TEXT NOT NULL REFERENCES wells(id) ON DELETE CASCADE,
    prod_date  DATE NOT NULL,
    oil_bbl    NUMERIC(10, 1) NOT NULL CHECK (oil_bbl >= 0),
    gas_mcf    NUMERIC(10, 1) NOT NULL CHECK (gas_mcf >= 0),
    water_bbl  NUMERIC(10, 1) NOT NULL CHECK (water_bbl >= 0),
    hours_on   NUMERIC(4, 1) NOT NULL CHECK (hours_on BETWEEN 0 AND 24),
    PRIMARY KEY (well_id, prod_date)
);
-- Field-level queries ("all wells on date X") go by date first.
CREATE INDEX daily_production_date_idx ON daily_production (prod_date);

CREATE TABLE alerts (
    id          BIGSERIAL PRIMARY KEY,
    well_id     TEXT NOT NULL REFERENCES wells(id) ON DELETE CASCADE,
    alert_date  DATE NOT NULL,
    kind        TEXT NOT NULL CHECK (kind IN ('oil_drop', 'gas_drop', 'water_cut_rise', 'downtime')),
    severity    TEXT NOT NULL CHECK (severity IN ('high', 'medium')),
    metric      TEXT NOT NULL,          -- what was measured, e.g. 'oil_bbl'
    current     NUMERIC(12, 2) NOT NULL, -- recent value (3-day avg, hours, water cut %)
    baseline    NUMERIC(12, 2) NOT NULL, -- trailing 30-day reference
    pct_change  NUMERIC(7, 2),
    message     TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (well_id, alert_date, kind)   -- makes re-running ingest idempotent
);
CREATE INDEX alerts_date_idx ON alerts (alert_date);

-- One AI morning summary per production day. The worker Lambda fills it in.
CREATE TABLE ai_summaries (
    summary_date   DATE PRIMARY KEY,
    status         TEXT NOT NULL CHECK (status IN ('queued', 'complete', 'failed')),
    model          TEXT,
    content        JSONB,
    input_tokens   INTEGER,
    output_tokens  INTEGER,
    error          TEXT,
    queued_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at   TIMESTAMPTZ
);

-- Audit trail for the scheduled ingest, so the UI can show when data last landed.
CREATE TABLE ingest_runs (
    id              BIGSERIAL PRIMARY KEY,
    trigger         TEXT NOT NULL CHECK (trigger IN ('schedule', 'manual', 'seed')),
    started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at     TIMESTAMPTZ,
    first_date      DATE,
    last_date       DATE,
    rows_upserted   INTEGER NOT NULL DEFAULT 0,
    alerts_created  INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'failed')),
    error           TEXT
);
