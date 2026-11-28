# GoNoGo for Flagsmith — Hackathon Audit and Completion Plan

**Reviewed:** 2026-11-26 (IST)  
**Project:** GoNoGo for Flagsmith, featuring Vigil  
**Recommended track:** Toggle Wars Track 02 — AI Agents and Feature Flags  
**Review type:** source review, official-rule review, local test run, and read-only live account verification

## Executive assessment

GoNoGo is a local control room for a bounded AI sales assistant. Flagsmith controls runtime autonomy, delivery permission, and reply-style experiment assignment. GoNoGo adds exact-action approval, a local stop, fact-constrained replies, an audit record, and evidence-based experiment review. Its strongest hackathon story is **“the agent can prepare work, but it cannot cross the delivery boundary without current policy and the required human approval.”**

The product is technically coherent for a focused Track 02 demo. It is not a generic multi-agent platform and it is not production-ready. The repository uses the existing Python/FastAPI and React/Vite application; the architecture notes’ Next.js, Redis, job queue, vector database, authentication, and multi-agent stack are options for a larger product, not required work for this hackathon.

### Current verified state

The following came from the local app and a read-only Flagsmith check on **November 26, 2026 around 21:00 IST**, followed by a fixed Gemini connection test at **21:01 IST**. No remote feature, experiment, rollout, lead, exposure, or conversion was changed or sent during validation.

| Area | Observed state |
|---|---|
| Local backend | Health endpoint responds; configured for Gemini and Flagsmith |
| Gemini | Live test succeeded with `gemini-3.5-flash-lite`; the `.env` key was not printed |
| Flagsmith project / experiment | Project `55582`; experiment `404`, status `running` |
| Runtime policy | `assist`; delivery enabled |
| Preflight | Identity `GO`; telemetry `GO` at 52% enrollment; policy `GO`; data readiness `NO_GO` |
| Warehouse | `pending_connection`; experiment results are not yet available |
| Local experiment baseline | Missing for experiment `404`; GoNoGo previously rejected drafts for this running experiment |
| Local lead / result data | No leads; saved app snapshot is `HOLD`. A later read-only results request returned an as-of metric with an empty variants map, which the new guard interprets as zero reported exposures. |
| Submission | README exists; this workspace has no `.git` directory, so a public GitHub repository is not verified; no demo video was found |

The warehouse condition is a real external blocker. Flagsmith documents that the first event can take a few hours to process, and the warehouse remains pending until an event arrives. Until status is `connected`, GoNoGo correctly keeps overall launch readiness at **NO GO** and cannot claim experiment results. [Warehouse setup and statuses](https://docs.flagsmith.com/experimentation/connect-a-warehouse)

The running experiment created a second usability problem: Flagsmith’s UI creates/starts an experiment immediately, while the old GoNoGo flow only recorded its model/prompt baseline when GoNoGo itself started a `created` experiment. A running experiment without that local baseline could not be used for drafts. This review adds an explicit, human-approved local binding flow. A read-only live check found an as-of result with one matching metric and an empty variants map, and the full adoption guard passed. The binding refuses if exposures already exist or the result schema is unknown, records no fake result, and does not mutate Flagsmith. The local binding proposal has not been created or approved; the updated backend is now running and exposes the review path, which remains subject to the user’s explicit in-app approval.

## Official hackathon fit

Toggle Wars publishes four overall criteria: **Use of Flagsmith, Impact, Creativity, and Demo video**. Track 02 specifically looks for a Flagsmith CLI/API/MCP connection, real time savings, human approval of changes, and clear output. No numeric criterion weights are published on the official page. GoNoGo uses the Flagsmith Python SDK and Management API; it does not currently use the CLI or MCP, and it should not claim either. The event distinguishes Track 02 from Track 04, which specifically requires a CLI-driven Agent Skill. [Official judging criteria and tracks](https://www.wemakedevs.org/hackathons/flagsmith)

| Criterion | What the current project can demonstrate | Remaining proof |
|---|---|---|
| Use of Flagsmith | Live runtime flags, keyed variation assignment, experiment status/results reads, approval-gated API operations, and SDK event submission | Show a fresh live policy check, bound experiment, and the actual Flagsmith experiment page. The current warehouse is pending. |
| Impact | Prevents an AI sales assistant from delivering outside its live policy and approval boundary | Measure time saved against a manual baseline before making a productivity claim. Do not claim sales lift without a valid experiment result. |
| Creativity | Treats an AI agent’s authority as an operator-controlled rollout. The new run trace shows persisted backend events rather than invented “agent thinking.” | Make the agent → policy → human decision → sandbox delivery story clear in the recording. |
| Demo video | The existing Present Demo view contains a rehearsal outline and evidence checklist | Record a short video of the working build; check the final link from a signed-out browser and keep a local backup. |
| Track 02 | Python SDK + Management API, human-reviewed proposals, explicit local/remote stop state, readable verdicts | Show a real approval and explain API/SDK roles. Do not claim CLI/MCP use or external email/CRM delivery. |

The official rules allow a head start, require Flagsmith to be core, allow AI coding assistants if the entrant understands the code, and require a **public GitHub repository, setup/Flagsmith README, and short demo video**. Solo entry is allowed; teams may have up to four people, and each member must register. Confirm registration and team membership in WeMakeDevs; they cannot be inferred from this codebase. [Official rules](https://www.wemakedevs.org/hackathons/flagsmith/rules)

## Research conclusions applied to this repository

The two supplied architecture notes propose a generic metadata-driven multi-agent workbench with search, external tools, background workers, and a live sandbox. These are idea references, not executable project requirements. Applying them literally would require a rewrite and would make claims the code cannot support. The useful parts adopted here are:

- **Show observed work:** persist the actual Flagsmith assignment, policy result, model-request lifecycle, approval, delivery, and telemetry queue state. The Overview now presents these as an event-backed run trace.
- **Keep the authority boundary explicit:** feature evaluation and approval stay in the backend; the browser never receives the Flagsmith organisation API key.
- **Validate at boundaries:** structured model output, current policy checks, identity/event matching, configuration fingerprints, and result-schema validation remain explicit.
- **Use metadata only where it helps:** IDs, status, variant, model/provider and timestamps are recorded from actual state. Product facts, supported actions, and the one experiment remain deliberately domain-specific.

The “zero hard-coding for any contract or tool” requirement is not a sensible description of this focused demo. The product has a bounded Northstar fact set, three named flags, a `demo_requested` metric, two reply variants, and a known set of actions. Generalizing these into arbitrary tools, prompts, contracts, and templates would add untested scope. Do not label the current app generic or multi-agent.

## System design

```mermaid
flowchart LR
  Browser[React 19 / Vite control room] -->|same-origin REST + CSRF| API[FastAPI local API]
  Browser <-->|SSE updates + polling fallback| API
  API --> Mission[Mission service / approval and policy gates]
  Mission --> SDK[Flagsmith Python SDK\nruntime policy, assignment, events]
  Mission --> Management[Flagsmith Management API\nexperiment reads and approved actions]
  Mission --> Model[Gemini or OpenAI\nstructured draft only]
  Mission --> SQLite[(SQLite records + audit events)]
  SDK --> Warehouse[Flagsmith experiment warehouse]
```

### Current stack and purpose

| Layer | In-repository technology | Role / boundary |
|---|---|---|
| UI | React 19, TypeScript 5.9, Vite 7, Tailwind CSS 4, lucide-react | Local control room, Connections, run trace, inbox, preflight, approvals and evidence views |
| API | Python 3.12, FastAPI, Uvicorn, Pydantic Settings | Local HTTP API, input validation, loopback/origin/CSRF protections, SSE event cursor |
| Flagsmith runtime | `flagsmith` Python SDK `>=6.6,<7` | Evaluates policy and identity assignment; queues exposure/conversion events |
| Flagsmith control | HTTPX Management API client | Reads experiment, warehouse, metrics/results; performs explicitly approved Management API changes |
| AI | `google-genai`; `openai` | One structured reply-draft call per lead; no external browsing/search agent |
| Persistence | SQLAlchemy 2, Alembic, SQLite | Local JSON records, approval state and application audit event table |
| Validation | Pytest, Ruff, TypeScript compiler, Prettier, Vite build | Regression, lint, type-check, formatting and production bundle |
| Operations | PowerShell `scripts/start.ps1`, `scripts/setup.py` | Windows setup/start and local demo configuration |

### Important runtime boundaries

- The environment key and organisation API key are loaded by the backend from `.env`; never expose them to the React bundle or commit `.env`.
- Flagsmith chooses behavior; model output is not authority. A deterministic delivery gate and current live policy checks run after drafting and again before delivery.
- A stable lead ID is used as the Flagsmith identity for assignment, exposure and conversion. Exposure is recorded only on the sandbox buyer view; `demo_requested` is queued only when that interaction is explicitly clicked.
- SDK queueing is not a warehouse receipt. The UI and logs must continue to call it “queued” until Flagsmith reports events/results.
- SSE indicates backend event changes; polling is fallback. A live indicator means the browser has the event stream open, not that model reasoning is being streamed token-by-token.
- The SQLite audit is application append-only, not cryptographically tamper-proof. The application is loopback-only, single-process, and not a public multi-user deployment.

## Codebase review and changes

| File / group | Responsibility and review result |
|---|---|
| `backend/main.py` | FastAPI lifecycle, local security boundary, request models, routes and SSE. Added the approved `adopt_experiment` action to the request contract. |
| `backend/service.py` | Mission workflow and state transitions. Added persisted assignment/model/policy trace events, lead-linked approval events, and a guarded local binding for an already-running experiment with verified zero exposures. |
| `backend/clients.py` | Flagsmith SDK and Management API adapters. Fixed scalar feature-ID response handling; nested and ID response forms are supported, while unknown mappings fail closed. |
| `backend/agent.py` | Gemini/OpenAI structured output, approved fact list, eligibility and grounded response rendering. It is one bounded model call, not a browsing or multi-agent system. |
| `backend/instrumentation.py` | SDK exposure and conversion sends. Event name and identity are aligned with the Flagsmith metric. |
| `backend/preflight.py` | Bounded scan of this repository’s instrumentation plus live checks for experiment/metric/policy/warehouse. It is not a general static analyzer. |
| `backend/evidence.py` | Parses live Flagsmith result shapes and returns HOLD for missing, stale, malformed or insufficient evidence. No synthetic uplift is produced. |
| `backend/db.py`, `backend/migrations/` | SQLAlchemy records, SQLite settings, audit rows and schema migration. Local-only durability; not a tamper-proof ledger. |
| `backend/config.py`, `backend/facts.json` | Environment settings and the bounded product facts. Secret values remain secret-wrapped. |
| `frontend/src/App.tsx` | Navigation and full user flow. Added an explicit binding prompt when the last live check reports a running experiment with no local baseline. |
| `frontend/src/Overview.tsx` | Judge-facing overview. Added a latest-run trace rendered from persisted backend events and a real SSE/polling status indicator. |
| `frontend/src/Connections.tsx` | Live Flagsmith and agent checks; explains that `.env` changes require a backend restart. |
| `frontend/src/types.ts`, `api.ts` | Frontend contracts and same-origin API/session/CSRF handling. |
| `frontend/src/console.css`, `style.css` | Responsive visual system; added trace and binding layouts. |
| `frontend/src/DemoGuide.tsx` | Manual four-scene rehearsal and truth labels; does not record video or trigger actions. |
| `tests/` | API/security, settings/client, connection, preflight/evidence and mission workflow regression suites. Added run-trace, safe baseline-binding and “existing exposure blocks binding” cases. |
| `scripts/` | Local setup and Windows start scripts. |

## Flagsmith experimentation requirements

Flagsmith marks Experimentation **Beta**. The supported sequence is a connected environment warehouse, event-derived metric, multivariate flag and experiment configuration, SDK exposure/conversion events, then live result analysis. Python experimentation support begins at SDK `6.3.0+`; this project pins `>=6.6.0`, which clears that minimum. [Experimentation overview](https://docs.flagsmith.com/experimentation) · [Python SDK versions and instrumentation](https://docs.flagsmith.com/experimentation/run-an-experiment)

Current experiment contract in code:

- `vigil_enabled`: global delivery switch; global-off wins.
- `vigil_autonomy`: `observe`, `assist`, or `act`; the backend also caps enterprise leads at assist.
- `vigil_reply_style`: multivariate control value `control` plus the keyed treatment `value_led`.
- One occurrence/up metric whose event name is exactly `demo_requested`.
- The same stable lead ID joins identity assignment, exposure and conversion.
- Treatment allocation is 50%; enrollment can be staged from greater than 0% to 100%. Current live preflight reports 52% enrollment as valid.
- Metrics aggregate events per identity. Flagsmith warns that delivery is at least once; occurrence is the most robust choice here. Count/Sum/Mean could be inflated by retries. [Metric definitions and delivery behavior](https://docs.flagsmith.com/experimentation/create-metrics)
- Flagsmith’s results are Bayesian: inspect exposure counts, credible intervals, win probability, result timestamp and sample-ratio mismatch. Flagsmith says low-sample variations remain “Collecting data”; a 95% chance-to-win banner is a recommendation, not proof of universal uplift. [Result analysis](https://docs.flagsmith.com/experimentation/analyse-an-experiment)

Do not end the existing experiment just to reset it: Flagsmith freezes results when an experiment is ended and it cannot be restarted. If recorded exposures exist, the new local binding path blocks. Use an experiment with an honest, captured baseline rather than attaching a new prompt/model version to historical traffic. [Experiment lifecycle](https://docs.flagsmith.com/experimentation/create-an-experiment)

## Judge-ready demo flow

The one-minute demo should use one fictional, clearly labeled sandbox lead and show only real actions:

1. **Show live connections:** Gemini’s successful test and Flagsmith’s live policy/experiment state.
2. **Show preflight:** explain the warehouse gate. If it is still pending, say so; do not present it as a pass.
3. **Bind or launch safely:** use the approved local baseline binding only if the live experiment has zero exposures; otherwise use an experiment whose baseline was captured through GoNoGo.
4. **Create a sandbox lead:** show actual run trace entries for assignment, policy, model request and validated draft.
5. **Review and approve:** show the exact reply/action fingerprint and approval; delivery remains inside the local inbox.
6. **Show event state:** open buyer view and request a demo only if you intend to send real sandbox telemetry. Say “queued by SDK”; do not promise immediate warehouse processing.
7. **Finish honestly:** show the Flagsmith results page when data is available; otherwise show HOLD and explain what is still needed.

The UI rehearsal timer is not a recording feature. Save a backup video as soon as the end-to-end flow works; use another network or a hotspot for the live run.

## Remaining work, ranked

### P0 — before claiming a complete live experiment

1. Connect the Flagsmith warehouse and wait until its card says `Connected`. The current `pending_connection` status is the hard blocker. A test event is optional; if you send one, make it a clearly identified sandbox action, not fabricated user traffic.
2. Restart the backend with `scripts\start.ps1` so it loads the latest backend and built frontend. Re-run **Check Flagsmith** and Preflight.
3. In the Experiment panel, use **Review binding** only if it appears for the running experiment. Approve it only after reviewing the exact payload; the server rechecks zero exposures, live status and required preflight stations before writing a local baseline.
4. Use one fictional lead to validate assignment → live policy → Gemini draft → human approval → sandbox delivery → buyer exposure → `demo_requested`. Refresh results only after Flagsmith has processed events. SDK events do not have a per-event ingestion receipt.
5. Record the actual demo and verify public access. Do not claim “no latency” or “high accuracy” without measured latency/quality data.

### P1 — submission

- Create/verify the public GitHub repository, inspect exact files before publishing, and confirm `.env`, SQLite databases, artifacts and private data are excluded.
- Confirm WeMakeDevs registration and team members.
- Add the public repository URL and a short working demo video to the submission; record a local backup.
- Rehearse the one-minute script and be prepared to explain which actions are live, which data is fictional, and what the warehouse status means.

### P2 — beyond this hackathon demo

If this becomes a real multi-user service, do a separate threat model and deployment design: external identity/auth, PostgreSQL and backup/retention policy, rate limits, audit integrity, secrets manager, structured observability, worker/job orchestration, concurrency controls and deployment CI. Those are not prerequisites for the current loopback sandbox and should not be added as a rushed rewrite.

## Validation performed

- Full backend suite: **63 passed**, with one existing Starlette/httpx deprecation warning.
- Ruff: pass.
- Python compile check: pass.
- Frontend Prettier check: pass.
- TypeScript/Vite production build: pass.
- Regression coverage includes real trace order, HTTP proposal routing, human-approved baseline binding, refusing adoption after exposures, and refusing adoption when results are not computed.
- Restarted app health/connections/state read: Gemini and Flagsmith configured; experiment `404` is `running`; local baseline is not yet bound; no leads exist. A fixed Gemini test at 21:01 returned `CONNECTED` and eligible output using `gemini-3.5-flash-lite`.
- Fresh read-only live Flagsmith check at 21:00: runtime policy connected, experiment connected/running, warehouse not ready. Fresh preflight: Identity `GO`, Telemetry `GO` (52% staged enrollment), Policy `GO`, Data Readiness `NO_GO`. A separate read-only results call confirmed a matching metric with zero reported variation exposures, and the code’s live adoption guard passed against the account.

The live baseline binding itself has not been proposed or approved in the user’s workspace, and no lead, exposure, conversion, experiment launch/end, or rollout was sent during validation.

## Sources reviewed

- [Toggle Wars overview, tracks, judging and FAQ](https://www.wemakedevs.org/hackathons/flagsmith)
- [Toggle Wars official rules](https://www.wemakedevs.org/hackathons/flagsmith/rules)
- [Toggle Wars official resources](https://www.wemakedevs.org/hackathons/flagsmith/resources)
- [How to Win Toggle Wars: track guidance and experiment wiring pitfalls](https://www.wemakedevs.org/blogs/how-to-win-toggle-wars)
- [Flagsmith Experimentation overview](https://docs.flagsmith.com/experimentation)
- [Connect a warehouse](https://docs.flagsmith.com/experimentation/connect-a-warehouse)
- [Create metrics](https://docs.flagsmith.com/experimentation/create-metrics)
- [Create an experiment](https://docs.flagsmith.com/experimentation/create-an-experiment)
- [Run an experiment / supported SDKs](https://docs.flagsmith.com/experimentation/run-an-experiment)
- [Analyse an experiment](https://docs.flagsmith.com/experimentation/analyse-an-experiment)
- [Set up an experiment with a coding agent](https://docs.flagsmith.com/experimentation/set-up-with-a-coding-agent)
- [Management API authentication and secret handling](https://docs.flagsmith.com/integrating-with-flagsmith/flagsmith-api-overview/management-api/authentication)
- [Flagsmith open-source platform repository](https://github.com/Flagsmith/flagsmith)
- [Flagsmith Python SDK repository](https://github.com/Flagsmith/flagsmith-python-client)

The supplied architecture notes were reviewed as proposals and compared against the actual repository. Private newsletters/email, social accounts, and missing link/CSV/ZIP files were not used as evidence. Official rules and Flagsmith documentation take precedence over inspiration content.
