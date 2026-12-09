from datetime import date, timedelta

from app.synthetic import build_wells, events_on, generate_day, generate_range


def test_well_register_is_deterministic_and_unique():
    a, b = build_wells(), build_wells()
    assert a == b
    assert len({w.id for w in a}) == len(a) == 40
    assert len({w.name for w in a}) == len(a)
    assert {w.sub_basin for w in a} == {"Midland", "Delaware"}
    assert all(w.id.startswith("SYN-") for w in a)


def test_daily_values_are_reproducible():
    w = build_wells()[3]
    d = date(2026, 11, 15)
    assert generate_day(w, d) == generate_day(w, d)


def test_no_production_before_first_prod_date():
    w = build_wells()[0]
    assert generate_day(w, w.first_prod_date - timedelta(days=1)) is None
    assert generate_day(w, w.first_prod_date) is not None


def test_values_are_physically_plausible():
    wells = build_wells()
    rows = generate_range(wells, date(2026, 9, 1), date(2026, 11, 30))
    assert rows
    for r in rows:
        assert 0 <= r["hours_on"] <= 24
        assert r["oil_bbl"] >= 0 and r["gas_mcf"] >= 0 and r["water_bbl"] >= 0
        assert r["oil_bbl"] < 3000  # no single horizontal at 3,000+ bopd here


def test_wells_decline_over_time():
    w = build_wells()[5]
    early = generate_day(w, w.first_prod_date + timedelta(days=60))
    late = generate_day(w, w.first_prod_date + timedelta(days=700))
    if not events_on(w, w.first_prod_date + timedelta(days=60)) and not events_on(
        w, w.first_prod_date + timedelta(days=700)
    ):
        assert late["oil_bbl"] < early["oil_bbl"]


def test_events_happen_but_not_constantly():
    wells = build_wells()
    days = [date(2026, 6, 1) + timedelta(days=i) for i in range(180)]
    active = sum(1 for w in wells for d in days if events_on(w, d))
    share = active / (len(wells) * len(days))
    assert 0.03 < share < 0.30
