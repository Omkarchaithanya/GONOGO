import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Fingerprint,
  Inbox,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Rocket,
  SkipBack,
  SkipForward,
} from "lucide-react";
import Flap from "./Flap";
import type { AuditEvent, Lead, Proposal, State } from "./types";

/*
 * Agent Cockpit: ride along with Vigil.
 *
 * Every visual here is derived from persisted audit events. A run is a flight
 * through eight gates; each event becomes one radio call on the comms loop.
 * Replay re-reveals the recorded events with compressed gaps; it never
 * invents a step, a timing or an outcome.
 */

type GateState = "idle" | "live" | "go" | "call" | "nogo";
type Tone = "go" | "call" | "nogo" | "info" | "live";
type Beat = {
  event: AuditEvent;
  gate: number;
  from: string;
  to?: string;
  text: string;
  tone: Tone;
  state: GateState;
  also?: [number, GateState];
};
export type LaunchFields = {
  name: string;
  company: string;
  segment: "smb" | "enterprise";
  message: string;
};

export const GATES = [
  { key: "inbound", title: "Inbound", sub: "Sandbox inbox" },
  { key: "flagsmith", title: "Flagsmith", sub: "Identity + variant" },
  { key: "policy", title: "Policy gate", sub: "Live autonomy flags" },
  { key: "model", title: "Model", sub: "Provider request" },
  { key: "facts", title: "Fact check", sub: "Grounding + risk" },
  { key: "human", title: "Your call", sub: "Exact-payload key" },
  { key: "delivery", title: "Delivery", sub: "Re-checked, sandboxed" },
  { key: "telemetry", title: "Experiment", sub: "SDK exposure" },
];

const PRESETS: { label: string; fields: Partial<LaunchFields> }[] = [
  {
    label: "Pricing for 40 seats",
    fields: {
      name: "Priya Raman",
      company: "Lumen Freight",
      segment: "smb",
      message:
        "We have 40 sales reps. What would pricing look like, and can we try it before committing?",
    },
  },
  {
    label: "Enterprise security review",
    fields: {
      name: "Daniel Okafor",
      company: "Halcyon Bank",
      segment: "enterprise",
      message:
        "Before we evaluate, we need SSO, audit logs and a security review. Do you support that?",
    },
  },
  {
    label: "Why switch from spreadsheets?",
    fields: {
      name: "Mei Tanaka",
      company: "Brightloop",
      segment: "smb",
      message:
        "Our team tracks onboarding in spreadsheets today. What makes your product better, and is there a free trial?",
    },
  },
];

const det = (event?: AuditEvent): Record<string, unknown> =>
  event?.details &&
  typeof event.details === "object" &&
  !Array.isArray(event.details)
    ? (event.details as Record<string, unknown>)
    : {};
const ms = (event: AuditEvent) => Date.parse(event.created_at);
const short = (value: unknown, n = 10) =>
  typeof value === "string" ? value.slice(0, n) : "";

export function elapsed(value: number) {
  if (!Number.isFinite(value) || value < 0) return "--:--.-";
  const total = value / 1000;
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${seconds.toFixed(1).padStart(4, "0")}`;
}

function span(value: number) {
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value < 1000) return `${Math.round(value)} ms`;
  if (value < 60_000) return `${(value / 1000).toFixed(1)} s`;
  return `${Math.floor(value / 60_000)}m ${Math.round((value % 60_000) / 1000)}s`;
}

/** Translate one persisted event into a radio call. Deterministic, no LLM. */
export function toBeat(
  event: AuditEvent,
  lead: Lead,
  previous: Beat[],
): Beat | null {
  const d = det(event);
  const reached = previous.reduce((max, beat) => Math.max(max, beat.gate), 0);
  switch (event.event_type) {
    case "LEAD_RECEIVED":
      return {
        event,
        gate: 0,
        from: "SANDBOX",
        to: "VIGIL",
        text: `Inbound from ${lead.name} at ${lead.company} (${lead.segment}). Logged to the sandbox inbox.`,
        tone: "info",
        state: "go",
      };
    case "DRAFT_STARTED":
      return {
        event,
        gate: 0,
        from: "VIGIL",
        to: "GONOGO",
        text: "Run armed. Requesting clearance before I touch the model.",
        tone: "info",
        state: "go",
      };
    case "FLAG_ASSIGNMENT_RESOLVED":
      return {
        event,
        gate: 1,
        from: "FLAGSMITH",
        to: "VIGIL",
        text: `Identity evaluated. Variant ${String(d.variant ?? "unavailable")}${d.experiment_id ? `, experiment ${d.experiment_id}` : ", not enrolled"}.`,
        tone: "go",
        state: "go",
      };
    case "POLICY_EVALUATED": {
      const enabled = d.enabled === true;
      const delivery = d.stage === "delivery";
      return {
        event,
        gate: delivery ? 6 : 2,
        from: "POLICY",
        to: "VIGIL",
        text: delivery
          ? `Last-second recheck: autonomy ${String(d.mode)}, delivery ${enabled ? "still enabled" : "disabled"}.`
          : `Autonomy ${String(d.mode)}. Delivery ${enabled ? "enabled. Cleared to call the model" : "disabled. Holding the run"}.`,
        tone: enabled ? "go" : "nogo",
        state: delivery ? (enabled ? "live" : "nogo") : enabled ? "go" : "nogo",
      };
    }
    case "AGENT_REQUEST_STARTED":
      return {
        event,
        gate: 3,
        from: "VIGIL",
        to: String(d.provider ?? "MODEL").toUpperCase(),
        text: `Request out to ${String(d.provider ?? "provider")} · ${String(d.model ?? "model")}. Facts attached, waiting on a structured draft.`,
        tone: "live",
        state: "live",
      };
    case "DRAFT_READY": {
      const started = [...previous]
        .reverse()
        .find((beat) => beat.event.event_type === "AGENT_REQUEST_STARTED");
      const facts = Array.isArray(d.fact_ids) ? (d.fact_ids as string[]) : [];
      return {
        event,
        gate: 4,
        from: String(d.provider ?? "MODEL").toUpperCase(),
        to: "VIGIL",
        text: `Draft back${started ? ` in ${span(ms(event) - ms(started.event))}` : ""}. ${facts.length} fact reference${facts.length === 1 ? "" : "s"}${facts.length ? ` [${facts.join(", ")}]` : ""}. ${d.eligible === true ? "Passes the fact check." : `Needs a human: ${String(d.eligibility_reason ?? "risk flagged")}`}`,
        tone: d.eligible === true ? "go" : "call",
        state: d.eligible === true ? "go" : "call",
        also: [3, "go"],
      };
    }
    case "DRAFT_FAILED":
      return {
        event,
        gate: Math.min(reached + 1, 4),
        from: "GONOGO",
        to: "VIGIL",
        text: `Run aborted: ${String(d.reason ?? "unknown failure")}. Nothing was delivered.`,
        tone: "nogo",
        state: "nogo",
      };
    case "PROPOSAL_CREATED":
      return {
        event,
        gate: 5,
        from: "VIGIL",
        to: "FLIGHT DIR",
        text: `Exact reply sealed with fingerprint ${short(d.fingerprint)}…  Standing by for your key.`,
        tone: "call",
        state: "call",
      };
    case "HUMAN_APPROVED":
      return {
        event,
        gate: 5,
        from: "FLIGHT DIR",
        to: "VIGIL",
        text: `Key turned on fingerprint ${short(d.fingerprint)}…  You are go for delivery.`,
        tone: "go",
        state: "go",
      };
    case "HUMAN_REJECTED":
      return {
        event,
        gate: 5,
        from: "FLIGHT DIR",
        to: "VIGIL",
        text: "Scrubbed. The operator rejected this exact action.",
        tone: "nogo",
        state: "nogo",
      };
    case "DELIVERY_BLOCKED":
      return {
        event,
        gate: 6,
        from: "GONOGO",
        to: "VIGIL",
        text: `Delivery blocked: ${String(d.reason ?? "policy")}.`,
        tone: "nogo",
        state: "nogo",
      };
    case "REPLY_DELIVERED":
      return {
        event,
        gate: 6,
        from: "VIGIL",
        to: "SANDBOX",
        text: `Reply delivered to the sandbox buyer. Authorized by ${String(d.authorization ?? "policy")}${d.variant ? `, variant ${String(d.variant)}` : ""}. Nothing left the sandbox.`,
        tone: "go",
        state: "go",
      };
    case "APPROVAL_EXECUTED":
      return {
        event,
        gate: Math.max(reached, 5),
        from: "GONOGO",
        to: "FLIGHT DIR",
        text: d.error
          ? `Approval execution failed: ${String(d.error)}.`
          : "Approval executed and written to the flight recorder.",
        tone: d.error ? "nogo" : "info",
        state: d.error ? "nogo" : "go",
      };
    case "BUYER_VIEWED":
      return {
        event,
        gate: 7,
        from: "SDK",
        to: "FLAGSMITH",
        text: "Buyer opened the reply. Exposure queued; warehouse receipt not yet confirmed.",
        tone: "go",
        state: "go",
      };
    case "DEMO_REQUESTED":
      return {
        event,
        gate: 7,
        from: "SDK",
        to: "FLAGSMITH",
        text: "Buyer requested a demo. Conversion queued on demo_requested.",
        tone: "go",
        state: "go",
      };
    case "EXPOSURE_UNCERTAIN":
    case "CONVERSION_UNCERTAIN":
      return {
        event,
        gate: 7,
        from: "SDK",
        to: "GONOGO",
        text: "Event outcome uncertain. Not replayed automatically; check Flagsmith first.",
        tone: "nogo",
        state: "nogo",
      };
    default:
      return {
        event,
        gate: reached,
        from: "GONOGO",
        text: event.event_type.replaceAll("_", " ").toLowerCase(),
        tone: "info",
        state: previous.length ? previous[previous.length - 1].state : "idle",
      };
  }
}

function Typed({ text, animate }: { text: string; animate: boolean }) {
  const [count, setCount] = useState(animate ? 0 : text.length);
  useEffect(() => {
    const reduce = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (!animate || reduce) {
      setCount(text.length);
      return;
    }
    setCount(0);
    const step = Math.max(1, Math.ceil(text.length / 40));
    const timer = window.setInterval(() => {
      setCount((value) => {
        if (value + step >= text.length) {
          window.clearInterval(timer);
          return text.length;
        }
        return value + step;
      });
    }, 18);
    return () => window.clearInterval(timer);
  }, [text, animate]);
  return (
    <>
      <span aria-hidden="true">{text.slice(0, count)}</span>
      {count < text.length && <i className="ck-caret" aria-hidden="true" />}
      <span className="sr-only">{text}</span>
    </>
  );
}

const PATH = "M 40 250 C 250 252 300 210 420 168 S 640 70 960 46";

export default function Cockpit({
  state,
  streamConnected,
  busy,
  onLaunch,
  onReview,
  onOpenLead,
}: {
  state: State | null;
  streamConnected: boolean;
  busy: string;
  onLaunch: (fields: LaunchFields) => Promise<Lead | undefined>;
  onReview: (proposal: Proposal) => void;
  onOpenLead: (id: string) => void;
}) {
  const leads = useMemo(
    () =>
      [...(state?.leads ?? [])].sort(
        (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
      ),
    [state?.leads],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const lead = follow
    ? leads[0]
    : (leads.find((l) => l.id === chosen) ?? leads[0]);

  const beats = useMemo(() => {
    if (!lead || !state) return [] as Beat[];
    const out: Beat[] = [];
    state.events
      .filter((event) => det(event).lead_id === lead.id)
      .sort((a, b) => Number(a.id) - Number(b.id))
      .forEach((event) => {
        const beat = toBeat(event, lead, out);
        if (beat) out.push(beat);
      });
    return out;
  }, [lead, state]);

  // Playback: `live` shows everything as it arrives; otherwise `shown` beats.
  const [live, setLive] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [shown, setShown] = useState(0);
  const visible = live ? beats.length : Math.min(shown, beats.length);
  const lastAnimated = useRef<string>("");

  useEffect(() => {
    if (!playing || live) return;
    if (visible >= beats.length) {
      setPlaying(false);
      return;
    }
    const gap =
      visible === 0
        ? 400
        : ms(beats[visible].event) - ms(beats[visible - 1].event);
    const delay = Math.min(Math.max(gap, 320), 2200) / speed;
    const timer = window.setTimeout(() => setShown(visible + 1), delay);
    return () => window.clearTimeout(timer);
  }, [playing, live, visible, beats, speed]);

  const replay = () => {
    setLive(false);
    setShown(0);
    setPlaying(true);
  };
  const pick = (id: string) => {
    const index = leads.findIndex((l) => l.id === id);
    setFollow(index === 0);
    setChosen(id);
    replay();
  };

  const revealed = beats.slice(0, visible);
  const gateStates: GateState[] = GATES.map(() => "idle");
  revealed.forEach((beat) => {
    gateStates[beat.gate] = beat.state;
    if (beat.also) gateStates[beat.also[0]] = beat.also[1];
  });
  const atEnd = visible === beats.length;
  const pending = lead
    ? state?.proposals.find(
        (p) =>
          p.action === "deliver" &&
          p.payload.lead_id === lead.id &&
          p.status === "PENDING",
      )
    : undefined;
  const drafting = lead?.status === "DRAFTING" || lead?.status === "RECEIVED";
  const awaitingReview = Boolean(
    lead && lead.status === "DRAFT" && !lead.delivered_at,
  );
  const reachedGate = revealed.reduce(
    (max, beat) => Math.max(max, beat.gate),
    0,
  );
  // A gate we already passed on the final delivery recheck counts as GO.
  if (
    gateStates[6] === "live" &&
    revealed.some((b) => b.gate === 6 && b.state === "go")
  )
    gateStates[6] = "go";
  if (atEnd && drafting && gateStates[reachedGate] === "go" && reachedGate < 4)
    gateStates[reachedGate + 1] = "live";
  if (atEnd && (pending || awaitingReview) && gateStates[5] === "idle")
    gateStates[5] = "call";
  if (atEnd && pending) gateStates[5] = "call";
  const probeGate = gateStates.reduce(
    (best, value, index) => (value !== "idle" ? index : best),
    0,
  );
  const cleared = gateStates.filter((value) => value === "go").length;

  // Mission telemetry, recomputed for the revealed slice only.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!(live && drafting)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [live, drafting]);
  const first = revealed[0]?.event;
  const last = revealed[revealed.length - 1]?.event;
  const clock = first
    ? (live && drafting ? now : last ? ms(last) : ms(first)) - ms(first)
    : NaN;
  const findType = (type: string) =>
    revealed.find((beat) => beat.event.event_type === type)?.event;
  const requestAt = findType("AGENT_REQUEST_STARTED");
  const readyAt = findType("DRAFT_READY");
  const proposedAt = findType("PROPOSAL_CREATED");
  const approvedAt = findType("HUMAN_APPROVED") ?? findType("HUMAN_REJECTED");
  const latency = requestAt
    ? (readyAt ? ms(readyAt) : live && drafting ? now : NaN) - ms(requestAt)
    : NaN;
  const hold = proposedAt
    ? (approvedAt ? ms(approvedAt) : pending && atEnd ? now : NaN) -
      ms(proposedAt)
    : NaN;
  const variant = det(findType("FLAG_ASSIGNMENT_RESOLVED")).variant;
  const autonomy = det(
    revealed.find(
      (b) =>
        b.event.event_type === "POLICY_EVALUATED" &&
        det(b.event).stage === "draft",
    )?.event,
  ).mode;
  useEffect(() => {
    if (!(pending && atEnd)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [pending, atEnd]);

  // Flight path geometry, measured from the SVG path itself.
  const pathRef = useRef<SVGPathElement>(null);
  const [points, setPoints] = useState<{ x: number; y: number }[]>([]);
  const [length, setLength] = useState(0);
  useLayoutEffect(() => {
    const path = pathRef.current;
    if (!path || typeof path.getTotalLength !== "function") return;
    const total = path.getTotalLength();
    setLength(total);
    setPoints(
      GATES.map((_, i) => {
        const p = path.getPointAtLength(
          (total * (i + 0.15)) / (GATES.length - 0.7),
        );
        return { x: p.x, y: p.y };
      }),
    );
    // Re-measure once the deck replaces the loading placeholder.
  }, [state === null]);
  const target =
    length && points.length
      ? Math.min(1, (probeGate + 0.15) / (GATES.length - 0.7))
      : 0;
  const [progress, setProgress] = useState(0);
  const progressRef = useRef(0);
  useEffect(() => {
    const reduce = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduce) {
      progressRef.current = target;
      setProgress(target);
      return;
    }
    let frame = 0;
    const tick = () => {
      const delta = target - progressRef.current;
      if (Math.abs(delta) < 0.0015) {
        progressRef.current = target;
        setProgress(target);
        return;
      }
      progressRef.current += delta * 0.08;
      setProgress(progressRef.current);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  const probe =
    pathRef.current && length
      ? pathRef.current.getPointAtLength(length * progress)
      : { x: 40, y: 250 };
  const probeTone = gateStates[probeGate];

  // Comms auto-scroll inside its own pane only.
  const logRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [visible, lead?.id]);
  const newestKey = revealed.length
    ? String(revealed[revealed.length - 1].event.id)
    : "";
  const animateNewest = newestKey !== "" && newestKey !== lastAnimated.current;
  useEffect(() => {
    lastAnimated.current = newestKey;
  }, [newestKey]);

  // Launch console.
  const [fields, setFields] = useState<LaunchFields>({
    name: "",
    company: "",
    segment: "smb",
    message: "",
  });
  const [launchError, setLaunchError] = useState("");
  const needsBaseline = Boolean(
    state?.config.experiment_status === "running" &&
    !state.config.baseline_ready,
  );
  const blocked = Boolean(state?.control.blocked);
  const launching = busy === "lead";
  const launchDisabled = !state || !!busy || needsBaseline || blocked;
  const launchReason = !state
    ? "Waiting for the workspace snapshot."
    : blocked
      ? "Delivery is stopped. Request a resume before launching."
      : needsBaseline
        ? "Approve the experiment baseline in Preflight first."
        : launching
          ? "Vigil is flying this run. Watch the gates."
          : "Creates a labeled sandbox lead and runs live Flagsmith + model calls.";
  async function launch(event: FormEvent) {
    event.preventDefault();
    setLaunchError("");
    setFollow(true);
    setLive(true);
    setPlaying(false);
    try {
      await onLaunch(fields);
      setFields({ name: "", company: "", segment: "smb", message: "" });
    } catch (e) {
      setLaunchError((e as Error).message);
    }
  }

  const mode = live
    ? drafting
      ? "LIVE"
      : "LIVE · IDLE"
    : playing
      ? "REPLAY"
      : "PAUSED";
  const verdict = !lead
    ? "STANDBY"
    : gateStates.includes("nogo")
      ? "NO GO"
      : (atEnd && pending) || gateStates.includes("call")
        ? "YOUR CALL"
        : drafting || gateStates.includes("live")
          ? "IN FLIGHT"
          : gateStates[6] === "go"
            ? "DELIVERED"
            : "HOLDING";
  const verdictTone =
    verdict === "NO GO"
      ? "nogo"
      : verdict === "YOUR CALL"
        ? "call"
        : verdict === "DELIVERED" || verdict === "IN FLIGHT"
          ? "go"
          : "neutral";

  if (!state)
    return (
      <section className="cockpit panel ck-loading" aria-busy="true">
        <Radio size={20} />
        <p>Opening the comms loop · loading the flight recorder…</p>
      </section>
    );

  return (
    <div className="cockpit">
      <section className="panel ck-deck" aria-label="Agent cockpit">
        <header className="ck-deck-head">
          <div className="ck-runs" role="tablist" aria-label="Recorded runs">
            {leads.length === 0 && (
              <span className="ck-run-empty">No missions flown yet</span>
            )}
            {leads.slice(0, 12).map((item, index) => (
              <button
                key={item.id}
                role="tab"
                aria-selected={lead?.id === item.id}
                className={`ck-run ${lead?.id === item.id ? "active" : ""} run-${item.status.toLowerCase()}`}
                onClick={() => pick(item.id)}
                title={`${item.name} · ${item.company} · ${item.status}`}
              >
                <i />
                <span>{item.company}</span>
                <small>
                  {index === 0 ? "LATEST" : item.status.replaceAll("_", " ")}
                </small>
              </button>
            ))}
          </div>
          <div className="ck-verdict">
            <span
              className={`ck-mode mode-${mode.split(" ")[0].toLowerCase()}`}
            >
              <i /> {mode}
            </span>
            <Flap
              text={verdict}
              size="sm"
              tone={verdictTone}
              label={`Run verdict: ${verdict}`}
            />
          </div>
        </header>

        <div className="ck-sky" aria-hidden={false}>
          <div className="ck-sky-meta">
            <span className="section-kicker">VIGIL / FLIGHT PATH</span>
            <strong>
              {lead
                ? `${lead.name} · ${lead.company}`
                : "Awaiting first launch"}
            </strong>
            <small>
              {lead
                ? `${cleared}/${GATES.length} gates GO · ${beats.length} recorded call${beats.length === 1 ? "" : "s"}`
                : "Brief Vigil below to fly a real run"}
            </small>
          </div>
          <div className="ck-clock" aria-label="Mission elapsed time">
            <small>MISSION CLOCK</small>
            <b>T+{elapsed(clock)}</b>
          </div>
          <div className="ck-canvas">
            <svg viewBox="0 0 1000 300" aria-hidden="true">
              <defs>
                <linearGradient id="ck-trail" x1="0" x2="1">
                  <stop offset="0" stopColor="#ffb547" stopOpacity="0.1" />
                  <stop offset="1" stopColor="#ffb547" stopOpacity="0.95" />
                </linearGradient>
                <radialGradient id="ck-glow">
                  <stop offset="0" stopColor="#ffd28a" stopOpacity="0.9" />
                  <stop offset="1" stopColor="#ffb547" stopOpacity="0" />
                </radialGradient>
              </defs>
              {[60, 120, 180, 240].map((y) => (
                <line
                  key={y}
                  className="ck-grid"
                  x1="0"
                  x2="1000"
                  y1={y}
                  y2={y}
                />
              ))}
              <path ref={pathRef} className="ck-path" d={PATH} />
              {length > 0 && (
                <path
                  className="ck-path-flown"
                  d={PATH}
                  stroke="url(#ck-trail)"
                  strokeDasharray={`${length * progress} ${length}`}
                />
              )}
              <circle
                className={`ck-probe-glow tone-${probeTone}`}
                cx={probe.x}
                cy={probe.y}
                r="34"
                fill="url(#ck-glow)"
              />
              <circle
                className={`ck-probe tone-${probeTone}`}
                cx={probe.x}
                cy={probe.y}
                r="7"
              />
            </svg>
            <ol className="ck-gates" aria-label="Run gates">
              {GATES.map((gate, index) => {
                const point = points[index];
                const value = gateStates[index];
                return (
                  <li
                    key={gate.key}
                    className={`ck-gate gate-${value} ${index === probeGate && lead ? "here" : ""} ${index % 2 ? "label-below" : ""}`}
                    style={
                      point
                        ? { left: `${point.x / 10}%`, top: `${point.y / 3}%` }
                        : undefined
                    }
                    aria-label={`${index + 1}. ${gate.title}: ${value === "idle" ? "not reached" : value}`}
                  >
                    <span className="ck-ring">
                      <span>{String(index + 1).padStart(2, "0")}</span>
                    </span>
                    <span className="ck-gate-copy">
                      <strong>{gate.title}</strong>
                      <small>
                        {value === "idle"
                          ? gate.sub
                          : value === "live"
                            ? "IN PROGRESS"
                            : value === "call"
                              ? "YOUR CALL"
                              : value === "nogo"
                                ? "NO GO"
                                : "GO"}
                      </small>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>

        <div className="ck-transport" aria-label="Replay controls">
          <div className="ck-buttons">
            <button
              type="button"
              aria-label="Jump to start"
              title="Jump to start"
              disabled={!beats.length}
              onClick={() => {
                setLive(false);
                setPlaying(false);
                setShown(0);
              }}
            >
              <SkipBack size={15} />
            </button>
            <button
              type="button"
              className="ck-play"
              aria-label={playing ? "Pause replay" : "Replay this run"}
              title={playing ? "Pause replay" : "Replay this run"}
              disabled={!beats.length}
              onClick={() => {
                if (playing) setPlaying(false);
                else if (live || visible >= beats.length) replay();
                else setPlaying(true);
              }}
            >
              {playing ? (
                <Pause size={16} />
              ) : live || atEnd ? (
                <RotateCcw size={16} />
              ) : (
                <Play size={16} />
              )}
              <span>
                {playing ? "Pause" : live || atEnd ? "Replay" : "Resume"}
              </span>
            </button>
            <button
              type="button"
              aria-label="Step forward one call"
              title="Step forward one call"
              disabled={live || atEnd}
              onClick={() => {
                setPlaying(false);
                setShown(Math.min(beats.length, visible + 1));
              }}
            >
              <SkipForward size={15} />
            </button>
            <button
              type="button"
              className="ck-speed"
              aria-label={`Replay speed ${speed}x. Change speed`}
              onClick={() => setSpeed(speed === 1 ? 4 : speed === 4 ? 16 : 1)}
            >
              {speed}×
            </button>
            <button
              type="button"
              className={`ck-live ${live ? "on" : ""}`}
              aria-pressed={live}
              onClick={() => {
                setLive(true);
                setPlaying(false);
              }}
            >
              <Radio size={14} /> LIVE
            </button>
          </div>
          <ol className="ck-scrub" aria-label="Recorded calls">
            {beats.map((beat, index) => (
              <li key={String(beat.event.id)}>
                <button
                  type="button"
                  className={`tone-${beat.tone} ${index < visible ? "past" : ""} ${index === visible - 1 ? "now" : ""}`}
                  aria-label={`Jump to call ${index + 1}: ${beat.event.event_type.replaceAll("_", " ")}`}
                  title={`${beat.from}: ${beat.event.event_type.replaceAll("_", " ")}`}
                  onClick={() => {
                    setLive(false);
                    setPlaying(false);
                    setShown(index + 1);
                  }}
                />
              </li>
            ))}
            {!beats.length && (
              <li className="ck-scrub-empty">No recorded calls</li>
            )}
          </ol>
          <span className="ck-transport-note">
            {live
              ? "Following persisted events as they arrive"
              : "Time-compressed replay of recorded events"}
          </span>
        </div>
      </section>

      <div className="ck-lower">
        <section className="panel ck-comms" aria-label="Comms loop">
          <header>
            <span className="section-kicker">COMMS LOOP / FLIGHT RECORDER</span>
            <span className={`ck-stream ${streamConnected ? "on" : ""}`}>
              <i /> {streamConnected ? "STREAM LOCKED" : "POLLING"}
            </span>
          </header>
          <ol ref={logRef} className="ck-log" aria-live="polite">
            {!lead && (
              <li className="ck-line tone-info">
                <span className="ck-t">T+--:--.-</span>
                <span className="ck-who">GONOGO</span>
                <p>
                  Channel open. No mission flown yet. Brief Vigil to launch a
                  real run.
                </p>
              </li>
            )}
            {lead && revealed.length === 0 && (
              <li className="ck-line tone-info">
                <span className="ck-t">T+00:00.0</span>
                <span className="ck-who">GONOGO</span>
                <p>Replay armed. {beats.length} recorded calls queued.</p>
              </li>
            )}
            {revealed.map((beat, index) => {
              const key = String(beat.event.id);
              return (
                <li className={`ck-line tone-${beat.tone}`} key={key}>
                  <span className="ck-t">
                    T+{elapsed(first ? ms(beat.event) - ms(first) : 0)}
                  </span>
                  <span className="ck-who">
                    {beat.from}
                    {beat.to && <em> → {beat.to}</em>}
                  </span>
                  <p>
                    <Typed
                      text={beat.text}
                      animate={index === revealed.length - 1 && animateNewest}
                    />
                  </p>
                </li>
              );
            })}
            {lead && atEnd && drafting && (
              <li className="ck-line tone-live ck-waiting">
                <span className="ck-t">T+{elapsed(clock)}</span>
                <span className="ck-who">VIGIL</span>
                <p>
                  Working
                  <span className="ck-dots">
                    <i />
                    <i />
                    <i />
                  </span>
                </p>
              </li>
            )}
          </ol>
          {lead?.draft?.reply && atEnd && (
            <blockquote className="ck-reply">
              <span className="section-kicker">
                {lead.delivered_at
                  ? "DELIVERED TO SANDBOX BUYER"
                  : "DRAFT ON THE PAD"}
              </span>
              {lead.draft.reply}
            </blockquote>
          )}
        </section>

        <aside className="ck-side">
          <section className="panel ck-telemetry" aria-label="Run telemetry">
            <div>
              <small>MODEL LATENCY</small>
              <b>{span(latency)}</b>
            </div>
            <div>
              <small>HUMAN HOLD</small>
              <b>{span(hold)}</b>
            </div>
            <div>
              <small>VARIANT</small>
              <b>{typeof variant === "string" ? variant : "—"}</b>
            </div>
            <div>
              <small>AUTONOMY</small>
              <b>{typeof autonomy === "string" ? autonomy : "—"}</b>
            </div>
          </section>

          {lead && atEnd && (pending || awaitingReview) && (
            <section className="panel ck-call" aria-live="polite">
              <span className="ck-call-pulse" aria-hidden="true" />
              <div>
                <span className="section-kicker">
                  FLIGHT DIRECTOR · YOUR CALL
                </span>
                <strong>
                  {pending
                    ? "Vigil is holding at the human checkpoint."
                    : "Draft is on the pad, waiting for your review."}
                </strong>
                <p>
                  {pending
                    ? "Inspect the exact payload and its fingerprint, then press and hold the key."
                    : "Open the lead to propose delivery of this exact reply."}
                </p>
              </div>
              {pending ? (
                <button
                  type="button"
                  className="primary"
                  onClick={() => onReview(pending)}
                >
                  <Fingerprint size={16} /> Inspect &amp; turn the key
                </button>
              ) : (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => onOpenLead(lead.id)}
                >
                  <Inbox size={16} /> Open in inbox
                </button>
              )}
            </section>
          )}

          <form className="panel ck-brief" onSubmit={(e) => void launch(e)}>
            <header>
              <span className="section-kicker">BRIEF VIGIL / NEW MISSION</span>
              <strong>Launch a real run and watch it fly.</strong>
            </header>
            <div className="ck-presets" aria-label="Example inbound questions">
              {PRESETS.map((preset) => (
                <button
                  type="button"
                  key={preset.label}
                  onClick={() =>
                    setFields({ ...fields, ...preset.fields } as LaunchFields)
                  }
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="ck-row">
              <label>
                Name
                <input
                  required
                  maxLength={80}
                  value={fields.name}
                  placeholder="Alex Chen"
                  onChange={(e) =>
                    setFields({ ...fields, name: e.target.value })
                  }
                />
              </label>
              <label>
                Company
                <input
                  required
                  maxLength={100}
                  value={fields.company}
                  placeholder="Northstar"
                  onChange={(e) =>
                    setFields({ ...fields, company: e.target.value })
                  }
                />
              </label>
            </div>
            <label>
              Segment
              <select
                value={fields.segment}
                onChange={(e) =>
                  setFields({
                    ...fields,
                    segment: e.target.value as LaunchFields["segment"],
                  })
                }
              >
                <option value="smb">Small business</option>
                <option value="enterprise">Enterprise · assist cap</option>
              </select>
            </label>
            <label>
              Inbound question
              <textarea
                required
                rows={3}
                maxLength={4000}
                value={fields.message}
                placeholder="Ask about pricing, a trial, or a demo…"
                onChange={(e) =>
                  setFields({ ...fields, message: e.target.value })
                }
              />
            </label>
            {launchError && (
              <p className="ck-error" role="alert">
                {launchError}
              </p>
            )}
            <button className="primary full" disabled={launchDisabled}>
              <Rocket size={16} className={launching ? "ck-rocket-live" : ""} />
              {launching ? "Run in flight…" : "Launch run"}
            </button>
            <small className="ck-brief-note">{launchReason}</small>
          </form>
        </aside>
      </div>
    </div>
  );
}
