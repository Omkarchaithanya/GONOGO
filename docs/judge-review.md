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

## Round 3: live keys, redesign, and end-to-end judge test (Nov 28, late)

Run against the real Flagsmith project 55582, experiment 404 and live Gemini, on the hosted MySQL stack.

| Severity | Finding | Fix / outcome |
|---|---|---|
| Blocker | **Every approval failed on the hosted site** with "fingerprint mismatch". TiDB's JSON column returns Flagsmith's `52.0` and `50.0` as `52` and `50`, which changes the SHA-256 payload hash. It would also have marked every proposal STALE. | Number-stable canonical hashing (`backend/db.py`) plus a regression test. Re-verified live: `HUMAN_APPROVED → EXPERIMENT_BASELINE_BOUND → APPROVAL_EXECUTED`. |
| Blocker | Experiment 404 was started outside GoNoGo, so **no lead could run** until a one-time local baseline binding was approved | Binding approved through the UI with the new launch key. `baseline_ready: true`. |
| Blocker | The warehouse had sat at `pending_connection` since Nov 23. Per Flagsmith docs it connects only when the environment's first event arrives (up to a few hours), so no result could ever appear. | A real sandbox lead ran end to end: Flagsmith variant `value_led`, live policy `assist`, a grounded Gemini draft, an approved sandbox delivery, and **a real SDK exposure event** to start the warehouse connection. |
| High | The new IBM Plex fonts were inlined as `data:` URIs, which the app's own CSP blocks | Fonts are emitted as hashed files; the CSP stays strict at `font-src 'self'` |
| High | Two competing hero headlines on Overview pushed the verdict below the fold on mobile | The Launch Poll is the hero; the page `h1` is kept only for screen readers |
| Medium | The Flight Director station showed STANDBY while a draft awaited review | Shows **YOUR CALL** for pending approvals *and* drafts awaiting review |
| Medium | One test read real deployment credentials from the environment | An autouse fixture isolates every test from app environment variables |
| Low | The generic purple and lime palette looked like a default "AI tool" | The launch-console identity, below |

**Redesign: "Every station calls it. You turn the key."**
- **Launch Poll:** Overview is a flight director's GO / NO-GO roll call. Seven stations (Flagsmith, Vigil AI, Identity, Telemetry, Policy, Data, and you) show split-flap readouts driven only by live data. One NO GO holds the launch.
- **Hold-to-arm launch key:** approvals need a deliberate press-and-hold (pointer, Space or Enter). A tap does nothing, and the key stays locked until the exact payload is acknowledged.
- **Identity:** deep warm graphite with phosphor amber for "a human decides", signal green only for GO and alarm red only for NO GO / STOP. Type is IBM Plex Condensed, Sans and Mono, self-hosted. Reduced-motion is respected.
- **Judging assets:** a timed 2½-minute [demo video script](demo-video-script.md) mapped to the scorecard, a README "what judges should look at first" table, and a clearly-labelled `scripts/simulate_traffic.py` (the FAQ allows simulated traffic).

Verification for this round: 73 tests pass, with Ruff, Prettier, tsc and the build all passing. 18 signed-in tab/viewport combinations (1440, 1024, 390 px) on live data show no console errors, no failed requests and no overflow.

## Verification (round 2)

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

## Round 4: page audit and Agent Cockpit (Nov 28, night)

A signed-in Chromium audit covered 7 routes at 1440, 1024 and 390 px and checked console errors, failed requests, overflow, clipped text and links. It found no console errors and no failed requests, and the single external link resolves.

| Severity | Finding | Fix |
|---|---|---|
| Blocker | The sandbox dev server would not start because `.venv` and `node_modules` were missing (exit 127) | Dependencies restored, frontend rebuilt, dev command restarted |
| High | `/api/state` ran the DB snapshot and the live Flagsmith policy read serially (about 1.6 s, with 3.8 s spikes) | The two reads now run concurrently: about 1.13 s steady state |
| Medium | During the first load, metrics showed "Unavailable / Runtime flag disabled" and Overview said "No agent run recorded" even when runs existed | Explicit loading states until the first snapshot arrives |
| Low | Event labels in the run timeline were cut off with an ellipsis ("FLAG ASSIGNMENT RESO…") | Labels wrap |

**New: Agent Cockpit** (`#/cockpit`). This is a flight-path view of the agent run, with a radio-style comms loop, black-box replay and scrubber, run telemetry (model latency, human hold time), and a launch console. It was verified live end to end: a new lead flew through real Flagsmith and Gemini calls in about 13 s, held at YOUR CALL, and was then approved with the hold-to-arm key from the Cockpit. `HUMAN_APPROVED → POLICY_EVALUATED → REPLY_DELIVERED → APPROVAL_EXECUTED`. Two bugs were found and fixed during that test: the gates were unpositioned on a direct load of `#/cockpit`, and a draft awaiting review showed HOLDING instead of YOUR CALL.

## Flagsmith Feature Versioning v2 fix

Live testing showed that the emergency stop could not switch off `vigil_enabled`. The connected environment uses Feature Versioning v2, which rejects the legacy `/featurestates/` writes with HTTP 400. Stop sync, autonomy changes, resume and rollout were all affected, and resume only looked fine because the flag was never actually off.

`FlagsmithClient` now reads `use_v2_feature_versioning` from the environment and caches it. It fails closed when the value is unknown. On v2 environments, reads and writes go through the versioning-aware `/api/__future__/environments/{key}/features/{id}/` endpoint and are translated to the existing feature-state shape, so the service's snapshot, compare, write and read-back logic is unchanged. A live round trip (kill switch off, read back, on, read back) succeeded. Note that this endpoint cannot update flags when change requests are enabled.
