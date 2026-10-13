# Roadmap: Extension Service

## Milestone Overview

| Milestone | Target | Focus | Status |
|-----------|--------|-------|--------|
| **M1: Foundation & Ingestion** | Week 1 | SQLite, /on-register, DB polling | Complete |
| **M2: Queue & Booth State** | Week 1-2 | FIFO queue, IDLE/BUSY, timeout | Complete |
| **M3: Agent Link (WebSocket)** | Week 2 | WS command/event/heartbeat | Complete |
| **M4: Guest Notification** | Week 2-3 | file_upload → webhook | Complete |
| **M5: Client API & Display Feed** | Week 3 | /status, WS /display | Complete |
| **M6: Ingestion Cutover** | — | ets_web VIEW, first real guest | Complete |
| **M7: Session Lifecycle & Retake** | — | retake, duplicate session_end, event visibility | Complete |
| **M8: CMS & Event Display** | — | per-event config, standby screen, one feed | Complete (gate booth thật của Phase 10/11 còn treo → Phase 20) |
| **M9: Event Resilience** | — | orphan grace, late delivery, Agent outbox (Phase 12) | Shipped (3 gap xác minh chưa đóng → Phase 18) |
| **v1.1 (M10): Production Hardening & Audit Closure** | Phases 13-20 | đóng audit 2026-10-02 + gate v1.0 còn treo | Planned — Phase 13 kế tiếp |

## M1: Foundation & Ingestion

**Req:** ING-01..03, STO-01, AUTH-02
**Success:**

1. `npm run dev` starts server without errors
2. POST /on-register returns 200, logs payload (masked)
3. SQLite file created with schema (queue, booth_state, db_cursor, job_history)
4. DB polling runs every Ns via SELECT, updates cursor locally
5. /on-register rejects non-whitelisted IPs with 403

## M2: Queue & Booth State

**Req:** QUE-01..04, BTH-01..02
**Success:**

1. Multiple registrations queued in FIFO, logged with position numbers
2. Duplicate record IDs detected and skipped
3. Booth IDLE → dispatch first job → become BUSY
4. session_end → booth IDLE → auto-dispatch next job
5. BUSY > 5min without session_end → auto-reset IDLE + warning

## M3: Agent Link

**Req:** AGT-01..05, AUTH-01
**Success:**

1. Agent connects with token, rejected without
2. Dispatch fires {type, action, jobId, mode} via WS
3. Agent ack {jobId, ok} logged, triggers IDLE transition
4. Events from Agent received and processed
5. No heartbeat 30s → Agent offline in status API

## M4: Guest Notification

**Req:** NOT-01..02
**Success:**

1. file_upload → look up guest by jobId → send via webhook
2. Failed sends retried N times, then logged

## M5: Client API & Display Feed

**Req:** API-01..02, AUTH-03
**Success:**

1. GET /status/:jobId returns queue position + estimated wait
2. WS /display broadcasts: current guest + Agent online/offline
3. Sensitive data masked in all logs

## M6: Ingestion Cutover

**Req:** ING-02..03
**Success:**

1. A real landing-page registration reaches the booth queue, with zero web-ticket code changes
2. Cancelled / unpaid registrations are structurally excluded from the queue
3. No guest is lost to a `registered_at` tie or to unseeded-cursor backfill
4. Service DB credentials read `ets_web` and cannot write to it
5. A VIEW broken by an upstream migration is detected before an event, not during one
6. `/status/:jobId` is rate-limited (`registrations.id` becomes `ticket_code` — CSPRNG-minted but only 40 bits)

## Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|-----------|
| Agent WS disconnect mid-session | Medium | High | Timeout safety net; don't auto-dispatch |
| Mirror proxy drop packets | Medium | High | DB polling fallback |
| Email/SMS provider outage | Low | Medium | Retry + manual fallback |
| SQLite corruption on crash | Low | High | WAL; backup before migrations |
| Memory leak in WS | Medium | Medium | Profiling; cleanup |
| Upstream `ets_web` migration breaks the ingestion VIEW | Medium | High | Phase 6 §6: startup + periodic VIEW health probe, alert before an event |
| Upload fotoshare về muộn bị gán sai khách (C4′): `file_upload` bắn lúc upload hoàn tất, Agent đóng dấu `activeJobId` lúc event tới — ảnh người này gửi cho người khác | Medium (12/49 `pending_print` đã có hình dạng bước 2 của kịch bản) | High | Phase 15: PHO-01 gán theo `compositeStem(param1)`; nếu MEA-02 thấy không có `param1` thì PHO-02 (đổi "gửi sai" thành "không gửi"); OBS-02 (Phase 17) là chốt phát hiện trong lúc chờ |
| Hành vi retake không được vendor tài liệu hoá (REFERENCE §7.2): mô hình attempt của Phase 11 dựa trên "retake = `session_end` rồi `session_start` mới"; vendor đã đổi hành vi retake ở v8.1.26, v8.1.28, v8.3.1 | Medium | High (grace gửi tấm khách đã từ chối và không gì phát hiện) | MEA-01 pin phiên bản + tắt auto-update (Phase 13); DOC-03 (Phase 19); OBS-05 assertion runtime + VAL-01 trên booth thật (Phase 20). Tắt nút Retake vẫn là quyết định thương mại mở; không xoá mã Phase 11. **Đính chính 2026-10-12 (v8.1.26):** vế gán thay đổi hành vi retake cho v8.1.26 là sai về phiên bản. Trên trang release notes của hãng, câu về nút Cancel ("cancel button now appears during photo review") nằm ở **v8.2.0** (2026-06-09), không nằm ở v8.1.26; các mốc retake đọc lại được là **v8.2.0, v8.1.28, v8.3.1**, và thay đổi `/api/cancel` thuộc **v8.3.0**. Nguồn: `REFERENCE-dslrbooth-lumabooth-2026-10-02.md` §7.4 mục 1. |
| fotoshare.co bị chính vendor gọi là "legacy" (v8.1.10) — 23/23 `event_photo` chỉ tồn tại ở đó | Medium | High (link đã gửi và tường ảnh chết cùng lúc) | PHO-03 bản sao bytes local; PHO-05 allow-list host đọc từ `.env`, không hardcode; v1.1 không đổi nhà cung cấp (Out of Scope) |
| Không có backup tự động: state ở một file, một đĩa, một máy; điểm hồi phục gần nhất 2026-08-21 | Low | High | OPS-04 (Phase 14): `.backup`/`VACUUM INTO` theo chu kỳ ra đĩa hoặc host khác; STO-02 `synchronous = FULL` |
| Mất điện làm mất giao dịch đã commit (`synchronous = NORMAL`); crash giữa ba lệnh nạp làm mất khách im lặng (H1, H2) | Low | High | STO-02, STO-03 (Phase 14) |
| Service không tự lên sau reboot, PM2 bỏ cuộc sau 10 lần restart (C2) — `pm2 list` rỗng 2026-10-02 | High (trạng thái hiện tại) | High | OPS-01, OPS-02 (Phase 13); phát hiện bằng `/health` loopback, không bằng việc PM2 đã bỏ cuộc |
| Job `queued` cũ hoặc ngoài sự kiện dispatch vào booth trống (C1): 136 job ≈ 34 giờ booth bị chặn, nhánh xấu gửi email ảnh buồng trống cho khách thật | High (đã tồn tại) | High | QUE-05/06/07, CMS-06/07 (Phase 16); không cho Agent nối vào production trước QUE-06 |
| `completed` không ai kiểm chứng: 42 `completed` / 3 `delivered`; `photoDelivery: 'disabled'` không báo gì (H9) | Medium | High | NOT-03, OBS-01..03 (Phase 17) |
| `.env` và SQLite world-readable — token Agent, HMAC secret, PII của 225 khách (H4) | Medium | High | OPS-03 (Phase 13) |
| Trigger server của Agent nghe `0.0.0.0` và không xác thực — ai cùng LAN bơm được `file_upload` (M12) | Low | High | AGT-12 (Phase 18), phương án theo MEA-06 |

### Phase 1: Foundation & Ingestion

**Goal:** Registrations reaching the central service are cryptographically authenticated, de-duplicated within a configurable window, and durably persisted in SQLite — with read-only MySQL polling recovering anything the webhook missed, and no PII or raw payload leaking into production logs.
**Requirements**: ING-01, ING-02, ING-03, STO-01, AUTH-02, AUTH-03
**Depends on:** Phase 0
**Plans:** 5/5 plans executed

> AUTH-03 is covered here only for the ingestion log surface (D-15/D-16); the remaining
> non-ingestion log surfaces stay with M5. AUTH-01 (Agent WS token) belongs to M3 — the
> `AUTH-01..03 | 1` row in REQUIREMENTS.md's traceability table is a bookkeeping error.

Plans:
**Wave 1**

- [x] 01-01-PLAN.md — Tracer: signed /on-register end-to-end (raw body → HMAC → IP → SQLite → 200), plus the full Phase 1 config surface

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 01-02-PLAN.md — Durable webhook replay state, timestamp freshness, and IP allow-list hardening behind one generic 403

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 01-03-PLAN.md — Read-only DB poller: typed config, warn-and-retry failure posture, reconciliation and audit-skip logs
- [x] 01-04-PLAN.md — Time-windowed duplicate detection (id first, email/phone fallback) returning the original jobId

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 01-05-PLAN.md — PII-free ingestion logs, one gated raw-payload debug route, and the Phase 1 integration-assumption checkpoint

### Phase 2: Queue & Booth State

**Goal:** Every registration is dispatched to the booth in the order it arrived, and no fault — a dead Agent, a lost acknowledgement, or a service restart — can leave the booth permanently BUSY or trap a guest behind a job that will never finish. Persisted booth state is reconciled against wall-clock age before the first tick of every startup, and a stalled job is retried a bounded number of times from its original place in line before failing with a recorded reason.
**Requirements**: QUE-01, QUE-02, QUE-03, QUE-04, BTH-01, BTH-02
**Depends on:** Phase 1
**Plans:** 4/4 plans executed

Success criteria (from M2):

1. Multiple registrations queued in FIFO, logged with position numbers
2. Duplicate record IDs detected and skipped
3. Booth IDLE → dispatch first job → become BUSY
4. session_end → booth IDLE → auto-dispatch next job
5. BUSY > 5min without session_end → auto-reset IDLE + warning

> Hardening pass over working code, not greenfield: `src/queue/queueService.ts` (195 lines)
> already implements the three-state loop and is wired into `src/index.ts`. The phase exists to
> close a confirmed live defect — `booth_state` stuck `BUSY` since 2026-08-10T04:29:42Z with four
> jobs stranded in `dispatched` and one guest queued behind them — caused by the session timeout
> living in an in-memory `setTimeout` while the state persists to SQLite.

Plans:
**Wave 1**

- [x] 02-01-PLAN.md — Tracer: end-to-end restart recovery (persisted booth age → sweep every in-flight row → bounded retry preserving queue position), plus typed config injection and the real Winston logger

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 02-02-PLAN.md — The live BUSY timeout and the Agent NAK join the same bounded retry budget; both semantically wrong timestamp writes removed
- [x] 02-03-PLAN.md — FIFO position logging at the enqueue choke point, ordering and idempotency guarantees proved against real SQL, and the operator runbook for the state machine and stuck jobs

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 02-04-PLAN.md — Config-injection and full transition-sequence tests, plus the blocking live-database restart verification

### Phase 3: Agent WebSocket Link

**Goal:** Every command the queue sends reaches a booth that is actually there, over a link only an authenticated Agent can open. The Agent's credential travels in an `Authorization: Bearer` header and is verified in constant time at the HTTP upgrade step, so an unauthorized peer never holds an open socket even briefly; the dispatch command finally carries the mode the guest registered for; every event the booth emits reaches a defined outcome; and when the Agent is absent, dies mid-session or is evicted by the heartbeat watchdog, the queue holds the job in its original place in line and returns the booth to service without ever charging the guest a retry for the booth's fault.
**Requirements**: AGT-01, AGT-02, AGT-03, AGT-04, AGT-05, AUTH-01
**Depends on:** Phase 2
**Plans:** 5/5 plans executed

Success criteria (from M3):

1. Agent connects with token, rejected without
2. Dispatch fires {type, action, jobId, mode} via WS
3. Agent ack {jobId, ok} logged, triggers IDLE transition
4. Events from Agent received and processed
5. No heartbeat 30s → Agent offline in status API

> Hardening pass over working code in **two repositories**, not greenfield — the first phase to
> span both. `mirror-request/src/agent/agentServer.ts` (145 lines) and
> `dslrbooth-agent/src/websocket/connection.ts` (185 lines) already work today. D-05 moves the
> credential from the query string to a header with no dual-accept path, so server and Agent must
> deploy together; that is one-way, and 03-01 gates it behind an explicit decision checkpoint.
> Research also surfaced a fifth gap outside D-01..D-14: `dispatchJob()` never sends `mode`, so
> every session the booth has ever run used the Agent's hardcoded fallback.

Plans:
**Wave 1**

- [x] 03-01-PLAN.md — Tracer: header-only Bearer auth rejected with 401 before the handshake, end to end across both repos, plus the Agent repo's first test harness

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 03-02-PLAN.md — Transport observability and liveness: displaced-Agent warning, collision-proof connection ids, injectable heartbeat timing with AGT-05's first test, and the disconnect seam
- [x] 03-03-PLAN.md — Dispatch connectivity gate at both the tick and the countdown, logged once per outage, and the dispatch payload finally carrying the guest's `mode`

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 03-04-PLAN.md — Disconnect returns the guest to the queue with no retry charged and no double-fire with the session timer, plus a defined outcome for all ten Agent event types

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 03-05-PLAN.md — OPS-RUNBOOK §7: the Agent auth contract, the synchronized-deploy and both-or-neither rollback rules, and the cross-repo phase gate

### Phase 4: Guest Notification

**Goal:** When the booth finishes a session the guest's photo reaches the slideshow, and it stays reachable across a restart — because the work item is written to SQLite carrying the photo URL *before* any network call is made, and a periodic sweeper delivers whatever is due. Delivery is bounded in both time and attempts: a hung receiver aborts at a configured deadline, a failing one is retried a stated number of times and then recorded as terminally failed with a reason an operator can look up by guest name. A notification is never delivered twice, because the terminal states are absent from every query the sweeper runs rather than guarded by a condition a later edit could delete.
**Requirements**: NOT-01, NOT-02
**Depends on:** Phase 3
**Plans:** 4/4 plans executed

Success criteria (from M4):

1. file_upload → look up guest by jobId → send via webhook
2. Failed sends retried N times, then logged

> Partially built ahead of schedule: commit `5519364` landed webhook-based delivery in
> `src/notifications/notificationService.ts` plus `test/notification-{service,webhook}.test.ts`
> before this phase was planned. Planning audited that code rather than assuming greenfield.
> Two findings shape the plans. First, `notification_record` has never stored `photoUrl` — it
> exists only as a runtime argument off the live `file_upload` event — so a due-time column
> alone is insufficient and pre-existing rows are un-resumable by construction. Second, the
> receiver (`web-slide/server.js`) returns `200` unconditionally and falls back silently for
> missing fields, so a test asserting only the HTTP status proves nothing: every delivery test
> asserts the exact outbound body, and the phase gate requires one such assertion against a
> real ephemeral HTTP server covering a post-restart-resumed delivery.

Plans:
**Wave 1**

- [x] 04-01-PLAN.md — Tracer: end-to-end restart-resumed photo delivery (persisted `photoUrl` + due time → SQL-claimed sweeper → real HTTP round trip), plus the config surface, the honest migration, and the two pre-existing notification tests brought onto the new contract

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 04-02-PLAN.md — Failure posture: `AbortSignal.timeout()` on every attempt with timeout-versus-refusal classification, the bounded three-attempt budget proved, one operator-facing exhaustion line, and per-row isolation in the sweep
- [x] 04-03-PLAN.md — The storage contract proved where it is enforced: migration honesty and idempotency, terminal rows never re-armed, the photo URL surviving a status-only write, and the claim lease

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 04-04-PLAN.md — OPS-RUNBOOK §8: the published payload contract, status and failure vocabulary, the failed-delivery lookup and manual re-arm; plus the boundary check and the blocking live-data migration gate

### Phase 5: Client API & Display Feed

**Goal:** The two surfaces anyone other than an operator ever sees are honest and closed. A guest holding their own job id sees their position, their real registered name — a field that has been silently `null` on every response since the route shipped — and a wait range computed from the median duration of real completed sessions: never a hardcoded constant, never a precise ticking number, and never an estimate at all while the Agent is offline and nothing can be dispatched. Every terminal and fault state Phases 2 through 4 can produce resolves to exactly one of six guest-facing words, so a job that exhausted its retry budget tells the guest to see staff instead of leaving them polling a position forever, and every way of asking about a job that is not theirs — unknown, purged, someone else's, malformed — returns one byte-identical 404. The room's big screen is reachable only from allow-listed addresses, refused at the raw socket before the handshake rather than after it, and can no longer carry an operator's stall reason, retry count or ack error onto the wire, because the raw queue row never enters the broadcast path at all; it goes silent when nothing changes and ticks once a second only while a countdown runs. And every log line outside ingestion is proven on every commit to survive masking unchanged — including the connection ids the masking filter itself used to corrupt.
**Requirements**: API-01, API-02, AUTH-03
**Depends on:** Phase 4
**Plans:** 5/5 plans executed

Success criteria (from M5):

1. GET /status/:jobId returns queue position + estimated wait
2. WS /display broadcasts: current guest + Agent online/offline
3. Sensitive data masked in all logs

> AUTH-03's ingestion log surface was already delivered in Phase 1 (D-15/D-16). What remains
> here is the non-ingestion surfaces only.
>
> Fourth consecutive hardening pass over working code. Research verified three defects that are
> shipped and live today, not hypothetical: `/status/:jobId`'s `guestName` reads a property that
> never exists at runtime, so it has been `null` on every real response; `WS /display` puts a whole
> `queue_job` row on the wire four times a second — `stall_reason`, `retries`, `ack_error_message`
> included — to an endpoint with no access control; and `session_started_at`, which D-01 originally
> named as the wait estimate's data source, is declared but never written, so a query built on it
> would have returned zero samples forever with no error. D-01 was corrected to
> `completed_at - acknowledged_at`. D-07's premise — that the backend mints the job id with a
> CSPRNG — is unverifiable from inside this repository and gates the whole capability-URL design,
> so 05-01 opens with a blocking decision checkpoint before the route is redesigned.

Plans:
**Wave 1**

- [x] 05-01-PLAN.md — Tracer: a queued guest's position, real name and median-derived wait range end to end, behind D-07's blocking entropy checkpoint

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 05-02-PLAN.md — The closed guest vocabulary proved exhaustive, one indistinguishable 404 for every miss, and the estimate suppressed rather than faked when the booth cannot serve

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 05-03-PLAN.md — Both display surfaces gated by an address allow-list refused before the handshake, the leaking job row removed from the broadcast path by construction, change-driven broadcasting, given-name projection and an injected store

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 05-04-PLAN.md — AUTH-03's non-ingestion half: the connection id made structurally unmaskable, and a standing regression that every non-ingestion log line survives masking unchanged

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 05-05-PLAN.md — OPS-RUNBOOK §9: the two guest-facing read surfaces, the four new config keys, the accepted residual risks; plus the boundary checks, the ledger disposition and the blocking phase gate

### Phase 6: Ingestion Cutover

**Goal:** Real guests reach the booth. Every phase before this one was built and proven against a source of registrations that does not exist: `photobooth.registrations` is a purpose-made BASE TABLE holding zero rows, nothing on this host has ever POSTed to `/on-register`, and no nginx `mirror` directive exists anywhere — so the entire pipeline from ingestion to slideshow has never once been fed by a real person. This phase closes that gap without touching a line of web-ticket's code or a byte of its data: the empty table becomes a read-only VIEW over `ets_web`'s real ticket chain, and a guest who completes registration on the existing landing page appears in the booth queue with their own name. The VIEW's WHERE clause is the guarantee, not an `if` anyone can delete — a cancelled ticket or an unpaid order is structurally incapable of reaching the queue, which is precisely what the originally-intended nginx mirror could never promise, because a mirrored *request* fires before the response that decides whether registration even succeeded. Four measured hazards are closed with it: `mode` reaches dslrBooth's Local API unvalidated and must be a mode dslrBooth accepts; two tickets on one order share `created_at` to the microsecond while the poller advances its cursor with a strict `>`, so a batch boundary falling mid-tie drops a guest permanently and silently; the cursor starts at 1970, so enabling the poller unseeded would dispatch nine months-old test registrations to a booth with nobody standing at it; and the service's DB user cannot currently see `ets_web` at all.
**Requirements**: ING-02, ING-03
**Depends on:** Phase 5
**Plans:** 6/6 plans executed

Success criteria:

1. A registration completed on the existing landing page appears in the booth queue with the guest's real name, with zero changes to web-ticket code
2. Cancelled tickets and non-completed orders are structurally excluded — not filtered by application logic
3. No registration is lost to a `registered_at` tie at a poll-batch boundary
4. Enabling ingestion does not dispatch pre-existing historical rows
5. The service's DB credentials can read `ets_web` and cannot write to it
6. A broken VIEW (from an upstream `ets_web` migration) is detected before an event, not during one
7. `/status/:jobId` is rate-limited, because the id it treats as a credential is now known to carry 40 bits

> Measured 2026-08-11 against the live databases. `ets_web` and `photobooth` are on the same
> MySQL instance (`127.0.0.1`), so a cross-database VIEW is feasible. The join chain is
> `ticketing_ticket → ticketing_orderdetail → ticketing_order → ticketing_customer`, with
> `ticket_holder_id → account_personalinfo` carrying `first_name`/`last_name`/`phone`. A candidate
> SELECT was executed read-only and returns exactly the six columns `dbPoller.ts:101` queries,
> over real data: 27 tickets, of which 9 are `valid` + `completed`.
>
> The cost of integrating without a code change is a hidden coupling: the VIEW depends on
> `ets_web`'s table and column names, and an upstream migration breaks it silently on the
> photobooth side. Success criterion 6 exists to make that failure loud and early.

Plans:

**Wave 1**

- [x] 06-01-PLAN.md — Tracer: the exact projection executed read-only against live `ets_web` and bound through `LocalStore` into SQLite, proving the dedup CONTEXT D-03 did not anticipate, the order-tie dissolution, the non-empty name, and the mysql2 → better-sqlite3 bind hazard that has never once executed

**Wave 2** *(blocked on Wave 1)*

- [x] 06-02-PLAN.md — The VIEW health probe: two failure classes branched on `err.code`, alert through `NOTIFY_WEBHOOK_URL`, never blocks startup; plus D-05's name-fallback warn, exactly once per guest and restart-safe, with `dbPoller.ts` untouched
- [x] 06-04-PLAN.md — Cutover preparation: the cursor seed in the VIEW's own lexical format read from the MySQL server, the pre-phase `CREATE TABLE` and grant baseline captured into version control, and the generated cutover script

**Wave 3** *(blocked on Wave 2)*

- [x] 06-03-PLAN.md — A bounded hand-rolled rate limiter mounted ahead of `/status/:jobId`'s store lookup, with a throttled response identical for real and fabricated ids and no new npm dependency

**Wave 4** *(blocked on Wave 3)*

- [x] 06-05-PLAN.md — The live cutover behind a blocking `checkpoint:decision`: DROP TABLE / CREATE VIEW / GRANT, verified through the service account including a deliberate write that must be refused, then the cursor seeded and the service started

**Wave 5** *(blocked on Wave 4)*

- [x] 06-06-PLAN.md — OPS-RUNBOOK §10 plus the §3/§7 extensions, the ten boundary checks, the validation map bound, and the phase gate: one real registration on the live landing page, end to end

## M7: Session Lifecycle & Retake

**Req:** QUE-04, BTH-01..02 (revisited), AGT-04
**Status:** Not planned — raised 2026-08-12

### Phase 7: Session Lifecycle & Retake

**Goal:** One photo session must map to exactly one guest, and one guest to
exactly one completion — a promise the service does not currently keep. Every
test through Phase 6 ran with an **empty queue**, which is the only reason this
has never shown: with nobody waiting, a duplicated completion lands back on the
same job and looks harmless.

**What was measured, live, 2026-08-12 (job `BZWCWFN6`, single pm2 process, not
the earlier dual-server incident):** dslrBooth emitted `session_end` **twice**,
47 seconds apart (07:09:26 and 07:10:13), and both completed the job. The second
could only succeed if the job had returned to `in_progress` in between, and
exactly one code path writes that status — `sessionAcked()`, from a
`session_start` event. So the booth re-opened a session the service had already
closed.

**The operator's explanation, and why it makes this worse rather than better:**
dslrBooth offers **retake** — the guest rejects the shot and shoots again. The
Agent still reports `session_end`, and that end carries **no photo**. So the
duplicate pair is not a vendor bug to be tolerated; it is *normal guest
behaviour*, on a path with no photo at the end of it. Anyone who dislikes their
first shot walks straight into it.

**A better anchor than `session_end` already exists in the data:**
`processing_start.param5` and `printing.param1` both name the print composite
(`...\Prints\20260812_143526_970.jpg`) 5 seconds before its own upload and 30
seconds before `session_end`. A design keyed on the print composite has a
firmer footing than one keyed on an event that fires whenever a screen closes.

**Why it is dangerous with a queue:** `session_end` #1 completes guest A, sets
the booth IDLE and `tick()` dispatches guest B; B's `session_start` marks B
`in_progress`; then A's second `session_end` arrives and completes **B** —
because `completeInProgressJob()` (`localStore.ts:220`) selects
`WHERE status='in_progress' ORDER BY acknowledged_at DESC LIMIT 1` and is **not
scoped to a jobId**. B is freed while still at the camera, guest C is called,
and B's photo — if it ever arrives — is attributed to a session that no longer
exists. Every guest after the first is exposed.

**Research must establish, not assume** (this phase is research-led):

- What dslrBooth actually emits across a retake: the full trigger sequence, and
  whether `session_start` repeats, `session_end` repeats, or both.

- Whether a retake is distinguishable from a genuine session end at the moment
  it arrives — or only in hindsight, which would force a settle-delay design.

- ~~Which event carries an identifier tying it to its session~~ — **ANSWERED
  2026-08-12, and the answer closes a door**: `session_end` carries an empty
  payload `{}`. dslrBooth attaches no session identity at all, so scoping the
  completion by an id *in the event* is impossible. The binding can only come
  from state the Agent or this service keeps. See
  `07-EVIDENCE-dslrbooth-triggers.md`.

- **ANSWERED, and it reframes the phase**: `session_end` does not mean "the
  guest is finished". It fires on **every exit from the sharing screen** —
  measured three times in 52 seconds for one photo session, twice of them from
  merely browsing the gallery afterwards. The duplicate is normal machine
  behaviour, not an anomaly to detect.

- **STILL OPEN, and now the central question**: what returned `BZWCWFN6` to
  `in_progress` between its two completions. Only `session_start` and `ack`
  write that status, and the measured gallery-browsing sequence contains
  neither. Leading hypothesis: the Agent stamps a stale jobId onto events that
  arrive after the job is done. Needs the **unfiltered** Agent log and a read of
  `dslrbooth-agent` HEAD `e376696`.

- What the Agent forwards versus what it drops (`dslrbooth-agent`, HEAD
  `e376696`), since the service can only act on what reaches it.

- Whether `printing` / `sharing_screen` / `processing_start` mark the point
  after which a retake is no longer possible.

**A blocker for that research, found while looking:** the service logs **none**
of the Agent's event stream at `info`. `session_start` writes no line at all,
and everything else falls to a `debug` "Unhandled Agent event". AGT-04 lists ten
event types; the operator can see two. The retake sequence is therefore
currently unobservable in production — restoring that visibility is a
prerequisite of this phase, not a nice-to-have.

Success criteria:

1. A retake does not complete the guest's job, and does not free the booth
2. A `session_end` belonging to guest A can never complete guest B — proven with
   a queued second guest, not reasoned about

3. A session that truly ends with no photo is visible as such, distinctly from a
   retake and from a normal session

4. The `No print upload seen` warning fires only when no print arrives — today
   it fires on **every** successful session, because dslrBooth delivers the
   composite about one second *after* `session_end` (WINDOWS 9)

5. The Agent event stream is observable at the log level an event actually runs
   at, without a redeploy

6. Retake is exercised end to end at the booth, with a second guest queued

**Requirements**: none mapped — QUE-04, BTH-01..02 and AGT-04 are revisited, not
newly built. Coverage is tracked against the six success criteria above as
SC-1 … SC-6, and each plan's `requirements` frontmatter lists the SC-IDs it covers.
**Depends on:** Phase 6
**Plans:** 5 plans

Plans:

**Wave 1**

- [ ] 07-01-PLAN.md — Tracer: jobId-scoped `completeJob()` replacing the positional `ORDER BY … LIMIT 1` selection, `booth_state.current_job_id` as the attribution source of truth, print-composite completion handlers, release-only `session_end`, and the release-fallback timer that never charges a retry — proven with a genuinely queued second guest (SC-1, SC-2)
- [ ] 07-02-PLAN.md — The runtime half of SC-5: `setLogLevel()` plus a SIGHUP reload of the existing `LOG_LEVEL` from `.env`, so the Agent event stream can be watched without a redeploy or a restart, adding no new config key (SC-5)

**Wave 2** *(blocked on Wave 1)*

- [ ] 07-03-PLAN.md — The durable pending-print registry: a `pending_print` table replacing the in-memory Set, print uploads resolved against the registry rather than momentary booth ownership, and the `No print upload seen` warning moved onto registry expiry so it stops firing on every successful session (SC-4, closes WINDOWS 9)

**Wave 3** *(blocked on Wave 2)*

- [ ] 07-04-PLAN.md — The no-photo outcome: a sixth internal job status whose omission from the mapping is a compile error, `closeJobNoPhoto()` charging no retry and writing no stall reason, and the guest-facing translation to `see_staff` with a failed photo state (SC-3)

**Wave 4** *(blocked on Wave 3)*

- [ ] 07-05-PLAN.md — One `info` line per AGT-04 event carrying the attributed jobId and never the capability URL, one summary line per closed job, the runbook and WINDOWS brought up to date, and the human-answered phase gate at the booth (SC-3, SC-5, SC-6)

## M8: CMS & Event Display

**Req:** UI-01..02, CMS-01..05
**Status:** Not planned — raised 2026-08-12

### Phase 8: CMS & Event Display

**Goal:** Stop shipping a code change per customer. Today `web-slide` is two
files — `index.html` is 500 lines of hard-coded layout, and `server.js:39`
keeps guests in `const customers = []`, in memory, capped at 50 and lost on
restart. There is nowhere to configure anything, so every new customer is a
new build.

**Locked decision (2026-08-12, REVISED same day — see `08-CONTEXT.md` D-05):** the CMS lives
**in the Extension Service**, and the room screen becomes a **route inside that service**
(`/display-screen`, which already exists) driven by `WS /display`. **`web-slide` is retired
outright, not kept as a thin renderer** — its source stays in git (baseline `edb33c6`) as
layout reference and is not deployed. The earlier wording of this paragraph said web-slide
*becomes* the thin renderer; the human overrode that during `/gsd-discuss-phase 8` in favour
of a single process, a single deploy, and a single database holding config + photos + queue.
The accepted cost is that the TV and the service now fail together, and that cutover is hard
(D-06: no redirect shim — the URL on each TV is changed once, then `:3001` is switched off).
This is not only a preference for one process over three — it closes a real split. Phase 5
built `WS /display` to broadcast the current guest and the Agent's health, and
`index.html:458` **does not consume it**: the room screen listens only to
`web-slide`'s own SSE `/events`. Two feeds reach one screen and the one that is
wired up is the one that knows nothing about the queue. A CMS layered on top
would make it three.

Success criteria:

1. A new customer's screen is a configuration change, not a deploy
2. The standby screen renders the moment the display is opened, before any guest
   exists (UI-01) — today the room screen is blank until the first webhook, so
   "nobody yet" and "broken" look identical

3. Configuration and photo history survive a restart (CMS-03)
4. One server drives several events and several screens (CMS-02)
5. The room screen consumes one feed, and that feed knows the queue
6. The CMS is behind a login (CMS-04)
7. The Agent is configurable without editing `.env` on the booth PC (UI-02)

> Not in this phase: `web-slide`'s exposed write surface was patched on
> 2026-08-12, ahead of and separately from this work — see OPS notes and
> `web-slide/server.js.20260812-pre-hardening.bak`.

**Requirements:** UI-01, UI-02, CMS-01, CMS-02, CMS-03, CMS-04, CMS-05
**Plans:** 6 plans / 17 tasks / 5 waves — planned 2026-08-12

Plans:

**Wave 1**

- [ ] 08-01-PLAN.md — Tracer: the event-config spine end to end — four SQLite tables, the CMS IP-then-password gate, the single-active-event pointer, `DisplaySnapshot.eventConfig`, and all `index.ts` wiring (D-01, D-13, D-14; CMS-02/03/04)

**Wave 2** *(blocked on Wave 1)*

- [ ] 08-02-PLAN.md — The room screen: hero moment computed per tick from durable photo history, the deliberately-drawn idle state, slideshow, queue sidebar, disconnect banner, and three self-hosted fonts (D-04, D-07, D-09, D-10; UI-01, SC-2, SC-5)
- [ ] 08-03-PLAN.md — The CMS console: content-validated uploads, the full CMS-01 configuration form with defaults and caps, and the active-event switch that warns about waiting guests without touching the queue (D-02, D-03, D-12, D-15; CMS-01, SC-1, SC-4)

**Wave 3** *(blocked on Wave 1)*

- [ ] 08-04-PLAN.md — Agent remote configuration across both repos: the `config_request`/`config`/`reload_config` pull, a safe-field allow-list enforced in code on each side, live-mutable dslrBooth credentials, and one-step restore (D-16, D-17, D-18; UI-02, SC-7)

**Wave 4** *(blocked on Waves 1-3)*

- [ ] 08-05-PLAN.md — Durable per-event photo history in the CMS: 50-per-page listing, the broken-thumbnail placeholder, and the only deletion path in the system — by hand, confirmed (D-10, D-11; CMS-03)

**Wave 5** *(phase gate, blocked on Waves 1-4)*

- [ ] 08-06-PLAN.md — Cutover readiness probe, OPS-RUNBOOK §12, the `web-slide` retirement notice, and the blocking human gate for the physical TV cutover (D-05, D-06, D-08)

### Phase 9: Slides-Only Screen View

**Goal:** A venue can point a TV at a slideshow-only surface. Today every TV
renders the one `stage_sidebar` layout — hero + slideshow on the left, queue
on the right. The operator has asked for a screen that is ONLY the photos:
full-bleed slideshow, no queue column. The booth kiosk page dropped its own
queue column the same day (dslrbooth-agent `4f8fc67`), so after this phase the
queue renders in exactly one place.

**Locked decisions (2026-08-13, conversation with operator):**

- The variant is selected by **query parameter** (`/display-screen?view=slides`),
  NOT by per-screen identity — D-12 (screens have no identity) stays intact:
  nothing is registered or stored per screen, every screen still shows the
  active event, only which REGIONS render differs by the URL typed on the TV.

- Bare `/display-screen` is UNCHANGED — same layout, same markup, same
  behaviour. The cutover already executed points TVs at it.

- **No `?view=queue` variant.** Explicitly descoped by the operator.
- Two new per-event toggles, editable in the existing event form: **show the
  guest's name under the photo**, and **keep the hero moment** (the ~10-15s
  just-captured takeover, D-09). Both default ON (current behaviour).

- These toggles are the FIRST `ALTER TABLE` on a Phase 8 table. Additive
  columns with defaults, via the repo's `PRAGMA table_info()` + conditional
  `ALTER TABLE` idiom — the same shape Phases 2-7 used on Phase 1 tables.

Success criteria:

1. A TV opened at `?view=slides` shows only the slideshow surface — no queue
   column, no queue metadata — at full width

2. Bare `/display-screen` is byte-identical in behaviour to before the phase
3. The two toggles round-trip through the CMS form and change what the slides
   view renders, live over WS, no reload

4. Hero moment and reconnect-banner semantics (D-07, D-09) hold in the new
   view: WS drop keeps last content, hero appears only when its toggle is on

5. An unknown `view` value falls back to the default layout rather than a
   blank or error page

**Requirements:** extends CMS-01 (event config), UI-01 (screen legibility). Coverage is otherwise
tracked against the five success criteria above as SC-1 … SC-5, and each plan's `requirements`
frontmatter lists the IDs it covers.
**Depends on:** Phase 8
**Plans:** 2 plans / 6 tasks / 2 waves — planned 2026-08-13

> The service is LIVE as of 2026-08-13 (~04:30): PM2 `mirror-service`, Phase 8 code, real TVs
> pointed at `/display-screen`. Success criterion 2 is therefore a regression pin rather than a
> feature, and every commit must leave the tree releasable. This phase also knowingly ends Phase
> 8's zero-`ALTER TABLE` record (D9-05): two additive, defaulted columns on `event`, behind the
> `PRAGMA table_info()` idiom `localStore.ts` already uses four times.

Plans:

**Wave 1**

- [ ] 09-01-PLAN.md — Tracer: the two `event` toggle columns through `EventConfig` to the wire, `/display-screen?view=slides` served below the existing IP gate with every unknown value falling back, and both toggles honoured on both views — plus the D9-02 regression pin, the populated-database migration proof and the broadcast-diff guard (D9-01…D9-05; UI-01, SC-1, SC-2, SC-4, SC-5)

**Wave 2** *(blocked on Wave 1)*

- [ ] 09-02-PLAN.md — The two toggles become real CMS controls that round-trip to the wire, the slides surface designed for viewing distance with a cross-page invariant test against drift, OPS-RUNBOOK §13, and the blocking human gate at a real television (D9-01, D9-04; CMS-01, UI-01, SC-1, SC-2, SC-3, SC-4)

### Phase 10: Agent Desktop App

**Goal:** Starting the booth Agent stops being a command-line ritual. Today the
operator opens a terminal in exactly the right directory, with a hand-written
`.env` beside the exe, and a missing variable is a crash with no explanation.
The operator named this directly (2026-08-13): "chạy bằng command để khởi chạy
... thật không tự nhiên. Tôi nghĩ nên chuyển sang dạng desktop." The Agent
becomes a real Windows desktop application — Electron, chosen by the operator
over the lighter local-control-panel option with the cost stated (~150-200MB,
new build chain, the largest Agent-side phase of the project).

**Locked decisions (2026-08-13, conversation with operator):**

- Electron shell AROUND the existing Agent core — WsConnection, trigger server
  (:3001), LiveConfig, agentMessages and their 31 tests stay the working core;
  the desktop app hosts them, it does not rewrite them.

- The GUI configures the BOOTSTRAP fields locally (WS URL, token, dslrBooth
  password, ports) — replacing hand-editing `.env` on the booth PC. This is a
  sanctioned refinement of D-17's wording: D-16/D-17's threat model forbids
  REMOTE writes to bootstrap config, and that stays absolute — the CMS pull
  path still applies the four safe fields in memory only. A local GUI on the
  booth PC itself is the same act as walking to the machine and editing
  `.env`, which is exactly the recovery path D-16 preserves.

- The remote-config contract (config_request / config / reload_config, the
  allow-lists on both sides) is UNTOUCHED.

- The booth kiosk popup stays retired (D9-07) — the desktop app does not
  revive it.

Success criteria:

1. Double-clicking one installed application starts the Agent — no terminal,
   no working-directory discipline, no hand-written `.env`

2. First run with no configuration opens a setup form, not a crash; the
   connection can be started, stopped and restarted from the window

3. Connection state, dslrBooth reachability, and recent log lines are visible
   in the window; the app can minimize to the system tray and optionally
   start with Windows

4. The four CMS-editable fields still arrive by pull and apply in memory
   (UI-02 regression pin); local GUI edits of bootstrap fields take effect
   without reinstalling

5. A build produced on this Linux machine installs and runs on the Windows
   booth PC (or the researched fallback — portable zip — does, with the
   installer path documented as the gap)

**Requirements:** extends UI-02. **Mode:** mvp
**Depends on:** Phase 3 (Agent link), Phase 8 (remote config)

**Story:** As a booth operator, I want to start and configure the Agent from a window on the booth
PC, so that running a photo booth never depends on remembering a terminal command.

**Plans:** 3/4 plans executed

Plans:

**Wave 1**

- [x] 10-01-PLAN.md — `createAgent()` with a real lifecycle: nothing bound until `start()`, the
  `start_session` branch moved to a seam a test can drive, an error seam so an occupied trigger port
  is a message rather than a crash, one config validator for both entry points, and a status
  snapshot carrying no credentials (D10-01, D10-03; UI-02, SC-2, SC-4)

**Wave 2** *(blocked on Wave 1)*

- [x] 10-02-PLAN.md — The Electron shell end to end: user-data config store with the
  no-secret-reaches-the-renderer contract, IPC-only surface, isolated sandboxed window, settings form
  and Start/Stop, the four CMS-safe fields applying live through `LiveConfig.apply()`, and both build
  paths coexisting (D10-01, D10-02, D10-03; UI-02, SC-1, SC-2, SC-4)

**Wave 3** *(blocked on Wave 2)*

- [x] 10-03-PLAN.md — The operator surface: one-click import of the booth PC's existing `.env`,
  per-field save errors, status panel with dslrBooth reachability, a bounded masked log tail, tray
  with close-to-tray, launch auto-start and start-with-Windows (D10-02, D10-04; UI-02, SC-1, SC-2,
  SC-3, SC-4)

**Wave 4** *(blocked on Wave 3)*

- [ ] 10-04-PLAN.md — Windows artifacts built on this Linux machine in the packaging project's Wine
  image, the packaging invariants pinned by test, the Agent's own operations runbook including the
  honest unsigned-application experience, and the blocking human gate on the real booth PC (D10-01;
  UI-02, SC-1, SC-3, SC-5)

### Phase 11: Retake & Approval Anchor

**Goal:** A guest who retakes never loses their session, never receives the
photo they rejected, and never has the next guest called up while they are
still at the booth. Phase 7 built the attribution machinery on one assumption
that three live measurements on 2026-08-18 falsified: that a retake happens
inside the capture phase. It does not — the sharing-screen Retake is a NEW
dslrBooth session (`session_end` → `session_start`), and every attempt, kept
or discarded, produces its own composite and its own fotoshare `print` upload.
Today that means the guest is dropped at the first `session_end`, the job is
completed on the discarded composite, the rejected URL is sent, and the real
one is swallowed silently. Evidence: `07-EVIDENCE-dslrbooth-triggers.md` §C/D/E,
conclusions 7–14.

**Operational precondition, locked by the operator 2026-08-18:** auto-print is
OFF on every booth. Only then does `printing` fire once, on the kept attempt,
after the guest presses print — the single trigger in dslrBooth's vocabulary
that distinguishes "kept" from "discarded".

**Locked decisions (2026-08-18):** see `11-CONTEXT.md` D11-01 … D11-10. In
one line each: `session_start`/`session_end` open and close an *attempt* under
the job (D11-01); `processing_start` opens/overwrites the pending-print slot,
`printing` approves (D11-02), but only inside an open attempt AND for that
attempt's own composite — gallery reprints are ignored (D11-03); print uploads
only record the URL, never send (D11-04); one finalize gate with three doors —
printing / grace timer / operator (D11-05); `session_end` of an unapproved
attempt starts `RETAKE_GRACE_MS`=20 s instead of releasing, a new
`session_start` inside it is the retake (D11-06); composite = last `\Prints\`
param, no hardcoded `param5` (D11-07); CMS "end this guest" button (D11-08);
`SESSION_SUMMARY` gains `attempts=` `approved_by=` (D11-09); the retake test is
rewritten from the measured sequences (D11-10).

Success criteria:

1. Sequence C/D replayed against the service with guest B queued: A receives
   exactly one notification carrying the LAST attempt's URL; B is not announced
   or dispatched before A's `printing`; `SESSION_SUMMARY job=A … attempts=2
   approved_by=printing`

2. Sequence E (gallery reprint, no `session_start`) finalizes nothing and logs
   why — including when it happens while another guest's attempt is open

3. An unapproved `session_end` with no following `session_start` finalizes
   after `RETAKE_GRACE_MS` with the last held URL (`approved_by=grace`); a
   guest who presses print waits 0 s

4. The CMS shows and acts on "end this guest" while a booth is busy or in
   grace (`approved_by=operator`)

5. No `no usable composite path` warning on either the 4-shot or the 1-shot
   layout; every new "ignored" branch writes one `info` line — no silent branch
   is added and the existing silent `resolvePendingPrint === false` branch is
   removed

6. Live booth gate in `11-CONTEXT.md` <verification> passes on the real booth
   with auto-print off (retake + queued second guest; unapproved walk-away;
   gallery reprint during another guest's session; operator end)

**Requirements:** re-opens BTH-*/NOT-01 attribution; extends AGT-04 handling.
**Depends on:** Phase 7 (registry, `current_job_id`), Phase 8 (CMS auth/IP gate).
**Does not touch:** `dslrbooth-agent` (Phase 7 D-05 held; `/api/cancel` deferred).

**Story:** As a guest, I want to retake my photo and still get exactly the one
I kept, without the next person being called up while I'm still there.

**Plans:** 4/5 plans executed / 15 tasks / 4 waves — planned 2026-08-18, plus one gap-closure
plan (11-06) executed 2026-08-18 outside the original wave structure, spanning both
`mirror-request` and `dslrbooth-agent`

> Tracer-first. The suite is deliberately RED between 11-01 and 11-02: nine existing test files
> pin the retired single-anchor and send-on-upload model (`11-RESEARCH.md` §Common Pitfalls), and
> 11-02 exists so that list is worked through in one plan rather than discovered one red file at a
> time. Baseline measured 2026-08-18 at HEAD `9092729`: 82 files / 967 tests green in 27.8 s.
> One superseded mechanism is retired on the record: Phase 7's release-fallback timer loses its
> only trigger site when the finalize gate completes and releases in one act (D-02 as a principle
> is unchanged; the bounds move to the grace timer and the session timer).

Plans:

**Wave 1**

- [x] 11-01-PLAN.md — Tracer: measured sequence D end to end with guest B queued — the persisted
  attempt (`booth_state.attempt_open`/`attempt_no`), the composite/approval anchor split, the
  stem-compared `printing` guard, write-only uploads, the one idempotent `finalizePendingPrint`
  gate, `RETAKE_GRACE_MS` and the grace window, `extractCompositePath` replacing the `param5`
  hardcode, and the two new summary fields (D11-01…D11-07, D11-09, D11-10; BTH-01, BTH-02,
  NOT-01, AGT-04; SC-1, SC-3, SC-5) — complete 2026-08-18, `11-01-SUMMARY.md`, commits `8835f29`/
  `4615d04`/`fe897ac`. Suite deliberately RED (71/907, was 82/967) — 12 legacy files owned by 11-02.

**Wave 2** *(blocked on Wave 1)*

- [x] 11-02-PLAN.md — The suite rewrite: ten existing test files moved off "a composite completes
  the job" and "an upload sends the photo" with no case silently dropped, plus the single-send-site
  invariant asserted against the source (D11-02, D11-04, D11-05, D11-07, D11-09, D11-10)

**Wave 3** *(blocked on Wave 2)*

- [x] 11-03-PLAN.md — The operator door: `GET /cms/booth` and `POST /cms/api/booth/release` behind
  the existing address and session gates, the first CMS-reachable queue mutation in this codebase,
  through one narrow link that holds no store handle (D11-05 door 3, D11-08; BTH-01, BTH-02; SC-4)

- [x] 11-04-PLAN.md — The branches the tracer did not walk: sequence E in both shapes, the
  copy-suffix composite from evidence 15, the auto-print-ON degradation pinned as a named case,
  three-door idempotency, and every ignore branch proved to log exactly once (D11-03, D11-04,
  D11-05; SC-2, SC-5)

**Wave 4** *(phase gate, blocked on Wave 3)*

- [ ] 11-05-PLAN.md — DEPLOYMENT §3/§7/§9/§11/§12 with auto-print OFF promoted to a numbered setup
  step, OPS-RUNBOOK §14 plus §3/§5/§6, and the blocking five-scenario live booth gate (D11-03,
  D11-05, D11-06, D11-08, D11-09; SC-6)

**Gap closure (found on a live booth run, outside the original wave structure)**

- [x] 11-06-PLAN.md — the live 2026-08-18 11:22 defect: the first `session_start` of every
  dispatched session raced `dslrbooth-agent`'s own `activeJobId` stamp and reached the server
  with `jobId: undefined`, so `attempt_no` never reached 1 and a real retake finalised on the
  guest's REJECTED photo via the grace door. Fixed in both repos — `mirror-request`'s
  `onAgentEvent` now falls back to the booth's own binding (`current_job_id`, D-06) when the
  Agent supplies nothing; `dslrbooth-agent`'s `commands.ts` now stamps `activeJobId` before
  calling the dslrBooth API that can fire the race, not after. Complete 2026-08-18,
  `11-06-SUMMARY.md`, commits `ef14c2a`/`b4259cb`/`d5f99f9`. The Agent fix requires a rebuild
  and reinstall on each booth PC before it takes effect; the server fix alone is sufficient to
  stop the guest receiving the rejected photo in the meantime.

## M9: Event Resilience

### Phase 12: Event Resilience (imported plan — audit 2026-08-21)

**Req:** BTH-01..02, QUE-02..04, NOT-01
**Source:** audit of the 2026-08-21 production event — 71 composites shot, 23 recorded.
Root causes traced live: orphan grace timer closed 3 guests mid-capture; the
delivering-late branch left `queue_job` at `no_photo` with the photo on the wall;
agent_nak retries (3×7s) always lost to the booth's ~41s return-to-start; 38 unbound
walk-up sessions were dropped end-to-end after the queue drained at 18:18; the WS link
is fire-and-forget in both directions. D-04 superseded in part (07-CONTEXT.md) to allow
anonymous walk-in photo history — notifications for unbound sessions stay forbidden.

**Plans:**
- 12-01: Server hotfixes — orphan-grace guard, late-delivery promotion, sendCommand
  failure requeue, recovery sweep without retry charge (F1/F2/F6/F7/F8) —
  **complete 2026-08-23** (`12-01-SUMMARY.md`; commits `372dad6`, `30301fb`,
  `6e63c5e`, `90fc4ea`, fixture alignment `f9dcd44`)
- 12-02: Server resilience — walk-in photo capture (supersedes D-04 in part),
  agent_nak dispatch backoff without retry charge, grace postponement while the
  Agent is offline (F3/F4/F5) — **complete 2026-08-23**
  (`12-02-SUMMARY.md`; commits `6d2c1a1`, `b8c0b53`, `ef09206`, replay correction
  `946309a`)
- 12-03: Agent — start_session retry-until-ready, durable event outbox with
  event_id ack/dedup on the server side (A1/A2); server half is
  backward-compatible and deploys first — **complete 2026-08-23**
  (`12-03-SUMMARY.md`; commits `a6307e9`, `e2f9744`, `3b23cc9`)

**Success:**
1. A stale session_end arriving before any session_start for the bound job opens no
   grace window and closes nothing (the three 2026-08-21 no_photo-at-20s cases replay green)
2. A print upload landing after a no_photo close promotes the job to completed —
   `/status/:jobId` and the wall never disagree again
3. A print upload with no bound job lands in event_photo as a WALKIN- row, reaches
   the slideshow, and sends no notification
4. An agent_nak "not on the start screen" spends no retry and re-dispatches with
   backoff; 8 consecutive busy-naks fail the job as booth_busy_timeout
5. With the Agent offline, no grace window can finalize a job; recovery and failed
   sends requeue without charging the guest's retry budget
6. Agent replays outboxed events after a reconnect; the server acks and dedups by
   event_id; a 60s network cut mid-session loses no photo

## v1.1 — Production Hardening & Audit Closure

**Req:** 58 REQ-ID (`.planning/REQUIREMENTS.md` § "v1.1 Requirements"): MEA-01..06, OPS-01..04, STO-02..07, PHO-01..06, QUE-05..09, BTH-03..06, ING-04, CMS-06..08, NOT-03..05, OBS-01..05, AGT-06..12, DOC-01..05, VAL-01..03
**Nguồn:** `.planning/AUDIT-2026-10-02-architecture.md` (C1-C3, H1-H9, M1-M12, L2/L3/L6) và `.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md` (C4′, H10, §5-§7)
**Status:** Planned — roadmap tạo 2026-10-02; Phase 13 là phase kế tiếp

Mọi phase dưới đây đóng một phát hiện **đã được đo**: không thêm tính năng mới, không đổi kiến trúc nền tảng. Audit §8 chứng minh cả 3 Critical và 10 High đều là `Fix implementation` — điểm nghẽn thật là cái máy ảnh (~60 khách/giờ), còn phần mềm đo được **59,1 đăng ký/giây** ở `synchronous=FULL` với ingestion nguyên tử, thừa **~3.500 lần** (hiệu chỉnh 2026-10-04 bằng số đo của 14-04; audit gốc ghi 141-152 ở NORMAL và con số đó không tái hiện được — NORMAL đo lại hôm nay chỉ 65,9/giây). Đánh số tiếp từ v1.0 (kết thúc ở Phase 12) nên v1.1 là Phase 13-20; `999.1` và `999.2` vẫn là backlog ở cuối file. Mỗi tiêu chí thành công nêu đúng con số audit đã đo, để sau phase có thể đo lại chính con số đó.

**Phases (v1.1):**

- [ ] **Phase 13: Operator Gate** - Đo sáu thứ chưa ai đo trên booth thật; service tự lên sau reboot; secret và PII không còn world-readable
- [x] **Phase 14: Durability & Integrity** - `synchronous = FULL`, ingestion nguyên tử, backup tự động, `schema_version`, retention theo cặp
- [ ] **Phase 15: Photo Pipeline Integrity** - Upload về muộn không gán sai khách (C4′); bản sao bytes local; retry resolve; allow-list host; cảnh báo upload ùn
- [ ] **Phase 16: Queue Safety & Scope** - TTL và dọn 136 job cũ; phạm vi sự kiện; operator thấy và huỷ được hàng chờ; phân loại NAK; khoá booth
- [x] **Phase 17: Delivery Reliability** - Retry gửi ảnh ~5 phút; sweep có `LIMIT`; kênh alert riêng; đối chiếu `completed` với notification và ảnh trong `/health`; gửi lại từ CMS
- [ ] **Phase 18: Agent Transport & Observability** - Đóng 3 gap của Phase 12; replay và ack đúng; chỉ gửi trigger cần dùng; trigger server loopback; `/health` biết ingestion chết
- [ ] **Phase 19: Docs, Runbook & Cleanup** - Sửa claim `/api/cancel`; bảng retention; runbook retake và chuỗi lỗi; `web-slide` không `npm start` được
- [ ] **Phase 20: Live-Booth Validation Gate** - Năm kịch bản retake và UAT bước 8/9/10 trên booth thật; assertion runtime khi vendor đổi hành vi retake

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 13. Operator Gate | 0/5 | Planned | - |
| 14. Durability & Integrity | 7/7 | Complete (OPS-04 một phần) | 2026-10-05 |
| 15. Photo Pipeline Integrity | 4/7 | Not started |  |
| 16. Queue Safety & Scope | 0/TBD | Not started | - |
| 17. Delivery Reliability | 5/5 | Complete (CMS-08 chờ UAT) | 2026-10-05 |
| 18. Agent Transport & Observability | 9/9 | Not started |  |
| 19. Docs, Runbook & Cleanup | 6/7 | Complete (DOC-01, DOC-03 một nửa - chờ MEA-01) |  |
| 20. Live-Booth Validation Gate | 0/TBD | Not started | - |

**Phủ requirement và phụ thuộc** (khớp `## v1.1 Traceability` trong REQUIREMENTS.md; 58/58 đã map, không REQ nào mồ côi hay trùng):

| Phase | Requirements | Số REQ | Phụ thuộc |
|-------|--------------|--------|-----------|
| 13 | MEA-01..06, OPS-01..03 | 9 | Không — cổng chặn 15, 16, 19 |
| 14 | OPS-04, STO-02..07 | 7 | Không — song song được với 13 |
| 15 | PHO-01..06 | 6 | 13 (chặn: PHO-01 ← MEA-02) |
| 16 | QUE-05..09, BTH-03..06, ING-04, CMS-06..07 | 12 | 13 (chặn: BTH-05 ← MEA-01, BTH-06 ← MEA-04) |
| 17 | NOT-03..05, CMS-08, OBS-01..03 | 7 | Không — song song được với 13 |
| 18 | AGT-06..12, OBS-04 | 8 | Không — song song được với 13; chặn mềm duy nhất: AGT-12 ← MEA-06 |
| 19 | DOC-01..05 | 5 | 13 (chặn: DOC-01 ← MEA-01) |
| 20 | VAL-01..03, OBS-05 | 4 | Tất cả (13-19) |

**Việc có điều kiện — số đo của Phase 13 quyết định phase sau làm gì.** Một REQ không được kích hoạt thì **không bị xoá**: Traceability ghi `N/A — MEA-xx` kèm số đo là bằng chứng.

| Số đo (Phase 13) | Kết quả | Hệ quả |
|---|---|---|
| MEA-02 — `file_upload.param1` | Có tới Agent và trỏ vào `\Prints\` khi `param3='print'` | PHO-01 làm nguyên văn (gán theo `compositeStem(param1)`); PHO-02 không kích hoạt |
| | Không tồn tại | PHO-02 là đường dự phòng (Agent xoá `activeJobId` khi `session_end`, server từ chối upload không định danh được); PHO-01 không làm được như đã viết |
| MEA-01 — phiên bản dslrBooth | Đủ phiên bản mà `/api/cancel` chạy đúng | BTH-05 làm; DOC-01 sửa claim v8.3.0 / v8.2.0 bằng số này. **Đính chính 2026-10-11:** không có lựa chọn nào giữa hai phiên bản — release notes của hãng ghi `/api/cancel` ở v8.3.0 (2026-08-10; https://dslrbooth.com/releases/lumabooth_windows/, đọc 2026-10-11), nên MEA-01 chỉ quyết định booth có ở hoặc trên v8.3.0 hay không; phiên bản chạy thật trên booth là marker hoãn MEA-01, điền lại ở hàng UAT `A-14` / `19-05-PLAN.md` |
| | Thấp hơn | BTH-05 `N/A`; trần thiệt hại vẫn là `SESSION_TIMEOUT_MS` 300 giây |
| MEA-04 — `/api/lockscreen/show` | PIN → `The booth is locked` → mở lại được bằng tay | BTH-06 làm (kèm quyết định fail-open hay fail-closed khi Agent mất kết nối) |
| | Không | BTH-06 `N/A` |
| MEA-06 — máy khác mở `:3001/display` | Không có | AGT-12: cả trigger server bind `127.0.0.1` |
| | Có | AGT-12: tách hai cổng — trigger chỉ loopback, `/display` giữ `0.0.0.0` + allow-list |
| MEA-03 — Sharing Status baseline | — | Câu chữ cảnh báo của PHO-06 và runbook (DOC-03) |
| MEA-05 — `/api/share/email` | — | Không REQ v1.1 nào tiêu thụ; đóng câu hỏi mở của REFERENCE §5 cho milestone sau |

**Ràng buộc thứ tự giữa các phase** (từ audit; không đổi phạm vi REQ nào):

- **Không Agent nào được nối vào service production trước khi QUE-06 (Phase 16) đã dọn hàng chờ.** OPS-01 (Phase 13) làm service sống lại, poller không có phạm vi sẽ nạp thêm đăng ký, và lần kết nối đầu tiên của Agent là lúc `tick()` dispatch toàn bộ job cũ vào một buồng trống (`DEPLOYMENT.md` §12: "không còn job nào 'queued' trước khi Agent kết nối"). Vì vậy các phép đo của Phase 13 phải làm được mà không cần link tới service production.
- OPS-04 (Phase 14) sinh file backup mới; chúng phải mang quyền của OPS-03 (`-rw-------` trong thư mục `drwx------`), nếu không bước `stat` của Phase 13 hồi quy ngay lần backup đầu.
- STO-02 và STO-07 (Phase 14) đi cùng một đợt: `synchronous = FULL` làm mỗi commit tốn một fsync, nên bỏ write transaction vô điều kiện 4 lần/giây của `tick()` trước khi nhân nó với fsync.
- Thay đổi phía Agent (AGT-06, AGT-08, AGT-11, AGT-12, và PHO-02 nếu kích hoạt) cần build lại installer và cài lại trên từng máy booth; nửa phía server tương thích ngược và deploy trước — cùng quy ước đã dùng ở 12-03.
- Thứ tự mềm: STO-04 (`schema_version`) nên đáp trước khi Phase 15/16 thêm cột; Phase 19 viết sau Phase 14-17 để runbook khớp hành vi đã giao. Hai điều này là ưu tiên xếp lịch, không phải phụ thuộc cứng.

### Phase 13: Operator Gate

**Goal:** Biến sáu câu hỏi chưa ai đo trên booth thật thành sáu số đo có ghi chép, và đưa host về trạng thái "reboot không làm mất service, người lạ không đọc được secret". Hai quyết định nặng nhất của v1.1 — gán upload ảnh theo `param1` hay phải xoá `activeJobId`; có dùng được `/api/cancel` và khoá màn hình hay không — đang kẹt ở cùng một chỗ: dự án chưa bao giờ ghi lại phiên bản dslrBooth đang chạy và chưa bao giờ nhìn thấy `file_upload.param1`. Phase này chặn Phase 15, 16 và 19 cho tới khi có số.

**Source:** REFERENCE §5, §6.1-§6.6; audit C2, H4
**Requirements:** MEA-01, MEA-02, MEA-03, MEA-04, MEA-05, MEA-06, OPS-01, OPS-02, OPS-03
**Depends on:** Nothing (phase đầu của v1.1)

Hiện trạng đo được 2026-10-02: `pm2 list` trả bảng rỗng trong khi PM2 God Daemon (pid 647718) chạy từ Sep 30; `ecosystem.config.js` đặt `max_restarts: 10`, `restart_delay: 2000`; `data/extension-service.sqlite-wal` còn sót 4.1 MB so với DB 155 KB (lần đóng cuối không sạch); `.env` — giữ `DB_PASSWORD`, `AGENT_WS_TOKEN`, `WEBHOOK_HMAC_SECRET`, `CMS_PASSWORD_HASH` — là `-rw-rw-r--`, còn file SQLite và 10 bản backup là `-rw-r--r--`.

Đây là phase vận hành, không phải phase mã nguồn: cần `sudo` trên host (OPS-01) và một người đứng ở máy booth (MEA-01..06), nên các plan là checkpoint của người chứ không phải task tự chạy. Đo MEA-02 bằng cách nào — dòng log tạm ở Agent, hay một listener tạm thay Agent trên URL Triggers của dslrBooth — là việc của plan; ràng buộc là việc đo không được cần Agent nối vào service production (xem ràng buộc thứ tự đầu tiên ở đầu mục v1.1). MEA-04 và MEA-05 là gọi thẳng API dslrBooth từ máy booth.

**Success Criteria** (what must be TRUE):
  1. Sau `sudo reboot` máy chủ, `pm2 list` hiện `mirror-service` ở trạng thái `online` mà không ai chạy lệnh nào, và `curl localhost:3002/health` từ loopback trả 200 (OPS-01). Hôm nay: bảng rỗng.
  2. `ecosystem.config.js` không còn `max_restarts: 10` — giới hạn được nâng kèm `exp_backoff_restart_delay` — và một kiểm tra định kỳ trên loopback gọi `/health`, nên một service chết được phát hiện bằng `/health` chứ không bằng việc PM2 đã bỏ cuộc: dừng service thủ công thì kiểm tra đó báo trong một chu kỳ (OPS-02).
  3. `stat -c '%A %n'` trả `-rw-------` cho `mirror-request/.env`, `data/extension-service.sqlite*` và mọi file trong `data/backups/`, và `drwx------` cho `data/`, `data/backups/`, `logs/` — thay cho `-rw-rw-r--` và `-rw-r--r--` đo 2026-10-02; bước đặt quyền có trong checklist `DEPLOYMENT.md` §12; service vẫn khởi động và ghi được DB sau khi siết quyền (OPS-03).
  4. `.planning/phases/13-operator-gate/13-MEASUREMENTS.md` ghi, từ máy booth thật: phiên bản dslrBooth (About) kèm bằng chứng auto-update đã tắt (MEA-01); bộ key đầy đủ của một payload `file_upload` thật, nói rõ `param1` có tới Agent không và có trỏ vào `\Prints\` khi `param3='print'` không (MEA-02); ảnh chụp `Settings → Sharing Status → Uploads` ở trạng thái bình thường — "0 pending" trông thế nào (MEA-03).
  5. Cùng file ghi: `/api/lockscreen/show` với PIN rồi `/api/start` trả đúng `The booth is locked`, và booth mở lại được bằng tay tại chỗ (MEA-04); `/api/share/email` gửi đúng ảnh của phiên vừa chụp, kèm số đo có đẩy một upload đang pending đi nhanh hơn không (MEA-05); có hay không máy khác mở `http://<booth-ip>:3001/display` (MEA-06). Mỗi số đo của MEA-01, MEA-02, MEA-04, MEA-06 kết thúc bằng một dòng **quyết định** gọi tên REQ mà nó mở hoặc đóng (bảng "việc có điều kiện" ở đầu mục v1.1).

**Plans:** 5 plans

Plans:
- [ ] 13-01-PLAN.md — tracer: MEA-01 (phiên bản dslrBooth + auto-update) tạo hợp đồng artifact `13-MEASUREMENTS.md`, rồi MEA-03 (baseline Sharing Status, ghi bằng chữ) và MEA-06 (`:3001/display` từ máy khác)
- [ ] 13-02-PLAN.md — OPS-02 nửa cấu hình (`max_restarts: 50` + `exp_backoff_restart_delay`) và OPS-03 nửa quyền (`600`/`700`, không xoá bản backup nào) + bước `chmod` vào `DEPLOYMENT.md` §12
- [ ] 13-03-PLAN.md — MEA-02 capture: listener thô làm proxy trong suốt trên `127.0.0.1:3011`, một lượt chụp dump cả 10 loại trigger, và trả URL Triggers về Agent bằng một task riêng có kiểm chứng
- [ ] 13-04-PLAN.md — MEA-02 verdict ba nhánh (PHO-01 / PHO-01 sau sửa Agent / PHO-02) + xoá log thô, MEA-04 (`/api/lockscreen/show` → `The booth is locked`), MEA-05 (`/api/share/email`)
- [ ] 13-05-PLAN.md — OPS-01: `pm2 startup systemd` + reboot THẬT với hai guard của D-06 (`queued` và tổng `retries` không đổi), OPS-02 nửa phát hiện (watchdog `/health` mỗi phút, đã chứng minh fire), OPS-03 chứng minh service vẫn ghi được DB

Thứ tự wave: 1 → `13-01`; 2 → `13-02` và `13-03` (song song, hai máy khác nhau);
3 → `13-04`; 4 → `13-05`. Wave 4 đứng sau toàn bộ khối MEA **có chủ ý**: `13-05`
là plan duy nhất khởi động Extension Service, nên ràng buộc "không Agent nào được
nối vào service production trước QUE-06" được bảo đảm bằng chính đồ thị phụ thuộc,
không bằng một lời nhắc.

### Phase 14: Durability & Integrity

**Goal:** Mọi thứ service đã báo "đã ghi" vẫn còn sau mất điện, mất đĩa hay crash giữa chừng. Ba chỗ mà bảo đảm đó hôm nay không đúng đều đo được: `PRAGMA synchronous` đọc `1` (WAL + NORMAL — an toàn trước `pm2 restart`, không an toàn trước mất điện); đường nạp đăng ký là ba câu lệnh rời (`upsertRegistration → markProcessed → enqueueJob`) nên crash ở giữa làm mất khách im lặng, tới 50 khách mỗi batch `LIMIT 50`; và điểm hồi phục gần nhất của toàn bộ state là một bản backup chép tay ngày 2026-08-21, nằm cùng đĩa.

**Source:** audit C3, H1, H2, M3, M6b, M7, §8.7 (`schema_version`)
**Requirements:** OPS-04, STO-02, STO-03, STO-04, STO-05, STO-06, STO-07
**Depends on:** Nothing (không chờ phase nào của v1.1)

Cùng nhóm là bốn khoản dọn nhỏ mà audit xếp "rẻ, không đụng kiến trúc": `schema_version` thay cho 15 nhánh `PRAGMA table_info` + `if` (càng để lâu càng đắt); script retention xoá `registration` và `queue_job` theo cặp, vì xoá lẻ làm job mồ côi và notification `failed` vĩnh viễn; purge `agent_event_replay` định kỳ thay vì chỉ lúc khởi động; và bỏ write transaction mà `tick()` mở 4 lần/giây vô điều kiện.

Ghi chú cho plan: (1) OPS-04 phải tạo backup bằng `.backup`/`VACUUM INTO`, không phải `cp` — `cp` một DB WAL đang mở cho bản không nhất quán; nơi đến (đĩa hay host khác) là một quyết định của operator. (2) STO-04 giữ D-14: không DROP, không recreate table, không đụng dữ liệu; vì SQLite không thêm được FK bằng `ALTER TABLE`, STO-05 là script chứ không phải ràng buộc schema. (3) STO-06: cửa sổ purge phải luôn lớn hơn `MAX_AGE_MS` của outbox (24 giờ) — 48 giờ hiện tại là đúng, đừng hạ. (4) STO-07: đừng dời `sweepPendingPrints()` khỏi đầu `tick()` — comment ở đó giải thích vị trí đó là load-bearing.

**Success Criteria** (what must be TRUE):
  1. `PRAGMA synchronous` đọc `2` qua chính kết nối mà `LocalStore` mở (hôm nay đọc `1`; PRAGMA này thuộc kết nối chứ không lưu trong file, nên đo qua `better-sqlite3` chứ không qua `sqlite3` CLI), và một test khẳng định điều đó trên một store vừa mở (STO-02).
  2. Một lỗi chèn vào giữa các bước nạp đăng ký, ngay sau `markProcessed`, không để lại `processed_id` nào thiếu `queue_job` tương ứng: store có đủ registration + processed id + job, hoặc không có gì, và poll kế tiếp nạp khách đó đúng một lần; poller và `/on-register` dùng chung một `LocalStore.ingestRegistration()` (STO-03).
  3. Trong một chu kỳ backup, một bản `.backup`/`VACUUM INTO` mới xuất hiện ở đĩa hoặc host khác với DB gốc, `PRAGMA integrity_check` trả `ok` trên bản đó, N bản gần nhất được giữ luân phiên, và điểm hồi phục gần nhất không còn là 2026-08-21; khôi phục thử bản đó vào một thư mục tạm cho số dòng khớp DB gốc lúc backup; file backup mới là `-rw-------` (OPS-04).
  4. `schema_version` tồn tại; `SELECT MAX(version) FROM schema_version` trên một bản copy của DB production trả đúng số migration cuối, và chạy migrate lần hai không đổi byte dữ liệu nào; 15 nhánh `PRAGMA table_info` + `if` trở thành danh sách migration có định danh và thứ tự (STO-04).
  5. Script retention chạy trên bản copy production cho 0 `queue_job` mồ côi và không sinh `notification_record` `failed` vì `registration not found` (STO-05); `agent_event_replay` được purge định kỳ — hàng cũ hơn cửa sổ biến mất khi process chạy liên tục không restart, không chỉ lúc khởi động (STO-06); và khi không có dòng `pending_print` ở `awaiting`, `tick()` không mở write transaction nào trong 10 giây quan sát, so với 4 giao dịch/giây ≈ 40 hôm nay (STO-07).

**Plans:** 7/7 plans executed

Plans:
- [x] 14-01-PLAN.md — OPS-04: backup tự động bằng `VACUUM INTO` trên kết nối readonly, ra đích ngoài repo ở mode 600/700, rotation N bản, kèm khôi phục thử có so số dòng
- [x] 14-02-PLAN.md — STO-06: purge `agent_event_replay` theo chu kỳ trong khi process chạy, cửa sổ 48h vẫn rộng hơn `MAX_AGE_MS` 24h của outbox Agent
- [x] 14-03-PLAN.md — STO-07: cổng `SELECT COUNT` trước `expirePendingPrints()`, đo trước/sau trên một instance tách biệt chạy bản copy
- [x] 14-04-PLAN.md — STO-02: `synchronous = FULL` đọc lại qua chính kết nối `LocalStore`, kèm đo lại thông lượng (D-07)
- [x] 14-05-PLAN.md — STO-04: `schema_version` + danh sách migration có định danh, chứng minh "migrate lần hai không đổi byte" bằng hash
- [x] 14-06-PLAN.md — STO-03: `LocalStore.ingestRegistration()` một transaction cho cả hai đường nạp, chứng minh bằng lỗi chèn vào giữa
- [x] 14-07-PLAN.md — STO-05: script retention xoá `registration` + `queue_job` theo cặp, `event_photo` được giữ

### Phase 15: Photo Pipeline Integrity

**Goal:** Ảnh của một khách chỉ đến đúng khách đó — hoặc không đến ai, và không bao giờ đến người khác — và bản gốc nằm trên đĩa của mình thay vì chỉ là một URL của bên thứ ba. C4′ là phát hiện nặng nhất của audit: `file_upload` bắn lúc upload *hoàn tất* (có thể 30 phút sau khi chụp, vì dslrBooth có hàng đợi upload bền và tự retry), Agent đóng dấu `activeJobId` lúc event tới và không bao giờ xoá nó, nên một upload về muộn bị gán cho khách đang đứng ở booth và hệ thống **gửi ảnh người này cho người khác**.

**Source:** REFERENCE §3, §4 (C4′, H10), §7.4; audit §7 (H7, H8, M9)
**Requirements:** PHO-01, PHO-02, PHO-03, PHO-04, PHO-05, PHO-06
**Depends on:** Phase 13 (cổng chặn: PHO-01 ← MEA-02; PHO-06 dùng baseline của MEA-03). PHO-03, PHO-04, PHO-05 không đọc số đo nào.

Bằng chứng gián tiếp của C4′: `pending_print` có 12/49 dòng `resolved` mà `photo_url IS NULL` (5 qua `grace`, 1 qua `printing`, 6 trước Phase 11) — đúng hình dạng bước 2 của kịch bản. Cùng chuỗi dữ liệu ảnh: 23/23 `event_photo.photo_url` là `https://fotoshare.co/i/…` và 23/23 `image_url` là `https://cdn-bz-op.fotoshare.co/b/…` — domain mà chính vendor gọi là "legacy" từ v8.1.10 (2026-04-03); `image_url` được resolve đúng một lần (timeout 4 s) rồi bỏ; `photoUrl` chỉ được kiểm "không rỗng" trước khi bền hoá và gửi cho khách; và không có tín hiệu nào cho biết hàng đợi upload của dslrBooth đang ùn hay subscription đã hết.

**Hai nhánh theo MEA-02.** Nhánh A — `param1` tới được Agent và trỏ vào `\Prints\` khi `param3='print'`: PHO-01 làm nguyên văn, gán theo `compositeStem(param1)` đối chiếu `pending_print.composite_path` (`compositeStem()` đã tồn tại và `printing` đã dùng đúng kỷ luật này ở D11-03); PHO-02 không kích hoạt, Traceability ghi `N/A — MEA-02`. Nhánh B — `param1` không tồn tại: PHO-01 không làm được như đã viết, PHO-02 là đường dự phòng (Agent xoá `activeJobId` khi `session_end`, server từ chối `file_upload` không định danh được thay vì đoán), đổi "gửi sai ảnh" thành "không gửi" — yếu hơn hẳn, và verification phải nói rõ điều đó.

Ghi chú cho plan: (1) PHO-03 thêm một asset store trên đĩa (~300 KB/ảnh, ~150 MB cho 500 khách); bản local phải được ghi **sau** khi dòng `event_photo` đã an toàn, trong `try/catch` riêng — cùng kỷ luật `recordPhotoHistory()` ("history fails alone"); việc xoá bản local theo sự kiện (gắn vào `deleteEventPhotos`) là một quyết định cần chốt ở plan (audit H7). (2) PHO-05: allow-list host là một khoá `.env` dạng danh sách, **không hardcode** `fotoshare.co` — ngày LumaBooth đổi domain thì mọi ảnh sẽ bị từ chối ở cổng vào; `isFetchableShareUrl()` (không có host allow-list) và `extractDirectImageUrl()` (thử cả `og:image` và `twitter:image`) đã sẵn sàng cho việc đổi nhà cung cấp — đừng siết chúng. (3) PHO-06 là một suy luận (không có API nào hỏi được trạng thái upload), nên cảnh báo phải tự nhận điều đó.

**Success Criteria** (what must be TRUE):
  1. Replay đúng kịch bản C4′ — khách A đóng `no_photo`, khách B đang đứng ở booth, `file_upload` của A đến muộn — thì ảnh của A không bao giờ được ghi vào `pending_print` của B và không `notification_record` nào của B chứa URL của A (hôm nay bước 5-6 gửi ảnh của A cho B); biến thể booth IDLE với `activeJobId` cũ không còn đẩy ảnh của A lên tường dưới tên "Khách vãng lai". Nhánh A: upload được gán cho A theo `compositeStem(param1)`. Nhánh B: upload không định danh được bị từ chối kèm một dòng log, A vẫn `no_photo` — mất ảnh lộ ra thay vì gửi sai (PHO-01, PHO-02).
  2. Sau mỗi lượt chụp, `data/photos/<jobId>.jpg` tồn tại và `event_photo.image_url` trỏ vào route local; chặn `fotoshare.co` thì tường ảnh vẫn hiện ảnh mới (hôm nay: 0/23 ảnh có bản local, 23/23 phụ thuộc fotoshare.co). Route sniff magic bytes, allow-list 4 kiểu, không dùng `express.static` — dùng lại khuôn `serveUploadedAsset()` (PHO-03).
  3. Một `event_photo` có `image_url` NULL vì resolver timeout 4 s lần đầu được tự điền lại trong một chu kỳ sweep (audit đề nghị 30 s) mà không ai can thiệp; sweep chỉ quét trong cửa sổ `captured_at` giới hạn (1-2 giờ) và có `LIMIT` — một dòng NULL cũ 3 ngày không bao giờ bị quét lại (PHO-04).
  4. Một `photoUrl` không parse được, hoặc có host ngoài allow-list đọc từ `.env`, không được bền hoá và không được gửi: job đi đường `no_photo` thật kèm một dòng log nói lý do (hôm nay chỉ kiểm "không rỗng"); mã allow-list không chứa literal `fotoshare.co` (PHO-05).
  5. Ba job liên tiếp chốt với `photo_url` NULL trong khi `processing_start` vẫn tới bình thường sinh đúng một cảnh báo (hai job thì chưa); cảnh báo ghi rõ đó là suy luận và bảo mở `Settings → Sharing Status → Uploads` trên máy booth để xác nhận (PHO-06).

**Plans:** 4/7 plans executed — 7 wave tuần tự (mọi plan chạm `config.ts`/`queueService.ts`/`localStore.ts` nên không có hai plan nào chạy song song được). Wave 1-5 không đọc số đo nào và chạy được ngay; wave 6 và 7 là hai nhánh của cổng MEA-02 và **đúng một** trong hai thực thi (D-01, D-02), cái kia ghi `N/A — MEA-02`.

Plans:
**Wave 1**
- [x] 15-01-PLAN.md — PHO-05: cổng parse + allow-list host đọc từ `.env` ở cả hai điểm vào `file_upload`

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 15-02-PLAN.md — PHO-03: asset store local có SSRF-hardening + route `/photos/:filename` + `data/photos/` vào `.gitignore`

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 15-03-PLAN.md — PHO-03: vòng đời xoá bytes theo ba đường xoá tay + đảo comment D-10/D-11

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 15-04-PLAN.md — PHO-04: sweeper re-resolve `image_url` có cửa sổ hai cận, `LIMIT` và fail-closed

**Wave 5** *(blocked on Wave 4 completion)*
- [ ] 15-05-PLAN.md — PHO-06: cảnh báo streak "chụp được, upload không ra" với chuỗi riêng (né cạm bẫy OBS-02)

**Wave 6** *(blocked on Wave 5 completion)*
- [ ] 15-06-PLAN.md — PHO-01 **Nhánh A** (cổng MEA-02, `autonomous: false`): gán theo `compositeStem(param1)`

**Wave 7** *(blocked on Wave 6 completion)*
- [ ] 15-07-PLAN.md — PHO-02 **Nhánh B** (cổng MEA-02, `autonomous: false`): một ngưỡng N hai lớp + D-03 bỏ walk-in

### Phase 16: Queue Safety & Scope

**Goal:** Một đăng ký cũ hoặc ngoài sự kiện không bao giờ tới được một booth trống; operator nhìn thấy và đóng được hàng chờ mà không phải `sqlite3 UPDATE` trên production giữa sự kiện; một lỗi cấu hình không đốt ngân sách retry của khách; và booth không có khách thì bị khoá. Đây là phát hiện Critical đầu tiên của audit (C1), cộng bốn phát hiện cùng lớp về hàng chờ và điều khiển booth.

**Source:** audit C1, M2, M8, L2; REFERENCE §1.2-§1.3, §4 (M10, L6), §5
**Requirements:** QUE-05, QUE-06, QUE-07, QUE-08, QUE-09, BTH-03, BTH-04, BTH-05, BTH-06, ING-04, CMS-06, CMS-07
**Depends on:** Phase 13 (cổng chặn: BTH-05 ← MEA-01, BTH-06 ← MEA-04). Phần còn lại của phase không đọc số đo nào, nên plan-phase có thể xếp chúng ở wave đầu.

Bằng chứng của C1: VIEW `photobooth.registrations` chọn mọi ticket `valid` + `completed` của toàn bộ `ets_web`; `registration` và `queue_job` không có `event_id`; job `queued` không bao giờ hết hạn. Đo 2026-10-02: **136** job `queued`, `queued_at` từ 2026-08-27 tới 2026-09-03 — nạp *sau* khi booth ngừng hoạt động (`booth_state.updated_at = 2026-08-21T11:18:18Z`). Lần Agent kết nối kế tiếp, `tick()` dispatch lần lượt cả 136 vào một buồng không có ai: ≈15 phút mỗi job ≈ **34 giờ** booth bị chặn; nhánh xấu hơn là `grace` chốt từng job có `photo_url` và 136 người mua vé thật nhận email kèm ảnh của một buồng trống. CMS chỉ đọc `getQueueLength()` — một con số, đang là 136 mà không cảnh báo nào. Cùng lớp: mọi NAK ngoài `not on the start screen` đều tiêu retry của khách kể cả lỗi cấu hình vĩnh viễn (`Incorrect password` ×2, `Cannot GET /api/start` ×1, `ECONNREFUSED` ×1 trong DB production); `busyNakCounts` nằm trong RAM nên restart lặp làm job quay vòng vô hạn; `mirrorReceiver` mặc định `mode:'standard'`, không phải mode hợp lệ của dslrBooth.

**Có điều kiện (Phase 13).** BTH-05 chỉ chạy nếu MEA-01 cho thấy dslrBooth trên booth đủ phiên bản mà `/api/cancel` chạy đúng (repo ghi v8.3.0, release notes liệt kê v8.2.0 — DOC-01 giải quyết; **Đính chính 2026-10-11:** vế "release notes liệt kê v8.2.0" là sai — trang của hãng ghi `/api/cancel` ở v8.3.0, nên repo và hãng khớp nhau và MEA-01 chỉ xác định booth có đạt v8.3.0 hay chưa; xem Phase 19); nếu không, ghi `N/A — MEA-01` và trần thiệt hại vẫn là `SESSION_TIMEOUT_MS` 300 giây. BTH-06 chỉ chạy nếu MEA-04 thành công; và dù chạy, trạng thái mặc định khi Agent mất kết nối (fail-open hay fail-closed) là quyết định vận hành cần chốt ở plan — fail-closed mà không ai ở booth để mở thì booth chết.

Ghi chú cho plan: (1) QUE-05 và QUE-06 đi đầu (audit §6.1 mục 1, ~nửa ngày); QUE-06 phải chạy xong trước lần Agent kết nối đầu tiên vào service production. (2) QUE-07 có hai lối với giá khác nhau: thêm điều kiện sự kiện vào VIEW (phá hợp đồng 6 cột `REGISTRATIONS_VIEW_COLUMNS`, cần DDL trên MySQL — tức một cửa sổ cutover kiểu Phase 6) hoặc chặn `enqueueJob()` khi `active_event` rỗng; chọn ở plan — TTL chỉ là băng, đây mới là lời giải gốc. (3) Ranh giới D-01: CMS-06 chỉ đọc nên không phá "CMS không ghi vào queue"; CMS-07 cố ý vượt nó (audit C1 đề xuất 4) — dùng lại khuôn Phase 11 đã đặt cho cửa operator, một link hẹp không giữ store handle, cùng khuôn gõ-tay-xác-nhận của `deleteEventPhotos`. (4) BTH-03: so khớp chuỗi lỗi của vendor là một hợp đồng vendor có thể đổi — không phân biệt hoa thường, nhánh "không rõ" giữ nguyên hành vi hôm nay; và nhóm lỗi vĩnh viễn requeue không tiêu retry **phải** đi kèm cảnh báo `/health`, nếu không một vòng lặp hữu hạn thành một vòng lặp vô hạn im lặng.

**Success Criteria** (what must be TRUE):
  1. Không còn job `queued` quá hạn: trên production `SELECT COUNT(*) FROM queue_job WHERE status='queued' AND queued_at < <now − STALE_QUEUE_MS>` trả 0 trước lần Agent kết nối kế tiếp (audit đo **136**, `queued_at` 2026-08-27 → 2026-09-03; số này được đo lại lúc thực thi vì poller sẽ nạp thêm khi service sống lại); và một job `queued` mới quá `STALE_QUEUE_MS` (audit đề nghị 6 giờ) tự đóng thành `failed` với `stall_reason='stale_queue_expiry'`, `retries` không đổi — nằm ngoài `handleStall()`/`requeueWithRetry()` (QUE-05, QUE-06).
  2. Chỉ đăng ký đúng phạm vi, đúng mode, đúng thứ tự vào và ra hàng chờ: một ticket `valid` + `completed` không thuộc sự kiện đang phát không sinh `queue_job` nào, kèm một dòng log nói vì sao (QUE-07); `POST /on-register` với một `mode` ngoài `print|gif|boomerang|video` bị từ chối ở cổng vào và không bao giờ tới `/api/start?mode=standard`, còn việc thiếu `mode` được xử lý theo một quyết định tường minh thay vì mặc định `standard` ngầm (ING-04); `getNextQueuedJob()` có `ORDER BY …, rowid ASC` và một test với hai job cùng `queued_at` trả đúng job vào trước (QUE-09).
  3. Operator thấy và đóng được hàng chờ trong CMS: một trang chỉ-đọc liệt kê job `queued` kèm `queued_at` và tuổi (CMS-06); một cửa huỷ job cần gõ tay xác nhận đóng job đó mà không `sqlite3 UPDATE` (CMS-07); và `/health` có warning khi độ sâu hàng chờ vượt ngưỡng — với 136 job `queued`, `/health` nói `degraded` thay vì `ok` (QUE-08).
  4. NAK được phân loại ba nhóm: `Incorrect password`, `Cannot GET /api/start` và `ECONNREFUSED` (bốn lần trong DB production, cả bốn hôm nay đốt budget của khách) requeue với `retries` không đổi, một dòng `error` và một số đếm trong `/health`; chuỗi lạ giữ hành vi cũ (BTH-03). `nak_count` sống qua restart: 7 NAK `not on the start screen` rồi restart, NAK thứ 8 vẫn → `failJob('booth_busy_timeout')` thay vì đếm lại từ 0 (BTH-04).
  5. (Có điều kiện, theo MEA-01 và MEA-04) Một phiên đã `start` mà không có ai đứng bị `/api/cancel` huỷ trong vài giây thay vì chờ `SESSION_TIMEOUT_MS` 300 giây (BTH-05); khi không có sự kiện hoặc không có khách, `/api/start` của người lạ trả `The booth is locked` và booth được mở khi một khách được dispatch, với mặc định khi Agent mất kết nối đã chốt và test cả hai chiều — Agent rớt lúc đang khoá thì booth vẫn mở được bằng tay tại chỗ (BTH-06). Một số đo của Phase 13 nói "không" thì REQ tương ứng đóng `N/A` kèm số đo.

**Plans:** TBD
**UI hint**: yes

### Phase 17: Delivery Reliability

**Goal:** Không còn job `completed` nào mà không ai kiểm chứng khách đã nhận ảnh, và một receiver chập vài phút không còn là lý do mất ảnh vĩnh viễn. H9: `completed` là khẳng định của server về chính nó — ba bảng ghi ba sự thật về cùng một khách (`queue_job`, `event_photo`, `notification_record`) và không cơ chế nào so chúng với nhau. H3: cửa sổ retry gửi ảnh chỉ ≈3 giây, và 6 khách đã mất ảnh thật vì nó. Bất biến không-gửi-hai-lần nằm ở predicate SQL được **giữ nguyên** — chỉ nới thời gian.

**Source:** audit H3, H9, M6, §6.2; §5 (hàng "Server → webhook ảnh khách")
**Requirements:** NOT-03, NOT-04, NOT-05, CMS-08, OBS-01, OBS-02, OBS-03
**Depends on:** Nothing (không chờ phase nào của v1.1)

Bằng chứng: 42 job `completed` / 22 có `event_photo` / 9 có `notification_record` / **3** `delivered` / 33 không có dòng notification nào (lưu ý trung thực của audit: 42 dòng trải nhiều phase với cơ chế khác nhau, nhưng kết luận cấu trúc không phụ thuộc dữ liệu lịch sử). Khi `NOTIFY_WEBHOOK_URL` rỗng — trạng thái cấu hình đúng sau khi khai tử `web-slide` — `sendPhotoLink()` return trước `enqueueNotification()` nên **không dòng nào được tạo**, và `/health` chỉ đếm `notifications.failed > 0`: một khách chưa bao giờ được thử gửi thì vĩnh viễn vô hình. Về retry: `NOTIFY_MAX_RETRIES = 2` với `NOTIFY_RETRY_BASE_DELAY_MS = 1000` cho cửa sổ 1 s + 2 s; sáu `notification_record` `failed` với `attempts = 3`, `lastError = 'fetch failed'` — `71NPPP54`, `2HXGXV7B`, `E001MR0D` (2026-08-13) và `JHTX6378`, `4BKK501K`, `9ZB3QK9G` (ba cái trong ~2 phút ngày 2026-08-14) — trong khi 5 dòng `delivered` đều có `attempts = 1`.

Ghi chú cho plan: (1) NOT-03 chỉ nới thời gian (audit đề nghị 6 retry × base 5000 ms = 5/10/20/40/80/160 s ≈ 5 phút); chốt "không gửi hai lần" nằm trong predicate của `claimNotification()` và `enqueueNotification()` (`WHERE status NOT IN ('delivered','failed')`) và không được đổi. (2) OBS-01 cần cửa sổ X đủ lớn (audit đề nghị 5 phút, lớn hơn mọi chặng async trong chuỗi) và một cận lookback có giới hạn, để 33 dòng lịch sử không ghim `/health` ở `degraded` mãi — một health page luôn đỏ dạy người ta bỏ qua nó, đúng điều `healthRoute.ts` sợ. (3) OBS-03 đảo lại một lập luận có chủ đích trong header của `healthRoute.ts` ("báo một lựa chọn cố ý như một lỗi là cách dạy người ta bỏ qua"): lập luận đúng nói chung nhưng sai ở ca này, vì hệ quả của lựa chọn đó là không khách nào nhận được ảnh. (4) NOT-05 nâng "accepted risk" của OPS-RUNBOOK §10 (alert dùng chung `NOTIFY_WEBHOOK_URL` với ảnh khách) thành việc phải làm.

**Success Criteria** (what must be TRUE):
  1. Cửa sổ retry gửi ảnh chịu được một outage receiver vài phút: receiver down vài phút rồi lên lại thì thông báo được gửi sau khi nó lên, với `attempts` > 3 và đúng **một** lần gửi thành công kể cả khi hai sweep chồng nhau (hôm nay ≈3 giây, và 6 khách đã mất ảnh với `lastError='fetch failed'`) (NOT-03).
  2. `getDueNotifications()` có `LIMIT`: một sweep với 20 dòng đến hạn và một receiver treo bị chặn bởi `LIMIT × NOTIFY_FETCH_TIMEOUT_MS` (10 s; `LIMIT` audit đề nghị 5-10) thay vì 200 giây như hôm nay, nên ảnh của khách vừa chụp không đứng sau cả hàng (NOT-04).
  3. Khi `NOTIFY_WEBHOOK_URL` rỗng, `/health.warnings` có một mục nói thẳng không khách nào nhận được ảnh và status là `degraded` — không còn chỉ là trường `photoDelivery: 'disabled'` (OBS-03); alert hệ thống (`ER_VIEW_INVALID`, `ER_NO_SUCH_USER` của `viewHealthProbe`) vẫn tới được qua kênh riêng lúc `NOTIFY_WEBHOOK_URL` rỗng, và payload ảnh của khách không bao giờ đi qua kênh alert (NOT-05).
  4. Trên bản copy production hôm 2026-10-02, `/health` báo job `completed` thiếu `notification_record` hoặc thiếu `event_photo` quá X phút (số đo gốc 42 / 22 / 9 / 3), và `pending_print` ở `resolved` với `photo_url IS NULL` (12/49 dòng, 1 trong đó `approved_by='printing'`); sau đó không còn dòng `pending_print` `resolved` + `photo_url IS NULL` nào mà `/health` chưa báo, và một job vừa `completed` mili-giây trước không gây báo động giả (OBS-01, OBS-02).
  5. Một `notification_record` `failed` (ví dụ sáu dòng `fetch failed` ở trên) được operator đưa về `retrying` từ CMS qua một cửa có xác nhận và được gửi đúng một lần, không cần `sqlite3 UPDATE` — hôm nay đó là cách duy nhất (OPS-RUNBOOK §8) (CMS-08).

**Plans:** 5/5 plans executed

Plans:
- [x] 17-01-PLAN.md — tracer: OBS-03 (`/health` nói ra rằng không khách nào nhận được ảnh, kèm comment nêu tên lập luận bị đảo) + NOT-03 (cửa sổ retry 6 × 5000 ms ≈ 315 giây, chứng minh bằng receiver chết-rồi-sống và hai sweep chồng nhau trên `LocalStore` thật), và hợp đồng knob của phase cho wave 2-3
- [x] 17-02-PLAN.md — mọi câu SQL MỚI của phase trong một diff: `LIMIT ?` + `ORDER BY attempts ASC, dueAt ASC` cho `getDueNotifications()` (NOT-04), `requeueFailedNotification()` chỉ nhận `failed` (nửa store của CMS-08), bốn phép đọc đối chiếu có cửa sổ bắt buộc + một index (nửa store của OBS-01/02)
- [x] 17-03-PLAN.md — NOT-05: `ALERT_WEBHOOK_URL` không fallback, và tính chất "URL ảnh khách không bao giờ đi qua kênh alert" thành BỐN phép kiểm trên hai chiều (hai cổng tĩnh + hai test hành vi)
- [x] 17-04-PLAN.md — OBS-01/OBS-02 trong `/health`: cửa sổ có cả hai cận, tính một lần, fail-closed khi `lookback <= grace`; đo qua `/health` trên bản copy production hai lần (33/20/12/0 ở cửa sổ 2026-08, 0/0/0/0 ở cửa sổ mặc định — đó LÀ bằng chứng của D-06); cộng cảnh báo `ALERT_WEBHOOK_URL` rỗng (nửa vận hành của NOT-05)
- [x] 17-05-PLAN.md — CMS-08: ba route + hai trang theo nguyên khuôn cửa xoá-một-ảnh của CMS, mount sau `requireSession()`, route KHÔNG gửi gì; chứng minh end-to-end trên bản copy với một trong sáu dòng `failed` thật, cổng chết (`127.0.0.1:1`) trước rồi receiver capture loopback sau

Thứ tự wave: 1 → `17-01`; 2 → `17-02` và `17-03` (song song, không chung một file
nào); 3 → `17-04`; 4 → `17-05`. `17-05` đứng cuối **có chủ ý**: nó là plan duy nhất
chạm một dòng `notification_record` `failed` THẬT của một khách THẬT, nên nó chạy
sau khi mọi cổng của phase đã tồn tại.

**UI hint**: yes — nhưng phạm vi thật là **một control trên CMS đã có của Phase 9**
(D-08): cùng xác thực, cùng khuôn form, cùng kiểu thông báo. Không `UI-SPEC.md`,
không agent UI. Phần duy nhất lớn hơn "một nút" là một trang danh sách tối thiểu,
vì không bề mặt CMS nào hôm nay hiển thị một dòng `notification_record` nên không có
hàng nào để gắn nút vào — ba route, đúng bằng cửa xoá-một-ảnh đã có. Xem `17-05`.

### Phase 18: Agent Transport & Observability

**Goal:** Đường Agent → server không làm mất hay áp dụng sai một event nào qua restart và replay, không chở những event không ai dùng, không mở cửa cho cả LAN, và khi ingestion chết thì `/health` nói ra. Phase 12 đã xây outbox + `event_id` + `event_ack` nhưng để lại ba gap do chính `12-VERIFICATION.md` xếp loại (`P12-EVENT-ID-RESTART` blocker, `P12-EVENT-APPLY-ACK` blocker, `P12-LOCAL-START-EQUALITY` warning); audit tìm thêm một event replay cũ có thể chốt sai khách, một lệnh được báo "đã gửi" khi mới vào buffer, bốn loại trigger không ai dùng vẫn chảy hết đường ống bền, một trigger server mở cho cả LAN, và một DBPoller có thể chết vĩnh viễn mà `/health` vẫn `ok`.

**Source:** audit H5, H6, M1, M5, M11, M12; `12-VERIFICATION.md` (P12-EVENT-ID-RESTART, P12-EVENT-APPLY-ACK, P12-LOCAL-START-EQUALITY)
**Requirements:** AGT-06, AGT-07, AGT-08, AGT-09, AGT-10, AGT-11, AGT-12, OBS-04
**Depends on:** Nothing (AGT-06..11 và OBS-04 không chờ phase nào của v1.1)

**Chặn mềm duy nhất:** AGT-12 đọc kết quả MEA-06 của Phase 13 (bind loopback được hay phải tách cổng); xếp AGT-12 cuối phase, và nếu MEA-06 chưa có thì đó là thứ duy nhất phase còn chờ.

Điểm xuất phát có sẵn: `.planning/milestones/v1.0-phases/12-event-resilience/12-04-PLAN.md` — gap-closure plan đã được plan-checker xác minh (commit `49f89f2`), phủ AGT-06, AGT-07 và AGT-08 trong ba task, chưa thực thi. Bản sửa AGT-07 **đã nằm trong working tree nhưng chưa commit** (2026-10-02: `mirror-request/src/agent/agentServer.ts`, `mirror-request/src/state/localStore.ts`, `mirror-request/test/agent-event-replay.test.ts` ở trạng thái `M`) — một sửa lỗi mất-dữ-liệu trong working tree là rủi ro riêng của nó, nên xác minh và commit là việc đầu tiên (audit §6.1 mục 5) và làm được ngay, trước cả Phase 13.

Ghi chú cho plan: (1) AGT-06 dùng `crypto.randomUUID()` — không cần persist gì; id mất tính sắp-thứ-tự nhưng frame đã có `timestamp` và outbox giữ thứ tự theo file. (2) AGT-09 phải kẹp theo **tuổi event** (`timestamp` so với `booth_state.updated_at`), không theo jobId — `session_end` của dslrBooth có payload `{}` và Agent đóng dấu jobId cũ, chính là lý do D-06 không tin jobId. (3) AGT-11: danh sách trigger do server đẩy xuống qua `config`/`LiveConfig` có sẵn (thêm một field vào allow-list D-16), không hardcode trong Agent; Agent cũ không có danh sách này vẫn gửi như hôm nay. dslrBooth không có cách bật/tắt từng loại trigger nên lọc phải làm ở Agent. (4) AGT-10: phiên bản tối thiểu là log warn khi `bufferedAmount > 0`; phiên bản đầy đủ dùng callback `ws.send(payload, (err) => …)` và coi lỗi như `sent === false` (đường đã có từ commit `6e63c5e`). (5) OBS-04: **đừng** suy sức khoẻ ingestion từ `db_poll_cursor.updated_at` — cursor chỉ advance khi có dòng mới nên "cũ" là trạng thái bình thường ngoài giờ sự kiện; phải là một trường "lần poll thành công gần nhất" riêng. (6) Thay đổi phía Agent cần build lại installer và cài lại trên từng máy booth (xem ràng buộc thứ tự).

**Success Criteria** (what must be TRUE):
  1. Hai lifetime Agent khởi động cùng một millisecond sinh `event_id` khác nhau, không đụng PRIMARY KEY của `agent_event_replay.event_id` (AGT-06); một event mà handler ném lỗi **không** được `event_ack` và vẫn replay được (AGT-07) — kiểm chứng được bằng `git status` sạch cho ba file nói trên và có mặt trong suite đã commit hai test `leaves an identified event replayable when application fails` và `does not ack when replay marker persistence fails`.
  2. Ba lỗ ở thứ tự và replay đóng lại: một `session_start` cục bộ cùng millisecond với lúc nhận lệnh vẫn huỷ vòng retry readiness (AGT-08); một `session_end` replay cũ hơn `booth_state.updated_at`, tới khi khách mới đã mở attempt 1, không mở grace và không đụng `attempt_open` (AGT-09); `sendCommand()` với `ws.send` trả lỗi báo thất bại và `dispatchJob()` đi đúng đường requeue không tiêu retry — hôm nay nó trả `true` ngay sau `ws.send()` (AGT-10).
  3. Trong một lượt chụp thật, `countdown`, `countdown_start`, `file_download` và `sharing_screen` không còn sinh dòng nào trong `event-outbox.jsonl` và `agent_event_replay` (hôm nay cả bốn đi hết đường ống bền, và `countdown` bắn nhiều lần mỗi lượt chụp); sáu loại server xử lý (`session_start`, `capture_start`, `processing_start`, `printing`, `file_upload`, `session_end`) vẫn tới đủ; danh sách do server đẩy xuống (AGT-11).
  4. Từ một máy khác trong LAN, `curl 'http://<booth-ip>:3001/dslrbooth-event?event_type=file_upload&param3=print&param2=<url>'` bị từ chối kết nối, trong khi dslrBooth cục bộ vẫn gọi được (AGT-12). **Đính chính 2026-10-09:** mệnh đề cũ của tiêu chí này — "nếu MEA-06 thấy có máy khác mở `/display` thì cổng được tách — trigger chỉ loopback, `/display` giữ allow-list" — mô tả một allow-list IP **không tồn tại** trong Agent: `grep -rniE "whitelist|allowlist|remoteAddress|req\.ip" dslrbooth-agent/src` trả rc 1, và `DISPLAY_IP_WHITELIST` là của service (`mirror-request/src/types.ts:275`), không của Agent. Mệnh đề đó cũng đã hết hiệu lực: checkpoint quyết định của 18-06 chọn `branch-a-loopback`, nên cổng **không** được tách — một dòng `app.listen(config.port, '127.0.0.1', …)` (`dslrbooth-agent/src/triggers/server.ts:101`) đóng cả `/dslrbooth-event` và `/display-state` với LAN cùng lúc. Rủi ro dư còn lại, đã ghi ở `18-SECURITY.md` RR-18-01: mọi tiến trình **cục bộ** trên máy booth vẫn gọi được `127.0.0.1:3001`; không phương án nào của AGT-12 đóng ca đó.
  5. `/health` có "lần poll DB thành công gần nhất" và cảnh báo khi nó quá X lần `DB_POLL_INTERVAL_MS`: chặn MySQL (hoặc làm `require('mysql2')` lỗi) thì `/health` chuyển `degraded` với một warning ingestion thay vì `ok` như hôm nay; ngoài giờ sự kiện, khi cursor đứng yên nhưng poll vẫn thành công, `/health` không báo (OBS-04).

**Plans:** 9/9 plans executed (6/6 đã thực thi; 3 plan gap-closure sau `18-VERIFICATION.md` — wave 1: 18-07, 18-08 song song; wave 2: 18-09)

Plans:
**Wave 1**
- [x] 18-01-PLAN.md — OBS-04: trạng thái poll riêng trong `DBPoller`, cảnh báo ingestion trên khối `return` của `/health`, `poller` thành trường bắt buộc của `ServiceDeps`
- [x] 18-02-PLAN.md — AGT-07 (xác minh `37efbab`, không làm lại) + AGT-09: kẹp `session_end` replay cũ theo tuổi event qua `meta.timestamp`
- [x] 18-04-PLAN.md — AGT-11 (cả hai repo): server đẩy danh sách sáu loại trigger qua `config_request`, Agent lọc fail-open, cổng chống lệch size-6

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 18-03-PLAN.md — AGT-10: `sendCommand(payload, onWriteFailed?)` dùng callback của `ws.send`, đường requeue báo-muộn có guard và `clearBusyTimer()`
- [x] 18-05-PLAN.md — AGT-06 (`randomUUID()` thay `${timestamp}-${seq}`) + AGT-08 (bộ đếm thế hệ thay `>`); **đính chính D-01: AGT-08 là nửa Agent**

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 18-06-PLAN.md — AGT-12: `checkpoint:decision` chọn nhánh (chặn mềm bởi MEA-06) rồi bind loopback kèm cặp probe có đối chứng

**Gap closure** *(sau `18-VERIFICATION.md`, status `gaps_found`; chạy bằng `/gsd-execute-phase 18 --gaps-only`)*
- [x] 18-07-PLAN.md — AGT-09 / WR-01 (gap DUY NHẤT): đổi mốc tham chiếu của phép kẹp `session_end` sang đồng hồ booth của `session_start` đã mở attempt đang mở, giữ `booth_state.updated_at` làm đường lui; sáu ca mới và bốn mutation `MUT-WR01-A/B/C/D` — wave 1
- [x] 18-08-PLAN.md — WR-03 (`try`/`catch` quanh `onWriteFailed` trong callback `ws.send`) + WR-04 (kiểm thế hệ giữa `sleep` và lần gọi booth kế tiếp, đổi một assertion có chủ ý) — wave 1, không chia file với 18-07
- [x] 18-09-PLAN.md — WR-05 đã đính chính (tiền đề `mở DB production` bị phép đo bác bỏ; khuyết tật thật là store singleton không cô lập) + sổ triage chín finding, WR-02 `deferred` kèm lý do — wave 2

**Đính chính bảng D-01 (ghi tại 18-05):** AGT-08 nằm ở `dslrbooth-agent/src/commands.ts`, **không** ở `mirror-request/src/queue/queueService.ts`. Nửa server thật sự là AGT-09, AGT-10, OBS-04 và nửa server của AGT-11.

### Phase 19: Docs, Runbook & Cleanup

**Goal:** Runbook và các tài liệu bằng chứng nói đúng điều đã đo, kể cả những chỗ bất lợi — audit §6.3 coi tài liệu của dự án là tài sản thật ("đừng để nó tụt lại sau mã nguồn") — và `web-slide` không thể bị `npm start` bằng tay. Không REQ nào ở đây viết mã sản phẩm; chúng đóng khoảng cách giữa cái hệ thống làm và cái runbook hứa.

**Source:** REFERENCE §1.2, §7.2-§7.4; audit M3, L3
**Requirements:** DOC-01, DOC-02, DOC-03, DOC-04, DOC-05
**Depends on:** Phase 13 (cổng chặn: DOC-01 ← MEA-01; DOC-03 ghi phiên bản đã pin từ MEA-01). Thứ tự mềm: viết sau Phase 14-17 để bảng retention (DOC-02) và vocabulary lỗi (DOC-04) khớp hành vi đã giao.

Hai claim lệch nhau cần giải bằng số đo chứ không bằng việc chọn một bên: repo ghi `/api/cancel` cần ≥ v8.3.0 (`07-EVIDENCE-dslrbooth-triggers.md` dòng 228, `11-RESEARCH-OPERATOR.md` dòng 17), còn release notes liệt kê mục đó dưới v8.2.0 (2026-06-09). Cùng claim còn nằm ở `DEPLOYMENT.md` (dòng 495 và checklist §12) và `11-CONTEXT.md`/`11-RESEARCH.md` — DOC-01 phải quét hết bằng `grep`, không chỉ hai file REQ gọi tên. Các file bằng chứng nay nằm dưới `.planning/milestones/v1.0-phases/`. Mô hình attempt của Phase 11 chỉ hoạt động khi nút Retake **bật** và dựa trên một hành vi vendor không tài liệu hoá (vendor đã đổi hành vi retake ở v8.1.26, v8.1.28, v8.3.1); runbook chưa ghi điều đó ở đâu. **Đính chính 2026-10-12 (v8.1.26):** vế gán thay đổi hành vi retake cho v8.1.26 là sai về phiên bản. Trên trang release notes của hãng, câu về nút Cancel ("cancel button now appears during photo review") nằm ở **v8.2.0** (2026-06-09), không nằm ở v8.1.26; các mốc retake đọc lại được là **v8.2.0, v8.1.28, v8.3.1**, và thay đổi `/api/cancel` thuộc **v8.3.0**. Nguồn: `REFERENCE-dslrbooth-lumabooth-2026-10-02.md` §7.4 mục 1. Đề nghị của REFERENCE §7.3 — ghi rằng tắt Retake là một cấu hình được hỗ trợ với hành vi đơn giản hơn, và **không** xoá mã Phase 11 — là nội dung của DOC-03, không phải một quyết định mới. **Đính chính 2026-10-11:** vế "release notes liệt kê mục đó dưới v8.2.0 (2026-06-09)" ở đoạn trên là sai. Trang release notes của hãng (https://dslrbooth.com/releases/lumabooth_windows/, đọc 2026-10-11) ghi `/api/cancel` trong khối v8.3.0 (2026-08-10) và không có trong v8.2.0, nên mức sàn `>= v8.3.0` của repo khớp với hãng và hai claim không lệch nhau; phần còn lại của DOC-01 là phiên bản chạy thật trên booth, một số đo MEA-01 chưa ai thực hiện (marker hoãn MEA-01, hàng UAT `A-14`, `19-05-PLAN.md`). Câu "DOC-01 phải quét hết bằng `grep`" vẫn đúng ở chỗ phải quét, nhưng kết quả quét là phân loại từng file (sống / lịch sử / thuộc phase khác), không phải "không còn hit".

**Success Criteria** (what must be TRUE):
  1. Không tài liệu sống nào còn khẳng định rằng release notes của hãng liệt kê `/api/cancel` ở v8.2.0; `07-EVIDENCE-dslrbooth-triggers.md`, `11-RESEARCH-OPERATOR.md` và checklist `DEPLOYMENT.md` §12 mỗi nơi mang một chú thích có ngày, trích trang release notes (https://dslrbooth.com/releases/lumabooth_windows/, đọc 2026-10-11) và ghi phiên bản chạy thật trên booth là marker hoãn MEA-01 (DOC-01; nửa booth do `19-05-PLAN.md` điền lại, hàng UAT `A-14`). **Đính chính 2026-10-11:** tiêu chí gốc viết là một kỳ vọng `grep -rn "8\.3\.0"` không còn khẳng định `/api/cancel` "cần ≥ v8.3.0" khi release notes ghi v8.2.0. Kỳ vọng đó không thể thoả bằng công việc đúng: trang của hãng ghi `/api/cancel` dưới v8.3.0 chứ không phải v8.2.0 (v8.3.0: 1 lần, v8.2.0: 0 lần; đọc 2026-10-11), và `grep` trả về các hit lịch sử giống nhau trước lẫn sau khi sửa, nên chỉ có thể "đạt" bằng cách xoá lịch sử.
  2. Bảng retention ở `docs/OPS-RUNBOOK.md` §2 liệt kê `agent_event_replay`, `pending_print` và `event_photo` bên cạnh bốn bảng đã có (`registration`, `webhook_replay`, `processed_id`, `queue_job`), kèm hành vi retention thật sau Phase 14-15 — hôm nay ba bảng này tăng không giới hạn mà không có trong bảng (DOC-02). **Đính chính 2026-10-11:** danh sách "ba bảng" ở trên sai theo cả hai chiều. Tập bảng thật sự tăng trưởng mà mã tạo ra là tám — `registration`, `webhook_replay`, `processed_id`, `queue_job`, `notification_record`, `agent_event_replay`, `pending_print`, `event_photo` (sáu trong 14 câu `CREATE TABLE IF NOT EXISTS` của `mirror-request/src/state/localStore.ts` còn lại bị chặn theo thiết kế) — nên bảng retention hiện thiếu **bốn** bảng chứ không phải ba, vì `notification_record` cũng thiếu. Và `agent_event_replay` **không** tăng không giới hạn: nó bị purge một lần lúc khởi tạo rồi mỗi giờ (`REPLAY_PURGE_INTERVAL_MS`), với cửa sổ 48 giờ do `REPLAY_RETENTION_MS` đặt (`mirror-request/src/agent/agentServer.ts`); tiêu chí đạt khi mỗi bảng trong tám bảng có một hàng mô tả đúng hành vi đó.
  3. Runbook nói bằng lời thẳng: mô hình attempt chỉ hoạt động khi nút Retake bật, hành vi đó không được vendor tài liệu hoá, và phiên bản dslrBooth đã pin là bao nhiêu (DOC-03); và có một bảng các chuỗi lỗi `/api/start` — các chuỗi chính thức ở REFERENCE §1.2 cộng bốn chuỗi đo được ở production (`not on the start screen` ×30, `Incorrect password` ×2, `Cannot GET /api/start` ×1, `ECONNREFUSED` ×1) — kèm cách đọc từng chuỗi (DOC-04).
  4. `cd web-slide && npm start` in một cảnh báo và thoát với mã 1 (`echo $?` → `1`); source vẫn ở trong git làm tham chiếu layout (D-08) (DOC-05).

**Plans:** 6/7 plans executed (4 chạy trong phase này; `19-05` hoãn có chủ ý — chờ MEA-01; `19-06` và `19-07` là hai plan gap-closure thêm vào sau `19-VERIFICATION.md` `gaps_found`, `gap_closure: true`)

Plans:
**Wave 1**
- [x] 19-01-PLAN.md — tracer: slice dọc DOC-05 (`web-slide/retired.js` + `scripts.start` + đoạn §12 runbook + probe từ chối spawn ở trạng thái RED), rồi WR-06 (hai tài liệu Agent ghi `127.0.0.1`, lật dòng WR-06 của `18-REVIEW-DISPOSITION.md` thành `closed`), và lập `PHASE 19 BASE` + ba cổng xuyên phase P9/P10/P11 + sàn hồi quy

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 19-02-PLAN.md — DOC-01 nửa off-booth: đo lại trang release notes của vendor TRƯỚC (hỏng mạng → `UNOBSERVABLE` → plan DỪNG), sửa tài liệu **sống** (DEPLOYMENT §9/§12 + header + `BOOTH_RELEASE_TIMEOUT_MS`, ROADMAP, REQUIREMENTS kèm cả câu chữ DOC-02), rồi chú thích **chỉ thêm** vào ba bản ghi lịch sử + dòng UAT `A-14`
- [x] 19-03-PLAN.md — DOC-02: viết lại §2 runbook (8 bảng tăng trưởng có hàng, `notification_record` là bảng thứ tư, `agent_event_replay` là **purge 48 giờ** chứ không vô hạn, thay câu phủ nhận tooling bằng `db:retention`/`db:backup` thật), đóng dấu `As of <sha>` + sổ hoàn trả Phase 15/16, và trả bốn khoản nợ drift §3/§8/§10 mà Phase 14/17/18 giao lại

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 19-04-PLAN.md — DOC-04 (§6: bảng chuỗi lỗi `/api/start`, cột "tiêu retry" **suy từ regex phân loại thật**, `booth_busy_timeout` là giá trị `stall_reason` thứ tư, gọi tên Phase 999.3 mà không sửa) + DOC-03 (§14: tiền đề Retake BẬT, vendor không cam kết, bốn sự thật bất lợi, dòng pin = marker) + đóng phase

**Wave 4** *(blocked on Wave 3 completion)*
- [ ] 19-05-PLAN.md — **hoãn, `autonomous: false`**: backfill **marker hoãn MEA-01** (token dành riêng, định nghĩa ở `19-01-PLAN.md` mục `<marker_convention>`; tài liệu nào chỉ *nói về* marker thì gọi tên mô tả như dòng này, không in lại token) bằng phiên bản MEA-01 đo được. Task 1 là `checkpoint:human-verify` `gate="blocking-human"` với `<precondition>` trỏ vào `13-MEASUREMENTS.md`; Phase 13 chưa chạy nên executor **dừng và không commit gì** — đó là kết quả đúng, không phải thất bại

**Wave 5** *(gap closure, sau khi `19-VERIFICATION.md` ghi `gaps_found`)*
- [x] 19-06-PLAN.md — `gap_closure`: `DEPLOYMENT.md` nói đúng về kênh giao ảnh (CR-01, khoảng trống duy nhất trong `gaps:`), về fail-fast (WR-02, mở rộng theo `config.ts`: **bốn** khoá nằm sai nhóm, không phải hai) và về số kiểm thử/lint của chính nó (WR-01, đo rồi mới viết); lật ba hàng disposition

**Wave 6** *(blocked on Wave 5 completion — hai plan cùng ghi `19-REVIEW-DISPOSITION.md`)*
- [x] 19-07-PLAN.md — `gap_closure`: tài liệu yêu cầu Agent khớp hiện vật đã giao (WR-03 bốn route không xác thực, WR-04 Electron tray + leftover `node-windows` được ghi lại chứ không bị khẳng định đã gỡ), đính chính việc gán sai phiên bản retake ở `PROJECT.md`/`ROADMAP.md` (phát hiện riêng của người xác minh; lượt quét tìm **bốn** vị trí), IN-01/IN-02 về guard `web-slide`, hai literal regex của cổng pin trong `19-05-PLAN.md` (so byte, không gì khác), `COVERAGE.md`, và đóng lượt với 0 hàng `open`

Thứ tự wave: 1 → `19-01` (tracer, một mình: cả bốn plan sau kế thừa khuôn probe của nó);
2 → `19-02` và `19-03` (song song — `19-02` sở hữu toàn bộ tài liệu `.planning/` + `DEPLOYMENT.md`,
`19-03` chỉ sửa runbook, không chung file nào); 3 → `19-04` (runbook, sau `19-03`); 4 → `19-05`
(hoãn). Runbook do **đúng một plan mỗi wave** sửa: §12 ở wave 1, §2/§3/§8/§10 ở wave 2,
§6/§14 ở wave 3. Rồi 5 → `19-06` và 6 → `19-07`: hai plan gap-closure chạy tuần tự vì cả hai
ghi `19-REVIEW-DISPOSITION.md`, và **không** plan nào trong hai cái khai `19-05` trong
`depends_on` — 19-05 chờ một người ở booth và một dependency vào nó sẽ làm chúng không bao giờ
chạy được. `19-07` sửa đúng hai literal **trong** `19-05-PLAN.md` và không gì khác trong file đó.

### Phase 20: Live-Booth Validation Gate

**Goal:** Chứng minh trên booth thật — không phải trên mã nguồn xanh — những điều v1.0 mới chứng minh trên giấy, rồi mới được chạy một sự kiện thật. Ba gate còn treo từ v1.0: năm kịch bản retake của Phase 11 (`11-VALIDATION.md` vẫn `status: draft`), UAT bước 8 (một lượt chụp thật từ đăng ký tới khi khách nhận ảnh) và UAT bước 9-10 (đóng Agent về tray, reboot máy booth, relay tự lên) — `DEPLOYMENT.md` §11 mục 2, 3, 6: "Không chạy sự kiện thật cho tới khi gate này ghi kết quả". Cộng OBS-05: hệ thống Phase 11 đứng trên một hành vi retake mà vendor không cam kết, nên nếu vendor đổi thì hệ thống phải tự nói ra.

**Source:** `.planning/milestones/v1.0-phases/11-retake-approval-anchor/11-VALIDATION.md`; `DEPLOYMENT.md` §11, §12; REFERENCE §7.2
**Requirements:** VAL-01, VAL-02, VAL-03, OBS-05
**Depends on:** Phase 13, Phase 14, Phase 15, Phase 16, Phase 17, Phase 18, Phase 19 (gate này kiểm chứng hệ thống đã được siết, trên đúng phiên bản dslrBooth đã pin)

Vì sao OBS-05 nằm ở đây: nếu một bản cập nhật dslrBooth thôi bắn `session_start` cho retake, `attempt_no` đứng ở 1 và `session_end` của lần chụp lại sẽ mở grace trên **lần chụp bị loại**, rồi `finalizePendingPrint(jobId,'grace')` gửi tấm khách đã từ chối — đúng lỗi mà D11-04 tồn tại để chống, quay lại qua một cửa khác, và không gì phát hiện ra. Vendor ship v8.1.26 → v8.4.0 (2026-09-21) trong bốn tháng và đã đổi hành vi retake ở v8.1.26, v8.1.28, v8.3.1, còn gate năm kịch bản chưa bao giờ chạy trên booth thật. **Đính chính 2026-10-12 (v8.1.26):** vế gán thay đổi hành vi retake cho v8.1.26 là sai về phiên bản. Trên trang release notes của hãng, câu về nút Cancel ("cancel button now appears during photo review") nằm ở **v8.2.0** (2026-06-09), không nằm ở v8.1.26; các mốc retake đọc lại được là **v8.2.0, v8.1.28, v8.3.1**, và thay đổi `/api/cancel` thuộc **v8.3.0**. Nguồn: `REFERENCE-dslrbooth-lumabooth-2026-10-02.md` §7.4 mục 1. Thứ tự trong phase: OBS-05 (mã) trước, rồi ba gate của người.

Đây là phase có người ngồi tại booth, như Phase 13: cần auto-print **TẮT** (`DEPLOYMENT.md` §7d), một khách thứ hai thật sự đang xếp hàng, và một đăng ký thật từ trang landing — nên các plan gate là checkpoint của người.

**Success Criteria** (what must be TRUE):
  1. Một job tới `processing_start` lần thứ hai mà `attempt_no` vẫn là 1 sinh đúng một dòng `error` và tăng một số đếm trong `/health` (status `degraded`) — tái hiện bằng một chuỗi event "retake mà không có `session_start` mới" — thay vì im lặng mở grace trên tấm bị loại (OBS-05).
  2. Năm kịch bản retake của `11-CONTEXT.md` (mục `<verification>`) chạy trên booth thật với auto-print TẮT và một khách thứ hai thật đang chờ; kết quả, kèm các dòng `SESSION_SUMMARY` (ví dụ `job=A … attempts=2 approved_by=printing`), được ghi vào `11-VALIDATION.md` và file đó rời `status: draft`; phiên bản dslrBooth lúc chạy là phiên bản đã pin ở MEA-01 và được ghi lại cùng kết quả (VAL-01).
  3. Một lượt chụp thật từ đăng ký trên trang landing tới khi khách nhận ảnh: job `completed`, một dòng `event_photo` có bản local, `notification_record.status='delivered'`, và người thật xác nhận đã nhận đúng ảnh của mình trên điện thoại hoặc email; `/health` trước và sau không có warning mới (VAL-02).
  4. Đóng Agent về tray rồi reboot máy booth: relay tự lên và `/health` báo Agent `connected` mà không ai chạm vào máy (VAL-03).

**Plans:** TBD

## Backlog

- **L7 — `ViewHealthProbe` thiếu guard `DB_USER` rỗng** (audit § 4 LOW, phát hiện 2026-10-04 trong lúc chạy 14-03). Ba dòng, cùng khuôn với `DBPoller.start():38-41`. Không gắn vào phase nào của v1.1 vì nó không thuộc 58 REQ đã map; làm cùng Phase 18 (OBS) nếu tiện, hoặc một `/gsd-quick`.

### Phase 999.1: Slide caption config — template, position, fit (BACKLOG)

**Goal:** Three per-event CMS fields that let an operator write the room screen's caption
line, place it, and choose whether the photo fills the screen. Design decided with the
operator 2026-08-19; this item is ready to plan, not to re-discuss.
**Requirements:** TBD (derives from CMS-01's event config path and D9-04's toggle discipline)
**Plans:** 0 plans

**The three fields**

| Field | Default | Meaning |
|---|---|---|
| `guestNameTemplate` | `{guest_name}` | Caption text; the literal `{guest_name}` is replaced with the guest's name |
| `captionPosition` | bottom-left | 9-point grid, anchored to the PHOTO's box, not the stage |
| `photoFit` | `contain` | `contain` keeps the whole photo (today's behaviour); `cover` fills the screen and crops |

Every default reproduces today's output exactly — an operator who never opens the form sees
no pixel change. Same discipline D9-04 set for its two toggles.

**Why position needs a photo anchor.** `.slide-overlay` is `left:0;right:0` on a
stage-filling `.slide`, so the caption anchors to the STAGE. With a portrait composite on a
16:9 TV the caption lands in the black letterbox bar, far from the photo it describes.
Measured share of stage width: 2x6 strip 19%, 4x6 portrait 37%, 4x6 landscape 84%. Anchoring
to the photo needs the `img` wrapped in a shrink-to-fit layer.

**`cover` crops, and how much depends on the frame.** On a 4x6 landscape frame it removes
~18% of height — where event logos usually sit. On a 2x6 portrait strip it would show only
~19% of the photo's height, roughly one cell of four. The CMS form must say plainly that this
switch is for landscape frames. Do not block it: the operator can see their own screen, the
same reasoning CMS-10 used for `backgroundOverlay`.

**The two settings interact.** Under `cover` the photo box equals the stage, so photo-anchored
and stage-anchored positions coincide and the caption always sits over the photo. The dark
legibility gradient must therefore follow the caption's position, and is unnecessary when the
caption sits on a black bar under `contain`. Derive the gradient; do not add a fourth field.

**Hard constraint — the substitution must not reopen the injection hole.**
`overlay.innerHTML = template.replace(...)` would reintroduce exactly the guest-string
interpolation that `slidesPage.ts`'s header and T-08-10/T-09-03 forbid. Substitute into a
STRING and assign through `textContent`:
`name.textContent = template.replace(/\{guest_name\}/g, photo.name || '')`.

**Scope — follow `idleHeading`'s existing path.** `localStore.ts` (DEFAULT_EVENT_CONFIG, row
mapping, writable-column allow-list, schema, `ALTER TABLE event` migration), `types.ts`
EventConfig, `cmsEventPages.ts` form fields, `cmsEventRoutes.ts` validator (must never return
null), then the render in BOTH `slidesPage.ts` AND `displayPage.ts` — both screens draw the
guest name and both honour event config, so changing one leaves the two disagreeing. Still to
decide at plan time: truncation when a long template meets a long name on one line (proposed:
wrap to two lines, then ellipsis).

**Explicitly deferred by the operator:** styling the guest's name differently from the rest of
the sentence (bold). To be configured later; keep the line one uniform style for now.

**A template with no placeholder is legal** — that is an operator choosing one fixed sentence
for the whole event.

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.2: Caption list — per-item config (BACKLOG)

**Goal:** Turn the caption list from one newline textarea into a list of records, each with
its own enabled flag, position, random-mode weight, font, size and scoped CSS. The CMS form
becomes a repeater — one box per caption. Scope agreed with the operator 2026-08-20.
**Requirements:** TBD (derives from CMS-01's event config path; narrows D999.1-04)
**Plans:** 0 plans

**Why this phase exists.** The multi-caption textarea was never designed. Commit `411422b`
(2026-08-19, 36 insertions, 0 files under `.planning/`) shipped it outside the planning
process: no CONTEXT, no locked decision, no research. It reused the existing
`guest_name_template TEXT` column, the existing `requiredTextField` validator and the existing
snapshot field precisely so nothing else had to change — the cheapest change that works, not a
considered choice. This phase supplies the design that commit skipped.

**The real limitation.** Position, selection mode and fit are event-level, not caption-level:

| Setting | Today | After |
|---|---|---|
| `caption_position` | one value for the whole event | per item, event value as fallback |
| `caption_mode` | one value for the whole event | unchanged (event-level) |
| enabled / weight / font / size / css | do not exist | per item |

**Storage: one JSON column, not a table.** `event.caption_items TEXT NOT NULL DEFAULT '[]'`.
The list is capped at 25, always read whole and written whole by the event form, never queried
by predicate and never joined. A table would add ordering columns and a second write path for
no benefit, and `EVENT_UPDATABLE_COLUMNS` already guards the single-column update path.
`guest_name_template` is NOT dropped — `localStore.ts:480` makes migrations additive-only on a
file carrying live operational data. It stays as the migration source and the empty-list
fallback.

**Defaults must reproduce today's screen exactly.** The migration converts each non-empty
trimmed line into one item, in order, inheriting the event's current `caption_position`, with
`enabled: true` and `weight: 1`. An operator who never opens the form sees no pixel change —
the discipline D9-04 set for its toggles and D999.1-06 set for `photoFit`.

**Weight applies to random mode only.** In `sequential` the sequence is exactly one pass per
enabled item, in order. Repeating items to honour weight would make the sequence length depend
on the weights and break the property operators rely on: a given photo position always shows
the same caption.

**The CSS field is the risky part, and it is bounded two ways.** Per-item CSS is a DECLARATION
LIST, never a full rule: the validator rejects `{` and `}`, and the renderer wraps the value in
a generated scoped rule keyed by item index. Without that an item closes its own block and
restyles the rest of the page — not code execution, but one caption's config breaking every
other element. The composed string then travels the SAME channel `custom_css` already uses:
assigned to a `<style>` element by `textContent` (`slidesPage.ts:296`), whose comment already
states why that is safe.

**What this phase does NOT reopen.** Caption text still renders through
`name.textContent = template.replace(/\{guest_name\}/g, photo.name || '')` — D999.1-02 stands
untouched. `font` is one of the three curated values already in the page's `FONTS` map, never a
free-text family, because a free value would land inside a CSS declaration. D999.1-04 is
narrowed, not deleted: uniformity now holds within one caption rather than across the list, and
per-word emphasis stays deferred.

**Phone rendering is a defect in the same CSS block, folded in here.**
`.shotname` is `clamp(1.7rem, 2.75vw, 3.25rem)` — the caption is POSITIONED inside the photo
frame but SIZED against the viewport. On a TV the two boxes nearly coincide, so nobody saw it.
On a 390px phone `2.75vw` is 10.7px, the `1.7rem` floor wins at 27.2px, and a 16:9 photo
reduced to a thin band carries a caption bigger than the photo can hold, which
`-webkit-line-clamp: 2` then truncates. Fix: `container-type: inline-size` on `.photo-frame`
and sizing from a measured `--photo-w` custom property published by a ResizeObserver, with a
`100vw` var() fallback so a browser without one still improves on the bug. Container queries
were the first design and do NOT work here: `container-type: inline-size` applies inline-size
containment, and the box captions live in is shrink-to-fit around the photograph, so containing
it collapses it to zero width. Insets and padding need no measurement — percentages there
already resolve against the photo box. This deliberately changes TV output for non-16:9 frames — a 4x6
drops to roughly 19px and a 2x6 strip to roughly 10px against today's uniform 52px, using the
frame-width shares measured in §999.1. Operator accepted 2026-08-20; the coefficient is
expected to need tuning by eye on the real TV. Phones only became an audience for this page on
2026-08-20, when the slides view went onto a public hostname.

**Disabled captions are filtered server-side.** The slides page is published on a public
hostname as of 2026-08-20, so a disabled caption must never be delivered to a viewer at all.

Plans:
- [ ] TBD (promote with /gsd-review-backlog when ready)

### Phase 999.3: Ack walk-up không nên bị tính một retry (BACKLOG)

**Goal:** Một khách bị người đi ngang bấm start tại booth không bị tính một retry trong
ngân sách retry của chính họ. Hôm nay họ bị.

**Nguồn:** Phase 18 — ghi trong `18-UAT.md` § "Dọn khi đóng phase" mục 5 và
`18-REVIEW-DISPOSITION.md`. Quyết định của người dùng 2026-10-09: **Backlog**, không chặn v1.1.

**Khuyết tật, đã đo:** AGT-08/WR-04 làm Agent huỷ vòng retry readiness khi một
`session_start` **cục bộ** tới, và nó ack bằng chuỗi
`'a local session started while waiting for the start screen'`
(`dslrbooth-agent/src/commands.ts:90`). Phía server, `QueueService` phân loại ack lỗi bằng
`/not on the start screen/i` (`mirror-request/src/queue/queueService.ts:836`). Chuỗi của Agent
chứa *"waiting for the start screen"* chứ **không** chứa *"not on the start screen"*, nên nó
không khớp, rơi xuống nhánh `else` (`:851`) và đi vào `handleStall(jobId, 'agent_nak', reason)`
— đường **tiêu một retry**. Nhánh khớp regex (`:837-850`) thì dùng
`requeueNoRetry` + `busyNakCounts` + dispatch hold, tức là **không** tiêu retry; đó mới là
cách xử lý đúng cho ca này, vì nguyên nhân không phải lỗi của khách.

**Vì sao nó sẽ nổ thường hơn sau phase 18:** trước 18-05 thì phép so `localStartAt > arrivedAt`
bỏ sót ca cùng millisecond và ca `session_start` bắn trong lúc `await closeDisplay()`, nên
đường huỷ này ít chạy. Bộ đếm thế hệ của AGT-08 cộng phép kiểm WR-04 sau `sleep`
(`commands.ts:126`) làm nó chạy **đúng** và do đó chạy **nhiều hơn** — mỗi lần là một retry
bị tính oan.

**Phạm vi gợi ý (chưa plan):** phân loại ack theo **mã** chứ không theo khớp chuỗi tự nhiên.
Chuỗi tự do đi qua hai repo là chỗ khuyết tật này sinh ra, nên vá bằng cách nối thêm một
regex sẽ để lại đúng cái bẫy đó cho lần sau. Cần một field phân loại trên frame `ack`
(ví dụ `reasonCode: 'booth_busy' | 'local_session' | …`), Agent đặt, server đọc, và một
đường tương thích ngược cho Agent bản cũ chưa gửi field đó.

**Success Criteria** (what must be TRUE):
  1. Một ack `local_session` làm job được requeue **không tiêu retry**: `total_retries` của job
     không đổi, và job không đi qua `handleStall(…, 'agent_nak')`.
  2. Một ack `booth_busy` giữ nguyên hành vi hôm nay: `requeueNoRetry` + `busyNakCounts` tăng +
     dispatch hold luỹ thừa, fail ở lần thứ 8 với `booth_busy_timeout`.
  3. Một ack lỗi **thật** (password sai, `ECONNREFUSED`, `Cannot GET /api/start`) vẫn đi vào
     `handleStall(…, 'agent_nak')` và vẫn tiêu một retry — bản sửa không được làm mất đường đó.
  4. Agent bản cũ không gửi field phân loại vẫn được xử lý như hôm nay (không regression trên
     đường tương thích ngược).

**Plans:**
- [ ] TBD (promote với /gsd-review-backlog khi cần)
