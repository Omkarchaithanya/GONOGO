from types import SimpleNamespace

import httpx
import pytest
from conftest import launched, lead_data

from backend.clients import FlagsmithClient, ServiceError
from backend.config import ROOT, Settings
from backend.instance import single_instance
from backend.service import Conflict


def test_env_example_is_loadable():
    settings = Settings(_env_file=ROOT / ".env.example")
    assert settings.flagsmith_experiment_id is None
    assert settings.flagsmith_project_id is None
    assert not settings.readiness()["agent"]


def test_global_disabled_switch_wins_over_identity_override():
    settings = Settings(_env_file=None, flagsmith_environment_key="test")
    client = FlagsmithClient(settings)
    global_flags = SimpleNamespace(get_flag=lambda name: SimpleNamespace(is_default=False, enabled=False))
    identity_flags = SimpleNamespace(
        get_flag=lambda name: SimpleNamespace(is_default=False, enabled=True, value="act")
    )
    client.sdk = SimpleNamespace(
        get_environment_flags=lambda: global_flags, get_identity_flags=lambda *_: identity_flags
    )
    assert client.policy({"id": "stable", "segment": "smb"}) == {"enabled": False, "mode": "act"}


def test_feature_state_resolves_numeric_feature_id_from_project_features():
    settings = Settings(
        _env_file=None,
        flagsmith_environment_key="test-environment",
        flagsmith_org_api_key="test-org-key",
        flagsmith_project_id=55582,
    )
    client = FlagsmithClient(settings)
    calls = []

    def request(method, path, payload=None):
        calls.append((method, path))
        if path.endswith("featurestates/"):
            return [
                {"id": 9, "feature": 42, "identity": None, "feature_segment": None},
                {"id": 10, "feature": 42, "identity": {"id": 3}, "feature_segment": None},
            ]
        if path == "projects/55582/features/":
            return [{"id": 42, "name": "vigil_enabled"}]
        raise AssertionError(f"Unexpected Flagsmith request: {method} {path}")

    client.request = request
    try:
        assert client.feature_state("vigil_enabled")["id"] == 9
        assert calls == [
            ("GET", "environments/test-environment/featurestates/"),
            ("GET", "projects/55582/features/"),
        ]
    finally:
        client.close()


def test_feature_state_keeps_nested_feature_response_compatible():
    settings = Settings(_env_file=None, flagsmith_environment_key="test-environment")
    client = FlagsmithClient(settings)
    client.request = lambda *_args, **_kwargs: [
        {
            "id": 9,
            "feature": {"id": 42, "name": "vigil_enabled"},
            "identity": None,
            "feature_segment": None,
        }
    ]
    try:
        assert client.feature_state("vigil_enabled")["id"] == 9
    finally:
        client.close()


def test_flagsmith_rejection_includes_sanitized_validation_detail():
    settings = Settings(
        _env_file=None,
        flagsmith_environment_key="private-environment-key",
        flagsmith_org_api_key="private-organisation-key",
    )
    client = FlagsmithClient(settings)
    client.http = httpx.Client(
        transport=httpx.MockTransport(
            lambda _: httpx.Response(
                400,
                json={
                    "feature_state_value": ["invalid value"],
                    "detail": "request referenced private-environment-key and private-organisation-key",
                },
            )
        )
    )
    try:
        with pytest.raises(ServiceError) as error:
            client.request("PATCH", "environments/private-environment-key/featurestates/9/", {})
        message = str(error.value)
        assert "HTTP 400" in message
        assert "feature_state_value: invalid value" in message
        assert "[redacted]" in message
        assert "private-environment-key" not in message
        assert "private-organisation-key" not in message
    finally:
        client.close()


def test_model_change_invalidates_proposal_and_running_baseline(mission):
    launched(mission)
    lead = mission.ingest(lead_data())
    proposal = mission.propose({"action": "deliver", "lead_id": lead["id"]})
    mission.settings.gemini_model = "changed-model"
    with pytest.raises(Conflict):
        mission.approve(proposal["id"], proposal["fingerprint"])
    assert mission.ingest(lead_data(idempotency_key="second-test-identity"))["status"] == "FAILED"


def test_single_instance_lock(tmp_path, monkeypatch):
    monkeypatch.setattr("backend.instance.ROOT", tmp_path)
    with single_instance():
        with pytest.raises(RuntimeError, match="already running"):
            with single_instance():
                pass
