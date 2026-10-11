---
phase: 19-docs-runbook-cleanup
plan: 04
subsystem: docs
tags: [runbook, error-vocabulary, retry-classifier, stall_reason, retake, dslrbooth, deferred-marker, phase-close]

requires:
  - phase: 19-docs-runbook-cleanup
    provides: "PHASE 19 BASE: c424cc1 (19-01), the marker_convention slots S1-S4 and mutation_protocol (19-01), the dated /api/cancel and release-notes re-attribution and UAT row A-14 (19-02), runbook sections 2, 3, 8 and 10 as corrected by 19-03"
provides:
  - "Runbook section 6: a twelve-row /api/start error vocabulary whose retry-charged column is computed from the regex in onAgentAck, plus booth_busy_timeout as the fourth stall_reason value with the closed-set-of-three prose corrected"
  - "Runbook section 14: the Retake-ON precondition, the vendor's documented silence, four unfavourable facts, the pin line holding the deferred marker (slot S4), and a Retake OFF paragraph written as unmeasured"
  - "Phase 19 closed honestly: ROADMAP row 4/5 naming DOC-01, DOC-03 and MEA-01; DOC-02, DOC-04, DOC-05 ticked; DOC-01 and DOC-03 unticked pointing at A-14 and 19-05"
  - "19-04-MEASUREMENTS.md: classifier regex, verdict table, dated read-only production counts, four mutation proofs, marker inventory matching S1-S4, re-measured regression floor, and what Phase 19 did not close"
affects: [19-05, phase-15, phase-16, phase-20, verify-work]

actuals:
  tokens: 8400
  tasks: 3
  commits: 5
plan_head_before: 6a6af2a21d0fcfe9d59b06a8c1f04c355fa99ab4
plan_head_after: d0246cc469bfb8a1d7b9c8c863c952d371c4e9a7

tech-stack:
  added: []
  patterns:
    - "A documentation column that is a claim about live code is derived by the gate from that code (regex extracted from onAgentAck) and goes red when the code and the document disagree"
    - "A placeholder for an unmeasured fact is the literal deferred marker, never a plausible version, and the gate reds in both directions"

key-files:
  created:
    - .planning/phases/19-docs-runbook-cleanup/19-04-MEASUREMENTS.md
    - .planning/phases/19-docs-runbook-cleanup/deferred-items.md
  modified:
    - mirror-request/docs/OPS-RUNBOOK.md
    - .planning/REQUIREMENTS.md
    - .planning/ROADMAP.md

key-decisions:
  - "The retry column is stamped as of 0b7c22c (last commit touching the four code files read) and the lead-in names Phase 16 BTH-03 and backlog Phase 999.3 as the changes that will make cells wrong"
  - "The Express 404 measured row and the generic invalid-JSON wrapper row are separate, with the one production instance counted only on the first, so no instance is double counted"
  - "Section 14 vendor-documentation claims keep their 2026-10-02 read date; only the three release-notes pages were re-read (2026-10-11), and the runbook says which is which"
  - "Retake OFF is described by what the code does (grace opens regardless) and what is unmeasured; it neither recommends nor vouches for the configuration"

patterns-established:
  - "Supplementary paragraph-scoped probe when the plan's whole-subsection probe cannot red for a named mutation"

requirements-completed: [DOC-04]

coverage:
  - id: D1
    description: "Runbook section 6 carries an /api/start error vocabulary (12 rows) whose retry-charged cell equals the verdict of the live onAgentAck regex for every row, covers the vendor, measured, Agent-authored, client-authored and server-fallback strings, and names backlog Phase 999.3 without fixing it"
    requirement: "DOC-04"
    verification:
      - kind: other
        ref: "19-04-PLAN.md Task 1 gates: DOC-04 OK (12 rows, regex /not on the start screen/i), DOC-04 AGENT COVERAGE OK (4 literals); MUT-D04-i red and restored"
        status: pass
    human_judgment: false
  - id: D2
    description: "The stall_reason vocabulary lists booth_busy_timeout as its fourth value and no paragraph asserts a closed set of three"
    requirement: "DOC-04"
    verification:
      - kind: other
        ref: "19-04-PLAN.md Task 1 gate (stall_reason slice); MUT-D04-ii red and restored"
        status: pass
    human_judgment: false
  - id: D3
    description: "Section 14 states the Retake-ON precondition, the vendor's silence with cited pages and dates, four unfavourable facts, exactly one pin line holding the deferred marker, and every other version on a release-notes line"
    requirement: "DOC-03"
    verification:
      - kind: other
        ref: "19-04-PLAN.md Task 2 gates: DOC-03 PIN OK (run with the 13-MEASUREMENTS pattern narrowed, see deviation 2), DOC-03 CONTENT OK; MUT-D03-i red and restored"
        status: pass
    human_judgment: false
  - id: D4
    description: "The Retake OFF paragraph reads as an honest account of an unmeasured configuration and not as a recommendation wearing a hedge, and the unfavourable facts land as facts and not footnotes"
    requirement: "DOC-03"
    verification:
      - kind: other
        ref: "supplementary paragraph-scoped probe (scratchpad p04/auto3b.js) green on the document, red on MUT-D03-ii; the plan's own human-check is still owed to a person"
        status: unknown
    human_judgment: true
    rationale: "Tone cannot be asserted by a probe: the plan assigns this to a human check (assumption A4, medium risk)"
  - id: D5
    description: "Phase 19 closed with the true checkbox state, a 4/5 progress row naming the partly-done requirements, a marker inventory matching the closed slot set S1-S4, a green full gate and a residuals section"
    requirement: "DOC-04"
    verification:
      - kind: other
        ref: "19-04-PLAN.md Task 3 gates: PHASE CLOSE OK, PHASE GATE OK, 19-04 CLOSE LEDGER OK; both suites at the 116/1367 and 23/310 floor on the second run, both typechecks exit 0"
        status: pass
    human_judgment: false

duration: 14min
completed: 2026-10-11
status: complete
---

# Phase 19 Plan 04: Runbook error vocabulary, the Retake precondition, and the honest phase close Summary

**Runbook section 6 now has a twelve-row `/api/start` error table whose "charges a retry" column is computed from the regex inside `onAgentAck` (so it reddens the moment Phase 16 or backlog 999.3 changes the code), `booth_busy_timeout` is documented as the fourth `stall_reason`, and section 14 states that the attempt model needs Retake ON, that the vendor never promised it, and that the pinned dslrBooth version is a deferred marker and not a measurement.**

## What this plan does NOT close

**The pinned dslrBooth version in the runbook is the deferred marker, not a measurement.** The line `Pinned dslrBooth version: ` in
section 14 holds it because the booth's version is a MEA-01 reading nobody has taken (Phase 13 has never been executed, and
`13-MEASUREMENTS.md` still reads the deferred marker). **DOC-01 and DOC-03 therefore each close only one half in this
phase and both checkboxes stay unticked.** The write-back is UAT row `A-14` and `19-05-PLAN.md`, which is committed and
deliberately unexecuted. The runbook also does not say the retake model has been validated on a booth: the five-scenario
gate (`11-VALIDATION.md`, status draft) has never run, and no runtime assertion for a missing retake signal exists yet
(OBS-05, Phase 20).

The retry-charged column and the retention rows are stamped against one commit. Phase 15 will invalidate the `event_photo`,
`notification_record` and `pending_print` rows of section 2; Phase 16 (BTH-03, BTH-04, QUE-05 to QUE-09) the `queue_job`
row, the `stall_reason` vocabulary and the retry column of section 6; Phase 20 the "no runtime assertion" statement of
section 14; backlog Phase 999.3 the walk-up row. The section 6 gate will announce the retry-column part.

## Performance

- **Duration:** 14 min
- **Started:** 2026-10-11T12:17Z (approx.)
- **Completed:** 2026-10-11T12:31Z
- **Tasks:** 3
- **Files modified:** 5 (runbook, REQUIREMENTS, ROADMAP, plus the new ledger and `deferred-items.md`)

## Accomplishments

- **Section 6 error vocabulary.** Twelve rows (three vendor-documented, four measured in production, four Agent/client-authored,
  one server fallback), each with source class, a count like `x30` or `not seen`, what the server does today, the retry
  verdict, and how to read it. Only the busy refusal is `no`; the wrong-password, Express 404 and connection-refused rows
  are configuration faults that charge the guest anyway, and the walk-up string charges because its wording differs from the
  classifier by three words (named as backlog Phase 999.3, not fixed).
- **Production counts were re-measured**, read-only from a scratchpad copy on 2026-10-11: busy refusal x30, `Incorrect
  password` x2, Express 404 page x1, `ECONNREFUSED` x1, identical to the 2026-10-02 reading. The copy and its `-wal` were
  deleted straight away and recorded as `DB COPY:` / `DB COPY DELETED:`.
- **`booth_busy_timeout`** added to the `stall_reason` table; the "exactly the three-value closed vocabulary" paragraph
  corrected in place, and the hand-written `manual_operator_stop` value noted as operator-written. It has never fired in
  this production database.
- **Section 14 subsection** with the Retake-ON precondition, the vendor's silence (evidence read 2026-10-02, not re-read),
  four unfavourable facts, three retake-adjacent releases quoted from the vendor's own per-version pages re-read on
  2026-10-11 (v8.1.28, v8.2.0, v8.3.1, with the v8.1.26 attribution not repeated anywhere), the pin line, the upgrade
  policy, and a Retake OFF paragraph that cites `RETAKE_GRACE_MS` and says the behaviour is unmeasured.
- **Phase close.** ROADMAP row `4/5` / `Complete (DOC-01, DOC-03 một nửa - chờ MEA-01)`; DOC-04 ticked (DOC-02 and DOC-05
  were already ticked; DOC-01 and DOC-03 untouched and unticked); marker inventory of 4 occurrences in 3 files matching
  the closed slot set S1-S4 exactly.

## Task Commits

1. **Task 1: Section 6 error vocabulary** - `0408f35` (docs); ledger and mutation proofs `a7df848`
2. **Task 2: Section 14 Retake precondition and pin** - `ad920e7` (docs); ledger, mutation proofs and probe defects `474d774`
3. **Task 3: Phase close** - `d0246cc` (docs)

**Plan metadata:** recorded in the final `docs(19-04): complete ...` commit.

## Files Created/Modified

- `mirror-request/docs/OPS-RUNBOOK.md` - section 6 error vocabulary and fourth `stall_reason`; section 14 vendor-behaviour subsection with slot S4
- `.planning/phases/19-docs-runbook-cleanup/19-04-MEASUREMENTS.md` - classifier regex, verdicts, dated counts, mutation ledger, marker inventory, regression floor, closing statement
- `.planning/phases/19-docs-runbook-cleanup/deferred-items.md` - two probe defects and the stale `notificationService.ts` comment
- `.planning/REQUIREMENTS.md` - DOC-04 ticked
- `.planning/ROADMAP.md` - Phase 19 progress row

## Decisions Made

See `key-decisions` above. The traceability group row `DOC-01..05 | 19 | Pending` in `REQUIREMENTS.md` was left as written:
it is a group row that no tool can split, and "Pending" remains true of the two deferred halves.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug in a probe] DOC-03 pin gate matched the wrong line of `13-MEASUREMENTS.md`**
- **Found during:** Task 2
- **Issue:** `/Phiên bản dslrBooth[^\n]*/` matches the section heading on line 14 before the field on line 20, so the gate reported "marker outlived a measurement" on a correct document.
- **Fix:** ran the gate with the pattern narrowed to `/Phiên bản dslrBooth:[^\n]*/`; neither the document nor `13-MEASUREMENTS.md` was edited to satisfy the original. `19-05-PLAN.md` carries the same pattern twice and is outside this plan's files, so it is logged in `deferred-items.md`.
- **Verification:** `DOC-03 PIN OK: one pin line reading "CHƯA ĐO (MEA-01)"`.
- **Committed in:** `474d774` (ledger)

**2. [Rule 1 - Bug in a probe] DOC-03 content gate cannot red on a missing Retake OFF hedge**
- **Found during:** Task 2, MUT-D03-ii
- **Issue:** the admission pattern is tested against the whole subsection, and other paragraphs also match, so deleting the hedge from the Retake OFF paragraph left the gate green.
- **Fix:** proved the mutation with a paragraph-scoped supplementary probe; both runs (plan gate green, scoped gate red) are in the ledger. Plan text unchanged.
- **Committed in:** `474d774` (ledger)

**3. [Out of scope, recorded] Fourth time-sensitive server test**
- **Found during:** Task 3 regression floor
- **Issue:** first run of the server suite had `notification-sweep-limit.test.ts:151` red (a wall-clock bound); the immediate second run was 116 files / 1367 tests green.
- **Fix:** none; no threshold changed, no test touched. Both runs recorded with host load. It is not one of the three B-4 tests, but the same kind of contention noise.

---

**Total deviations:** 2 auto-fixed probe defects, 1 recorded flaky test. **Impact on plan:** none on the shipped documents; the two probe defects affect only how the verification was run.

## Issues Encountered

None beyond the deviations. The runbook hygiene gate added 329 clean lines since the phase base, 14 sections, no `####`.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Phase 19 is documentation-complete except the MEA-01 half: plan `19-05-PLAN.md` waits for a person at the booth, and should have its `13-MEASUREMENTS.md` pattern fixed first (`deferred-items.md`).
- `/gsd-verify-work` for Phase 19 should treat the Retake OFF paragraph tone (D4) as a human check.
- Phase 18's verification remains stale and is to be re-run once after Phase 19; this plan touched no `covered_files` entry.

---
*Phase: 19-docs-runbook-cleanup*
*Completed: 2026-10-11*

## Self-Check: PASSED

Verified on disk after writing: the runbook, ledger and `deferred-items.md` exist; commits `0408f35`, `a7df848`, `ad920e7`, `474d774` and `d0246cc` resolve.
