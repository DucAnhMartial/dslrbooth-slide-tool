# 19-03 Measurements ledger

Evidence file for plan 19-03 (DOC-02 runbook section 2 rewrite, plus the four shipped-code drift corrections in
sections 3, 8 and 10). It is the evidence, not the subject: no mutation is ever applied to this file.

PHASE 19 BASE: c424cc1 (read from 19-01-MEASUREMENTS.md, the single sha every gate in this plan measures against)

## Production database copy (Task 1)

Every count and the retention dry run went through a copy of the production file. The live files under
`mirror-request/data/` were only read by `cp`, never opened by any process of this plan. Live file state before and
after (unchanged): `extension-service.sqlite` 196608 bytes, mtime 2026-10-04 08:08:54; `-wal` 0 bytes; sha256 of the
copy equals sha256 of the live file (first 16 hex `fce309bbe19f5a72`), so the copy was faithful.

The copy was opened only with `better-sqlite3` `{readonly:true}`, with `/usr/local/bin` first on PATH (node v24.15.0).
No INSERT, UPDATE or DELETE was issued against any database.

DB COPY: /tmp/claude-1000/-opt-mirror-request-dslrobooth/1f74bafa-1c4b-436c-82ba-248b56297377/scratchpad/dbcopy/extension-service.sqlite
DB COPY: /tmp/claude-1000/-opt-mirror-request-dslrobooth/1f74bafa-1c4b-436c-82ba-248b56297377/scratchpad/dbcopy/extension-service.sqlite-wal
DB COPY: /tmp/claude-1000/-opt-mirror-request-dslrobooth/1f74bafa-1c4b-436c-82ba-248b56297377/scratchpad/dbcopy/extension-service.sqlite-shm

(The `-shm` sibling was created by the read-only open, not copied; it is listed because it is a sibling of the copy.)

Table list found in the copy (13 tables; `schema_version` absent, matching the 2026-10-04 observation that the first
start after deploy runs the migrations): `active_event`, `agent_config`, `agent_event_replay`, `booth_state`,
`db_poll_cursor`, `event`, `event_photo`, `notification_record`, `pending_print`, `processed_id`, `queue_job`,
`registration`, `webhook_replay`.

Rows and bytes per table (aggregates only, the exact output of the command now in runbook section 2), measured on
2026-10-11: `registration` 225 / 28672, `queue_job` 220 / 20480, `processed_id` 224 / 12288, `pending_print` 49 / 12288,
`event_photo` 23 / 12288, `notification_record` 11 / 4096, `agent_event_replay` 0 / 4096, `webhook_replay` 0 / 4096,
`db_poll_cursor` 2 / 4096, `active_event`, `agent_config`, `booth_state`, `event` 1 / 4096 each.

Off-table sizes, `du -sk` on 2026-10-11: backup directory 9420 KiB (48 `.sqlite` copies plus manifests), `data/backups`
1432 KiB, `logs` 1104 KiB.

## Retention dry run (Task 1)

RETENTION_DRY_RUN proof. The script was pointed at the COPY through `RETENTION_DB_PATH`, in its default dry-run mode,
with `RETENTION_DAYS=30`, from `mirror-request/` as `npm run db:retention`. Output verbatim:

```
RETENTION_TARGET db=<scratchpad>/dbcopy/extension-service.sqlite mode=dry-run
RETENTION_CUTOFF days=30 epoch_ms=<redacted> iso=2026-09-11T12:09:45.183Z
RETENTION_CANDIDATES registrations=225 orphan_jobs=0
RETENTION_DRY_RUN nothing was deleted; set RETENTION_APPLY=yes-delete to delete
RETENTION_OK
```

Second run on the same copy with `RETENTION_APPLY=true` (not the exact literal): still `mode=dry-run`, identical
`RETENTION_CANDIDATES` line and `RETENTION_DRY_RUN` line. That is the "anything else stays a dry run" claim in section 2,
observed rather than read. A real delete (`yes-delete`) was never run anywhere. `git status --porcelain` after the
runs: only `.planning/state.json` and `.planning/milestone.lock`, which were already dirty before this plan started.

All 225 registrations in the copy are older than 30 days (the file was last written 2026-10-04 and the oldest rows
date from August), which is why the candidate count equals the table count. That figure is not written into the runbook.

## Copy deletion (Task 1)

The counts and the dry-run output above were recorded first, then the copy was removed. `registration.raw_payload` holds
guest contact details, so the copy is a second store of guest PII.

DB COPY DELETED: /tmp/claude-1000/-opt-mirror-request-dslrobooth/1f74bafa-1c4b-436c-82ba-248b56297377/scratchpad/dbcopy/extension-service.sqlite
DB COPY DELETED: /tmp/claude-1000/-opt-mirror-request-dslrobooth/1f74bafa-1c4b-436c-82ba-248b56297377/scratchpad/dbcopy/extension-service.sqlite-wal
DB COPY DELETED: /tmp/claude-1000/-opt-mirror-request-dslrobooth/1f74bafa-1c4b-436c-82ba-248b56297377/scratchpad/dbcopy/extension-service.sqlite-shm

Existence check after deletion: all three paths report absent, and the `dbcopy` directory itself was removed.

## DOC-02 mutation ledger (Task 1)

Task 1 content committed first (4dae3aa), so each restore reads a real HEAD copy. Each document mutant was applied
alone, probed, restored with `git checkout --` (no stash) and compared with `cmp` against a `git show HEAD:<path>` copy.
Each red below is the mutant's own reason, not an unreadable-file red.

- MUT-D02-i: the `agent_event_replay` table row deleted from section 2.
  Verbatim red (coverage gate): `GROWING TABLES WITH NO ROW IN SECTION 2: agent_event_replay - a table that grows and is not in the table is invisible to the operator who has to free disk during an event`
  RESTORED_CMP_OK mirror-request/docs/OPS-RUNBOOK.md
- MUT-D02-ii: every backticked `REPLAY_RETENTION_MS` in the runbook changed to the near-miss `REPLAY_RETENTION_MSEC` (2 lines).
  Verbatim red (citation gate): `SECTION 2 CITES IDENTIFIERS THAT DO NOT EXIST IN THE CODE IT CLAIMS TO DESCRIBE: REPLAY_RETENTION_MSEC - an invented constant reads exactly like a real one, and this is the gate that tells them apart`
  RESTORED_CMP_OK mirror-request/docs/OPS-RUNBOOK.md
- MUT-D02-iii: the retention-denial sentence ("There is no built-in retention job, TTL, or cleanup tooling in this service as of Phase 1.") put back at the top of the table paragraph.
  Verbatim red (coverage gate): `SECTION 2 STILL DENIES THAT RETENTION TOOLING EXISTS: two scripts ship today with npm script names, and that sentence is what sent three later phases looking for tooling that was already there`
  RESTORED_CMP_OK mirror-request/docs/OPS-RUNBOOK.md
- MUT-D02-iv: a SCRATCHPAD COPY of `mirror-request/src/agent/agentServer.ts` with `REPLAY_RETENTION_MS` changed from `48 * 60 * 60 * 1000` to `24 * 60 * 60 * 1000` (a one-line `diff` against the real file showed only that line). copy-only, no restore needed: the real file was never edited, `git status` and `git diff --stat -- mirror-request/src` stayed empty throughout, and the copy was deleted afterwards (its directory no longer exists).
  Control run, override set WITHOUT the acknowledgement: gate exits `UNOBSERVABLE: GSD_AGENTSERVER_SRC is set to <scratchpad>/agcopy/agentServer.ts but GSD_AGENTSERVER_SRC_MUTATION is not MUT-D02-iv, so this run cannot be told apart from a leftover override ...` (rc 1, refuses to guess).
  Mutation run, override plus `GSD_AGENTSERVER_SRC_MUTATION=MUT-D02-iv`, verbatim red (first part): `THE agent_event_replay WINDOW IS NOT BOUND TO ITS OWN ROW IN SECTION 2: <scratchpad>/agcopy/agentServer.ts evaluates REPLAY_RETENTION_MS to 24 hours, and the agent_event_replay ROW does not bind 24 hours to the word hour inside one of its own cells.`
  Both variables were then unset in the same shell and the gate re-run against the real source. Its stdout, pasted as proof the green run read product code:

```
DERIVATION SOURCE: mirror-request/src/agent/agentServer.ts (GSD_AGENTSERVER_SRC UNSET - REAL SOURCE)
DOC-02 DERIVATION OK: window 48h and cadence 60min both evaluated from mirror-request/src/agent/agentServer.ts and matched inside the agent_event_replay row, 9 delete statements over 8 tables, all 8 growing rows cite an identifier, pending_print age claim agrees with its predicate
```

After the three document restores, the coverage gate, the derivation gate and the citation gate were all re-run green
(`DOC-02 COVERAGE OK: 14 tables in code`, `DOC-02 DERIVATION OK`, `DOC-02 CITATIONS OK: all 26 cited identifiers resolve`).
The code yields 9 `DELETE FROM` statements over 8 tables; the section states "nine delete paths over eight tables", which
the derivation gate compares with the parsed count.

## As-of stamp and Phase 15/16 ledger (Task 2)

As-of sha: `7c674fb` (the HEAD commit when the stamp was written; `git cat-file -e 7c674fb^{commit}` resolves, and nothing
under `mirror-request/src` differs from the phase base `c424cc1`, so the stamp describes that code).

Absence grep for the local photo asset store, from the repository root:
`git grep -l -E "data/photos|photosDir|localPhotoPath" -- mirror-request/src` printed nothing and exited 1 (the real
no-match answer, not a failure). Behaviour marked `NOT SHIPPED` in the section was grep-confirmed absent from
`mirror-request/src` by plain `grep -rn -e <token> src` in `mirror-request/`:

| Token | Behaviour | Result |
|---|---|---|
| `stale_queue_expiry` | QUE-05 stale `queued` job expiry | no match |
| `nak_count` | BTH-04 persisted rejection count | no match (not marked in a row, named in the hand-off only) |
| `queueDepth`, `queue_depth` | QUE-08 queue-depth warning | no match (named in the hand-off only) |
| `data/photos`, `photosDir`, `localPhotoPath` | PHO-03 local photo copy | no match |

Not marked `NOT SHIPPED` on purpose: PHO-01 (late-upload attribution). `compositeStem` exists in `queueService.ts` (a
private helper used by the retake guard), so its absence cannot be claimed; the hand-off states the requirement text and
does not mark a row.

Requirement ids the ledger names: PHO-01, PHO-03, PHO-05 and the range PHO-01 to PHO-06 (Phase 15); QUE-05, QUE-06,
QUE-08 and the range QUE-05 to QUE-09 (Phase 16); BTH-03 and BTH-04 (Phase 16). All of them exist in
`.planning/REQUIREMENTS.md` (PHO-01..06 and QUE-05..09, BTH-03..04 are all `[ ]` pending, mapped to Phases 15 and 16 in the
traceability table). The ledger also points at item B-3 of `.planning/UAT-PENDING-v1.1.md` for the `pending_print`
hand-off instead of restating it.

Structure after Task 2: 14 top-level sections, no `####` heading, and section 12 is byte-identical to the 19-01 commit
`d261e68` (md5 of the `## 12.` to `## 13.` slice equal).

## Drift sweep: values read from config.ts (Task 3)

Read from `mirror-request/src/config.ts` at the as-of sha, not from this plan or from any document:

| Value | config.ts line | Read as |
|---|---|---|
| `NOTIFY_MAX_RETRIES` | 250 | `toNum('NOTIFY_MAX_RETRIES', 6)`, default 6 |
| `NOTIFY_RETRY_BASE_DELAY_MS` | 251 | `toNum('NOTIFY_RETRY_BASE_DELAY_MS', 5000)`, default 5000 ms |
| `NOTIFY_FETCH_TIMEOUT_MS` | 252 | `toNum('NOTIFY_FETCH_TIMEOUT_MS', 10_000)`, default 10 s |
| `ALERT_WEBHOOK_URL` | 302 | `get('ALERT_WEBHOOK_URL') ?? ''`, empty-string default, no fallback (comment lines 296-301 say so) |

Computed: shipped total = default + 1 = 7 delivery attempts. Back-off from `notificationService.ts` line 201
(`dueAt = now + baseDelayMs * 2 ** (nextAttempt - 1)`, applied while `nextAttempt < 1 + maxRetries`): gaps after attempts 1 to 6
are 5, 10, 20, 40, 80, 160 seconds, sum 315 seconds (5 minutes 15 seconds), attempt 7 goes terminal. The resend door lives in
`src/cms/cmsNotificationRoutes.ts` (GET `/cms/notifications`, GET `/cms/notifications/resend`, POST
`/cms/api/notifications/resend`, mounted under `/cms` behind `requireSession()` and the CMS IP gate); the store call is
`requeueFailedNotification()` (status to `retrying`, `attempts = 0`, only for a `failed` row with a stored photo link).

## Drift mutation ledger (Task 3)

Task 3 content committed first (a66fa11), so the restore reads a real HEAD copy.

- MUT-DRIFT-i: the section 3 `NOTIFY_MAX_RETRIES` row's `Default` cell put back from `6` to the Phase 4 value `2` (prose in the row untouched).
  Verbatim red: `THE SECTION 3 Default CELL READS "2" BUT config.ts GIVES 6: this is a cell-equality test on purpose - section 3 points at section 8 for this number, and a correct sentence beside a stale cell is still a stale default in the column an operator scans`
  RESTORED_CMP_OK mirror-request/docs/OPS-RUNBOOK.md

After the restore the drift gate was re-run and was green: `DRIFT SWEEP OK: retry budget states 6 retries and 7 attempts with base 5000ms ...`.

First drift-gate run, before the surviving Phase 4 sentence was re-wrapped, reddened for the intended reason (`A PHASE 4 RETRY NUMBER IS STILL
WRITTEN WITHOUT NAMING WHAT SUPERSEDED IT, AT LINE(S) 1212`): a wrapped line carried the Phase 4 default without the words
Phase 17. It was fixed in the document (the line now names Phase 17), not in the gate.

## Deviations noted for the SUMMARY

- The Task 2 structure gate looked for `retired.js` within 4000 characters of the section 12 heading; the plan-19-01 paragraph
  sits about 91 lines (more than 4000 characters) below it, so the gate reddened on an intact section. Section 12 was verified
  byte-identical to the 19-01 commit (`d261e68`, md5 of the `## 12.` to `## 13.` slice equal) and the gate was run with the window
  widened to the end of section 12.
- Section 10 line "dispatches exactly one alert through `NOTIFY_WEBHOOK_URL`" in the view-probe bullet repeated the same stale
  claim as the accepted-risk paragraph and was corrected with it.
- Left alone on purpose: the comment block in `notificationService.ts` (lines 176-191) still says "shipped default maxRetries=2";
  that is product code and this is a documentation phase (P9).
