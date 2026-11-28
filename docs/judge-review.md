# GoNoGo — Judge Review and Fix Log

Reviewed November 28, 2026, against the Flagsmith hackathon criteria: working product, technical depth, Flagsmith integration, UX/polish, and production readiness. Every finding below was reproduced, fixed, and re-verified.

## Verdict

GoNoGo's core idea is strong. It is a human-in-the-loop mission control where **Flagsmith flags are the agent's runtime permissions** and experiments decide whether a new agent behaviour ships. The safety engineering is above typical hackathon level: exact-payload approvals with fingerprints, a single-winner approval claim, an emergency stop that blocks locally before syncing remotely, idempotent lead ingestion, and statistical evidence gates. The weak points were in presentation and in running anywhere other than the author's laptop. Both are addressed below.

## Round 1 — hackathon hardening (UI and workflow)

| Area | Problem found | Fix |
|---|---|---|
| Navigation | Tabs were not URL-addressable; reload or back lost the user's place | Hash routes (`#/inbox/<lead-id>` etc.), back/forward support, scroll and focus reset, skip link |
| Workflow | Invalid actions were offered (e.g. *Launch* on an already-running experiment) | Actions are gated on real experiment and telemetry state |
| Workflow | A lead could get duplicate pending delivery proposals | Backend rejects duplicates (regression test added); UI shows a review path instead |
| Telemetry | Uncertain exposures could trigger a replay | Inspection message shown, no replay request issued |
| Accessibility | Dialogs were unlabelled and the page scrolled behind them | `aria` labelling via `useId`, body scroll lock, mobile-safe dialog sizing |
| Security | No defensive response headers | nosniff, framing policy, no-referrer, permissions policy, COOP, CSP, cache rules |
| Delivery | No CI; Windows-only start script | GitHub Actions CI (tests, Ruff, compile, Prettier, tsc, build) and `scripts/start.sh` |

## Round 2 — permanent website and judge inspection

| Severity | Finding | Fix |
|---|---|---|
| Blocker | App was loopback-only with SQLite, so it could not be hosted | Container `Dockerfile`, `/healthz` probe, MySQL/TiDB support with pooled PyMySQL and migrations on startup |
| Blocker | No access control once public | Manus sign-in: HS256 `webdev_app_session` JWT bound to the project ID, OAuth code flow with a single-use state nonce, 401 gate on all app APIs, sign-in screen, Sign out control |
| Blocker | Managed DSN's Node-style `?ssl={...}` crashed PyMySQL on connect | DSN normalised; verified TLS with the certifi CA bundle (tests added) |
| High | Dashboard `/api/state` took **6.5 s** against the remote DB (11 sessions, 28 round-trips) | Single-session bulk read: **1.16 s**, 5.6x faster on the same link |
| High | Live-event stream ran blocking DB queries on the async event loop, so each open tab stalled every other request | Stream DB I/O moved to worker threads; polling interval adapted for remote DBs |
| High | Server reload/redeploy hung forever on "Waiting for connections to close" while a browser held the event stream | Bounded graceful shutdown (`--timeout-graceful-shutdown`) in dev and in the image |
| Medium | Mobile: "No agent run recorded" panel collapsed into a one-word-wide column | Responsive wrap rules for empty-state panels |
| Medium | 46 CSS rules used 7–8 px text, unreadable on a projector | Legibility pass: 7 px to 9 px, 8 px to 10 px; re-audited for overflow |
| Medium | Setup copy told hosted users to edit `.env` and run `scripts\start.ps1` | Copy covers both local `.env` and hosted project secrets |
| Medium | CSP `frame-ancestors 'none'` and `X-Frame-Options: DENY` blocked the hosted preview | Framing limited to self and Manus origins in hosted mode; still denied locally |
| Low | Platform route manifest missing (404) | `manus-routes.json` lists every hash route |

## Verification

- **Tests:** 72 backend tests pass (68 original plus 4 new for hosted auth and DSN handling). Ruff, compileall, Prettier, TypeScript, and the Vite production build all pass.
- **Browser:** 24 tab/viewport combinations (1440, 1024, 768, 390 px) checked in the empty state, plus populated states and a 16-step interaction flow. No horizontal overflow, no JavaScript errors. The only console messages are the expected 503 "Missing Flagsmith environment key" refusals.
- **Hosted:** checked against the managed TiDB database:
  - migrations apply and Unicode round-trips;
  - `claim()` returns True then False, so double approvals are impossible;
  - unauthenticated `/api/state` returns 401;
  - a valid session gets 200;
  - a forged `appId` is rejected;
  - missing CSRF and cross-origin writes return 403;
  - sign-in redirects to the Manus portal with the correct callback.
- **Container:** a frozen `uv sync --no-dev` from a clean copy boots and serves `/healthz`, `/`, and the route manifest.

## Still needed to win the live demo

1. **Add the Flagsmith and LLM keys to the hosted site:** `FLAGSMITH_ENVIRONMENT_KEY`, `FLAGSMITH_ORG_API_KEY`, `FLAGSMITH_EXPERIMENT_ID`, and `GEMINI_API_KEY` (or `OPENAI_API_KEY` with `LLM_PROVIDER=openai`). Until then the hosted app correctly refuses every action rather than simulating results.
2. **Connect the Flagsmith warehouse.** The last read-only check showed it `pending_connection`, which keeps Data Readiness at NO-GO.
3. **Rehearse the story with *Present demo*.** Preflight, approve a launch, add a sandbox lead, watch the run trace, then press Stop agent.
