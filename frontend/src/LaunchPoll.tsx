import { ArrowRight, Fingerprint, Flag, Radio, RefreshCw } from "lucide-react";
import Flap from "./Flap";
import type { Check, Health, State } from "./types";

type Destination = "Connections" | "Inbox" | "Preflight" | "Approvals";
type Tone = "go" | "nogo" | "hold" | "neutral" | "call";

type Station = {
  key: string;
  call: string;
  role: string;
  word: string;
  tone: Tone;
  detail: string;
};

const STATION_META: Record<string, { call: string; role: string }> = {
  IDENTITY: { call: "IDENTITY", role: "Stable experiment identity" },
  TELEMETRY: { call: "TELEMETRY", role: "Exposure + metric events" },
  POLICY: { call: "POLICY", role: "Autonomy ceiling + stop" },
  DATA_READINESS: { call: "DATA", role: "Warehouse + results" },
};
const ORDER = ["IDENTITY", "TELEMETRY", "POLICY", "DATA_READINESS"];

function fromCheck(station: string, check?: Check): Station {
  const meta = STATION_META[station];
  const finding =
    check?.findings.find((f) => f.status === "NO_GO") ?? check?.findings[0];
  const status = check?.status ?? "";
  return {
    key: station,
    call: meta.call,
    role: meta.role,
    word:
      status === "GO"
        ? "GO"
        : status === "NO_GO"
          ? "NO GO"
          : status
            ? "HOLD"
            : "----",
    tone:
      status === "GO"
        ? "go"
        : status === "NO_GO"
          ? "nogo"
          : status
            ? "hold"
            : "neutral",
    detail: finding?.message ?? "Awaiting poll.",
  };
}

export default function LaunchPoll({
  state,
  health,
  stale,
  polling,
  pending,
  next,
  ctaLabel,
  onPoll,
  onNavigate,
  agent,
}: {
  state: State | null;
  health: Health | null;
  stale: boolean;
  polling: boolean;
  pending: number;
  next: Destination;
  ctaLabel: string;
  onPoll: () => void;
  onNavigate: (tab: Destination) => void;
  agent: { word: string; tone: Tone; detail: string; model: string };
}) {
  const checks = state?.checks ?? [];
  const byStation = new Map(checks.map((c) => [c.station, c]));
  const policyKnown = !!state && !state.policy.error && !stale;
  const flagsmith: Station = {
    key: "FLAGSMITH",
    call: "FLAGSMITH",
    role: "Live runtime flags",
    word: !health?.services.flagsmith
      ? "NO KEY"
      : policyKnown
        ? state!.policy.enabled
          ? "GO"
          : "NO GO"
        : "----",
    tone: !health?.services.flagsmith
      ? "nogo"
      : policyKnown
        ? state!.policy.enabled
          ? "go"
          : "nogo"
        : "neutral",
    detail: policyKnown
      ? `vigil_enabled ${state!.policy.enabled ? "on" : "off"} · vigil_autonomy = ${state!.policy.mode}`
      : (state?.policy.error ?? "Runtime policy not read yet."),
  };
  const blocked = !!state?.control.blocked;
  const drafts =
    state?.leads.filter((l) => l.status === "DRAFT" && !l.delivered_at)
      .length ?? 0;
  const waiting = pending + drafts;
  const director: Station = {
    key: "DIRECTOR",
    call: "FLIGHT DIR",
    role: "You · the human checkpoint",
    word: blocked ? "STOP" : waiting ? "YOUR CALL" : "STANDBY",
    tone: blocked ? "nogo" : waiting ? "call" : "neutral",
    detail: blocked
      ? "Delivery is stopped locally. Resume needs an approved proposal."
      : pending
        ? `${pending} action${pending === 1 ? "" : "s"} wait for your key.`
        : drafts
          ? `${drafts} Vigil draft${drafts === 1 ? "" : "s"} wait for your review in the Inbox.`
          : "Nothing changes in Flagsmith without your approval.",
  };
  const vigil: Station = {
    key: "VIGIL",
    call: "VIGIL AI",
    role: agent.model,
    word: agent.word,
    tone: agent.tone,
    detail: agent.detail,
  };
  const stations = [
    flagsmith,
    vigil,
    ...ORDER.map((s) => fromCheck(s, byStation.get(s))),
    director,
  ];
  const polled = ORDER.filter((s) => byStation.has(s));
  const goCount = ORDER.filter((s) => byStation.get(s)?.status === "GO").length;
  const verdict = blocked
    ? "STOP"
    : polled.length !== 4
      ? "STANDBY"
      : ORDER.some((s) => byStation.get(s)?.status === "NO_GO")
        ? "NO GO"
        : goCount === 4
          ? "GO"
          : "HOLD";
  const verdictTone: Tone =
    verdict === "GO"
      ? "go"
      : verdict === "NO GO" || verdict === "STOP"
        ? "nogo"
        : verdict === "HOLD"
          ? "hold"
          : "neutral";
  const blocker = ORDER.map((s) => byStation.get(s)).find(
    (c) => c && c.status !== "GO",
  );
  const blockerText = blocker
    ? `${STATION_META[blocker.station].call}: ${
        (
          blocker.findings.find((f) => f.status === "NO_GO") ??
          blocker.findings[0]
        )?.message ?? blocker.status
      }`
    : "";
  const checkedAt = checks[0]?.checked_at;
  const pollKey = checkedAt ?? "none";

  return (
    <section
      className={`launch-poll poll-${verdictTone}`}
      aria-labelledby="poll-title"
    >
      <header className="poll-head">
        <div className="poll-title">
          <span className="poll-kicker">
            <Radio size={13} /> GO / NO-GO POLL · EXPERIMENT{" "}
            {state?.config.experiment_id ?? "—"}
          </span>
          <h2 id="poll-title">
            Every station calls it.
            <br />
            <em>You turn the key.</em>
          </h2>
          <p>
            Before Vigil touches a live Flagsmith experiment, each station
            reports from real data. One NO GO holds the launch. No result is
            ever simulated.
          </p>
        </div>
        <div className="poll-verdict" aria-live="polite">
          <span className="poll-label">LAUNCH VERDICT</span>
          <Flap
            key={`v-${pollKey}-${verdict}`}
            text={verdict}
            size="lg"
            tone={verdictTone}
            label={`Launch verdict: ${verdict}`}
          />
          <span className="poll-tally">
            {polled.length === 4
              ? `${goCount} of 4 stations GO`
              : "Stations not polled yet"}
            {checkedAt &&
              ` · polled ${new Date(checkedAt).toLocaleTimeString("en-IN", {
                timeZone: "Asia/Kolkata",
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })} IST`}
          </span>
          {blockerText && <span className="poll-blocker">{blockerText}</span>}
        </div>
      </header>

      <ol className="poll-stations" key={pollKey}>
        {stations.map((station, index) => (
          <li
            key={station.key}
            className={`poll-station tone-${station.tone}`}
            style={{ animationDelay: `${index * 110}ms` }}
          >
            <div className="station-top">
              <span className="station-index">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className={`station-lamp lamp-${station.tone}`} />
            </div>
            <span className="station-call">
              {station.key === "FLAGSMITH" && <Flag size={12} />}
              {station.key === "DIRECTOR" && <Fingerprint size={12} />}
              {station.call}
            </span>
            <Flap
              key={`${pollKey}-${station.word}`}
              text={station.word}
              size="sm"
              tone={station.tone}
              label={`${station.call}: ${station.word}`}
            />
            <span className="station-role">{station.role}</span>
            <p className="station-detail" title={station.detail}>
              {station.detail}
            </p>
          </li>
        ))}
      </ol>

      <footer className="poll-actions">
        <button
          className="poll-run"
          onClick={onPoll}
          disabled={polling || !health?.services.flagsmith}
        >
          <RefreshCw size={16} className={polling ? "spin" : ""} />
          {polling ? "Polling stations…" : "Poll the stations"}
        </button>
        <button className="primary" onClick={() => onNavigate(next)}>
          {ctaLabel}
          <ArrowRight size={17} />
        </button>
        <button className="text-action" onClick={() => onNavigate("Preflight")}>
          Inspect every finding <ArrowRight size={14} />
        </button>
      </footer>
    </section>
  );
}
