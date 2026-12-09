from datetime import date, timedelta

from app.surveillance import Day, compute_stats, evaluate_well, well_status

AS_OF = date(2026, 12, 1)


def history(days=40, oil=500.0, gas=1500.0, water=1000.0, hours=24.0, overrides=None):
    """Flat production for `days` days ending AS_OF; overrides maps days-ago -> field dict."""
    overrides = overrides or {}
    out = []
    for i in range(days):
        d = AS_OF - timedelta(days=i)
        vals = {"oil": oil, "gas": gas, "water": water, "hours_on": hours, **overrides.get(i, {})}
        out.append(Day(d, vals["oil"], vals["gas"], vals["water"], vals["hours_on"]))
    return sorted(out, key=lambda x: x.prod_date)


def kinds(alerts):
    return {(a.kind, a.severity) for a in alerts}


def last3(**fields):
    return {i: fields for i in range(3)}


def test_steady_well_raises_nothing():
    assert evaluate_well("W1", history(), AS_OF) == []


def test_20_percent_sustained_oil_drop_is_medium():
    alerts = evaluate_well("W1", history(overrides=last3(oil=400.0)), AS_OF)
    assert kinds(alerts) == {("oil_drop", "medium")}
    a = alerts[0]
    assert a.current == 400.0 and a.baseline == 500.0 and a.pct_change == -20.0
    assert "Oil down 20%" in a.message


def test_35_percent_drop_is_high():
    alerts = evaluate_well("W1", history(overrides=last3(oil=325.0, water=650.0)), AS_OF)
    assert kinds(alerts) == {("oil_drop", "high")}


def test_drop_just_under_threshold_is_ignored():
    alerts = evaluate_well("W1", history(overrides=last3(oil=430.0)), AS_OF)  # -14%
    assert alerts == []


def test_single_bad_day_is_smoothed_by_3_day_window():
    # One reading 30% low on the as-of day only moves the 3-day average by 10%.
    alerts = evaluate_well("W1", history(overrides={0: {"oil": 350.0}}), AS_OF)
    assert alerts == []


def test_downtime_high_and_suppresses_drop_alerts():
    h = history(overrides={0: {"oil": 20.0, "gas": 60.0, "water": 40.0, "hours_on": 1.0}})
    alerts = evaluate_well("W1", h, AS_OF)
    assert kinds(alerts) == {("downtime", "high")}
    assert well_status(alerts) == "down"


def test_partial_day_downtime_is_medium():
    alerts = evaluate_well("W1", history(overrides={0: {"hours_on": 16.0}}), AS_OF)
    assert ("downtime", "medium") in kinds(alerts)
    assert well_status(alerts) == "watch"


def test_gas_drop_reported_only_when_oil_is_fine():
    gas_only = evaluate_well("W1", history(overrides=last3(gas=1100.0)), AS_OF)
    assert kinds(gas_only) == {("gas_drop", "medium")}
    both = evaluate_well("W1", history(overrides=last3(oil=380.0, gas=1100.0)), AS_OF)
    assert kinds(both) == {("oil_drop", "medium")}


def test_water_cut_rise():
    # baseline cut = 1000/1500 = 66.7%; recent 2200/2600 = 84.6% -> +17.9 pts -> high
    alerts = evaluate_well("W1", history(overrides=last3(oil=400.0, water=2200.0)), AS_OF)
    assert ("water_cut_rise", "high") in kinds(alerts)
    assert ("oil_drop", "medium") in kinds(alerts)
    assert well_status(alerts) == "alert"


def test_baseline_ignores_shut_in_days():
    # 10 shut-in days inside the baseline window would drag a naive average down to ~333.
    shut_in = {i: {"oil": 0.0, "gas": 0.0, "water": 0.0, "hours_on": 0.0} for i in range(10, 20)}
    stats = compute_stats(history(overrides=shut_in), AS_OF)
    assert stats is not None
    assert stats.baseline["oil"] == 500.0
    assert stats.baseline_days == 20


def test_not_enough_history_means_no_drop_alerts():
    assert compute_stats(history(days=12), AS_OF) is None
    assert evaluate_well("W1", history(days=12, overrides=last3(oil=100.0)), AS_OF) == []


def test_missing_recent_day_means_no_guessing():
    h = [d for d in history(overrides=last3(oil=100.0)) if d.prod_date != AS_OF - timedelta(days=1)]
    assert compute_stats(h, AS_OF) is None


def test_no_row_for_as_of_day():
    assert evaluate_well("W1", history(), AS_OF + timedelta(days=1)) == []


def test_status_ok_when_no_alerts():
    assert well_status([]) == "ok"
