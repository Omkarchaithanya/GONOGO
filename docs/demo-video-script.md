# GoNoGo · 2½-minute demo video script

**Track:** 02, AI Agents and Feature Flags. **Target length:** 2:30 (organisers: "two or three minutes is plenty").

The scorecard weighs **Use of Flagsmith, Impact, Creativity and the Demo video** equally. Track 02 judges look for the Flagsmith API/CLI/MCP, real time saved, **a human approving changes**, and clear output. Every scene below maps to one of those. Record at 1440 px wide, browser zoom 100%, the signed-in hosted site, with *Present demo* off.

---

### 0:00–0:15 · The problem (15 s)
**Screen:** Overview, Launch Poll visible.
**Say:** "AI agents can now reply to customers and change experiments. The scary part isn't the AI. It's an agent changing production on its own. GoNoGo puts a launch-control discipline around a sales agent, and Flagsmith is the control plane."

### 0:15–0:45 · Flagsmith is the mechanism (30 s)
**Screen:** Click **Poll the stations**. Let the flip-boards settle.
**Say:** "Every station reports from live Flagsmith data. `vigil_enabled` is the kill switch, and `vigil_autonomy` sets how far the agent may go: observe, assist or act. Experiment 404 splits replies between control and value-led. Data Readiness is NO GO here, so the launch is held. GoNoGo never guesses."
**Show briefly:** the Flagsmith dashboard with the three flags and experiment 404 (2–3 s cut).
> Judge test from the official guide: *delete Flagsmith and see if it behaves identically.* Here it can't run at all. Policy, assignment, exposure and results all come from Flagsmith.

### 0:45–1:25 · The agent works, inside the envelope (40 s)
**Screen:** Inbox, then **New test lead**. Ask: "Is there a free trial, and do you integrate with HubSpot?"
**Say:** "A lead arrives. Flagsmith assigns the variant, the live policy is checked, then Gemini drafts. Watch the run trace: each node lights only when the backend records real evidence."
**Point at:** the variant chip (`value_led` / `control`), the policy node, and the **fact references**. If the model declines to invent a HubSpot integration, say: "It's grounded. It refused to invent a HubSpot integration."

### 1:25–1:55 · The human turns the key (30 s), *the Track 02 money shot*
**Screen:** **Propose delivery**, then Approvals, then **Inspect action**.
**Say:** "Nothing reaches a buyer, and nothing changes in Flagsmith, until a person approves the exact payload. It's bound by a SHA-256 fingerprint. If anything changes, the approval goes stale."
**Do:** tick *I have reviewed this exact action*, then **press and hold** the launch key until the ring closes. Tap it once first to show a tap does nothing.
**Say:** "It's a deliberate hold, not a reflex click."

### 1:55–2:15 · Kill switch and evidence (20 s)
**Screen:** Press **Stop agent**. Show the Flight Director station flip to **STOP** on Overview.
**Say:** "One press blocks delivery locally first, then flips the Flagsmith kill switch. Resuming needs a new approval."
**If experiment results exist:** open Preflight's experiment card. "GoNoGo only proposes rolling out the winner when the credible interval excludes zero, and that rollout needs the key too."
**If not:** "The result card says HOLD, because the interval still spans zero. That's the honest call."

### 2:15–2:30 · Impact and close (15 s)
**Screen:** Morning Brief, then back to Overview.
**Say:** "Teams get an agent that saves the night shift, with Flagsmith deciding how far it can go and a human holding the key. GoNoGo: every station calls it, you turn the key."

---

## Honesty lines (keep them in the recording)
- If simulated traffic was used: "Experiment traffic in this video is scripted sandbox traffic, which the hackathon FAQ allows. Leads are test leads. No real customers."
- Win probability is the model's current belief, not a verdict. If the interval crosses zero, say so.

## Pre-flight checklist before recording
1. Connections, then **Check Flagsmith** and **Test agent** (both green).
2. Overview, then **Poll the stations**.
3. No stale pending proposals. Agent not stopped (or resume via approval before recording).
4. Close other tabs. Record a full take first, then any pickups.
5. Saturday, not Sunday: the organisers warn the video "cannot be recorded in the last hour".
