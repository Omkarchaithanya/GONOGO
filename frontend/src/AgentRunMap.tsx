import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Check,
  Database,
  Flag,
  LoaderCircle,
  MessageSquareText,
  ShieldCheck,
  UserRound,
  WandSparkles,
} from "lucide-react";
import type { AuditEvent, Lead, Proposal } from "./types";

type Status =
  "waiting" | "running" | "complete" | "blocked" | "review" | "queued";
type Stage = {
  key: string;
  title: string;
  detail: string;
  source: string;
  status: Status;
  event?: AuditEvent;
};

function detailsOf(event?: AuditEvent): Record<string, unknown> {
  return event?.details &&
    typeof event.details === "object" &&
    !Array.isArray(event.details)
    ? (event.details as Record<string, unknown>)
    : {};
}

function eventTime(event?: AuditEvent): string {
  return event
    ? new Date(event.created_at).toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }) + " IST"
    : "No event yet";
}

function eventDateTime(event: AuditEvent): string {
  return new Date(event.created_at).toISOString();
}

function durationLabel(
  start?: AuditEvent,
  finish?: AuditEvent,
  now = Date.now(),
) {
  if (!start) return "";
  const end = finish ? Date.parse(finish.created_at) : now;
  const elapsed = Math.max(0, end - Date.parse(start.created_at));
  return elapsed < 1000 ? `${elapsed} ms` : `${(elapsed / 1000).toFixed(1)} s`;
}

function statusLabel(status: Status) {
  return {
    waiting: "Waiting",
    running: "In progress",
    complete: "Observed",
    blocked: "Blocked",
    review: "Human review",
    queued: "SDK queued",
  }[status];
}

function StageIcon({ status, index }: { status: Status; index: number }) {
  if (status === "running")
    return <LoaderCircle className="run-spin" size={15} />;
  if (status === "complete" || status === "queued") return <Check size={15} />;
  if (status === "blocked") return <Activity size={15} />;
  if (status === "review") return <UserRound size={15} />;
  return <span className="run-stage-number">0{index + 1}</span>;
}

export default function AgentRunMap({
  lead,
  events,
  proposals = [],
  streamConnected,
}: {
  lead?: Lead;
  events: AuditEvent[];
  proposals?: Proposal[];
  streamConnected: boolean;
}) {
  const [now, setNow] = useState(Date.now());
  const [graphColumns, setGraphColumns] = useState(4);
  const [focusedKey, setFocusedKey] = useState("inbound");
  const graphWrapRef = useRef<HTMLDivElement>(null);
  const runEvents = lead
    ? events
        .filter((event) => detailsOf(event).lead_id === lead.id)
        .slice()
        .reverse()
    : [];
  const find = (type: string) =>
    runEvents.find((event) => event.event_type === type);
  const findPolicy = () =>
    runEvents.find(
      (event) =>
        event.event_type === "POLICY_EVALUATED" &&
        detailsOf(event).stage === "draft",
    );
  const received = find("LEAD_RECEIVED");
  const assigned = find("FLAG_ASSIGNMENT_RESOLVED");
  const policy = findPolicy();
  const request = find("AGENT_REQUEST_STARTED");
  const ready = find("DRAFT_READY");
  const failed = find("DRAFT_FAILED");
  const blocked = find("DELIVERY_BLOCKED");
  const approved = find("HUMAN_APPROVED");
  const rejected = find("HUMAN_REJECTED");
  const delivered = find("REPLY_DELIVERED");
  const exposure = find("BUYER_VIEWED");
  const conversion = find("DEMO_REQUESTED");
  const uncertain = find("EXPOSURE_UNCERTAIN") ?? find("CONVERSION_UNCERTAIN");
  const finalEvent = ready ?? failed;
  const pendingProposal = lead
    ? proposals.find(
        (proposal) =>
          proposal.action === "deliver" &&
          proposal.payload.lead_id === lead.id &&
          proposal.status === "PENDING",
      )
    : undefined;

  useEffect(() => {
    if (!lead || lead.status !== "DRAFTING" || !request || ready || failed)
      return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [lead?.id, lead?.status, request?.id, ready?.id, failed?.id]);

  const hasFailed = Boolean(failed || lead?.status === "FAILED");
  const policyValues = detailsOf(policy);
  const assignmentValues = detailsOf(assigned);
  const requestValues = detailsOf(request);
  const draftValues = detailsOf(ready);
  const proposalRejected = Boolean(rejected);
  const stages: Stage[] = [
    {
      key: "inbound",
      title: "Inbound",
      detail: received
        ? "Saved to the local sandbox inbox."
        : "Waiting for a real test lead.",
      source: "GoNoGo local record",
      status: received ? "complete" : "waiting",
      event: received,
    },
    {
      key: "flagsmith",
      title: "Flagsmith",
      detail: assigned
        ? `${String(assignmentValues.variant ?? "Variant unavailable")}${assignmentValues.experiment_id ? ` · experiment ${assignmentValues.experiment_id}` : " · not enrolled"}`
        : hasFailed
          ? "Evaluation did not complete."
          : lead?.status === "DRAFTING" && received
            ? "Evaluating the assigned feature for this identity."
            : "Waiting for identity evaluation.",
      source: "Flagsmith SDK · identity evaluation",
      status: assigned
        ? "complete"
        : hasFailed
          ? "blocked"
          : lead?.status === "DRAFTING" && received
            ? "running"
            : "waiting",
      event: assigned,
    },
    {
      key: "policy",
      title: "Policy gate",
      detail: policy
        ? `${String(policyValues.mode ?? "Mode unavailable")} mode · delivery ${policyValues.enabled === true ? "enabled" : "disabled"}`
        : assigned && lead?.status === "DRAFTING"
          ? "Checking current Flagsmith permissions before calling the model."
          : "Waiting for the live policy result.",
      source: "Flagsmith SDK · runtime policy flags",
      status: policy
        ? policyValues.enabled === true
          ? "complete"
          : "blocked"
        : hasFailed
          ? "blocked"
          : assigned && lead?.status === "DRAFTING"
            ? "running"
            : "waiting",
      event: policy,
    },
    {
      key: "model",
      title: "AI response",
      detail: request
        ? ready
          ? `${String(requestValues.provider ?? "Provider")} · ${String(requestValues.model ?? "model")} · ${durationLabel(request, finalEvent, now)}`
          : failed
            ? request
              ? "The provider request failed; no response was delivered."
              : "Run stopped before any provider request was made."
            : `Waiting for ${String(requestValues.provider ?? "AI provider")} · ${durationLabel(request, undefined, now)}`
        : policy && policyValues.enabled === true
          ? "Waiting for a provider request."
          : "No model call has been made.",
      source: request ? "Configured model provider API" : "Provider not called",
      status: ready
        ? "complete"
        : failed
          ? "blocked"
          : request && lead?.status === "DRAFTING"
            ? "running"
            : hasFailed
              ? "blocked"
              : "waiting",
      event: ready ?? failed ?? request,
    },
    {
      key: "grounding",
      title: "Fact check",
      detail: ready
        ? `${Array.isArray(draftValues.fact_ids) ? draftValues.fact_ids.length : (lead?.draft?.fact_ids.length ?? 0)} configured fact references · ${draftValues.eligible === true ? "eligible" : "human review required"}`
        : failed
          ? "No validated draft was produced."
          : "Waiting for structured response validation.",
      source: "Configured knowledge profile · backend/facts.json",
      status: ready
        ? draftValues.eligible === true
          ? "complete"
          : "review"
        : failed
          ? "blocked"
          : request && lead?.status === "DRAFTING"
            ? "running"
            : "waiting",
      event: ready ?? failed,
    },
    {
      key: "human",
      title: "Human checkpoint",
      detail: delivered
        ? "The reviewed reply was recorded as delivered in the sandbox."
        : approved
          ? "Operator approval was recorded."
          : proposalRejected
            ? "Operator rejected this action."
            : pendingProposal
              ? "Exact reply is awaiting operator approval."
              : ready && policyValues.mode === "assist"
                ? "Review the generated reply before sandbox delivery."
                : ready && policyValues.mode === "observe"
                  ? "Observe mode keeps delivery disabled."
                  : ready && draftValues.eligible !== true
                    ? "Risk or missing fact references require human review."
                    : "Waiting for a draft that needs a decision.",
      source:
        pendingProposal || approved || rejected || delivered
          ? "Persisted local approval ledger"
          : "Draft and live policy state",
      status:
        delivered || approved
          ? "complete"
          : proposalRejected
            ? "blocked"
            : pendingProposal ||
                (ready &&
                  (policyValues.mode === "assist" ||
                    draftValues.eligible !== true))
              ? "review"
              : "waiting",
      event:
        (delivered ?? approved ?? rejected ?? pendingProposal)
          ? (delivered ??
            approved ??
            rejected ??
            runEvents.find((event) => event.event_type === "PROPOSAL_CREATED"))
          : ready && policyValues.mode === "assist"
            ? ready
            : undefined,
    },
    {
      key: "delivery",
      title: "Sandbox delivery",
      detail: delivered
        ? "Reply recorded locally. Nothing was sent to external email or CRM."
        : blocked
          ? "The current policy or approval state blocked delivery."
          : ready && policyValues.mode === "assist"
            ? "Waiting for a human to approve the exact reply."
            : "Waiting for an authorized sandbox action.",
      source: "Local sandbox inbox",
      status: delivered
        ? "complete"
        : blocked
          ? "blocked"
          : ready && policyValues.mode === "assist"
            ? "review"
            : "waiting",
      event: delivered ?? blocked,
    },
    {
      key: "telemetry",
      title: "Experiment event",
      detail: uncertain
        ? "SDK outcome is uncertain. Check Flagsmith before retrying."
        : conversion
          ? "Conversion queued by the SDK; warehouse receipt is not confirmed."
          : exposure
            ? "Exposure queued by the SDK; warehouse receipt is not confirmed."
            : delivered
              ? "Open the delivered reply in buyer view to queue an exposure."
              : "No experiment event has been queued for this lead.",
      source: "Flagsmith SDK · receipt checked separately",
      status: uncertain
        ? "blocked"
        : conversion || exposure
          ? "queued"
          : "waiting",
      event: uncertain ?? conversion ?? exposure,
    },
  ];
  const observed = stages.filter((stage) => stage.event).length;
  const active = stages.find((stage) => stage.status === "running");
  const review = stages.find((stage) => stage.status === "review");
  const failedStage = stages.find((stage) => stage.status === "blocked");
  const lastObserved = stages
    .slice()
    .reverse()
    .find((stage) => stage.event);
  const focused =
    stages.find((stage) => stage.key === focusedKey) ??
    active ??
    review ??
    failedStage ??
    lastObserved ??
    stages[0];
  const focusedIndex = stages.findIndex((stage) => stage.key === focused.key);
  const focusedDetails = detailsOf(focused.event);
  const liveProvider =
    lead?.provider ??
    String(
      draftValues.provider ?? requestValues.provider ?? "Configured provider",
    );
  const liveModel =
    lead?.model ??
    String(draftValues.model ?? requestValues.model ?? "Model not recorded");
  const graphRows = Math.ceil(stages.length / graphColumns);
  const graphRowHeight = 104;
  const graphRowGap = 92;
  const graphPadding = 18;
  const graphViewHeight =
    graphPadding * 2 +
    graphRows * graphRowHeight +
    Math.max(0, graphRows - 1) * graphRowGap;
  const graphPosition = (index: number) => {
    const row = Math.floor(index / graphColumns);
    const positionInRow = index % graphColumns;
    const column =
      row % 2 === 0 ? positionInRow : graphColumns - 1 - positionInRow;
    return {
      x: ((column + 0.5) / graphColumns) * 1000,
      y:
        graphPadding +
        graphRowHeight / 2 -
        15 +
        row * (graphRowHeight + graphRowGap),
      row,
      column,
    };
  };
  const graphEdges = stages.slice(0, -1).map((_, from) => {
    const to = from + 1;
    const start = graphPosition(from);
    const end = graphPosition(to);
    const path =
      start.row === end.row
        ? `M ${start.x} ${start.y} H ${end.x}`
        : `M ${start.x} ${start.y} C ${start.x} ${start.y + 64} ${end.x} ${end.y - 64} ${end.x} ${end.y}`;
    return { from, to, path };
  });

  useEffect(() => {
    const element = graphWrapRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      setGraphColumns(entry.contentRect.width < 500 ? 2 : 4);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!lead) {
      setFocusedKey("inbound");
    } else if (active || review || failedStage || lastObserved) {
      setFocusedKey(
        (active ?? review ?? failedStage ?? lastObserved ?? stages[0]).key,
      );
    }
  }, [lead?.id, lead?.status, active?.key, review?.key, failedStage?.key]);

  const icons = [
    MessageSquareText,
    Flag,
    ShieldCheck,
    WandSparkles,
    Check,
    UserRound,
    Database,
    Activity,
  ];

  return (
    <section
      className="agent-run-map"
      aria-label="Evidence-backed agent workflow"
    >
      <div className="agent-run-map-head">
        <div>
          <span className="section-kicker">
            REAL WORKFLOW / PERSISTED EVIDENCE
          </span>
          <h3>
            {lead
              ? `Run trace · ${lead.company}`
              : "How a real run moves through Vigil"}
          </h3>
          <p>
            {lead
              ? `${observed} of ${stages.length} stages have event evidence for this lead. ${active ? `${active.title} is active now.` : "This view reflects the latest recorded state."}`
              : "These are the system stages, not pre-filled activity. A node changes only when the backend records evidence."}
          </p>
        </div>
        <div className="run-map-head-status">
          <span
            className={`run-map-stream ${streamConnected ? "connected" : ""}`}
          >
            <i /> {streamConnected ? "LIVE UPDATES" : "REFRESHED SNAPSHOT"}
          </span>
          <div
            className="run-map-progress"
            role="progressbar"
            aria-label="Workflow stages with persisted evidence"
            aria-valuemin={0}
            aria-valuemax={stages.length}
            aria-valuenow={observed}
          >
            <span>
              <b>{observed}</b> / {stages.length} STEPS WITH EVIDENCE
            </span>
            <div>
              <i style={{ width: `${(observed / stages.length) * 100}%` }} />
            </div>
          </div>
        </div>
      </div>
      <div className="agent-run-map-scroll">
        <div className="agent-run-graph-wrap" ref={graphWrapRef}>
          <svg
            className="agent-run-graph-edges"
            viewBox={`0 0 1000 ${graphViewHeight}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {graphEdges.map((edge) => {
              const target = stages[edge.to];
              const observed = Boolean(stages[edge.from].event && target.event);
              return (
                <g key={`${stages[edge.from].key}-${target.key}`}>
                  <path className="graph-edge-base" d={edge.path} />
                  {observed && (
                    <path className="graph-edge-observed" d={edge.path} />
                  )}
                  {target.status === "running" && stages[edge.from].event && (
                    <path className="graph-edge-active" d={edge.path} />
                  )}
                </g>
              );
            })}
          </svg>
          {graphColumns === 4 && (
            <div className="graph-run-core" aria-live="polite">
              <span className="section-kicker">VIGIL / RUN CONTROL</span>
              <strong>
                {active
                  ? `${active.title} in progress`
                  : lead
                    ? lead.status.replaceAll("_", " ")
                    : "Waiting for a real lead"}
              </strong>
              <small>
                {lead
                  ? `${lead.company} · ${observed}/${stages.length} stages with evidence`
                  : "No active lead · no model call"}
              </small>
            </div>
          )}
          <ol
            className="agent-run-graph"
            aria-label="Agent workflow stages"
            style={{
              gridTemplateColumns: `repeat(${graphColumns}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${graphRows}, ${graphRowHeight}px)`,
              rowGap: `${graphRowGap}px`,
            }}
          >
            {stages.map((stage, index) => {
              const position = graphPosition(index);
              const connected = Boolean(
                index > 0 && stages[index - 1].event && stage.event,
              );
              const liveEdge = Boolean(
                index > 0 &&
                stages[index - 1].event &&
                stage.status === "running",
              );
              return (
                <li
                  className={`graph-node-item graph-${stage.status}${connected ? " graph-connected" : ""}${liveEdge ? " graph-path-running" : ""}`}
                  key={stage.key}
                  style={{
                    gridColumn: position.column + 1,
                    gridRow: position.row + 1,
                  }}
                >
                  <button
                    type="button"
                    className={`graph-node ${focused.key === stage.key ? "selected" : ""}`}
                    onClick={() => setFocusedKey(stage.key)}
                    aria-pressed={focused.key === stage.key}
                    aria-current={
                      stage.status === "running" ? "step" : undefined
                    }
                    aria-label={`${index + 1}. ${stage.title}: ${statusLabel(stage.status)}. ${stage.detail}`}
                  >
                    <span className="graph-node-orb">
                      <StageIcon status={stage.status} index={index} />
                    </span>
                    <span className="graph-node-copy">
                      <span className="graph-node-heading">
                        <strong>{stage.title}</strong>
                        <small>{String(index + 1).padStart(2, "0")}</small>
                      </span>
                      <span className="graph-node-state">
                        {statusLabel(stage.status)}
                      </span>
                      <span className="graph-node-detail">{stage.detail}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      <div className={`run-stage-inspector stage-${focused.status}`}>
        <div className="run-inspector-icon">
          {(() => {
            const Icon = icons[focusedIndex];
            return <Icon size={20} />;
          })()}
        </div>
        <div className="run-inspector-copy">
          <div className="run-inspector-meta">
            <span>
              STEP {String(focusedIndex + 1).padStart(2, "0")} /{" "}
              {String(stages.length).padStart(2, "0")}
            </span>
            <strong className={`inspector-status status-${focused.status}`}>
              <StageIcon status={focused.status} index={focusedIndex} />
              {statusLabel(focused.status)}
            </strong>
            {focused.event && <time>{eventTime(focused.event)}</time>}
          </div>
          <h4>{focused.title}</h4>
          <p>{focused.detail}</p>
          <small>{focused.source}</small>
          {focused.event && (
            <details className="run-stage-evidence">
              <summary>
                Inspect persisted evidence{" "}
                <span>{eventTime(focused.event)}</span>
              </summary>
              <pre>{JSON.stringify(focusedDetails, null, 2)}</pre>
            </details>
          )}
          {focused.key === "model" &&
            request &&
            !ready &&
            !failed &&
            lead?.status === "DRAFTING" && (
              <div className="model-inflight" role="status">
                <span className="model-equalizer" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <span>
                  Live request to {liveProvider} · {liveModel} ·{" "}
                  {durationLabel(request, undefined, now)}
                </span>
              </div>
            )}
        </div>
      </div>
      {lead?.draft?.reply && (
        <section
          className="run-provider-output"
          aria-label="Observed agent response"
        >
          <div className="provider-output-head">
            <span className="provider-output-mark">
              <WandSparkles size={15} />
            </span>
            <div>
              <span className="section-kicker">
                {String(policyValues.mode ?? "").toLowerCase() === "act"
                  ? "GUARDED FACT OUTPUT"
                  : "LIVE MODEL OUTPUT"}
              </span>
              <small>
                {String(policyValues.mode ?? "").toLowerCase() === "act"
                  ? "Composed from the configured knowledge profile for autonomous delivery."
                  : `${liveProvider} · ${liveModel} · generated for this lead`}
              </small>
            </div>
            <span className="provider-output-time">
              {ready ? eventTime(ready) : "Draft recorded"}
            </span>
          </div>
          <blockquote>{lead.draft.reply}</blockquote>
          {lead.draft.fact_ids.length > 0 && (
            <div className="provider-facts">
              <span>FACT REFERENCES</span>
              {lead.draft.fact_ids.map((fact) => (
                <code key={fact}>{fact}</code>
              ))}
            </div>
          )}
        </section>
      )}
      <section className="run-event-timeline" aria-label="Observed run events">
        <div className="run-event-timeline-head">
          <div>
            <span className="section-kicker">PERSISTED EVENT STREAM</span>
            <h4>
              {runEvents.length > 0
                ? "What the system recorded"
                : "Run timeline"}
            </h4>
          </div>
          <span>
            {runEvents.length} event{runEvents.length === 1 ? "" : "s"}
          </span>
        </div>
        {runEvents.length > 0 ? (
          <ol>
            {runEvents.map((event, index) => (
              <li
                key={
                  event.id ?? `${event.event_type}-${event.created_at}-${index}`
                }
              >
                <i aria-hidden="true" />
                <time dateTime={eventDateTime(event)}>{eventTime(event)}</time>
                <strong>{event.event_type.replaceAll("_", " ")}</strong>
              </li>
            ))}
          </ol>
        ) : (
          <div className="run-event-empty">
            <span className="run-event-empty-line" aria-hidden="true">
              <i />
            </span>
            <div>
              <strong>No persisted events for this run</strong>
              <small>
                When a real lead enters the sandbox, backend events will appear
                here in timestamp order.
              </small>
            </div>
            <span className="run-event-empty-state">AWAITING INPUT</span>
          </div>
        )}
      </section>
      <p className="agent-run-map-note">
        {lead
          ? `Lead ${lead.id.slice(0, 8)} · ${runEvents.length} persisted event${runEvents.length === 1 ? "" : "s"}${request && ready ? ` · provider response ${durationLabel(request, ready, now)}` : ""}`
          : "IDLE · No lead or provider call exists in this trace. Start a sandbox run to see actual events arrive."}
      </p>
    </section>
  );
}
