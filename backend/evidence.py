import math
from datetime import datetime, timezone


def evaluate(raw, expected_metric_id=None):
    """Parse the documented Flagsmith result payload; never synthesize statistics."""
    result = {"verdict": "HOLD", "reason": "No computed results yet.", "metrics": None}
    try:
        envelope = raw["results"]
        if not envelope or not envelope.get("as_of"):
            return result
        age = (
            datetime.now(timezone.utc) - datetime.fromisoformat(envelope["as_of"].replace("Z", "+00:00"))
        ).total_seconds()
        if age > 900 or age < -60 or envelope.get("last_error_at"):
            return {**result, "reason": "Evidence is stale or the last computation failed."}
        payload = envelope["payload"]
        srm = payload["srm_p_value"]
        if srm is None:
            return {**result, "reason": "Assignment health has not been computed."}
        if not math.isfinite(srm) or not 0 <= srm <= 1:
            raise ValueError("Invalid SRM value")
        if srm < 0.001:
            return {
                **result,
                "verdict": "STOP_RECOMMENDED",
                "reason": "Sample ratio mismatch; investigate assignment.",
            }
        if len(payload["metrics"]) != 1:
            raise ValueError("Unsupported metric count")
        metric = payload["metrics"][0]
        if expected_metric_id is None or metric["metric_id"] != expected_metric_id:
            raise ValueError("Metric identity not verified")
        variants = metric["variants"]
        if set(variants) != {"control", "value_led"}:
            raise ValueError("Unexpected variants")
        if any(
            type(v["n"]) is not int or v["n"] < 0 or not math.isfinite(v["sum"]) for v in variants.values()
        ):
            raise ValueError("Invalid sample counts")
        if any(v["n"] < 50 or v["sum"] < 5 for v in variants.values()):
            return {
                **result,
                "reason": "Collecting data: need at least 50 identities and 5 conversions per arm.",
            }
        if any(not 0 <= v["sum"] <= v["n"] for v in variants.values()):
            raise ValueError("Invalid occurrence counts")
        inf = metric["inference"]["value_led"]
        if inf is None:
            return {**result, "reason": "Flagsmith has not computed treatment inference."}
        low, high, chance, lift = (inf[k] for k in ("ci_low", "ci_high", "chance_to_win", "lift"))
        if not all(math.isfinite(v) for v in (low, high, chance, lift)) or low > high or not 0 <= chance <= 1:
            raise ValueError("Invalid inference")
        result["metrics"] = {
            "ci_lower": low * 100,
            "ci_upper": high * 100,
            "lift_pct": lift * 100,
            "win_probability": chance,
            "control_exposures": variants["control"]["n"],
            "variant_exposures": variants["value_led"]["n"],
            "as_of": envelope["as_of"],
        }
        if high < 0:
            return {
                **result,
                "verdict": "STOP_RECOMMENDED",
                "reason": "Treatment has a negative credible interval.",
            }
        if low > 0 and chance >= 0.95:
            return {
                **result,
                "verdict": "ROLLOUT_CANDIDATE",
                "reason": "Positive interval; human rollout review required.",
            }
        return {**result, "reason": "Evidence is inconclusive; keep collecting outcomes."}
    except (TypeError, KeyError, ValueError, IndexError):
        return {**result, "reason": "Unsupported or incomplete result schema; no rollout permitted."}
