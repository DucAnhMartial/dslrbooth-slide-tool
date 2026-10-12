---
phase: 18-agent-transport
reviewed: 2026-10-12T00:00:00Z
depth: standard
files_reviewed: 1
files_reviewed_list:
  - mirror-request/src/queue/queueService.ts
findings:
  critical: 0
  warning: 1
  info: 1
  total: 2
status: issues_found
---

# Phase 18: Code Review Report (scoped re-review)

**Reviewed:** 2026-10-12
**Depth:** standard
**Files Reviewed:** 1
**Status:** issues_found

**ID note.** CR/WR/IN numbers in this report are numbered afresh for this scoped re-review. They do NOT line up with the IDs in the 2026-10-06 report (9 findings); that report is preserved as `.planning/phases/18-agent-transport/18-REVIEW.pre-rereview.md`. This report's WR-01 is not the old WR-01.

## Scope check

The scope claim held in substance, with one numeric correction.

- `git diff 0b7c22c~1 0b7c22c --numstat` lists exactly one file, `mirror-request/src/queue/queueService.ts`.
- The hunk is `@@ -1823,9 +1823,22 @@`. Filtering every `+`/`-` line that is not a `//` comment leaves nothing, so the change is comment-only. No executable line moved.
- The stated size is wrong. The real figure is **+16/-3**, not +13/-3. 13 is the net (22 - 9), not the insertion count. This does not affect the review.

## Summary

Reviewed the comment hunk at `queueService.ts:1826-1841` and the `createQueueService()` function (lines 1818-1855) it documents. The substantive correction in the comment holds: it says `createQueueService()` opens a test database under vitest, not production. Every checkable assertion about that was confirmed. One reference in the comment is wrong, though. It names `GATE-WR05` as the source gate for the late-failure wiring, and `GATE-WR05` guards something else. The hunk was written to remove a false statement, and it adds a new misattribution.

### Assertions checked and confirmed

| Assertion in the comment | Evidence |
|---|---|
| vitest pins `LOCAL_STORE_PATH` to `./data/test-extension-service.sqlite` | `mirror-request/vitest.config.ts:16`, verbatim |
| `config.ts` falls back to `./data/extension-service.sqlite` only when the key is absent | `src/config.ts:316`: `get('LOCAL_STORE_PATH') ?? './data/extension-service.sqlite'`. This `get` (line 69) is a plain `process.env[key]`, so `??` fires only on undefined. The `|| undefined` variant at line 18 belongs to a different function. |
| Three test files call the factory | `cms-upload-boundary.test.ts:61`, `cms-upload-ip-order.test.ts:60`, `phase8-cutover-readiness.test.ts:240`, each a real `createQueueService(` call |
| All three set `LOCAL_STORE_PATH` themselves, before import | `process.env.LOCAL_STORE_PATH = storePath` inside `vi.hoisted`, at lines 36, 35 and 31 respectively. All come before the `../src/...` imports (lines 45, 44, 38). |
| The factory takes no store | `createQueueService(agentServer?, notificationService?)` at 1818, and `new QueueService()` with no argument at 1822 |
| `new QueueService(store)` is the isolation route | Constructor default `store: LocalStore = getStore()` at line 219 |
| No other file calls the factory | A repo-wide grep (excluding node_modules and `.planning/`) finds `src/index.ts:25` (production), the three test files, and the definition. `health-ingestion.test.ts:143` mentions the name only in a comment; it builds `new QueueService(store)`. The comment says "Three test files", which is correct. Omitting `src/index.ts` is correct for a sentence about tests. |
| `qs.bindSendCommand(...)` and `onCommandWriteFailed` seam | Lines 1842-1845 match what the comment describes: the ws write callback `(err) => qs.onCommandWriteFailed(cmd.jobId, err)` |

Note: the three tests set `LOCAL_STORE_PATH` to per-file `./data/test-<name>-<stamp>.sqlite` paths, not to the vitest-pinned `test-extension-service.sqlite`. The comment is not wrong, since it says only that they "set LOCAL_STORE_PATH themselves", but a reader could assume they open the pinned file. They do not.

## Warnings

### WR-01: Comment names `GATE-WR05` as the source gate for the late-failure wiring, but `GATE-WR05` guards something else

**File:** `mirror-request/src/queue/queueService.ts:1825-1827`
**Issue:** The new first sentence says the `bindSendCommand` / `onCommandWriteFailed` line "has its own source gate (GATE-WR05) rather than a behavioural test". `GATE-WR05` is defined in `18-09-PLAN.md` Task 1 `<verify>` (plan lines 239, 247) and in `18-09-MEASUREMENTS.md:41`. It scans `mirror-request/test/*.test.ts` and fails if a file contains `createQueueService(` outside a comment but lacks `process.env.LOCAL_STORE_PATH`. It reads no line of `queueService.ts` and says nothing about the ws-write-error wiring.

The gate that does check that wiring is a different, unnamed `node -e` in `18-03-PLAN.md` Task `<automated>` (line 232, prints `AGT-10 QUEUE OK`). It runs only inside a plan's verify step. It is not a script or test in the repo.

The "rather than a behavioural test" half is also shaky. `test/agent-send-command-failure.test.ts:391-426` (Test 1b) is a behavioural test over a real destroyed socket. It exercises a hand-copied closure ("composed exactly as the store-less factory ... wires it"), not the factory. So it would stay green if the factory line were deleted or its callback argument dropped. In the repo itself, nothing but a human reading the comment protects that line. That is the opposite of what the comment tells the next maintainer.

This is the same defect class the hunk was written to fix: a comment that sends the reader to the wrong mechanism with confidence. `18-VERIFICATION.md:128` repeats the same attribution ("cổng nguồn `GATE-WR05` vẫn xanh"), so the error now lives in two places.
**Fix:** Describe the actual mechanism and do not name a gate that does not apply:

```ts
    // AGT-10: the late-failure path. This is the only line that connects a real
    // ws write error to the queue. Test 1b in agent-send-command-failure.test.ts
    // exercises a hand-copied closure of it, NOT this factory, so deleting or
    // altering this line leaves that test green; the guard is the one-off
    // 18-03 verify script (AGT-10 QUEUE OK), which is not part of the suite.
```

Either that, or persist the 18-03 check as a repo test and cite it by file name. Also correct the `GATE-WR05` sentence in `18-VERIFICATION.md:128`.

## Info

### IN-01: The comment carries its own revision history and a phase-internal reference, and sits on the wrong statement

**File:** `mirror-request/src/queue/queueService.ts:1829-1841`
**Issue:** Two things.

First, "An earlier version of this comment claimed ... That was measured and found false (18-09)" is changelog narrative, and it ages badly. The record of that correction already exists in `18-REVIEW-DISPOSITION.md` (WR-05 and its "Đính chính" section) and in `18-09-MEASUREMENTS.md`. Once the earlier version is gone from history, a reader of the source sees "an earlier version" and has nothing to compare it to.

Second, 12 of the 16 added lines are about `new QueueService()` at line 1822 and about test hygiene. They sit inside `if (agentServer) {`, above `bindSendCommand`, a statement they do not describe. The late-failure note (3 lines) and the store-isolation hazard (13 lines) are two separate topics under one comment.
**Fix:** Move the hazard text to a doc comment on `createQueueService` (above line 1818) as a present-tense statement. Something like: "Takes no store: builds on the getStore() singleton, so a caller that also owns a store holds two handles on two databases and the singleton is never closed. Pass new QueueService(store) for isolation." Drop the "earlier version" paragraph and the `(18-09)` reference, and keep only the 3-line late-failure note in the `if` block.

## Out of scope, noticed in passing (not numbered findings)

- `18-VERIFICATION.md:128` repeats the `GATE-WR05` attribution from WR-01. A documentation artefact, not source.
- The first-listed known items (WR-02 dispatch-identity, `handleStall` walk-up retry, missing `uncaughtException` handler, old non-isolated tests) were not re-raised, as instructed. `onCommandWriteFailed(cmd.jobId, err)` at line 1844 is the exact seam WR-02 is about; the comment does not misdescribe it.

## Could not check

- I did not run `vitest`. The claim that the pinned test DB is what a store-less factory call opens (the 18-09 measurement, poll hit at 20 ms interval 111) is taken from `18-09-MEASUREMENTS.md`, not re-measured. The static evidence (`vitest.config.ts:16`, `config.ts:316`) is consistent with it.
- I did not execute the `GATE-WR05` or the 18-03 `node -e` scripts. Their content was read from the plan files.

---

_Reviewed: 2026-10-12_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
