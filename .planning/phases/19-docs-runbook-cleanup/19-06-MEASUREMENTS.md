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

<!-- gsd:write-continue -->
