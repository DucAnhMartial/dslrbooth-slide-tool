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

<!-- gsd:write-continue -->
