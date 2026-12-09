"""Exception-based surveillance rules: which wells need an engineer's attention today?

All functions here are pure (no database), so they are easy to unit test and to explain.

Rules, evaluated per well for one production day ("as of"):

* RECENT   = average of the last 3 days ending on the as-of day. Three days instead of one
             keeps a single noisy meter reading from paging anyone.
* BASELINE = average of the 30 days before that window, ignoring days the well was mostly
             shut in (< 12 hours on), so past downtime doesn't lower the bar.

* downtime        hours on < 20 on the as-of day (high if < 6)
* oil_drop        RECENT oil >= 15% below BASELINE (high if >= 30%)
* gas_drop        same thresholds for gas, only reported when oil didn't already flag
* water_cut_rise  water cut up >= 8 percentage points vs BASELINE (high if >= 15)

A downtime alert suppresses oil/gas drop alerts for that day: the root signal is that the
well is down, and repeating it three ways is how alert fatigue starts.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, timedelta


@dataclass(frozen=True)
class Thresholds:
    recent_days: int = 3
    baseline_days: int = 30
    min_baseline_days: int = 14
    baseline_min_hours: float = 12.0
    drop_medium_pct: float = 15.0
    drop_high_pct: float = 30.0
    water_cut_medium_pts: float = 8.0
    water_cut_high_pts: float = 15.0
    downtime_medium_hours: float = 20.0
    downtime_high_hours: float = 6.0


DEFAULT = Thresholds()


@dataclass(frozen=True)
class Day:
    prod_date: date
    oil: float
    gas: float
    water: float
    hours_on: float

    @property
    def water_cut(self) -> float | None:
        liquid = self.oil + self.water
        return 100 * self.water / liquid if liquid > 0 else None


@dataclass(frozen=True)
class Alert:
    well_id: str
    alert_date: date
    kind: str
    severity: str
    metric: str
    current: float
    baseline: float
    pct_change: float | None
    message: str

    def as_row(self) -> dict:
        return self.__dict__.copy()


@dataclass
class WellStats:
    """Recent vs baseline numbers for one well, also used by the API and the AI summary."""

    recent: dict[str, float] = field(default_factory=dict)
    baseline: dict[str, float] = field(default_factory=dict)
    baseline_days: int = 0

    def pct_change(self, metric: str) -> float | None:
        base = self.baseline.get(metric)
        if not base:
            return None
        return 100 * (self.recent[metric] - base) / base


def _mean(values: Iterable[float]) -> float:
    vals = list(values)
    return sum(vals) / len(vals) if vals else 0.0


def _water_cut(oil: float, water: float) -> float | None:
    liquid = oil + water
    return 100 * water / liquid if liquid > 0 else None


def compute_stats(history: list[Day], as_of: date, t: Thresholds = DEFAULT) -> WellStats | None:
    by_date = {d.prod_date: d for d in history}
    recent_dates = [as_of - timedelta(days=i) for i in range(t.recent_days)]
    if any(d not in by_date for d in recent_dates):
        return None  # incomplete recent data: don't guess
    recent = [by_date[d] for d in recent_dates]
    window_end = as_of - timedelta(days=t.recent_days)
    baseline = [
        by_date[window_end - timedelta(days=i)]
        for i in range(t.baseline_days)
        if window_end - timedelta(days=i) in by_date
    ]
    baseline = [d for d in baseline if d.hours_on >= t.baseline_min_hours]
    if len(baseline) < t.min_baseline_days:
        return None

    stats = WellStats(baseline_days=len(baseline))
    for metric in ("oil", "gas", "water"):
        stats.recent[metric] = _mean(getattr(d, metric) for d in recent)
        stats.baseline[metric] = _mean(getattr(d, metric) for d in baseline)
    stats.recent["hours_on"] = by_date[as_of].hours_on
    wc_recent = _water_cut(stats.recent["oil"], stats.recent["water"])
    wc_base = _water_cut(stats.baseline["oil"], stats.baseline["water"])
    if wc_recent is not None and wc_base is not None:
        stats.recent["water_cut"] = wc_recent
        stats.baseline["water_cut"] = wc_base
    return stats


def evaluate_well(
    well_id: str, history: list[Day], as_of: date, t: Thresholds = DEFAULT
) -> list[Alert]:
    """Return the alerts for one well on one production day."""
    today = next((d for d in history if d.prod_date == as_of), None)
    if today is None:
        return []
    alerts: list[Alert] = []

    if today.hours_on < t.downtime_medium_hours:
        severity = "high" if today.hours_on < t.downtime_high_hours else "medium"
        alerts.append(
            Alert(
                well_id, as_of, "downtime", severity, "hours_on", today.hours_on, 24.0,
                round(100 * (today.hours_on - 24) / 24, 1),
                f"Only {today.hours_on:g} of 24 hours on production",
            )
        )

    stats = compute_stats(history, as_of, t)
    if stats is None:
        return alerts
    down_today = bool(alerts)

    def drop_alert(metric: str, kind: str, unit: str) -> Alert | None:
        pct = stats.pct_change(metric)
        if pct is None or pct > -t.drop_medium_pct:
            return None
        severity = "high" if pct <= -t.drop_high_pct else "medium"
        return Alert(
            well_id, as_of, kind, severity, f"{metric}_{unit}",
            round(stats.recent[metric], 1), round(stats.baseline[metric], 1), round(pct, 1),
            f"{metric.capitalize()} down {abs(pct):.0f}%: 3-day avg {stats.recent[metric]:,.0f} "
            f"vs 30-day {stats.baseline[metric]:,.0f} {unit.replace('_', '/')}",
        )

    if not down_today:
        oil = drop_alert("oil", "oil_drop", "bbl_d")
        if oil:
            alerts.append(oil)
        else:
            gas = drop_alert("gas", "gas_drop", "mcf_d")
            if gas:
                alerts.append(gas)

    if "water_cut" in stats.recent:
        rise = stats.recent["water_cut"] - stats.baseline["water_cut"]
        if rise >= t.water_cut_medium_pts:
            severity = "high" if rise >= t.water_cut_high_pts else "medium"
            alerts.append(
                Alert(
                    well_id, as_of, "water_cut_rise", severity, "water_cut_pct",
                    round(stats.recent["water_cut"], 1), round(stats.baseline["water_cut"], 1),
                    round(rise, 1),
                    f"Water cut up {rise:.0f} pts: {stats.recent['water_cut']:.0f}% "
                    f"vs {stats.baseline['water_cut']:.0f}%",
                )
            )
    return alerts


SEVERITY_RANK = {"high": 2, "medium": 1}


def well_status(alerts: list[Alert] | list[dict]) -> str:
    """Collapse a well's alerts into one status for the map and table."""

    def get(a, key):
        return a[key] if isinstance(a, dict) else getattr(a, key)

    if any(get(a, "kind") == "downtime" and get(a, "severity") == "high" for a in alerts):
        return "down"
    if any(get(a, "severity") == "high" for a in alerts):
        return "alert"
    if alerts:
        return "watch"
    return "ok"
