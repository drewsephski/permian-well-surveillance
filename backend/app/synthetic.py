"""Synthetic Permian wells and daily production.

WHY SYNTHETIC: public Permian production data (Texas RRC, New Mexico OCD) is reported
monthly, mostly by lease, while well surveillance works on daily well tests and SCADA data
that operators do not publish. So this demo generates clearly labeled synthetic wells shaped
like Permian horizontals:

* Arps hyperbolic decline  q(t) = qi / (1 + b * Di * t) ** (1 / b)
* gas-oil ratio and water-oil ratio that rise as the well ages
* day-to-day measurement noise
* operational events engineers actually chase: unplanned downtime, ESP failures, rod pump
  wear, gas-lift problems, water breakthrough and paraffin/liquid loading

Everything is a pure function of (well id, date), so any day can be regenerated exactly and
the scheduled ingest is idempotent. No real well, lease or operator data is used.
"""

from __future__ import annotations

import hashlib
import math
import random
from dataclasses import dataclass
from datetime import date, timedelta

EPOCH = date(2026, 12, 1)  # fixed anchor so the well register never changes
WELL_COUNT = 40
EVENT_WINDOW_DAYS = 28
EVENT_PROBABILITY = 0.45

# Approximate county centers (public geography), used only to place synthetic pads.
COUNTIES = {
    "Midland": [
        ("Midland", "TX", 31.87, -102.03),
        ("Martin", "TX", 32.31, -101.95),
        ("Howard", "TX", 32.30, -101.44),
        ("Glasscock", "TX", 31.87, -101.52),
        ("Upton", "TX", 31.37, -102.04),
        ("Reagan", "TX", 31.37, -101.52),
    ],
    "Delaware": [
        ("Reeves", "TX", 31.32, -103.69),
        ("Loving", "TX", 31.85, -103.58),
        ("Ward", "TX", 31.51, -103.10),
        ("Culberson", "TX", 31.45, -104.52),
        ("Lea", "NM", 32.79, -103.41),
        ("Eddy", "NM", 32.47, -104.30),
    ],
}
FORMATIONS = {
    "Midland": ["Wolfcamp A", "Wolfcamp B", "Lower Spraberry", "Jo Mill"],
    "Delaware": ["Wolfcamp A", "Wolfcamp XY", "2nd Bone Spring", "3rd Bone Spring", "Avalon"],
}
PAD_NAMES = [
    "Mesquite", "Caliche", "Sandhill", "Coyote Draw", "Red Bluff", "Javelina", "Horned Toad",
    "Windmill", "Salt Flat", "Yucca", "Blue Norther", "Pecos Bend", "Lone Mesa", "Dry Tank",
    "Roadrunner", "Cholla", "Sotol", "Antelope Ridge", "Badger Flats", "Owl Creek",
]


def _rng(*parts: object) -> random.Random:
    digest = hashlib.sha256("|".join(map(str, parts)).encode()).digest()
    return random.Random(int.from_bytes(digest[:8], "big"))


@dataclass(frozen=True)
class Well:
    id: str
    name: str
    sub_basin: str
    county: str
    state: str
    formation: str
    lift_type: str
    latitude: float
    longitude: float
    lateral_length_ft: int
    first_prod_date: date
    # decline / fluid parameters (not stored in the DB)
    qi_oil: float
    b: float
    di_daily: float
    gor0: float
    wor0: float

    def as_row(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "sub_basin": self.sub_basin,
            "county": self.county,
            "state": self.state,
            "formation": self.formation,
            "lift_type": self.lift_type,
            "latitude": self.latitude,
            "longitude": self.longitude,
            "lateral_length_ft": self.lateral_length_ft,
            "first_prod_date": self.first_prod_date,
        }


def _lift_for_age(r: random.Random, age_days: int) -> str:
    if age_days < 240:
        return r.choice(["Flowing", "ESP", "ESP"])
    if age_days < 900:
        return r.choice(["ESP", "ESP", "Gas lift", "Gas lift"])
    return r.choice(["Rod pump", "Rod pump", "Gas lift"])


def build_wells(count: int = WELL_COUNT) -> list[Well]:
    wells: list[Well] = []
    used_names: set[str] = set()
    for i in range(count):
        r = _rng("well", i)
        sub_basin = "Midland" if i % 2 == 0 else "Delaware"
        county, state, lat, lon = r.choice(COUNTIES[sub_basin])
        age_days = r.randint(90, 1500)
        lateral = r.randrange(7_500, 15_001, 250)
        pad = r.choice(PAD_NAMES)
        name = f"{pad} {r.randint(1, 36)}-{r.randint(1, 12)} {r.randint(1, 9)}H"
        while name in used_names:
            name = f"{pad} {r.randint(1, 36)}-{r.randint(1, 12)} {r.randint(1, 9)}H"
        used_names.add(name)
        delaware = sub_basin == "Delaware"
        wells.append(
            Well(
                id=f"SYN-{'DEL' if delaware else 'MID'}-{i + 1:03d}",
                name=name,
                sub_basin=sub_basin,
                county=county,
                state=state,
                formation=r.choice(FORMATIONS[sub_basin]),
                lift_type=_lift_for_age(r, age_days),
                latitude=round(lat + r.uniform(-0.14, 0.14), 5),
                longitude=round(lon + r.uniform(-0.16, 0.16), 5),
                lateral_length_ft=lateral,
                first_prod_date=EPOCH - timedelta(days=age_days),
                qi_oil=lateral / 1000 * r.uniform(70, 115),
                b=r.uniform(0.9, 1.3),
                di_daily=r.uniform(2.2, 3.8) / 365,
                gor0=r.uniform(2.0, 3.8) if delaware else r.uniform(1.1, 2.2),
                wor0=r.uniform(2.5, 4.5) if delaware else r.uniform(1.0, 2.2),
            )
        )
    return wells


# --- operational events ------------------------------------------------------------------

@dataclass(frozen=True)
class Event:
    kind: str
    start: date
    duration: int
    severity: float  # 0..1, how deep the effect goes

    def day_index(self, d: date) -> int | None:
        k = (d - self.start).days
        return k if 0 <= k < self.duration else None


EVENT_TYPES = {
    "ESP": ["downtime", "esp_failure", "esp_failure", "water_breakthrough", "paraffin"],
    "Rod pump": ["downtime", "rod_pump_wear", "rod_pump_wear", "water_breakthrough"],
    "Gas lift": ["downtime", "gas_lift_issue", "gas_lift_issue", "water_breakthrough", "paraffin"],
    "Flowing": ["downtime", "paraffin", "liquid_loading", "water_breakthrough"],
}
DURATIONS = {
    "downtime": (1, 2),
    "esp_failure": (7, 12),
    "rod_pump_wear": (10, 16),
    "gas_lift_issue": (5, 10),
    "water_breakthrough": (15, 25),
    "paraffin": (6, 10),
    "liquid_loading": (6, 12),
}


def _window_event(well: Well, window: int) -> Event | None:
    r = _rng("event", well.id, window)
    if r.random() > EVENT_PROBABILITY:
        return None
    kind = r.choice(EVENT_TYPES[well.lift_type])
    lo, hi = DURATIONS[kind]
    start = EPOCH + timedelta(days=window * EVENT_WINDOW_DAYS + r.randint(0, EVENT_WINDOW_DAYS - 1))
    return Event(kind=kind, start=start, duration=r.randint(lo, hi), severity=r.uniform(0.5, 1.0))


def events_on(well: Well, d: date) -> list[tuple[Event, int]]:
    window = math.floor((d - EPOCH).days / EVENT_WINDOW_DAYS)
    found = []
    for w in (window - 1, window):  # durations < window length, so only these can overlap
        ev = _window_event(well, w)
        if ev is not None:
            k = ev.day_index(d)
            if k is not None:
                found.append((ev, k))
    return found


def _effects(ev: Event, k: int) -> tuple[float, float, float]:
    """Return (fluid multiplier, extra water multiplier, hours on) for day k of an event."""
    s = ev.severity
    if ev.kind == "downtime":
        return 1.0, 1.0, round(24 * (1 - s) * 0.6, 1)  # 0-~5 hours on
    if ev.kind == "esp_failure":
        ramp = 4
        if k < ramp:  # pump degrading before it trips
            return 1 - (k + 1) / ramp * 0.55 * s, 1.0, 24.0
        if k < ev.duration - 1:  # tripped, waiting on workover rig
            return 0.0, 1.0, 0.0
        return 0.85, 1.0, 14.0  # back online, cleaning up
    if ev.kind == "rod_pump_wear":
        return 1 - min(1.0, (k + 1) / ev.duration) * 0.40 * s, 1.0, 24.0
    if ev.kind == "gas_lift_issue":
        return 1 - 0.35 * s, 1.0, 24.0
    if ev.kind == "water_breakthrough":
        ramp = min(1.0, (k + 1) / 5)
        return 1 - 0.18 * s * ramp, 1 + 0.9 * s * ramp, 24.0
    if ev.kind in ("paraffin", "liquid_loading"):
        return 1 - min(1.0, (k + 1) / 4) * 0.30 * s, 1.0, 24.0
    return 1.0, 1.0, 24.0


def generate_day(well: Well, d: date) -> dict | None:
    """Daily production for one well, or None if it was not yet producing."""
    t = (d - well.first_prod_date).days
    if t < 0:
        return None
    base_oil = well.qi_oil / (1 + well.b * well.di_daily * t) ** (1 / well.b)
    if t < 20:  # clean-up / ramp to peak rate
        base_oil *= 0.45 + 0.55 * t / 20
    years = t / 365
    gor = well.gor0 * min(3.0, 1 + 0.45 * years)
    wor = well.wor0 * (1 + 0.12 * years)

    r = _rng("noise", well.id, d.toordinal())
    oil = base_oil * r.gauss(1.0, 0.035)
    gas = oil * gor * r.gauss(1.0, 0.04)
    water = oil * wor * r.gauss(1.0, 0.05)
    hours = 24.0

    for ev, k in events_on(well, d):
        fluid, water_mult, ev_hours = _effects(ev, k)
        oil *= fluid
        gas *= fluid
        water *= fluid * water_mult
        hours = min(hours, ev_hours)

    up = hours / 24
    return {
        "well_id": well.id,
        "prod_date": d,
        "oil_bbl": round(max(0.0, oil * up), 1),
        "gas_mcf": round(max(0.0, gas * up), 1),
        "water_bbl": round(max(0.0, water * up), 1),
        "hours_on": hours,
    }


def generate_range(wells: list[Well], start: date, end: date) -> list[dict]:
    rows = []
    d = start
    while d <= end:
        for w in wells:
            row = generate_day(w, d)
            if row:
                rows.append(row)
        d += timedelta(days=1)
    return rows
