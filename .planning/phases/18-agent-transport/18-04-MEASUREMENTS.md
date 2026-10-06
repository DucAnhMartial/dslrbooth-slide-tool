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

### MUT-A11-iv — add a handler for an unhandled type to `onAgentEvent` (touches `queueService.ts`, a file this plan does NOT own)

- File: `mirror-request/src/queue/queueService.ts`. Change: a temporary `else if (eventType === 'countdown') { }` branch inserted before the final `else`. Nothing else in the file touched.
- `npm --prefix mirror-request run typecheck`: still green.
- Verbatim red, Test 17, at the SIZE assertion and NOT at the set comparison:
  `AssertionError: expected 7 to be 6 // Object.is equality` at `agent-event-types-contract.test.ts:102` (`expect(extracted.length).toBe(6)`). This is the evidence the assertion order is right: the set comparison two lines below was never reached.
- Run: `Tests  1 failed | 41 passed (42)` across `agent-event-types-contract`, `agent-config-message`, `queue-event-coverage`. The other four cases of the drift-gate file and `queue-event-coverage` (which feeds all ten types straight into `onAgentEvent`) stayed green.
- Restore: `git checkout -- mirror-request/src/queue/queueService.ts`, then `cmp` against `git show HEAD:...` saved before the change: exit 0, and `git status --short` showed only the two GSD-written files (`.planning/state.json`, `.planning/milestone.lock`).
- RESTORED_CMP_OK

### MUT-A11-v — change one element of `SERVER_HANDLED_EVENT_TYPES`

- File: `mirror-request/src/agent/agentConfigContract.ts`. Change: `'session_start'` replaced by `'countdown'` in the six-element constant.
- `npm --prefix mirror-request run typecheck`: still green.
- Verbatim red, Test 17, at the SET comparison (size 6 passes, so the size assertion is not what catches it):
  `AssertionError: expected [ Array(6) ] to deeply equal [ 'capture_start', 'countdown', …(4) ]`, with the diff `- "countdown"` expected and `+ "session_start"` received, at `agent-event-types-contract.test.ts:78`.
- Run: `Tests  1 failed | 23 passed (24)`.
- Stayed GREEN and said so on purpose: Test 8 (cross-repo equality) — it pins the FIELD NAME, not the six event types, so no one should read it as covering the constant's contents; Test 6, 7, 7b, 14, 15 (all derive their expectation from the constant itself).
- **Finding about the first draft of the gate, fixed before this record:** the first run of this mutation showed FOUR reds, not one — three of the fake-source cases (Test 19, the seventh-branch case, the swapped-type case) used the literal name `countdown`, which collided with the mutated constant. That coupling would have made a legitimate change to the constant break tests that are about the extractor, not the constant. The fakes now use made-up names (`zz_*`) and only Test 17 reads the real constant; the run above is the second one. The first run is kept here because a red that is red for a coincidence of names is not evidence.
- RESTORED_CMP_OK

### MUT-A11-ref (reference, not one of the five) — remove the refuse branch in `cmsAgentRoutes.ts`

The plan's design leaves `cmsAgentRoutes.ts` untouched, so this is a reference measurement of the gate the design relies on, not a change kept.

- File: `mirror-request/src/cms/cmsAgentRoutes.ts`. Change: the first check of `validateAgentConfigSubmission` (`if (!isSafeAgentConfigField(key)) { log.warn(...); return { ok: false } }`) deleted.
- `npm --prefix mirror-request run typecheck`: **red**, exit 2: `src/cms/cmsAgentRoutes.ts(112,11): error TS2322: Type 'string' is not assignable to type 'never'.` — the `const unhandled: never = key` line (112 in this file as it stands; the plan quoted 116) is what catches it.
- `npm --prefix mirror-request test -- --run test/agent-config-message.test.ts test/cms-agent-config.test.ts`: **all 32 green**, including Test 15 and the existing `refuses a save carrying any of the four non-editable fields`.
- **The plan's expectation here was incomplete, and the measurement says so:** the refusal of a non-allow-listed key is protected at COMPILE time by the `never` line, but NOT at runtime by any test, because without the first check the key falls through every branch to the `unhandled` runtime belt, which also returns `{ ok: false }` and so also yields a 400. Test 15 therefore proves "the derived key is refused", not "the first check is the one refusing it". The typecheck is the real gate for that line; nothing in `test/` is. This is why the plan's honest typecheck claim for AGT-11 lives in `LiveConfig.assignDerived`, not here.
- RESTORED_CMP_OK

## AGT-11 — còn chờ chuyến booth (18-04)

**Code and tests are done on this host. What remains is booth EVIDENCE, not code.**

ROADMAP success criterion 3 — in a real capture, `countdown`, `countdown_start`, `file_download` and `sharing_screen`
produce no line in `event-outbox.jsonl` and no row in `agent_event_replay`, while the six handled types still all
arrive — cannot be measured on this host: it needs a real dslrBooth firing real triggers, and the Agent must not be
connected to the production service before QUE-06 (Phase 16). The measurement therefore needs a SEPARATE server
instance (or a stub), and two "before" numbers that do not exist yet (18-RESEARCH Open Question 9): the line count of
`event-outbox.jsonl` and `SELECT COUNT(*) FROM agent_event_replay`, taken before the capture. The line is recorded in
`.planning/UAT-PENDING-v1.1.md` § A as A-10.

Two consequences accepted and recorded here:

1. **Smoke-test script.** The Agent project's own `dslrbooth-agent/.planning/PROJECT.md` M2-P2.3 (and `dslrbooth-agent/.planning/PLAN.md`)
   use `curl "http://127.0.0.1:3001/dslrbooth-event?event_type=test"` as the trigger smoke test. (The plan said the root
   `.planning/PROJECT.md`; the string is not there, it is in the Agent subproject's file — the plan's path was wrong,
   the finding is not.) After AGT-11 an Agent that has received the list drops `event_type=test` before the outbox, so the
   endpoint still answers `200 OK` (which is all M2-P2.3 asserts) but writes no outbox line and sends no frame. Any UAT
   script that uses `event_type=test` to prove forwarding must use one of the six handled types instead
   (`session_start`, `capture_start`, `processing_start`, `printing`, `file_upload`, `session_end`). Neither PROJECT.md was edited.
2. **T-18-13 (accepted): diagnostics.** The service no longer logs `Agent event <type> ...` for the four dropped types
   (D-12 prints one `info` line per event that reaches it), so `countdown` — fired several times per capture — is no
   longer visible in the service log. Accepted because it is the requirement itself: criterion 3 demands no outbox line
   and no `agent_event_replay` row, which rules out audit M11's "send without an event_id" alternative. Local diagnostics
   on the booth PC are intact: `triggers/server.ts` still logs `Trigger received: <type> <params>` for EVERY trigger,
   before the filter.
