from copy import deepcopy

import pytest

from backend.clients import ServiceError, UncertainWrite
from backend.config import Settings
from backend.db import Base, Store, now
from backend.service import Mission

_APP_ENV = (
    "FLAGSMITH_ENVIRONMENT_KEY", "FLAGSMITH_ORG_API_KEY", "FLAGSMITH_EXPERIMENT_ID",
    "FLAGSMITH_PROJECT_ID", "FLAGSMITH_API_URL", "GEMINI_API_KEY", "GEMINI_MODEL",
    "OPENAI_API_KEY", "OPENAI_MODEL", "LLM_PROVIDER", "DATABASE_URL",
    "MANUS_JWT_SECRET", "MANUS_PROJECT_ID", "MANUS_OAUTH_API_URL", "MANUS_OAUTH_PORTAL_URL",
)


@pytest.fixture(autouse=True)
def isolated_env(monkeypatch):
    """Tests never read real deployment credentials from the process environment."""
    for name in _APP_ENV:
        monkeypatch.delenv(name, raising=False)


class FakeFlags:
    """Provider double exclusively for tests; never imported by production code."""

    def __init__(self, settings):
        self.settings = settings
        self.mode = "assist"
        self.enabled = True
        self.fail = False
        self.uncertain = False
        self.calls = []
        self.exposures = []
        self.conversions = []
        self.raw = {"results": None}
        self.exp = {
            "id": 1,
            "status": "created",
            "feature": {
                "id": 7,
                "name": settings.experiment_flag,
                "type": "MULTIVARIATE",
                "multivariate_options": [{"id": 9, "key": "value_led"}],
            },
            "metrics": [{"metric": 2}],
            "experiment_rollout": {
                "rollout_percentage": 100,
                "feature_state_value": {"type": "string", "value": "control"},
                "multivariate_feature_state_values": [{"percentage_allocation": 50}],
            },
        }
        self.metric_event = "demo_requested"
        self.warehouse = True
        self.before_write = None

    def path(self, path):
        return path

    def experiment(self):
        if self.fail:
            raise ServiceError("Provider unavailable")
        return deepcopy(self.exp)

    def policy(self, lead=None):
        if self.fail:
            raise ServiceError("Provider unavailable")
        mode = "assist" if lead and lead["segment"] == "enterprise" and self.mode == "act" else self.mode
        return {"mode": mode, "enabled": self.enabled}

    def assignment(self, lead):
        if self.fail:
            raise ServiceError("Provider unavailable")
        return {
            "variant": "value_led",
            "variant_key": "value_led",
            "experiment_id": 1 if self.exp["status"] == "running" else None,
        }

    def feature_state(self, name):
        ident = {
            self.settings.autonomy_flag: 10,
            self.settings.enabled_flag: 11,
            self.settings.experiment_flag: 12,
        }[name]
        return {
            "id": ident,
            "enabled": self.enabled if ident == 11 else True,
            "feature_state_value": self.mode if ident == 10 else "control",
            "multivariate_feature_state_values": [],
        }

    def state_operation(self, name, values):
        state = self.feature_state(name)
        return {"method": "PATCH", "path": f"featurestates/{state['id']}/", "body": values, "before": state}

    def request(self, method, path, payload=None):
        if self.fail:
            raise ServiceError("Provider unavailable")
        self.calls.append((method, path, payload))
        if method == "GET":
            if "warehouse-connections" in path:
                return [{"status": "connected"}] if self.warehouse else []
            if "experiment-metrics" in path:
                return {
                    "definition": {"event": self.metric_event},
                    "aggregation": "occurrence",
                    "direction": "up",
                }
            if "results/" in path:
                return deepcopy(self.raw)
            if "featurestates/" in path:
                name = self.settings.autonomy_flag if "/10/" in path else self.settings.enabled_flag
                return self.feature_state(name)
        if self.before_write:
            hook, self.before_write = self.before_write, None
            hook()
        if path.endswith("/start/"):
            self.exp["status"] = "running"
        if path.endswith("/complete/"):
            self.exp["status"] = "completed"
        if method == "PATCH":
            if "/10/" in path:
                self.mode = payload.get("feature_state_value", self.mode)
            elif "/11/" in path:
                self.enabled = payload["enabled"]
        if self.uncertain and method != "GET":
            raise UncertainWrite("Network timeout")
        return {}

    def exposure(self, lead):
        self.exposures.append((lead["id"], lead["variant_key"]))

    def conversion(self, lead):
        self.conversions.append(lead["id"])

    def close(self):
        pass


class FakeAgent:
    def __init__(self):
        self.fail = False
        self.calls = []

    def draft(self, lead, variant):
        self.calls.append({"lead": lead, "variant": variant})
        if self.fail:
            raise RuntimeError("private provider detail")
        return {
            "reply": "A supported reply",
            "fact_ids": ["trial", "demo"],
            "action": "reply",
            "escalation_reason": "",
        }

    def patch(self, source, finding):
        return source.replace('"demo_request"', '"demo_requested"')


@pytest.fixture
def mission(tmp_path):
    settings = Settings(
        _env_file=None,
        database_url=f"sqlite:///{tmp_path / 'test.db'}",
        flagsmith_environment_key="test-env",
        flagsmith_org_api_key="test-key",
        flagsmith_experiment_id=1,
        manus_jwt_secret="",
        manus_project_id="",
        manus_oauth_api_url="",
        manus_oauth_portal_url="",
    )
    store = Store(settings.database_url)
    Base.metadata.create_all(store.engine)
    instance = Mission(store, settings, FakeFlags(settings), FakeAgent())
    yield instance
    store.engine.dispose()


def lead_data(**overrides):
    return {
        "name": "Alex",
        "company": "Example",
        "segment": "smb",
        "message": "Tell me about your trial",
        "idempotency_key": "unique-test-identity",
        **overrides,
    }


def launched(mission):
    proposal = mission.propose({"action": "launch"})
    result = mission.approve(proposal["id"], proposal["fingerprint"])
    assert result["status"] == "EXECUTED", result
    return mission


def evidence(low=-0.1, high=0.3, chance=0.75):
    return {
        "results": {
            "as_of": now(),
            "last_error_at": None,
            "payload": {
                "srm_p_value": 0.5,
                "metrics": [
                    {
                        "metric_id": 2,
                        "variants": {
                            "control": {"n": 100, "sum": 10, "sum_squares": 10},
                            "value_led": {"n": 100, "sum": 20, "sum_squares": 20},
                        },
                        "inference": {
                            "value_led": {
                                "ci_low": low,
                                "ci_high": high,
                                "chance_to_win": chance,
                                "lift": 0.1,
                            }
                        },
                    }
                ],
            },
        }
    }
