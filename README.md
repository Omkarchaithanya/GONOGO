<div align="center">

<img src="frontend/public/favicon.svg" alt="GoNoGo logo" width="72" height="72" />

# GoNoGo Mission Control

**Let an AI agent act, without letting it off the leash.**

GoNoGo is a human-in-the-loop control desk for AI agents. It uses [Flagsmith](https://www.flagsmith.com/) feature flags as the agent's runtime permissions, and A/B experiments to decide whether a new agent behaviour ships.

[![CI](https://github.com/Omkarchaithanya/GONOGO/actions/workflows/ci.yml/badge.svg)](https://github.com/Omkarchaithanya/GONOGO/actions/workflows/ci.yml)
![Python 3.12](https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Flagsmith](https://img.shields.io/badge/Flagsmith-control%20plane-ffb547)
![Status](https://img.shields.io/badge/status-hackathon%20MVP-orange)

[Quick start](#quick-start) ·
[Features](#features) ·
[How it works](#how-it-works) ·
[Configuration](#configuration) ·
[API](#api-reference) ·
[Contributing](#contributing)

<br />

<img src="docs/assets/cockpit.png" alt="Agent Cockpit: a run flying through eight gates, from inbound message to experiment exposure" width="100%" />

<sub><i>Agent Cockpit: a real run of Vigil, the sales agent, through eight gates. Every lit gate is a persisted backend event.</i></sub>

</div>

---

## Why GoNoGo?

Autonomous agents are useful when they act on their own, and risky for the same reason. Most teams pick one of two extremes: the agent only drafts and a human does everything, or the agent acts and the team hopes for the best.

GoNoGo gives you a middle ground you can control and measure:

- **Flags are permissions.** A Flagsmith flag decides whether the agent may run at all (`vigil_enabled`). Another sets how far it may go (`vigil_autonomy`: `observe`, `assist` or `act`).
- **Experiments are the promotion path.** A new agent behaviour, such as a value-led reply style (`vigil_reply_style`), ships only when a Flagsmith experiment on the `demo_requested` metric produces credible evidence for it.
- **Humans hold the key.** Every consequential change shows its exact payload and SHA-256 fingerprint, and you must *press and hold* a launch key to approve it. If the context changes, the approval goes stale and cannot run.

Remove Flagsmith and nothing works. Policy, variant assignment, exposures and results all come from it.

> [!NOTE]
> GoNoGo ships with **Vigil**, a fictional sales assistant for a fictional product, *Northstar*. Everything happens in a clearly labelled **sandbox inbox**: no CRM, no external email and no real customer data.

## Table of contents

- [Features](#features)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Flagsmith setup](#flagsmith-setup)
- [Configuration](#configuration)
- [Usage](#usage)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Development](#development)
- [Deployment](#deployment)
- [Security model and limitations](#security-model-and-limitations)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)
- [Acknowledgements](#acknowledgements)

## Features

### GO / NO-GO launch poll

Before Vigil touches a live experiment, seven stations report from real data: Flagsmith, the AI provider, identity, telemetry, policy, data readiness and you. A single NO GO holds the launch. Each station shows a split-flap readout driven only by live checks.

<img src="docs/assets/launch-poll.png" alt="GO / NO-GO launch poll with seven stations and a NO GO verdict caused by the warehouse" width="100%" />

### Agent Cockpit: ride along with the agent

The **Cockpit** (`#/cockpit`) shows the agent doing its work:

- **Flight path.** A run is drawn as a flight through eight gates: Inbound, Flagsmith, Policy gate, Model, Fact check, Your call, Delivery and Experiment. A probe travels the path as events arrive.
- **Comms loop.** Every audit event becomes one timestamped radio call, such as `FLAGSMITH → VIGIL: Variant value_led, experiment 404`. The translation is deterministic code, not an LLM narrative.
- **Black-box replay.** You can replay, pause, step or scrub any recorded run at 1×, 4× or 16×. Gaps are time-compressed and labelled as such. **LIVE** follows the event stream.
- **Run telemetry.** Shows model latency (request to draft) and human hold time (sealed proposal to key turn), plus the variant and autonomy mode.
- **Brief Vigil.** You can launch a real sandbox run from the Cockpit and watch it fly. When the run reaches the human checkpoint, **Inspect & turn the key** opens the approval.

<img src="docs/assets/cockpit-comms.png" alt="Cockpit comms loop with timestamped radio calls, telemetry and the launch console" width="100%" />

### Exact-payload approvals with a hold-to-arm key

Each approval binds the exact content or action, source and policy versions, the relevant live resource state, an expiry and a SHA-256 fingerprint. A tap does nothing: you press and hold the key (pointer, Space or Enter). Only one approval can ever claim and execute a proposal.

<p align="center">
  <img src="docs/assets/approval.png" alt="Approval dialog showing the exact delivery payload and its SHA-256 fingerprint" width="620" />
</p>

### Also included

- **Emergency stop.** Delivery is blocked locally first, then `vigil_enabled` is turned off in Flagsmith. Resuming needs a new approval.
- **Graduated autonomy.** You can move between `observe`, `assist` and `act` through an approval. Enterprise leads are capped at `assist` in code, even if a Flagsmith segment is misconfigured.
- **Preflight.** This step scans the bundled instrumentation for event-name mismatches before launch. Unknown patterns block the launch, and AI patch suggestions are syntax-checked but never applied automatically.
- **Evidence gate.** Rollout is proposed only when the credible interval excludes zero. Stale, missing, malformed or thin evidence stays on **HOLD**.
- **Morning Brief.** A deterministic, evidence-linked shift handoff covering what happened, what was held and what needs you. It never invents a narrative or a sales uplift.
- **Flight recorder.** A persistent audit log with a live Server-Sent Events stream.
- **Connections.** Runs read-only Flagsmith checks and a live provider test with a question you enter. Agent tests use API credits but create no leads or experiment events.
- **Two AI providers.** Gemini (default) or OpenAI, both with the same structured-draft validation and delivery checks. You can't switch providers while a draft is in progress or after an experiment has started.
- **Present demo.** A guided four-scene rehearsal with a timer and a backend evidence checklist. It changes only the layout; approvals and delivery controls stay active.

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

| Autonomy mode | What Vigil may do |
|---|---|
| `observe` | Draft only. Delivery is disabled. |
| `assist` | Draft. A human approves the exact reply before sandbox delivery. |
| `act` | Low-risk replies, assembled only from approved fact text, are delivered automatically. Anything else needs a human. Enterprise leads never exceed `assist`. |

**A single run, as the backend records it:**

1. `LEAD_RECEIVED`, then `DRAFT_STARTED`. The lead is saved to the sandbox inbox.
2. `FLAG_ASSIGNMENT_RESOLVED`. The Flagsmith SDK evaluates the identity and assigns `control` or `value_led`.
3. `POLICY_EVALUATED`. Live `vigil_enabled` and `vigil_autonomy` are checked before any model call. A missing or invalid policy blocks the run.
4. `AGENT_REQUEST_STARTED`, then `DRAFT_READY`. The model returns a structured draft with fact references, which is checked for grounding and risk.
5. `PROPOSAL_CREATED`, then `HUMAN_APPROVED`. The exact reply is sealed and approved with the key.
6. `POLICY_EVALUATED` (delivery), then `REPLY_DELIVERED`. Policy and assignment are re-checked at the last second, and then the reply is delivered to the sandbox.
7. `BUYER_VIEWED`, then `DEMO_REQUESTED`. The SDK exposure and conversion events, which use the same lead ID, feed Flagsmith Experimentation.

**Design rules worth knowing:**

- **Ordinary drafting never emits an exposure.** Only the buyer view explicitly records the persisted assignment.
- **SDK events are shown as queued**, not as confirmed, because the SDK has no per-event receipt. Results come separately from the Flagsmith warehouse. Interrupted submissions are marked uncertain and are never replayed automatically.
- **Prompt, fact and model versions are frozen** when GoNoGo launches an experiment. A running experiment started elsewhere can be bound to a local baseline only while it has no exposures. After changing any of them, start a new experiment.
- **`backend/facts.json`** is the fictional Northstar knowledge base used to ground drafts. Changing it changes the prompt fingerprint, so the baseline must be reviewed again.

## Quick start

### Prerequisites

- Python **3.12** and [uv](https://docs.astral.sh/uv/)
- Node.js **22.12+** (or 24) and npm
- A **dedicated Flagsmith sandbox environment**. Never point the demo at production.
- A Gemini or OpenAI API key

### 1. Clone and install

```bash
git clone https://github.com/Omkarchaithanya/GONOGO.git
cd GONOGO
uv sync --locked
```

### 2. Configure

```bash
uv run python scripts/setup.py   # creates .env without overwriting an existing one
```

Fill in your Flagsmith and model keys in `.env`; see [Configuration](#configuration). Then [set up Flagsmith](#flagsmith-setup).

### 3. Run

<table>
<tr><th>macOS / Linux</th><th>Windows (PowerShell)</th></tr>
<tr>
<td>

```bash
./scripts/start.sh
```

</td>
<td>

```powershell
.\scripts\start.ps1
```

</td>
</tr>
</table>

Open **http://127.0.0.1:8000**. The start script builds the frontend on first run and starts a single-worker loopback server. Migrations run on startup, and SQLite state survives restarts. No login is required locally. After UI changes, run `npm run build` in `frontend/` and restart.

> [!IMPORTANT]
> The app opens without credentials, but it **cannot draft replies or perform experiment actions until they are configured**. There is no fake provider and no fabricated fallback result.

<details>
<summary>If <code>uv</code> cannot write its default cache</summary>

```powershell
$env:UV_CACHE_DIR = Join-Path (Get-Location) '.cache\uv'
```

</details>

## Flagsmith setup

1. **Connect a warehouse** in Environment Settings. It moves from `pending_connection` to `connected` after the first event arrives, which can take a few hours.
2. **Create three flags.** Avoid identity or segment overrides, except the optional enterprise rule below. The global delivery switch must have no overrides.

   | Flag | Type / configuration | Initial state |
   |---|---|---|
   | `vigil_enabled` | Boolean global delivery switch, no overrides | Enabled |
   | `vigil_autonomy` | String: `observe`, `assist` or `act` | Enabled, `assist` |
   | `vigil_reply_style` | Multivariate, default `control`, one option `value_led` | Enabled |

3. **Create one occurrence metric:** event `demo_requested`, direction `up`.
4. **Create the experiment** on `vigil_reply_style`: 50% `control` and 50% `value_led`, enrolment between 1% and 100%, attached only to that metric, expected direction `increase`. The Flagsmith UI starts an experiment as soon as it is created.
5. **Optional segment.** A trait `segment = enterprise` overrides `vigil_autonomy` to `assist`. The backend enforces this cap independently.
6. **Restart and run Preflight.** Resolve the warehouse blocker before claiming the experiment is ready.
   - If the experiment is `created`, propose **Launch** and approve it.
   - If it is already `running` with no exposures, approve **Review binding**. This pins the model and policy baseline locally and does not change Flagsmith.

Set `GEMINI_MODEL` to a structured-output model that your account currently has access to.

## Configuration

All configuration is read from environment variables, or from `.env` locally. Keys stay on the backend.

| Variable | Required | Description |
|---|:---:|---|
| `FLAGSMITH_ENVIRONMENT_KEY` | Yes | Runtime flag evaluation and environment routing |
| `FLAGSMITH_ORG_API_KEY` | Yes | Backend-only Management API key with experiment and feature access |
| `FLAGSMITH_EXPERIMENT_ID` | Yes | The single sandbox experiment GoNoGo controls |
| `FLAGSMITH_PROJECT_ID` | | Resolves feature-state IDs for some Management API responses |
| `FLAGSMITH_API_URL` | | Defaults to Flagsmith Cloud: `https://api.flagsmith.com/api/v1/` |
| `LLM_PROVIDER` | | `gemini` (default) or `openai`. A choice saved in Connections takes precedence. |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Gemini only | Default model: `gemini-3.5-flash-lite` |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | OpenAI only | Default model: `gpt-4.1-mini` |
| `DATABASE_URL` | | Default `sqlite:///./gonogo.db`. Also supports `mysql://…` (MySQL/TiDB, with TLS verified automatically). |
| `ENABLED_FLAG` / `AUTONOMY_FLAG` / `EXPERIMENT_FLAG` | | Override the default flag names |
| `MANUS_JWT_SECRET`, `MANUS_PROJECT_ID`, `MANUS_OAUTH_API_URL`, `MANUS_OAUTH_PORTAL_URL` | Hosted only | Set by the hosting platform. When present, every app API requires sign-in. |

> [!CAUTION]
> Do not change `FLAGSMITH_API_URL` to a self-hosted Flagsmith without also implementing and testing runtime and event endpoint configuration.

## Usage

### Watch a real agent run

1. Open **Cockpit**, pick a preset question (or write your own) and press **Launch run**. You can also start a run from **Inbox**, then **New test lead**.
2. Watch the gates light up as real Flagsmith and model calls complete. A run usually reaches the draft in about 10 to 15 seconds.
3. In `assist` mode, open the lead and **Propose delivery**. Then use **Inspect & turn the key** to approve the exact reply.
4. Open the reply as the sandbox buyer (Inbox, then **Open as sandbox buyer**) to queue a real SDK exposure. Use **Request a demo** to queue a conversion.
5. Press **Stop agent** at any time. Delivery is blocked locally before the remote disable is attempted.

You can replay any past run from the Cockpit's run selector. For a full presenter walkthrough, use **Present demo** in the top bar or see [docs/demo.md](docs/demo.md).

### Generate experiment traffic (optional)

The script below sends **clearly labelled synthetic visitors** through the same SDK calls. Nothing is written to the GoNoGo database. It exercises the experiment pipeline and the evidence gate. It is *not* evidence about real buyers.

```bash
uv run python scripts/simulate_traffic.py --visitors 20 --dry-run
uv run python scripts/simulate_traffic.py --visitors 1200 --control-rate 0.08 --treatment-rate 0.16
```

## API reference

Interactive OpenAPI docs are available at **`/api/docs`** when the server is running.

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/healthz` | Unauthenticated readiness probe |
| `GET` | `/api/state` | Dashboard snapshot: leads, proposals, checks, events and live policy |
| `GET` | `/api/events` | Server-Sent Events stream of persisted audit events |
| `POST` | `/api/leads` | Create a sandbox lead and run Vigil (idempotent) |
| `POST` | `/api/preflight` | Run the four launch-readiness stations |
| `POST` | `/api/proposals` | Propose an action (deliver, launch, autonomy, stop, rollout …) |
| `POST` | `/api/approvals/{id}/approve` | Approve the exact proposal by fingerprint |
| `POST` | `/api/approvals/{id}/reject` | Reject a proposal |
| `POST` | `/api/emergency-stop` | Block delivery locally, then disable remotely |
| `POST` | `/api/leads/{id}/exposure` | Queue the buyer-view exposure event |
| `POST` | `/api/leads/{id}/demo-request` | Queue the `demo_requested` conversion |
| `POST` | `/api/experiments/{id}/refresh` | Read experiment results from Flagsmith |
| `GET` | `/api/brief` | Deterministic Morning Brief |

All mutations require the `X-CSRF-Token` header. The browser manages the HTTP-only session cookie. No API accepts arbitrary file paths, external recipient addresses, management endpoints or executable tool calls.

The dashboard uses shareable hash routes: `#/overview`, `#/cockpit`, `#/inbox/<lead-id>`, `#/preflight`, `#/approvals` and `#/morning-brief`. Browser back and forward navigation, refresh and direct links all preserve the active workspace.

## Project structure

```text
GONOGO/
├── backend/
│   ├── main.py             # FastAPI app: routes, auth middleware, security headers, SSE, static UI
│   ├── service.py          # Mission logic: leads, drafting, proposals, approvals, stop, evidence
│   ├── clients.py          # Flagsmith SDK + Management API client
│   ├── agent.py            # Gemini / OpenAI drafting and fact-only rendering
│   ├── evidence.py         # Statistical evidence gate (HOLD / stop / rollout candidate)
│   ├── preflight.py        # Launch-readiness stations and instrumentation scan
│   ├── instrumentation.py  # The SDK event surface that Preflight checks
│   ├── auth.py             # Hosted sign-in (session JWT + OAuth code flow)
│   ├── db.py               # SQLite / MySQL store, audit log, canonical hashing
│   ├── config.py           # Settings from the environment
│   ├── facts.json          # Fictional Northstar knowledge base used to ground drafts
│   └── migrations/         # Alembic migrations (run on startup)
├── frontend/
│   └── src/
│       ├── App.tsx         # Shell, routing, Inbox, Preflight, Approvals, Morning Brief
│       ├── Overview.tsx    # Overview workspace
│       ├── LaunchPoll.tsx  # GO / NO-GO station roll call
│       ├── Cockpit.tsx     # Agent Cockpit: flight path, comms loop, replay
│       ├── AgentRunMap.tsx # Evidence-backed run graph
│       ├── Connections.tsx # Flagsmith checks and provider selection
│       ├── HoldToArm.tsx   # Press-and-hold launch key
│       └── Flap.tsx        # Split-flap readout
├── scripts/                # setup.py, start.sh, start.ps1, simulate_traffic.py
├── tests/                  # pytest suite (API, auth, workflow, evidence, DB URLs)
├── docs/                   # Demo scripts, verification record, reviews, assets
└── Dockerfile              # Builds the UI and serves it with FastAPI on $PORT
```

## Development

Run the backend and the Vite dev server side by side:

```bash
# Terminal 1: API with auto-reload
uv run uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload

# Terminal 2: UI with hot reload (proxies /api to :8000)
cd frontend && npm ci && npm run dev    # http://127.0.0.1:5173
```

### Checks

```bash
uv run pytest                          # backend tests
uv run ruff check backend tests        # lint
uv run python -m compileall -q backend
cd frontend
npm run format:check                   # Prettier (npm run format to fix)
npm run build                          # TypeScript + production build
```

[GitHub Actions](.github/workflows/ci.yml) runs all of these on every push and pull request. Provider fakes exist only in the automated tests. Live checks need your own accounts. See the [verification record](docs/verification.md) for tested behaviour.

## Deployment

The root `Dockerfile` builds the React UI and serves it from FastAPI on `$PORT` (default `3000`).

```bash
docker build -t gonogo .
docker run -p 3000:3000 --env-file .env gonogo
```

- **Storage.** With a `mysql://` `DATABASE_URL`, the app uses a pooled PyMySQL engine with verified TLS, and Alembic migrations run on startup. The approval claim is a single-winner conditional update, so double approvals are impossible.
- **Access.** When the hosted `MANUS_*` variables are present, every `/api/*` route except health and sign-in returns `401` until the user signs in. The session is a JWT bound to the project ID, and the OAuth callback validates a single-use state nonce. CSRF and same-origin checks still guard every write.
- **Local mode is unchanged.** Without those variables, the app keeps the loopback-only, no-login sandbox behaviour.
- **Secrets.** Set the Flagsmith and model keys as host secrets, never in the repository.

## Security model and limitations

GoNoGo is a **hackathon MVP**, not a production service. Read this before relying on it.

- Approvals are local confirmations, **not authentication or two-person authorisation**.
- Stop cannot retract a reply that was already delivered. The app supports **one server worker** at a time.
- SQLite audit records are append-only at the application level, but **not tamper-proof**. A local administrator can modify the database. Local session cookies are intended for loopback HTTP only.
- Changes made externally between remote validation and mutation cannot be made atomic without conditional writes on the provider side. Use a dedicated environment with one operator.
- Preflight scans only the bundled Python instrumentation. It is not a general-purpose static analyser.
- The app never fabricates statistics or forces a winner. A small interactive demo will normally show **HOLD**. Test fixtures exercise positive evidence separately and are never presented as live results.
- **No real sales improvement has been established.** `backend/facts.json` describes a fictional product.

## Documentation

| Document | Contents |
|---|---|
| [docs/demo.md](docs/demo.md) | Extended engineering walkthrough and failure rehearsal |
| [docs/demo-video-script.md](docs/demo-video-script.md) | Timed 2½-minute demo video script |
| [docs/verification.md](docs/verification.md) | Tested behaviour and the remaining live-account checks |
| [docs/judge-review.md](docs/judge-review.md) | Review rounds and fix log |
| [docs/hackathon-alignment.md](docs/hackathon-alignment.md) | Scorecard mapping and submission checklist |
| [docs/project-audit-flagsmith-hackathon.md](docs/project-audit-flagsmith-hackathon.md) | Architecture, live verification, code review and remaining work |

Flagsmith references: [experiment setup](https://docs.flagsmith.com/experimentation/set-up-with-a-coding-agent), [SDK instrumentation](https://docs.flagsmith.com/experimentation/run-an-experiment) and [result interpretation](https://docs.flagsmith.com/experimentation/analyse-an-experiment).

<details>
<summary><b>For hackathon judges: where to look first</b></summary>

<br />

Submitted to **Toggle Wars, Track 02: AI Agents and Feature Flags** ([event rules](https://www.wemakedevs.org/hackathons/flagsmith/rules)).

| Scorecard line | Where to see it |
|---|---|
| Use of Flagsmith | Overview, then **Poll the stations**: live flag policy, experiment status and warehouse readiness. Approved launch, stop, end and rollout actions call the Flagsmith Management API. SDK exposure and conversion events feed Experimentation. |
| Human approves changes | Approvals, then **Inspect action**: the exact payload and its SHA-256 fingerprint, then *press and hold* the key. A changed state makes the approval stale. |
| Clear output | The **Cockpit** replays every run as gates and radio calls from persisted events. The Morning Brief and Flight recorder show every decision. |
| Safety | **Stop agent** blocks locally first, then turns off `vigil_enabled`. The enterprise autonomy ceiling is enforced in code. Rollout is proposed only when the credible interval excludes zero. |

</details>

## Contributing

Contributions, bug reports and ideas are welcome.

1. **Open an issue** describing the bug or the proposed change before starting large work.
2. **Fork** the repository and create a branch: `git checkout -b feat/short-description`.
3. **Keep the safety guarantees.** Never add simulated results, automatic replays of uncertain events, or a path that changes Flagsmith without an exact-payload approval.
4. **Add or update tests** for behaviour changes, and make sure every check in [Development](#development) passes.
5. **Open a pull request** with a clear description and, for UI changes, screenshots.

Please report security issues privately through [GitHub Security Advisories](https://github.com/Omkarchaithanya/GONOGO/security/advisories/new) rather than in a public issue.

## License

No license has been chosen for this project yet. Until a `LICENSE` file is added, all rights are reserved by the author. If you would like to use the code, please open an issue.

## Acknowledgements

- [Flagsmith](https://www.flagsmith.com/) for feature flags, segments and Experimentation
- [WeMakeDevs](https://www.wemakedevs.org/hackathons/flagsmith) for the Toggle Wars hackathon
- [Google Gemini](https://ai.google.dev/) and [OpenAI](https://platform.openai.com/) for model providers
- [FastAPI](https://fastapi.tiangolo.com/), [React](https://react.dev/), [Vite](https://vite.dev/), [Lucide](https://lucide.dev/) and [IBM Plex](https://www.ibm.com/plex/)

<div align="center">
<br />
Built by <a href="https://github.com/Omkarchaithanya">Omkar Chaithanya R</a>. <i>Every action leaves a trail.</i>
</div>
