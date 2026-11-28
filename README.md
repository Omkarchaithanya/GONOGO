# GoNoGo for Flagsmith · featuring Vigil

**An AI agent wants to act. GoNoGo checks the evidence, asks for approval, and keeps you in control.**

> **Toggle Wars · Track 02: AI Agents and Feature Flags.** Vigil is a sales agent. **Flagsmith is its control plane:**
> - `vigil_enabled` is the kill switch;
> - `vigil_autonomy` (observe, assist or act) sets how far it may go;
> - experiment **`vigil_reply_style`** tests a value-led reply against control on the `demo_requested` metric.
>
> Every change goes through a **GO / NO-GO poll** of live Flagsmith data and then a human **hold-to-arm launch key**. Remove Flagsmith and nothing works: policy, assignment, exposures and results all come from it.

### What judges should look at first

| Scorecard line | Where to see it |
|---|---|
| Use of Flagsmith | Overview → **Poll the stations**. Live flag policy, experiment 404 status, warehouse readiness. Approved launch, stop, end and rollout actions call the Flagsmith Management API; SDK exposure/conversion events feed Experimentation. |
| Human approves changes | Approvals → **Inspect action**. Exact payload, SHA-256 fingerprint, then *press and hold* the launch key. A tap does nothing; changed state makes the approval stale. |
| Clear output | The run trace lights each stage only from persisted backend events. The Morning Brief and Flight recorder show every decision. |
| Safety | The **Stop agent** control blocks locally first, then flips `vigil_enabled`. The enterprise autonomy ceiling is enforced in code. Rollout is proposed only when the credible interval excludes zero. |

Demo video script: [docs/demo-video-script.md](docs/demo-video-script.md). Judge-style review and fix log: [docs/judge-review.md](docs/judge-review.md).

GoNoGo is a local experimentation control desk for Vigil, a fictional SaaS sales assistant. Flagsmith controls the agent's autonomy, emergency disable switch, reply-style assignment, and experiment results. Gemini or OpenAI drafts replies; a deterministic envelope governs delivery. Everything happens in an explicitly labeled sandbox inbox—no CRM, external email, or real customer data is required.

## Run on Windows

Prerequisites: Python 3.12 (or `uv` with a managed Python), Node 22.12+ or Node 24, and npm.

```powershell
uv sync --locked
uv run python scripts/setup.py
.\scripts\start.ps1
```

Open [Mission Control](http://127.0.0.1:8000). No login is required. `scripts/setup.py` creates `.env` without overwriting existing configuration. Add service credentials and restart, then use Connections to check Flagsmith and test the agent. **The app can open without service credentials, but it cannot generate live drafts or perform live experiment actions until they are configured.** No fake provider or fabricated result fallback is built into the application.

The first start installs and builds frontend dependencies. To rebuild after UI changes, run `npm run build` inside `frontend/` and restart the backend. Migrations run on backend startup. SQLite state survives restart.

If `uv` cannot write its default cache in a restricted environment:

```powershell
$env:UV_CACHE_DIR = Join-Path (Get-Location) '.cache\uv'
```

## Run on macOS or Linux

```bash
uv sync --locked
./scripts/start.sh
```

The Unix start script creates `.env` on first run, installs and builds the frontend if `frontend/dist/index.html` is missing, and then starts the single-worker loopback server. To rebuild after UI changes, run `npm run build` inside `frontend/` and restart the backend.

## Connect live services

Use a **dedicated Flagsmith Cloud sandbox environment**. Never point the demo at production.

1. Connect a warehouse in Flagsmith Environment Settings and wait for `connected` status before creating the experiment. Flagsmith can take a few hours to process the first event.
2. Create the three flags below in this environment. Avoid identity/segment overrides except the documented enterprise autonomy rule; the separate global delivery switch must have no overrides.
3. Create one occurrence metric: event `demo_requested`, direction `up`.
4. Create the experiment on `vigil_reply_style`, with a 50% control / 50% `value_led` split and an enrollment from 1–100%. Attach only the metric above, expected direction `increase`. The Flagsmith UI starts an experiment when it is created. If it is still `created`, GoNoGo can propose a launch after preflight. If it is already `running`, GoNoGo offers **Review binding** only when no exposures have been recorded; that approval pins the current model/policy version locally and does not change Flagsmith. Do not bind a running experiment that already has exposure data.
5. Put the environment key, organisation API key with experiment/feature access, experiment ID, and your Gemini or OpenAI API key in `.env`. The example defaults to `gemini-3.5-flash-lite`; set `GEMINI_MODEL` to a currently available structured-output model for your account.
6. Restart and run Preflight. Resolve the warehouse blocker before claiming experiment readiness. For a `created` experiment, propose Launch and approve it. For a running experiment, use the guarded local baseline binding if it is offered, then add sandbox leads.

| Flag | Type / configuration | Initial state |
|---|---|---|
| `vigil_enabled` | Boolean delivery switch, no overrides | Enabled |
| `vigil_autonomy` | String value `observe`, `assist`, or `act` | Enabled, `assist` |
| `vigil_reply_style` | Multivariate, default value `control`; one option with value/key `value_led` | Enabled; set a 50/50 control/treatment split through experiment rollout |

Optional Flagsmith segment: trait `segment = enterprise` overrides `vigil_autonomy` to `assist`. The backend independently enforces this ceiling, even if the segment is misconfigured.

| Environment variable | Purpose |
|---|---|
| `LLM_PROVIDER` | `gemini` (default) or `openai`; the Connections selection is persisted and takes precedence |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | OpenAI credentials and model (default `gpt-4.1-mini`), when selected |
| `FLAGSMITH_ENVIRONMENT_KEY` | Runtime evaluation and environment routing |
| `FLAGSMITH_ORG_API_KEY` | Backend-only Management API authentication |
| `FLAGSMITH_EXPERIMENT_ID` | One configured sandbox experiment |
| `FLAGSMITH_PROJECT_ID` | Optional reference for your project |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Live structured drafting and constrained patch suggestions |
| `FLAGSMITH_API_URL` | Defaults to Cloud Management API; SDK runtime targets Cloud |
| `DATABASE_URL` | SQLite (default `sqlite:///./gonogo.db`) or MySQL/TiDB (`mysql://…`, TLS verified automatically) |
| `MANUS_JWT_SECRET`, `MANUS_PROJECT_ID`, `MANUS_OAUTH_API_URL`, `MANUS_OAUTH_PORTAL_URL` | Set by the hosting platform; when present, every app API requires Manus sign-in |

## Hosted deployment

The same codebase runs as a permanent website. The root `Dockerfile` builds the React UI and serves it with the FastAPI backend on `$PORT` (default 3000); `/healthz` is the unauthenticated readiness probe.

- **Storage:** with a `mysql://` `DATABASE_URL` the app uses a pooled PyMySQL engine with verified TLS, and Alembic migrations run on startup. The approval `claim()` stays a single-winner conditional update, so double approvals are still impossible. Dashboard polling reads everything in one session.
- **Access:** when the `MANUS_*` variables are present, all `/api/*` routes except health and sign-in return `401 auth_required` until the user signs in with Manus. The session is an HS256 `webdev_app_session` JWT bound to the project ID. The OAuth callback validates a single-use state nonce. CSRF and same-origin checks still guard every write.
- **Local mode is unchanged:** without those variables the app keeps the loopback-only, no-login sandbox behaviour above.
- Set Flagsmith and LLM keys as project secrets on the host, never in the repository.

Do not change the Flagsmith API URL to a self-hosted service without also implementing and testing runtime/event endpoint configuration.

## How it works

```mermaid
flowchart LR
  Lead[Sandbox lead] --> Draft[Vigil + Gemini or OpenAI]
  Facts[Versioned product facts] --> Draft
  Draft --> Gate[GoNoGo delivery gate]
  Flags[Flagsmith policy and assignment] --> Gate
  Human[Human approval] --> Gate
  Gate --> Inbox[Sandbox buyer inbox]
  Inbox --> Events[SDK exposures and conversions]
  Events --> Results[Flagsmith warehouse and results]
  Results --> Review[HOLD / stop / rollout review]
  Review --> Human
  Gate --> Log[Persistent audit + Morning Brief]
```

- **Observe:** draft only. **Assist:** approve the exact reply. **Act:** low-risk replies assembled from approved fact text; all other replies require a human. Enterprise leads never exceed assist.
- Every delivery checks live Flagsmith policy and assignment again. Missing/invalid policy blocks delivery.
- Ordinary draft evaluation never calls the SDK's automatic exposure method. Buyer view explicitly records the persisted assignment; conversion uses the same lead ID.
- SDK event submission is displayed as **queued**, not warehouse-confirmed. The SDK has no per-event delivery receipt. Results provide independent warehouse evidence.
- Interrupted event submissions remain uncertain and are not automatically replayed; inspect warehouse evidence before further action.
- Each approval binds the exact content/action, source/policy version, relevant live resource state, expiry and hash. A changed proposal or stale context cannot execute. Approvals are local confirmations, **not authentication or two-person authorization**.
- Stop persists a local block before attempting a remote disable. Resuming requires a new approval. Stop cannot retract an already delivered reply. The application supports one server worker/process at a time.
- Prompt, fact and model versions are frozen when GoNoGo launches an experiment. An externally started experiment without a matching baseline cannot be used for agent drafts. Start a new experiment after changing them.
- Preflight scans only the bundled Python instrumentation surface. Unknown patterns block launch. It is not a general-purpose static security analyzer.
- Statistical decisions use verified Flagsmith result fields; stale, missing, malformed or insufficient evidence stays HOLD. A candidate is a recommendation requiring separate human approval.
- The Morning Brief is deterministic and evidence-linked. It does not invent an LLM narrative or sales uplift.

## Agent Cockpit: ride along with Vigil

Open **Cockpit** (`#/cockpit`) to watch the agent do the work. A run is drawn as a flight through eight gates: Inbound, Flagsmith, Policy gate, Model, Fact check, Your call, Delivery and Experiment. A probe travels the path as persisted events arrive.

- **Comms loop:** every audit event becomes one radio call with a mission-clock timestamp, such as `FLAGSMITH → VIGIL: Variant value_led, experiment 404` or `FLIGHT DIR → VIGIL: Key turned on fingerprint…`. The translation is deterministic code, not an LLM narrative.
- **Black-box replay:** any recorded run can be replayed, paused, stepped or scrubbed at 1×, 4× or 16×. Gaps are time-compressed and labelled as such. **LIVE** follows the event stream.
- **Telemetry:** model latency (request to draft), human hold time (sealed proposal to key turn), variant and autonomy, all computed from the revealed events only.
- **Brief Vigil:** launch a real sandbox run from the Cockpit, with preset questions, and watch it fly. When Vigil reaches the human checkpoint, **Inspect & turn the key** opens the exact-payload approval with the hold-to-arm key.

Nothing in the Cockpit is simulated. A gate lights only when the backend recorded the evidence.

## Watch an actual agent run

There are no preloaded leads or animated sample results. Open **Overview → Start a real run** (or **Inbox → New test lead**), enter a question, and submit it. While the backend is processing, the workflow canvas can show the in-flight stage from persisted events; afterward, inspect the observed stages and expand **Inspect evidence** for the corresponding event details. The same trace is available below the conversation in Inbox.

The live stages come from real Flagsmith SDK evaluations, a real Gemini/OpenAI request, GoNoGo policy checks, and human approval/delivery records. **Assist** displays the provider's generated reply for human review. **Act** uses the stricter renderer built from approved fact text. SDK telemetry is labelled queued until Flagsmith confirms warehouse ingestion.

`backend/facts.json` is the intentionally fictional, local sandbox knowledge base for Northstar. It is configuration data used to ground drafts, not a live product catalogue. Change it to use a different product profile; the prompt fingerprint changes and an already-running experiment's local baseline must be reviewed again. Runtime flags, provider responses, lead records, audit events and warehouse results are not generated from this file.

## Development and tests

Backend: `uv run uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload`.

Frontend in a second terminal: `cd frontend`, `npm ci`, `npm run dev`. Open `http://127.0.0.1:5173`; Vite proxies the same-origin `/api` requests. Build output is served directly by FastAPI for the final demo.

```powershell
uv run pytest
uv run ruff check backend tests
uv run python -m compileall -q backend
```

Inside `frontend/`: `npm run build` performs TypeScript checking and the production build. Provider fakes exist only in automated tests. Live checks require your own configured accounts.

The GitHub Actions workflow in `.github/workflows/ci.yml` runs the backend tests, Ruff, Python compilation, frontend formatting, TypeScript, and the production build on every push and pull request.

See [the verification record](docs/verification.md) for tested behavior and remaining live-account checks. Use `npm run format` / `npm run format:check` to maintain frontend formatting.

Local API documentation is available at `/api/docs`. Main routes: `/api/leads`, `/api/preflight`, `/api/proposals`, `/api/approvals/{id}/approve`, `/api/emergency-stop`, `/api/experiments/{id}/refresh`, `/api/events`, and `/api/brief`. All mutations require `X-CSRF-Token`; the browser manages the HTTP-only session cookie. No API accepts arbitrary filesystem paths, external recipient addresses, management endpoints or executable tool calls.

The dashboard uses shareable hash routes such as `#/overview`, `#/inbox/<lead-id>`, `#/preflight`, and `#/morning-brief`. Browser back/forward navigation, refresh, and direct links preserve the active workspace.

## Demo and limitations

Follow [the demo script](docs/demo.md). The tested local architecture is a hackathon MVP, not a production service. Local SQLite audit records are application append-only, not tamper-proof. A local administrator can modify the database. Session cookies are intended for loopback HTTP only. External changes between remote validation and mutation cannot be made atomic without provider-side conditional-write support; use a dedicated environment with one operator.

The application intentionally does not fabricate statistics or force a winner. A small interactive demo will normally show HOLD. Automated test fixtures exercise positive evidence separately; they are never presented as live experimental results.

No real sales improvement has been established. The official rules allow a head start; the entrant must still register and submit a public repository, setup/Flagsmith README and short demo video.

References: [event rules](https://www.wemakedevs.org/hackathons/flagsmith/rules), [experiment setup](https://docs.flagsmith.com/experimentation/set-up-with-a-coding-agent), [SDK instrumentation](https://docs.flagsmith.com/experimentation/run-an-experiment), [result interpretation](https://docs.flagsmith.com/experimentation/analyse-an-experiment).

The Connections panel runs read-only Flagsmith checks and a provider test using the question you enter. Agent tests use API credits but create no leads or experiment events. Choose Gemini or OpenAI before launching: provider changes are blocked during drafting or after an experiment starts. Both providers use the same structured draft validation and delivery checks.

## Presentation and submission

Built by **Omkarchaithanya R.** Open **Present demo** for the guided four-scene rehearsal, timer, and backend evidence checklist. This changes the layout only; approvals and delivery controls remain active. See [hackathon alignment](docs/hackathon-alignment.md) for the scorecard and submission checklist, and [the detailed Flagsmith audit](docs/project-audit-flagsmith-hackathon.md) for architecture, live verification, code review, and remaining work.
