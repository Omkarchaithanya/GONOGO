import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Activity,
  Radio,
  Presentation,
  ArrowRight,
  Check,
  CheckCheck,
  ChevronRight,
  CircleHelp,
  Clock3,
  FileText,
  Gauge,
  Fingerprint,
  Inbox,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  PlugZap,
  Moon,
  Plus,
  RefreshCw,
  ShieldCheck,
  Square,
  Terminal,
  TriangleAlert,
  X,
} from "lucide-react";
import { api, AuthRequiredError, initializeSession } from "./api";
import Cockpit from "./Cockpit";
import type { LaunchFields } from "./Cockpit";
import Connections from "./Connections";
import Overview from "./Overview";
import AgentRunMap from "./AgentRunMap";
import DemoGuide from "./DemoGuide";
import HoldToArm from "./HoldToArm";
import type {
  AuditEvent,
  Brief,
  Health,
  Lead,
  Proposal,
  Snapshot,
  State,
} from "./types";

type Tab =
  | "Overview"
  | "Cockpit"
  | "Connections"
  | "Inbox"
  | "Preflight"
  | "Approvals"
  | "Morning Brief";
const tabs = [
  { name: "Overview" as Tab, icon: Radio },
  { name: "Cockpit" as Tab, icon: Gauge },
  { name: "Connections" as Tab, icon: PlugZap },
  { name: "Inbox" as Tab, icon: Inbox },
  { name: "Preflight" as Tab, icon: ShieldCheck },
  { name: "Approvals" as Tab, icon: Fingerprint },
  { name: "Morning Brief" as Tab, icon: FileText },
];
const time = (value?: string) =>
  value
    ? new Date(value).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }) + " IST"
    : "—";
const label = (value: string) => value.replaceAll("_", " ");
const json = (value: unknown) => JSON.stringify(value, null, 2);
const slug = (name: Tab) => name.toLowerCase().replaceAll(" ", "-");
const route = () => {
  const [path, id] = window.location.hash.replace(/^#\/?/, "").split("/");
  const found = tabs.find((item) => slug(item.name) === path.toLowerCase());
  let lead: string | null = null;
  if (id) {
    try {
      lead = decodeURIComponent(id);
    } catch {
      lead = null;
    }
  }
  return {
    tab: found?.name ?? "Overview",
    lead,
  };
};
const titleCase = (value: string) =>
  label(value)
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

function Badge({ value }: { value: string }) {
  const v = value.toLowerCase();
  const color = [
    "go",
    "executed",
    "delivered",
    "converted",
    "running",
    "rollout_candidate",
    "ready",
  ].includes(v)
    ? "good"
    : [
          "failed",
          "no_go",
          "no-go",
          "blocked",
          "rejected",
          "stop_recommended",
          "expired",
        ].includes(v)
      ? "bad"
      : ["pending", "hold", "unknown", "draft", "drafted"].includes(v)
        ? "warn"
        : "neutral";
  return (
    <span className={`badge ${color}`}>
      <span />
      {label(value)}
    </span>
  );
}
function Empty({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
function Spinner() {
  return <LoaderCircle size={16} className="spin" />;
}

export default function App() {
  const [health, setHealth] = useState<Health | null>(null),
    [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [state, setState] = useState<State | null>(null),
    [tab, setTab] = useState<Tab>(() => route().tab),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState("");
  const [newLead, setNewLead] = useState(false),
    [selected, setSelected] = useState<string | null>(() => route().lead),
    [audit, setAudit] = useState(false),
    [connected, setConnected] = useState(false),
    [stopping, setStopping] = useState(false);
  const [brief, setBrief] = useState<Brief | null>(null),
    [buyer, setBuyer] = useState(false),
    [exposed, setExposed] = useState<Set<string>>(new Set()),
    [exposureError, setExposureError] = useState("");
  const [review, setReview] = useState<Proposal | null>(null),
    [ack, setAck] = useState(false),
    [mode, setMode] = useState("assist");
  const [presenting, setPresenting] = useState(false);
  const [syncedAt, setSyncedAt] = useState<string>();
  const [syncError, setSyncError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const refreshInFlight = useRef(false);
  const refreshQueued = useRef(false);
  const requestKey = useRef(crypto.randomUUID());
  const mainRef = useRef<HTMLElement>(null);
  const previousTab = useRef(tab);
  const navigate = useCallback((name: Tab, leadId?: string | null) => {
    setTab(name);
    if (leadId !== undefined) setSelected(leadId);
    setError("");
    const path = `#/${slug(name)}${
      name === "Inbox" && leadId ? `/${encodeURIComponent(leadId)}` : ""
    }`;
    if (window.location.hash !== path) {
      window.history.pushState(null, "", path);
    }
  }, []);
  const refresh = useCallback(async () => {
    if (refreshInFlight.current) {
      refreshQueued.current = true;
      return;
    }
    refreshInFlight.current = true;
    try {
      const [result, status] = await Promise.all([
        api<State>("/api/state"),
        api<Health>("/api/health"),
      ]);
      setState(result);
      setHealth(status);
      setSyncedAt(new Date().toISOString());
      setSyncError(false);
      setRetrying(false);
    } catch (e) {
      if (e instanceof AuthRequiredError) setAuthRequired(true);
      setSyncError(true);
      setRetrying(true);
    } finally {
      refreshInFlight.current = false;
      if (refreshQueued.current) {
        refreshQueued.current = false;
        window.setTimeout(() => void refresh(), 0);
      }
    }
  }, []);
  useEffect(() => {
    async function boot() {
      try {
        await initializeSession();
        setHealth(await api<Health>("/api/health"));
      } catch (e) {
        if (e instanceof AuthRequiredError) setAuthRequired(true);
        else setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    }
    void boot();
  }, []);
  useEffect(() => {
    if (loading || authRequired) return;
    void refresh();
    const source = new EventSource("/api/events");
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    source.addEventListener("update", () => void refresh());
    source.addEventListener("activity", (message) => {
      try {
        const event = JSON.parse(
          (message as MessageEvent<string>).data,
        ) as AuditEvent;
        if (
          event &&
          (typeof event.id === "number" || typeof event.id === "string") &&
          typeof event.event_type === "string" &&
          typeof event.created_at === "string"
        ) {
          setState((current) => {
            if (!current) return current;
            const events = [
              event,
              ...current.events.filter(
                (item) => String(item.id) !== String(event.id),
              ),
            ]
              .sort((a, b) => Number(b.id) - Number(a.id))
              .slice(0, 100);
            return { ...current, events };
          });
        }
      } catch {
        // A malformed stream frame must not break the snapshot polling path.
      }
    });
    return () => {
      source.close();
    };
  }, [loading, authRequired, refresh]);
  useEffect(() => {
    if (loading || authRequired) return;
    const interval = window.setInterval(
      () => void refresh(),
      retrying ? 3000 : 15000,
    );
    return () => clearInterval(interval);
  }, [loading, authRequired, refresh, retrying]);
  useEffect(() => {
    const onPopState = () => {
      const next = route();
      setTab(next.tab);
      setSelected(next.lead);
      setBuyer(false);
      setExposureError("");
      setError("");
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("hashchange", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("hashchange", onPopState);
    };
  }, []);
  useEffect(() => {
    const path = `#/${slug(tab)}${
      tab === "Inbox" && selected ? `/${encodeURIComponent(selected)}` : ""
    }`;
    if (window.location.hash !== path) {
      window.history.replaceState(null, "", path);
    }
  }, [tab, selected]);
  useEffect(() => {
    if (previousTab.current === tab) return;
    previousTab.current = tab;
    window.scrollTo({ top: 0, behavior: "auto" });
    mainRef.current?.focus({ preventScroll: true });
  }, [tab]);
  const action = async (
    name: string,
    path: string,
    body: unknown = {},
    success = "",
  ) => {
    setBusy(name);
    setError("");
    setNotice("");
    try {
      const result = await api(path, body);
      await refresh();
      if (success) setNotice(success);
      return result;
    } catch (e) {
      setError((e as Error).message);
      await refresh();
      throw e;
    } finally {
      setBusy("");
    }
  };
  const run = (name: string, path: string, body: unknown = {}, success = "") =>
    void action(name, path, body, success).catch(() => {});
  const propose = (body: Record<string, unknown>) =>
    run(
      "proposal",
      "/api/proposals",
      body,
      "Proposal created. Review its exact payload in Approvals.",
    );
  const leads = state?.leads ?? [],
    proposals = state?.proposals ?? [],
    pending = proposals.filter((p) => p.status.toLowerCase() === "pending");
  const orderedProposals = [...proposals].sort((a, b) => {
    const aPending = a.status.toLowerCase() === "pending" ? 0 : 1;
    const bPending = b.status.toLowerCase() === "pending" ? 0 : 1;
    return (
      aPending - bPending ||
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  });
  const lead = leads.find((l) => l.id === selected) ?? leads[0];
  const pendingDelivery = lead
    ? proposals.find(
        (p) =>
          p.action === "deliver" &&
          p.payload.lead_id === lead.id &&
          p.status.toLowerCase() === "pending",
      )
    : undefined;
  const enrolled = Boolean(lead?.experiment_id && lead?.variant_key);
  const exposureUncertain = lead?.exposure_status === "UNCERTAIN";
  const exposureSubmitting = lead?.exposure_status === "SUBMITTING";
  const conversionUncertain = lead?.conversion_status === "UNCERTAIN";
  const conversionSubmitting = lead?.conversion_status === "SUBMITTING";
  const experimentStatus = state?.config.experiment_status;
  const experimentLive = experimentStatus === "running";
  const experimentEndable = ["running", "paused"].includes(
    experimentStatus ?? "",
  );
  const reviewExpired = review
    ? new Date(review.expires_at).getTime() <= Date.now()
    : false;
  const activeRunLead =
    busy === "lead"
      ? leads.find((item) => item.status === "DRAFTING")
      : undefined;
  const latest = state?.snapshots?.[0];
  const launchReady = Boolean(
    state?.checks.length === 4 &&
    state.checks.every((check) => check.status === "GO"),
  );
  const selectLead = (id: string) => {
    navigate("Inbox", id);
    setBuyer(false);
    setExposureError("");
  };
  async function openBuyer(item: Lead) {
    setBuyer(true);
    setExposureError("");
    if (
      exposed.has(item.id) ||
      item.exposure_at ||
      !item.experiment_id ||
      !item.variant_key ||
      ["UNCERTAIN", "SUBMITTING"].includes(item.exposure_status ?? "")
    ) {
      return;
    }
    try {
      await action("exposure", `/api/leads/${item.id}/exposure`);
      setExposed((old) => new Set(old).add(item.id));
    } catch (e) {
      setExposureError((e as Error).message);
    }
  }
  async function stop() {
    setStopping(true);
    setError("");
    try {
      await api("/api/emergency-stop", {});
      await refresh();
      setNotice("Delivery blocked locally. Remote stop status is shown below.");
    } catch (e) {
      setError((e as Error).message);
      await refresh();
    } finally {
      setStopping(false);
    }
  }
  async function showBrief() {
    setBrief(null);
    navigate("Morning Brief");
    setBusy("brief");
    try {
      setBrief(await api<Brief>("/api/brief"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function createLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      const created = (await action(
        "lead",
        "/api/leads",
        {
          name: data.get("name"),
          company: data.get("company"),
          segment: data.get("segment"),
          message: data.get("message"),
          idempotency_key: requestKey.current,
        },
        "Lead received. Vigil’s result is available in the inbox.",
      )) as Lead;
      setSelected(created.id);
      setBuyer(false);
      requestKey.current = crypto.randomUUID();
      setNewLead(false);
    } catch {
      /* Preserve form and idempotency key for a safe retry. */
    }
  }
  async function launchLead(fields: LaunchFields) {
    const created = (await action(
      "lead",
      "/api/leads",
      { ...fields, idempotency_key: requestKey.current },
      "Run complete. Every call is on the comms loop.",
    )) as Lead;
    requestKey.current = crypto.randomUUID();
    setSelected(created.id);
    return created;
  }
  async function approve() {
    if (!review) return;
    try {
      const result = (await action(
        "approve",
        `/api/approvals/${review.id}/approve`,
        { fingerprint: review.fingerprint },
        "Approval processed. Check the execution record for the result.",
      )) as Proposal;
      setReview(result);
      if (result.status !== "EXECUTED") {
        setNotice("");
        setError(
          result.error ||
            `Action ${result.status.toLowerCase()}. Inspect its execution record.`,
        );
      }
      setAck(false);
    } catch {
      /* Keep the exact proposal visible. */
    }
  }
  if (loading)
    return (
      <div className="boot">
        <Spinner />
        <span>Connecting to Mission Control</span>
      </div>
    );
  if (authRequired)
    return (
      <div className="login-screen">
        <div className="login-card">
          <Brand />
          <h1>Mission Control</h1>
          <p>
            Autonomous GTM operations with human approval. Sign in with your
            Manus account to open this workspace.
          </p>
          <a className="primary login-button" href="/api/auth/login">
            <LockKeyhole size={16} />
            Sign in with Manus
          </a>
          <small>
            Access is limited to this workspace. Sessions last one year and can
            be cleared at any time.
          </small>
        </div>
      </div>
    );
  return (
    <div className={`app-shell ${presenting ? "presenting" : ""}`}>
      <button
        className="skip-link"
        onClick={() => {
          mainRef.current?.focus();
          mainRef.current?.scrollIntoView({ block: "start" });
        }}
      >
        Skip to content
      </button>
      <aside className="sidebar">
        <Brand />
        <div className="workspace-label">
          WORKSPACE <span>LIVE</span>
        </div>
        <nav aria-label="Main navigation">
          {tabs.map(({ name, icon: Icon }) => (
            <button
              key={name}
              aria-label={name}
              aria-current={tab === name ? "page" : undefined}
              title={name}
              className={tab === name ? "nav-item active" : "nav-item"}
              onClick={() =>
                name === "Morning Brief"
                  ? void showBrief()
                  : navigate(name, name === "Inbox" ? selected : undefined)
              }
            >
              <Icon size={18} />
              <span>{name}</span>
              {name === "Approvals" && pending.length > 0 && (
                <b>{pending.length}</b>
              )}
              {name === "Inbox" && leads.length > 0 && (
                <small>{leads.length}</small>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="agent-card">
            <div className="agent-avatar">
              <Moon size={20} />
              <span className="agent-indicator" />
            </div>
            <div>
              <strong>Vigil</strong>
              <p>{state?.config.provider ?? "Provider not loaded"}</p>
            </div>
            <span className="tiny-label">AI</span>
          </div>
          <button
            className="nav-item"
            aria-label="Flight recorder"
            title="Flight recorder"
            onClick={() => setAudit(true)}
          >
            <Terminal size={17} />
            <span>Flight recorder</span>
            <ChevronRight size={14} />
          </button>
          {health?.auth && (
            <button
              className="nav-item"
              aria-label="Sign out"
              title="Sign out"
              onClick={() =>
                void fetch("/api/auth/logout", {
                  method: "POST",
                  credentials: "same-origin",
                }).finally(() => window.location.reload())
              }
            >
              <LogOut size={17} />
              <span>Sign out</span>
            </button>
          )}
          <div className="environment">
            <span className={`dot ${connected ? "" : "dim"}`} />
            {connected
              ? "Live event stream connected"
              : "Reconnecting event stream"}
            <small>
              {state?.events[0]
                ? `Latest · ${label(state.events[0].event_type)} · ${time(state.events[0].created_at)}`
                : "Waiting for the first persisted event"}
            </small>
          </div>
        </div>
      </aside>
      <main className="main" id="main-content" ref={mainRef} tabIndex={-1}>
        <header className="topbar">
          <div>
            <span className="muted">Workspace</span>
            <ChevronRight size={13} />
            <strong>{tab}</strong>
          </div>
          <div className="topbar-right">
            <button
              className="presentation-button"
              aria-pressed={presenting}
              aria-label={
                presenting ? "Exit presentation mode" : "Present demo"
              }
              title={presenting ? "Exit presentation mode" : "Present demo"}
              onClick={() => setPresenting(!presenting)}
            >
              <Presentation size={16} />
              <span>{presenting ? "Exit presentation" : "Present demo"}</span>
            </button>
            <span className="sandbox-chip">SANDBOX ENVIRONMENT</span>
            <button
              className="stop-button"
              onClick={() => void stop()}
              disabled={stopping || state?.control.blocked}
              title={
                state?.control.blocked
                  ? "Delivery is already blocked"
                  : "Emergency stop: block delivery and request a remote stop"
              }
            >
              {stopping ? (
                <Spinner />
              ) : (
                <Square size={12} fill="currentColor" />
              )}
              {state?.control.blocked ? "Agent stopped" : "Stop agent"}
            </button>
          </div>
        </header>
        <div className="content">
          <div
            className={`page-heading ${tab === "Overview" ? "page-heading-overview" : ""}`}
          >
            <div>
              <p className="eyebrow">GO / NO-GO OPERATIONS</p>
              <h1>
                {tab === "Overview"
                  ? "Autonomy. With a human at the helm."
                  : tab === "Cockpit"
                    ? "Ride along with Vigil."
                    : tab === "Connections"
                      ? "Your stack. One control room."
                      : tab === "Inbox"
                        ? "The night shift, under control."
                        : tab === "Preflight"
                          ? "Evidence before ignition."
                          : tab === "Approvals"
                            ? "You hold the launch key."
                            : "A clear start to your morning."}
              </h1>
              <p>
                {tab === "Overview"
                  ? "A live workspace for agent decisions, controlled experiments, and the evidence in between."
                  : tab === "Cockpit"
                    ? "Every gate, every radio call, every decision, live as it happens or replayed from the flight recorder."
                    : tab === "Connections"
                      ? "Connect your control plane and choose the intelligence behind your agent."
                      : tab === "Inbox"
                        ? "Vigil handles the conversation. You decide how far it goes."
                        : tab === "Preflight"
                          ? "Four checks. One launch decision. Every finding is inspectable."
                          : tab === "Approvals"
                            ? "Review the exact action before anything changes."
                            : "What happened, what was held, and what needs your attention."}
              </p>
            </div>
            <div className="heading-actions">
              {tab === "Inbox" ? (
                <button
                  className="primary"
                  disabled={
                    state?.config.experiment_status === "running" &&
                    !state.config.baseline_ready
                  }
                  title={
                    state?.config.experiment_status === "running" &&
                    !state.config.baseline_ready
                      ? "Approve the local experiment baseline in Preflight before adding a lead"
                      : undefined
                  }
                  onClick={() => setNewLead(true)}
                >
                  <Plus size={17} />
                  New test lead
                </button>
              ) : tab === "Preflight" ? (
                <button
                  className="primary"
                  disabled={!!busy}
                  onClick={() =>
                    run(
                      "preflight",
                      "/api/preflight",
                      {},
                      "Preflight complete. Review all four stations.",
                    )
                  }
                >
                  {busy === "preflight" ? <Spinner /> : <RefreshCw size={16} />}
                  Run preflight
                </button>
              ) : tab === "Morning Brief" ? (
                <button
                  className="secondary"
                  onClick={() => void showBrief()}
                  disabled={!!busy}
                >
                  <RefreshCw size={16} />
                  Refresh brief
                </button>
              ) : null}
            </div>
          </div>
          <div
            className={`sync-strip ${syncError ? "stale" : ""}`}
            role="status"
          >
            <span>
              <i className={`dot ${connected && !syncError ? "" : "dim"}`} />
              {syncError
                ? "Backend unreachable  -  showing last received data"
                : !state
                  ? connected
                    ? "Live feed connected · loading workspace snapshot"
                    : "Connecting to live workspace · retrying every " +
                      (retrying ? "3" : "15") +
                      " seconds"
                  : connected
                    ? state.events[0]
                      ? `Live event stream · latest persisted activity: ${label(state.events[0].event_type)}`
                      : "Live event stream connected · waiting for persisted activity"
                    : "Event stream reconnecting  -  polling every " +
                      (retrying ? "3" : "15") +
                      " seconds"}
            </span>
            <span>
              {syncedAt
                ? `Last snapshot received ${time(syncedAt)}`
                : "Waiting for backend"}
              <button
                className="sync-refresh"
                aria-label="Refresh dashboard"
                onClick={() => void refresh()}
              >
                <RefreshCw size={14} />
              </button>
            </span>
          </div>
          {error && (
            <div role="alert" className="alert error">
              <TriangleAlert size={18} />
              <span>{error}</span>
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div role="status" className="alert success">
              <Check size={17} />
              <span>{notice}</span>
              <button
                aria-label="Dismiss notification"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {health && !health.configured && (
            <div className="alert warning">
              <CircleHelp size={18} />
              <span>
                {[
                  !health.services.flagsmith && "Flagsmith",
                  !health.services.agent &&
                    (health.provider === "openai"
                      ? "OpenAI agent"
                      : "Gemini agent"),
                ]
                  .filter(Boolean)
                  .join(" and ")}{" "}
                credentials are missing. Configured credentials still need live
                verification in Connections. Results are never simulated.
              </span>
            </div>
          )}
          {state?.control.blocked && (
            <div className="block-banner">
              <div className="block-symbol">
                <Square size={15} fill="currentColor" />
              </div>
              <div>
                <strong>Delivery is stopped</strong>
                <p>
                  {state.control.reason || "Local delivery block is active."} ·
                  Flagsmith stop{" "}
                  {state.control.remote_stop_confirmed
                    ? "confirmed"
                    : "not confirmed"}
                </p>
              </div>
              <button
                className="secondary"
                disabled={!!busy}
                onClick={() => propose({ action: "resume" })}
              >
                Request resume
                <ArrowRight size={14} />
              </button>
            </div>
          )}
          {presenting && (
            <DemoGuide
              state={state}
              stale={syncError}
              onNavigate={(name) => navigate(name)}
              onClose={() => setPresenting(false)}
            />
          )}
          {tab === "Overview" && (
            <Overview
              state={state}
              health={health}
              stale={syncError}
              streamConnected={connected}
              onNavigate={(name) => navigate(name)}
              onAudit={() => setAudit(true)}
              onStartRun={() => {
                navigate("Inbox");
                setNewLead(true);
              }}
              polling={busy === "preflight"}
              onPoll={() =>
                run(
                  "preflight",
                  "/api/preflight",
                  {},
                  "Poll complete. Every station reported from live data.",
                )
              }
            />
          )}
          <section className="metrics" aria-label="Current operation status">
            <Metric
              title="AGENT AUTONOMY"
              value={
                !state
                  ? " - "
                  : state.policy.error
                    ? "Unavailable"
                    : state.policy.mode
              }
              icon={<ShieldCheck size={17} />}
              note={
                !state
                  ? "Reading live Flagsmith policy"
                  : state.policy.error
                    ? "Flag evaluation unavailable"
                    : state.policy.enabled
                      ? "Runtime flag enabled"
                      : "Runtime flag disabled"
              }
              color="green"
            />
            <Metric
              title="HUMAN CHECKPOINT"
              value={state ? String(pending.length) : " - "}
              icon={<Fingerprint size={17} />}
              note={`Action${pending.length === 1 ? "" : "s"} pending approval`}
            />
            <Metric
              title="SANDBOX DELIVERIES"
              value={
                state
                  ? String(leads.filter((l) => l.delivered_at).length)
                  : " - "
              }
              icon={<Inbox size={17} />}
              note={
                !state
                  ? "Loading sandbox inbox"
                  : `${leads.filter((l) => l.conversion_at).length} demo request${
                      leads.filter((l) => l.conversion_at).length === 1
                        ? ""
                        : "s"
                    } recorded`
              }
            />
            <Metric
              title="EXPERIMENT VERDICT"
              value={
                !state ? " - " : latest ? label(latest.verdict) : "No evidence"
              }
              icon={<Activity size={17} />}
              note={
                latest ? time(latest.created_at) : "Waiting for live results"
              }
              color="amber"
            />
          </section>
          {tab === "Cockpit" && (
            <Cockpit
              state={state}
              streamConnected={connected}
              busy={busy}
              onLaunch={launchLead}
              onReview={(proposal) => {
                setReview(proposal);
                setAck(false);
              }}
              onOpenLead={selectLead}
            />
          )}
          {tab === "Connections" && (
            <Connections
              state={state}
              onChanged={async () => {
                setHealth(await api<Health>("/api/health"));
                await refresh();
              }}
              onNavigate={(name) => navigate(name)}
            />
          )}
          {tab === "Inbox" && (
            <div className="inbox-layout">
              <section className="panel inbox-list">
                <div className="panel-heading">
                  <h2>
                    <Inbox size={17} />
                    Lead inbox
                  </h2>
                  <span className="count">{leads.length}</span>
                </div>
                {leads.length === 0 ? (
                  <Empty icon={<Inbox size={27} />} title="A quiet inbox">
                    {state?.config.experiment_status === "running" &&
                    !state.config.baseline_ready ? (
                      <>
                        This experiment is already running, but GoNoGo needs a
                        human-approved local baseline first. Open Preflight,
                        review the binding, and approve it before adding a lead.
                      </>
                    ) : (
                      <>
                        Add a sandbox lead to begin a real, traceable agent
                        conversation. The Overview will show each persisted
                        Flagsmith, policy, and Gemini step.
                      </>
                    )}
                  </Empty>
                ) : (
                  <div className="lead-list">
                    {leads.map((l) => (
                      <button
                        key={l.id}
                        className={`lead-row ${lead?.id === l.id ? "selected" : ""}`}
                        onClick={() => selectLead(l.id)}
                      >
                        <div className="lead-row-top">
                          <div className="avatar">
                            {l.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <strong>{l.name}</strong>
                            <small>{l.company || "Sandbox lead"}</small>
                          </div>
                          <span className="lead-time">
                            {new Date(l.created_at).toLocaleTimeString(
                              "en-IN",
                              {
                                timeZone: "Asia/Kolkata",
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: false,
                              },
                            )}
                          </span>
                        </div>
                        <p>{l.message}</p>
                        <div className="lead-row-bottom">
                          <Badge value={l.status} />
                          <span>{l.segment}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                <div className="panel-foot">
                  <LockKeyhole size={13} />
                  Test leads only. No external messages.
                </div>
              </section>
              <section className="panel conversation">
                {!lead ? (
                  <Empty
                    icon={<Moon size={32} />}
                    title={
                      state?.config.experiment_status === "running" &&
                      !state.config.baseline_ready
                        ? "Vigil is one approval away"
                        : "Vigil is ready for the night shift"
                    }
                  >
                    {state?.config.experiment_status === "running" &&
                    !state.config.baseline_ready ? (
                      <>
                        Approve the local baseline in Preflight → Reply-style
                        experiment → Review binding, then approve the proposal.
                        After that, add a sandbox lead to start the real trace.
                      </>
                    ) : (
                      <>
                        Create your first sandbox lead. Every reply starts with
                        configured product facts and a live policy check.
                      </>
                    )}
                  </Empty>
                ) : (
                  <>
                    <div className="panel-heading">
                      <div>
                        <h2>
                          {lead.name}
                          <span className="muted">
                            {" "}
                            / {lead.company || "Test lead"}
                          </span>
                        </h2>
                        <p className="small muted">
                          {lead.segment} · {time(lead.created_at)}
                        </p>
                      </div>
                      <Badge value={lead.status} />
                    </div>
                    <div className="conversation-body">
                      <div className="message-label">
                        <span className="dot dim" />
                        INBOUND · SANDBOX LEAD
                      </div>
                      <div className="message incoming">{lead.message}</div>
                      <div className="message-label vigil-label">
                        <Moon size={14} />
                        VIGIL ·{" "}
                        {lead.delivered_at
                          ? "DELIVERED RESPONSE"
                          : "PROPOSED RESPONSE"}
                        {lead.variant && (
                          <span className="variant">{lead.variant}</span>
                        )}
                      </div>
                      {lead.draft ? (
                        <>
                          <div
                            className={`message outgoing ${buyer ? "buyer-message" : ""}`}
                          >
                            {lead.draft.reply}
                          </div>
                          <div className="fact-row">
                            <ShieldCheck size={13} />
                            <span>
                              Source facts:{" "}
                              {lead.draft.fact_ids?.join(", ") ||
                                "No citations"}
                            </span>
                          </div>
                          {lead.draft.escalation_reason && (
                            <div className="escalation">
                              <TriangleAlert size={15} />
                              {lead.draft.escalation_reason}
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="draft-placeholder">
                          {lead.error
                            ? "Draft generation failed. You can retry after resolving the error."
                            : "No draft is available yet."}
                        </div>
                      )}
                      {lead.draft && lead.eligible === false && (
                        <div className="review-required">
                          <TriangleAlert size={15} />
                          <div>
                            <strong>Human review required</strong>
                            <p>
                              {lead.eligibility_reason ||
                                "This reply did not pass the automatic delivery checks."}
                            </p>
                          </div>
                        </div>
                      )}
                      {lead.error && (
                        <div className="alert error">{lead.error}</div>
                      )}
                      {buyer && lead.delivered_at && (
                        <div className="buyer-actions">
                          <div>
                            <span className="eyebrow">SANDBOX BUYER VIEW</span>
                            <p>
                              Test interaction only. SDK queueing does not
                              confirm warehouse ingestion.
                            </p>
                          </div>
                          {!enrolled ? (
                            <p className="telemetry-note">
                              This reply was drafted outside a running
                              experiment. It is a valid sandbox reply, but it
                              cannot count as an exposure.
                            </p>
                          ) : exposureUncertain ? (
                            <p className="telemetry-note bad-text">
                              Exposure outcome is uncertain. Inspect the
                              warehouse evidence in Flagsmith before taking any
                              further action; GoNoGo will not replay it.
                            </p>
                          ) : exposureSubmitting ? (
                            <p className="telemetry-note">
                              <Spinner /> Exposure submission is in progress…
                            </p>
                          ) : exposureError ? (
                            <>
                              <p className="telemetry-note bad-text">
                                Exposure not confirmed: {exposureError}
                              </p>
                              <button
                                className="secondary"
                                disabled={!!busy}
                                onClick={() => void openBuyer(lead)}
                              >
                                Retry exposure
                              </button>
                            </>
                          ) : !exposed.has(lead.id) && !lead.exposure_at ? (
                            <p className="telemetry-note">
                              <Spinner /> Recording exposure…
                            </p>
                          ) : conversionUncertain ? (
                            <p className="telemetry-note bad-text">
                              Demo-request outcome is uncertain. Inspect the
                              warehouse evidence in Flagsmith before retrying;
                              GoNoGo will not replay it.
                            </p>
                          ) : (
                            <button
                              className="primary"
                              disabled={
                                !!busy ||
                                !!lead.conversion_at ||
                                conversionSubmitting ||
                                conversionUncertain ||
                                !lead.exposure_at
                              }
                              onClick={() =>
                                run(
                                  "conversion",
                                  `/api/leads/${lead.id}/demo-request`,
                                  {},
                                  "Demo request queued by the SDK. Verify ingestion in experiment results.",
                                )
                              }
                            >
                              {conversionSubmitting ? (
                                <Spinner />
                              ) : lead.conversion_at ? (
                                <CheckCheck size={16} />
                              ) : (
                                <ArrowRight size={16} />
                              )}{" "}
                              {lead.conversion_at
                                ? "Demo request queued"
                                : conversionSubmitting
                                  ? "Queueing demo request…"
                                  : "Request a demo"}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <AgentRunMap
                      lead={lead}
                      events={state?.events ?? []}
                      proposals={proposals}
                      streamConnected={connected}
                    />
                    <div className="conversation-footer">
                      <span>
                        <LockKeyhole size={14} />
                        {lead.delivered_at
                          ? `Delivered ${time(lead.delivered_at)}`
                          : "Nothing has been delivered."}
                      </span>
                      <div>
                        {!lead.delivered_at && (
                          <button
                            className="secondary"
                            disabled={!!busy || !!pendingDelivery}
                            title={
                              pendingDelivery
                                ? "Resolve the pending delivery proposal before regenerating this reply"
                                : undefined
                            }
                            onClick={() =>
                              run("draft", `/api/leads/${lead.id}/draft`)
                            }
                          >
                            {busy === "draft" ? (
                              <Spinner />
                            ) : (
                              <RefreshCw size={15} />
                            )}
                            {lead.draft ? "Regenerate draft" : "Retry draft"}
                          </button>
                        )}
                        {lead.draft &&
                          !lead.delivered_at &&
                          !pendingDelivery && (
                            <button
                              className="primary"
                              disabled={
                                !!busy ||
                                state?.policy.mode === "observe" ||
                                state?.control.blocked
                              }
                              onClick={() =>
                                propose({ action: "deliver", lead_id: lead.id })
                              }
                            >
                              <Fingerprint size={16} />
                              Propose delivery
                            </button>
                          )}
                        {pendingDelivery && (
                          <button
                            className="secondary"
                            onClick={() => navigate("Approvals")}
                          >
                            <Fingerprint size={16} />
                            Review pending approval
                          </button>
                        )}
                        {lead.delivered_at && (
                          <button
                            className="secondary"
                            disabled={!!busy}
                            onClick={() =>
                              buyer ? setBuyer(false) : void openBuyer(lead)
                            }
                          >
                            {buyer
                              ? "Close buyer view"
                              : "Open as sandbox buyer"}
                            <ArrowRight size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </section>
            </div>
          )}
          {tab === "Preflight" && (
            <>
              <div className="section-heading">
                <h2>Preflight stations</h2>
                <span className="small muted">
                  Unknown and HOLD findings require attention before launch.
                </span>
              </div>
              <div className="stations">
                {["IDENTITY", "TELEMETRY", "POLICY", "DATA_READINESS"].map(
                  (name, index) => {
                    const check = state?.checks.find(
                      (c) =>
                        c.station.toUpperCase() === name ||
                        (name === "DATA_READINESS" &&
                          c.station.toUpperCase() === "WAREHOUSE"),
                    );
                    return (
                      <section className="panel station" key={name}>
                        <div className="station-top">
                          <span className="station-number">0{index + 1}</span>
                          <Badge value={check?.status ?? "NOT CHECKED"} />
                        </div>
                        <h3>{label(name.toLowerCase())}</h3>
                        <p className="station-description">
                          {
                            [
                              "Stable lead identity across assignment and conversion.",
                              "Keyed variants and exact event-name alignment.",
                              "Approval enforcement, fallback, and runtime controls.",
                              "Warehouse connectivity and experiment readiness.",
                            ][index]
                          }
                        </p>
                        {check ? (
                          <div className="findings">
                            {check.findings.map((f, i) => (
                              <div className="finding" key={i}>
                                <ChevronRight size={14} />
                                <div>
                                  {f.message}
                                  {f.file && (
                                    <code>
                                      {f.file}
                                      {f.line ? `:${f.line}` : ""}
                                    </code>
                                  )}
                                  {f.suggested_patch && (
                                    <details className="patch-suggestion">
                                      <summary>Inspect suggested patch</summary>
                                      <pre>{f.suggested_patch}</pre>
                                      <p>
                                        Review and apply manually, then rerun
                                        preflight.
                                      </p>
                                    </details>
                                  )}
                                  {f.patch_error && (
                                    <p className="bad-text">{f.patch_error}</p>
                                  )}
                                </div>
                              </div>
                            ))}
                            <small className="muted">
                              Checked {time(check.checked_at)}
                            </small>
                          </div>
                        ) : (
                          <div className="station-wait">
                            <Clock3 size={14} />
                            Waiting for first preflight
                          </div>
                        )}
                      </section>
                    );
                  },
                )}
              </div>
              <section className="panel experiment">
                <div className="panel-heading">
                  <h2>
                    <Activity size={18} />
                    Reply-style experiment
                  </h2>
                  <span className="experiment-status">
                    <Badge
                      value={state?.config.experiment_status ?? "not checked"}
                    />
                    <span className="tiny-label">
                      FLAGSMITH / LIVE EVIDENCE
                    </span>
                  </span>
                </div>
                <div className="experiment-body">
                  <div>
                    <p className="eyebrow">THE HYPOTHESIS</p>
                    <h3>
                      A value-led reply generates more demo requests than a
                      direct reply.
                    </h3>
                    <p className="muted">
                      One persistent lead identity. Two variants. One measurable
                      sandbox action.
                    </p>
                    <div className="variant-cards">
                      <div>
                        <small>CONTROL</small>
                        <strong>Direct</strong>
                      </div>
                      <ArrowRight size={20} />
                      <div>
                        <small>TREATMENT</small>
                        <strong>Value-led</strong>
                      </div>
                    </div>
                  </div>
                  <div className="experiment-result">
                    {latest ? (
                      <>
                        <Badge value={latest.verdict} />
                        <p>{latest.reason}</p>
                        {latest.metrics && (
                          <EvidenceGauge metrics={latest.metrics} />
                        )}
                        <span className="small muted">
                          Observed {time(latest.created_at)}
                        </span>
                        {latest.refresh_note && (
                          <p className="small muted">{latest.refresh_note}</p>
                        )}
                        <details>
                          <summary>Inspect result payload</summary>
                          <pre>{json(latest.raw)}</pre>
                        </details>
                      </>
                    ) : (
                      <Empty
                        icon={<Activity size={25} />}
                        title="No result claimed"
                      >
                        Refresh after live experiment events arrive.
                        Insufficient evidence stays on HOLD.
                      </Empty>
                    )}
                  </div>
                </div>
                {state?.config.experiment_status === "running" &&
                  !state.config.baseline_ready && (
                    <div className="baseline-binding-note">
                      <div>
                        <strong>
                          Experiment is already running in Flagsmith
                        </strong>
                        <p>
                          GoNoGo has no local agent baseline yet. You can bind
                          the current model and policy only if Flagsmith reports
                          zero recorded exposures. This approval writes a local
                          baseline; it does not change the remote experiment.
                          Last experiment check:{" "}
                          {state.config.experiment_checked_at
                            ? time(state.config.experiment_checked_at)
                            : "not recorded"}
                          .
                        </p>
                      </div>
                      <button
                        className="secondary"
                        disabled={!!busy}
                        onClick={() => propose({ action: "adopt_experiment" })}
                      >
                        <Fingerprint size={15} />
                        Review binding
                      </button>
                    </div>
                  )}
                <div className="experiment-footer">
                  {experimentLive ? (
                    <span className="experiment-live-state">
                      <Badge value="running" />
                      Experiment is running. Refresh evidence or end it with a
                      reviewed proposal.
                    </span>
                  ) : (
                    <button
                      className="primary"
                      disabled={!!busy || !launchReady}
                      title={
                        launchReady
                          ? "Create a launch proposal for human review"
                          : "Run preflight and resolve every blocker first"
                      }
                      onClick={() => propose({ action: "launch" })}
                    >
                      {launchReady ? (
                        <Fingerprint size={16} />
                      ) : (
                        <ShieldCheck size={16} />
                      )}
                      {launchReady
                        ? "Propose launch"
                        : "Resolve preflight first"}
                    </button>
                  )}
                  <button
                    className="secondary"
                    disabled={!!busy || !state?.config.experiment_id}
                    onClick={() =>
                      run(
                        "refresh",
                        `/api/experiments/${state?.config.experiment_id}/refresh`,
                      )
                    }
                  >
                    {busy === "refresh" ? <Spinner /> : <RefreshCw size={15} />}
                    Refresh results
                  </button>
                  <button
                    className="secondary"
                    disabled={!!busy || !experimentEndable}
                    title={
                      experimentEndable
                        ? "Create an end-experiment proposal for human review"
                        : "No running or paused experiment is recorded"
                    }
                    onClick={() => propose({ action: "stop_experiment" })}
                  >
                    Propose end experiment
                  </button>
                  <button
                    className="secondary"
                    disabled={!!busy || latest?.verdict !== "ROLLOUT_CANDIDATE"}
                    onClick={() =>
                      propose({ action: "rollout", variant: "value_led" })
                    }
                  >
                    Propose winner rollout
                  </button>
                </div>
                {!launchReady && !experimentLive ? (
                  <p className="experiment-launch-note">
                    Launch proposals unlock when all four live preflight checks
                    return GO.
                  </p>
                ) : null}
              </section>
            </>
          )}
          {tab === "Approvals" && (
            <>
              <section className="panel autonomy">
                <div>
                  <p className="eyebrow">GRADUATED AUTONOMY</p>
                  <h3>Give Vigil a little more room.</h3>
                  <p className="muted">
                    Every mode change needs approval. Enterprise leads stay
                    capped at assist.
                  </p>
                </div>
                <div className="autonomy-controls">
                  <select
                    aria-label="Proposed autonomy mode"
                    value={mode}
                    onChange={(e) => setMode(e.target.value)}
                  >
                    <option value="observe">Observe · draft only</option>
                    <option value="assist">
                      Assist · approve every delivery
                    </option>
                    <option value="act">Act · low-risk sandbox delivery</option>
                  </select>
                  <button
                    className="secondary"
                    disabled={!!busy}
                    onClick={() => propose({ action: "set_autonomy", mode })}
                  >
                    Propose change
                    <ArrowRight size={15} />
                  </button>
                </div>
              </section>
              <div className="section-heading">
                <h2>
                  Action proposals{" "}
                  <span className="count">{proposals.length}</span>
                </h2>
                <span className="small muted">
                  {pending.length} pending · exact payload · 10-minute window
                </span>
              </div>
              <section className="panel proposal-list">
                {proposals.length === 0 ? (
                  <Empty
                    icon={<Fingerprint size={30} />}
                    title="No keys waiting to turn"
                  >
                    Launch an experiment, change autonomy, or propose a reply
                    from the inbox. The exact action will appear here.
                  </Empty>
                ) : (
                  orderedProposals.map((p) => (
                    <div className="proposal-row" key={p.id}>
                      <div className="proposal-icon">
                        <Fingerprint size={20} />
                      </div>
                      <div className="proposal-main">
                        <h3>
                          {label(p.action)} <Badge value={p.status} />
                        </h3>
                        <p>{p.id}</p>
                        <small>
                          Created {time(p.created_at)} · Expires{" "}
                          {time(p.expires_at)}
                        </small>
                        {p.error && <p className="bad-text">{p.error}</p>}
                      </div>
                      <button
                        className="secondary"
                        onClick={() => {
                          setReview(p);
                          setAck(false);
                        }}
                      >
                        Inspect action
                        <ArrowRight size={15} />
                      </button>
                    </div>
                  ))
                )}
              </section>
            </>
          )}
          {tab === "Morning Brief" && (
            <section className="panel morning">
              <div className="brief-header">
                <div>
                  <span className="eyebrow">VIGIL / SHIFT HANDOFF</span>
                  <h2>Your morning, without the catch-up.</h2>
                </div>
                <Moon size={32} />
              </div>
              {brief ? (
                <>
                  <p className="brief-summary">{brief.summary}</p>
                  <div className="brief-counts">
                    {Object.entries(brief.counts).map(([key, value]) => (
                      <div key={key}>
                        <strong>{value}</strong>
                        <span>{titleCase(key)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="brief-columns">
                    <div>
                      <h3>Needs your attention</h3>
                      {brief.pending.length ? (
                        brief.pending.map((item, i) => (
                          <BriefItem key={i} item={item} />
                        ))
                      ) : (
                        <p className="muted">No pending actions.</p>
                      )}
                      <button
                        className="secondary"
                        onClick={() => navigate("Approvals")}
                      >
                        Open approvals
                        <ArrowRight size={15} />
                      </button>
                    </div>
                    <div>
                      <h3>Shift evidence</h3>
                      {brief.items.length ? (
                        brief.items.map((item, i) => (
                          <BriefItem key={i} item={item} />
                        ))
                      ) : (
                        <p className="muted">No activity recorded yet.</p>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <Empty
                  icon={busy === "brief" ? <Spinner /> : <FileText size={28} />}
                  title={
                    busy === "brief"
                      ? "Preparing your handoff"
                      : "No brief available"
                  }
                >
                  A brief is generated from the actual persisted activity.
                  Refresh to try again.
                </Empty>
              )}
              <div className="panel-foot">
                <FileText size={13} />
                Grounded in the flight recorder. No invented outcomes.
              </div>
            </section>
          )}
          <div className="mobile-tools">
            <button className="secondary" onClick={() => setAudit(true)}>
              <Terminal size={15} />
              Flight recorder
            </button>
          </div>
          <footer className="content-footer">
            <span>GoNoGo × Flagsmith · Omkarchaithanya R.</span>
            <span>
              Every action leaves a trail.
              <span className="dot" />
            </span>
          </footer>
        </div>
      </main>
      {newLead && (
        <Modal
          title="Add a test lead"
          subtitle="INBOUND / SANDBOX ONLY"
          close={() => setNewLead(false)}
          wide={!!activeRunLead}
        >
          {error && (
            <div role="alert" className="alert error">
              {error}
            </div>
          )}
          {activeRunLead && (
            <AgentRunMap
              lead={activeRunLead}
              events={state?.events ?? []}
              proposals={proposals}
              streamConnected={connected}
            />
          )}
          <form onSubmit={createLead}>
            <div className="form-grid">
              <label>
                Name
                <input
                  name="name"
                  placeholder="e.g. Alex Chen"
                  required
                  maxLength={80}
                />
              </label>
              <label>
                Company
                <input
                  name="company"
                  placeholder="e.g. Northstar"
                  required
                  maxLength={100}
                />
              </label>
            </div>
            <label>
              Lead segment
              <select name="segment">
                <option value="smb">Small business</option>
                <option value="enterprise">Enterprise · assist cap</option>
              </select>
            </label>
            <label>
              Inbound message
              <textarea
                name="message"
                rows={5}
                placeholder="Ask about the product, pricing, or a demo…"
                required
                maxLength={4000}
              />
            </label>
            <p className="form-note">
              <LockKeyhole size={14} />
              This creates a labeled test lead. Vigil uses live AI; replies
              never leave the sandbox.
            </p>
            <button className="primary full" disabled={!!busy}>
              {busy === "lead" ? <Spinner /> : <ArrowRight size={16} />}Send to
              Vigil
            </button>
          </form>
        </Modal>
      )}
      {review && (
        <Modal
          title={label(review.action)}
          subtitle="HUMAN APPROVAL / EXACT ACTION"
          close={() => setReview(null)}
          wide
        >
          {error && (
            <div role="alert" className="alert error">
              {error}
            </div>
          )}
          <div className="review-top">
            <Badge
              value={
                reviewExpired && review.status.toLowerCase() === "pending"
                  ? "expired"
                  : review.status
              }
            />
            <span className="small muted">
              Expires {time(review.expires_at)}
            </span>
          </div>
          {reviewExpired && review.status.toLowerCase() === "pending" && (
            <div className="alert warning">
              <Clock3 size={17} />
              <span>
                This approval window has expired. Create a new proposal to
                review the action again.
              </span>
            </div>
          )}
          <p className="muted small">
            Inspect the target, action, and payload. Approval applies only to
            this proposal; changed configuration requires a new one.
          </p>
          <pre className="payload">{json(review.payload)}</pre>
          <details>
            <summary>Bound environment and policy</summary>
            <pre>{json(review.context)}</pre>
          </details>
          <div className="fingerprint">
            <Fingerprint size={16} />
            <div>
              <span>SHA-256 PAYLOAD FINGERPRINT</span>
              <code>{review.fingerprint}</code>
            </div>
          </div>
          {review.error && <div className="alert error">{review.error}</div>}
          {review.result != null && (
            <details>
              <summary>Execution result</summary>
              <pre>{json(review.result)}</pre>
            </details>
          )}
          {review.status.toLowerCase() === "pending" && !reviewExpired && (
            <>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                />
                <span>I have reviewed this exact action and its target.</span>
              </label>
              <div className="modal-actions">
                <button
                  className="secondary"
                  disabled={!!busy}
                  onClick={() => {
                    void action(
                      "reject",
                      `/api/approvals/${review.id}/reject`,
                      {},
                      "Proposal rejected. No remote action was taken.",
                    )
                      .then(() => setReview(null))
                      .catch(() => {});
                  }}
                >
                  Reject action
                </button>
                <HoldToArm
                  label="Hold to authorize"
                  disabled={
                    !ack || (!!busy && busy !== "approve") || reviewExpired
                  }
                  busy={busy === "approve"}
                  icon={<Fingerprint size={18} />}
                  onArm={() => void approve()}
                />
              </div>
            </>
          )}
          {review.status.toLowerCase() === "pending" && reviewExpired && (
            <div className="modal-actions">
              <button className="secondary" onClick={() => setReview(null)}>
                Close
              </button>
            </div>
          )}
        </Modal>
      )}
      {audit && (
        <Modal
          title="Flight recorder"
          subtitle="APPEND-ONLY APPLICATION AUDIT"
          close={() => setAudit(false)}
          wide
        >
          <p className="muted small">
            The latest 100 persisted application records. These are not
            tamper-proof.
          </p>
          {state?.events.length ? (
            <div className="timeline">
              {state.events.map((e) => (
                <div className="timeline-item" key={e.id}>
                  <span className="timeline-dot" />
                  <div>
                    <strong>{label(e.event_type)}</strong>
                    <small>{time(e.created_at)}</small>
                    <details>
                      <summary>Evidence</summary>
                      <pre>{json(e.details)}</pre>
                    </details>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty icon={<Terminal size={26} />} title="No events recorded">
              Your first operation starts the flight record.
            </Empty>
          )}
        </Modal>
      )}
    </div>
  );
}
function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark">
        <span />
        <span />
      </div>
      <strong>
        go<span>no</span>go<span className="brand-period">.</span>
      </strong>
      <small>MISSION CONTROL</small>
    </div>
  );
}
function EvidenceGauge({
  metrics: m,
}: {
  metrics: NonNullable<Snapshot["metrics"]>;
}) {
  const low = Math.min(m.ci_lower, 0),
    high = Math.max(m.ci_upper, 0),
    pad = Math.max((high - low) * 0.15, 1),
    min = low - pad,
    max = high + pad;
  const x = (value: number) => 12 + ((value - min) / (max - min)) * 276;
  return (
    <div className="evidence-gauge">
      <div className="gauge-label">
        <span>95% CREDIBLE INTERVAL</span>
        <strong>
          {m.ci_lower.toFixed(1)}% to {m.ci_upper.toFixed(1)}%
        </strong>
      </div>
      <svg
        viewBox="0 0 300 65"
        role="img"
        aria-label={`95% credible interval from ${m.ci_lower} to ${m.ci_upper} percent; zero is marked`}
      >
        <line x1="12" x2="288" y1="26" y2="26" stroke="#3d4b3d" />
        <line
          x1={x(0)}
          x2={x(0)}
          y1="7"
          y2="45"
          stroke="#c4cbbd"
          strokeDasharray="3 3"
        />
        <line
          x1={x(m.ci_lower)}
          x2={x(m.ci_upper)}
          y1="26"
          y2="26"
          stroke={m.ci_lower > 0 ? "#b8ed9a" : "#ddc386"}
          strokeWidth="7"
          strokeLinecap="round"
        />
        <circle
          cx={x(Math.max(min, Math.min(max, m.lift_pct)))}
          cy="26"
          r="5"
          fill="#e9eddf"
          stroke="#263623"
          strokeWidth="2"
        />
        <text x={x(0)} y="60" textAnchor="middle" fill="#9baa94" fontSize="10">
          0%
        </text>
      </svg>
      <div className="gauge-stat">
        <span>
          Win probability <b>{(m.win_probability * 100).toFixed(1)}%</b>
        </span>
        <span>
          Exposures{" "}
          <b>
            {m.control_exposures} / {m.variant_exposures}
          </b>
        </span>
      </div>
      {m.as_of && <p className="small muted">Evidence as of {time(m.as_of)}</p>}
    </div>
  );
}
function Metric({
  title,
  value,
  note,
  icon,
  color = "",
}: {
  title: string;
  value: string;
  note: string;
  icon: ReactNode;
  color?: string;
}) {
  return (
    <div className={`metric ${color}`}>
      <div className="metric-top">
        <span>{title}</span>
        {icon}
      </div>
      <strong>{value}</strong>
      <p>{note}</p>
    </div>
  );
}
function BriefItem({ item }: { item: unknown }) {
  if (typeof item === "string") return <p className="brief-item">{item}</p>;
  return (
    <details className="brief-item">
      <summary>
        {typeof item === "object" && item !== null
          ? titleCase(
              String(
                (item as Record<string, unknown>).title ??
                  (item as Record<string, unknown>).name ??
                  (item as Record<string, unknown>).action ??
                  (item as Record<string, unknown>).event_type ??
                  "Evidence record",
              ),
            )
          : "Evidence record"}
      </summary>
      <pre>{json(item)}</pre>
    </details>
  );
}
function Modal({
  title,
  subtitle,
  close,
  children,
  wide = false,
}: {
  title: string;
  subtitle: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    dialog.current?.showModal();
    const el = dialog.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      el?.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`modal ${wide ? "wide" : ""}`}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="modal-header">
        <div>
          <p className="eyebrow" id={descriptionId}>
            {subtitle}
          </p>
          <h2 id={titleId}>{title}</h2>
        </div>
        <button
          className="icon-button"
          onClick={close}
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
