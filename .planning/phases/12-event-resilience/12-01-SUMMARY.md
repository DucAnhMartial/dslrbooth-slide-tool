---
phase: 12-event-resilience
plan: 01
subsystem: booth-queue-state-machine
tags: [resilience, dslrbooth, queue, recovery, notifications]

requires:
  - phase: 11-retake-approval-anchor
    provides: attempt lifecycle, grace finalization, and pending-print registry
provides:
  - stale pre-session session_end events cannot open an attempt-0 grace timer
  - late print delivery promotes no_photo jobs to completed without weakening completeJob idempotency
  - failed Agent command sends and restart recovery requeue without charging retries
  - photo-history warnings distinguish missing registrations from missing active events
affects: [12-02, 12-03, guest-status, operations]

actuals:
  tasks: 4
  commits: 5

key-files:
  created:
    - mirror-request/test/queue-orphan-session-end.test.ts
  modified:
    - mirror-request/src/queue/queueService.ts
    - mirror-request/src/state/localStore.ts
    - mirror-request/test/queue-file-upload-print.test.ts
    - mirror-request/test/queue-dispatch-connectivity.test.ts
    - mirror-request/test/queue-recovery.test.ts

requirements-completed: [BTH-01, BTH-02, QUE-03, NOT-01]
duration: 10min
completed: 2026-08-23
status: complete
---

# Phase 12 Plan 01: Server Event-Resilience Hotfixes Summary

The four audit hotfixes now preserve a guest's session and retry budget across stale booth events, late photos, failed WebSocket sends, and service restarts.

## Accomplishments

- Ignored `session_end` when the bound job has never opened an attempt, and cleared any surviving grace timer when attempt 1 starts. The regression fixture replays production job `7A7R6Y56` through the old 500ms failure deadline.
- Added the narrowly scoped `no_photo -> completed` writer for late print delivery while preserving `completeJob`'s load-bearing `status='in_progress'` predicate.
- Made dispatch consume `sendCommand`'s boolean result before writing `dispatched`/`BUSY`; a failed send requeues through `requeueNoRetry`, arms no busy timer, and immediately returns to scheduling.
- Changed restart recovery sweeps to `requeueNoRetry`, preserving both retry counts and original FIFO timestamps, and split photo-history diagnostics into registration-missing versus no-active-event warnings.
- Updated legacy fixtures whose pre-Phase-12 assumptions deliberately modeled attempt-0 `session_end` as valid or expected late-delivery status to remain `no_photo`.

## Task Commits

1. `372dad6` — `fix(12-01): stale session_end can no longer arm a grace window for a session that never started`
2. `30301fb` — `fix(12-01): a photo that arrives late completes its job instead of contradicting it`
3. `6e63c5e` — `fix(12-01): a command that never left the server no longer costs the guest five minutes and a retry`
4. `90fc4ea` — `fix(12-01): restart recovery requeues without spending the guest's retry budget`
5. `f9dcd44` — `test(12-01): align legacy queue fixtures with resilience contracts`

## Verification

- `npm test`: 93 files, 1131 tests passed.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- Focused orphan-session replay, late-upload, dispatch-connectivity, recovery, and legacy contract suites passed.

## Deviations

- The callback binding accepts `boolean | void` rather than requiring every historical test callback to return `true`; only an explicit `false` means the Agent rejected the send. Production wiring returns the real boolean from `agentServer.sendCommand`.
- Four legacy test fixtures required a separate compatibility commit after the first full-suite run exposed assumptions superseded by this plan. No production behavior was added in that commit.

## Deployment Note

The plan's PM2 restart and production-log smoke check were not run from this execution environment. Source-level verification proves attempt-0 grace cannot be armed; deployment remains an operator action.

## Self-Check: PASSED

All task commits exist, the summary is present at the expected path, the complete test suite is green, and typecheck/build both exit successfully.

---
*Phase: 12-event-resilience*
*Completed: 2026-08-23*
