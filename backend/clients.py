import json
import re
from urllib.parse import quote

import httpx
from flagsmith import EventProcessorConfig, Flagsmith
from flagsmith.models import DefaultFlag
from urllib3 import Retry

from backend import instrumentation


class ServiceError(RuntimeError):
    pass


class UncertainWrite(ServiceError):
    pass


def _error_text(value, prefix=""):
    """Extract concise validation messages without echoing whole API payloads."""
    if isinstance(value, str):
        text = value.strip()
        return [f"{prefix}: {text}" if prefix else text] if text else []
    if isinstance(value, list):
        output = []
        for item in value[:4]:
            output.extend(_error_text(item, prefix))
        return output
    if isinstance(value, dict):
        output = []
        for key, item in list(value.items())[:6]:
            name = f"{prefix}.{key}" if prefix else str(key)
            output.extend(_error_text(item, name))
        return output
    return []


def items(value):
    if isinstance(value, list):
        return value
    if isinstance(value, dict) and isinstance(value.get("results"), list):
        if value.get("next"):
            raise ServiceError("Paginated response exceeds MVP limit; narrow the sandbox environment.")
        return value["results"]
    raise ServiceError("Unsupported Flagsmith list response; operation blocked.")


# Environment feature states on Feature Versioning v2 environments are addressed
# by a marker ID; the client routes them to the versioning-aware endpoint.
_V2_STATE_PATH = re.compile(r"environments/[^/]+/featurestates/v2:(\d+)/")


def _typed_value(value):
    """Encode a raw feature value for the versioning-aware update endpoint."""
    if value is None:
        return None
    if isinstance(value, bool):
        return {"type": "boolean", "value": "true" if value else "false"}
    if isinstance(value, int):
        return {"type": "integer", "value": str(value)}
    return {"type": "string", "value": str(value)}


def _raw_value(value):
    """Decode a typed feature value into the legacy feature-state form."""
    if not isinstance(value, dict):
        return None
    kind, text = value.get("type"), value.get("value")
    if kind == "boolean":
        return str(text).lower() == "true"
    if kind == "integer":
        try:
            return int(text)
        except (TypeError, ValueError):
            raise ServiceError("Flagsmith returned an invalid integer value; operation blocked.") from None
    return text


class FlagsmithClient:
    def __init__(self, settings):
        self.settings = settings
        self.sdk = None
        self._versioned = None
        self.http = httpx.Client(
            timeout=httpx.Timeout(12, connect=4),
            follow_redirects=False,
        )

    def runtime(self):
        if not self.settings.flagsmith_environment_key.get_secret_value():
            raise ServiceError("Flagsmith is not configured. Add the environment key to .env.")
        if self.sdk is None:
            self.sdk = Flagsmith(
                environment_key=self.settings.flagsmith_environment_key.get_secret_value(),
                enable_local_evaluation=False,
                enable_events=True,
                event_processor_config=EventProcessorConfig(max_buffer_items=1000, flush_interval_seconds=1),
                default_flag_handler=lambda _: DefaultFlag(enabled=False, value=None),
                request_timeout_seconds=5,
                retries=Retry(total=0),
            )
        return self.sdk

    def path(self, suffix):
        key = self.settings.flagsmith_environment_key.get_secret_value()
        if not key:
            raise ServiceError("Missing Flagsmith environment key.")
        return f"environments/{quote(key, safe='')}/{suffix}"

    def request(self, method, path, payload=None):
        match = _V2_STATE_PATH.fullmatch(path)
        if match:
            return self._v2_state_request(method, int(match[1]), payload)
        return self._send(method, self.settings.flagsmith_api_url.rstrip("/") + "/" + path, payload)

    def _send(self, method, url, payload=None):
        key = self.settings.flagsmith_org_api_key.get_secret_value()
        if not key:
            raise ServiceError("Missing Flagsmith organisation API key.")
        try:
            response = self.http.request(
                method,
                url,
                headers={"Authorization": f"Api-Key {key}"},
                json=payload,
            )
        except httpx.TransportError:
            cls = ServiceError if method == "GET" else UncertainWrite
            raise cls("Flagsmith request did not complete. Check connection and remote state.") from None
        if response.status_code >= 500 and method != "GET":
            raise UncertainWrite("Flagsmith server error; remote mutation outcome is uncertain.")
        if not response.is_success:
            try:
                payload = response.json()
            except (ValueError, json.JSONDecodeError):
                payload = None
            messages = _error_text(payload)
            detail = "; ".join(messages[:3])
            environment_key = self.settings.flagsmith_environment_key.get_secret_value()
            organisation_key = self.settings.flagsmith_org_api_key.get_secret_value()
            for secret in (environment_key, quote(environment_key, safe=""), organisation_key):
                if secret:
                    detail = detail.replace(secret, "[redacted]")
            detail = re.sub(r"(?i)(api-key|bearer)\s+[^\s,;]+", r"\1 [redacted]", detail)
            detail = " ".join(detail.split())[:320]
            suffix = f": {detail}" if detail else ". No validation detail was returned."
            raise ServiceError(
                f"Flagsmith returned HTTP {response.status_code} for {method} request{suffix}"
            )
        return response.json() if response.content else {}

    def _future_url(self, feature_id):
        base = self.settings.flagsmith_api_url.rstrip("/")
        if not base.endswith("/v1"):
            raise ServiceError("Flagsmith API URL must end in /v1 for versioned feature updates.")
        key = quote(self.settings.flagsmith_environment_key.get_secret_value(), safe="")
        return f"{base[: -len('/v1')]}/__future__/environments/{key}/features/{feature_id}/"

    def versioned(self):
        """Whether the environment uses Feature Versioning v2. Cached once known."""
        if self._versioned is None:
            environment = self.request("GET", self.path(""))
            flag = environment.get("use_v2_feature_versioning") if isinstance(environment, dict) else None
            if not isinstance(flag, bool):
                raise ServiceError("Could not determine Flagsmith feature versioning; operation blocked.")
            self._versioned = flag
        return self._versioned

    @staticmethod
    def _translate(feature_id, response):
        default = response.get("environment_default") if isinstance(response, dict) else None
        if not isinstance(default, dict) or not isinstance(default.get("enabled"), bool):
            raise ServiceError("Flagsmith returned an unexpected versioned feature state; operation blocked.")
        return {
            "id": f"v2:{feature_id}",
            "feature": feature_id,
            "enabled": default["enabled"],
            "feature_state_value": _raw_value(default.get("value")),
            "multivariate_feature_state_values": [
                {"multivariate_feature_option": v.get("id"), "percentage_allocation": v.get("weight")}
                for v in default.get("variants") or []
                if isinstance(v, dict)
            ],
        }

    def _v2_state_request(self, method, feature_id, payload=None):
        url = self._future_url(feature_id)
        if method == "GET":
            return self._translate(feature_id, self._send("GET", url))
        if method != "PATCH":
            raise ServiceError(f"Unsupported versioned feature state method {method}.")
        body = dict(payload or {})
        default = {}
        if "enabled" in body:
            default["enabled"] = bool(body.pop("enabled"))
        if "feature_state_value" in body:
            default["value"] = _typed_value(body.pop("feature_state_value"))
        if "multivariate_feature_state_values" in body:
            default["variants"] = [
                {"id": v["multivariate_feature_option"], "weight": v["percentage_allocation"]}
                for v in body.pop("multivariate_feature_state_values")
            ]
        if body:
            raise ServiceError("Unsupported versioned feature state fields; write blocked.")
        return self._send("PATCH", url, {"environment_default": default})

    def experiment(self):
        ident = self.settings.flagsmith_experiment_id
        if not ident:
            raise ServiceError("Set FLAGSMITH_EXPERIMENT_ID to a configured draft experiment.")
        return self.request("GET", self.path(f"experiments/{ident}/"))

    def policy(self, lead=None):
        sdk = self.runtime()
        # A global disable always wins over an identity/segment override.
        global_enabled = sdk.get_environment_flags().get_flag(self.settings.enabled_flag)
        if global_enabled.is_default:
            raise ServiceError("Global delivery switch unavailable; delivery is blocked.")
        flags = (
            sdk.get_identity_flags(lead["id"], {"segment": lead["segment"]})
            if lead
            else sdk.get_environment_flags()
        )
        enabled = flags.get_flag(self.settings.enabled_flag)
        autonomy = flags.get_flag(self.settings.autonomy_flag)
        if enabled.is_default or autonomy.is_default or not autonomy.enabled:
            raise ServiceError("Policy flags unavailable; delivery is blocked.")
        mode = autonomy.value
        if mode not in {"observe", "assist", "act"}:
            raise ServiceError("Unknown autonomy mode; delivery is blocked.")
        if lead and lead["segment"] == "enterprise" and mode == "act":
            mode = "assist"
        return {"enabled": global_enabled.enabled and enabled.enabled, "mode": mode}

    def assignment(self, lead):
        # Ordinary evaluation does not emit an experiment exposure.
        flag = (
            self.runtime()
            .get_identity_flags(lead["id"], {"segment": lead["segment"]})
            .get_flag(self.settings.experiment_flag)
        )
        if flag.is_default or not flag.enabled or flag.value not in {"control", "value_led"}:
            raise ServiceError("Reply-style flag must be enabled with control or value_led values.")
        experiment = getattr(flag, "experiment", None)
        enrolled = bool(experiment and experiment.in_experiment)
        return {
            "variant": flag.value,
            "variant_key": flag.variant,
            "experiment_id": experiment.id if enrolled else None,
        }

    def feature_state(self, name):
        if self.versioned():
            project_id = self.settings.flagsmith_project_id
            if not project_id:
                raise ServiceError("Set FLAGSMITH_PROJECT_ID to resolve versioned features.")
            features = items(self.request("GET", f"projects/{project_id}/features/"))
            ids = [f.get("id") for f in features if isinstance(f, dict) and f.get("name") == name]
            if len(ids) != 1 or type(ids[0]) is not int:
                raise ServiceError(f"Expected one Flagsmith feature named {name}.")
            return self.request("GET", self.path(f"featurestates/v2:{ids[0]}/"))
        values = items(self.request("GET", self.path("featurestates/")))
        feature_names = {}
        if any(
            isinstance(state, dict) and type(state.get("feature")) in (int, str)
            for state in values
        ):
            project_id = self.settings.flagsmith_project_id
            if not project_id:
                raise ServiceError("Set FLAGSMITH_PROJECT_ID to resolve feature state IDs.")
            features = items(self.request("GET", f"projects/{project_id}/features/"))
            feature_names = {
                str(feature["id"]): feature["name"]
                for feature in features
                if isinstance(feature, dict)
                and feature.get("id") is not None
                and isinstance(feature.get("name"), str)
            }

        matches = [
            v
            for v in values
            if isinstance(v, dict)
            and self._feature_name(v.get("feature"), feature_names) == name
            and not v.get("identity")
            and not v.get("feature_segment")
        ]
        if len(matches) != 1:
            raise ServiceError(f"Expected one environment feature state for {name}.")
        return matches[0]

    @staticmethod
    def _feature_name(feature, names_by_id):
        if isinstance(feature, dict):
            return feature.get("name")
        if type(feature) in (int, str):
            return names_by_id.get(str(feature))
        return None

    def state_operation(self, name, values):
        state = self.feature_state(name)
        return {
            "method": "PATCH",
            "path": f"featurestates/{state['id']}/",
            "body": values,
            "before": {
                k: state.get(k)
                for k in ("id", "enabled", "feature_state_value", "multivariate_feature_state_values")
            },
        }

    def exposure(self, lead):
        instrumentation.buyer_exposure(self.runtime(), lead, self.settings.experiment_flag)

    def conversion(self, lead):
        instrumentation.buyer_conversion(self.runtime(), lead)

    def close(self):
        if self.sdk:
            self.sdk.close(timeout_seconds=3)
        self.http.close()
