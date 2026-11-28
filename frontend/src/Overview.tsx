import {
  Activity,
  ArrowDown,
  ArrowRight,
  Bot,
  CircleDot,
  Flag,
  Fingerprint,
  Radio,
  ShieldCheck,
  Workflow,
  Zap,
} from "lucide-react";
import type { AuditEvent, State, Health } from "./types";
import AgentRunMap from "./AgentRunMap";
type Destination = "Connections" | "Inbox" | "Preflight" | "Approvals";
type TraceTone = "good" | "warn" | "bad" | "neutral";
type TraceItem = { title: string; detail: string; tone: TraceTone };
const stamp = (value: string) =>
  new Date(value).toLocaleTimeString("en-IN", {
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
const dateStamp = (value: string) =>
  new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });

function eventDetails(event: AuditEvent): Record<string, unknown> {
  return event.details &&
    typeof event.details === "object" &&
    !Array.isArray(event.details)
    ? (event.details as Record<string, unknown>)
    : {};
}

function describeTraceEvent(
  event: AuditEvent,
  inFlight: boolean,
): TraceItem | null {
  const details = eventDetails(event);
  const value = (key: string, fallback = "") => {
    const item = details[key];
    return typeof item === "string" || typeof item === "number"
      ? String(item)
      : fallback;
  };
  switch (event.event_type) {
    case "LEAD_RECEIVED":
      return {
        title: "Sandbox lead received",
        detail: "A backend lead record was created.",
        tone: "good",
      };
    case "DRAFT_STARTED":
      return {
        title: "Agent workflow started",
        detail: "Flagsmith assignment and runtime checks are beginning.",
        tone: "neutral",
      };
    case "FLAG_ASSIGNMENT_RESOLVED": {
      const experimentId = value("experiment_id");
      return {
        title: "Flagsmith variant evaluated",
        detail: `${value("variant", "Unknown variant")}${experimentId ? ` · experiment ${experimentId}` : " · not enrolled in the configured experiment"}`,
        tone: "good",
      };
    }
    case "POLICY_EVALUATED":
      return {
        title:
          value("stage") === "delivery"
            ? "Delivery policy rechecked"
            : "Runtime policy evaluated",
        detail: `${value("mode", "Unknown mode")} · delivery ${details.enabled === true ? "enabled" : details.enabled === false ? "disabled" : "unknown"}`,
        tone: details.enabled === true ? "good" : "warn",
      };
    case "AGENT_REQUEST_STARTED":
      return {
        title: inFlight ? "Live model request" : "Model request started",
        detail: `${value("provider", "Provider")} · ${value("model", "model unavailable")}${inFlight ? " · awaiting response" : ""}`,
        tone: inFlight ? "warn" : "neutral",
      };
    case "DRAFT_READY":
      return {
        title: "Draft validated",
        detail: `${value("provider", "Provider")} · ${value("model", "model unavailable")} · ${details.eligible === true ? "content eligible" : "human review required"}`,
        tone: "good",
      };
    case "DRAFT_FAILED":
      return {
        title: "Run stopped",
        detail:
          "A provider, Flagsmith, or validation step failed. Inspect the sanitized Inbox detail.",
        tone: "bad",
      };
    case "PROPOSAL_CREATED":
      return {
        title: "Action queued for review",
        detail: `${value("action", "Action")} · exact payload saved for approval`,
        tone: "warn",
      };
    case "HUMAN_APPROVED":
      return {
        title: "Human approval recorded",
        detail: "The reviewed action was authorized.",
        tone: "good",
      };
    case "HUMAN_REJECTED":
      return {
        title: "Action rejected",
        detail: "The proposal was rejected by the operator.",
        tone: "bad",
      };
    case "APPROVAL_EXECUTED":
      return {
        title: "Approved action completed",
        detail: "The backend recorded successful execution.",
        tone: "good",
      };
    case "APPROVAL_FAILED":
      return {
        title: "Approved action failed",
        detail:
          "The action did not complete; inspect Approvals for its current state.",
        tone: "bad",
      };
    case "APPROVAL_UNCERTAIN":
      return {
        title: "Remote outcome uncertain",
        detail:
          "No blind retry was made. Read back the Flagsmith state before proceeding.",
        tone: "warn",
      };
    case "REPLY_DELIVERED":
      return {
        title: "Reply recorded in sandbox",
        detail: "No external email or CRM delivery occurred.",
        tone: "good",
      };
    case "DELIVERY_BLOCKED":
      return {
        title: "Delivery blocked",
        detail:
          value("reason") === "human_approval_required"
            ? "The current mode requires an operator approval."
            : "The current Flagsmith policy did not permit delivery.",
        tone: "warn",
      };
    case "BUYER_VIEWED":
      return {
        title: "Exposure event queued",
        detail: "SDK queued the event; warehouse receipt is not confirmed.",
        tone: "neutral",
      };
    case "DEMO_REQUESTED":
      return {
        title: "Conversion event queued",
        detail: "SDK queued the event; warehouse receipt is not confirmed.",
        tone: "neutral",
      };
    case "EXPOSURE_UNCERTAIN":
      return {
        title: "Exposure outcome uncertain",
        detail: "Do not replay; inspect Flagsmith warehouse evidence.",
        tone: "warn",
      };
    case "CONVERSION_UNCERTAIN":
      return {
        title: "Conversion outcome uncertain",
        detail: "Do not replay; inspect Flagsmith warehouse evidence.",
        tone: "warn",
      };
    default:
      return null;
  }
}

export default function Overview({
  state,
  health,
  stale,
  streamConnected,
  onNavigate,
  onAudit,
  onStartRun,
}: {
  state: State | null;
  health: Health | null;
  stale: boolean;
  streamConnected: boolean;
  onNavigate: (tab: Destination) => void;
  onAudit: () => void;
  onStartRun: () => void;
}) {
  const pending =
    state?.proposals.filter((p) => p.status === "PENDING").length ?? 0;
  const events = state?.events.slice(0, 6) ?? [];
  const latestLead = state?.leads[0];
  const runEvents = latestLead
    ? (state?.events ?? [])
        .filter((event) => eventDetails(event).lead_id === latestLead.id)
        .reverse()
    : [];
  const inFlight = latestLead?.status === "DRAFTING";
  const traceItems = runEvents
    .map((event) => ({ event, item: describeTraceEvent(event, inFlight) }))
    .filter(
      (row): row is { event: AuditEvent; item: TraceItem } => row.item !== null,
    );
  const assigned = runEvents.find(
    (event) => event.event_type === "FLAG_ASSIGNMENT_RESOLVED",
  );
  const policy = runEvents.find(
    (event) =>
      event.event_type === "POLICY_EVALUATED" &&
      eventDetails(event).stage === "draft",
  );
  const assignmentDetails = assigned ? eventDetails(assigned) : {};
  const policyDetails = policy ? eventDetails(policy) : {};
  const needsBaseline =
    state?.config.experiment_status === "running" &&
    !state.config.baseline_ready;
  const warehousePending = state?.checks.some(
    (check) =>
      check.station === "DATA_READINESS" &&
      check.findings.some((finding) =>
        finding.message.toLowerCase().includes("pending_connection"),
      ),
  );
  const warehouseFinding = state?.checks
    .find((check) => check.station === "DATA_READINESS")
    ?.findings.find((finding) =>
      finding.message.toLowerCase().includes("warehouse"),
    );
  const providerName = health?.provider === "openai" ? "OpenAI" : "Gemini";
  const providerKeyConfigured = health
    ? health.services[health.provider]
    : false;
  const matchingProviderTest = state?.events.find((event) => {
    if (event.event_type !== "AGENT_TESTED") return false;
    const details = eventDetails(event);
    return (
      details.provider === (health?.provider ?? state.config.provider) &&
      details.model === (health?.model ?? state.config.model)
    );
  });
  const providerTestDetails = matchingProviderTest
    ? eventDetails(matchingProviderTest)
    : {};
  const providerStatus = !health
    ? "Provider status unavailable"
    : !providerKeyConfigured
      ? "Key needed"
      : matchingProviderTest
        ? `${providerTestDetails.status === "CONNECTED" ? "Last live test passed" : "Last live test failed"} · ${dateStamp(matchingProviderTest.created_at)} IST`
        : "Key configured · live test not recorded";
  const flagsmithCredentialsConfigured = health?.services.flagsmith ?? false;
  const latestFlagsmithCheck = state?.events.find(
    (event) => event.event_type === "CONNECTION_CHECKED",
  );
  const flagsmithStatus = !flagsmithCredentialsConfigured
    ? "credentials missing"
    : latestFlagsmithCheck
      ? `last check recorded · ${dateStamp(latestFlagsmithCheck.created_at)} IST`
      : "credentials configured · check not recorded";
  const result = state?.snapshots[0];
  const policyKnown = !!state && !state.policy.error && !stale;
  const checks = state?.checks ?? [];
  const passedChecks = checks.filter((check) => check.status === "GO").length;
  const gate =
    checks.length !== 4
      ? checks.length === 0
        ? "UNVERIFIED"
        : "INCOMPLETE"
      : checks.some((check) => check.status === "NO_GO")
        ? "NO GO"
        : checks.every((check) => check.status === "GO")
          ? "GO"
          : "HOLD";
  const gateProgress = checks.length ? passedChecks / 4 : 0;
  const next: Destination = !health?.configured
    ? "Connections"
    : stale
      ? "Connections"
      : pending
        ? "Approvals"
        : checks.length !== 4 || gate !== "GO"
          ? "Preflight"
          : "Inbox";
  const steps = [
    { label: "Received", n: state?.leads.length },
    {
      label: "Drafting",
      n: state?.leads.filter((l) => l.status === "DRAFTING").length,
    },
    {
      label: "Delivered",
      n: state?.leads.filter((l) => l.delivered_at).length,
    },
    {
      label: "Demo requested",
      n: state?.leads.filter((l) => l.conversion_at).length,
    },
  ];
  return (
    <div className="overview">
      <section
        className={`launch-gate-panel gate-${gate.toLowerCase().replaceAll(" ", "-")}`}
      >
        <div className="gate-readout">
          <div
            className="gate-ring"
            role="img"
            aria-label={`${passedChecks} of 4 preflight checks passed; gate ${gate.toLowerCase()}`}
          >
            <svg viewBox="0 0 112 112" aria-hidden="true">
              <circle className="gate-track" cx="56" cy="56" r="48" />
              <circle
                className="gate-progress"
                cx="56"
                cy="56"
                r="48"
                pathLength="100"
                strokeDasharray={`${gateProgress * 100} 100`}
              />
            </svg>
            <span>
              <strong>
                {passedChecks}
                <small>/4</small>
              </strong>
              <small>passed</small>
            </span>
          </div>
          <div className="gate-copy">
            <span className="section-kicker">PREFLIGHT DECISION</span>
            <strong>{gate}</strong>
            <small className="gate-timestamp">
              {checks[0]?.checked_at
                ? `Checked ${new Date(checks[0].checked_at).toLocaleString(
                    "en-IN",
                    {
                      timeZone: "Asia/Kolkata",
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    },
                  )} IST`
                : "No preflight record yet"}
            </small>
            <p>
              {gate === "GO"
                ? "All four checks passed. Review before proposing a launch."
                : gate === "NO GO"
                  ? `${4 - passedChecks} check${4 - passedChecks === 1 ? "" : "s"} need attention before launch.`
                  : gate === "HOLD"
                    ? "A check needs evidence. GoNoGo will not guess."
                    : "Run the four checks to see whether launch is safe."}
            </p>
          </div>
          <button
            className="gate-open"
            onClick={() => onNavigate("Preflight")}
            aria-label="Inspect preflight checks"
          >
            <span>Inspect checks</span>
            <ArrowRight size={16} />
          </button>
        </div>
      </section>
      <section className="command-stage">
        <div className="stage-copy">
          <span className="section-kicker">
            <Radio size={14} /> VIGIL / OPERATIONS
          </span>
          <h2>
            Let intelligence flow.
            <br />
            <em>Keep control.</em>
          </h2>
          <p>
            Every reply has a policy. Every launch has a decision. Every action
            leaves evidence.
          </p>
          <button className="primary" onClick={() => onNavigate(next)}>
            {next === "Connections"
              ? "Connect your services"
              : next === "Approvals"
                ? `Review ${pending} pending actions`
                : next === "Preflight"
                  ? "Verify launch readiness"
                  : "Open the lead inbox"}
            <ArrowRight size={17} />
          </button>
          <span className="stage-foot">
            {state?.control.blocked
              ? "DELIVERY STOPPED LOCALLY"
              : policyKnown
                ? `FLAGSMITH POLICY / ${state?.policy.mode.toUpperCase()}`
                : "AWAITING VERIFIED RUNTIME POLICY"}
          </span>
        </div>
        <div
          className="signal-map"
          aria-label="Service topology with live backend status"
        >
          <div className="map-heading">
            <span>SERVICE TOPOLOGY</span>
            <span>FIXED PATH · LIVE STATUS</span>
          </div>
          <button
            className={`signal-node ${policyKnown ? "verified" : ""}`}
            onClick={() => onNavigate("Connections")}
          >
            <span className="node-icon">
              <Flag size={20} />
            </span>
            <span>
              <strong>Flagsmith</strong>
              <small>
                {policyKnown
                  ? `Policy read · ${state?.policy.mode}`
                  : health?.services.flagsmith
                    ? "Policy not verified"
                    : "Credentials needed"}
              </small>
            </span>
            <CircleDot size={16} />
          </button>
          <div className="signal-link">
            <span /> <small>runtime permissions</small>
            <ArrowDown size={13} />
          </div>
          <button
            className="signal-node agent-node"
            onClick={() => onNavigate("Connections")}
          >
            <span className="node-icon">
              <Bot size={22} />
            </span>
            <span>
              <strong>Vigil agent</strong>
              <small>
                {health?.model ?? state?.config.model ?? "Provider not loaded"}{" "}
                · {providerStatus}
              </small>
            </span>
            <Zap size={17} />
          </button>
          <div className="signal-link">
            <span />
            <small>validated drafts</small>
            <ArrowDown size={13} />
          </div>
          <button
            className="signal-node"
            onClick={() => onNavigate("Approvals")}
          >
            <span className="node-icon">
              <Fingerprint size={21} />
            </span>
            <span>
              <strong>Human checkpoint</strong>
              <small>
                {state ? `${pending} awaiting a decision` : "Awaiting backend"}
              </small>
            </span>
            <ShieldCheck size={17} />
          </button>
          <p className="map-caption">
            The connections are the system design. Status labels come from the
            backend; execution events appear in the trace below.
          </p>
        </div>
      </section>
      <section className="panel run-trace" aria-labelledby="run-trace-title">
        <div className="trace-heading">
          <div>
            <span className="section-kicker">
              <Workflow size={14} /> VIGIL / EXECUTION TRACE
            </span>
            <h2 id="run-trace-title">Watch the actual run</h2>
            <p>
              Flag assignment, policy checks, model lifecycle, and operator
              decisions from persisted backend events.
            </p>
          </div>
          <span
            className={`trace-stream ${streamConnected ? "connected" : stale ? "stale" : "polling"}`}
          >
            <i />{" "}
            {streamConnected
              ? "LIVE EVENT STREAM"
              : stale
                ? "DATA SYNC STALE"
                : "POLLING FALLBACK"}
          </span>
        </div>
        <AgentRunMap
          lead={latestLead}
          events={state?.events ?? []}
          proposals={state?.proposals ?? []}
          streamConnected={streamConnected}
        />
        {latestLead ? (
          <div className="trace-layout">
            <ol
              className="trace-events"
              aria-label="Latest sandbox lead run events"
            >
              {traceItems.map(({ event, item }) => (
                <li className={`trace-event tone-${item.tone}`} key={event.id}>
                  <span className="trace-marker" aria-hidden="true" />
                  <time>{stamp(event.created_at)} IST</time>
                  <div>
                    <strong>{item.title}</strong>
                    <small>{item.detail}</small>
                  </div>
                </li>
              ))}
              {!traceItems.length && (
                <li className="trace-empty">
                  No persisted run events are available for this lead yet.
                </li>
              )}
            </ol>
            <aside className="trace-readout">
              <div className="trace-identity">
                <small>LATEST SANDBOX LEAD</small>
                <strong>{latestLead.company}</strong>
                <code>
                  {latestLead.segment} · {latestLead.id.slice(0, 8)}
                </code>
                <span
                  className={`trace-status status-${latestLead.status.toLowerCase()}`}
                >
                  {inFlight
                    ? "MODEL REQUEST IN FLIGHT"
                    : latestLead.status.replaceAll("_", " ")}
                </span>
              </div>
              <div className="trace-readout-row">
                <small>FLAG VARIANT</small>
                <strong>
                  {typeof assignmentDetails.variant === "string"
                    ? assignmentDetails.variant
                    : "Awaiting Flagsmith"}
                </strong>
                <span>
                  {assignmentDetails.experiment_id
                    ? `Experiment ${assignmentDetails.experiment_id}`
                    : assigned
                      ? "Not enrolled"
                      : "No assignment recorded"}
                </span>
              </div>
              <div className="trace-readout-row">
                <small>RUNTIME POLICY</small>
                <strong>
                  {typeof policyDetails.mode === "string"
                    ? policyDetails.mode
                    : "Awaiting evaluation"}
                </strong>
                <span>
                  {policyDetails.enabled === true
                    ? "Delivery enabled by live policy"
                    : policyDetails.enabled === false
                      ? "Delivery disabled by live policy"
                      : "No policy result recorded"}
                </span>
              </div>
              <button
                className="text-action"
                onClick={() => onNavigate("Inbox")}
              >
                Inspect this run in Inbox <ArrowRight size={14} />
              </button>
            </aside>
          </div>
        ) : (
          <div
            className={`trace-empty-state ${needsBaseline || warehousePending ? "guided" : ""}`}
          >
            <Bot size={23} />
            <div>
              <strong>
                {needsBaseline
                  ? "One approval before Vigil can run a lead"
                  : state?.config.baseline_ready
                    ? "Vigil is ready for a sandbox run"
                    : "No agent run recorded"}
              </strong>
              {needsBaseline ? (
                <>
                  <p>
                    The Flagsmith experiment is already running, but GoNoGo
                    needs its local model and policy baseline approved before it
                    can accept a lead. This trace never shows simulated work.
                  </p>
                  <ol className="trace-first-run">
                    <li>
                      <b>Preflight</b> → Reply-style experiment → Review binding
                    </li>
                    <li>
                      <b>Approvals</b> → inspect and approve the local baseline
                    </li>
                    <li>
                      <b>Inbox</b> → add one sandbox lead; return here to see
                      the actual Flagsmith, policy, and configured provider
                      steps
                    </li>
                  </ol>
                </>
              ) : (
                <p>
                  {state?.config.baseline_ready
                    ? "Open Inbox and add a test lead. Its persisted backend events will appear here as the real run trace."
                    : "Complete the experiment setup in Preflight, then add a sandbox lead. This panel never generates sample activity."}
                </p>
              )}
              {warehousePending && (
                <div className="trace-warehouse-note">
                  <strong>
                    Warehouse is separate from the agent connection
                  </strong>
                  <p>
                    <span className="warehouse-connection-readout">
                      {providerName}: {providerStatus}
                      {" · "}
                      Flagsmith: {flagsmithStatus}
                    </span>
                    <br />
                    {warehouseFinding?.message ??
                      "The connected warehouse has not confirmed experiment data."}{" "}
                    In Flagsmith, open Environment Settings → Warehouse and use{" "}
                    <b>Send your first event</b>. Processing may take a few
                    hours. The Connections “Test agent” action does not create a
                    warehouse event.
                  </p>
                </div>
              )}
            </div>
            <button
              className="secondary"
              onClick={() =>
                needsBaseline
                  ? onNavigate("Preflight")
                  : state?.config.baseline_ready
                    ? onStartRun()
                    : onNavigate("Inbox")
              }
            >
              {needsBaseline
                ? "Bind baseline"
                : state?.config.baseline_ready
                  ? "Start a real run"
                  : "Open sandbox inbox"}{" "}
              <ArrowRight size={14} />
            </button>
          </div>
        )}
        <p className="trace-footnote">
          Events are persisted by the backend. SDK-queued telemetry is not
          warehouse-confirmed.
        </p>
      </section>
      <section className="panel experiment-card">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">FLAGSMITH EXPERIMENTATION</span>
            <h2>
              {result
                ? result.verdict.replaceAll("_", " ")
                : "Waiting for warehouse evidence"}
            </h2>
          </div>
          <span
            className={`result-stamp ${result?.verdict === "ROLLOUT_CANDIDATE" ? "candidate" : ""}`}
          >
            {result?.created_at
              ? `READ ${stamp(result.created_at)} IST`
              : "NO RESULT SNAPSHOT"}
          </span>
        </div>
        {result?.metrics ? (
          <div className="experiment-metrics">
            <div>
              <small>OBSERVED LIFT</small>
              <strong>
                {result.metrics.lift_pct > 0 ? "+" : ""}
                {result.metrics.lift_pct.toFixed(1)}%
              </strong>
            </div>
            <div>
              <small>95% CREDIBLE INTERVAL</small>
              <strong>
                {result.metrics.ci_lower.toFixed(1)}% to{" "}
                {result.metrics.ci_upper.toFixed(1)}%
              </strong>
            </div>
            <div>
              <small>CHANCE TO WIN</small>
              <strong>
                {(result.metrics.win_probability * 100).toFixed(0)}%
              </strong>
            </div>
            <div>
              <small>IDENTITIES · CONTROL / TREATMENT</small>
              <strong>
                {result.metrics.control_exposures} /{" "}
                {result.metrics.variant_exposures}
              </strong>
            </div>
          </div>
        ) : (
          <div className="experiment-empty">
            <p>
              {result?.reason ??
                "Refresh results from the experiment panel after real SDK events reach the connected Flagsmith warehouse. No local sample values are substituted."}
            </p>
            <button className="secondary" onClick={() => onNavigate("Inbox")}>
              Open sandbox inbox
              <ArrowRight size={14} />
            </button>
          </div>
        )}
        <div className="experiment-foot">
          <span>
            {result?.reason ??
              "Evidence comes from the last Flagsmith result refresh."}
          </span>
          <span>
            Computed at source ·{" "}
            {result?.metrics?.as_of
              ? stamp(result.metrics.as_of) + " IST"
              : "timestamp unavailable"}
          </span>
        </div>
      </section>
      <div className="overview-lower">
        <section className="panel activity-panel">
          <div className="panel-heading">
            <h2>
              <Activity size={17} />
              Activity ledger
            </h2>
            <button className="text-action" onClick={onAudit}>
              Full record <ArrowRight size={14} />
            </button>
          </div>
          <div
            className={`activity-stream-readout ${streamConnected && !stale ? "online" : "offline"}`}
          >
            <div className="activity-stream-state">
              <i />
              <div>
                <small>SERVER SENT EVENTS</small>
                <strong>
                  {stale
                    ? "Backend snapshot unavailable"
                    : streamConnected
                      ? "Connected · listening for saved activity"
                      : "Stream reconnecting · snapshot polling active"}
                </strong>
              </div>
            </div>
            <div className="activity-stream-latest">
              <small>LATEST PERSISTED EVENT</small>
              <strong>
                {events[0]
                  ? events[0].event_type.toLowerCase().replaceAll("_", " ")
                  : "No events recorded"}
              </strong>
              <time>
                {events[0]
                  ? `${dateStamp(events[0].created_at)} IST`
                  : "Waiting for first activity"}
              </time>
            </div>
          </div>
          <div className="ledger">
            {events.length ? (
              events.map((e) => (
                <details className="ledger-event" key={e.id}>
                  <summary>
                    <time>{stamp(e.created_at)}</time>
                    <span className="ledger-dot" />
                    <span>
                      {e.event_type.toLowerCase().replaceAll("_", " ")}
                    </span>
                    <ArrowRight size={14} />
                  </summary>
                  <pre>{JSON.stringify(e.details, null, 2)}</pre>
                </details>
              ))
            ) : (
              <div className="ledger-empty">
                <Radio size={24} />
                <h3>
                  {state
                    ? "Your first action starts the story."
                    : "Waiting for the backend."}
                </h3>
                <p>
                  {state
                    ? "Connection checks, drafts, and decisions will appear here as they happen."
                    : "Activity will appear once the server responds."}
                </p>
              </div>
            )}
          </div>
          <p className="ledger-note">
            Persisted application events · timestamps in IST
          </p>
        </section>
        <section className="panel flow-panel">
          <div className="panel-heading">
            <h2>From question to outcome</h2>
            <span className="section-kicker">INBOX</span>
          </div>
          <div className="flow-counts">
            {steps.map((s, i) => (
              <div key={s.label}>
                <span className="flow-number">0{i + 1}</span>
                <span>{s.label}</span>
                <strong>{s.n ?? "—"}</strong>
              </div>
            ))}
          </div>
          <p className="flow-note">
            Counts from your sandbox inbox. Stages can overlap; these are not
            conversion-rate estimates.
          </p>
          <button className="text-action" onClick={() => onNavigate("Inbox")}>
            Explore conversations <ArrowRight size={14} />
          </button>
        </section>
      </div>
    </div>
  );
}
