# Verification record

## Hosted release — November 28, 2026

- Backend suite: **72 passed** (adds hosted sign-in, forged-project rejection, OAuth state, and managed-DSN tests). Ruff, compileall, Prettier, TypeScript, and the Vite build pass.
- Managed TiDB: migrations apply; Unicode round-trips; the approval claim is single-winner. `/api/state` dropped from 6.5 s to 1.16 s after batching the dashboard read into one session.
- Hosted access: unauthenticated APIs return 401; a valid project session gets 200; writes without CSRF or from a foreign origin get 403; sign-in redirects to Manus with the correct callback.
- Browser re-audit after the legibility and mobile fixes: all six tabs at 1440/1024/768/390 px, populated states, and the interaction flow show no overflow and no JavaScript errors.
- See `docs/judge-review.md` for the full findings and fix log.

## Current verification — November 28, 2026

- Backend suite: **68 passed**, with one Starlette/httpx adapter deprecation warning. This includes a new regression test that rejects a duplicate pending delivery proposal for the same lead and a hermetic missing-provider-key test.
- Ruff, Python compilation, frontend Prettier, TypeScript, and the Vite production build pass. The final built bundle is 317.80 kB JavaScript (97.74 kB gzip) and 94.08 kB CSS (20.98 kB gzip).
- Added URL-backed workspace routes (`#/overview`, `#/inbox/<lead-id>`, `#/preflight`, and others), browser back/forward support, scroll reset on tab change, and a skip-to-content control. Browser verification confirmed reload and back navigation restore the correct tab and active navigation state.
- Added dialog labelling and body scroll locking. The mobile approval dialog fits within a 390px viewport without horizontal overflow.
- Added conservative response headers: `nosniff`, `DENY` framing, no-referrer, a restricted permissions policy, same-origin opener policy, a CSP on the dashboard HTML, immutable caching for hashed assets, and `no-store` for API responses.
- Browser audit at 1440, 1024, 768, and 390px across all six tabs found no horizontal overflow, no JavaScript errors, and no clipped navigation labels. Mobile navigation uses 9px labels and six equal-width targets that fit a 390px viewport.
- Populated-state browser checks confirmed the running experiment no longer offers an invalid launch action, pending delivery proposals replace the delivery/regenerate actions with a review path, and an uncertain exposure shows an inspection message without issuing a replay request.
- No Flagsmith mutation, lead, exposure, conversion, launch, stop, or rollout was sent during this verification. Service credentials are not configured in this sandbox, so live provider and live Flagsmith behavior remains unverified here.
- CI workflow added for backend tests, Ruff, Python compilation, frontend formatting, TypeScript, and the production build. A Linux/macOS `scripts/start.sh` mirrors the existing Windows start flow.

## Prior verification — November 26, 2026

- After restarting the app from the updated source, `/api/health`, `/api/connections`, and `/api/state` respond successfully; state reports experiment `404` as `running` and `baseline_ready: false`.
- Fresh read-only live Flagsmith check at 21:00 IST: policy `assist` with delivery enabled; experiment `404` connected/running; warehouse `pending_connection`. Fresh preflight: Identity `GO`, Telemetry `GO` (52% staged enrollment), Policy `GO`, Data Readiness `NO_GO`.
- Fixed Gemini connection test at 21:01 IST returned `CONNECTED`, provider `gemini`, model `gemini-3.5-flash-lite`, eligible structured output. It creates no lead or Flagsmith experiment event.
- Full backend suite after the current changes: **63 passed**, with one existing Starlette/httpx adapter deprecation warning.
- Ruff and Python compile checks passed. Frontend Prettier check and TypeScript/Vite production build passed.
- Local health and connections checks report Flagsmith configured and Gemini connected. A live model probe succeeded with `gemini-3.5-flash-lite`; the secret key was not printed.
- Read-only Flagsmith account check: project `55582`, experiment `404` running, runtime policy `assist` with delivery enabled, warehouse `pending_connection`.
- Latest saved preflight: `IDENTITY GO`, `TELEMETRY GO` (52% enrollment, valid staged rollout), `POLICY GO`, `DATA_READINESS NO_GO`.
- A read-only results request returned a computed metric with an empty variants map; the new baseline guard confirmed zero reported exposures and that the running experiment is eligible for a **local human-approved binding**. The binding has not been proposed or approved.
- No lead, exposure, conversion, experiment launch/end, flag update, or rollout was sent during validation. No Flagsmith state was mutated.
- Added event-backed run trace rows for actual assignment, model request, policy, approval, delivery and telemetry states. UI status reports the real SSE connection and otherwise labels the polling fallback.
- The active running experiment previously had no GoNoGo baseline, which blocked drafts. The new binding path requires the experiment to remain running, no local leads, passing identity/telemetry/policy checks, a matching result metric, and zero recorded exposures. It writes only a local baseline after proposal approval.

## Historical verification — November 23, 2026

## Verified locally

- 55 automated tests pass against temporary SQLite databases and test-only provider doubles.
- Coverage includes login-free local HTTP workflow, CSRF/origin/host checks, approval tampering and expiry, policy/model invalidation, concurrent approval, observe/assist/act behavior, enterprise ceiling, emergency-stop races, restart persistence, uncertain mutation reconciliation, and interrupted telemetry replay prevention.
- Evidence tests cover zero-crossing intervals, positive/negative results, stale timestamps, sample-ratio mismatch, missing fields, low counts, metric mismatch, and non-finite values.
- Instrumentation tests cover stable identity, unsupported patterns, unstable identity, event parity and restricted patch validation.
- TypeScript checking and Vite production build pass. Ruff checks pass.
- The real local server starts and applies Alembic migrations. The generated `.env` loads with empty optional IDs without a login password.
- Browser checks against the real application (without service credentials): explicit failed draft, retry control, preflight failure messages, local emergency stop, unconfirmed remote stop, Morning Brief, navigation, and desktop/narrow-screen layout.

Earlier browser verification used `.cache/ui-verification.db`, separate from the default application database. Its failed test lead is not customer data or a live provider result.

Current browser verification also confirmed direct access without login, read-only Flagsmith checks with explicit missing-configuration errors, OpenAI selection, missing-key agent-test feedback, and restoring Gemini. Provider adapter tests cover both SDK branches, refusal handling, persisted selection, and switching restrictions.

## Live account check — November 23, 2026

- Flagsmith environment and organisation API credentials are configured. Read-only Management API requests succeeded for project **GoNoGo** (ID `55582`) and its **Development** environment (ID `119096`); the Python SDK initialised successfully (version `6.6.0`). Secret values were not logged.
- The project currently has **no features**, and the Development environment returns **no runtime flags**. The app's live policy check therefore fails closed, as intended; delivery is not ready.
- The environment's experiment list is empty. There is no experiment ID to configure yet. Create the required feature, variation, metric and draft experiment in the Flagsmith dashboard, then copy the resulting experiment ID into `FLAGSMITH_EXPERIMENT_ID`.
- The Flagsmith warehouse connection reports `pending_connection`; it is not ready to ingest or analyze events yet.
- Neither Gemini nor OpenAI credentials are configured, so live agent drafting is unavailable. Provider-double tests do not establish live model access.
- No live experiment was created or modified, and no launch, event submission, or result refresh was performed during this check.

## Live integration and project verification — November 24, 2026

- Read-only Flagsmith Management API checks succeed for project **GoNoGo** (`55582`) and configured experiment **Vigil reply style test** (`404`). The experiment is already `running`; it was launched outside GoNoGo. No remote state was changed during verification.
- The runtime SDK is Flagsmith Python `6.6.0`. The live global policy evaluates to `assist` with delivery enabled. Required flags exist, and the experiment treatment key is now `value_led` with value `value_led`.
- The experiment's metric is **Demo requested**, occurrence / up, for event `demo_requested`, matching the app's instrumentation.
- Live Preflight: IDENTITY `GO`; POLICY `GO`; TELEMETRY `NO_GO` because the running experiment reports 52% enrollment rather than the required 100%; DATA_READINESS `NO_GO` because the Flagsmith warehouse reports `pending_connection`.
- The live experiment results endpoint currently returns no results. No test traffic or conversion events were sent during verification.
- Neither Gemini nor OpenAI credentials are currently configured, so the live agent probe and drafting path are unavailable.
- Local project checks: `55 passed` with one Starlette/httpx deprecation warning; Ruff passed; frontend Prettier check and Vite production build passed.
- A standalone Uvicorn smoke check using an isolated verification database returned HTTP 200 for `/api/health`, `/api/connections`, and `/api/state`; health reports `configured: false` because no Gemini/OpenAI key is present.
- A temporary headless Chrome walkthrough exercised Overview, Connections, Inbox, Preflight, Approvals, Morning Brief, Present Demo, Flight Recorder, Check Flagsmith, Run Preflight, the missing-agent-key response, and opening/closing the lead form without submitting. No failed browser resource responses or JavaScript runtime exceptions were observed during the instrumented interaction. No lead, conversion event, approval, launch, stop, or results refresh was submitted.
- Submission audit against the current WeMakeDevs page: prebuilding is permitted; a public GitHub repository, README, demo video, team registration, and a clear Flagsmith-centered demo are required. README is present. Public repository, registration, and demo video were not verified. The app is aligned most closely with Track 02 (AI Agents and Feature Flags), but its live agent workflow remains unverified until a provider key is configured.

There is one non-failing dependency deprecation warning: Starlette's TestClient warns that its existing httpx adapter is deprecated. No test fails because of it.

The SDK does not provide per-event receipts. Telemetry is labeled queued, not confirmed. An interrupted submission becomes uncertain and is not automatically replayed. Check the Flagsmith warehouse before resolving it operationally.

## Repeat checks

From the project root: `uv run pytest`, `uv run ruff check backend tests`.

From `frontend/`: `npm run format:check`, `npm run build`.

Windows sandbox note: Python's asyncio loop uses an internal loopback socket. In this restricted environment that socket blocked test startup; running the tests outside the sandbox completed successfully. This was an execution-environment restriction, not an application deadlock.

## Operations console redesign

- Added a responsive graphite/copper Overview with an interactive service map, persisted activity ledger, and inbox stage counts. No sample events or invented metrics are generated.
- Browser verification: connection check creates a timestamped ledger entry; evidence expands; backend shutdown shows stale data; restart reconnects. Mobile at 390px has no horizontal overflow; desktop layout inspected.
- State and health refresh on events and every 15 seconds. Read requests time out after 20 seconds. Connection availability is distinct from credential presence; experiment results retain their source timestamps and explicit refresh workflow.
- TypeScript and Vite production build pass. Live provider-account verification remains pending credentials.
