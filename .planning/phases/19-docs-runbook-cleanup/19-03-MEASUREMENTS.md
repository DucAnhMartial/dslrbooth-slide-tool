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
