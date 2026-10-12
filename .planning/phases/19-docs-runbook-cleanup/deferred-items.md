## Deferred Items

- 19-05-PLAN.md reads the dslrBooth version field of 13-MEASUREMENTS.md with a pattern that matches the section heading first
  status: resolved
  **What:** `/Phiên bản dslrBooth[^\n]*/` matches line 14 (`## MEA-01 — Phiên bản dslrBooth và trạng thái auto-update`), not the field on line 20 (`- Phiên bản dslrBooth: ...`). The heading never carries the marker or a version, so the gate misreads both states. Found by plan 19-04 Task 2 (DOC-03 pin gate, which has the same pattern); narrowed there to `/Phiên bản dslrBooth:[^\n]*/` for the run. 19-05-PLAN.md carries the pattern twice and is outside plan 19-04's files, so it was not edited.
  **Owner:** whoever executes or re-plans 19-05.
  **Resolution:** fixed by 19-07-PLAN.md Task 3. Both literals in 19-05-PLAN.md changed from `/Phiên bản dslrBooth[^\n]*/` to `/Phiên bản dslrBooth:[^\n]*/`, nothing else in that file. Proof is a byte comparison of 19-05-PLAN.md against its PHASE 19 BASE copy after applying only that substitution (BYTE PROOF in 19-07-MEASUREMENTS.md), and the new pattern matches exactly one line of 13-MEASUREMENTS.md, the unmeasured field line. This does not make 19-05 runnable: it still waits for a person at the booth (MEA-01).

- The DOC-03 content gate in 19-04-PLAN.md tests the unmeasured admission against the whole section 14 subsection
  status: open
  **What:** deleting the hedge from the Retake OFF paragraph alone leaves the gate green, because other paragraphs of the same subsection also match. Recorded as MUT-D03-ii in 19-04-MEASUREMENTS.md; proved red with a paragraph-scoped probe instead. Matters only if the gate is reused.
  **Why it is not in 19-07:** the 19-04 DOC-03 content gate already did its job when 19-04 ran, and section 14 of the runbook is unchanged since. Fixing a gate nobody re-runs is not the gap-closure scope; it matters only if section 14 is reworded or the gate is reused.

- `mirror-request/src/notificationService.ts` comment block (about lines 176-191) still says "shipped default maxRetries=2"
  status: open
  **What:** logged earlier by plan 19-03, restated here because this is the phase close. A code-file comment, outside a documentation phase and inside `18-VERIFICATION.md` covered_files; belongs to a later code phase.
  **Why it is not in 19-07:** the file is a source file under mirror-request/src and a documentation phase may not edit it (PHASE 19 BASE comparison of the four source trees must stay empty); it also sits in covered_files of 18-VERIFICATION.md, which this project re-runs exactly once after Phase 19.

- The CR-01 gate in 19-06-PLAN.md Task 1 counts the bare phrase `kênh giao ảnh` as a consequence token
  status: open
  **What:** the three-line consequence window accepts `kênh giao ảnh` as well as `không khách nào nhận` and `degraded`, so a mention that only names the channel passes. Found by plan 19-06 Task 1: a first draft whose action sentence said `kênh giao ảnh thật` stayed green after its consequence sentence was deleted, so MUT-CR01-i could not red. The §3 paragraph was rewritten so the key is named only in a line whose window needs the consequence sentence; the gate itself was not changed. Matters only if the gate is reused or the paragraph is reworded.

- The WR-01 gate in 19-06-PLAN.md Task 3 has a message branch that cannot be reached
  status: open
  **What:** `THE DOCUMENTED LINT WARNING COUNT IS NOT <n>` is guarded by earlier checks that already force ledger count = eslint count and document line carries the ledger count, so the document count cannot differ from eslint's at that point. MUT-WR01-i reds through `THE DATED MEASUREMENT LINE DOES NOT CARRY THE NUMBER` instead. Harmless: the mutation still reds on content.

- The NFR-3.4 gate in 19-07-PLAN.md Task 1 reads the whole row, so it cannot tell which column names a route
  status: open
  **What:** MUT-WR03-i as the plan words it (drop one route from the `Target` column only) leaves the gate green, because the `Requirement` column of the same row names all four routes too. The gate reds when a route is removed from the whole row (recorded in 19-07-MEASUREMENTS.md). Matters only if the gate is reused or the row is reworded so that one column carries the list alone.

- 19-01-PLAN.md DOC-05 artefact gate asserts the literal `process.exit(1)` in web-slide/retired.js
  status: open
  **What:** 19-07-PLAN.md Task 2 (IN-01) replaced that call with `process.exitCode = 1`, so re-running the 19-01 doc+artefact gate would now red on `web-slide/retired.js DOES NOT CALL process.exit(1)`. The behaviour the gate protects (npm start prints a retired line and exits 1) is re-proved by the 19-07 Task 2 guard gate. Matters only if the 19-01 gate is reused.
