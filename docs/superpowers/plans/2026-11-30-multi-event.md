# Nhiều sự kiện song song — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một máy chủ `mirror-request` phục vụ nhiều sự kiện chạy song song, mỗi sự kiện một booth, không trộn khách giữa sự kiện.

**Architecture:** Giữ nguyên máy trạng thái `QueueService` và chạy **một instance cho mỗi booth**, mỗi instance nhận một store đã "khoanh" theo booth/sự kiện (`store.forBooth()`) và một kênh Agent riêng (`agentServer.channel()`). Job chỉ được tạo cho vé thuộc sự kiện CMS đang mở (cổng ở lúc tạo job). Store không khoanh (`boothId = 'default'`, `eventId = null`) giữ hành vi cũ để test hiện có vẫn chạy; production không bao giờ dựng `QueueService` trên store không khoanh.

**Tech Stack:** Node 20, TypeScript, Express, `ws`, `better-sqlite3`, `mysql2`, vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-multi-event-design.md`

## Global Constraints

- Không ghi `ets_web`; máy chủ không gọi dslrBooth; logic ở máy chủ. Agent TS/Rust **không sửa**.
- Mọi thay đổi trong `mirror-request/`. Lệnh kiểm: `cd mirror-request && npm run typecheck && npm run lint && npm test`.
- Biến env mới phải pin trong `mirror-request/vitest.config.ts` cùng commit (không dự kiến có biến mới; `AGENT_WS_TOKEN` thành tuỳ chọn).
- Migration SQLite theo mẫu `MIGRATIONS` có tên trong `localStore.ts` (mỗi bước idempotent, kiểm `PRAGMA table_info`).
- TDD: test đỏ trước. Commit theo feature, scope là tên feature, **không** dòng `Co-Authored-By`/`Generated with`.
- UI CMS/TV: dùng skill `ui-ux-pro-max`, theo class/token CMS hiện có.
- 1 sự kiện : 1 booth (`booth.event_id UNIQUE`).
- Cổng nhận khách: job chỉ tạo khi sự kiện đang mở (`is_open = 1`) **và** `received_at >= opened_at`; `opened_at` đặt ở lần mở đầu, không đổi khi mở lại.
- Job còn mở lúc nâng cấp: `failed`, `stall_reason = 'pre_multi_event'`, không xoá dòng.
- Webhook thiếu/không khớp `event_code`: lưu registration, không job, 202 không có `jobId`.

## Review Focus

1. Vé của sự kiện đã gắn nhưng đang **đóng** (hoặc trước lần mở đầu) → không job, kể cả khi mở sau đó (Task 3).
2. Hai Agent online cùng lúc; ack/event mang `jobId` của booth kia → bị bỏ, booth kia không đổi trạng thái (Task 6, 7).
3. Restart máy chủ khi booth B đang BUSY và booth A IDLE → mỗi booth khôi phục đúng trạng thái của mình (Task 4, 7).
4. TV `?event=A` không bao giờ nhận tên/ảnh/số hàng chờ của B; `?event=` lạ hoặc thiếu ở production → từ chối, không lộ dữ liệu (Task 9).
5. Nâng cấp DB đang chạy: Agent cũ dùng `AGENT_WS_TOKEN` vẫn kết nối vào "Booth mặc định" và job đã xong không đổi (Task 2, 5).

---

### Task 1: VIEW có sự kiện, poller đọc và lưu

**Files:**
- Create: `mirror-request/docs/migrations/07-registrations-event.sql`
- Modify: `mirror-request/src/ingestion/dbPoller.ts` (hai câu SELECT ở ~188 và ~254, chỗ gọi `ingestRegistration` ~295)
- Modify: `mirror-request/src/state/localStore.ts` (bảng `registration`, migration, `upsertRegistration`)
- Modify: `mirror-request/src/types.ts` (`Registration`)
- Test: `mirror-request/test/db-poller-event-columns.test.ts`

**Interfaces:**
- Produces: cột `registration.ets_event_id INTEGER`, `registration.ets_event_code TEXT`; `Registration` thêm `ets_event_id?: number | null; ets_event_code?: string | null`.
- Produces: poller gọi `store.ingestRegistration(row, { etsEventCode: row.ets_event_code ?? null })` (tham số thứ hai định nghĩa ở Task 3; ở task này truyền nhưng store bỏ qua).

- [ ] **Step 1:** Viết `07-registrations-event.sql`: `CREATE OR REPLACE VIEW photobooth.registrations` giống `06-registrations-view.sql` (định nghĩa hiện hành), thêm `t.event_id AS ets_event_id`, `e.event_code AS ets_event_code` với `LEFT JOIN ets_web.event_manager_event e ON e.id = t.event_id`, đưa ra cả ở select ngoài. Đầu file: ghi bằng chứng đo 2026-11-30 (53/53, lệch 0) và "tương thích ngược: chỉ thêm cột".
- [ ] **Step 2: Test đỏ** (`db-poller-event-columns.test.ts`, mock `mysql2` theo mẫu `test/db-poller-status.test.ts`):
  - `the poller selects ets_event_id and ets_event_code and stores them on the registration`: mock trả một dòng có `ets_event_id: 42, ets_event_code: 'EVT42'` → `store.getRegistration(id)` có hai giá trị đó.
  - `the poller passes routing with the event code to ingestRegistration`: spy `ingestRegistration` → tham số 2 là `{ etsEventCode: 'EVT42' }`; dòng có `ets_event_code: null` → `{ etsEventCode: null }`.
  - `an old VIEW without the event columns stops the poller with a clear status`: mock ném `ER_BAD_FIELD_ERROR` (`Unknown column 'ets_event_id'`) → `poller.getStatus().lastError` chứa `ets_event_id` và **không** nạp dòng nào; lỗi này không làm process crash.
- [ ] **Step 3:** Chạy `npx vitest run test/db-poller-event-columns.test.ts` → FAIL.
- [ ] **Step 4:** Sửa hai câu SELECT (thêm `ets_event_id, ets_event_code`), migration thêm hai cột `registration` (tên bước `registration.ets_event`), `upsertRegistration` ghi hai cột. Lỗi cột thiếu đi qua đường lỗi poller hiện có (không thêm cơ chế mới).
- [ ] **Step 5:** Test file PASS; `npm test` toàn bộ PASS.
- [ ] **Step 6:** Commit `feat(registration-event): read the ticket's ets_web event from the VIEW`.

### Task 2: Schema nhiều sự kiện và migration nâng cấp

**Files:**
- Modify: `mirror-request/src/state/localStore.ts` (khối `CREATE TABLE`, mảng `MIGRATIONS`)
- Test: `mirror-request/test/multi-event-migration.test.ts`

**Interfaces:**
- Produces (bảng):
  - `event` thêm `ets_event_code TEXT` (unique index khi không NULL), `opened_at INTEGER`, `is_open INTEGER NOT NULL DEFAULT 0`.
  - `booth(id TEXT PK, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, event_id TEXT UNIQUE, created_at INTEGER NOT NULL, last_seen_at INTEGER)`.
  - `queue_job` thêm `event_id TEXT` + index `(event_id, status, queued_at)`.
  - `booth_state` mới khoá `booth_id TEXT PRIMARY KEY` (giữ các cột `state, updated_at, current_job_id, attempt_open, attempt_no`); dòng cũ `id = 1` chép thành `booth_id = 'default'`.
  - `agent_config` thêm/đổi khoá thành `booth_id TEXT PRIMARY KEY`; dòng cũ thành `'default'`.
- Produces: bước migration `multi_event.close_open_jobs`: trên DB **đã có dữ liệu trước bước này**, mọi job `queued|dispatched|in_progress` có `event_id IS NULL` → `failed`, `stall_reason = 'pre_multi_event'`; log `warn` số dòng. DB mới tạo: không làm gì.

- [ ] **Step 1: Test đỏ:**
  - `upgrading a store with the old single-row booth_state keeps its state under booth 'default'`: tạo DB bằng schema cũ (copy DDL cũ vào test), ghi `BUSY` + `current_job_id='J1'` → mở bằng `LocalStore` mới → `store.forBooth('default', null).getBoothState() === 'BUSY'` (forBooth ở Task 4; ở task này dùng truy vấn SQL trực tiếp `SELECT state FROM booth_state WHERE booth_id='default'`).
  - `open jobs at upgrade are failed pre_multi_event, finished jobs untouched, no row deleted`: 1 queued, 1 in_progress, 1 completed → sau mở: 2 `failed/pre_multi_event`, completed giữ nguyên, `COUNT(*)` không đổi.
  - `a fresh store runs the close step on nothing`: DB mới, enqueue một job sau khi mở → job vẫn `queued`.
  - `the migration is idempotent`: mở store hai lần → không lỗi, số dòng không đổi.
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3:** Thêm các bước migration theo mẫu có tên. Đổi khoá bảng bằng tạo bảng mới + chép + đổi tên trong một transaction. Mọi câu hiện có `WHERE id = 1` trên `booth_state`/`agent_config` đổi sang `booth_id = 'default'` (Task 4 thay bằng `this.boothId`).
- [ ] **Step 4:** Test PASS; `npm test` PASS.
- [ ] **Step 5:** Commit `feat(multi-event-schema): per-booth tables and the upgrade migration`.

### Task 3: Vòng đời sự kiện và cổng tạo job

**Files:**
- Modify: `mirror-request/src/state/localStore.ts` (`ingestRegistration`, `enqueueJobRow`, nhóm hàm event)
- Test: `mirror-request/test/multi-event-intake.test.ts`

**Interfaces:**
- Consumes: Task 2 cột `event.*`, `queue_job.event_id`.
- Produces:
  - `linkEventToEts(eventId: string, etsEventCode: string | null): void` — ném `Error('ets_event_code already linked')` nếu mã đã gắn sự kiện khác.
  - `openEvent(eventId: string, now = Date.now()): void` — `is_open = 1`; `opened_at = COALESCE(opened_at, now)`.
  - `closeEvent(eventId: string): void` — `is_open = 0`, giữ `opened_at`.
  - `resolveIntakeEvent(etsEventCode: string | null, receivedAt: number): string | undefined` — id sự kiện CMS có `ets_event_code` khớp, `is_open = 1`, `receivedAt >= opened_at`.
  - `ingestRegistration(input, routing?: { etsEventCode: string | null }): { enqueued: boolean; eventId?: string }` — có `routing`: chỉ tạo job khi `resolveIntakeEvent` ra id, job mang `event_id`; không có `routing`: hành vi cũ, job `event_id = NULL` (chỉ test và đường cũ dùng).
  - `getOpenEvents(): Array<{ id: string; name: string; etsEventCode: string | null }>`.

- [ ] **Step 1: Test đỏ:**
  - `a ticket of a linked open event received after opening gets a job carrying the event id`.
  - `a ticket received while the event is closed gets no job, and none after reopening` (mở → đóng → nạp → mở lại → không job; registration vẫn có).
  - `a ticket received before the first opening gets no job`.
  - `reopening keeps the first cut-off`: mở ở t0, đóng, mở lại ở t2; vé `received_at = t1` (t0<t1<t2, nạp lúc đang mở) → có job.
  - `a ticket with no event code or an unlinked code is stored with no job`.
  - `two events: each ticket's job carries its own event id`.
  - `linking a code already linked to another event throws`.
  - `without routing the legacy path still enqueues with a NULL event` (giữ test cũ).
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3:** Cài đặt; `ingestRegistration` giữ một transaction (upsert + markProcessed + enqueue có điều kiện).
- [ ] **Step 4:** PASS; `npm test` PASS.
- [ ] **Step 5:** Commit `feat(event-intake): only an open, linked event takes new guests`.

### Task 4: Store khoanh theo booth

**Files:**
- Modify: `mirror-request/src/state/localStore.ts`
- Test: `mirror-request/test/booth-scoped-store.test.ts`

**Interfaces:**
- Produces: `forBooth(boothId: string, eventId: string | null): LocalStore` — đối tượng tạo bằng `Object.create(this)` với `boothId`, `eventId` riêng, dùng chung `db`. Store gốc: `boothId = 'default'`, `eventId = null`.
- Mọi hàm `booth_state` (`getBoothState`, `setBoothState`, `setBoothBusy`, `setBoothIdle`, `getBoothAttempt`, `openBoothAttempt`, `closeBoothAttempt`, `getBoothCurrentJobId`, `setBoothCurrentJob`, `getBoothStateDetailed`) và `agent_config` dùng `this.boothId`.
- Khi `this.eventId !== null`, các hàm đọc hàng chờ lọc `queue_job.event_id = this.eventId`: `getNextQueuedJob`, `getQueueLength`, `getQueuedGuestSummaries`, `getQueuedJobs`, `getInFlightJobs`, `getQueuePosition`(nếu ở store), các truy vấn ứng viên của `sweepNoPhotoJobs`/`expirePendingPrints`/`countExpiredAwaitingPendingPrints` (join `queue_job`). Khi `eventId !== null`, `getNextQueuedJob` **không** dùng `eventGateFloor()` (cổng đã ở lúc tạo job).
- Khi `eventId === null`: đúng hành vi hiện tại (test cũ không đổi).

- [ ] **Step 1: Test đỏ:**
  - `two scoped stores keep separate booth state` (A BUSY, B IDLE, gốc không đổi).
  - `a scoped store only sees its own event's queue` (A thấy 2 job của A, B thấy 1 của B; `getNextQueuedJob` đúng cái cũ nhất của mình).
  - `scoped sweeps never touch another event's pending prints / no-photo candidates`.
  - `a job with NULL event is invisible to every scoped store`.
  - `the root store behaves exactly as before` (một ca tiêu biểu: K4 gate vẫn áp).
- [ ] **Step 2:** FAIL. **Step 3:** cài đặt. **Step 4:** PASS + `npm test` PASS.
- [ ] **Step 5:** Commit `feat(booth-scoped-store): scope booth state and queue reads per booth`.

### Task 5: Booth và mã kết nối

**Files:**
- Create: `mirror-request/src/booth/boothToken.ts`
- Modify: `mirror-request/src/state/localStore.ts` (hàm booth), `mirror-request/src/config.ts` (`AGENT_WS_TOKEN` thành tuỳ chọn), `mirror-request/vitest.config.ts` nếu cần
- Test: `mirror-request/test/booth-registry.test.ts`

**Interfaces:**
- Produces (`boothToken.ts`): `newBoothToken(): string` (32 byte ngẫu nhiên, base64url), `hashBoothToken(token: string): string` (sha256 hex).
- Produces (store): `createBooth(name: string): { id: string; token: string }` (token trả **một lần**, lưu hash); `rotateBoothToken(boothId): string`; `attachBooth(boothId, eventId | null): void` (ném nếu sự kiện đã có booth khác); `findBoothByToken(token: string): { id: string; eventId: string | null } | undefined` (so `timingSafeEqual` trên hash); `listBooths(): Array<{ id; name; eventId; lastSeenAt }>`; `touchBooth(boothId, now)`; `ensureDefaultBooth(legacyToken: string | undefined): void` — có token và chưa có booth `'default'` → tạo `booth('default', 'Booth mặc định', hash(token))`, gắn với `active_event.event_id` nếu có.

- [ ] **Step 1: Test đỏ:** `create returns the token once and stores only its hash`; `findBoothByToken matches and refuses a wrong token`; `rotate invalidates the old token`; `one event cannot take two booths`; `ensureDefaultBooth adopts AGENT_WS_TOKEN and the old active event, once`.
- [ ] **Step 2:** FAIL. **Step 3:** cài đặt. **Step 4:** PASS + `npm test`.
- [ ] **Step 5:** Commit `feat(booth-registry): booths with their own connection codes`.

### Task 6: AgentServer nhiều kết nối, kênh theo booth

**Files:**
- Modify: `mirror-request/src/agent/agentServer.ts`
- Test: `mirror-request/test/agent-server-multi-booth.test.ts`

**Interfaces:**
- Consumes: `store.findBoothByToken`, `store.touchBooth` (Task 5).
- Produces: `interface AgentChannel { sendCommand(...); sendEvent(...); isAgentOnline(): boolean; registerAckHandler(fn); registerEventHandler(fn); registerDisconnectHandler(fn); registerConfigRequestHandler(fn) }` — cùng chữ ký các hàm hiện có của `AgentServer`.
- Produces: `AgentServer.channel(boothId: string): AgentChannel` (cùng `boothId` → cùng đối tượng). Kết nối lưu trong `Map<boothId, conn>`; xác thực bằng token → booth; luật thay/từ chối kết nối hiện có áp **trong một booth**. Các hàm cũ trên `AgentServer` giữ, ủy quyền cho `channel('default')` (test cũ).
- `event_ack`/replay giữ nguyên, theo kết nối.

- [ ] **Step 1: Test đỏ** (WS thật trên loopback theo mẫu `test/agent-websocket.test.ts`): `two booths connect at once and neither displaces the other`; `a command on channel A reaches only agent A`; `an ack from agent B reaches only channel B's handler`; `a wrong token is refused`; `a second agent with the same booth token follows the existing replace/refuse rule`; `isAgentOnline is per channel`.
- [ ] **Step 2:** FAIL. **Step 3:** cài đặt. **Step 4:** PASS + `npm test`.
- [ ] **Step 5:** Commit `feat(agent-channels): one live Agent connection per booth`.

### Task 7: BoothRuntime — một QueueService cho mỗi booth

**Files:**
- Create: `mirror-request/src/booth/boothRuntime.ts`
- Modify: `mirror-request/src/queue/queueService.ts` (`createQueueService(channel: AgentChannel, notifier, store)`), `mirror-request/src/index.ts`, `mirror-request/src/app.ts` (`ServiceDeps` thêm `runtime`)
- Test: `mirror-request/test/booth-runtime.test.ts`

**Interfaces:**
- Consumes: `store.forBooth` (T4), `listBooths`/`attachBooth` (T5), `agentServer.channel` (T6).
- Produces: `class BoothRuntime { constructor(deps: { store; agentServer; notifier; config }); start(): void; stop(): void; refresh(): void; forEvent(eventId: string): { boothId: string; queue: QueueService; channel: AgentChannel; store: LocalStore } | undefined; forJob(jobId: string): ...same | undefined; all(): Array<...same> }`.
- `refresh()` (gọi sau mọi thay đổi booth/sự kiện từ CMS): booth có `eventId` → có `QueueService(store.forBooth(id, eventId))` đã `start()`; booth bị gỡ → nếu đang BUSY thì đánh dấu "draining" (không dispatch mới, xử lý xong phiên rồi `stop()`), nếu IDLE thì `stop()` ngay.
- Sự kiện Agent mang `jobId` mà `job.event_id` khác sự kiện của booth → bỏ, `warn` (đặt trong handler của runtime trước khi gọi `queue.onAgentEvent`/`onAgentAck`).
- Mỗi kênh đăng ký `registerConfigRequestHandler(() => readAgentConfigForAgent(boothStore))` với store của booth đó (thay dòng toàn cục ở `app.ts:228`), để Agent xin cấu hình nhận đúng cấu hình booth mình.
- `index.ts`: bỏ `createQueueService(agentServer, notifier)` toàn cục; dựng `BoothRuntime`, `store.ensureDefaultBooth(config.AGENT_WS_TOKEN)` trước `runtime.start()`; photo sweeper dùng `runtime.forJob(jobId)?.queue.resolveAndStorePhotoImage`.

- [ ] **Step 1: Test đỏ:** `each attached booth gets its own running queue`; `an agent asking for config gets its own booth's config`; `booth A busy does not block booth B's dispatch`; `an event from booth A carrying a job of booth B is dropped and B is unchanged`; `detaching a busy booth lets its session finish and dispatches nothing new`; `restart: B BUSY and A IDLE are restored per booth`; `no runtime is ever built on the root store` (spy `new QueueService` nhận store có `eventId !== null`).
- [ ] **Step 2:** FAIL. **Step 3:** cài đặt. **Step 4:** PASS + `npm test`.
- [ ] **Step 5:** Commit `feat(booth-runtime): run one queue per booth`.

### Task 8: Trang khách theo job

**Files:** Modify `mirror-request/src/status/statusRoute.ts`, `src/app.ts`. Test: `mirror-request/test/status-multi-event.test.ts`.

**Interfaces:** Consumes `runtime.forJob(jobId)`. `/status/:jobId` dùng `queue`, `channel`, `store` của runtime của job; job không có runtime (sự kiện chưa gắn booth) → `waiting` như hiện nay với `agentOnline: false`, không lỗi. Hợp đồng 8 khoá của `guestStatus.ts` không đổi.

- [ ] **Step 1: Test đỏ:** `position and booth state come from the job's own booth`; `a job of an event with no booth reads waiting, not an error`; `the response keys are unchanged`.
- [ ] **Step 2-4:** FAIL → cài đặt → PASS + `npm test`.
- [ ] **Step 5:** Commit `feat(status-per-booth): the guest page reads its own booth`.

### Task 9: Màn hình theo sự kiện

**Files:** Modify `mirror-request/src/display/displayServer.ts`, `src/display/displayPage.ts`, `src/display/slidesPage.ts`, `src/app.ts`, `src/index.ts`. Test: `mirror-request/test/display-multi-event.test.ts`.

**Interfaces:**
- `DisplayServer` opts thêm `resolveEvent?: (eventId: string) => { queue; channel; store; eventId } | undefined` và `requireEvent?: boolean`. WS `/display?event=<id>`: có `resolveEvent` → snapshot dựng từ runtime đó và `eventConfig`/ảnh của **sự kiện đó** (`getEventConfig(eventId)`, không `getActiveEventConfig()`); `requireEvent` mà thiếu/không tìm thấy → đóng socket mã 4404, không gửi snapshot. Không có `resolveEvent` → hành vi cũ (test cũ).
- Diff/broadcast giữ theo từng client (mỗi client có `lastSent` riêng theo sự kiện).
- Trang HTML đọc `event` từ `location.search` và nối vào URL WS. `/display-screen` không có `event` ở production → trang chọn sự kiện đang mở (chỉ tên, không dữ liệu khách).
- UI: skill `ui-ux-pro-max`, dùng token/class sẵn có.

- [ ] **Step 1: Test đỏ:** `a screen for event A receives only A's names, queue and photos`; `an unknown or missing event is closed with 4404 and receives nothing when requireEvent`; `the chooser page lists open events by name only`; `boothPaused reflects only the event's own booth fault`.
- [ ] **Step 2-4:** FAIL → cài đặt → PASS + `npm test`.
- [ ] **Step 5:** Commit `feat(display-per-event): each room screen follows one event`.

### Task 10: CMS sự kiện — gắn mã ets, Mở/Đóng, bỏ "đang phát"

**Files:** Modify `mirror-request/src/cms/cmsEventRoutes.ts`, `cmsEventPages.ts`, `cmsPhotoRoutes.ts`, `cmsPhotoPages.ts` (nếu cần). Test: `mirror-request/test/cms-event-open-close.test.ts`.

**Interfaces:** Consumes `linkEventToEts`, `openEvent`, `closeEvent`, `runtime.refresh()`. Routes: `POST /cms/api/events/:id/ets-code` `{ etsEventCode }`; `POST /cms/api/events/:id/open`; `POST /cms/api/events/:id/close`; mỗi route gọi `runtime.refresh()`. Bỏ route/nút "Kích hoạt"; ảnh lọc theo `?event=` (mặc định: sự kiện được chọn trên trang, không theo `active_event`).
- Copy cố định: nút "Mở sự kiện" có xác nhận "Chỉ khách check-in từ bây giờ mới vào hàng chờ." ; "Đóng sự kiện" có xác nhận "Ngưng nhận khách mới và ngưng gọi. Khách đang chờ được giữ lại."

- [ ] **Step 1: Test đỏ:** `linking a code shows it on the event page and a duplicate code is refused with 409`; `open then close toggles intake (via store) and calls runtime.refresh`; `the activate route is gone (404)`; `the photo page lists only the chosen event's photos`.
- [ ] **Step 2-4:** FAIL → cài đặt → PASS + `npm test` (cập nhật test cũ của "Kích hoạt" cho đúng hành vi mới, không xoá kiểm tra bảo mật/CSRF).
- [ ] **Step 5:** Commit `feat(cms-event-open-close): link ets events and open or close them`.

### Task 11: CMS Booth — tạo mã, gắn sự kiện, trạng thái, cấu hình Agent

**Files:** Modify `mirror-request/src/cms/cmsBoothRoutes.ts`, `cmsBoothPages.ts`, `cmsAgentRoutes.ts`, `cmsAgentPages.ts`, `cmsRouter.ts`. Test: `mirror-request/test/cms-booths.test.ts`.

**Interfaces:** Consumes Task 5 store hàm booth, `runtime`. Routes: `POST /cms/api/booths` `{ name }` → `{ id, token }` (token hiện **một lần** trên trang); `POST /cms/api/booths/:id/rotate`; `POST /cms/api/booths/:id/attach` `{ eventId | null }` → `runtime.refresh()`; trang `/cms/booths` liệt kê: tên, sự kiện, online (`channel.isAgentOnline()`), trạng thái booth, số đang chờ, lỗi booth (`queue.getBoothFault()`, chỉ hiện lý do trong CMS). Release (`releaseForOperator`) và cấu hình Agent (`agent_config`, đẩy `sendEvent`) theo `:boothId`.

- [ ] **Step 1: Test đỏ:** `creating a booth returns its token once and the list never shows it again`; `attaching a booth to an event already taken returns 409`; `release on booth A cannot touch booth B's job`; `agent config saved for booth A is pushed only to agent A`.
- [ ] **Step 2-4:** FAIL → cài đặt → PASS + `npm test`.
- [ ] **Step 5:** Commit `feat(cms-booths): manage booths and their connection codes`.

### Task 12: /health theo booth

**Files:** Modify `mirror-request/src/ops/healthRoute.ts`, `src/app.ts`. Test: `mirror-request/test/health-multi-booth.test.ts`.

**Interfaces:** `createHealthRouter` deps thêm `booths: () => Array<{ boothId; name; eventId; agentOnline; boothState; fault?: string; queued: number }>` và `unlinkedEtsEvents: () => Array<{ etsEventCode: string | null; tickets24h: number }>` (từ `registration` 24 h không có job và mã không gắn sự kiện nào). Report thêm khoá `booths`. Cảnh báo (degraded): booth gắn sự kiện đang mở mà offline; booth có fault; "sự kiện đang mở nhưng chưa có booth". Cảnh báo **warn, không degraded**: `N vé check-in 24 h của sự kiện ets <code> chưa gắn sự kiện CMS nào`. Bỏ `queuedBlockedByEventGate`/`boothFault` toàn cục.

- [ ] **Step 1: Test đỏ** cho từng cảnh báo trên và `the report lists every booth`.
- [ ] **Step 2-4:** FAIL → cài đặt → PASS + `npm test`.
- [ ] **Step 5:** Commit `feat(health-per-booth): health reports each booth`.

### Task 13: Webhook mang event_code

**Files:** Modify `mirror-request/src/ingestion/mirrorReceiver.ts`. Test: `mirror-request/test/mirror-receiver-event-code.test.ts`.

**Interfaces:** Payload có `event_code` (chuỗi) → `ingestRegistration(reg, { etsEventCode })`. Có job → `200 { accepted: true, jobId }` như cũ; không job (thiếu/không khớp/đóng) → `202 { accepted: true }` **không có** `jobId`, log `warn` (không log PII).

- [ ] **Step 1: Test đỏ:** `a signed payload with a linked open event code gets a job`; `a payload without event_code is stored, 202, no jobId`; `an unlinked code is stored, 202, no jobId`.
- [ ] **Step 2-4:** FAIL → cài đặt → PASS + `npm test`.
- [ ] **Step 5:** Commit `feat(webhook-event-code): route webhook guests by event code`.

### Task 14: Tài liệu vận hành

**Files:** Modify `DEPLOYMENT.md` (mục mới "Nâng cấp lên nhiều sự kiện"), `mirror-request/docs/OPS-RUNBOOK.md` (§1 webhook thêm `event_code`; vận hành booth/sự kiện), `dslrbooth-agent/docs/OPS-RUNBOOK-AGENT.md` (mã kết nối lấy từ CMS → Booth; booth cũ dùng mã hiện tại vẫn chạy), `.planning/STATE.md` (một dòng).

- [ ] **Step 1:** Viết thứ tự nâng cấp: (1) không có sự kiện nào đang chạy; (2) `npm run db:backup`; (3) chủ DB chạy `07-registrations-event.sql`, kiểm `SELECT ets_event_code FROM photobooth.registrations LIMIT 1`; (4) deploy, `pm2 restart mirror-service`; (5) CMS: gắn `ets_event_code` cho sự kiện, tạo/gắn booth, Mở sự kiện; (6) `curl /health` đọc `booths`.
- [ ] **Step 2:** Commit `docs(multi-event): upgrade and operating steps`.
