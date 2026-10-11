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

<!-- gsd:write-continue -->
