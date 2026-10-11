# 19-04 Measurements ledger

Evidence file for plan 19-04 (DOC-04 error vocabulary in runbook section 6, DOC-03 off-booth half in section 14,
phase close). It is the evidence, not the subject: no mutation is ever applied to this file.

PHASE 19 BASE: c424cc1 (read from 19-01-MEASUREMENTS.md, the single sha every gate in this plan measures against)

## Task 1: the /api/start error vocabulary

Task 1 content committed first (0408f35), so each restore reads a real HEAD copy.

### Classifier

CLASSIFIER REGEX: `/not on the start screen/i`

Extracted at probe time from `mirror-request/src/queue/queueService.ts`, inside `onAgentAck` (the branch
`if (/not on the start screen/i.test(reason))`). The gate extracts it again on every run and never reads it from this
file. Source commit of the code the column was derived from: 0b7c22c (last commit touching `queueService.ts`,
`dslrbooth-agent/src/commands.ts`, `dslrbooth-agent/src/dslrbooth/client.ts` and `mirror-request/src/config.ts`).

Match means `requeueNoRetry` + `busyNakCounts` + dispatch hold (retry NOT charged). No match falls through to
`handleStall(jobId, 'agent_nak', reason)`, which calls `requeueWithRetry` and fails the job when `retries` exceeds
`SESSION_MAX_RETRIES` (default 2, `mirror-request/src/config.ts` line 197).

### Computed verdicts

| String | Regex matches | Retry charged |
|---|---|---|
| The booth is not on the start screen to start a session | yes | no |
| `<Mode>` is not an enabled booth mode. Enable in app settings. | no | yes |
| The booth is locked | no | yes |
| Incorrect password | no | yes |
| Invalid JSON response: `<!DOCTYPE html>` ... Cannot GET /api/start | no | yes |
| Connection failed: connect ECONNREFUSED 127.0.0.1:1500 | no | yes |
| Unknown action: `<action>` | no | yes |
| a local session started while waiting for the start screen | no | yes |
| Request timeout (10s) | no | yes |
| Connection failed: `<operating system error>` | no | yes |
| Invalid JSON response: `<first 200 characters of the body>` | no | yes |
| no error message | no | yes |

The 12 verdicts above were produced by the Task 1 gate (`DOC-04 OK: 12 rows, retry column matches
/not on the start screen/i`), not typed in from the plan. Only the first row is `no`.

### Production counts

Measured on 2026-10-11, read-only, from a scratchpad copy; the production file was never opened.

- DB COPY: /tmp/claude-1000/-opt-mirror-request-dslrobooth/1f74bafa-1c4b-436c-82ba-248b56297377/scratchpad/p04/copy.sqlite
- DB COPY: /tmp/claude-1000/-opt-mirror-request-dslrobooth/1f74bafa-1c4b-436c-82ba-248b56297377/scratchpad/p04/copy.sqlite-wal
- Opened with `new Database(copy, { readonly: true })`, `/usr/local/bin` first on PATH (node v24.15.0).
- Query: `SELECT ack_error_message AS m, COUNT(*) AS n FROM queue_job WHERE ack_error_message IS NOT NULL GROUP BY 1`

| Error string | Count |
|---|---|
| The booth is not on the start screen to start a session | 30 |
| Incorrect password | 2 |
| Invalid JSON response: Express 404 page, `Cannot GET /api/start` (confirmed by a LIKE on the body, not printed) | 1 |
| Connection failed: connect ECONNREFUSED 127.0.0.1:1500 | 1 |

These agree with `REFERENCE-dslrbooth-lumabooth-2026-10-02.md` section 1.2 (x30, x2, x1, x1), so nothing moved in
nine days. No other `ack_error_message` value exists in the database, which is why every other row of the table says
`not seen`. The copy had no `-shm` file (the `-wal` was zero bytes). The copy was deleted as soon as the
counts were on screen, before any document was written:

- DB COPY DELETED: /tmp/claude-1000/-opt-mirror-request-dslrobooth/1f74bafa-1c4b-436c-82ba-248b56297377/scratchpad/p04/copy.sqlite
- DB COPY DELETED: /tmp/claude-1000/-opt-mirror-request-dslrobooth/1f74bafa-1c4b-436c-82ba-248b56297377/scratchpad/p04/copy.sqlite-wal

`ls` of the scratchpad directory after the `rm` showed it empty. The production database directory was not touched
(`git status --porcelain -- mirror-request/data` is empty; the files there are untracked or ignored and were only read
by `cp`).

Side observation, not written into the runbook as a standing fact: the same copy showed `stall_reason` values
`NULL` x190, `agent_nak` x29 and `manual_operator_stop` x1 over 220 `queue_job` rows. `booth_busy_timeout` has
never been written on this database, so the fourth `stall_reason` row documents code that has not fired in production.

### Task 1 mutation ledger

Each mutant applied alone, probed with the Task 1 classifier gate, restored with `git checkout --` (no stash) and
compared with `cmp` against a `git show HEAD:<path>` copy.

- MUT-D04-i: the retry cell of the `The booth is not on the start screen to start a session` row changed from `no` to `yes`.
  Verbatim red: `THE RETRY-CHARGED COLUMN DISAGREES WITH THE LIVE CLASSIFIER:` then `The booth is not on the start screen to start a session says yes but the live classifier gives no` then `the column is derived from /not on the start screen/i read out of onAgentAck - if the code changed, the runbook is now wrong, and saying so is exactly what this gate is for`
  RESTORED_CMP_OK mirror-request/docs/OPS-RUNBOOK.md
- MUT-D04-ii: the `booth_busy_timeout` row deleted from the `stall_reason` table.
  Verbatim red: `THE stall_reason TABLE STILL CLAIMS A CLOSED VOCABULARY OF THREE: the failure path after repeated busy refusals writes a fourth value today, and an operator who trusts the closed set reads a real value as corrupt data`
  RESTORED_CMP_OK mirror-request/docs/OPS-RUNBOOK.md

## Task 2: runbook section 14, the vendor behaviour this whole section rests on

Task 2 content committed first (ad920e7), so each restore reads a real HEAD copy.

### The pin line, verbatim

The only line in the runbook carrying the S4 anchor prefix (slot S4 of `19-01-PLAN.md` `<marker_convention>`):

```
Pinned dslrBooth version: CHƯA ĐO (MEA-01)
```

Measured on the committed file: the token appears exactly once in `mirror-request/docs/OPS-RUNBOOK.md`, the prefix on exactly
one line, the file still has 14 `^## ` headings and no `####` heading. `13-MEASUREMENTS.md` line 20 still reads
`- Phiên bản dslrBooth: CHƯA ĐO` (read only, not edited), which is why the pin is the marker and not a version.

### Version citations and their release-notes attribution

Re-read from the network on 2026-10-11; each per-version page returned HTTP 200 at its own URL
(`https://dslrbooth.com/releases/lumabooth_windows/<version>/`, no redirect) and printed its own date. Re-attributed
versions come from plan 19-02's dated correction (`REFERENCE` section 7.4, "Đính chính 2026-10-11" item 4), and the
original attribution of the cancel-button sentence is not cited anywhere in section 14.

| Version | Date printed by the page | Sentence quoted in the runbook (each runbook line also says `release notes`) |
|---|---|---|
| v8.1.28 | May 26, 2026 | "Replaced the separate photo, print, and GIF thumbnails on the sharing screen with a single, polished Session Gallery button..." (truncated in the runbook with an ellipsis; the page continues "that opens a full preview of every item captured in the session") |
| v8.2.0 | June 9, 2026 | "The cancel button now appears during photo review even when a custom "Say Cheese" image is loaded, so guests can retake their photos." (inner double quotes became single quotes in the runbook cell) |
| v8.3.1 | August 12, 2026 | "Resolved an issue where the camera could no longer be triggered after pressing Cancel or Retake on the last photo of a session, affecting both DSLR cameras and webcams." |

The other facts in the subsection that rest on pages (triggers article lists ten trigger types and mentions neither
retake nor cancel; the API collection documents no retake or cancel command; Retake is documented only as a UI toggle)
were NOT re-read in this plan. They come from `REFERENCE` section 7.1, read 2026-10-02, and the runbook says so.

### Task 2 mutation ledger

- MUT-D03-i: the pin line value changed from the deferred marker to `8.4.0` (a well-formed, plausible, newest-release-shaped number).
  Verbatim red (the DOC-03 pin gate): `THE PINNED VERSION 8.4.0 IS NOT THE ONE 13-MEASUREMENTS.md RECORDS: a version in the runbook that is not in the measurement file is a guess by definition`
  RESTORED_CMP_OK mirror-request/docs/OPS-RUNBOOK.md
- MUT-D03-ii: the unmeasured hedge removed from the Retake OFF paragraph (the sentence "Nobody has run that configuration on a booth.", the sentence "What is not known is whether dslrBooth then stops emitting a new `session_start` ... that has not been measured." and the word "unmeasured" in its lead-in).
  The plan's own content gate (`DOC-03 CONTENT OK`) stayed GREEN on this mutant, because its admission pattern is tested against the whole subsection and `never run on a booth` (five-scenario gate) and `unmeasured` (the precondition paragraph) still match elsewhere. So the gate as written cannot red for the reason MUT-D03-ii names. See deviation 1 below.
  The paragraph-scoped supplementary gate (scratchpad `p04/auto3b.js`) reds: `THE RETAKE OFF PARAGRAPH CARRIES NO ADMISSION THAT THE CONFIGURATION IS UNMEASURED: another line of the subsection saying so does not excuse this one, because this is the paragraph a reader acts on`
  RESTORED_CMP_OK mirror-request/docs/OPS-RUNBOOK.md

After both restores the pin gate, the content gate and the supplementary gate were re-run green.

### Deviations found while running Task 2 gates

1. **[Rule 1 - Bug in a probe] The DOC-03 content gate cannot red on a missing Retake-OFF hedge.** Described above. Fix applied
   only to the verification, not the document: a supplementary paragraph-scoped probe was used to prove MUT-D03-ii. The
   plan's gate text was left as written.
2. **[Rule 1 - Bug in a probe] The DOC-03 pin gate reads the wrong line of `13-MEASUREMENTS.md`.** Its pattern
   `/Phiên bản dslrBooth[^\n]*/` matches the section HEADING on line 14 (`## MEA-01 — Phiên bản dslrBooth và trạng thái auto-update`)
   before the field line 20, and the heading never contains the marker, so the gate reports `THE PIN LINE IS STILL THE DEFERRED MARKER BUT 13-MEASUREMENTS.md NOW RECORDS A MEASURED VERSION` on a correct document.
   The gate was run with the pattern narrowed to `/Phiên bản dslrBooth:[^\n]*/` (which matches only line 20); the
   document was not edited to satisfy the original pattern. `19-05-PLAN.md` carries the same pattern twice and will hit the
   same wrong-line match when it runs; logged in `deferred-items.md` for whoever executes that plan.

## Deferred markers written by Phase 19

Derived on 2026-10-11 from `git ls-files` and a read of every tracked file for the literal token (not from the plans),
excluding the Phase 13 and Phase 19 directories. Count: 4 occurrences in 3 files.

| # | File:line | Anchor it satisfies | Slot |
|---|---|---|---|
| 1 | `DEPLOYMENT.md:505` | inside the `^## 9\. ` slice, with the `/api/cancel` floor statement inside the four-line window (two lines above through one below) | S1 |
| 2 | `DEPLOYMENT.md:618` | inside the `^## 12\. ` slice, on a checklist line (`[ ] ghi lại phiên bản dslrBooth (About), đang chạy: ...`) | S2 |
| 3 | `.planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md:244` | at or below the dated correction line, inside the appended block and not in the original record | S3 |
| 4 | `mirror-request/docs/OPS-RUNBOOK.md:2593` | on the single line carrying the prefix `Pinned dslrBooth version: ` | S4 |

Comparison with the closed slot set S1-S4 of `19-01-PLAN.md` `<marker_convention>`: exactly two occurrences in
`DEPLOYMENT.md` (one per anchor), exactly one in the v1.0 evidence file, exactly one in the runbook, no fifth file and
no extra occurrence inside a permitted file. Match in both directions. Plan 19-05 must derive its own list by the same
search and arrive at the same four lines; if it finds a fifth, a slot was written somewhere nobody expected.

After plan 19-05 runs, the expected count outside the Phase 13 and Phase 19 directories is exactly zero.

## Phase close: full gate and regression floor

Observed on 2026-10-11 from the repository root at HEAD 474d774 plus the uncommitted ROADMAP and REQUIREMENTS edits of this
task. Counts as printed.

| Command | Result | Observed | Recorded floor (19-01-MEASUREMENTS.md) | Direction |
|---|---|---|---|---|
| `npm --prefix mirror-request test` (run 1) | exit status not captured (output piped through `tail`); 1 test red | 115 files passed, 1 failed / 1366 tests passed, 1 failed | 116 files / 1367 tests | BELOW floor, one red |
| `npm --prefix mirror-request test` (run 2, immediately after) | exit 0 | 116 files / 1367 tests passed | 116 files / 1367 tests | unchanged |
| `npm --prefix mirror-request run typecheck` | exit 0 | no tsc errors | exit 0 | unchanged |
| `npm --prefix dslrbooth-agent test` | exit 0 | 23 files / 310 tests passed | 23 files / 310 tests | unchanged |
| `npm --prefix dslrbooth-agent run typecheck` | exit 0 | no tsc errors | exit 0 | unchanged |

Run 1 red: `test/notification-sweep-limit.test.ts:151`, `expect(elapsed).toBeLessThanOrEqual(12 * fetchTimeoutMs)`, a
wall-clock bound. Host load average at the start of run 1 was 1.43 (5 minute 2.68), and 5.54 at the start of run 2, so
the green run was the more loaded one. It is not one of the three time-sensitive tests UAT-PENDING B-4 names
(`cms-upload-boundary`, `queue-tick-write-transaction`, `notification-sweeper-restart`); it is the same kind of disk and
CPU contention noise, and a fourth member of that family. No threshold was changed and no file under `mirror-request/test`
or `mirror-request/src` was touched (see the no-product-change gate below). Both runs are recorded; the second is the
one that meets the floor.

No probe in this phase can distinguish "flaky under load" from "broken by this phase", other than this: the phase edited
documentation only, and the P9 gate below shows zero product files changed since the base.

## What Phase 19 did not close

- **DOC-01 and DOC-03 each close one half only.** The booth half of DOC-01 (the version actually running on the booth)
  and DOC-03's pin line are a MEA-01 measurement that nobody has taken: Phase 13 has never been executed and
  `13-MEASUREMENTS.md` still reads the deferred marker. Both stay unticked in `.planning/REQUIREMENTS.md`. The write-back
  is UAT row `A-14` in `.planning/UAT-PENDING-v1.1.md` and plan `19-05-PLAN.md`, which is committed and deliberately
  unexecuted. The ROADMAP row for Phase 19 reads 4/5 with a status that names both.
- **The pinned version in the runbook is a marker, not a measurement.** The line `Pinned dslrBooth version: ` in section 14
  holds the deferred marker. A reader must not conclude from the runbook that any dslrBooth version has been validated, or
  that the retake model has been validated on a booth at all: the five-scenario gate (`11-VALIDATION.md`, status draft)
  has never run on a booth.
- **The Retake OFF paragraph rests on an unmeasured assumption** (A4, medium risk): whether dslrBooth stops emitting a new
  `session_start` with the button off has not been measured and nobody has run that configuration on a booth. The paragraph
  says so and does not call the configuration usable.
- **The `web-slide` guard covers only the `npm start` path.** `node server.js` run directly is not intercepted, and the
  `web-slide` README and its template systemd unit still name it.
- **Phase 18's verification was already stale before this phase** (`18-UAT.md`, `18-VERIFICATION.md`) and is to be re-run
  once after Phase 19. This phase touched no file in its `covered_files` (the P11 gate below), so it did not make that
  worse, and it did not make it better.
- **Sections 2, 6 and 14 of the runbook carry behavioural claims stamped against one commit**, and later phases will
  invalidate named rows: Phase 15 (PHO-01 to PHO-06) changes the `event_photo`, `notification_record` and `pending_print`
  rows of section 2; Phase 16 (QUE-05 to QUE-09, BTH-03, BTH-04) changes the `queue_job` row, the `stall_reason` and
  the retry-charged column of section 6 and the busy-refusal count (held in memory today); Phase 20 (OBS-05) adds the
  runtime assertion that section 14 says does not exist yet. Backlog Phase 999.3 changes the walk-up row of section 6.
  The section 6 gate re-derives its retry column from the live code and will go red when a row changes.
- **Production-database numbers are one dated reading** (2026-10-11): four distinct error strings, 30 / 2 / 1 / 1. The
  runbook gives the SELECT instead of standing counts. `booth_busy_timeout` has never been written on this database.
- **The release-notes citations were re-read on 2026-10-11, the vendor documentation pages were not** (they are dated
  2026-10-02 in the runbook). The `RETAKE_GRACE_MS` figure in the Retake OFF paragraph is the shipped default, not a
  production reading.
- **Two probe defects were found and worked around, not fixed in the plans**: the DOC-03 pin gate reads the heading of
  `13-MEASUREMENTS.md` instead of the field, and the DOC-03 content gate cannot red on a missing Retake OFF hedge. Both
  are in `deferred-items.md`; the first also affects `19-05-PLAN.md`.
