"""The Claude call is tested with a fake client: no network, no API key, no cost."""

import json
import sys
import types

import pytest

from app import summary

CTX = {
    "production_date": "2026-12-01",
    "field": {"oil_today": 9000.0, "oil_30d": 9500.0},
    "flagged_wells": [
        {
            "well_id": "SYN-MID-001", "well_name": "Mesquite 1-1 1H", "lift_type": "ESP",
            "est_lost_oil_bbl_d": 180.0,
            "alerts": [{"kind": "oil_drop", "severity": "high", "detail": "Oil down 40%"}],
        }
    ],
}

GOOD = {
    "headline": "One ESP well is down 40%.",
    "field_status": "Field oil is 5% below baseline.",
    "priorities": [{
        "well_id": "SYN-MID-001", "well_name": "Mesquite 1-1 1H", "severity": "high",
        "issue": "Oil drop", "evidence": "3-day avg 270 vs 450", "likely_causes": ["pump wear"],
        "suggested_checks": ["Check amps and intake pressure"],
    }],
    "watchlist": [],
    "caveats": "Synthetic data.",
}


class FakeMessages:
    def __init__(self, stop_reason="end_turn", text=None):
        self.calls = []
        self.stop_reason = stop_reason
        self.text = text or json.dumps(GOOD)

    def create(self, **kwargs):
        self.calls.append(kwargs)
        return types.SimpleNamespace(
            stop_reason=self.stop_reason,
            model=kwargs["model"],
            content=[types.SimpleNamespace(type="text", text=self.text)],
            usage=types.SimpleNamespace(input_tokens=1200, output_tokens=300),
        )


@pytest.fixture()
def fake_anthropic(monkeypatch):
    messages = FakeMessages()
    module = types.ModuleType("anthropic")
    module.Anthropic = lambda **kw: types.SimpleNamespace(
        beta=types.SimpleNamespace(messages=messages)
    )
    monkeypatch.setitem(sys.modules, "anthropic", module)
    return messages


def test_claude_request_shape_and_parsing(fake_anthropic, monkeypatch):
    monkeypatch.setenv("CLAUDE_MODEL", "claude-opus-5-5")
    content, meta = summary.claude_summary(CTX, "test-key")
    assert content == GOOD
    assert meta == {"model": "claude-opus-5-5", "input_tokens": 1200, "output_tokens": 300}
    call = fake_anthropic.calls[0]
    assert call["output_config"]["format"]["type"] == "json_schema"
    assert call["output_config"]["format"]["schema"] is summary.SUMMARY_SCHEMA
    assert call["fallbacks"] == "default"
    assert "SYN-MID-001" in call["messages"][0]["content"]
    assert "Never invent" in call["system"]


def test_refusal_raises(fake_anthropic):
    fake_anthropic.stop_reason = "refusal"
    with pytest.raises(RuntimeError, match="declined"):
        summary.claude_summary(CTX, "test-key")


def test_truncated_output_raises(fake_anthropic):
    fake_anthropic.stop_reason = "max_tokens"
    with pytest.raises(RuntimeError, match="max_tokens"):
        summary.claude_summary(CTX, "test-key")


def test_rules_summary_matches_schema_keys():
    out = summary.rules_summary(CTX)
    assert set(out) == set(summary.SUMMARY_SCHEMA["required"])
    assert out["priorities"][0]["well_id"] == "SYN-MID-001"
    assert "180 bbl/d" in out["headline"]
    item_keys = set(summary.SUMMARY_SCHEMA["properties"]["priorities"]["items"]["required"])
    assert set(out["priorities"][0]) == item_keys


def test_rules_summary_fits_the_lift_type():
    p = summary.rules_summary(CTX)["priorities"][0]
    assert p["issue"] == "Oil drop (ESP)"
    assert "180 bbl/d deferred" in p["evidence"]
    assert any("intake pressure" in c for c in p["suggested_checks"])
    assert len(p["likely_causes"]) == 3


def test_playbook_covers_every_lift_type_and_alert():
    from app.synthetic import EVENT_TYPES

    for lift in EVENT_TYPES:
        for kind in ("downtime", "oil_drop", "gas_drop", "water_cut_rise"):
            causes, checks = summary.playbook(lift, kind)
            assert causes and checks, (lift, kind)
    # an unknown lift type still gets a next step, with no invented causes
    assert summary.playbook("Plunger", "oil_drop") == ([], summary._GENERIC[1])


def test_rules_summary_headline_singular_and_field_streams():
    ctx = {**CTX, "field": {"oil_today": 9000.0, "oil_30d": 9500.0, "gas_today": 33000.0, "gas_30d": 30000.0}}
    out = summary.rules_summary(ctx)
    assert out["headline"].startswith("1 well flagged;")
    assert out["field_status"] == (
        "Field oil 9,000 bbl/d (-5.3%), gas 33,000 mcf/d (+10.0%), against the 30-day average."
    )
