# Extended engineering walkthrough

For the focused one-minute submission take, use **Present demo** and [the four-scene recording plan](hackathon-alignment.md#one-minute-recording). This longer walkthrough is for technical questions and rehearsal.

All leads are explicitly sandbox test leads. No external email is sent.

1. **Problem (10s):** An overnight lead deserves a response, but an autonomous agent also needs enforceable controls.
2. **Preflight (20s):** In `backend/instrumentation.py`, temporarily change the conversion event to `demo_request` and restart the backend. Run preflight: TELEMETRY reports the exact mismatch. Inspect the live AI suggestion when available. Restore `demo_requested`, restart, and rerun. A syntax-checked patch is a suggestion, never automatically applied.
3. **Launch (20s):** With all stations GO, propose launch. Show the exact operation, environment fingerprint, expiry and SHA-256. Approve. Show the experiment running in Flagsmith. Never reuse a completed experiment; configure a new created experiment for a new recording.
4. **Agent (25s):** Add a new SMB test lead asking about trial and integrations. Show the fact references and the assigned reply style. In assist mode propose delivery, review the exact reply, and approve. Open buyer view: the exposure is queued through the real SDK. Click Request a demo: the conversion uses the same persisted lead ID.
5. **Control (20s):** Propose act mode and approve. Add another low-risk test lead. Its reply is delivered automatically from approved fact text. Press Stop agent. Show local blocked immediately and remote confirmation separately. Add a lead: it stays a draft. Stop does not retract delivered messages.
6. **Evidence (15s):** Refresh experiment evidence. Show real counts/interval when available. HOLD is a valid result. Refresh requests are limited to five minutes; reading existing results does not force a new computation.
7. **Handoff (10s):** Show the Morning Brief and one evidence-linked next action. Close: “Agents can improve through experiments while humans retain control.”

## Demonstrating rollout

Only demonstrate this if the actual sandbox experiment has adequate, fresh evidence. GoNoGo requires both arms to have at least 50 identities and 5 conversions, a positive treatment interval, at least 95% win probability, and no sample-ratio mismatch. These are conservative demonstration gates, not a claim about external sales performance.

Complete the experiment through its approved operation, read final results, then propose treatment rollout. The proposal updates the environment default and zeroes variant allocations. This is a separate approval; a running experiment cannot be edited by this path. Keep this out of the short recording if evidence is inconclusive.

## Failure rehearsal

- Remove connectivity: sends fail closed; Stop still blocks locally.
- Change a proposal's relevant state: approval becomes STALE, not executed.
- Double-click approve: only one claim can execute.
- Restart after Stop: delivery remains blocked.
- Provider timeout during a mutation: read-back reconciliation runs; an unconfirmed operation stays UNCERTAIN and is not automatically replayed.

Record a working take before adding extras. Keep a local recording as backup. Do not label recorded output as a current live session.

