# 19-06 Measurements ledger

Evidence file for plan 19-06 (gap closure: CR-01, WR-01, WR-02 in `DEPLOYMENT.md`).
It is the evidence, not the subject: no mutation is ever applied to this file.

PHASE 19 BASE: c424cc1

Copied from `19-01-MEASUREMENTS.md` line 6. Every scope gate in this plan measures against it.

GAP SOURCE: `.planning/phases/19-docs-runbook-cleanup/19-VERIFICATION.md` (status `gaps_found`, one gap in `gaps:`).

REVIEW SOURCE: `.planning/phases/19-docs-runbook-cleanup/19-REVIEW.md` (CR-01, WR-01, WR-02).

Plan started 2026-10-12T01:53:41Z on branch `main`, `HEAD` = `793d6b4`.

## Task 1 - CR-01 (delivery webhook)

PRE-FIX RED (CR-01): gate run on the unmodified `DEPLOYMENT.md`, exit 1, stderr verbatim:

```
DEPLOYMENT STILL INSTRUCTS AN EMPTY DELIVERY WEBHOOK:
201: Đặt `NOTIFY_WEBHOOK_URL=` (trống) — `web-slide` đã ngưng.
an operator following that line ships a booth whose photos reach nobody
```

This is the red direction of the gate, measured without any mutation, so it stands in for a
mutation rather than adding to the count.

POST-FIX GREEN (CR-01): same gate after the fix, exit 0, stdout verbatim:

```
CR-01 GATE OK: no empty-assignment instruction, every mention consequence-bearing, section 3 states the two-channel rule, the checklist names both keys, slots S1 and S2 intact
```

Disposition gate after flipping the `CR-01` row (front-matter and table together):

```
DISPOSITION OK: CR-01 is fixed, front-matter and table agree on all 7 findings, open counter is 6
```

Source grounding for the consequence sentences (read at gate time, not copied from `19-REVIEW.md`):

- "no guest receives a photo": `mirror-request/src/notifications/notificationService.ts` `sendPhotoLink`,
  the `if (!this.webhookUrl)` branch logs a warning and `return`s before `this.store.enqueueNotification`,
  so no notification row is ever created.
- "`/health` reads `degraded`": `mirror-request/src/ops/healthRoute.ts` pushes a `warnings` entry in the
  `if (!deps.config.NOTIFY_WEBHOOK_URL)` branch and in the `if (!deps.config.ALERT_WEBHOOK_URL)` branch,
  both above the `return`, and the return computes `status: warnings.length === 0 ? 'ok' : 'degraded'`.
- "no fallback": `notificationService.ts` reads `config.NOTIFY_WEBHOOK_URL` only;
  `mirror-request/src/ops/viewHealthProbe.ts` reads `config.ALERT_WEBHOOK_URL` only.

MUT-CR01-i: content committed first (`ace8b03`), reference copy saved from `git show HEAD:DEPLOYMENT.md`.
One mutation, one file: the consequence sentence of the §3 webhook paragraph was deleted (from
`Để khoá giao ảnh rỗng thì` up to but not including `Vì vậy hãy đặt cả hai thành receiver thật.`,
3 lines removed), leaving the topic line and the action sentence. Gate exit 1, stderr verbatim:

```
A MENTION OF THE DELIVERY WEBHOOK CARRIES NO CONSEQUENCE IN ITS THREE-LINE WINDOW:
203: Hai khoá webhook, `NOTIFY_WEBHOOK_URL` (giao ảnh cho khách) và `ALERT_WEBHOOK_URL`
```

Restored with `git checkout -- DEPLOYMENT.md`, then `cmp DEPLOYMENT.md <HEAD copy>`:

RESTORED_CMP_OK

Gate re-run after the restore is green again (`CR-01 GATE OK: ...`).

Layout note, recorded because it decides whether this mutation can red at all. The gate's window
only looks FORWARD (a mention plus the two lines after it) and counts the bare phrase
`kênh giao ảnh` as a consequence token. A first draft of the §3 paragraph put the consequence
first and then wrote the action sentence as `đặt NOTIFY_WEBHOOK_URL thành receiver của kênh giao
ảnh thật`: that draft passed the gate, but deleting its consequence sentence left the gate green
because the action sentence carried the phrase `kênh giao ảnh` by itself. The paragraph was
therefore rewritten (commit amended before the mutation) so that the only mention of the key sits in
a topic line whose window is satisfied by the consequence sentence alone, and the action sentence
names no key. Reading order is topic, consequence, then action, which keeps the consequence ahead of
the instruction.

## Task 2 - WR-02 (key classification)

KEY CLASSIFICATION: derived from `mirror-request/src/config.ts` at blob `a24b33693bc6dfa72fc6848b25b0662593d9fac7`
(`git rev-parse HEAD:mirror-request/src/config.ts`), comment lines filtered, by the same regexes the gate uses:

- `required()` set, 4 keys with their placeholder strings: `AGENT_WS_TOKEN`=`replace-with-agent-token`,
  `DB_PASSWORD`=`replace-with-readonly-password`, `CMS_USERNAME`=`replace-with-cms-username`,
  `CMS_PASSWORD_HASH`=`replace-with-cms-password-hash`. Not gated by environment: red in `development` too.
- `isProduction && ... errors.push` set, 4 keys: `WEBHOOK_HMAC_SECRET`, `PROXY_IP_WHITELIST`,
  `DISPLAY_IP_WHITELIST`, `CMS_IP_WHITELIST`. Unchanged `### Bốn khoá bắt buộc` table.
- Remaining keys filed under no-fail-fast after the clean-up: `DB_HOST` `DB_PORT` `DB_NAME` `DB_USER`
  `SMTP_HOST` `SMTP_PORT` `SMTP_SECURE` `SMTP_USER` `SMTP_PASS` `EMAIL_FROM` `TWILIO_ACCOUNT_SID`
  `TWILIO_AUTH_TOKEN` `TWILIO_FROM_NUMBER` `LOCAL_STORE_PATH` `RETAKE_GRACE_MS` `NOTIFY_WEBHOOK_URL`
  `ALERT_WEBHOOK_URL`. `BACKUP_KEEP_COUNT` also `errors.push`es but only when a present value is invalid,
  so it is in neither fail-fast set and was left out of every table.

Scope versus the review: `19-REVIEW.md` WR-02 named two keys (the CMS pair). The code puts four keys in
the `required()` set, so the fix moved four: the `Agent` row, the `CMS` row and `DB_PASSWORD` out of the
`MySQL` row. The `xem §6` pointer of the old CMS row moved with its keys into the new subsection.

Gate, first run on the fixed file, exit 0:

```
CLASSIFICATION GATE OK: 4 required() keys named with placeholders in the every-environment subsection and absent from the no-fail-fast table, both webhook keys present in it, 4 production-guarded keys still tabled
```

MUT-WR02-i: content committed first (`7725870`), reference copy from `git show HEAD:DEPLOYMENT.md`.
One mutation, one file: a row `| CMS | `CMS_USERNAME` |` was added back into the no-fail-fast table
(1 line inserted). Gate exit 1, stderr verbatim:

```
THE NO-FAIL-FAST TABLE STILL LISTS 1 KEY(S) THAT config.ts PASSES TO required(): CMS_USERNAME
required() throws in EVERY environment, not only production, so an operator who reads this table and leaves one of these unset gets a service that refuses to start and a pm2 crash-loop, which is the exact scenario section 3 tells them to avoid
```

Restored with `git checkout -- DEPLOYMENT.md`, then `cmp DEPLOYMENT.md <HEAD copy>`:

RESTORED_CMP_OK

Gate re-run after the restore is green again (`CLASSIFICATION GATE OK: 4 ...`).

The `<human-check>` of Task 2 (read the new subsection as someone building a first `.env`) is
judgment, not automatable; it is left to the end-of-phase human verification pass.

## Task 3 - WR-01 (test and lint numbers)

Host load was high during this task (load average 12 to 16 from other projects on the same machine:
an eslint run under `/opt/ai-search-worktrees`, a pytest run under `/opt/web-ticket`). Three full runs
of `npm --prefix mirror-request test` were red on one and the same timing-sensitive test (a fourth
invocation, with a vitest worker flag that this vitest 2.1.9 rejects, never ran any test and is not
counted), and the next full run was green. Nothing under `mirror-request/test` or `mirror-request/src` was touched by this plan.

Red runs, each with exactly one failure and nothing else:

```
FAIL  test/notification-sweep-limit.test.ts > NOT-04 — LIMIT in the SQL, and an order that puts the booth guest first > test 3: one sweep against a hung receiver costs `sweepLimit` requests, not one per due row
AssertionError: expected 4 to be 5 // Object.is equality
Test Files  1 failed | 115 passed (116)
     Tests  1 failed | 1366 passed (1367)
```

That test sends five sequential 60 ms-timeout requests to a receiver that never answers and asserts
all five arrived; under CPU contention the fifth falls outside its window. It passed on one of two
isolated runs while the host was loaded, and `19-VALIDATION.md` records this suite as red sporadically
under host load. The figures written into the document come from the green run only.

Green run of `npm --prefix mirror-request test`, started 02:06:47, summary lines verbatim:

```
 Test Files  116 passed (116)
      Tests  1367 passed (1367)
```

`npm --prefix mirror-request run lint`, exit 0, summary line verbatim:

```
✖ 21 problems (0 errors, 21 warnings)
```

MEASURED 2026-10-12: TEST FILES=116 TESTS=1367 LINT ERRORS=0 LINT WARNINGS=21

Nothing above was taken from the plan, `19-REVIEW.md`, `19-VALIDATION.md` or an older commit. The
document's previous figures (82 file / 967 test, 87/87 file / 1041/1041 test, 12 lint warnings) are
three different answers to one question, which is what WR-01 reported.

<!-- gsd:write-continue -->
