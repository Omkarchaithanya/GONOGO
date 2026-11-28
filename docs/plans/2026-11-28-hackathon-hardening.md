# GoNoGo Hackathon Hardening Plan

**Goal:** Make the existing GoNoGo control desk reliable and judge-ready without weakening its evidence-first product rules.

**Architecture:** Keep the FastAPI + React/Vite architecture. Fix state-flow, experiment-action, and telemetry UX bugs in the existing components; add CI and portable start instructions; preserve all approval, policy, and audit boundaries.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy/SQLite, pytest, Ruff, React 19, TypeScript 5.9, Vite 7, Tailwind CSS 4.

**Spec:** Existing README and `docs/project-audit-flagsmith-hackathon.md`.

## Global Constraints

- No fabricated leads, statistics, provider output, or warehouse confirmations.
- No remote Flagsmith mutation without a human-approved, exact-payload proposal.
- Keep the application loopback-only and single-worker for this release.
- Preserve the three Flagsmith flags, `demo_requested` metric, and approval semantics.
- Keep all secrets in `.env`; never expose them to the browser.

## Review Focus

- A browser refresh or direct link should preserve the active workspace tab and selected lead.
- A tab change should not leave the new page scrolled to the previous page's position.
- A running Flagsmith experiment must not present a launch action that the backend will reject.
- An uncertain exposure or conversion must not invite a blind retry.
- Mobile navigation and icon-only controls must retain accessible names and usable tap targets.

## Tasks

### Task 1: Harden frontend navigation and feedback

**Files:**
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/console.css`
- Modify: `frontend/src/DemoGuide.tsx` (only if tab semantics need adjustment)

**Interfaces:**
- Produces: hash routes of the form `#/overview`, `#/inbox/<lead-id>`, and `#/morning-brief`.
- Produces: `navigate(tab, leadId?)` that updates React state and browser history.
- Produces: a skip-to-content control and `aria-current` on the active navigation item.

- [ ] Add hash parsing and browser back/forward handling.
- [ ] Scroll to the top when the active tab changes.
- [ ] Add accessible labels for icon-only controls and safe-area-aware mobile navigation.
- [ ] Clear stale action errors when navigating to a different workspace.

### Task 2: Fix experiment and telemetry action states

**Files:**
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/types.ts`
- Modify: `frontend/src/AgentRunMap.tsx`
- Modify: `backend/service.py`
- Test: `tests/test_workflow.py`

**Interfaces:**
- Produces: `Lead.exposure_status` and `Lead.conversion_status` in the frontend contract.
- Produces: `Mission.propose` rejects a second pending delivery proposal for the same lead.

- [ ] Hide the invalid launch action while an experiment is running; show its real status.
- [ ] Disable end-experiment unless the experiment is running or paused.
- [ ] Disable regeneration while a delivery proposal is pending; relabel it when a draft already exists.
- [ ] Explain unenrolled, uncertain, and conversion-pending telemetry states without offering a blind retry.
- [ ] Add a regression test for duplicate pending delivery proposals.

### Task 3: Correct copy, accessibility, and operational details

**Files:**
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/Overview.tsx`
- Modify: `frontend/src/DemoGuide.tsx`
- Modify: `backend/service.py`
- Modify: `backend/main.py`
- Test: `tests/test_api.py`

**Interfaces:**
- Produces: correct singular/plural copy for pending actions and brief summaries.
- Produces: `aria-labelledby` and `aria-describedby` on dialogs, with body scroll locking.
- Produces: cache and security headers for built assets.

- [ ] Fix pluralization and humanize brief action labels.
- [ ] Add dialog labelling, scroll locking, and a visible expired state.
- [ ] Add immutable caching for hashed assets and a conservative CSP for the built dashboard.
- [ ] Make the “latest 100 events” limitation explicit.

### Task 4: Make setup and quality gates portable

**Files:**
- Create: `.github/workflows/ci.yml`
- Create: `scripts/start.sh`
- Modify: `README.md`
- Modify: `docs/verification.md`
- Modify: `tests/test_connections.py`

- [ ] Add a Linux/macOS start script that mirrors the Windows flow.
- [ ] Make the missing-key test hermetic against ambient environment variables.
- [ ] Add CI for pytest, Ruff, Python compile, Prettier, TypeScript, and the Vite build.
- [ ] Document the new routes, UI states, and verification commands.

### Task 5: Verification

- [ ] Run `uv run pytest`, Ruff, Python compile, Prettier check, and the production build.
- [ ] Run desktop/tablet/mobile browser checks against empty and populated backend states.
- [ ] Confirm no horizontal overflow, no JavaScript errors, and no invalid action exposed.
- [ ] Update the verification record with exact results and any remaining live-account blockers.
