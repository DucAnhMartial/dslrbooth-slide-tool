<!-- Bản sao nguyên văn của 18-REVIEW-DISPOSITION.md và 18-REVIEW.md trước lượt code review lại ngày 2026-10-12 (commit gốc: 2e055db). Lượt review lại được giới hạn vào mirror-request/src/queue/queueService.ts. Giữ file này vì reviewer đánh số finding theo từng báo cáo, nên các ID WR-xx/IN-xx của bản mới KHÔNG trỏ cùng finding với bản này. -->
---
phase: 18-agent-transport
reviewed: 2026-10-06T00:00:00Z
depth: standard
files_reviewed: 25
files_reviewed_list:
  - dslrbooth-agent/src/agent.ts
  - dslrbooth-agent/src/commands.ts
  - dslrbooth-agent/src/liveConfig.ts
  - dslrbooth-agent/src/triggers/server.ts
  - dslrbooth-agent/test/agent-event-filter.test.ts
  - dslrbooth-agent/test/agent-event-id.test.ts
  - dslrbooth-agent/test/agent-local-session.test.ts
  - dslrbooth-agent/test/command-active-job-id.test.ts
  - dslrbooth-agent/test/command-retry-until-ready.test.ts
  - dslrbooth-agent/test/trigger-bind.test.ts
  - mirror-request/src/agent/agentConfigContract.ts
  - mirror-request/src/agent/agentServer.ts
  - mirror-request/src/app.ts
  - mirror-request/src/index.ts
  - mirror-request/src/ingestion/dbPoller.ts
  - mirror-request/src/ops/healthRoute.ts
  - mirror-request/src/queue/queueService.ts
  - mirror-request/test/agent-config-corruption.test.ts
  - mirror-request/test/agent-config-message.test.ts
  - mirror-request/test/agent-event-types-contract.test.ts
  - mirror-request/test/agent-send-command-failure.test.ts
  - mirror-request/test/db-poller-status.test.ts
  - mirror-request/test/health-ingestion.test.ts
  - mirror-request/test/phase8-cutover-readiness.test.ts
  - mirror-request/test/queue-stale-session-end.test.ts
findings:
  critical: 0
  warning: 6
  info: 3
  total: 9
status: issues_found
---

# Phase 18: Code Review Report

**Reviewed:** 2026-10-06
**Depth:** standard
**Files Reviewed:** 25
**Status:** issues_found

## Summary

All three hard rules hold: nothing in the phase writes to the backend DB, nothing calls the dslrBooth Local API outside the Agent, and the trigger list is server-owned (the Agent only membership-tests a `Set`). The leads that were most likely to hide a defect mostly checked out:

- `DBPoller` stamps at exactly two points inside `doPoll()`, the zero-rows return stamps, and nothing reads `db_poll_cursor.updated_at`. The `/health` push sits above the `return` block.
- `liveConfig.assignDerived` really rejects empty arrays, non-arrays, `null` and non-string elements, and a bad frame after a good one leaves the good list. The `never` default fails `tsc` for a missing case.
- `onEvent` order is correct: `session_end` display reset, then the generation bump, then the filter, then the outbox.
- `commands.ts` snapshots the generation before `await closeDisplay()`, per command.
- `triggers/server.ts` registers `server.on('error')` in the same synchronous block as `listen`.
- The AGT-09 clamp reads the store only after `Number.isFinite`, and only inside the `session_end` branch.

The defects below are real but narrower. The two with the most operational weight are WR-01 (the AGT-09 clamp misfires on an in-order replay of the CURRENT guest's own session) and WR-02/WR-03 (the AGT-10 guard identifies a job, not a dispatch, and has no error containment inside a socket callback). WR-05 is a NEW test that opens the production database.

No Critical issues were found.

## Warnings

### WR-01: AGT-09 clamp drops the current guest's own `session_end` when events are delivered late (outbox replay)

**File:** `mirror-request/src/queue/queueService.ts:1076-1086` (premise at `:598`, `localStore.ts:1638`)
**Issue:** The clamp compares the booth-clock `timestamp` of the `session_end` with `booth_state.updated_at`. `updated_at` is written by `setBoothCurrentJob()`, which `sessionAcked()` (`:598`) calls on EVERY `session_start` for the bound job, including a `session_start` that is itself a replayed outbox event. So when the Agent reconnects and resends a guest's `session_start` + `session_end` pair, the `session_start` is processed at server time T_r (updated_at = T_r), and the `session_end` that follows carries a booth timestamp t_e far older than T_r. Whenever the delivery delay exceeds the session length plus 5 s, `t_e + 5000 < T_r` and the guest's own, in-order `session_end` is dropped as a "stale replay". The attempt then stays open until the busy timer stalls the job and `handleStall` charges a retry, for a guest whose photo is done. The outbox exists precisely to replay after an outage, so this is the expected path, not an edge. The comment justifying the clamp only reasons about guest A's replay arriving after guest B started; it never considers a same-guest replay. No test covers it: Test 11 only pins which writers move `updated_at`.
**Fix:** The clamp needs a reference that does not move when a replayed `session_start` is processed. Either compare against the time of the attempt's own open (record the booth `timestamp` of the `session_start` that opened the attempt and drop a `session_end` only when its timestamp is earlier than THAT), or skip the clamp for events whose `jobId` equals the bound job and whose attempt is open. Add a test that replays `session_start` then `session_end` with timestamps 2 minutes old and asserts the `session_end` is applied.

### WR-02: `onCommandWriteFailed`'s guard identifies the job, not the dispatch; a stale write error can requeue a live re-dispatch

**File:** `mirror-request/src/queue/queueService.ts:1319-1331`
**Issue:** The guard is `job.status === 'dispatched' && boundJobId === jobId`. The header claims `requeueNoRetry runs at most once per dispatch`; it actually runs at most once per job state. If a write callback is delayed (a stalled write on a half-open peer holds the callback until the TCP stack gives up, which is minutes), the busy timer can fire, `handleStall` can requeue the job, and `tick()` can re-dispatch the SAME jobId to a reconnected Agent. The job is then `dispatched` and bound to the same id again, so the first dispatch's late error passes both halves of the guard and requeues a dispatch that is healthy and possibly already executing. The Agent then receives a second `start_session`, gets "not on the start screen" for 45 s, and naks, which charges a retry via `handleStall`: the exact outcome AGT-10 exists to prevent. Every test (Tests 6-10) varies status or binding, none varies dispatch identity.
**Fix:** Carry a per-dispatch token. In `dispatchJob`, read the `now` that is written to `dispatched_at` and pass it with the command, or keep a `private dispatchSeq = new Map<string, number>()`; in `createQueueService`'s closure capture it and call `qs.onCommandWriteFailed(cmd.jobId, err, token)`; in the method add `|| this.store.getJob(jobId)?.dispatched_at !== token` to the decline condition. Add a test that dispatches, stalls, re-dispatches, then delivers the first dispatch's failure.

### WR-03: `onCommandWriteFailed` runs unguarded inside a `ws.send` callback, and the service has no `uncaughtException` handler

**File:** `mirror-request/src/queue/queueService.ts:1319-1331`, `mirror-request/src/agent/agentServer.ts:488-490`
**Issue:** The method does five synchronous store calls and a `tick()` with no `try/catch`, and it is invoked from the `ws.send` callback (a stream write callback). A thrown SQLite error (disk full, locked database) there is an uncaught exception, and `grep` finds no `uncaughtException` / `unhandledRejection` handler anywhere in `src/`, so the service process dies. The same file's own replay-purge timer carries a comment saying exactly this ("A SQLite error inside an uncaught timer would take the process down") and wraps its body. The new callback path has no such protection.
**Fix:** Wrap the call site so a failure in the late path is logged rather than fatal:
```ts
(err) => {
  try { qs.onCommandWriteFailed(cmd.jobId, err); }
  catch (e) { queueLogger.error(`onCommandWriteFailed threw for job ${cmd.jobId}: ${(e as Error).message}`); }
}
```
(or put the `try/catch` inside the method so both the factory and the test closure share it).

### WR-04: No local-session check between `await sleep` and the next `startSession`; the unit test pins the extra booth call

**File:** `dslrbooth-agent/src/commands.ts:117-122`; pinned by `dslrbooth-agent/test/command-retry-until-ready.test.ts:78`
**Issue:** The loop checks `localSessionStartedSince()` at its head, then runs the deadline test, then `await sleep(...)`, then `startSession(mode)` immediately. A `session_start` that arrives DURING the sleep (the only long window in the loop) is not looked at until after one more call has gone to the booth. The comment above the first call states the intent ("must stop the command BEFORE it touches the booth, not after one wasted call"), but the wait is the longer window and it still lets one call through. The existing test "aborts when a walk-up guest starts locally during the wait" asserts `startSession` was called 2 times, which records the extra call as expected behaviour instead of catching it. In practice the booth answers "not on the start screen" during a local session, so the cost is usually one wasted call; if the walk-up guest's session has already ended, the extra call would start a session nobody asked for.
**Fix:**
```ts
await sleep(deps.readyPollMs)
if (localSessionStartedSince()) return abortForLocalSession()
result = await deps.dslrBooth.startSession(mode)
```
and change the existing test's expectation to `toHaveBeenCalledTimes(1)`.

### WR-05: New test `health-ingestion.test.ts` opens the PRODUCTION database

**File:** `mirror-request/test/health-ingestion.test.ts:144`
**Issue:** `createQueueService(agentServer)` is called with no store, so it runs `new QueueService()`, whose first parameter defaults to `getStore()`: the production DB. `queueService.ts:1756-1757` and the headers of `agent-send-command-failure.test.ts` and `queue-stale-session-end.test.ts` in this same phase all state this ("opens the PRODUCTION database"). The three older callers (`phase8-cutover-readiness`, `cms-upload-boundary`, `cms-upload-ip-order`) are the pre-existing instance that was declared out of scope; this file is new in 18-01 and adds a fourth. The temp `store` built three lines above is what `/health` reads, so the queue's production handle serves no purpose in the test. `getConfig()` on line 147 also reads the real `.env`.
**Fix:** Build the queue from the local store and a literal config, as the other Phase 18 tests do: `const queue = new QueueService(store, { SESSION_TIMEOUT_MS: 30_000, NEXT_GUEST_COUNTDOWN_MS: 5_000, SESSION_MAX_RETRIES: 2, BOOTH_RELEASE_TIMEOUT_MS: 120_000, RETAKE_GRACE_MS: 500 })`, and a literal `config` object (the `HealthDeps['config']` shape plus whatever `createApp` reads) instead of `getConfig()`.

### WR-06: Agent README still documents the old `0.0.0.0` bind

**File:** `dslrbooth-agent/README.md:129`
**Issue:** The Security section reads "Trigger server binds to `0.0.0.0:3001` (firewall as needed)". After AGT-12 it binds `127.0.0.1`. An operator reading this will believe the LAN can reach the trigger and `/display` (and may open a firewall rule or point a second machine at it, which now gets ECONNREFUSED), and an auditor will read the security posture wrong. `server.ts:90` cites the README as the source of the documented `127.0.0.1` trigger URL, so the file is being used as evidence while contradicting the change. `dslrbooth-agent/.planning/requirements.md:69` (NFR-3.3) carries the same stale statement.
**Fix:** Replace the line with "Trigger server binds to `127.0.0.1:3001` only; `/display` cannot be opened from another machine", and update NFR-3.3.

## Info

### IN-01: `lastEventAt` is stamped for events the filter drops, contradicting `AgentStatus`'s own doc

**File:** `dslrbooth-agent/src/agent.ts:206` (doc at `:27`)
**Issue:** `AgentStatus.lastEventAt` is documented as "Timestamp of the most recent trigger event forwarded to the service", but `lastEventAt = Date.now()` runs before the AGT-11 filter, so a `countdown` that is dropped still moves it. A window that shows "last event" will show activity that never reached the service.
**Fix:** Either move the assignment below the filter (the generation bump and display reset do not depend on it), or reword the field to "most recent trigger received".

### IN-02: Drift gate only sees `eventType === '<literal>'`

**File:** `mirror-request/test/agent-event-types-contract.test.ts:64`
**Issue:** A new handled type added as `switch (eventType)`, `eventType == 'x'` or `['a','b'].includes(eventType)` leaves the extracted count unchanged or smaller. A smaller count fails loudly (good), but a new branch written in a different form while another is removed keeps the count at 6 and the gate green while the Agent silently stops forwarding the new type. The comment stripper `/\/\/.*$/gm` also deletes the tail of any line containing `http://`, which can only make the count smaller (safe direction).
**Fix:** Add a second assertion that the body contains no `eventType` use outside `===` comparisons (for example reject `switch\s*\(\s*eventType` and `includes\(\s*eventType`), so a different syntax fails the gate instead of bypassing it.

### IN-03: Fail-open validation accepts a list that cannot match any real event

**File:** `dslrbooth-agent/src/liveConfig.ts:256`
**Issue:** The validator requires a non-empty array of strings, which rejects the cases the phase names. It still accepts `['']`, `['  ']` or a list containing only unknown names. Applied literally, any of those drops every real trigger, the same silent photo loss that the empty-list rule exists to prevent. The server controls the list today, so this needs a server-side defect or version skew to trigger, but the Agent's stated stance is fail open.
**Fix:** Reject lists containing an empty or whitespace-only string (`value.every((s) => typeof s === 'string' && s.trim() !== '')`). Do not validate against known names in the Agent: that would put the type list back into the relay (Hard rule 3).

---

_Reviewed: 2026-10-06_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
