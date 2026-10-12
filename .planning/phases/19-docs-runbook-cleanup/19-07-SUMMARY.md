---
phase: 19-docs-runbook-cleanup
plan: 07
subsystem: docs
tags: [requirements, agent, electron, corrections, retake, web-slide, gap-closure, review-disposition]

requires:
  - phase: 19-docs-runbook-cleanup
    provides: "PHASE 19 BASE: c424cc1 (19-01), the REFERENCE section 7.4 correction (19-02), mutation_protocol (19-01), CR-01/WR-01/WR-02 fixed in the disposition record (19-06)"
provides:
  - "dslrbooth-agent/.planning/requirements.md: NFR-3.4 names all four routes server.ts registers, says none authenticates and that the loopback bind is the only access control; Project Vision, NFR-4.3, AC-5, AC-6 and the NFR-4.3 traceability row describe the Electron tray app; a dated note records that node-windows and service/install-service.js are still present and excluded from the package"
  - "PROJECT.md and ROADMAP.md: the four live claims that retake behaviour changed at v8.1.26 each carry one dated, version-tagged correction naming v8.2.0 and citing REFERENCE; the original clause is still visible in both files"
  - "web-slide/retired.js sets process.exitCode = 1 instead of ending the process by hand; npm start still prints one line containing retired and exits 1"
  - "OPS-RUNBOOK.md section 12 guard paragraph states the restart-loop consequence under Restart=always and what to do about it"
  - "19-05-PLAN.md differs from its PHASE 19 BASE copy by exactly two regex literals (+2 bytes), proved by whole-file string equality"
  - "19-REVIEW-DISPOSITION.md: all seven findings off open (open: 0)"
  - "19-07-MEASUREMENTS.md: scan, byte proof, red/green gate output, four mutation codes, close floor, and the KHÔNG CHỨNG MINH paragraph"
affects: [verify-work, phase-19-reverification, 19-05]

actuals:
  tokens: 10370
  tasks: 3
  commits: 6
plan_head_before: d91dc4778972ccd7a8b1a9ff564f2e4bab720fce
plan_head_after: 6fd6cff816429da7cc2be68ad2fb5b1401099eff

tech-stack:
  added: []
  patterns:
    - "A requirements row that is a claim about live code has its list derived from that code by the gate (route registrations in server.ts), and the gate fails closed if the code gains authentication vocabulary"
    - "An append-only correction carries the version it retracts in its label, so a gate cannot be satisfied by an unrelated correction in the same window"
    - "Proof that a file changed in exactly one respect is whole-file string equality against the base copy with only that substitution applied, not a diff read by eye"

key-files:
  created:
    - .planning/phases/19-docs-runbook-cleanup/19-07-MEASUREMENTS.md
  modified:
    - dslrbooth-agent/.planning/requirements.md
    - .planning/PROJECT.md
    - .planning/ROADMAP.md
    - web-slide/retired.js
    - mirror-request/docs/OPS-RUNBOOK.md
    - .planning/phases/19-docs-runbook-cleanup/19-05-PLAN.md
    - .planning/phases/19-docs-runbook-cleanup/deferred-items.md
    - .planning/phases/19-docs-runbook-cleanup/19-REVIEW-DISPOSITION.md

key-decisions:
  - "GAP RUN BASE is 793d6b4, the HEAD 19-06 recorded when it started, not the HEAD at the start of 19-07: the fenced-file check then covers the whole gap run"
  - "NFR-4.3 and AC-6 state that nothing in src/electron relaunches the app after a crash, rather than re-describing the Windows-service promise of restart-on-crash"
  - "The IN-02 runbook sentence also says the README template unit runs node server.js, which the guard does not intercept, so that unit would keep the app alive rather than loop"
  - "The pin-gate deferred item is closed with status: resolved because the open-artifact scanner only reads resolved as closed"
  - "COVERAGE.md is kept as written at plan time: a reasoned no-API declaration and no capability row"

patterns-established:
  - "Gate weakness found by a mutation is logged as a deferred item with what it misses, not hidden"

requirements-completed: [DOC-05]

coverage:
  - id: D1
    description: "NFR-3.4 of the Agent requirements document names every route the trigger server registers, says none authenticates and that the loopback bind is the only access control; NFR-4.3, AC-5, the Project Vision sentence and the traceability row describe the Electron tray app; the leftover Windows-service path is recorded rather than claimed removed"
    requirement: "DOC-05"
    verification:
      - kind: other
        ref: "node probe in 19-07-PLAN.md Task 1 (AGENT REQUIREMENTS GATE OK); red before the fix; MUT-WR03-i red and restored"
        status: pass
    human_judgment: false
  - id: D2
    description: "Every live mention in PROJECT.md and ROADMAP.md that assigns a retake behaviour change to v8.1.26 carries one dated correction tagged with that version, naming v8.2.0 and citing REFERENCE, with the original clause still present"
    verification:
      - kind: other
        ref: "node probe in 19-07-PLAN.md Task 2 (MISATTRIBUTION GATE OK, 4 mentions); MUT-DOC01B-i red and restored"
        status: pass
    human_judgment: false
  - id: D3
    description: "web-slide/retired.js sets an exit code instead of ending the process by hand and npm start still prints one line containing retired and exits 1"
    requirement: "DOC-05"
    verification:
      - kind: other
        ref: "node probe in 19-07-PLAN.md Task 2 (GUARD GATE OK, runs npm --prefix web-slide start for real)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Section 12 of the runbook makes a reader understand that a repeating warning under a restart-policy supervisor is the signal to remove the supervisor entry, not a sign the app is broken"
    verification:
      - kind: other
        ref: "guard-paragraph probe (names Restart=always and a remove/disable action); MUT-IN02-i red and restored"
        status: pass
    human_judgment: true
    rationale: "Whether the paragraph reads as a plain statement of the guard's limit and sends the reader to the supervisor rather than to web-slide is a reading judgement; no gate answers it (verification item 4 of 19-VERIFICATION.md)"
  - id: D5
    description: "19-05-PLAN.md differs from its PHASE 19 BASE copy by exactly the two regex literals and the new pattern resolves to the version field line of 13-MEASUREMENTS.md instead of the section heading"
    verification:
      - kind: other
        ref: "node probe in 19-07-PLAN.md Task 3 (CLOSEOUT GATE OK); BYTE PROOF in 19-07-MEASUREMENTS.md; MUT-P05-i red on a scratchpad copy"
        status: pass
    human_judgment: false
  - id: D6
    description: "No row of 19-REVIEW-DISPOSITION.md is open, the five DOC boxes are unchanged, the marker inventory is exactly four slots, and no product source or covered_files entry was touched"
    verification:
      - kind: other
        ref: "close-out gate and P9/P11 gate in 19-07-PLAN.md Task 3; floor 116/1367 and 23/310, two typechecks exit 0"
        status: pass
    human_judgment: false

duration: 10min
completed: 2026-10-12
status: complete
---

# Phase 19 Plan 07: Agent requirements, retake version corrections, web-slide guard and gap-run close-out Summary

**Agent requirements document derived from `server.ts` and the Electron packaging (four unauthenticated routes, tray app, leftover `node-windows` recorded not removed), version-tagged corrections on four live retake claims, `retired.js` setting `process.exitCode`, and `19-05`'s two pattern literals fixed with a byte proof; all seven review findings are off `open`.**

## Performance

- **Duration:** 10 min (plan commits 02:15 to 02:25 UTC)
- **Started:** 2026-10-12T02:15:04Z
- **Completed:** 2026-10-12T02:26:00Z
- **Tasks:** 3
- **Files modified:** 9 (plus the new ledger counted in them: 8 modified, 1 created)

## Accomplishments

- WR-03: NFR-3.4 listed `/health` as the only public route while `server.ts` registers four and none authenticates. The row now names `/dslrbooth-event`, `/health`, `/display`, `/display-state`, says nothing authenticates, and says the loopback bind of NFR-3.3 is the only access control. It no longer contradicts the row above it.
- WR-04: the Windows-service model is gone from Project Vision, NFR-4.3, AC-5, AC-6, the traceability row and the Dependencies line, replaced by the Electron tray app. A dated note says the old path was replaced, not removed: `node-windows` is still in `package.json`, `service/install-service.js` is still tracked, `electron-builder.json` excludes the library, `test/packaging-config.test.ts` pins that exclusion, and nothing under `src/` uses it.
- The retake misattribution: a scan found four live locations (`PROJECT.md:106`, `ROADMAP.md:91`, `:1129`, `:1176`), where the verification report named two. Each now has one `**Đính chính 2026-10-12 (v8.1.26):**` block naming v8.2.0 (cancel-button line), v8.2.0/v8.1.28/v8.3.1 (retake milestones) and v8.3.0 (`/api/cancel`), citing REFERENCE section 7.4. The original clause stays in both files.
- IN-01 and IN-02: `retired.js` sets `process.exitCode = 1` (no handle, so no hang; stderr line byte-identical); the runbook says a supervisor running `npm start` under `Restart=always` loops, that the loop is the signal to remove the entry, and that the README template unit runs the unguarded `node server.js`.
- `19-05-PLAN.md`: both `/Phiên bản dslrBooth[^\n]*/` literals became `/Phiên bản dslrBooth:[^\n]*/`. The file equals its base copy with only that substitution (50900 to 50902 bytes). The new pattern matches one line of `13-MEASUREMENTS.md` (line 20, the field), where the old one matched the heading on line 14 first.
- Close-out: `open: 0` over seven findings, five DOC boxes unchanged (`[ ] [x] [ ] [x] [x]`), marker inventory 2/1/1, `COVERAGE.md` verified and committed as-is, floor 116/1367 and 23/310 with both typechecks at exit 0.

## Task Commits

1. **Task 1: Agent requirements** - `cc4cf4b` (docs), evidence ledger `f878dd1`
2. **Task 2: version corrections and web-slide guard** - `cf7fea9` (docs), evidence ledger `4f6d0e8`
3. **Task 3: close-out** - `4317e6a` (docs: 19-05 literals and deferred items), evidence ledger `6fd6cff`

**Plan metadata:** the SUMMARY, STATE.md and ROADMAP.md commit that follows this file.

## Files Created/Modified

- `dslrbooth-agent/.planning/requirements.md` - NFR-3.4, NFR-4.3, AC-5, AC-6, traceability row, Vision sentence, Dependencies line, dated leftover note
- `.planning/PROJECT.md`, `.planning/ROADMAP.md` - four version-tagged corrections
- `web-slide/retired.js` - exit code set instead of forced
- `mirror-request/docs/OPS-RUNBOOK.md` - section 12 restart-loop paragraph
- `.planning/phases/19-docs-runbook-cleanup/19-05-PLAN.md` - two regex literals, +2 bytes
- `.planning/phases/19-docs-runbook-cleanup/deferred-items.md` - pin-gate entry resolved, reasons on two entries, two new entries
- `.planning/phases/19-docs-runbook-cleanup/19-REVIEW-DISPOSITION.md` - WR-03, WR-04, IN-01, IN-02 fixed, `open: 0`
- `.planning/phases/19-docs-runbook-cleanup/19-07-MEASUREMENTS.md` - evidence ledger (created)

## Decisions Made

- `GAP RUN BASE` is `793d6b4` (19-06's recorded start `HEAD`), the stricter of the two candidates; see the deviation below.
- The Electron model delivers neither "restart on crash" nor a pre-login start, so NFR-4.3, AC-5 and AC-6 say what is true (starts after Windows sign-in; nothing relaunches after a crash) instead of translating the old promise.
- The two operator preferences live in the settings window, not the tray menu (`Show`/`Quit` only), so the document names `startWithWindows` and `startRelayOnLaunch`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The dispatch text and the plan disagree about GAP RUN BASE, and 19-06 never wrote the line**
- **Found during:** Task 1 (opening the ledger)
- **Issue:** the dispatch said 19-06 wrote a `GAP RUN BASE` line for Task 1 to read; `grep` finds the token only in `19-07-PLAN.md`. The plan says to take `HEAD` at the start of this task (`d91dc47`).
- **Fix:** used `793d6b4`, the `HEAD` that `19-06`'s own ledger records at its start, so the fenced-file and `covered_files` gate spans the whole gap run. Recorded with the reason at the top of the ledger.
- **Files modified:** `19-07-MEASUREMENTS.md`
- **Committed in:** `f878dd1` (ledger)

**2. [Rule 1 - Bug] NFR-4.3 / AC-5 as the plan words them would have been false**
- **Found during:** Task 1
- **Issue:** the plan says the two promises "now come from two checkboxes in the tray". The tray menu is `Show`/`Quit`; the two preferences are in the settings window; and no code under `src/electron` restarts the app after a crash.
- **Fix:** NFR-4.3 names `startWithWindows` and `startRelayOnLaunch` and says restart-on-crash is not carried over; AC-5 says the app starts after the user signs in, not before login.
- **Files modified:** `dslrbooth-agent/.planning/requirements.md`
- **Committed in:** `cc4cf4b`

**3. [Rule 2 - Missing critical] Two more copies of the same wrong model**
- **Found during:** Task 1
- **Issue:** AC-6 still said "service restarts" and the Dependencies list still called `node-windows` a "Service wrapper".
- **Fix:** corrected both; the `Source` cell of WR-04 says four planned places plus these two.
- **Committed in:** `cc4cf4b`

**4. [Rule 1 - Bug] IN-02 sentence would have named the wrong unit behaviour**
- **Found during:** Task 2
- **Issue:** the plan points at the README template unit as an `npm start` supervisor; that unit runs `node server.js`, which the guard does not intercept.
- **Fix:** the runbook sentence states both cases and that the fix is the same.
- **Committed in:** `cf7fea9`

**5. [Rule 1 - Bug] `status: fixed` is not a status the open-artifact scanner reads as closed**
- **Found during:** Task 3
- **Issue:** the plan asks for `status: fixed`; `audit-open` treats only `resolved` as closed.
- **Fix:** the entry reads `status: resolved` with a `Resolution:` line saying it was fixed by 19-07 Task 3; confirmed that `audit-open` no longer lists it.
- **Committed in:** `4317e6a`

**6. MUT-WR03-i, as the plan words it, stays green.** Dropping a route from the `Target` column only is not detected because the `Requirement` column also names all four. A second mutant (route removed from the whole row) reds with the right message. Both recorded; the weakness is logged in `deferred-items.md`.

---

**Total deviations:** 6 (5 auto-fixed: 4 Rule 1, 1 Rule 2; plus 1 gate weakness recorded)
**Impact on plan:** all necessary for the documents to be true; no scope creep beyond two adjacent copies of the same wrong claim in the same file.

## Issues Encountered

- `19-01-PLAN.md` carries a DOC-05 artefact gate that asserts the literal `process.exit(1)` in `retired.js`; IN-01 removes it. The behaviour is re-proved by this plan's guard gate; the stale assertion is logged in `deferred-items.md` (only matters if that gate is reused).
- The `api-coverage` verb is not in this gsd-tools build, so the `COVERAGE.md` self-check used the recorded probe output and the P9 result rather than a fresh probe run. Stated in the ledger.
- Two intentional human items remain: the `<human-check>` on the section 12 paragraph, and everything under KHÔNG CHỨNG MINH below.

## KHÔNG CHỨNG MINH

- Nửa booth của DOC-01 và DOC-03 vẫn chưa đo (MEA-01); hai ô vẫn `[ ]`. Sửa hai literal làm cổng của `19-05` đọc đúng dòng nhưng không làm `19-05` chạy được: nó vẫn chờ một người ở booth.
- Bốn mục `human_verification` của `19-VERIFICATION.md` vẫn chờ người đọc; lượt này chỉ trả lời mục 4 bằng một câu trong runbook cộng một `<human-check>` chưa ai thực hiện.
- Các dấu `As of <sha>` trong runbook §2/§6 sẽ cũ khi Phase 15/16 ship.
- NFR-3.4 chỉ khớp `server.ts` ở commit này, và việc ghi ra rằng bốn route không xác thực không làm chúng an toàn hơn (AGT-12, MEA-06).
- `node-windows` và `service/install-service.js` chưa được gỡ; đó là việc mã nguồn của phase khác.
- Sàn hồi quy (116/1367, 23/310, hai typecheck) chỉ nói rằng không gì bị phá, không chứng minh công việc của lượt này.

## User Setup Required

None - no external service configuration required.

## Threat Flags

None. The only new text about a trust boundary (NFR-3.4) documents existing behaviour; no endpoint, auth path or schema was added.

## Next Phase Readiness

- Gap closure for Phase 19 is complete as far as it can go without a person at the booth: seven findings off `open`, the misattribution corrected, `19-05`'s gate pointed at the right line.
- `19-05` stays deferred behind MEA-01; it was not executed and none of its deferred markers were touched.
- Phase 19 is ready for re-verification (`/gsd-verify-work 19`), which should still list the four human items.

## Self-Check: PASSED

- Files: `19-07-MEASUREMENTS.md`, `dslrbooth-agent/.planning/requirements.md`, `web-slide/retired.js`, `19-05-PLAN.md` exist; commits `cc4cf4b`, `f878dd1`, `cf7fea9`, `4f6d0e8`, `4317e6a`, `6fd6cff` exist.
- All five plan gates re-run at the end: exit 0.

---
*Phase: 19-docs-runbook-cleanup*
*Completed: 2026-10-12*
