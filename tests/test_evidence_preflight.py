import pytest
from conftest import evidence

from backend.config import ROOT
from backend.evidence import evaluate
from backend.preflight import checked_patch, run, scan


@pytest.mark.parametrize(
    "low,high,chance,expected",
    [
        (-0.1, 0.2, 0.7, "HOLD"),
        (0, 0.2, 0.95, "HOLD"),
        (0.1, 0.4, 0.99, "ROLLOUT_CANDIDATE"),
        (-0.4, -0.1, 0.01, "STOP_RECOMMENDED"),
    ],
)
def test_interval_decisions(low, high, chance, expected):
    assert evaluate(evidence(low, high, chance), 2)["verdict"] == expected


@pytest.mark.parametrize("raw", [None, {}, {"results": None}, {"results": {"as_of": "bad"}}])
def test_incomplete_evidence_holds(raw):
    assert evaluate(raw, 2)["verdict"] == "HOLD"


def test_stale_srm_low_count_wrong_metric_and_nan():
    raw = evidence(0.1, 0.4, 0.99)
    raw["results"]["as_of"] = "2020-01-01T00:00:00+00:00"
    assert evaluate(raw, 2)["verdict"] == "HOLD"
    raw = evidence(0.1, 0.4, 0.99)
    raw["results"]["payload"]["srm_p_value"] = 0.00001
    assert evaluate(raw, 2)["verdict"] == "STOP_RECOMMENDED"
    raw = evidence(0.1, 0.4, 0.99)
    raw["results"]["payload"]["metrics"][0]["variants"]["control"]["n"] = 40
    assert evaluate(raw, 2)["verdict"] == "HOLD"
    assert evaluate(evidence(0.1, 0.4, 0.99), 3)["verdict"] == "HOLD"
    assert evaluate(evidence(float("nan"), 0.4, 0.99), 2)["verdict"] == "HOLD"


def test_scanner_supported_source():
    source = (ROOT / "backend/instrumentation.py").read_text()
    findings, events = scan(source)
    assert all(not rows for rows in findings.values())
    assert events[0]["event"] == "demo_requested"


@pytest.mark.parametrize("identity,status", [("uuid4()", "NO_GO"), ("some_alias", "UNKNOWN")])
def test_scanner_unstable_or_unknown_identity(identity, status):
    findings, _ = scan(f'sdk.track_event("demo_requested", identifier={identity})')
    assert findings["IDENTITY"][0]["status"] == status
    assert findings["IDENTITY"][0]["line"] == 1


def test_no_calls_and_dynamic_event_are_unknown():
    assert scan("pass")[0]["IDENTITY"][0]["status"] == "UNKNOWN"
    assert scan('sdk.track_event(name, identifier=lead["id"])')[0]["TELEMETRY"][0]["status"] == "UNKNOWN"


def test_patch_validation_rejects_unrelated_execution():
    source = 'sdk.track_event("demo_request", identifier=lead["id"])\n'
    corrected = source.replace('"demo_request"', '"demo_requested"')
    assert "+sdk.track_event" in checked_patch(source, corrected)
    with pytest.raises(ValueError):
        checked_patch(source, corrected + 'exec("danger")\n')


def test_preflight_metric_parity(mission):
    mission.flags.metric_event = "Demo_Requested"
    result = run(mission.flags)
    assert next(c for c in result["checks"] if c["station"] == "TELEMETRY")["status"] == "NO_GO"


def test_preflight_accepts_valid_staged_experiment_rollout(mission):
    mission.flags.exp["experiment_rollout"]["rollout_percentage"] = 52
    result = run(mission.flags)
    telemetry = next(c for c in result["checks"] if c["station"] == "TELEMETRY")
    assert telemetry["status"] == "GO"
    assert any("enrolls 52%" in item["message"] for item in telemetry["findings"])
