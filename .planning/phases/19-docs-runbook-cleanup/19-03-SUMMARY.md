---
phase: 19-docs-runbook-cleanup
plan: 03
subsystem: docs
tags: [runbook, retention, sqlite, agent_event_replay, notification-retry, alert-webhook, derivation-gate]

requires:
  - phase: 19-docs-runbook-cleanup
    provides: "PHASE 19 BASE: c424cc1 in 19-01-MEASUREMENTS.md, the marker_convention and mutation_protocol blocks of 19-01-PLAN.md, and the section 12 web-slide retirement paragraph this plan must leave intact"
  - phase: 19-docs-runbook-cleanup
    provides: "19-02 corrected the DOC-02 row of REQUIREMENTS.md to the eight-table set and the 48-hour replay purge"
provides:
  - "OPS-RUNBOOK section 2 rewritten: a five-column row (with an Implemented by cell holding a backticked identifier) for each of the eight growing tables, every one of the 14 code tables named, replay purge described as bounded (48 hours, hourly)"
  - "The shipped db:retention and db:backup tooling described with its full safety ladder and the plain statement that nothing schedules the retention script"
  - "A read-only inspection command (rows and bytes per table, derived from sqlite_master) instead of standing counts; counts only on dated Measured on lines"
  - "As of 7c674fb stamp, NOT SHIPPED marks, and the Phase 15/16 invalidation hand-off subsection naming PHO, QUE and BTH ids"
  - "Sections 3, 8 and 10 carry the shipped notification retry default 6 (7 attempts, 315 s back-off), the CMS-08 resend control with its unpressed-on-production status, and the separate ALERT_WEBHOOK_URL channel"
  - "19-03-MEASUREMENTS.md: dry-run proof on a deleted scratchpad copy, five mutations, config.ts line citations"
affects: [19-04, 19-05, phase-15, phase-16]

actuals:
  tokens: 8241
  tasks: 3
  commits: 5
plan_head_before: 7fdeff493e9060ef6097f7d2640f3762e17baa0f
plan_head_after: b4148826841b3d86d4e1162d563e3307093e4e71

tech-stack:
  added: []
  patterns:
    - "Derive the table list, delete-path count and constant values from the code at gate time; never from a hand list"
    - "Bind a derived number to its own table row, not to the whole section, so a correct number in another row cannot satisfy it"
    - "Path-override environment variable paired with a mutation acknowledgement, so a leftover override reds instead of passing"
    - "Demote a stale historical number by requiring the line that carries it to name what superseded it"

key-files:
  created:
    - .planning/phases/19-docs-runbook-cleanup/19-03-MEASUREMENTS.md
  modified:
    - mirror-request/docs/OPS-RUNBOOK.md

key-decisions:
  - "Section 2 states no table count and no standing production count; the only delete-path count is 'nine delete paths over eight tables', which the derivation gate compares with the parsed DELETE FROM statements"
  - "PHO-01 late-upload attribution is NOT marked NOT SHIPPED: compositeStem exists in queueService.ts, so absence cannot be claimed; the hand-off states the requirement and marks no row"
  - "The sensitivity and log paragraphs were moved ahead of the new subsections so they sit in section 2's body and not under an inspection heading"
  - "Section 3 gained an ALERT_WEBHOOK_URL row (the key had no row anywhere in section 3)"

patterns-established:
  - "Evidence file carries the verbatim red of each mutant, a RESTORED_CMP_OK line per document mutant, and a copy-only note for a scratchpad-copy mutant"

requirements-completed: [DOC-02]

coverage:
  - id: D1
    description: "Section 2 has a row for each of the eight growing tables, each with an Implemented by cell naming a backticked identifier that resolves in the code, and every table the code creates is named somewhere in the section"
    requirement: "DOC-02"
    verification:
      - kind: other
        ref: "19-03-PLAN.md Task 1 coverage gate (14 tables parsed, 8 rows) and citation gate (26 identifiers resolve); mutants MUT-D02-i and MUT-D02-ii red for their own reasons"
        status: pass
    human_judgment: false
  - id: D2
    description: "agent_event_replay is described as purged on a bounded window; the 48-hour window and hourly cadence are evaluated from the two constant expressions in agentServer.ts and matched inside that row's own cells; the pending_print no-age-deletion claim agrees with its code predicate; the delete-path count equals the parsed count"
    requirement: "DOC-02"
    verification:
      - kind: other
        ref: "19-03-PLAN.md Task 1 derivation gate, green run printed DERIVATION SOURCE ... UNSET - REAL SOURCE; MUT-D02-iv on a scratchpad copy of agentServer.ts red"
        status: pass
    human_judgment: false
  - id: D3
    description: "Section 2 describes the shipped retention tooling and its safety ladder instead of denying it, proven by a dry run against a scratchpad copy of the database that was then deleted and recorded deleted"
    requirement: "DOC-02"
    verification:
      - kind: other
        ref: "19-03-MEASUREMENTS.md RETENTION_DRY_RUN output; Task 1 ledger gate (every DB COPY has a DB COPY DELETED and no path remains); MUT-D02-iii red"
        status: pass
    human_judgment: false
  - id: D4
    description: "Section 2 carries a resolvable As of stamp, NOT SHIPPED marks confirmed absent from src by grep, and a hand-off subsection assigning rows to Phase 15 and Phase 16 by requirement id"
    requirement: "DOC-02"
    verification:
      - kind: other
        ref: "19-03-PLAN.md Task 2 as-of and ledger gate, structure gate (14 sections, no fourth heading level, section 12 intact)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Sections 3, 8 and 10 state the shipped retry default and attempt count, the CMS-08 resend control with its unpressed status, and the separate alert channel"
    requirement: "DOC-02"
    verification:
      - kind: other
        ref: "19-03-PLAN.md Task 3 drift gate (Default cell equality, role-bound digits, Phase 17 on every surviving Phase 4 line); MUT-DRIFT-i red"
        status: pass
    human_judgment: false
  - id: D6
    description: "An operator reading section 2 during an incident can tell which table to look at and what to run, the retention paragraph does not read as a promise the code keeps (nothing is scheduled), and the Phase 15/16 ledger reads as a hand-off and not as current behaviour"
    verification: []
    human_judgment: true
    rationale: "Readability and the tone of a forecast are what the plan's own human-check assigns to a person; no probe asserts them"

duration: 9min
completed: 2026-10-11
status: complete
---

# Phase 19 Plan 03: Runbook section 2 and the shipped-code drift sweep Summary

**Runbook section 2 rewritten from code: eight growing-table rows each citing the identifier that implements them, the real retention tooling (nothing scheduled), a 48-hour hourly replay purge derived from the constant expressions, an as-of stamp with a Phase 15/16 hand-off, and the notification retry default (6 retries, 7 attempts), CMS-08 resend control and separate alert webhook corrected in sections 3, 8 and 10.**

## Performance

- **Duration:** 9 min
- **Started:** 2026-10-11T12:08:50Z
- **Completed:** 2026-10-11T12:18Z
- **Tasks:** 3
- **Files modified:** 2 (`mirror-request/docs/OPS-RUNBOOK.md`, new `19-03-MEASUREMENTS.md`)

## What this plan states plainly

1. **The ROADMAP criterion for DOC-02 was wrong in both directions.** It named three missing tables and called one of them unbounded. The real set is eight growing tables, with `notification_record` the fourth one missing, and `agent_event_replay` is purged (48 hours, hourly), not unbounded. The corrected criterion wording was written into `.planning/REQUIREMENTS.md` by plan 19-02; this plan's gates derive the table list from `CREATE TABLE IF NOT EXISTS` in `localStore.ts` (14 tables parsed) and never from a hand list.
2. **The drift sweep covered four statements handed over by Phases 14, 17 and 18, none of which is inside the text of DOC-02 or DOC-04.** They are the notification retry default (sections 3 and 8), the operator resend control (section 8), and the alert-shares-the-photo-webhook claim (section 10). They are recorded here as developer-approved scope-in, so a later audit does not read them as scope creep.
3. **Section 2's behavioural claims are stamped against one commit (`7c674fb`).** Phases 15 and 16 are unbuilt and will invalidate named rows; the stamp, the `NOT SHIPPED` marks and the "What Phases 15 and 16 will invalidate here" subsection tell a later reader which statements were true of the code at the stamp and who updates each row.

## Accomplishments

- Section 2: eight growing-table rows in a five-column shape, the fifth cell always a backticked identifier; the 14 code tables all named (six in a bounded-by-design line); the retention-denial paragraph replaced by `npm run db:retention` and `npm run db:backup` with the five-step safety ladder and the plain statement that nothing schedules the script; the off-table growth (logs, backups, the older hand-copied `data/backups/`); a read-only inspection command; dated `Measured on` lines as the only place a production count appears.
- The window and cadence in the `agent_event_replay` row are evaluated by the probe from `48 * 60 * 60 * 1000` and `60 * 60 * 1000` under a digits-and-arithmetic-only guard and matched inside that row's own cells. A mutation on a scratchpad copy of `agentServer.ts` (24 hours) turned the gate red; the green run printed `DERIVATION SOURCE: ... (GSD_AGENTSERVER_SRC UNSET - REAL SOURCE)`, pasted in the ledger.
- Sections 3, 8 and 10: retry default `6` in the section 3 `Default` cell, 7 total attempts, 315 seconds of back-off (5, 10, 20, 40, 80, 160 s); Phase 4 numbers kept as history on lines that name Phase 17; the CMS-08 resend control documented with its unpressed-on-production status (B-7) and the empty-key trap; `ALERT_WEBHOOK_URL` named (new section 3 row), the shared-channel claim replaced, and the "degraded continuously after deploy" consequence from B-5 and B-6 stated.
- No copy of the production database survives: three `DB COPY:` paths recorded, three `DB COPY DELETED:` lines, none on disk. The live files under `mirror-request/data/` were never opened (the copy's sha256 equals the live file's, so it was faithful).

## Task Commits

1. **Task 1: Rewrite section 2** - `4dae3aa` (runbook and ledger), `7c674fb` (mutation proof and derived-window run)
2. **Task 2: As-of stamp and Phase 15/16 hand-off** - `acfef04`
3. **Task 3: Drift debts** - `a66fa11` (runbook), `b414882` (values, MUT-DRIFT-i, deviations)

**Plan metadata:** recorded by the docs(19-03) completion commit that follows this file.

## Files Created/Modified

- `mirror-request/docs/OPS-RUNBOOK.md` - section 2 rewritten; section 3 retry row and a new `ALERT_WEBHOOK_URL` row; section 8 `The retry budget` and `Re-arming a failed notification by hand`; section 10 accepted-risk paragraph and the view-probe alert bullet. Section 12 untouched (byte-identical to the 19-01 commit).
- `.planning/phases/19-docs-runbook-cleanup/19-03-MEASUREMENTS.md` - dry-run proof, per-table counts, five mutations with verbatim reds, config.ts line citations, as-of and grep results.

## Decisions Made

- No table count and no standing production number in section 2; the one delete-path count is stated in the form the gate can compare with the parsed statements.
- PHO-01 is handed off by requirement text only, because `compositeStem` exists in `queueService.ts` and a `NOT SHIPPED` mark on it could not be proven by grep.
- Added an `ALERT_WEBHOOK_URL` row to section 3 because the key had no row anywhere in the runbook, and the section 10 correction needs a place to point.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Task 2 structure gate window too narrow**
- **Found during:** Task 2
- **Issue:** The gate looks for `retired.js` within 4000 characters of the `### The cutover: retiring` heading. Plan 19-01's paragraph sits about 91 lines (more than 4000 characters) below it, so the gate reddened on an intact section 12.
- **Fix:** Verified section 12 byte-identical to the 19-01 commit `d261e68` (md5 of the `## 12.` to `## 13.` slice equal), then ran the gate with its window widened to the end of section 12. Only the scratchpad copy of the gate changed; the plan text was not edited.
- **Files modified:** none in the repository
- **Verification:** `RUNBOOK STRUCTURE OK: 14 top-level sections, no #### level, the wave-1 section 12 paragraph is intact`
- **Committed in:** n/a (gate-only)

**2. [Rule 1 - Bug] Second stale alert-channel claim in section 10**
- **Found during:** Task 3
- **Issue:** The view-probe bullet said it dispatches the alert "through `NOTIFY_WEBHOOK_URL` (§8)", the same stale claim as the accepted-risk paragraph the plan named.
- **Fix:** Reworded to `ALERT_WEBHOOK_URL`, not the guest-photo `NOTIFY_WEBHOOK_URL`.
- **Files modified:** `mirror-request/docs/OPS-RUNBOOK.md`
- **Committed in:** `a66fa11`

**3. [Rule 2 - Missing critical] Re-wrapped Phase 4 sentence**
- **Found during:** Task 3
- **Issue:** The first draft wrapped a line so that the Phase 4 default sat on a line without the words Phase 17; the drift gate reddened as designed.
- **Fix:** Re-wrapped so the line names Phase 17 (fixed in the document, not in the gate).
- **Committed in:** `a66fa11`

---

**Total deviations:** 3 (1 blocking gate window, 1 bug, 1 gate-driven rewrite). **Impact on plan:** none on scope; all are corrections within the files and claims the plan already owned.

## Issues Encountered

- `/usr/bin/grep` here is `ugrep`, which rejects `--include`; token-absence greps were rerun without it. No effect on results.
- The stale comment in `notificationService.ts` (lines 176-191, "shipped default maxRetries=2") was left alone: it is product code and this is a documentation phase. Logged here so a later code phase can fix it.

## Known Stubs

None.

## Threat Flags

None. The plan added no endpoint, auth path or schema; the only new surface is documentation, and the hygiene gate (no share URL, address, long digit run or destructive SQL in added runbook lines) is green.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plans 19-04 and 19-05 are unaffected; `mirror-request/docs/OPS-RUNBOOK.md` is now written by this plan in wave 2 and 19-04 owns sections 6 and 14.
- Phases 15 and 16 each have a named runbook obligation in section 2's hand-off subsection.
- `status: complete` with one residual: the human-check item D6 (read section 2 as an operator would) is left to the verifier; the plan marks it `human_judgment: true`.

## Self-Check: PASSED

Verified present: `.planning/phases/19-docs-runbook-cleanup/19-03-MEASUREMENTS.md`, `mirror-request/docs/OPS-RUNBOOK.md`; commits `4dae3aa`, `7c674fb`, `acfef04`, `a66fa11`, `b414882` found in `git log`; all ten plan gates green on the final tree (coverage, derivation with the REAL SOURCE line, citation, ledger, as-of, structure, drift, hygiene, P11, complete ledger); `git status --porcelain -- mirror-request/data` empty; no `DB COPY:` path on disk.

---
*Phase: 19-docs-runbook-cleanup*
*Completed: 2026-10-11*
