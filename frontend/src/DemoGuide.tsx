import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Circle,
  ExternalLink,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import type { State } from "./types";
type Destination =
  "Connections" | "Preflight" | "Approvals" | "Inbox" | "Overview";
const scenes: {
  title: string;
  line: string;
  instruction: string;
  tab: Destination;
  action: string;
}[] = [
  {
    title: "Prove the wiring",
    line: "An agent can write a reply. Who decides whether it should send it?",
    instruction:
      "Check Flagsmith and test your selected model in Connections before recording. Configured keys alone do not prove connectivity.",
    tab: "Connections",
    action: "Check live connections",
  },
  {
    title: "Earn the launch",
    line: "GoNoGo checks the experiment before a human authorizes the exact change.",
    instruction:
      "Run preflight. Inspect the findings, then propose a launch and approve its exact payload. Setup must be complete first.",
    tab: "Preflight",
    action: "Open preflight",
  },
  {
    title: "Make one decision",
    line: "Vigil drafts. Flagsmith controls autonomy. A human keeps the final say.",
    instruction:
      "Use one sandbox lead. In assist mode, review and approve delivery; then open buyer view and request a demo to record real SDK events.",
    tab: "Inbox",
    action: "Open lead inbox",
  },
  {
    title: "Show the brake",
    line: "Autonomy is useful only when you can stop it—and prove what happened.",
    instruction:
      "Use Stop agent. Show the local block and remote confirmation separately. End on the audit record; inconclusive results stay HOLD.",
    tab: "Overview",
    action: "Show operation evidence",
  },
];
export default function DemoGuide({
  state,
  stale,
  onNavigate,
  onClose,
}: {
  state: State | null;
  stale: boolean;
  onNavigate: (tab: Destination) => void;
  onClose: () => void;
}) {
  const [scene, setScene] = useState(0),
    [elapsed, setElapsed] = useState(0),
    [running, setRunning] = useState(false);
  useEffect(() => {
    if (!running) return;
    const start = Date.now() - elapsed * 1000;
    const id = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - start) / 1000)),
      250,
    );
    return () => clearInterval(id);
  }, [running]);
  const checks = state?.checks ?? [];
  const proofs = [
    {
      name: "Runtime policy",
      ok: !!state && !state.policy.error && !stale,
      detail: stale
        ? "Backend stale"
        : state?.policy.error
          ? "Unavailable"
          : state
            ? `${state.policy.mode} / ${state.policy.enabled ? "enabled" : "disabled"}`
            : "Waiting for backend",
    },
    {
      name: "Preflight record",
      ok: checks.length === 4 && checks.every((c) => c.status === "GO"),
      detail: checks.length
        ? `${checks.filter((c) => c.status === "GO").length}/${checks.length} checks passed (last run)`
        : "Not run",
    },
    {
      name: "Delivery record",
      ok: !!state?.leads.some((l) => l.delivered_at),
      detail: state
        ? `${state.leads.filter((l) => l.delivered_at).length} sandbox replies recorded`
        : "Waiting for backend",
    },
    {
      name: "Stop control",
      ok: !!state?.control.blocked && !stale,
      detail: stale
        ? "Backend stale"
        : state?.control.blocked
          ? state.control.remote_stop_confirmed
            ? "Local + remote confirmed"
            : "Local block; remote unconfirmed"
          : "Not stopped",
    },
  ];
  const active = scenes[scene];
  return (
    <section className="demo-guide" aria-label="Demo rehearsal">
      <div className="demo-guide-head">
        <div>
          <span className="section-kicker">DIRECTOR'S VIEW / TRACK 02</span>
          <h2>One minute. One convincing story.</h2>
        </div>
        <button
          className="demo-close"
          aria-label="Close presentation mode"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <div className="scene-tabs" role="tablist" aria-label="Demo scenes">
        {scenes.map((s, i) => (
          <button
            key={s.title}
            role="tab"
            aria-selected={scene === i}
            aria-controls="demo-scene"
            id={`scene-${i}`}
            onClick={() => setScene(i)}
          >
            <span>0{i + 1}</span>
            {s.title}
          </button>
        ))}
      </div>
      <div
        className="scene-body"
        id="demo-scene"
        role="tabpanel"
        aria-labelledby={`scene-${scene}`}
      >
        <div className="scene-script">
          <span className="section-kicker">SAY THIS</span>
          <blockquote>{active.line}</blockquote>
          <p>{active.instruction}</p>
          <button className="primary" onClick={() => onNavigate(active.tab)}>
            {active.action}
            <ArrowRight size={16} />
          </button>
          {scene === 1 && (
            <button
              className="text-action"
              onClick={() => onNavigate("Approvals")}
            >
              Review approvals
              <ArrowRight size={14} />
            </button>
          )}
        </div>
        <div className="demo-evidence">
          <span className="section-kicker">BACKEND EVIDENCE / NOT A SCORE</span>
          {proofs.map((p) => (
            <div key={p.name}>
              {p.ok ? <Check size={16} /> : <Circle size={16} />}
              <span>
                <strong>{p.name}</strong>
                <small>{p.detail}</small>
              </span>
            </div>
          ))}
          <p>
            Records may predate this rehearsal. Live actions run only through
            the normal controls.
          </p>
        </div>
      </div>
      <div className="rehearsal-controls">
        <div className="rehearsal-clock">
          <strong>
            {String(Math.floor(elapsed / 60)).padStart(2, "0")}:
            {String(elapsed % 60).padStart(2, "0")}
          </strong>
          <span>
            {elapsed > 60
              ? "Over one-minute target"
              : "One-minute rehearsal target"}
          </span>
        </div>
        <button className="secondary" onClick={() => setRunning(!running)}>
          {running ? <Pause size={14} /> : <Play size={14} />}{" "}
          {running ? "Pause timer" : "Start timer"}
        </button>
        <button
          className="demo-close"
          aria-label="Reset rehearsal timer"
          onClick={() => {
            setRunning(false);
            setElapsed(0);
          }}
        >
          <RotateCcw size={16} />
        </button>
        <span className="rehearsal-note">
          Timer only · no automatic actions
        </span>
      </div>
      <details className="reality-card">
        <summary>
          What is live, what is sandboxed, and what remains unverified?
        </summary>
        <div>
          <p>
            <b>Live when connected:</b> Flagsmith policy evaluation, Management
            API changes, SDK event submission, Gemini/OpenAI generation, and
            warehouse result reads.
          </p>
          <p>
            <b>Sandbox:</b> fictional Northstar product facts, test leads, and
            an in-app buyer inbox. No external email or real sales uplift is
            claimed. Queued telemetry is not a warehouse receipt.
          </p>
          <p>
            <b>Submission:</b> pre-event implementation exists. Resolve
            eligibility with organizers; supply a public repository and working
            demo video. This view does not certify compliance.
          </p>
          <a
            href="https://www.wemakedevs.org/hackathons/flagsmith/rules"
            target="_blank"
            rel="noreferrer"
          >
            Official rules <ExternalLink size={12} />
          </a>
          <a
            href="https://www.wemakedevs.org/hackathons/flagsmith/resources"
            target="_blank"
            rel="noreferrer"
          >
            Learning resources <ExternalLink size={12} />
          </a>
        </div>
      </details>
    </section>
  );
}
