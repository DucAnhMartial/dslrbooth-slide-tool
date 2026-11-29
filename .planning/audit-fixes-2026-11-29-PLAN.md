# Audit Fixes 2026-11-29 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:test-driven-development per task. Executed by 5 parallel subagents (one per lane, own git worktree), coordinated by the main session, which merges lanes into `fix/audit-2026-11-29`.

**Goal:** Fix every finding of the 2026-11-29 ponytail audit (20 ranked + 6 minor) without changing intended behaviour elsewhere.

**Architecture:** Each lane owns a disjoint set of files so lanes merge without conflicts. Each fix = failing test first, minimal fix, green, one commit per feature.

**Tech Stack:** TypeScript, vitest, Express, ws, better-sqlite3 (mirror-request); Electron, ws, express (dslrbooth-agent).

**Spec:** the audit report in the conversation; findings are restated per task below.

## Global Constraints

- Commit per feature, scope = feature name, never a phase code: `fix(ip-allowlist): …`. Body says why. End with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Every bug fix: a test that FAILS before the fix and PASSES after (CONTRIBUTING.md). Run it red before editing src.
- Smallest change that fully fixes it (ponytail). No new dependencies. Keep existing comments' rationale accurate — update a comment the fix makes false.
- New env key → also pin it in `mirror-request/vitest.config.ts` `env` (none expected).
- Ops behaviour change → update `DEPLOYMENT.md` / `mirror-request/docs/OPS-RUNBOOK.md` / `dslrbooth-agent/docs/OPS-RUNBOOK-AGENT.md` in the same commit.
- Do not touch `.planning/`, `web-slide/`, or files owned by another lane.
- Lane done = `npm run typecheck && npm run lint && npm test` green in mirror-request (lint not available in agent: typecheck + test).

## Review Focus

- Late/duplicate Agent messages after reconnect must never move a terminal job (`completed|failed|no_photo`) back to `queued`.
- A restart while a job is `dispatched` but no `session_start` yet must keep that guest's turn (no `no_photo`, no stuck `dispatched`).
- `10.0.0.*` must still match `10.0.0.5`; exact IPs unchanged; empty whitelist still allow-all outside production.
- Outbox path change on the booth: unacked events in an old cwd-relative outbox must not be silently lost on upgrade (document the check in the Agent runbook).
- Trigger-server hardening must not block dslrBooth's own HTTP client (sends no `Sec-Fetch-*`/`Origin` headers) or `/display` opened by the local launcher.

---

## Lane A — queue state machine (mirror-request)
Owns: `src/queue/queueService.ts`, `src/state/localStore.ts`, `src/agent/agentServer.ts`, `src/index.ts`, `src/types.ts` (BoothState only), `src/status/statusRoute.ts`, related tests.

- **A1 recover() mid-grace misread** — `recover()` (`queueService.ts` ~L364) treats `BUSY && currentJobId && !attemptOpen` as mid-grace, but `setBoothBusy()` at dispatch writes the same shape with `attempt_no=0`. Add `&& attemptNo >= 1`; `attemptNo===0` falls through to the BUSY/possibly-live branch. Test (real LocalStore, not mocks): dispatched job X, booth BUSY via setBoothBusy(X), recover() → X not `no_photo`, no resolved pending_print for X, X kept as survivor (possibly-live) or requeued (stale) per existing branch rules.
- **A2 disconnect mid-session** — `onAgentDisconnected()`: if `getBoothAttempt().attemptNo >= 1` (session started), keep booth BUSY, binding, busy timer and grace timer; log a warn and return. Only the `attemptNo===0` case keeps today's requeue path. The grace timer's existing "Agent offline → postpone" branch then becomes live. Tests: disconnect after session_start → job stays `in_progress`, booth BUSY; replayed `session_end` after reconnect finalizes normally; disconnect before session_start → unchanged requeue (existing tests stay green; update any that asserted the old mid-session behaviour, explaining why in the commit).
- **A3 late ack guard** — `onAgentAck`: ignore (warn, return) unless `job` exists, `boundJobId === jobId`, and status is `dispatched` (NAK) or `dispatched|in_progress` (ok). Also `requeueWithRetry/requeueNoRetry/failJob` SQL gain `AND status IN ('dispatched','in_progress')` (check every caller still passes — `dispatchJob`'s `sent===false` path calls requeueNoRetry on a `queued` row; that becomes a harmless no-op). Tests: late NAK for a requeued/re-dispatched job leaves booth BUSY for the other dispatch; late NAK for a `completed` job leaves it `completed`; late ok-ack while booth IDLE doesn't bind the booth.
- **A4 captureCounts leak** — `this.captureCounts.delete(id)` next to each `requeueNoRetry` on disconnect / NAK / write-fail paths. Test: requeue via disconnect then complete → SESSION_SUMMARY captures counts only the second attempt.
- **A5 unhandled rejection** — `sendNotification` catches and `queueLogger.warn`s internally so `void this.sendNotification(...)` can never reject. Test: notificationService.sendPhotoLink rejects → no unhandledRejection, warn logged.
- **A6 event dedupe atomicity** — `agentServer.ts` event handling: run handler + `markAgentEventSeen` in one `db.transaction` (expose the smallest store seam needed). Test: handler throws midway → no partial rows, event not marked seen, replay applies once.
- **A7 shutdown order** — `AgentServer.stop()` terminates the live agent socket; `index.ts` `shutdown()` closes the store inside `server.close` callback. Test: stop() with a connected client closes it (client sees close).
- **A8 dead code** — remove `QueueService.enqueueJob` (migrate its two tests to the production entry point), `LocalStore.openPendingPrint` (tests → `openOrOverwritePendingPrint`), merge `setBoothTimeout` into `setBoothIdle` + caller-side log, drop `TIMEOUT_RESET` from `BoothState` and `statusRoute.ts`. Grep whole tree incl. test/ first.

## Lane B1 — trust boundaries (mirror-request)
Owns: `src/security/*`, `src/ingestion/mirrorReceiver.ts`, `src/cms/uploadHandler.ts`, `src/display/imageUrlResolver.ts`, `src/display/displayServer.ts`, `src/notifications/*`, related tests.

- **B1-1 wildcard whitelist** — `ipAllowlist.ts`: `allowed.slice(0, -1)` (keep the dot). `mirrorReceiver.ts`: delete local `clientIp`/`isWhitelisted`, import from `../security/ipAllowlist` (`isWhitelisted(clientIp(req), whitelist)`). Tests: `192.168.1.*` rejects `192.168.10.7`, `192.168.150.2`; accepts `192.168.1.7`; `/on-register` gets the same fix.
- **B1-2 stream error crash** — `uploadHandler.ts` `createReadStream(...).on('error', () => res.destroy()).pipe(res)`. Test: stat succeeds then file removed before stream opens (stub `fs.createReadStream` to emit error) → process survives, response ends.
- **B1-3 og:image SSRF + one resolver** — `resolveDirectImageUrl`: `redirect: 'manual'`, follow ≤3 hops re-checking `isFetchableShareUrl` each hop; read body by stream capped at `MAX_BODY_BYTES` then cancel. `isFetchableShareUrl` also refuses `::ffff:`-mapped private v4, `::`, `fc00::/7`, `fe80::/10`, `100.64.0.0/10`. Delete `src/notifications/resolveImageUrl.ts` + `test/resolve-image-url.test.ts`; `notificationService` uses `resolveDirectImageUrl` (keep: direct-image path short-circuit, fall back to booth URL with a warning). Tests: 302 → 127.0.0.1 refused; 10 MB body read ≤ cap; existing notification tests green.
- **B1-4 share URL in logs** — `imageUrlResolver.ts` log lines carry only hostname (`new URL(u).hostname`), never the full share URL. Test: warn output doesn't contain the path token.
- **B1-5 /display WS limits** — `new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1024 })`; refuse upgrade with 503 when `clients.size >= 50` (const `MAX_DISPLAY_CLIENTS`). Tests for both.
- **B1-6 /status rate-limit bucket** — key the `/status/:jobId` limiter by `jobId + ip` (no `trust proxy` change). Test: 31 requests for 31 different jobIds from one IP all pass; 31 for the same jobId → 429 on the last.

## Lane B2 — ingestion, CMS cleanup, scripts (mirror-request)
Owns: `src/ingestion/dbPoller.ts`, `src/cms/cmsPages.ts`, `src/config.ts`, `src/types.ts` (EnvConfig SMTP/TWILIO only), `scripts/*`, `.env.example`, lint-warning files (`src/ops/viewHealthProbe.ts`, `test/db-poller.test.ts`, `test/display-access-control.test.ts`, `test/logging-mask.test.ts`, `test/phase5-display.test.ts`, `test/view-health-probe.test.ts`).

- **B2-1 poller overlap** — `doPoll`: `if (this.polling) return;` guard with `try/finally`; `conn.query({ sql, timeout: 10_000 }, params)`. Test: getConnection never resolves → second tick does not call getConnection again; timeout error increments consecutiveFailures.
- **B2-2 dead CMS dashboard** — delete `renderCmsDashboardPage` (`cmsPages.ts` ~L147-274) and anything only it uses (grep first).
- **B2-3 dead config keys** — delete `SMTP_*`, `TWILIO_*`, `EMAIL_FROM` from `config.ts`, `types.ts`, `.env.example`, DEPLOYMENT.md (grep first).
- **B2-4 hash-password TTY** — `scripts/passwordInput.ts`: line end `/[\r\n]/`; `\x03`/`\x04` reject with a clear error. Test the raw-mode path with a fake TTY stream.
- **B2-5 lint warnings** — make `npm run lint` print 0 warnings without disabling rules.

## Lane C1 — Agent relay core (dslrbooth-agent)
Owns: `src/agent.ts`, `src/commands.ts`, `src/websocket/connection.ts`, `src/outbox.ts`, `src/triggers/server.ts`, `src/health/*`, related tests.

- **C1-1 secret in debug log** — `connection.ts` received/sent debug lines log only `msg.type` (+ `action`/`jobId` when present), never the body. Test: a `config` message with `dslrBoothPassword` → logger never sees the password.
- **C1-2 concurrent start_session** — `createCommandHandler`: one `inFlight` flag; a second `start_session` while one is waiting → NAK `{ok:false, errorMessage:'busy: a start_session is already in progress'}`; retry loop exits when the handler's `isStopped()`/disconnected dep returns true (add `isActive(): boolean` to `CommandDeps`, wired in `agent.ts` to running && connected). Tests: two overlapping commands → one NAK busy, jobId of the first preserved; stop during retry → no further startSession calls.
- **C1-3 outbox drops >24h silently + non-atomic compact** — `pending()` warns with count and event_ids of dropped events; `compact()` writes `filePath + '.tmp'` then `renameSync`. Tests for both.
- **C1-4 trigger CSRF/DNS-rebinding** — middleware on the trigger server: reject 403 when `Host` is not `127.0.0.1:<port>`/`localhost:<port>`, or when `sec-fetch-site` is present and not `same-origin`/`none` (browser cross-site request). dslrBooth's client sends neither. Remove dead `express.json()/urlencoded()`. Tests: cross-site header → 403; plain request → 200; `/display` same-origin → 200.
- **C1-5 dead heartbeat** — delete `src/health/heartbeat.ts` and `WsConnection.isConnected()` if (grep) nothing else uses them.

## Lane C2 — Agent Electron shell & packaging (dslrbooth-agent)
Owns: `src/electron/*`, `src/logging/*`, `service/`, `package.json`, `electron-builder.json`, `test/packaging-config.test.ts`, `docs/OPS-RUNBOOK-AGENT.md`, related tests.

- **C2-1 outbox under userData** — `main.ts`: pass `logDir` (userData/logs) into the agent config: `createAgent: (c, l) => createAgent({ ...c, logDir }, l)`. Runbook: on upgrade, check for an old `event-outbox.jsonl` in the install dir / cwd and how to tell if it has unacked lines. Test: the handler factory receives a config whose logDir is absolute userData/logs.
- **C2-2 double agent:start** — `ipcHandlers.ts`: keep a `startInFlight: Promise<StartResult> | null`; concurrent calls return the same promise; if `existing` exists but is not running, `await existing.stop()` before creating a new one. Test: two concurrent starts → createAgent called once.
- **C2-3 log tail after rotation** — `logTail.ts` follows the newest file matching `app-<DATE>*.log` (winston `maxSize` rotation suffixes); cache `secrets()` instead of rebuilding config every tick (rebuild on config save). Tests for both.
- **C2-4 drop node-windows service** — delete `service/install-service.js`, `service:install`/`service:uninstall` scripts, `node-windows` dependency (update package-lock via `npm uninstall node-windows`), `!node_modules/node-windows` in electron-builder.json, matching assertion in `test/packaging-config.test.ts`; update runbook/README/DEPLOYMENT references. KEEP `pkg`/`build:exe`/`src/index.ts` (runbook rollback path) — out of scope.
