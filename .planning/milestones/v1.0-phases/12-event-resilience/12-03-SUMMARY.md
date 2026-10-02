---
phase: 12-event-resilience
plan: 03
subsystem: agent-transport
tags: [resilience, websocket, outbox, dedup, dslrbooth]

requires:
  - phase: 12-event-resilience
    provides: server queue recovery and offline-aware grace handling from Plans 12-01 and 12-02
provides:
  - start_session readiness polling for the measured dslrBooth return-to-start delay
  - walk-up session abort protection while a dispatched command waits
  - durable JSONL Agent event outbox with acknowledgement and ordered reconnect replay
  - backward-compatible server event acknowledgement and exactly-once event_id processing
affects: [agent-deployment, queue-events, photo-delivery, booth-operations]

tech-stack:
  added: []
  patterns:
    - append-before-send JSONL outbox with persisted acknowledgement tombstones
    - SQLite INSERT OR IGNORE replay protection
    - server-first additive WebSocket protocol rollout

key-files:
  created:
    - dslrbooth-agent/src/outbox.ts
    - dslrbooth-agent/test/command-retry-until-ready.test.ts
    - dslrbooth-agent/test/outbox.test.ts
    - mirror-request/test/agent-event-replay.test.ts
  modified:
    - dslrbooth-agent/src/agent.ts
    - dslrbooth-agent/src/commands.ts
    - dslrbooth-agent/src/config.ts
    - mirror-request/src/agent/agentServer.ts
    - mirror-request/src/state/localStore.ts

key-decisions:
  - "The server half landed first and treats messages without event_id exactly as before."
  - "Acknowledgements are appended as durable tombstones so an Agent restart cannot resurrect an already-processed event before compaction."
  - "A local session_start newer than the command arrival aborts readiness polling and clears activeJobId."

requirements-completed: [AGT-01, AGT-03, BTH-01, NOT-01]
duration: 5min
completed: 2026-08-23
status: complete
---

# Phase 12 Plan 03: Agent Transport Resilience Summary

The Agent now waits through dslrBooth's return-to-start delay and durably replays booth events after network loss, while the server acknowledges and deduplicates new event ids without changing old-Agent behavior.

## Performance

- **Duration:** 5 min
- **Started:** 2026-08-23T15:29:49Z
- **Completed:** 2026-08-23T15:35:00Z
- **Tasks:** 3
- **Files changed:** 13

## Accomplishments

- Added configurable 2s readiness polling across a 45s window. `activeJobId` remains stamped before the first API attempt, successful retries ack once, exhausted retries clear the id, and a newer local `session_start` aborts to protect a walk-up guest.
- Added an append-before-send JSONL event outbox beside the Agent logs. Pending events replay in file order after reconnect, acknowledgements survive process restart, corrupt lines warn and skip, and entries older than 24 hours are removed during compaction.
- Added the server-first protocol extension: identified events receive `event_ack` on every delivery and use SQLite `INSERT OR IGNORE` for exactly-once handling; messages from an old Agent without `event_id` follow the unchanged handler path and receive no new ack.

## Task Commits

1. `a6307e9` — `feat(12-03): the server acknowledges and dedups Agent events by event_id`
2. `e2f9744` — `feat(12-03): start_session waits for the booth's start screen instead of failing in one shot`
3. `3b23cc9` — `feat(12-03): events survive the socket — durable outbox with replay on reconnect`

## Verification

- `mirror-request npm test`: 96 files, 1141 tests passed.
- `mirror-request npm run typecheck`: passed.
- `mirror-request npm run build`: passed.
- `dslrbooth-agent npm test`: 19 files, 280 tests passed.
- `dslrbooth-agent npm run typecheck`: passed.
- `dslrbooth-agent npm run build`: passed.
- `git diff --check`: passed.

## Deviations

- **Server-first execution order:** The plan listed Agent tasks before the server task, but its deploy invariant requires the backward-compatible server half first. Commits intentionally follow server, readiness retry, then outbox.
- **Persistent acknowledgement tombstones:** The plan described tombstones in memory. Ack records are also appended to JSONL so a restart before the ~100-ack compaction threshold cannot replay an already-acknowledged event.
- **Test isolation:** Agent lifecycle tests now use a temporary log directory; otherwise durable events from one test instance correctly replayed into the next test and invalidated the old fire-and-forget fixture assumption.

## Deployment Note

The source, complete test suites, typechecks, and normal builds are complete. `npm run build:exe`, booth-PC installation, PM2 restart, the physical 60-second network-cut test, and the live return-to-start check require the operator and physical booth outside event hours; they were not performed here.

## Self-Check: PASSED

All three implementation commits exist in server-first order, all declared artifacts are present, both complete suites are green, and both repositories typecheck and build cleanly.

---
*Phase: 12-event-resilience*
*Completed: 2026-08-23*
