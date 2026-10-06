# 18-04 MEASUREMENTS — AGT-11 server-pushed trigger list

## AGT-11 — bằng chứng mutation (18-04)

18-04 BASE: 9c5aed82e628aaa9096a84b1ebfc6d33cc3d3c5f

Baselines measured at BASE, before any code change (2026-10-06):

- `npm --prefix dslrbooth-agent test`: 19 files / 280 tests green.
- `npm --prefix mirror-request test`: 114 files / 1334 tests green (the plan's 111/1296 predates 18-01 and 18-02; the floor used here is the measured one).

Protocol for every mutation below (D-05): the HEAD copy of the file is saved to the session scratchpad with
`git show HEAD:<path>` BEFORE breaking anything, exactly one thing is broken, the red is read for its reason,
the file is restored with `git checkout -- <path>` (never `git stash`), then `cmp` against the saved copy and
`git status --short` are checked. `RESTORED_CMP_OK` is printed only when `cmp` exits 0.


### MUT-A11-i — drop the key merge in `readAgentConfigForAgent`

- File: `mirror-request/src/agent/agentConfigContract.ts`. Change: the outer `readAgentConfigForAgent` returns `readStoredAgentConfig(store)` with no merge.
- `npm --prefix mirror-request run typecheck`: still green (the constant simply becomes unused). The mutation is invisible to `tsc`; only behaviour catches it.
- Verbatim red, Test 6 and Test 14 (and Test 7b):
  `AssertionError: expected undefined to deeply equal [ Array(6) ]` with `Expected: Array [ "capture_start", "file_upload", "printing", "processing_start", "session_end", "session_start" ]`.
- Run: `3 failed | ... Tests  11 failed | 21 passed (32)` across `agent-config-message`, `agent-config-corruption`, `phase8-cutover-readiness`. The eleven are Test 6, 7b, 14 plus the eight answer-shape assertions that Task 2 changed on purpose (their reds are `expected { logLevel: 'info', …(2) } to deeply equal { logLevel: 'info', …(3) }`, i.e. the answer is missing the key).
- Stayed GREEN, and should have: Test 7 (the stored row never carries the key), Test 8 (cross-repo field-name pin), Test 15 (CMS 400), and `ignores every field riding on the inbound config_request`.
- RESTORED_CMP_OK

### MUT-A11-ii — drop the non-empty check in `LiveConfig.assignDerived`

- File: `dslrbooth-agent/src/liveConfig.ts`. Change: `!Array.isArray(value) || value.length === 0 || !value.every(...)` becomes `!Array.isArray(value) || !value.every(...)`.
- `npm --prefix dslrbooth-agent run typecheck`: still green.
- Verbatim red, Test 9 (empty array): `AssertionError: expected Set{} to be null` / `Expected: null` / `Received: Set {}` at `agent-event-filter.test.ts:335`.
  Test 13 also red: `AssertionError: expected [] to deeply equal [ 'session_start' ]` — an empty list arriving after a good one REPLACED it with an empty set.
- Run: `Tests  2 failed | 42 passed (44)` across `agent-event-filter`, `config-reload`, `agent-lifecycle`.
- Stayed GREEN: Test 1 and Test 2 (as the plan predicted — they push a valid six-type list and cannot see an empty one), Test 3, 4, 5, and Tests 10/11/12 (null, non-array, non-string element are caught by the other two checks).
- The red is on an assertion, not a timeout: the tests wait for a trailing marker `logLevel` frame instead of waiting for the warning, because a missing warning would otherwise surface as a `timed out waiting` red.
- RESTORED_CMP_OK

### MUT-A11-iii — move the filter to the top of `onEvent`

- File: `dslrbooth-agent/src/agent.ts`. Change: the `forwarded` filter block is moved from after the `session_end` display reset to the first statements of `onEvent`.
- `npm --prefix dslrbooth-agent run typecheck`: still green.
- Verbatim red, Test 5: `AssertionError: expected 'announcing' to be 'idle' // Object.is equality` / `Expected: "idle"` / `Received: "announcing"` at `agent-event-filter.test.ts:307`.
- Run: `Tests  1 failed | 43 passed (44)`.
- Stayed GREEN: Test 1 (as the plan predicted — a filtered `countdown` has no bookkeeping to lose), Test 2, 3, 4, 9-13 and every case in `config-reload` and `agent-lifecycle` (the existing `session_end resets the display` case runs with no list received, so nothing is filtered).
- RESTORED_CMP_OK
