---
phase: 12-event-resilience
plan: 02
subsystem: booth-queue-state-machine
tags: [resilience, walk-in, backoff, grace-timer, notifications]

requires:
  - phase: 12-event-resilience
    provides: Plan 12-01 event guards, no-retry requeue path, and late-photo promotion
provides:
  - deterministic anonymous walk-in photo history without guest notification
  - exponential dispatch backoff for booth-busy NAKs without retry charge
  - offline-aware grace postponement across the heartbeat gray zone
affects: [12-03, event-photo-history, queue-dispatch, retake-finalization]

tech-stack:
  added: []
  patterns:
    - deterministic SHA-1 synthetic identifiers for idempotent walk-in captures
    - in-memory per-job busy-NAK counters with a global dispatch hold gate
    - self-rearming grace timer guarded by live Agent connectivity

key-files:
  created:
    - mirror-request/test/queue-walkin-photo.test.ts
    - mirror-request/test/queue-nak-backoff.test.ts
  modified:
    - mirror-request/src/queue/queueService.ts
    - mirror-request/test/queue-retake-grace-timer.test.ts
    - mirror-request/test/queue-send-site-invariant.test.ts

key-decisions:
  - "A finalized upload replay is only rescued as a walk-in when its URL differs from the slot's already-recorded URL; exact replays remain no-ops."
  - "Busy-booth NAKs release the booth immediately and delay only tick() dispatch; they never consume the guest retry budget."
  - "Repeated offline grace expiries log once per postponement episode and re-arm at RETAKE_GRACE_MS intervals."

requirements-completed: [QUE-02, QUE-04, BTH-01, NOT-01]
duration: 16min
completed: 2026-08-23
status: complete

coverage:
  - deliverable: Anonymous walk-in photo capture is deterministic, idempotent, display-visible, and notification-free
    verification:
      - kind: test
        ref: mirror-request/test/queue-walkin-photo.test.ts
        status: pass
      - kind: test
        ref: mirror-request/test/queue-send-site-invariant.test.ts
        status: pass
    human_judgment: false
  - deliverable: Busy-booth NAKs back off dispatch without charging retries and fail after eight consecutive refusals
    verification:
      - kind: test
        ref: mirror-request/test/queue-nak-backoff.test.ts
        status: pass
      - kind: test
        ref: mirror-request/test/agent-nak-reason.test.ts
        status: pass
    human_judgment: false
  - deliverable: Grace expiry cannot finalize while the Agent is offline and resumes once connectivity returns
    verification:
      - kind: test
        ref: mirror-request/test/queue-retake-grace-timer.test.ts
        status: pass
    human_judgment: false
---

# Phase 12 Plan 02: Event Resilience Summary

Unbound booth composites now survive an empty queue, booth-busy refusals wait out dslrBooth's return-to-start delay without spending guest retries, and grace finalization no longer trusts a disconnected transport.

## Performance

- **Duration:** 16 min
- **Started:** 2026-08-23T14:40:00Z
- **Completed:** 2026-08-23T14:56:34Z
- **Tasks:** 3
- **Files changed:** 5

## Accomplishments

- Added anonymous walk-in history rows using deterministic `WALKIN-{sha1-prefix}` ids. Replays deduplicate through the existing `INSERT OR IGNORE` store contract, no-active-event uploads warn and stop, bound uploads are not reclassified, and no walk-in path can call the notification service.
- Added a special `not on the start screen` NAK path that records the Agent reason, releases the booth immediately, requeues without retry, and holds only future dispatch for 10s, 20s, 40s, then 60s capped. Eight consecutive refusals fail with `booth_busy_timeout`; all other NAK reasons retain the existing retry-charging policy.
- Made the retake grace timer re-arm while `isAgentOnline()` is false, with one warning per offline postponement episode. Once online, the next expiry finalizes through the unchanged grace door; a detected disconnect still clears and requeues authoritatively.

## Task Commits

1. `6d2c1a1` — `feat(12-02): capture unbound print uploads as walk-ins`
2. `b8c0b53` — `feat(12-02): back off when booth is still busy`
3. `ef09206` — `fix(12-02): postpone grace while agent is offline`
4. `946309a` — `fix(12-02): keep finalized upload replays idempotent`

## Verification

- `npx vitest run`: 95 files, 1139 tests passed.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.

## Deviations

- **[Rule 1 - Bug] Preserved exact finalized-upload replay idempotency.** The first full-suite run showed an already-sent URL replay being reclassified as a walk-in after booth release. The rescue now requires the incoming URL to differ from the finalized slot's URL, so a genuinely new stale-id composite is captured while an exact replay remains a no-op.

## Deployment Note

The source-level and real-SQL test gates are complete. The plan's optional live Agent WebSocket replay was not run because this environment has no connected physical dslrBooth; production deployment and log observation remain operator steps.

## Self-Check: PASSED

All four implementation commits exist, all declared artifacts are present, the complete test suite is green, and typecheck/build both exit successfully.

---
*Phase: 12-event-resilience*
*Completed: 2026-08-23*
