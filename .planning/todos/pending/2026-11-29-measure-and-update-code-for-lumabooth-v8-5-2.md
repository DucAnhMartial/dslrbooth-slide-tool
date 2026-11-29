---
created: 2026-11-29T16:02:59.371Z
title: Measure and update code for Lumabooth v8.5.2
area: general
severity: major
files:
  - .planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md
  - .planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md
  - mirror-request/docs/OPS-RUNBOOK.md:2594-2605
  - dslrbooth-agent/src/dslrbooth/client.ts:38-86
  - dslrbooth-agent/src/commands.ts:152
  - dslrbooth-agent/src/triggers/server.ts
  - mirror-request/src/agent/agentConfigContract.ts:92-98
  - mirror-request/src/queue/queueService.ts:584-634
  - mirror-request/src/display/imageUrlResolver.ts
---

## Problem

The code was measured against dslrBooth on 2026-08-12/18 (booth then ran ≤ v8.3.1, inferred from release dates; the running version was never recorded — MEA-01 open). The latest Lumabooth Windows release is v8.5.2 (2026-11-25). Release notes v8.3.1 → v8.5.2 change no API, port, password or trigger name, and the official Triggers page and Local API Postman collection still match the code. But v8.5.0 rewrote the Sharing screen and the upload path, and these undocumented behaviour changes could break assumptions:

- "Uploads skip files that are already online": `file_upload` may not fire, or fire with an old URL (param2 is our photo link).
- Sharing screen rewritten, Retake/Done buttons changed: the event order and "retake = session_end then a new session_start inside RETAKE_GRACE_MS" may differ.
- "Photo and video emails now wait briefly for the online link": upload timing vs `sharing_screen`/`session_end`.
- Guest emails go through the fotoShare email service; changing the fotoShare password logs the app out (no upload → no `file_upload`).
- Start-screen video auto-enables Virtual Attendant: may affect the "not on the start screen" condition of `/api/start`.
- Opportunity: `/api/cancel` works since v8.3.0 (an operator cancel door).

The user wants the code updated to the new version; this must be done from measured behaviour, not guesses. If a booth already auto-updated to 8.5.x, retake/upload logic is running on an unmeasured version.

## Solution

1. On a Windows machine with Lumabooth 8.5.2 (a webcam is enough), point triggers at the Agent and log them; record the version and turn auto-update off.
2. Run 8 scenarios and record the real event sequences: normal print session; retake on the Sharing screen; retake/cancel on the last shot (v8.3.1 fix); `file_upload` param2 shape (fotoshare `/i/…`, og:image present, host in PHOTO_URL_ALLOWED_HOSTS); re-shooting an identical frame (upload skip); `/api/start` error string when not on the start screen, incl. start-screen video/Virtual Attendant; guest walks away without printing (grace releases the booth); try `/api/cancel`.
3. Diff against 07-EVIDENCE-dslrbooth-triggers; each difference becomes a failing test, then fix both `dslrbooth-agent` (TypeScript) and `dslrbooth-agent-rs` (Rust rewrite, if merged).
4. Record v8.5.2 as the pinned version in OPS-RUNBOOK "Pinned dslrBooth version"; document disabling auto-update on booths. Upgrade booths only after the checklist passes (if on 8.5.0, go to ≥ 8.5.1).

Source: research 2026-11-29 against https://dslrbooth.com/releases/lumabooth_windows/ (v8.3.0–v8.5.2 pages), https://support.lumasoft.co/en/articles/12831651-triggers-webhooks-and-api, https://documenter.gw.postman.com/api/collections/5516194/UVRBnmJ5.
