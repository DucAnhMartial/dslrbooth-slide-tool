# 19-02 Measurements ledger

Evidence file for plan 19-02 (DOC-01 off-booth half: retract the invented v8.2.0 conflict, cite the vendor page,
carry the deferred marker). It is the evidence, not the subject: no mutation is ever applied to this file.

PHASE 19 BASE: c424cc1 (read from 19-01-MEASUREMENTS.md, the single sha every gate in this plan measures against)

## Vendor re-probe (Task 1)

Taken from the network at execute time, not from memory or from 19-RESEARCH.md.

- VENDOR FACT OK (retrieved 2026-10-11)
- v8.3.0 page, final URL https://dslrbooth.com/releases/lumabooth_windows/v8.3.0/ : `/api/cancel` x1, HTTP 200
- v8.2.0 page, final URL https://dslrbooth.com/releases/lumabooth_windows/v8.2.0/ : `/api/cancel` x0, HTTP 200
- Both pages identified themselves by their own version string before their hit counts were attributed.
- No redirect observed on either per-version URL: the cited host is `dslrbooth.com/releases`.

Direction of the plan confirmed: the vendor carries the `/api/cancel` note under v8.3.0, so the repo's `>= v8.3.0`
floor is consistent with the vendor and the "release notes say v8.2.0" claim is the false one.

`.planning/phases/13-operator-gate/13-MEASUREMENTS.md` was read only: the `Phien ban dslrBooth` field still reads
the deferred marker, which is why the booth half of DOC-01 stays deferred. It was not edited.

## Classification baseline (Task 1)

Taken 2026-10-11T12:01Z with `git ls-files` filtered to `.md` (344 tracked markdown files), not a recursive grep.

CLASSIFIED FILES: 16

| File | Class |
|---|---|
| DEPLOYMENT.md | live (class a) - Task 2 |
| .planning/ROADMAP.md | live (class a) - Task 2 |
| .planning/REQUIREMENTS.md | live (class a) - Task 2 |
| .planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md | historical, append-only correction - Task 3 |
| .planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md | historical, append-only annotation - Task 3 |
| .planning/milestones/v1.0-phases/11-retake-approval-anchor/11-RESEARCH-OPERATOR.md | historical, append-only annotation - Task 3 |
| .planning/milestones/v1.0-phases/11-retake-approval-anchor/11-CONTEXT.md | historical, leave alone (byte-identical to the base) |
| .planning/milestones/v1.0-phases/11-retake-approval-anchor/11-RESEARCH.md | historical, leave alone (byte-identical to the base) |
| .planning/phases/13-operator-gate/13-CONTEXT.md | owned by another phase (Phase 13, fenced) |
| .planning/phases/13-operator-gate/13-01-PLAN.md | owned by another phase (Phase 13, fenced) |
| .planning/phases/19-docs-runbook-cleanup/19-02-PLAN.md | this phase's own artefact |
| .planning/phases/19-docs-runbook-cleanup/19-04-PLAN.md | this phase's own artefact |
| .planning/phases/19-docs-runbook-cleanup/19-05-PLAN.md | this phase's own artefact |
| .planning/phases/19-docs-runbook-cleanup/19-PATTERNS.md | this phase's own artefact |
| .planning/phases/19-docs-runbook-cleanup/19-RESEARCH.md | this phase's own artefact |
| .planning/phases/19-docs-runbook-cleanup/19-VALIDATION.md | this phase's own artefact |

`mirror-request/docs/OPS-RUNBOOK.md` carries no `8.3.0` today; it is written by plan 19-03 only and is read here.
The plan estimated twelve files; the extra four are the Phase 19 planning artefacts, which are this phase's own and
are allowed by the classification gate.

## DOC-01 live-document mutation ledger (Task 2)

Task 2 content committed first (d4f50d9), so each restore reads a real HEAD copy. Each mutant was applied alone,
probed with the live-document sweep gate, restored with `git checkout --` (no stash) and compared with `cmp` against
a `git show HEAD:<path>` copy. Each red is the mutant's own reason, not an unreadable-file red.

- MUT-D01-i: `.planning/ROADMAP.md` line 1025 (the Phase 16 conditional note) had its bold dated correction label
  changed to a plain note, putting the v8.2.0 premise back on a line with no dated retraction.
  Verbatim red: `A LIVE DOCUMENT STILL ASSERTS THE v8.2.0 PREMISE WITH NO DATED RETRACTION ON THE SAME LINE, AT: .planning/ROADMAP.md:1025`
  RESTORED_CMP_OK .planning/ROADMAP.md
- MUT-D01-ii: `DEPLOYMENT.md` section 9 slot S1, the deferred marker replaced by the words "chua ro" (marker removed from the floor statement).
  Verbatim red: `A VERSION-FLOOR STATEMENT IS NOT ANCHORED: DEPLOYMENT.md:503 no deferred marker | DEPLOYMENT.md:504 no deferred marker`
  RESTORED_CMP_OK DEPLOYMENT.md

After both restores the sweep gate was re-run and was green: `DOC-01 LIVE-DOCUMENT SWEEP OK` (runbook section count 14, derived).

## DOC-01 history-gate mutation ledger (Task 3)

Task 3 content committed first (352e7b3), so the restore reads a real HEAD copy and the history gate measures a real
annotation against the phase base.

- MUT-D01-iii: one original line (line 5) deleted from `07-EVIDENCE-dslrbooth-triggers.md`; observed `git diff --numstat` row
  with the mutant applied: `17	1	.planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md`.
  Verbatim red: `LINES WERE DELETED FROM AN APPEND-ONLY RECORD: .planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md minus 1`
  RESTORED_CMP_OK .planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md

After the restore the history gate was re-run and was green: `DOC-01 HISTORY GATE OK`.

## Append-only numstat rows (measured against PHASE 19 BASE c424cc1, after the restore)

`git diff --numstat c424cc1 -- <the four append-only files>`; added column first, deleted column second:

```
34	0	.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md
1	0	.planning/UAT-PENDING-v1.1.md
17	0	.planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md
6	0	.planning/milestones/v1.0-phases/11-retake-approval-anchor/11-RESEARCH-OPERATOR.md
```

Zero deletions in every row. `11-CONTEXT.md` and `11-RESEARCH.md` under the v1.0 milestone: `git diff --quiet c424cc1 --` exits 0 for both.

## UAT row id taken

`A-14` is now taken in `.planning/UAT-PENDING-v1.1.md` section A (appended after `A-13`, nothing renumbered). It names DOC-01 and
DOC-03 and points at `19-05-PLAN.md`. The ids in that file run `A-01`..`A-06` then `A-7`..`A-13` with mixed zero-padding.

## Slot set (read back from the tracked tree)

The reserved token appears exactly twice in `DEPLOYMENT.md` (S1 at the section 9 floor statement, S2 on the section 12 checklist
line) and exactly once in `07-EVIDENCE-dslrbooth-triggers.md` (S3, inside the dated annotation). `ROADMAP.md`, `REQUIREMENTS.md`,
`REFERENCE` and the `A-14` row carry descriptive mentions only.
