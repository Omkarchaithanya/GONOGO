import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  ExternalLink,
  Flag,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { api } from "./api";
import type { State } from "./types";

type Provider = "gemini" | "openai";
type CheckResult = {
  name: string;
  status: string;
  detail: string;
  value?: unknown;
};
type ConnectionState = {
  provider: Provider;
  model: string;
  models: Record<Provider, string>;
  services: {
    flagsmith: boolean;
    gemini: boolean;
    openai: boolean;
    agent: boolean;
  };
  flagsmith: {
    project_id?: number;
    experiment_id?: number;
    dashboard_url: string;
    flags: { name: string; role: string }[];
    last_check?: { checked_at: string; status: string; checks: CheckResult[] };
  };
  agent: {
    last_test?: {
      checked_at: string;
      provider: Provider;
      model: string;
      status: string;
      detail: string;
      draft?: {
        reply: string;
        fact_ids: string[];
        action: string;
        escalation_reason: string;
      };
    };
  };
};
const when = (date: string) =>
  new Date(date).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";

export default function Connections({
  state,
  onChanged,
  onNavigate,
}: {
  state: State | null;
  onChanged: () => Promise<void>;
  onNavigate: (tab: "Preflight" | "Approvals" | "Inbox") => void;
}) {
  const [data, setData] = useState<ConnectionState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [provider, setProvider] = useState<Provider>("gemini");
  const [testMessage, setTestMessage] = useState("");
  useEffect(() => {
    let active = true;
    api<ConnectionState>("/api/connections")
      .then((value) => {
        if (active) {
          setData(value);
          setProvider(value.provider);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  async function run(name: string, path: string, body: unknown = {}) {
    setBusy(name);
    setError("");
    try {
      const value = await api<ConnectionState>(path, body);
      setData(value);
      setProvider(value.provider);
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  if (!data)
    return (
      <div className="panel connections-loading">
        {error ? (
          <>
            <TriangleAlert size={20} />
            <p role="alert">{error}</p>
            <button
              className="secondary"
              onClick={() =>
                void api<ConnectionState>("/api/connections")
                  .then((v) => {
                    setData(v);
                    setProvider(v.provider);
                    setError("");
                  })
                  .catch((e) => setError(e.message))
              }
            >
              Retry connection
            </button>
          </>
        ) : (
          <>
            <LoaderCircle className="spin" />
            <p>Reading local connections…</p>
          </>
        )}
      </div>
    );
  const check = data.flagsmith.last_check,
    test = data.agent.last_test;
  const currentTest =
    test?.provider === data.provider && test?.model === data.model;
  const agentStatus = !data.services.agent
    ? { tone: "warn", label: "Setup needed" }
    : currentTest && test?.status === "CONNECTED"
      ? { tone: "good", label: "Last test passed" }
      : currentTest
        ? { tone: "bad", label: "Last test failed" }
        : { tone: "warn", label: "Not live-verified" };
  const needsBaseline =
    state?.config.experiment_status === "running" &&
    !state.config.baseline_ready;
  const warehousePending = check?.checks.some(
    (item) => item.name === "Warehouse" && item.status !== "CONNECTED",
  );
  return (
    <>
      {error && (
        <div role="alert" className="alert error">
          <TriangleAlert size={18} />
          {error}
        </div>
      )}
      <div className="connections-grid">
        <section className="panel connection-panel">
          <div className="panel-heading">
            <h2>
              <Flag size={19} />
              Flagsmith control panel
            </h2>
            <span
              className={`badge ${data.services.flagsmith ? "good" : "warn"}`}
            >
              <span />
              {data.services.flagsmith ? "Keys configured" : "Setup needed"}
            </span>
          </div>
          <div className="connection-body">
            <p className="muted">
              Autonomy, delivery permissions, and reply experiments are
              controlled by your Flagsmith environment.
            </p>
            <div className="flag-rows">
              {data.flagsmith.flags.map((flag) => (
                <div className="flag-row" key={flag.name}>
                  <Flag size={16} />
                  <div>
                    <code>{flag.name}</code>
                    <p>{flag.role}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="connection-meta">
              <span>
                Project <b>{data.flagsmith.project_id ?? "Not set"}</b>
              </span>
              <span>
                Experiment <b>{data.flagsmith.experiment_id ?? "Not set"}</b>
              </span>
            </div>
            {check ? (
              <div className="connection-checks">
                <p className="eyebrow">
                  LAST LIVE CHECK · {when(check.checked_at)}
                </p>
                {check.checks.map((c) => (
                  <div key={c.name} className="connection-check">
                    <span
                      className={
                        c.status === "CONNECTED" ? "good-text" : "bad-text"
                      }
                    >
                      {c.status === "CONNECTED" ? (
                        <Check size={16} />
                      ) : (
                        <TriangleAlert size={16} />
                      )}
                    </span>
                    <div>
                      <strong>{c.name}</strong>
                      <p>{c.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="small muted">
                No connectivity claim yet. Check the connection to read the live
                environment.
              </p>
            )}
            {!data.services.flagsmith && (
              <div className="connection-setup">
                <strong>Connect your sandbox</strong>
                <p>
                  Add <code>FLAGSMITH_ENVIRONMENT_KEY</code> and{" "}
                  <code>FLAGSMITH_ORG_API_KEY</code> as backend secrets (
                  <code>.env</code> locally, project secrets when hosted), then
                  restart the backend. Set <code>FLAGSMITH_EXPERIMENT_ID</code>{" "}
                  after creating your experiment.
                </p>
              </div>
            )}
          </div>
          <div className="connection-actions">
            <button
              className="primary"
              disabled={!!busy}
              onClick={() => void run("flagsmith", "/api/connections/check")}
            >
              {busy === "flagsmith" ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <RefreshCw size={16} />
              )}
              Check Flagsmith
            </button>
            <a
              className="secondary"
              href={data.flagsmith.dashboard_url}
              target="_blank"
              rel="noreferrer"
            >
              Open Flagsmith
              <ExternalLink size={14} />
            </a>
          </div>
        </section>
        <section className="panel connection-panel">
          <div className="panel-heading">
            <h2>
              <Sparkles size={19} />
              Vigil agent
            </h2>
            <span
              className={`badge ${agentStatus.tone}`}
              title={
                currentTest && test
                  ? `${test.provider} · ${test.model} · ${when(test.checked_at)}`
                  : "Configured credentials do not confirm a successful live request."
              }
            >
              <span />
              {agentStatus.label}
            </span>
          </div>
          <div className="connection-body">
            <p className="muted">
              Use Gemini or OpenAI for structured drafts. Both pass through the
              same fact checks, approvals, and emergency stop.
            </p>
            <label className="provider-label">
              Agent provider
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as Provider)}
                disabled={!!busy}
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI</option>
              </select>
            </label>
            <div className="provider-model">
              <span className="eyebrow">CONFIGURED MODEL</span>
              <code>{data.models[provider]}</code>
            </div>
            <button
              className="secondary full"
              disabled={!!busy || provider === data.provider}
              onClick={() =>
                void run("provider", "/api/agent/provider", { provider })
              }
            >
              {busy === "provider" ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <Check size={16} />
              )}
              Use {provider === "openai" ? "OpenAI" : "Gemini"}
            </button>
            <p className="small muted">
              Active: {data.provider === "openai" ? "OpenAI" : "Gemini"} ·{" "}
              {data.model}. Choose before launching an experiment; switching
              does not send data to a provider.
            </p>
            <p className="small muted">
              Backend settings load at startup. After changing a key, restart
              the backend (<code>scripts/start.sh</code> locally, or redeploy
              when hosted), then refresh this page. Refreshing the browser alone
              does not reload the API key.
            </p>
            {!data.services[provider] && (
              <div className="connection-setup">
                <strong>
                  Add your {provider === "openai" ? "OpenAI" : "Gemini"} key
                </strong>
                <p>
                  Set{" "}
                  <code>
                    {provider === "openai"
                      ? "OPENAI_API_KEY"
                      : "GEMINI_API_KEY"}
                  </code>{" "}
                  as a backend secret and restart. Keys stay on the backend and
                  are never returned to this page.
                </p>
              </div>
            )}
            {test && (
              <div className="agent-test">
                <div className="review-top">
                  <span
                    className={`badge ${test.status === "CONNECTED" ? "good" : "bad"}`}
                  >
                    <span />
                    {test.status === "CONNECTED"
                      ? "Structured reply received"
                      : "Test failed"}
                  </span>
                </div>
                <p className="small muted">
                  {test.provider} · {test.model} · {when(test.checked_at)}
                  {!currentTest ? " · Previous provider/model" : ""}
                </p>
                {test.draft ? (
                  <>
                    <blockquote>{test.draft.reply}</blockquote>
                    <p className="small muted">
                      Fact references:{" "}
                      {test.draft.fact_ids.join(", ") || "None"} · Action:{" "}
                      {test.draft.action}
                    </p>
                  </>
                ) : (
                  <p role="status">{test.detail}</p>
                )}
              </div>
            )}
          </div>
          <div className="connection-actions">
            <label className="agent-test-prompt">
              Live provider question
              <textarea
                value={testMessage}
                onChange={(event) => setTestMessage(event.target.value)}
                placeholder="Type a question to send to the selected model…"
                rows={3}
                maxLength={4000}
                required
              />
            </label>
            <button
              className="primary"
              disabled={
                !!busy || provider !== data.provider || !testMessage.trim()
              }
              onClick={() =>
                void run("agent", "/api/agent/test", { message: testMessage })
              }
            >
              {busy === "agent" ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <Sparkles size={16} />
              )}
              Test agent
            </button>
            <p className="small muted">
              Sends your question to the active provider and displays its real
              structured response. Uses API credits; it does not create an inbox
              lead, send a delivery, or record experiment events.
            </p>
          </div>
        </section>
      </div>
      <section className="panel connection-next">
        <div>
          <p className="eyebrow">NEXT STEPS</p>
          <h3>
            {needsBaseline
              ? "Approve the baseline before the first run"
              : "Create a real sandbox run"}
          </h3>
          <p className="muted">
            {needsBaseline
              ? "Open Preflight → Reply-style experiment → Review binding. Inspect and approve the local-only baseline in Approvals, then add a test lead in Inbox."
              : state?.config.baseline_ready
                ? "Open Inbox → New test lead. The actual Flagsmith assignment, policy checks, configured provider request, and human decision will appear in the workflow trace."
                : "Run Preflight and approve the experiment action before adding a test lead. The Overview trace appears only after a real sandbox lead runs."}
          </p>
          {warehousePending && (
            <p className="connection-warehouse-hint">
              <strong>Warehouse still pending:</strong> in Flagsmith, open
              Environment Settings → Warehouse and click{" "}
              <b>Send your first event</b>. Processing can take a few hours.
              This blocks experiment analysis, not the Gemini connection test.
            </p>
          )}
        </div>
        <div className="connection-actions">
          <button className="secondary" onClick={() => onNavigate("Preflight")}>
            Run preflight
            <ArrowRight size={15} />
          </button>
          <button className="secondary" onClick={() => onNavigate("Approvals")}>
            Review approvals
            <ArrowRight size={15} />
          </button>
          <button
            className="secondary"
            disabled={needsBaseline}
            title={
              needsBaseline ? "Approve the local baseline first" : undefined
            }
            onClick={() => onNavigate("Inbox")}
          >
            {needsBaseline ? "Inbox after approval" : "Open inbox"}
            <ArrowRight size={15} />
          </button>
        </div>
      </section>
    </>
  );
}
