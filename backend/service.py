import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from backend.agent import POLICY_VERSION, eligibility, grounded_reply
from backend.clients import ServiceError, UncertainWrite, items
from backend.db import digest, now, uid
from backend.evidence import evaluate
from backend.preflight import run, safe_error, source_fingerprint

_STATE_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="state-policy")


class Conflict(RuntimeError):
    pass


class Mission:
    def __init__(self, store, settings, flags, agent):
        self.store, self.settings, self.flags, self.agent = store, settings, flags, agent
        self.actions = threading.RLock()
        self.delivery = threading.RLock()
        preference = store.get("agent_preference")
        if preference and preference.get("provider") in {"gemini", "openai"}:
            settings.llm_provider = preference["provider"]
        if not store.get("control"):
            store.put(
                "control",
                "control",
                {"blocked": False, "reason": "", "remote_stop_confirmed": False, "revision": 0},
            )
        for proposal in store.list("proposal"):
            if proposal["status"] == "EXECUTING":
                proposal.update(
                    status="UNCERTAIN", error="Process restarted during execution; reconcile remote state."
                )
                store.put("proposal", proposal["id"], proposal)
        for lead in store.list("lead"):
            if lead["status"] == "DRAFTING":
                lead.update(status="FAILED", error="Draft interrupted. Retry explicitly.")
                store.put("lead", lead["id"], lead)
            for field in ("exposure_status", "conversion_status"):
                if lead.get(field) == "SUBMITTING":
                    lead[field] = "UNCERTAIN"
                    store.put("lead", lead["id"], lead)

    def lead(self, key):
        value = self.store.get(key)
        if not value or "message" not in value:
            raise Conflict("Lead not found.")
        return value

    def policy(self, lead=None):
        try:
            return self.flags.policy(lead)
        except Exception as exc:
            return {"enabled": False, "mode": "observe", "error": safe_error(exc)}

    def state(self):
        experiment_id = self.settings.flagsmith_experiment_id
        baseline_key = f"baseline:{experiment_id}" if experiment_id else None
        keys = {"preflight", "connection_check", "control"} | ({baseline_key} if baseline_key else set())
        # The live Flagsmith policy read and the database snapshot are
        # independent network round-trips; overlapping them roughly halves
        # dashboard latency against a remote database.
        policy_future = _STATE_POOL.submit(self.policy)
        by_kind, by_key, events = self.store.snapshot(("lead", "proposal", "snapshot"), keys)
        policy = policy_future.result()
        preflight = by_key.get("preflight") or {}
        connection = by_key.get("connection_check") or {}
        experiment_check = next(
            (check for check in connection.get("checks", []) if check.get("name") == "Experiment"),
            {},
        )
        return {
            "leads": by_kind["lead"],
            "proposals": by_kind["proposal"],
            "checks": preflight.get("checks", []),
            "snapshots": by_kind["snapshot"][:20],
            "events": events,
            "control": by_key.get("control"),
            "config": {
                "experiment_id": experiment_id,
                "experiment_status": experiment_check.get("value", {}).get("status"),
                "experiment_checked_at": connection.get("checked_at"),
                "baseline_ready": bool(baseline_key and by_key.get(baseline_key)),
                "environment": "Configured sandbox"
                if self.settings.readiness()["flagsmith"]
                else "Not configured",
                "model": self.settings.agent_model,
                "provider": self.settings.llm_provider,
            },
            "policy": policy,
        }

    def connections(self):
        return {
            "services": self.settings.readiness(),
            **self.settings.agent_identity(),
            "models": {"gemini": self.settings.gemini_model, "openai": self.settings.openai_model},
            "flagsmith": {
                "experiment_id": self.settings.flagsmith_experiment_id,
                "project_id": self.settings.flagsmith_project_id,
                "dashboard_url": "https://app.flagsmith.com/",
                "flags": [
                    {"name": self.settings.enabled_flag, "role": "Global delivery switch"},
                    {"name": self.settings.autonomy_flag, "role": "Observe / assist / act"},
                    {"name": self.settings.experiment_flag, "role": "Direct / value-led reply"},
                ],
                "last_check": self.store.get("connection_check"),
            },
            "agent": {"last_test": self.store.get("agent_test")},
        }

    def check_flagsmith(self):
        checks = []
        for name, callback in (
            ("Runtime policy", self.flags.policy),
            (
                "Warehouse",
                lambda: items(self.flags.request("GET", self.flags.path("warehouse-connections/"))),
            ),
            ("Experiment", self.flags.experiment),
        ):
            try:
                value = callback()
                if name == "Warehouse":
                    connected = any(w.get("status") == "connected" for w in value)
                    checks.append(
                        {
                            "name": name,
                            "status": "CONNECTED" if connected else "NOT_READY",
                            "detail": "Warehouse connected."
                            if connected
                            else "Warehouse is pending connection; wait for connected before launch."
                            if any(w.get("status") == "pending_connection" for w in value)
                            else "Connect a warehouse in Flagsmith.",
                        }
                    )
                elif name == "Runtime policy":
                    checks.append(
                        {
                            "name": name,
                            "status": "CONNECTED",
                            "detail": f"Autonomy: {value['mode']}; delivery enabled: {value['enabled']}.",
                            "value": value,
                        }
                    )
                else:
                    checks.append(
                        {
                            "name": name,
                            "status": "CONNECTED",
                            "detail": f"Experiment {value['id']}: {value['status']}.",
                            "value": {
                                "id": value["id"],
                                "status": value["status"],
                                "name": value.get("name", ""),
                            },
                        }
                    )
            except Exception as exc:
                checks.append({"name": name, "status": "ERROR", "detail": safe_error(exc)})
        result = {
            "checked_at": now(),
            "checks": checks,
            "status": "CONNECTED" if all(c["status"] == "CONNECTED" for c in checks) else "NOT_READY",
        }
        self.store.put("connection", "connection_check", result)
        self.store.audit("CONNECTION_CHECKED", status=result["status"])
        return self.connections()

    def choose_provider(self, provider):
        if provider not in {"gemini", "openai"}:
            raise Conflict("Select Gemini or OpenAI.")
        with self.actions:
            if provider == self.settings.llm_provider:
                return self.connections()
            if any(lead["status"] == "DRAFTING" for lead in self.store.list("lead")):
                raise Conflict("Wait for the current draft to finish before changing providers.")
            if self.settings.flagsmith_experiment_id:
                # Do not silently change the intervention midway through an experiment.
                experiment = self.flags.experiment()
                if experiment["status"] != "created":
                    raise Conflict(
                        "Choose the provider before launching a new experiment. Configure a new experiment to switch."
                    )
            self.settings.llm_provider = provider
            self.store.put("preference", "agent_preference", {"provider": provider, "updated_at": now()})
            self.store.audit("AGENT_PROVIDER_CHANGED", **self.settings.agent_identity(), actor="local-user")
            return self.connections()

    def test_agent(self, message):
        with self.actions:
            result = {"checked_at": now(), **self.settings.agent_identity(), "status": "ERROR"}
            try:
                draft = self.agent.draft({"message": message}, "control")
                eligible, reason = eligibility(message, draft)
                result.update(status="CONNECTED", draft=draft, eligible=eligible, detail=reason)
            except Exception as exc:
                result["detail"] = safe_error(exc)
            self.store.put("connection", "agent_test", result)
            self.store.audit(
                "AGENT_TESTED", provider=result["provider"], model=result["model"], status=result["status"]
            )
            return self.connections()

    def ingest(self, data):
        with self.actions:
            key = "ingest:" + digest(data["idempotency_key"])
            existing = self.store.get(key)
            if existing:
                if existing["input_hash"] != digest(data):
                    raise Conflict("Idempotency key already used with different input.")
                return self.lead(existing["lead_id"])
            lead = {
                **data,
                "id": uid(),
                "created_at": now(),
                "status": "RECEIVED",
                "draft": None,
                "variant": None,
                "error": None,
                "delivered_at": None,
                "conversion_at": None,
                "exposure_at": None,
                "source": "sandbox",
            }
            self.store.put("lead", lead["id"], lead)
            self.store.put("ingest", key, {"lead_id": lead["id"], "input_hash": digest(data)})
            self.store.audit("LEAD_RECEIVED", lead_id=lead["id"], source="sandbox")
        return self.draft(lead["id"])

    def draft(self, key):
        with self.actions:
            lead = self.lead(key)
            if lead["delivered_at"] or lead["status"] == "DRAFTING":
                raise Conflict("Lead is already delivered or drafting.")
            lead.update(status="DRAFTING", error=None)
            self.store.put("lead", key, lead)
            self.store.audit("DRAFT_STARTED", lead_id=key)
        try:
            assignment = self.flags.assignment(lead)
            if assignment["experiment_id"] not in (None, self.settings.flagsmith_experiment_id):
                raise Conflict("Unexpected experiment assignment.")
            self.store.audit(
                "FLAG_ASSIGNMENT_RESOLVED",
                lead_id=key,
                variant=assignment["variant"],
                variant_key=assignment.get("variant_key"),
                experiment_id=assignment.get("experiment_id"),
            )
            live_experiment = self.flags.experiment()
            baseline = self.store.get(f"baseline:{live_experiment['id']}")
            if live_experiment["status"] == "running" and (
                not baseline
                or baseline["version"] != POLICY_VERSION
                or baseline.get("model") != self.settings.agent_model
                or baseline.get("provider", "gemini") != self.settings.llm_provider
            ):
                raise Conflict(
                    "Running experiment has no matching prompt baseline. Start a new experiment through GoNoGo."
                )
            policy = self.flags.policy(lead)
            self.store.audit(
                "POLICY_EVALUATED",
                lead_id=key,
                stage="draft",
                enabled=policy["enabled"],
                mode=policy["mode"],
            )
            if not policy["enabled"]:
                raise Conflict("Flagsmith disabled this agent run before provider execution.")
            self.store.audit(
                "AGENT_REQUEST_STARTED",
                lead_id=key,
                provider=self.settings.llm_provider,
                model=self.settings.agent_model,
            )
            draft = self.agent.draft(lead, assignment["variant"])
            eligible, reason = eligibility(lead["message"], draft)
            if eligible and policy["mode"] == "act":
                # Only autonomous delivery uses the strict fact-only renderer.
                draft["reply"] = grounded_reply(draft, assignment["variant"])
            lead.update(
                **assignment,
                draft=draft,
                eligible=eligible,
                eligibility_reason=reason,
                policy_version=POLICY_VERSION,
                model=self.settings.agent_model,
                provider=self.settings.llm_provider,
                status="DRAFT",
                draft_revision=uid(),
            )
            self.store.put("lead", key, lead)
            self.store.audit(
                "DRAFT_READY",
                lead_id=key,
                variant=lead["variant"],
                policy_version=POLICY_VERSION,
                experiment_id=lead["experiment_id"],
                eligible=eligible,
                eligibility_reason=reason,
                fact_ids=draft["fact_ids"],
                provider=self.settings.llm_provider,
                model=self.settings.agent_model,
            )
            if policy["mode"] == "act" and policy["enabled"] and eligible:
                try:
                    self.deliver(lead, approved=False)
                except Exception as exc:
                    lead = self.lead(key)
                    lead["error"] = safe_error(exc) if not isinstance(exc, Conflict) else str(exc)
                    self.store.put("lead", key, lead)
                    self.store.audit("DELIVERY_BLOCKED", lead_id=key, reason=lead["error"])
        except Exception as exc:
            lead.update(status="FAILED", error=str(exc) if isinstance(exc, Conflict) else safe_error(exc))
            self.store.put("lead", key, lead)
            self.store.audit("DRAFT_FAILED", lead_id=key, reason=lead["error"])
        return self.lead(key)

    def deliver(self, lead, approved):
        policy = self.flags.policy(lead)
        self.store.audit(
            "POLICY_EVALUATED",
            lead_id=lead["id"],
            stage="delivery",
            enabled=policy["enabled"],
            mode=policy["mode"],
        )
        if not policy["enabled"] or policy["mode"] == "observe":
            self.store.audit(
                "DELIVERY_BLOCKED", lead_id=lead["id"], reason="live_policy", mode=policy["mode"]
            )
            raise Conflict("Delivery disabled by live policy.")
        if not approved and (policy["mode"] != "act" or not lead["eligible"]):
            self.store.audit(
                "DELIVERY_BLOCKED",
                lead_id=lead["id"],
                reason="human_approval_required",
                mode=policy["mode"],
            )
            raise Conflict("Human approval required.")
        assignment = self.flags.assignment(lead)
        if any(assignment[k] != lead.get(k) for k in ("variant", "variant_key", "experiment_id")):
            raise Conflict("Assignment changed since drafting; generate a new draft.")
        if (
            lead["policy_version"] != POLICY_VERSION
            or lead.get("model") != self.settings.agent_model
            or lead.get("provider", "gemini") != self.settings.llm_provider
        ):
            raise Conflict("Prompt or product facts changed; generate a new draft.")
        with self.delivery:
            if self.store.get("control")["blocked"]:
                raise Conflict("Emergency stop blocks delivery. Explicit resume approval required.")
            current = self.lead(lead["id"])
            if current["delivered_at"]:
                raise Conflict("Reply already delivered.")
            if current.get("draft_revision") != lead["draft_revision"]:
                raise Conflict("Draft changed during approval.")
            current.update(
                status="DELIVERED",
                delivered_at=now(),
                delivery_policy=policy,
                delivery_authorization="human" if approved else "act",
                error=None,
            )
            self.store.put("lead", lead["id"], current)
            self.store.audit(
                "REPLY_DELIVERED",
                lead_id=lead["id"],
                authorization=current["delivery_authorization"],
                policy=policy,
                variant=lead["variant"],
                source="sandbox",
            )
        return current

    def preflight(self, patches=True):
        result = run(self.flags, self.agent if patches else None)
        self.store.put("preflight", "preflight", result)
        self.store.audit("PREFLIGHT_FINISHED", statuses={r["station"]: r["status"] for r in result["checks"]})
        return result

    def context(self, action, lead=None):
        result = {
            "policy_version": POLICY_VERSION,
            "model": self.settings.agent_model,
            "provider": self.settings.llm_provider,
            "source": source_fingerprint(),
            "environment_hash": digest(self.settings.flagsmith_environment_key.get_secret_value()),
            "control_revision": self.store.get("control")["revision"],
        }
        if action == "deliver":
            result.update(
                policy=self.flags.policy(lead),
                draft_revision=lead["draft_revision"],
                draft_hash=digest(lead["draft"]),
                assignment=self.flags.assignment(lead),
            )
        else:
            exp = self.flags.experiment()
            result["experiment"] = {
                k: exp.get(k) for k in ("id", "status", "feature", "metrics", "experiment_rollout")
            }
            if action == "adopt_experiment":
                result["baseline_exists"] = bool(
                    self.store.get(f"baseline:{self.settings.flagsmith_experiment_id}")
                )
                result["lead_count"] = len(self.store.list("lead"))
                result["exposure_counts"] = self.experiment_exposure_counts(exp)
            if action in {"set_autonomy", "resume"}:
                result["autonomy_state"] = self.flags.state_operation(self.settings.autonomy_flag, {})[
                    "before"
                ]
                result["enabled_state"] = self.flags.state_operation(self.settings.enabled_flag, {})["before"]
            if action == "rollout":
                result["reply_state"] = self.flags.state_operation(self.settings.experiment_flag, {})[
                    "before"
                ]
        return result

    def experiment_exposure_counts(self, experiment):
        """Return verified per-variation exposure counts; fail closed on unknown schemas."""
        experiment_id = experiment.get("id")
        raw = self.flags.request(
            "GET", self.flags.path(f"experiments/{experiment_id}/results/")
        )
        if not isinstance(raw, dict) or "results" not in raw:
            raise Conflict("Cannot verify existing experiment exposures; baseline adoption is blocked.")
        envelope = raw["results"]
        if envelope is None:
            raise Conflict("Flagsmith has no computed exposure result yet; baseline adoption is blocked.")
        if not isinstance(envelope, dict):
            raise Conflict("Flagsmith returned an unsupported result schema; baseline adoption is blocked.")
        payload = envelope.get("payload")
        metrics = payload.get("metrics") if isinstance(payload, dict) else None
        if not isinstance(metrics, list) or len(metrics) != 1:
            raise Conflict("Cannot verify experiment exposure counts; baseline adoption is blocked.")
        metric = metrics[0]
        experiment_metrics = experiment.get("metrics")
        if not isinstance(experiment_metrics, list) or len(experiment_metrics) != 1:
            raise Conflict("Cannot verify the configured experiment metric; baseline adoption is blocked.")
        expected_metric = experiment_metrics[0].get("metric") if isinstance(experiment_metrics[0], dict) else None
        if expected_metric is None or not isinstance(metric, dict) or metric.get("metric_id") != expected_metric:
            raise Conflict("Flagsmith result does not match the configured metric; baseline adoption is blocked.")
        variants = metric.get("variants")
        if not isinstance(variants, dict):
            raise Conflict("Cannot verify experiment exposure counts; baseline adoption is blocked.")
        if not variants:
            return {}
        if set(variants) != {"control", "value_led"}:
            raise Conflict("Unexpected experiment variations; baseline adoption is blocked.")
        counts = {}
        for name, values in variants.items():
            count = values.get("n") if isinstance(values, dict) else None
            if type(count) is not int or count < 0:
                raise Conflict("Cannot verify experiment exposure counts; baseline adoption is blocked.")
            counts[str(name)] = count
        return counts

    def assert_adoptable_experiment(self, experiment):
        if experiment.get("status") != "running":
            raise Conflict("Only an already-running Flagsmith experiment can be bound.")
        if self.store.get(f"baseline:{self.settings.flagsmith_experiment_id}"):
            raise Conflict("This experiment already has a local baseline.")
        if self.store.list("lead"):
            raise Conflict("Bind the experiment before creating any sandbox leads.")
        checks = {item["station"]: item["status"] for item in run(self.flags)["checks"]}
        if any(checks.get(name) != "GO" for name in ("IDENTITY", "TELEMETRY", "POLICY")):
            raise Conflict("Identity, telemetry, and policy checks must pass before binding the experiment.")
        counts = self.experiment_exposure_counts(experiment)
        if any(count > 0 for count in counts.values()):
            raise Conflict(
                "This experiment already has recorded exposures. Do not attach a new baseline to historical data."
            )
        return counts

    def bind_experiment_baseline(self, proposal):
        experiment = self.flags.experiment()
        if experiment.get("id") != proposal["payload"].get("experiment_id"):
            raise Conflict("The configured experiment changed after review.")
        counts = self.assert_adoptable_experiment(experiment)
        baseline = {
            "version": POLICY_VERSION,
            "model": self.settings.agent_model,
            "provider": self.settings.llm_provider,
            "created_at": now(),
            "source": "operator_approved_running_experiment_binding",
            "experiment_id": experiment["id"],
        }
        self.store.put("baseline", f"baseline:{experiment['id']}", baseline)
        self.store.audit(
            "EXPERIMENT_BASELINE_BOUND",
            experiment_id=experiment["id"],
            model=baseline["model"],
            provider=baseline["provider"],
            policy_version=baseline["version"],
            exposure_counts=counts,
        )
        return {
            "experiment_id": experiment["id"],
            "baseline_at": baseline["created_at"],
            "provider": baseline["provider"],
            "model": baseline["model"],
            "source": baseline["source"],
            "flagsmith_mutated": False,
        }

    def propose(self, data):
        with self.actions:
            action = data["action"]
            lead = self.lead(data["lead_id"]) if action == "deliver" and data.get("lead_id") else None
            operations = []
            if action == "deliver":
                if not lead or not lead.get("draft") or lead["status"] != "DRAFT":
                    raise Conflict("A ready draft is required.")
                if any(
                    p["action"] == "deliver"
                    and p["status"] in {"PENDING", "EXECUTING"}
                    and p["payload"].get("lead_id") == lead["id"]
                    for p in self.store.list("proposal")
                ):
                    raise Conflict(
                        "A delivery proposal is already pending for this lead."
                    )
                payload = {
                    "lead_id": lead["id"],
                    "reply": lead["draft"]["reply"],
                    "destination": "sandbox inbox",
                }
            elif action in {"launch", "stop_experiment"}:
                exp = self.flags.experiment()
                if action == "launch":
                    preflight = self.preflight(patches=False)
                    if any(c["status"] != "GO" for c in preflight["checks"]):
                        raise Conflict("All four preflight stations must be GO.")
                    if exp["status"] != "created":
                        raise Conflict("Launch requires a new, created experiment.")
                elif exp["status"] not in {"running", "paused"}:
                    raise Conflict("Only a running or paused experiment can be completed.")
                operations = [
                    {
                        "method": "POST",
                        "path": f"experiments/{exp['id']}/{'start' if action == 'launch' else 'complete'}/",
                        "body": {},
                    }
                ]
                payload = {
                    "operations": operations,
                    "effect": "Start experiment"
                    if action == "launch"
                    else "Complete experiment permanently; this does not stop agent delivery.",
                }
            elif action == "adopt_experiment":
                experiment = self.flags.experiment()
                counts = self.assert_adoptable_experiment(experiment)
                payload = {
                    "experiment_id": experiment["id"],
                    "provider": self.settings.llm_provider,
                    "model": self.settings.agent_model,
                    "policy_version": POLICY_VERSION,
                    "exposure_counts": counts,
                    "effect": (
                        "Bind the current model and policy version locally to this running experiment. "
                        "No Flagsmith state will be changed; only future GoNoGo leads are eligible."
                    ),
                }
            elif action in {"set_autonomy", "resume"}:
                mode = data.get("mode") or "assist"
                if mode not in {"observe", "assist", "act"}:
                    raise Conflict("Invalid autonomy mode.")
                operations = [
                    self.flags.state_operation(
                        self.settings.autonomy_flag, {"enabled": True, "feature_state_value": mode}
                    )
                ]
                if action == "resume":
                    operations.append(
                        self.flags.state_operation(self.settings.enabled_flag, {"enabled": True})
                    )
                payload = {
                    "operations": operations,
                    "mode": mode,
                    "effect": "Sandbox agents only; enterprise capped at assist.",
                }
            elif action == "rollout":
                exp = self.flags.experiment()
                if exp["status"] != "completed":
                    raise Conflict("Complete the experiment before proposing winner rollout.")
                raw = self.flags.request("GET", self.flags.path(f"experiments/{exp['id']}/results/"))
                assessment = evaluate(raw, exp["metrics"][0]["metric"])
                if assessment["verdict"] != "ROLLOUT_CANDIDATE":
                    raise Conflict("Fresh, positive evidence is required for rollout.")
                if data.get("variant", "value_led") != "value_led":
                    raise Conflict("Only the validated treatment can be proposed.")
                state = self.flags.feature_state(self.settings.experiment_flag)
                weights = [
                    {
                        "multivariate_feature_option": v["multivariate_feature_option"],
                        "percentage_allocation": 0,
                    }
                    for v in state.get("multivariate_feature_state_values", [])
                ]
                operations = [
                    self.flags.state_operation(
                        self.settings.experiment_flag,
                        {
                            "enabled": True,
                            "feature_state_value": "value_led",
                            "multivariate_feature_state_values": weights,
                        },
                    )
                ]
                payload = {"operations": operations, "variant": "value_led", "evidence": raw}
            else:
                raise Conflict("Unsupported action.")
            context = self.context(action, lead)
            proposal = {
                "id": uid(),
                "action": action,
                "payload": payload,
                "context": context,
                "created_at": now(),
                "expires_at": (
                    datetime.now(timezone.utc) + timedelta(seconds=self.settings.approval_seconds)
                ).isoformat(),
                "status": "PENDING",
                "error": None,
            }
            proposal["fingerprint"] = self.proposal_hash(proposal)
            self.store.put("proposal", proposal["id"], proposal)
            self.store.audit(
                "PROPOSAL_CREATED",
                proposal_id=proposal["id"],
                action=action,
                lead_id=proposal["payload"].get("lead_id"),
                fingerprint=proposal["fingerprint"],
            )
            return proposal

    @staticmethod
    def proposal_hash(p):
        return digest({k: p[k] for k in ("id", "action", "payload", "context", "created_at", "expires_at")})

    def approve(self, key, fingerprint):
        with self.actions:
            proposal = self.store.get(key)
            if not proposal or proposal.get("status") != "PENDING":
                raise Conflict("Proposal is missing or already decided.")
            if fingerprint != proposal["fingerprint"] or fingerprint != self.proposal_hash(proposal):
                raise Conflict("Approval fingerprint mismatch; nothing executed.")
            if datetime.fromisoformat(proposal["expires_at"]) < datetime.now(timezone.utc):
                proposal["status"] = "EXPIRED"
                self.store.put("proposal", key, proposal)
                raise Conflict("Approval expired. Create a new proposal.")
            action = proposal["action"]
            lead = self.lead(proposal["payload"]["lead_id"]) if action == "deliver" else None
            if digest(self.context(action, lead)) != digest(proposal["context"]):
                proposal["status"] = "STALE"
                self.store.put("proposal", key, proposal)
                raise Conflict("Relevant state changed. Review a new proposal.")
            if action == "launch" and any(c["status"] != "GO" for c in self.preflight(False)["checks"]):
                raise Conflict("Preflight no longer passes.")
            if action == "rollout":
                exp = self.flags.experiment()
                raw = self.flags.request("GET", self.flags.path(f"experiments/{exp['id']}/results/"))
                if evaluate(raw, exp["metrics"][0]["metric"])["verdict"] != "ROLLOUT_CANDIDATE":
                    raise Conflict("Rollout evidence no longer qualifies.")
            if not self.store.claim(key):
                raise Conflict("Another request claimed this proposal.")
            proposal.update(
                status="EXECUTING", approved_at=now(), approver="local-user", completed_operations=[]
            )
            self.store.put("proposal", key, proposal)
            self.store.audit(
                "HUMAN_APPROVED",
                proposal_id=key,
                lead_id=lead["id"] if lead else None,
                fingerprint=fingerprint,
                actor="local-user",
            )
            try:
                if action == "deliver":
                    result = self.deliver(lead, approved=True)
                elif action == "adopt_experiment":
                    result = self.bind_experiment_baseline(proposal)
                else:
                    result = self.execute_operations(proposal)
                    if action == "launch":
                        self.store.put(
                            "baseline",
                            f"baseline:{self.settings.flagsmith_experiment_id}",
                            {
                                "version": POLICY_VERSION,
                                "model": self.settings.agent_model,
                                "provider": self.settings.llm_provider,
                                "created_at": now(),
                            },
                        )
                    if action == "resume":
                        with self.delivery:
                            control = self.store.get("control")
                            if control["revision"] != proposal["context"]["control_revision"]:
                                raise Conflict(
                                    "Stop occurred during resume. Local block remains; review a new resume."
                                )
                            control.update(
                                blocked=False,
                                reason="",
                                remote_stop_confirmed=False,
                                revision=control["revision"] + 1,
                            )
                            self.store.put("control", "control", control)
                proposal.update(status="EXECUTED", result=result)
            except UncertainWrite as exc:
                proposal.update(status="UNCERTAIN", error=str(exc))
            except Exception as exc:
                proposal.update(
                    status="FAILED", error=str(exc) if isinstance(exc, Conflict) else safe_error(exc)
                )
            self.store.put("proposal", key, proposal)
            self.store.audit(
                "APPROVAL_" + proposal["status"],
                proposal_id=key,
                lead_id=lead["id"] if lead else None,
                error=proposal.get("error"),
            )
            return proposal

    def execute_operations(self, proposal):
        results = []
        for operation in proposal["payload"]["operations"]:
            try:
                path = self.flags.path(operation["path"])
                if operation["method"] == "PATCH":
                    # Read the exact resource before writing. Approvals can outlive
                    # remote edits. An identical state needs confirmation only.
                    actual = self.flags.request("GET", path)
                    body = operation["body"]
                    if not isinstance(actual, dict):
                        raise ServiceError("Flagsmith returned an unexpected feature state; write blocked.")
                    if all(actual.get(key) == value for key, value in body.items()):
                        results.append(
                            {
                                "path": operation["path"],
                                "confirmed": True,
                                "remote_write": False,
                                "effect": "already_at_requested_state",
                            }
                        )
                        proposal["completed_operations"] = list(results)
                        self.store.put("proposal", proposal["id"], proposal)
                        continue

                    before = operation.get("before")
                    if not isinstance(before, dict) or any(key not in before for key in body):
                        raise Conflict(
                            "The proposal lacks a complete pre-write snapshot. No Flagsmith change was made."
                        )
                    if any(actual.get(key) != before[key] for key in body):
                        raise Conflict(
                            "Flagsmith state changed after this proposal was reviewed. No write was made; create a new proposal."
                        )

                    self.flags.request(operation["method"], path, body)
                    actual = self.flags.request("GET", path)
                    if not isinstance(actual, dict) or not all(
                        actual.get(key) == value for key, value in body.items()
                    ):
                        raise UncertainWrite(
                            "Flagsmith accepted the update but read-back did not confirm the requested state. No retry was attempted."
                        )
                else:
                    self.flags.request(operation["method"], path, operation["body"])
            except UncertainWrite:
                # Read back once. Never blindly replay a potentially successful mutation.
                try:
                    if operation["method"] == "PATCH":
                        actual = self.flags.request("GET", self.flags.path(operation["path"]))
                        confirmed = all(actual.get(k) == v for k, v in operation["body"].items())
                    else:
                        actual = self.flags.experiment()
                        expected = "running" if proposal["action"] == "launch" else "completed"
                        confirmed = actual.get("status") == expected
                except Exception:
                    raise UncertainWrite(
                        "Could not read back uncertain remote write. No retry attempted."
                    ) from None
                if not confirmed:
                    raise UncertainWrite(
                        "Remote state could not confirm completion. No retry was attempted."
                    ) from None
            results.append(
                {
                    "path": operation["path"],
                    "confirmed": True,
                    "remote_write": True,
                }
            )
            proposal["completed_operations"] = list(results)
            self.store.put("proposal", proposal["id"], proposal)
        return results

    def reject(self, key):
        with self.actions:
            proposal = self.store.get(key)
            if not proposal or proposal.get("status") != "PENDING":
                raise Conflict("Only pending proposals can be rejected.")
            proposal.update(status="REJECTED", decided_at=now())
            self.store.put("proposal", key, proposal)
            self.store.audit(
                "HUMAN_REJECTED",
                proposal_id=key,
                lead_id=proposal["payload"].get("lead_id"),
            )
            return proposal

    def stop_local(self):
        with self.delivery:
            control = self.store.get("control")
            control.update(
                blocked=True,
                reason="Operator emergency stop",
                remote_stop_confirmed=False,
                revision=control["revision"] + 1,
            )
            self.store.put("control", "control", control)
            self.store.audit("EMERGENCY_STOP", actor="local-user", revision=control["revision"])
            return control

    def sync_stop(self, revision):
        error = None
        try:
            operation = self.flags.state_operation(self.settings.enabled_flag, {"enabled": False})
            self.flags.request("PATCH", self.flags.path(operation["path"]), operation["body"])
            confirmed = not self.flags.feature_state(self.settings.enabled_flag)["enabled"]
        except Exception as exc:
            confirmed, error = False, safe_error(exc)
        with self.delivery:
            control = self.store.get("control")
            if control["revision"] == revision:
                control.update(remote_stop_confirmed=confirmed, remote_error=error)
                self.store.put("control", "control", control)
        self.store.audit("STOP_SYNC", confirmed=confirmed, error=error)

    def exposure(self, key):
        with self.actions:
            lead = self.lead(key)
            if not lead["delivered_at"]:
                raise Conflict("Only a delivered reply can be exposed.")
            if lead.get("exposure_at"):
                return lead
            if lead.get("exposure_status") in {"SUBMITTING", "UNCERTAIN"}:
                raise Conflict(
                    "Exposure submission is uncertain. Inspect warehouse evidence; do not replay it."
                )
            if not lead.get("experiment_id") or not lead.get("variant_key"):
                raise Conflict(
                    "Reply was drafted outside a running experiment; it cannot count as an exposure."
                )
            assignment = self.flags.assignment(lead)
            if any(assignment[k] != lead[k] for k in assignment):
                raise Conflict("Experiment assignment changed; this old reply cannot be counted.")
            lead["exposure_status"] = "SUBMITTING"
            self.store.put("lead", key, lead)
            try:
                self.flags.exposure(lead)
            except Exception:
                lead["exposure_status"] = "UNCERTAIN"
                self.store.put("lead", key, lead)
                self.store.audit("EXPOSURE_UNCERTAIN", lead_id=key)
                raise Conflict(
                    "Exposure submission is uncertain. Inspect warehouse evidence; do not replay it."
                ) from None
            lead.update(exposure_at=now(), exposure_status="QUEUED_BY_SDK")
            self.store.put("lead", key, lead)
            self.store.audit(
                "BUYER_VIEWED", lead_id=key, telemetry="queued by SDK; warehouse confirmation pending"
            )
            return lead

    def conversion(self, key):
        with self.actions:
            lead = self.lead(key)
            if lead["conversion_at"]:
                return lead
            if lead.get("conversion_status") in {"SUBMITTING", "UNCERTAIN"}:
                raise Conflict(
                    "Conversion submission is uncertain. Inspect warehouse evidence; do not replay it."
                )
            if not lead.get("exposure_at"):
                raise Conflict("Open the delivered reply in buyer view before requesting a demo.")
            lead["conversion_status"] = "SUBMITTING"
            self.store.put("lead", key, lead)
            try:
                self.flags.conversion(lead)
            except Exception:
                lead["conversion_status"] = "UNCERTAIN"
                self.store.put("lead", key, lead)
                self.store.audit("CONVERSION_UNCERTAIN", lead_id=key)
                raise Conflict(
                    "Conversion submission is uncertain. Inspect warehouse evidence; do not replay it."
                ) from None
            lead.update(conversion_at=now(), conversion_status="QUEUED_BY_SDK")
            self.store.put("lead", key, lead)
            self.store.audit("DEMO_REQUESTED", lead_id=key, source="sandbox", telemetry="queued by SDK")
            return lead

    def refresh(self, ident):
        with self.actions:
            if ident != self.settings.flagsmith_experiment_id:
                raise Conflict("Experiment is not the configured sandbox experiment.")
            exp = self.flags.experiment()
            key = f"refresh:{ident}"
            previous = self.store.get(key)
            raw = self.flags.request("GET", self.flags.path(f"experiments/{ident}/results/"))
            envelope = raw.get("results") or {}
            stamps = [
                x
                for x in (previous.get("at") if previous else None, envelope.get("refresh_requested_at"))
                if x
            ]
            recent = any(
                (
                    datetime.now(timezone.utc) - datetime.fromisoformat(x.replace("Z", "+00:00"))
                ).total_seconds()
                < 300
                for x in stamps
            )
            requested = False
            if exp["status"] in {"running", "paused"} and not recent:
                self.store.put("refresh", key, {"at": now()})
                self.flags.request("POST", self.flags.path(f"experiments/{ident}/results/refresh/"), {})
                requested = True
            assessment = evaluate(raw, exp["metrics"][0]["metric"] if exp.get("metrics") else None)
            if assessment["verdict"] == "ROLLOUT_CANDIDATE":
                checks = self.preflight(False)["checks"]
                if any(c["status"] != "GO" for c in checks):
                    assessment.update(
                        verdict="HOLD", reason="Statistical evidence is positive, but preflight is not GO."
                    )
            snapshot = {
                "id": uid(),
                "created_at": now(),
                "experiment_id": ident,
                "raw": raw,
                **assessment,
                "refresh_requested": requested,
                "refresh_note": "Computation requested; read again after it completes."
                if requested
                else "Read current results; no new computation during cooldown or after completion.",
            }
            self.store.put("snapshot", snapshot["id"], snapshot)
            self.store.audit("EVIDENCE_READ", verdict=snapshot["verdict"], refresh_requested=requested)
            return snapshot

    def brief(self):
        leads = self.store.list("lead")
        pending = [p for p in self.store.list("proposal") if p["status"] == "PENDING"]
        counts = {
            "leads": len(leads),
            "delivered": sum(bool(x["delivered_at"]) for x in leads),
            "demo_requests": sum(bool(x["conversion_at"]) for x in leads),
            "pending": len(pending),
            "failed": sum(x["status"] == "FAILED" for x in leads),
        }
        lead_word = "lead" if counts["leads"] == 1 else "leads"
        reply_word = "reply" if counts["delivered"] == 1 else "replies"
        request_word = (
            "request" if counts["demo_requests"] == 1 else "requests"
        )
        return {
            "summary": f"Vigil received {counts['leads']} sandbox {lead_word}, "
            f"delivered {counts['delivered']} {reply_word}, "
            f"and recorded {counts['demo_requests']} sandbox demo {request_word}. "
            f"{counts['pending']} proposal{'s' if counts['pending'] != 1 else ''} "
            f"{'need' if counts['pending'] != 1 else 'needs'} review. "
            "These are test interactions, not sales uplift.",
            "counts": counts,
            "pending": pending,
            "created_at": now(),
            "items": [
                {
                    "lead_id": x["id"],
                    "name": x["name"],
                    "company": x["company"],
                    "status": x["status"],
                    "next_action": "Follow up on demo request"
                    if x["conversion_at"]
                    else "Review draft"
                    if x["status"] == "DRAFT"
                    else "Inspect failed draft"
                    if x["status"] == "FAILED"
                    else "Await buyer response",
                    "evidence": {
                        "delivered_at": x["delivered_at"],
                        "conversion_at": x["conversion_at"],
                        "variant": x["variant"],
                    },
                }
                for x in leads
            ],
        }
