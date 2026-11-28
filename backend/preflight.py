import ast
import difflib
import importlib.metadata
import math

from backend.agent import POLICY_VERSION
from backend.clients import items
from backend.config import ROOT
from backend.db import digest, now


def source_fingerprint():
    return digest(
        {
            name: (ROOT / "backend" / name).read_text(encoding="utf-8")
            for name in ("instrumentation.py", "agent.py", "clients.py", "service.py", "facts.json")
        }
    )


def scan(source, filename="backend/instrumentation.py"):
    """Recognize only explicit SDK calls and a shared persisted lead identity."""
    findings = {"IDENTITY": [], "TELEMETRY": []}
    try:
        tree = ast.parse(source)
    except SyntaxError as exc:
        findings["TELEMETRY"].append(
            {"message": "Invalid Python syntax.", "file": filename, "line": exc.lineno, "status": "NO_GO"}
        )
        return findings, []
    events = []
    calls = [
        n
        for n in ast.walk(tree)
        if isinstance(n, ast.Call)
        and isinstance(n.func, ast.Attribute)
        and n.func.attr in {"track_event", "track_exposure_event", "get_experiment_flag"}
    ]
    if not calls:
        findings["IDENTITY"].append({"message": "No supported SDK calls found.", "status": "UNKNOWN"})
    for call in calls:
        evidence = {"file": filename, "line": call.lineno}
        identity = next((k.value for k in call.keywords if k.arg == "identifier"), None)
        if identity is None or ast.dump(identity) != ast.dump(ast.parse('lead["id"]', mode="eval").body):
            text = ast.unparse(identity) if identity else "missing"
            unstable = any(s in text for s in ("uuid", "random"))
            findings["IDENTITY"].append(
                {
                    **evidence,
                    "status": "NO_GO" if unstable else "UNKNOWN",
                    "message": f"Unverified identity source: {text}. Use persisted lead ID.",
                }
            )
        if call.func.attr == "get_experiment_flag":
            findings["TELEMETRY"].append(
                {
                    **evidence,
                    "status": "UNKNOWN",
                    "message": "Implicit exposure call requires manual timing review.",
                }
            )
        if call.func.attr == "track_event":
            event = (
                call.args[0]
                if call.args
                else next((k.value for k in call.keywords if k.arg == "event"), None)
            )
            if not isinstance(event, ast.Constant) or not isinstance(event.value, str):
                findings["TELEMETRY"].append(
                    {**evidence, "status": "UNKNOWN", "message": "Dynamic event name cannot be verified."}
                )
            else:
                events.append({"event": event.value, **evidence})
    methods = [call.func.attr for call in calls]
    if methods.count("track_exposure_event") != 1 or methods.count("track_event") != 1:
        findings["TELEMETRY"].append(
            {
                "status": "UNKNOWN",
                "message": "Expected one explicit buyer exposure and one conversion call; missing or extra calls need review.",
            }
        )
    return findings, events


def checked_patch(source, corrected):
    ast.parse(corrected)
    before = ast.parse(source)
    after = ast.parse(corrected)

    # Accept only literal event-name changes; no new executable behavior.
    def normalize(tree):
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr == "track_event"
            ):
                if node.args and isinstance(node.args[0], ast.Constant):
                    node.args[0].value = "EVENT"
        return ast.dump(tree)

    if normalize(before) != normalize(after):
        raise ValueError("Suggested patch changes more than an event literal; rejected.")
    return "".join(
        difflib.unified_diff(
            source.splitlines(keepends=True),
            corrected.splitlines(keepends=True),
            fromfile="a/backend/instrumentation.py",
            tofile="b/backend/instrumentation.py",
        )
    )


def run(client, agent=None):
    source = (ROOT / "backend/instrumentation.py").read_text(encoding="utf-8")
    findings, events = scan(source)
    findings.update({"POLICY": [], "DATA_READINESS": []})
    experiment = None
    try:
        experiment = client.experiment()
        feature = experiment["feature"]
        options = feature.get("multivariate_options", [])
        if feature.get("name") != client.settings.experiment_flag:
            raise ValueError("Configured experiment does not target the reply-style flag.")
        if feature.get("type") != "MULTIVARIATE" and str(feature.get("type")).lower() != "multivariate":
            raise ValueError("Experiment flag must be multivariate.")
        if len(options) != 1 or options[0].get("key") != "value_led":
            raise ValueError("MVP requires exactly one keyed treatment: value_led.")
        if not experiment.get("metrics") or len(experiment["metrics"]) != 1:
            raise ValueError("MVP requires exactly one occurrence metric.")
        metric_id = experiment["metrics"][0]["metric"]
        metric = client.request("GET", client.path(f"experiment-metrics/{metric_id}/"))
        expected = metric["definition"]["event"]
        if (
            expected != "demo_requested"
            or metric.get("aggregation") != "occurrence"
            or metric.get("direction") != "up"
        ):
            raise ValueError("Metric must be occurrence / up / demo_requested.")
        if not events:
            findings["TELEMETRY"].append(
                {"status": "UNKNOWN", "message": "No literal conversion event found."}
            )
        for event in events:
            if event["event"] != expected:
                finding = {
                    **event,
                    "status": "NO_GO",
                    "message": f"Code sends {event['event']!r}; Flagsmith expects {expected!r}.",
                }
                if agent:
                    try:
                        finding["suggested_patch"] = checked_patch(
                            source, agent.patch(source, finding["message"])
                        )
                    except Exception:
                        finding["patch_error"] = (
                            "Patch unavailable or failed validation. Correct the literal manually."
                        )
                findings["TELEMETRY"].append(finding)
        rollout = experiment.get("experiment_rollout") or {}
        allocations = rollout.get("multivariate_feature_state_values", [])
        if rollout.get("feature_state_value") != {"type": "string", "value": "control"}:
            raise ValueError("Experiment control must be the string value control.")
        percentage = rollout.get("rollout_percentage")
        if (
            isinstance(percentage, bool)
            or not isinstance(percentage, (int, float))
            or not math.isfinite(percentage)
            or not 0 < percentage <= 100
        ):
            raise ValueError("Experiment enrollment must be greater than 0% and at most 100%.")
        findings["TELEMETRY"].append(
            {
                "message": (
                    f"Experiment enrolls {percentage:g}% of eligible identities; "
                    "staged rollout is valid."
                    if percentage < 100
                    else "Experiment enrolls all eligible identities."
                )
            }
        )
        if len(allocations) != 1 or allocations[0].get("percentage_allocation") != 50:
            actual = [a.get("percentage_allocation") for a in allocations]
            raise ValueError(
                f"Treatment allocation is {actual}; GoNoGo requires one 50% value_led treatment."
            )
    except Exception as exc:
        findings["TELEMETRY"].append({"status": "NO_GO", "message": safe_error(exc)})
    try:
        policy = client.policy()
        findings["POLICY"].append(
            {"message": f"Live policy: {policy['mode']}; delivery enabled: {policy['enabled']}."}
        )
        findings["POLICY"].append(
            {"message": "Local stop, exact-content approval, and enterprise assist ceiling enforced."}
        )
    except Exception as exc:
        findings["POLICY"].append({"status": "NO_GO", "message": safe_error(exc)})
    try:
        warehouses = items(client.request("GET", client.path("warehouse-connections/")))
        if not any(w.get("status") == "connected" for w in warehouses):
            pending = [w.get("status") for w in warehouses if w.get("status")]
            if pending:
                raise ValueError(
                    f"Warehouse status is {', '.join(pending)}; wait for connected before launch."
                )
            raise ValueError("No warehouse configured. Connect one in Flagsmith before launch.")
        findings["DATA_READINESS"].append(
            {"message": "Warehouse connected. Zero prelaunch exposures are allowed."}
        )
    except Exception as exc:
        findings["DATA_READINESS"].append({"status": "NO_GO", "message": safe_error(exc)})
    checks = []
    for station, rows in findings.items():
        states = {r.get("status", "GO") for r in rows}
        status = next((s for s in ("NO_GO", "UNKNOWN", "HOLD") if s in states), "GO")
        checks.append(
            {
                "station": station,
                "status": status,
                "checked_at": now(),
                "findings": rows or [{"message": "Supported instrumentation checks passed."}],
            }
        )
    return {
        "checks": checks,
        "experiment": experiment,
        "source_fingerprint": source_fingerprint(),
        "policy_version": POLICY_VERSION,
        "sdk_version": importlib.metadata.version("flagsmith"),
    }


def safe_error(exc):
    # HTTP/SDK exception strings can contain URLs with environment credentials.
    from backend.clients import ServiceError

    if isinstance(exc, (ServiceError, ValueError)):
        return str(exc)[:500]
    return f"{type(exc).__name__}: service check failed; inspect configuration and connectivity."
