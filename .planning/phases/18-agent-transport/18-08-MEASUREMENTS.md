# 18-08 Measurements — WR-03 and WR-04

Evidence standard: CONTEXT.md D-05. Protocol per mutation: save the HEAD copy
(`git show HEAD:<path>`), break exactly one thing, read the red message, restore
with `git checkout --` (no `git stash`), `cmp` against the saved copy, confirm
`git status --short` shows nothing but the two GSD-written files
(`.planning/state.json` M, `.planning/milestone.lock` ??).

Production commits measured against: `9df0dcc` (WR-03), `bed3416` (WR-04).

## Mutations

| ID | File | Change | Red message (verbatim) | Cases that stayed green | Restore + cmp |
|---|---|---|---|---|---|
| `MUT-WR03-A` | `mirror-request/src/agent/agentServer.ts` | removed the `try`/`catch`, leaving a bare `onWriteFailed?.(err);` | `AssertionError: expected "spy" to be called at least once` at `test/agent-send-command-failure.test.ts:140` (the `errorSpy` waitFor), AND `Unhandled Errors` / `Uncaught Exception` / `Error: SQLITE_BUSY: database is locked` with the stack frame `src/agent/agentServer.ts:291:7`; summary `Tests  1 failed \| 15 passed (16)`; rc 1 | 15 of 16, including `Test 1` (a non-throwing handler: one call, `ERR_STREAM_DESTROYED`) and `Test 2` / `Test 3` | `git checkout --`, `cmp` identical, status clean |
| `MUT-WR04-A` | `dslrbooth-agent/src/commands.ts` | removed the `localSessionStartedSince()` line between `await sleep(deps.readyPollMs)` and `startSession` | `× start_session readiness retry > aborts when a walk-up guest starts locally during the wait` / `AssertionError: expected "spy" to be called 1 times, but got 2 times` at `test/command-retry-until-ready.test.ts:84:28`; `Test Files  1 failed \| 22 passed (23)`, `Tests  1 failed \| 309 passed (310)`; rc 1 | 309 of 310, including both control cases (`keeps the job stamped through busy responses and a later success` at three calls, `naks and clears the job when the retry window expires` at three calls), `Test 7` and `Test 8` | `git checkout --`, `cmp` identical, status clean |

Both reds are for the right reason: an assertion on the behaviour under guard,
not a bind error, `TypeError`, syntax error or hang.

### What the three WR-03 signals prove

On the unfixed code the `Test 12` run produced three signals together, and all three
were observed on the pre-fix code (before the fix commit) and again under `MUT-WR03-A`:

1. the `logger.error` assertion goes red;
2. vitest prints `Unhandled Errors` with `Uncaught Exception` pointing at
   `src/agent/agentServer.ts` (281:16 pre-fix, 291:7 under the mutation, where the
   file is ten lines longer because of the new header comment);
3. the process exits rc 1.

Signals 2 and 3 are why the test asserts `logger.error` rather than only that the handler
ran: the planner measured that a handler-ran-only case is green on HEAD with the command
still rc 1. I did not re-run that handler-only variant myself; it is the planner's
measurement, and my own observation covers only the assertion-on-`logger.error` shape.

## Gates

| Gate | On the pre-fix code | On the new code |
|---|---|---|
| `GATE-WR03` (index arithmetic, comment-filtered) | red at `GATE-WR03-2`: nearest `try {` at offset 5100, before `ws.send` at 7666 (reproduces the checker's numbers exactly) | `GATE-WR03 ok` |
| `GATE-WR04` (count of `localSessionStartedSince()` in comment-filtered source, must be >= 3) | `n=2` (red) | `n=3` (green) |

Neither gate needed correcting: both are red on the pre-fix code and green on the exact
code the plan's `<action>` prescribes, so PLAN.md does not carry a bad pattern here.

## Suites

| Suite | Before (orchestrator floor, after 18-07) | After |
|---|---|---|
| server (`mirror-request`) | 116 files / 1366 tests | 116 files / **1367** tests, rc 0 |
| Agent (`dslrbooth-agent`) | 23 files / 310 tests | 23 files / **310** tests, rc 0 |
| `tsc --noEmit` server | rc 0 | rc 0 |
| `tsc --noEmit` Agent | rc 0 | rc 0 |

The plan text gave a floor of 1360/1361 (measured after 18-06) and said 18-07 would add
six; the observed number after 18-07 was 1366 and this plan adds exactly one (Test 12),
giving 1367. Recorded as observed, not forced to the plan's figure.

`agent-send-command-failure.test.ts`: 16 tests (15 existing plus Test 12). Its output has
no `Unhandled Errors` block on the new code.

Production invariants after the run: `.sqlite` 196608 B, `-wal` 0 B, `data/backups/` 23
files (`find -type f`). Untouched.

## Probes run when the plan was written (planner's measurements, not mine)

1. `onWriteFailed` throwing on a destroyed socket, on HEAD: vitest printed `Uncaught
   Exception` at `src/agent/agentServer.ts:281:16`, exit rc 1, summary still
   `Tests 1 passed`. I reproduced the pre-fix shape with `Test 12` (signals 1-3 above).
2. The one-line WR-04 check, trialled on HEAD: exactly one of 310 Agent tests went red
   (`expected "spy" to be called 2 times, but got 1 times`), `tsc` rc 0. Confirmed here in
   the other direction: `MUT-WR04-A` takes exactly one of 310 red.

## The one deliberate assertion change

`dslrbooth-agent/test/command-retry-until-ready.test.ts`, case `aborts when a walk-up
guest starts locally during the wait`: `expect(h.startSession).toHaveBeenCalledTimes(2)`
became `toHaveBeenCalledTimes(1)`, plus a new `expect(h.deps.sleep).toHaveBeenCalledTimes(1)`.
The old value pinned the behaviour WR-04 describes as wrong. The sleep assertion
distinguishes "window closed" from "loop disabled". No other assertion was changed; the
Agent suite stays at 310 tests.

## Still a non-claim

- WR-03 is not proven against a real SQLite error. The test throws an `Error` whose
  message simulates `SQLITE_BUSY: database is locked`; what is proven is "a throw from
  the handler is contained and logged", not "better-sqlite3 throws exactly that here".
- WR-04 closes the `readyPollMs` wait only. A `session_start` landing between the
  `startSession` call and its promise resolving is still detected one iteration later,
  after one booth call, as today. Closing it needs cancelling an in-flight HTTP call.
- WR-02 (per-dispatch token through the `bindSendCommand` seam) was deferred, not
  implemented; it is tracked as `A-13` in `.planning/UAT-PENDING-v1.1.md`, written by 18-09.
