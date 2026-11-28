"""Scripted sandbox traffic for the Vigil reply-style experiment.

Toggle Wars explicitly allows simulated users and traffic. This script sends
*clearly labelled* synthetic visits through the exact SDK calls GoNoGo uses:

  1. get_identity_flags(identity)   -> Flagsmith assigns control / value_led
  2. track_exposure_event(...)       -> only for identities enrolled in the experiment
  3. track_event("demo_requested")   -> with a configurable per-variant probability

Identities are stable and prefixed (default ``sim-<run>-<n>``) so the traffic is
auditable in Flagsmith and never mixed up with GoNoGo's real sandbox leads. Nothing
is written to the GoNoGo database.

Usage (reads FLAGSMITH_ENVIRONMENT_KEY / EXPERIMENT_FLAG from the environment or .env):

    uv run python scripts/simulate_traffic.py --visitors 20 --dry-run
    uv run python scripts/simulate_traffic.py --visitors 1200 --control-rate 0.08 --treatment-rate 0.16

The conversion rates are inputs you choose, so say so in the demo: this exercises
the experiment pipeline and GoNoGo's evidence gate; it is not evidence about real buyers.
"""

import argparse
import random
import sys
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from flagsmith import Flagsmith  # noqa: E402
from flagsmith.models import DefaultFlag  # noqa: E402

from backend.config import Settings  # noqa: E402

CONVERSION_EVENT = "demo_requested"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--visitors", type=int, default=20)
    parser.add_argument("--control-rate", type=float, default=0.08)
    parser.add_argument("--treatment-rate", type=float, default=0.16)
    parser.add_argument("--run-id", default=uuid.uuid4().hex[:6], help="identity prefix for this batch")
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--seed", type=int, default=None)
    parser.add_argument("--dry-run", action="store_true", help="evaluate flags only; send no events")
    args = parser.parse_args()
    if args.visitors > 5000:
        parser.error("Keep batches at or below 5000 visitors to protect your Flagsmith API quota.")

    settings = Settings()
    key = settings.flagsmith_environment_key.get_secret_value()
    if not key:
        sys.exit("FLAGSMITH_ENVIRONMENT_KEY is not set.")
    rng = random.Random(args.seed)
    sdk = Flagsmith(
        environment_key=key,
        enable_local_evaluation=False,
        enable_events=not args.dry_run,
        default_flag_handler=lambda _: DefaultFlag(enabled=False, value=None),
        request_timeout_seconds=8,
    )
    rates = {"control": args.control_rate, "value_led": args.treatment_rate}
    tally = {v: {"enrolled": 0, "converted": 0} for v in rates}
    tally["not_enrolled"] = {"enrolled": 0, "converted": 0}
    errors = 0

    def visit(n):
        identity = f"sim-{args.run_id}-{n:05d}"
        segment = "enterprise" if rng.random() < 0.2 else "smb"
        flag = sdk.get_identity_flags(identity, {"segment": segment, "simulated": True}).get_flag(
            settings.experiment_flag
        )
        experiment = getattr(flag, "experiment", None)
        if not (experiment and experiment.in_experiment) or flag.value not in rates:
            return "not_enrolled", False
        variant = flag.value
        converted = rng.random() < rates[variant]
        if not args.dry_run:
            sdk.track_exposure_event(
                feature_name=settings.experiment_flag,
                identifier=identity,
                value=flag.variant,
                metadata={"experiment_id": experiment.id, "simulated": True},
            )
            if converted:
                sdk.track_event(CONVERSION_EVENT, identifier=identity)
        return variant, converted

    started = time.time()
    with ThreadPoolExecutor(max_workers=max(1, min(args.workers, 12))) as pool:
        for i, result in enumerate(pool.map(lambda n: _safe(visit, n), range(args.visitors)), 1):
            if result is None:
                errors += 1
            else:
                bucket, converted = result
                tally[bucket]["enrolled"] += 1
                tally[bucket]["converted"] += int(converted)
            if i % 100 == 0:
                if not args.dry_run:
                    sdk.flush_events()
                print(f"  {i}/{args.visitors} visits · {errors} errors", flush=True)
    if not args.dry_run:
        sdk.flush_events()
    sdk.close(timeout_seconds=5)

    print(f"\nRun sim-{args.run_id} · {args.visitors} visitors · {time.time() - started:.0f}s · dry_run={args.dry_run}")
    for bucket, row in tally.items():
        rate = row["converted"] / row["enrolled"] if row["enrolled"] else 0
        print(f"  {bucket:13} {row['enrolled']:5} visitors  {row['converted']:4} {CONVERSION_EVENT}  ({rate:.1%})")
    print(f"  errors        {errors}")


def _safe(fn, n):
    try:
        return fn(n)
    except Exception as exc:  # keep the batch going; report a count instead of crashing
        print(f"  visit {n} failed: {type(exc).__name__}", file=sys.stderr)
        return None


if __name__ == "__main__":
    main()
