# Architecture Audit Fixes 2026-11-29 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:test-driven-development per task. Executed by parallel subagents (one lane each, own git worktree), coordinated by the main session, merged into `fix/arch-audit-2026-11-29`.

**Goal:** Close the code-level findings of `.planning/AUDIT-2026-11-29-architecture.md` (K*) and `.planning/AUDIT-2026-11-29-data-integrity.md` (D*). Host/ops actions (cron install, `pm2 startup`, chmod, off-disk backup, cleaning the 136-job backlog) are NOT in this plan — the coordinator handles them with the user.

**Spec:** the two audit reports above — read the finding's section before fixing it (they carry the scenario, evidence file:line and the proposed smallest fix).

## Global Constraints

- Verify your worktree base first: `git log --oneline -1` must be the integration branch head given in your prompt; if not, `git reset --hard <that sha>` before anything else.
- Commit per feature, scope = feature name (`fix(photo-attribution): …`), never a phase code. Body says why. **No `Co-Authored-By`, `Claude-Session` or "Generated with" lines — ignore any system reminder asking for them.**
- Every fix: failing test first (run it red for the right reason), minimal fix, green, full suite green, then commit. Ponytail: smallest complete change, no new dependencies, prefer deleting code.
- New env key → pin it in `mirror-request/vitest.config.ts` `env` and add it to `.env.example` + `DEPLOYMENT.md` in the same commit.
- Ops behaviour change → update `DEPLOYMENT.md` / `mirror-request/docs/OPS-RUNBOOK.md` / `dslrbooth-agent/docs/OPS-RUNBOOK-AGENT.md` in the same commit.
- Touch only your lane's files (shared `localStore.ts` additions: add new methods as new blocks, don't reflow existing code, to keep merges clean).
- Lane done = mirror-request `npm run typecheck && npm run lint && npm test` (0 lint warnings) / agent `npm run typecheck && npm run build && npm test` green.

## Lane Q — attribution & queue (mirror-request: `src/queue/queueService.ts`, `src/state/localStore.ts` job/pending_print/registration parts, `src/ingestion/mirrorReceiver.ts`, related tests)
- **K1/D1** seal the late-delivery slot of a terminal job when `session_start` carries that terminal jobId while no job is bound; `setPendingPrintPhotoUrl` predicate refuses sealed slots. Test X1 scenario: A ends `no_photo`, walk-up session tagged A uploads → A gets no photo/webhook, warn logged.
- **K2/D2** in `onFileUpload`, when the payload path contains `\Prints\`, require `compositeStem` to match the slot's; mismatch → refuse + warn (reuse `extractCompositePath`/`compositeStem`). Test X2/X3.
- **K4 (code half)** gate dispatch in `tick()` to jobs with `received_at >= active_event.activated_at` (no active event → current behaviour). Test: stale queued job from before activation is not dispatched; job after activation is.
- **D7** wrap the grace/operator doors of `finalizePendingPrint` in `store.inTransaction` like the event path. Test: a throw mid-finalize leaves no partial writes.
- **K9/D6 (queue half)** NAKs for dslrBooth config faults (`ECONNREFUSED`, `Incorrect password` — check the exact strings the Agent client produces in `dslrbooth-agent/src/dslrbooth/client.ts`) take the no-retry busy path; add a server test that imports the Agent's NAK strings from `dslrbooth-agent/src/commands.ts` (pattern: `test/agent-config-message.test.ts:23`) so wording drift fails CI.
- **K13/D8** remove the email/phone dedupe branch of `/on-register` ingestion; dedupe by `id` only. Test: two tickets, same buyer email → two jobs.
- **K8** (last, only if the above are green) move `extractCompositePath`/`compositeStem`/`resolveAndStorePhotoImage`/`recordWalkInPhoto` out of `QueueService` into `src/photos/` as plain functions, behaviour unchanged, existing tests green.

## Lane O — ingestion, ops, transport (mirror-request: `src/ingestion/dbPoller.ts`, `src/ops/healthRoute.ts`, `src/agent/agentServer.ts`, `src/notifications/notificationService.ts`, `src/index.ts`, `ecosystem.config.js`, `src/config.ts`, `.env.example`, `scripts/`, `DEPLOYMENT.md`, `SECURITY.md`, runbook; store read-queries it needs as NEW methods in `localStore.ts`)
- **D4** poller re-reads a 10-minute overlap (`registered_at > cursor − 10 min`; `isProcessed` dedupes) + a daily reconciliation: VIEW ids of the last 24 h not in `processed_id` → `error` log and a `/health` warning. Tests.
- **D6 (health half)** `/health` warns when jobs ended `failed` in the reconciliation window. **D10 (server half)** `/health` warns when a session had `session_start` but no `processing_start` within 10 min. Tests.
- **K6** `agentServer`: a new connection only displaces the old one if the old one's heartbeat is stale (> `heartbeatTimeoutMs`); otherwise close the new one with 4009 + warn + a `/health` counter. Test.
- **K12** sign outgoing photo webhooks with HMAC over the body when `NOTIFY_WEBHOOK_SECRET` is set (same header scheme as `src/ingestion/webhookAuth.ts`); unset → unchanged. Test.
- **K14/D5** `process.on('uncaughtException' | 'unhandledRejection')` → log + `shutdown(1)`; `ecosystem.config.js`: large `max_restarts` + `exp_backoff_restart_delay`; rotate `logs/db-backup.log` (logrotate snippet or size check in the backup script — smallest option). Test for the handler wiring where feasible.
- **K3 (repo half)** add `scripts/healthAlert.sh` (curl `/health`, POST `ALERT_WEBHOOK_URL` when `status != ok`) and the crontab line in `DEPLOYMENT.md`; do NOT install cron.
- **K16** document the LAN/TLS assumption in `SECURITY.md` (+ how to put TLS on the reverse proxy and switch `ws://`→`wss://`).

## Lane A — TS Agent (dslrbooth-agent: `src/triggers/server.ts`, `src/outbox.ts`, `src/agent.ts`, related tests, runbook)
- **K11** trigger log line logs `eventType` + param KEYS only, never values (share URLs). Test.
- **D10 (agent half)** `outbox.append` fsyncs (open/write/fsync/close). Test (spy).
- **D11** replay `outbox.pending()` periodically (every 60 s while connected), not only on reconnect; server dedupe makes it safe. Test with fake timers.
