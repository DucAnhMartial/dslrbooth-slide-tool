---
phase: 19-docs-runbook-cleanup
plan: 02
subsystem: docs
tags: [dslrbooth, api-cancel, version-floor, vendor-release-notes, deferred-marker, append-only-correction, mea-01]

requires:
  - phase: 19-docs-runbook-cleanup
    provides: "PHASE 19 BASE: c424cc1 in 19-01-MEASUREMENTS.md and the marker_convention / mutation_protocol blocks of 19-01-PLAN.md"
provides:
  - "Vendor re-probe recorded: /api/cancel x1 on the v8.3.0 page, x0 on v8.2.0, final URL https://dslrbooth.com/releases/lumabooth_windows/, retrieved 2026-10-11"
  - "DEPLOYMENT.md section 9 and section 12 floor statements carry the vendor URL, the retrieval date and the deferred marker (slots S1, S2)"
  - "ROADMAP.md and REQUIREMENTS.md retract the invented v8.2.0 conflict with dated corrections; DOC-02 text now names the real set of eight growing tables"
  - "Append-only dated corrections in REFERENCE section 7.4, 07-EVIDENCE (slot S3) and 11-RESEARCH-OPERATOR; zero lines deleted"
  - "UAT row A-14: the write-back ledger entry for every deferred marker this phase writes, pointing at 19-05-PLAN.md"
affects: [19-03, 19-04, 19-05]

actuals:
  tokens: 5576
  tasks: 3
  commits: 5
plan_head_before: 400714d38071e2900d73bf22e1ffac766e633b23
plan_head_after: 535dca39ec5c9bf0ddf13f41bc7bbd8de070916a

tech-stack:
  added: []
  patterns:
    - "Re-measure the mutable vendor fact from the network before any document is edited; UNOBSERVABLE halts the plan"
    - "Live document: original clause stays visible, bold dated correction appended on the same line; historical document: dated block appended after the untouched original"
    - "Closed slot set for the deferred marker, enforced by anchor and count, never by presence"

key-files:
  created:
    - .planning/phases/19-docs-runbook-cleanup/19-02-MEASUREMENTS.md
  modified:
    - DEPLOYMENT.md
    - .planning/ROADMAP.md
    - .planning/REQUIREMENTS.md
    - .planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md
    - .planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md
    - .planning/milestones/v1.0-phases/11-retake-approval-anchor/11-RESEARCH-OPERATOR.md
    - .planning/UAT-PENDING-v1.1.md

key-decisions:
  - "Direction of the plan is the reverse of the ROADMAP wording: the vendor lists /api/cancel under v8.3.0, so the repo floor is right and the v8.2.0 attribution is the false claim"
  - "The booth's own dslrBooth version is written only as the deferred marker (MEA-01 never measured, Phase 13 never executed); no version number was inferred from the latest release or another document"
  - "Pre-v8.3.0 behaviour of /api/cancel is not written as fact anywhere; it is marked as an inference from the note's wording"

patterns-established:
  - "Mentions of the deferral in ROADMAP, REQUIREMENTS, REFERENCE and the A-14 row use descriptive text, never the reserved token"

requirements-completed: [DOC-02]  # PARTIAL by design: only the criterion-text half of DOC-02 is done here; the runbook table is plan 19-03 and the checkbox is plan 19-04 Task 3. No checkbox was ticked by this plan.

coverage:
  - id: D1
    description: "Vendor fact re-measured at execute time: /api/cancel appears once on the v8.3.0 page and zero times on v8.2.0"
    requirement: DOC-01
    verification:
      - kind: other
        ref: "node probe in 19-02-PLAN.md Task 1: VENDOR FACT OK (retrieved 2026-10-11)"
        status: pass
    human_judgment: false
  - id: D2
    description: "No live document asserts the v8.2.0 premise without a dated retraction, and every live floor statement carries URL, date and the deferred marker within four lines"
    requirement: DOC-01
    verification:
      - kind: other
        ref: "node probe in 19-02-PLAN.md Task 2 (live-document sweep): DOC-01 LIVE-DOCUMENT SWEEP OK; mutation proofs MUT-D01-i and MUT-D01-ii in 19-02-MEASUREMENTS.md"
        status: pass
    human_judgment: false
  - id: D3
    description: "REQUIREMENTS MEA-01 / DOC-01 / DOC-02 rows and ROADMAP success criteria 1 and 2 corrected; DOC-01 and DOC-03 unticked and pointing at A-14 and 19-05"
    requirement: DOC-02
    verification:
      - kind: other
        ref: "node probe in 19-02-PLAN.md Task 2 (planning documents): DOC-01 PLANNING-DOCUMENT OK"
        status: pass
    human_judgment: false
  - id: D4
    description: "Three historical records carry dated append-only corrections with zero deleted lines; the two leave-alone files are byte-identical to the base; the marker token sits only in slots S1, S2, S3"
    requirement: DOC-01
    verification:
      - kind: other
        ref: "node probes in 19-02-PLAN.md Task 3: DOC-01 HISTORY GATE OK, SLOT SET OK, DOC-01 CLASSIFICATION OK; mutation proof MUT-D01-iii"
        status: pass
    human_judgment: false
  - id: D5
    description: "Annotation wording reads as a dated correction of the project's own earlier belief, states no pre-v8.3.0 /api/cancel behaviour as fact, and A-14 is actionable to a stranger"
    requirement: DOC-01
    verification: []
    human_judgment: true
    rationale: "Tone and legibility of a correction block and the clarity of a ledger row cannot be asserted by a probe; the plan's human-check covers them"

duration: 9min
completed: 2026-10-11
status: complete
---

# Phase 19 Plan 02: /api/cancel version floor anchored to the vendor page Summary

**Retracted the invented "release notes say v8.2.0" conflict (the vendor lists /api/cancel under v8.3.0, re-measured today), anchored every live floor statement to the vendor URL plus a retrieval date, and wrote the booth's own version as the deferred marker instead of a number.**

## DOC-01 is NOT closed: the booth half is deferred

This plan finished only the off-booth half of DOC-01. The version of dslrBooth actually running on the booth is a MEA-01
measurement, and Phase 13 has never been executed (`13-MEASUREMENTS.md` still reads the deferred marker in every field,
re-confirmed read-only at the start of this plan). That value therefore stands in the documents as the deferred marker at
three slots: `DEPLOYMENT.md` section 9 (S1), `DEPLOYMENT.md` section 12 checklist line (S2, still unticked) and the
`07-EVIDENCE` annotation (S3). The write-back is tracked as UAT row `A-14` in `.planning/UAT-PENDING-v1.1.md` and is
planned as `19-05-PLAN.md`. Until that plan runs, DOC-01 and DOC-03 stay unticked, and both rows in `REQUIREMENTS.md` say so
and point at `A-14` and `19-05`. Nothing in this plan ticked any requirement checkbox.

## Performance

- **Duration:** 9 min
- **Started:** 2026-10-11T11:58Z (approx.)
- **Completed:** 2026-10-11T12:07Z
- **Tasks:** 3
- **Files modified:** 8 (7 existing documents plus the new ledger)

## Accomplishments

- **Vendor fact re-measured, not remembered.** `/api/cancel` x1 on `https://dslrbooth.com/releases/lumabooth_windows/v8.3.0/`,
  x0 on `.../v8.2.0/`, both pages self-identifying, retrieved 2026-10-11. The researcher's reading held, so the plan went ahead.
- **Live documents corrected.** `DEPLOYMENT.md` floor statements now cite the vendor URL, the date and the marker; its header
  states the runbook has 14 sections (derived from the runbook, size claim dropped); `BOOTH_RELEASE_TIMEOUT_MS` is marked
  vestigial since Phase 11. `ROADMAP.md` (conditional table row, Phase 16 note, Phase 19 paragraph, success criteria 1 and 2) and
  `REQUIREMENTS.md` (MEA-01, DOC-01, DOC-02) keep the original clause visible and add a bold `Đính chính 2026-10-11`.
- **DOC-02 criterion text corrected both ways.** The real growing set is eight tables from `localStore.ts` (adds
  `notification_record`; four are missing from the retention table, not three) and `agent_event_replay` is purged at construction
  and hourly with the 48 hour `REPLAY_RETENTION_MS` window, not unbounded.
- **History annotated, never rewritten.** REFERENCE section 7.4 (plus a pointer under the section 7.1 table, naming the second
  misattribution of the cancel-button sentence to v8.1.26 when the vendor page puts it at v8.2.0), `07-EVIDENCE` and
  `11-RESEARCH-OPERATOR` each gained a dated block. Measured `git diff --numstat` against `c424cc1`: 34/0, 17/0, 6/0 and 1/0
  (the UAT ledger row). `11-CONTEXT.md` and `11-RESEARCH.md` are byte-identical to the base; nothing under
  `.planning/phases/13-operator-gate/` was touched.
- **Three mutations recorded red and restored** (`MUT-D01-i`, `-ii`, `-iii`), each with a `RESTORED_CMP_OK` line.

## Task Commits

1. **Task 1: Re-read the vendor release notes before writing any version** - `deca827` (docs)
2. **Task 2: Correct the class-(a) live documents** - `d4f50d9` (docs); mutation ledger `3f8ae02`
3. **Task 3: Annotate the historical record, ledger the deferred half** - `352e7b3` (docs); mutation and numstat ledger `535dca3`

**Plan metadata:** recorded in the final `docs(19-02): complete ...` commit.

## Files Created/Modified

- `.planning/phases/19-docs-runbook-cleanup/19-02-MEASUREMENTS.md` - vendor re-probe, classification baseline, mutation ledger, numstat rows
- `DEPLOYMENT.md` - slots S1 and S2, runbook header, vestigial `BOOTH_RELEASE_TIMEOUT_MS`
- `.planning/ROADMAP.md`, `.planning/REQUIREMENTS.md` - dated corrections, mentions only
- `.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md` - section 7.4 correction block and a pointer under the section 7.1 table
- `.../07-EVIDENCE-dslrbooth-triggers.md` - dated annotation holding slot S3
- `.../11-RESEARCH-OPERATOR.md` - dated annotation below the source table (v8.2.0 re-attribution, v8.4.0 supersedes v8.3.1 as the latest)
- `.planning/UAT-PENDING-v1.1.md` - new row `A-14`

## Decisions Made

- Followed the plan's direction: the vendor page, not the ROADMAP wording, settled which claim was false.
- Wrote no dslrBooth version that was not a dated vendor citation; the booth's version is the deferred marker.
- Kept the pre-v8.3.0 behaviour of `/api/cancel` out of every document as fact (assumption A6 is labelled an inference in REFERENCE).

## Deviations from Plan

None - plan executed exactly as written.

Two small observations, neither a deviation: (1) Task 1's baseline gate counts `.md` files that contain `8.3.0` in the tracked
tree, so the ledger itself becomes the seventeenth once committed; the ledger records 16 as measured before it was committed
and the Task 3 classification gate (which allows this phase's own artefacts) reads 17. (2) A first run of the Task 3 annotation
script failed on a Python operator-precedence mistake after it had already written two of the four files; the remaining two
were applied by a corrected script and every gate was run only after all four were in place, so no partial state was committed.

**Total deviations:** 0 auto-fixed.
**Impact on plan:** none.

## Issues Encountered

None.

## Known Stubs

The three deferred-marker slots (S1, S2, S3) are intentional placeholders for a value that cannot be measured from this host.
Plan `19-05` (Task 2) replaces them once MEA-01 produces the About-screen string. They are tracked by UAT row `A-14`.

## User Setup Required

None - no external service configuration required. The booth visit that MEA-01 needs is already tracked as UAT row `A-1`.

## Next Phase Readiness

- Plan `19-03` (runbook section 2) can proceed; the ROADMAP success criterion 2 no longer contradicts its table.
- Plan `19-05` has its backfill ledger entry (`A-14`) and a closed, anchor-checked slot set to search.
- `.planning/state.json` (modified) and `.planning/milestone.lock` (untracked) were left alone, as instructed.

## Self-Check: PASSED

---
*Phase: 19-docs-runbook-cleanup*
*Completed: 2026-10-11*
