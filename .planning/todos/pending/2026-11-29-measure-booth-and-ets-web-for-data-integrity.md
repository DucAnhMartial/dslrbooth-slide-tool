---
created: 2026-11-29T17:30:00.000Z
title: Measure booth and ets_web facts the data-integrity fixes depend on
area: general
severity: major
files:
  - .planning/DATA-INTEGRITY-REMEDIATION-2026-11-29.md
  - .planning/AUDIT-2026-11-29-data-integrity.md
  - mirror-request/src/queue/queueService.ts
  - mirror-request/docs/migrations/06-registrations-view.sql
---

## Problem

Several data-integrity holes can only be closed or sized with facts from the real booth and the real `ets_web` DB. Without them: X2 (guest B gets guest A's photo) stays open when `file_upload` carries no `\Prints\` path; X7 (guests of another event enter this queue) cannot be closed because the VIEW has no event scope; S3 (late-valid tickets skipped) and S4 (triggers lost while the Agent is down) cannot be sized.

## Solution

On a booth (Lumabooth, Agent logging `Trigger received: <type> [keys]`):
- MEA-02: does `file_upload` carry `param1` (file path)? → decides PHO-01 (stem lookup) vs PHO-02 ("unknown owner" slot for operator review). Đọc thẳng từ log server: mỗi dòng `file_upload` giờ có `prints_path=yes stem=…` hoặc `prints_path=no` (audit N5).
- Stop the Agent 30 s mid-session: does dslrBooth retry failed trigger URLs?
- Is the upload queue FIFO? File/folder naming in `Prints`; does the fotoshare og:image URL contain the file stem?

On `ets_web` (needs the DB owner):
- Which table/column holds the event key → add `event_id` to the `photobooth.registrations` VIEW (DDL in the photobooth schema only, never writes ets_web) and gate dispatch by it (closes X7).
- Can a ticket/order become `valid`/`completed` after check-in? Offline check-ins? Is `created_at` server time or scanner time?
- `SHOW GRANTS` of the read account.

Then: implement PHO-01 or PHO-02, the VIEW event scope, and size S3/S4 in the remediation plan.
