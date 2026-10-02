---
phase: 12-event-resilience
verified: 2026-08-23T15:41:00Z
status: gaps_found
score: 20/23
roadmap_score: 5/6
requirements_checked: [AGT-01, AGT-03, BTH-01, BTH-02, NOT-01, QUE-02, QUE-03, QUE-04]
gaps:
  - id: P12-EVENT-APPLY-ACK
    severity: blocker
    truth: "Outboxed events are acknowledged only after successful application and remain replayable after an application failure or crash."
    evidence: "agentServer.ts sends event_ack and inserts agent_event_replay before eventHandler runs."
  - id: P12-EVENT-ID-RESTART
    severity: blocker
    truth: "Every legitimate Agent event has a durable identity unique across process restarts."
    evidence: "agent.ts resets eventSequence to zero per process and constructs event_id only from Date.now() plus that sequence."
  - id: P12-LOCAL-START-EQUALITY
    severity: warning
    truth: "Any local session_start occurring after command handling begins cancels readiness retries."
    evidence: "commands.ts requires localStartAt > arrivedAt, so a later event in the same millisecond is missed."
---

# Phase 12: Event Resilience Verification

## Verdict

**Status: `gaps_found`.** The server-side queue fixes and walk-in/busy/offline behavior are implemented and behaviorally covered, but the durable Agent replay path can acknowledge and permanently suppress a legitimate event before its queue effects are safely applied. Event identity can also collide across Agent restarts. These are direct data-loss paths inside the phase goal, so Phase 12 does not yet achieve its production-resilience contract.

## Goal-Backward Score

| # | Roadmap success criterion | Result | Evidence |
|---|---|---|---|
| 1 | Stale `session_end` before a real `session_start` opens no grace window and closes nothing | VERIFIED | Guard in `queueService.ts`; `queue-orphan-session-end.test.ts` passes the production replay. |
| 2 | Late print after `no_photo` promotes the job to completed | VERIFIED | Scoped `promoteNoPhotoToCompleted()` path; late-upload tests pass without widening `completeJob`. |
| 3 | Unbound print is recorded as `WALKIN-*`, reaches event history, and sends no notification | VERIFIED | Deterministic walk-in path and durable `recordEventPhoto`; four walk-in tests and send-site invariant pass. |
| 4 | Busy-booth NAK spends no retry, backs off, and fails after eight refusals | VERIFIED | Dedicated NAK branch and counter; all three `queue-nak-backoff` tests pass. |
| 5 | Offline grace cannot finalize; recovery and failed sends do not charge retries | VERIFIED | Offline grace re-arm, `requeueNoRetry` recovery/send paths; focused connectivity, recovery, and timer tests pass. |
| 6 | Reconnect replay is durable, server ack/dedup is safe, and a network cut loses no photo | FAILED / BLOCKER | Outbox mechanics exist, but ack/replay-marker ordering can lose an unapplied event, and IDs can collide across restarts. No 60-second or failure-boundary test proves the end-to-end claim. |

Roadmap result: **5/6 verified**. Detailed PLAN truth result: **20/23 verified**.

## Independent Review Findings

### 1. Ack and replay marker precede successful application — FAILED / BLOCKER

`mirror-request/src/agent/agentServer.ts` handles identified events in this order:

1. sends `event_ack`;
2. persists `event_id` with `markAgentEventSeen()`;
3. invokes `eventHandler()`.

If the handler throws, the process exits, or an effect fails after steps 1 or 2, the Agent may durably tombstone the event while the server has not applied it. If the Agent does replay, the prewritten marker makes the delivery look duplicate. The existing replay test verifies ack-on-duplicate and single handler invocation only; it does not exercise handler failure or a crash boundary. This contradicts the claimed “60s network cut loses no photo” outcome.

### 2. Agent event IDs can collide across process restarts — FAILED / BLOCKER

`dslrbooth-agent/src/agent.ts` initializes `eventSequence = 0` in `createAgent()` and emits `${timestamp}-${eventSequence++}`. A restarted process producing its first event in the same millisecond as the prior process's first event generates the same durable key. Because `agent_event_replay.event_id` is the primary key, the new event is acknowledged and discarded as an old delivery. No test constructs two Agent lifetimes with the same clock value and verifies uniqueness.

### 3. Same-millisecond local start evades cancellation — UNCERTAIN / WARNING

`dslrbooth-agent/src/commands.ts` records `arrivedAt` and cancels only when `localStartAt > arrivedAt`. The trigger uses the same millisecond clock. A local `session_start` observed later in the same millisecond compares equal and leaves readiness polling active with the queued `activeJobId`. The test intentionally sets the local start to `now + 1`; equality is uncovered. The normal path is verified, but the must-have's unconditional “arriving while the retry loop waits aborts it” statement is not true at timestamp equality.

## Detailed Truth Assessment

The 23 PLAN truths were checked against source and behavioral tests. Twenty are verified. The three non-green truths are all in Plan 12-03:

| Plan truth | Classification | Reason |
|---|---|---|
| A local session start while waiting always aborts retry | UNCERTAIN / WARNING | Equal millisecond is missed by strict `>` comparison. |
| Event outbox + ack/replay provides durable transport | FAILED / BLOCKER | Ack can remove an event before application succeeds; producer identity is not restart-unique. |
| A 60-second cut loses no photo | FAILED / BLOCKER | The application/ack boundary is unsafe and no end-to-end cut test exists. |

All Plan 12-01 and 12-02 truths are supported by substantive source paths and focused passing tests. Their judgment-tier prohibitions were inspected: `completeJob` retains its scoped `status='in_progress'` guard, booth release remains immediate on the printing/NAK paths, walk-ins do not call notification delivery, and the Agent changes are confined to Plan 12-03.

## Requirement Cross-Reference

Every requirement ID declared by the three plans exists in `.planning/REQUIREMENTS.md`:

| Requirement | Plans | Verification impact |
|---|---|---|
| BTH-01 | 12-01, 12-02, 12-03 | Queue state fixes verified; replay loss can still prevent a state transition. |
| BTH-02 | 12-01 | Recovery and timeout behavior verified. |
| QUE-02 | 12-02 | Walk-in replay idempotency verified. |
| QUE-03 | 12-01 | Failed-send requeue/no-BUSY behavior verified. |
| QUE-04 | 12-02 | NAK release/backoff behavior verified. |
| AGT-01 | 12-03 | Backward-compatible WS event branch exists; durable delivery is unsafe. |
| AGT-03 | 12-03 | Command acknowledgements and readiness retry paths verified, with equality warning. |
| NOT-01 | 12-01, 12-02, 12-03 | Late and walk-in delivery rules verified; replay blockers can still lose a photo event before notification. |

## Test Evidence

- `mirror-request`: 9 focused files, **56 tests passed**.
- `dslrbooth-agent`: 3 focused files, **18 tests passed**.
- Passing tests confirm the intended normal paths but do not cover handler failure/crash-before-apply, cross-process same-millisecond event identity, equal-timestamp local start, or a physical/end-to-end 60-second network cut.

## Structured Gaps

### P12-EVENT-APPLY-ACK — BLOCKER

Move acknowledgement after successful application and establish a failure-safe success boundary for the replay marker and event effects. Add a test where the handler fails: the event must not be acknowledged as complete or suppressed on retry.

### P12-EVENT-ID-RESTART — BLOCKER

Use a producer/process-unique event identity, such as `crypto.randomUUID()` or a persisted producer epoch plus monotonic sequence. Add a two-process-lifetime test with a fixed identical clock.

### P12-LOCAL-START-EQUALITY — WARNING

Replace timestamp ordering with an explicit local-session generation/counter, or otherwise distinguish an event observed after command arrival even when wall-clock milliseconds are equal. Add the equality regression test.

## Verification Complete

**Score: 20/23 detailed truths; 5/6 roadmap criteria. Status: `gaps_found`.**
