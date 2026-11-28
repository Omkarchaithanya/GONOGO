# Toggle Wars submission alignment

Reviewed **November 26, 2026**. Recommended track: **Track 02 — AI Agents and Feature Flags**.

## Track fit

GoNoGo is an approval and evidence layer for a Flagsmith-controlled AI sales assistant. Flagsmith’s SDK makes the runtime policy and variation assignment; the Management API reads experiment state and executes explicitly approved control changes; SDK events record exposure and conversion. The model drafts a bounded reply, while GoNoGo’s backend—not the model—decides whether delivery is permitted.

This is Track 02, not Track 04. The project uses the Python SDK and Management API; it does not currently use the Flagsmith CLI or MCP and does not include a CLI-driven Agent Skill. Track 02’s published signals are Flagsmith CLI/API/MCP, real time savings, human approval, and clear output. The project demonstrates API use, human approval and clear output; time saved has not been measured.

## Scorecard evidence

| Official criterion | Evidence in this project | Honest limitation |
|---|---|---|
| Use of Flagsmith | Three runtime flags, keyed reply-style experiment, SDK event calls, Management API reads/approved changes | Live experiment results are unavailable until the warehouse is connected and events are processed |
| Impact | Stops an AI sales assistant from delivering outside the configured policy and approval boundary | No measured time savings, sales uplift or customer adoption claim |
| Creativity | Makes the agent’s authority boundary and decision trail visible in a mission-control UI | It is a focused sales sandbox, not a generic multi-agent orchestration platform |
| Demo video | Present Demo gives a manual rehearsal outline | A short public working demo video still needs recording and linking in the submission |
| Track 02 | Backend uses Flagsmith SDK/API; exact delivery action is human-approved; verdict and trace are visible | No CLI/MCP claim; no external CRM/email delivery |

## Rules and submission checklist

The official rules allow solo or teams of one to four, permit AI coding assistants when the entrant understands and can explain the code, allow a head start, and require Flagsmith to be core. The submission needs a public GitHub repository, a README with setup and Flagsmith usage, and a short demo video. Verify WeMakeDevs registration and team membership in the account.

- [x] Flagsmith is central to runtime behavior and experiment instrumentation.
- [x] README explains local setup and where Flagsmith is used.
- [x] README labels the application as a local sandbox and does not claim real customer delivery or proven uplift.
- [ ] Public repository URL: this workspace has no `.git` directory, so publication is unverified.
- [ ] Short video of the working app: not found in this workspace.
- [ ] WeMakeDevs registration/team membership: account state not available in the codebase.
- [ ] Live experiment evidence: warehouse currently `pending_connection`; no result is claimed.

## Live account note

On November 26, 2026, read-only checks showed project `55582`, experiment `404` running, `assist` mode with delivery enabled, Gemini test connected, and warehouse `pending_connection`. Preflight was `GO` for identity, telemetry and policy, and `NO GO` for data readiness. No remote experiment, flag, rollout, or event was modified during that verification.

Flagsmith’s UI starts an experiment when created. If a running experiment has no GoNoGo baseline, the project now offers a **Review binding** proposal. Approval only records the current model/policy version locally, and only when the live results report zero exposures and required checks pass. It does not start or change Flagsmith. If exposures already exist, the app blocks binding to avoid silently attaching a new baseline to historical data.

## Demo sequence

1. Show live Flagsmith and Gemini checks.
2. Show preflight and explain the warehouse condition accurately.
3. If available, approve the local binding for a zero-exposure running experiment; otherwise use a baseline captured through the GoNoGo launch flow.
4. Submit one fictional sandbox lead and show the event-backed run trace.
5. Review and approve the exact reply; show that delivery remains in the in-app inbox.
6. If recording telemetry, label SDK calls “queued” and confirm ingestion on the Flagsmith side later.
7. Show actual Flagsmith results when they exist. Otherwise show HOLD and explain why.

Do not claim a winning variant, sales lift, immediate warehouse ingestion, universal safety, zero latency, or production readiness without evidence. The application’s local audit is not tamper-proof, and the sandbox does not send external email or create CRM records.

## Official sources

- [Overview, track descriptions and judging criteria](https://www.wemakedevs.org/hackathons/flagsmith)
- [Rules](https://www.wemakedevs.org/hackathons/flagsmith/rules)
- [Resources](https://www.wemakedevs.org/hackathons/flagsmith/resources)
- [Flagsmith experimentation](https://docs.flagsmith.com/experimentation)
- [Coding-agent setup](https://docs.flagsmith.com/experimentation/set-up-with-a-coding-agent)
- [Flagsmith open-source repository](https://github.com/Flagsmith/flagsmith)

For the detailed architecture, code review, live verification, and ranked implementation plan, see [the project audit](project-audit-flagsmith-hackathon.md).
