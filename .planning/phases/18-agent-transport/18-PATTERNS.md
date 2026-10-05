# Phase 18: Agent Transport & Observability - Pattern Map

**Mapped:** 2026-10-05
**Files analyzed:** 22 (8 test mới phía server/Agent + ca mới trong file có sẵn, 14 file nguồn sửa)
**Analogs found:** 22 / 22 (AGT-12 `trigger-bind.test.ts` chỉ role-match)

Mọi analog dưới đây đều là file git-TRACKED (đã kiểm `git ls-files` cho các file test lõi) và nằm cùng repo với file đích. Ranh giới theo orchestrator: server analog cho file server, Agent analog cho file Agent.

**Đính chính D-01:** AGT-08 là phía Agent (`dslrbooth-agent/src/commands.ts:83-84`), không phải `queueService.ts`. Nửa server = AGT-09, AGT-10, OBS-04, nửa server của AGT-11. Nửa Agent = AGT-06, AGT-08, AGT-11-Agent, AGT-12.

## File Classification

### Nửa server (`mirror-request/`)

| File mới/sửa | Role | Data Flow | Analog gần nhất | Chất lượng |
|---|---|---|---|---|
| `src/queue/queueService.ts` (kẹp tuổi event trong `onAgentEvent`, đường lỗi gửi muộn) | service | event-driven | chính nó, `onAgentEvent` dòng 1018-1027 và `sessionEnded()` dòng 396-421 | exact |
| `src/agent/agentServer.ts` (`sendCommand` dòng 252-253; trả lời `config_request` dòng ~193-205) | service | request-response (WS) | chính nó, `sendEvent`/handler `config_request` | exact |
| `src/ingestion/dbPoller.ts` (trường `lastSuccessAt`/`consecutiveFailures`) | service | batch (poll) | chính nó, `doPoll()` dòng ~79-125 | exact |
| `src/ops/healthRoute.ts` (warning ingestion) | route/utility | request-response | nhánh OBS-03 `NOTIFY_WEBHOOK_URL` trong cùng file | exact |
| `src/app.ts`, `src/index.ts` (nối poller vào `createApp`) | config/wiring | request-response | `createApp({ config, store, queue, agentServer })` tại `index.ts:35` | exact |
| `src/agent/agentConfigContract.ts` (hằng allow-list trigger) | config | transform | `SAFE_AGENT_CONFIG_FIELDS` dòng 13-18 cùng file | exact |
| `src/cms/cmsAgentRoutes.ts` (từ chối khoá mới) | route | CRUD | nhánh `const unhandled: never = key` dòng 106-117 | exact |
| `test/queue-stale-session-end.test.ts` (AGT-09) | test | event-driven | `test/queue-orphan-session-end.test.ts` | exact |
| `test/agent-send-command-failure.test.ts` (AGT-10) | test | request-response (socket thật) | `test/agent-event-replay.test.ts` (AgentServer + `ws` thật) + `queue-dispatch-connectivity.test.ts` (tầng queue) | role-match |
| `test/agent-event-types-contract.test.ts` (AGT-11) | test | transform (đọc mã nguồn) | `test/agent-config-message.test.ts` (khẳng định hai mảng bằng nhau) | role-match |
| `test/db-poller-status.test.ts` (OBS-04) | test | batch | `test/db-poller.test.ts` | exact |
| `test/health-ingestion.test.ts` (OBS-04) | test | request-response | `test/health-endpoint.test.ts` | exact |

### Nửa Agent (`dslrbooth-agent/`)

| File mới/sửa | Role | Data Flow | Analog gần nhất | Chất lượng |
|---|---|---|---|---|
| `src/agent.ts` (AGT-06 dòng ~212; AGT-11 bộ lọc) | service | event-driven | chính nó, `onEvent` dòng ~200-217 | exact |
| `src/commands.ts` (AGT-08 dòng 83-84) | service | request-response | chính nó | exact |
| `src/liveConfig.ts` (AGT-11 `assign`) | model/config | transform | `switch (key)` dòng 158-183 | exact |
| `src/triggers/server.ts` (AGT-12 dòng 86) | service | request-response (HTTP) | chính nó | exact |
| `test/agent-event-id.test.ts` (AGT-06) | test | event-driven | `test/agent-lifecycle.test.ts` | exact |
| `test/agent-event-filter.test.ts` (AGT-11) | test | event-driven | `test/agent-lifecycle.test.ts` + `test/config-reload.test.ts` | role-match |
| `test/trigger-bind.test.ts` (AGT-12) | test | request-response (socket thật) | `test/agent-lifecycle.test.ts` (import `net`, hỏi OS) | role-match |
| ca mới trong `test/command-retry-until-ready.test.ts` (AGT-08) | test | request-response | chính nó, `harness()` | exact |

## Pattern Assignments

### `mirror-request/test/queue-stale-session-end.test.ts` (test, event-driven) — AGT-09

**Analog:** `mirror-request/test/queue-orphan-session-end.test.ts`

**Imports + hằng** (dòng 1-9):
```typescript
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueueService, queueLogger } from '../src/queue/queueService';
import type { LocalStore } from '../src/state/localStore';
import { createPendingPrintRegistry } from './helpers/pendingPrintRegistry';
import { NO_PHOTO_SWEEP_STUB } from './helpers/noPhotoSweep';

const JOB_ID = '7A7R6Y56';
const RETAKE_GRACE_MS = 500;
```

**Store giả có trạng thái** (dòng 11-48): `buildStore()` giữ `booth`, `currentJobId`, `attemptOpen`, `attemptNo`, trả `getBoothAttempt`, `openBoothAttempt`, `requeueWithRetry: vi.fn()`, `...NO_PHOTO_SWEEP_STUB`. Cần thêm một getter `updated_at` (ví dụ `getBoothUpdatedAtMs`; tên chốt theo mã nguồn thật `booth_state.updated_at`) mà ca kẹp đọc.

**Core pattern** (dòng 52-75):
```typescript
vi.useFakeTimers();
const { store, jobStatus } = buildStore();
const service = new QueueService(store, {
  SESSION_TIMEOUT_MS: 5_000, NEXT_GUEST_COUNTDOWN_MS: 5_000,
  SESSION_MAX_RETRIES: 2, RETAKE_GRACE_MS,
});
service.bindIsAgentOnline(() => true);
service.bindSendCommand(() => {});
service.bindAnnouncement(() => {});
const warnSpy = vi.spyOn(queueLogger, 'warn');
service.enqueueJob(JOB_ID);
vi.advanceTimersByTime(5_000);
service.onAgentEvent('session_end', JOB_ID, {});
expect(warnSpy).toHaveBeenCalledWith(`session_end ignored for ${JOB_ID}: ...`);
expect(store.getBoothAttempt()).toEqual({ attemptOpen: false, attemptNo: 0 });
```
Ba giá trị `timestamp` quanh mốc (`updatedAt - 60_000`, `+1_000`, vắng) truyền qua tham số `payload` hoặc theo chữ ký `onAgentEvent(eventType, jobId, payload)` (xem 18-RESEARCH; chỗ lấy `timestamp` do planner chốt). Ca `LocalStore` thật theo khuôn `agent-event-replay.test.ts` (`new LocalStore(path.join(dir, 'store.db'))`, `mkdtempSync`).

**Mã sửa** — `src/queue/queueService.ts:1018-1027`:
```typescript
onAgentEvent(eventType: string, jobId?: string, payload?: Record<string, unknown>): void {
  this.logAgentEvent(eventType, jobId, payload);   // GIỮ là câu lệnh đầu tiên (comment dòng 1019-1023)
  if (eventType === 'session_end') {
    this.sessionEnded();   // chữ ký `sessionEnded(): void` bị ghim ở queue-ignored-branches.test.ts:352 — KHÔNG đổi
```
Đặt phép kẹp TRƯỚC `this.sessionEnded()` và chỉ cho `session_end`; `file_upload` cũ vẫn phải tới `onFileUpload`.

---

### `mirror-request/test/agent-send-command-failure.test.ts` (test, request-response) — AGT-10

**Analog tầng transport:** `mirror-request/test/agent-event-replay.test.ts`

**Imports + dựng server thật** (dòng 1-37):
```typescript
import http from 'http'; import fs from 'fs'; import os from 'os'; import path from 'path';
import { WebSocket } from 'ws';
import { AgentServer } from '../src/agent/agentServer';
import { LocalStore } from '../src/state/localStore';
// beforeEach:
dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-event-replay-'));
store = new LocalStore(path.join(dir, 'store.db'));
server = http.createServer();
agentServer = new AgentServer({ store });
agentServer.start(server);
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
client = new WebSocket(`ws://127.0.0.1:${address.port}/agent`, {
  headers: { authorization: 'Bearer test-agent-token' },
});
await new Promise<void>((resolve, reject) => { client.once('open', resolve); client.once('error', reject); });
```
Teardown (dòng 39-45): `client?.close(); agentServer?.stop(); await new Promise(r => server?.close(() => r())); store?.close(); fs.rmSync(dir, {recursive:true, force:true})`. Sau khi có kết nối, lấy `ws` phía server rồi `_socket.destroy()` (truy cập private trong test), gọi `sendCommand(payload, spy)`, assert `err.code === 'ERR_STREAM_DESTROYED'`.

**Analog tầng queue:** `mirror-request/test/queue-dispatch-connectivity.test.ts` — `buildStore(queued)` với `requeueWithRetry = vi.fn().mockReturnValue({ retries: 1 })`, `requeueNoRetry = vi.fn(...)`, `CONFIG = { SESSION_TIMEOUT_MS: 30_000, NEXT_GUEST_COUNTDOWN_MS: 5_000, SESSION_MAX_RETRIES: 2 }`; `bindSendCommand` stub giữ đối số thứ hai để gọi lại sau dispatch.

**Mã sửa** — `src/agent/agentServer.ts:245-254` (hiện tại):
```typescript
sendCommand(payload: { type: string; action: string; jobId: string; mode?: string }): boolean {
  if (!this.agentConn || this.agentConn.ws.readyState !== WebSocket.OPEN) {
    logger.warn('Agent WS: cannot send command — no connection');
    return false;
  }
  this.agentConn.ws.send(JSON.stringify(payload));   // dòng 252-253: chuyển thành ws.send(data, (err) => ...)
  return true;
}
```
Giữ nhánh "không kết nối -> `return false`" nguyên khuôn, và dùng `sendEvent` (dòng 256-259) làm bản sao cấu trúc, đừng đụng nó.

---

### `mirror-request/test/agent-event-types-contract.test.ts` (test, transform) — AGT-11

**Analog:** `mirror-request/test/agent-config-message.test.ts` (comment đầu `agentConfigContract.ts:3-12` mô tả đúng việc: "the two arrays are asserted equal ... a divergence surfaces as a red test"). Khuôn: đọc `queueService.ts` bằng `fs.readFileSync`, trích tập `eventType === '…'` trong thân `onAgentEvent`, assert `size === 6` TRƯỚC, rồi `toEqual` với hằng số. (`phase8-cutover-readiness.test.ts` 500-556 là khuôn kiểm cắt mã nguồn nếu cần thêm.)

**Mã sửa** — `src/agent/agentConfigContract.ts`: thêm hằng cạnh dòng 13-18, theo khuôn:
```typescript
export const SAFE_AGENT_CONFIG_FIELDS = [
  'logLevel', 'autoOpenDisplay', 'dslrBoothApiPort', 'dslrBoothPassword',
] as const;
export type SafeAgentConfigField = (typeof SAFE_AGENT_CONFIG_FIELDS)[number];
```
Danh sách trigger là field do server sở hữu, KHÔNG nằm trong `SAFE_AGENT_CONFIG_FIELDS` (hàng DB không chứa nó). Ghép vào `readAgentConfigForAgent(store)` (dòng 80) để cả ba đường trả lời (hàng tốt / hỏng / chưa có) đều mang nó. Handler gửi ở `agentServer.ts:~200-206`: `const data = this.configRequestHandler(); ... this.sendEvent({ type: 'config', data });`, giữ nguyên ràng buộc T-08-19 (không đọc `msg`).

**CMS** — `src/cms/cmsAgentRoutes.ts:106-117`: gate typecheck thật là `const unhandled: never = key;` kèm `log.warn('Refused Agent configuration save carrying unvalidated field "${String(unhandled)}"')`; khoá mới phải được thêm làm một nhánh từ chối tường minh để `tsc` không đỏ.

---

### `mirror-request/test/db-poller-status.test.ts` (test, batch) — OBS-04

**Analog:** `mirror-request/test/db-poller.test.ts`

**Imports + khuôn spy `createPool`** (dòng 1-53) — bắt buộc dùng `createRequire`, KHÔNG dùng `vi.mock` (comment dòng 8-21 giải thích vì sao):
```typescript
import { createRequire } from 'node:module';
import { LocalStore } from '../src/state/localStore';
import { DBPoller } from '../src/ingestion/dbPoller';
const nodeRequire = createRequire(import.meta.url);
const mysql2Promise = nodeRequire('mysql2/promise');
// beforeEach
dbPath = path.join(dir, 'test.sqlite'); store = new LocalStore(dbPath);
queryMock = vi.fn().mockResolvedValue([[]]);
getConnectionMock = vi.fn().mockResolvedValue({ query: queryMock, release: releaseMock });
createPoolMock = vi.spyOn(mysql2Promise, 'createPool').mockReturnValue({
  getConnection: getConnectionMock, end: endMock,
});
// afterEach: vi.restoreAllMocks(); store.close(); fs.rmSync(dir, { recursive: true, force: true });
const poller = new DBPoller(3000, 50, store, { host: 'h', port: 3306, /* database, user, password */ });
```
Ca `createPool` ném: `createPoolMock.mockImplementation(() => { throw new Error('x') })` -> `unavailable`.

**Mã sửa** — `src/ingestion/dbPoller.ts`:
- Ghi nhận ở trong `doPoll()` (dòng ~79-106), TRƯỚC `if (records.length === 0) return;` (dòng 106, đường "ngoài giờ sự kiện" bình thường). Đóng dấu trong `.then()` của `start()` (dòng 66-70) là sai: `doPoll` nuốt mọi lỗi nên `.catch` ở dòng 71-77 là mã chết.
- Hai nhánh "poller tắt": `if (!this.dbConfig.user)` (dòng 38-41) và `catch` quanh `require('mysql2/promise')` + `createPool` (dòng 43-63, một `try` bọc cả hai) phải đặt trạng thái `unavailable`.
- Không suy từ `db_poll_cursor.updated_at` (D-06).

---

### `mirror-request/test/health-ingestion.test.ts` (test, request-response) — OBS-04

**Analog:** `mirror-request/test/health-endpoint.test.ts`

**Imports + builder fixture** (dòng 1-4, 33-70):
```typescript
import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { buildHealthReport, createHealthRouter, type HealthDeps } from '../src/ops/healthRoute';

function storeWith(over: Partial<HealthDeps['store']> = {}): HealthDeps['store'] {
  return { getBoothState: () => 'IDLE', countQueueJobsByStatus: () => ({ completed: 11 }), /* ... */ ...over };
}
function cfg(over: Partial<HealthDeps['config']> = {}): HealthDeps['config'] {
  return { CMS_IP_WHITELIST: [CMS_IP], WEBHOOK_HMAC_SECRET: 'a'.repeat(64),
           NOTIFY_WEBHOOK_URL: LOOPBACK_WEBHOOK, /* ... */ ...over };
}
```
Mọi fixture phải qua hai builder này (comment dòng 31-35: suite không typecheck `test/`, thiếu method là TypeError lúc chạy). Thêm `ingestion` giả vào `HealthDeps` (opt-in) và dùng các seam `uptimeSeconds`/`now` đã có để assert ân hạn và tuổi poll.

**Mã sửa** — `src/ops/healthRoute.ts`. Đặt nhánh warning mới theo đúng khuôn OBS-03 (dòng ~118-135), ở TRÊN khối `return`:
```typescript
// OBS-03 ... The branch sits HERE, above the `return`, because `status` is computed from
// `warnings.length` INSIDE the return block: a push placed after it would add
// a line to `warnings` and never move `status` off 'ok'.
if (!deps.config.NOTIFY_WEBHOOK_URL) {
  warnings.push('NOTIFY_WEBHOOK_URL is not configured: ... ');   // hằng chuỗi, không nội suy
}
```
Văn bản warning là hằng/đếm/enum, không có chuỗi lỗi hay host DB (header `healthRoute.ts`, ASVS V7). `HealthDeps` mở rộng dạng optional để các fixture hiện có không vỡ (`HealthDeps` ở dòng ~56-96).

**Wiring** — `src/index.ts:35-48`: hiện tại `createApp({ config, store, queue, agentServer })` (dòng 35) đứng TRƯỚC `new DBPoller(...)` (dòng 37). Phải đảo thứ tự (dựng `poller` trước) rồi truyền `poller` vào `createApp`, và thêm tham số tương ứng vào `ServiceDeps` trong `src/app.ts` (`createApp(deps: ServiceDeps)` dòng 54) để bỏ `poller` khỏi lời gọi thì `npm run typecheck` đỏ (gate hợp lệ vì `src/**`).

---

### `dslrbooth-agent/test/agent-event-id.test.ts` (test, event-driven) — AGT-06

**Analog:** `dslrbooth-agent/test/agent-lifecycle.test.ts`

**Imports + harness** (dòng 1-70):
```typescript
import { afterEach, describe, expect, it, vi } from 'vitest'
import http from 'http'; import net from 'net'; import fs from 'fs'; import os from 'os'; import path from 'path'
import { WebSocketServer, type WebSocket } from 'ws'
import type { Config } from '../src/config'
import type { Logger } from '../src/logging/logger'
import { createAgent } from '../src/agent'

function makeLogger(): Logger {
  return { info: () => {}, warn: () => {}, error: () => {}, debug: () => {}, level: 'info', transports: [] } as unknown as Logger
}
const closers: Array<() => Promise<void>> = []
afterEach(async () => { vi.restoreAllMocks(); while (closers.length) await closers.pop()?.() })

async function startBoothStub(): Promise<{ port: number; urls: string[] }> { /* http.createServer, listen(0, '127.0.0.1') */ }
```
Test dùng `WebSocketServer` thật làm service stub và `createAgent` thật. Hai lifetime với `Date.now` cố định (`vi.spyOn(Date, 'now').mockReturnValue(FIXED)`, dùng `mockReturnValue` chứ không `mockReturnValueOnce`, theo 18-RESEARCH).

**Mã sửa** — `src/agent.ts:211-213`:
```typescript
const timestamp = Date.now()
const message: OutboxEvent = {
  type: 'event',
  event_id: `${timestamp}-${eventSequence++}`,   // thay bằng crypto.randomUUID(); bỏ `let eventSequence = 0`
```
Khuôn Agent không dùng dấu chấm phẩy, nháy đơn. Giữ `timestamp` ở trường `timestamp` (server AGT-09 đọc nó).

---

### `dslrbooth-agent/test/agent-event-filter.test.ts` (test, event-driven) — AGT-11 Agent

**Analog:** `dslrbooth-agent/test/agent-lifecycle.test.ts` (dựng `createAgent` + `WebSocketServer` stub) + `dslrbooth-agent/test/config-reload.test.ts` (dòng 1-50: `BOOT_CONFIG: Config`, `makeLogger()` với `vi.fn()`, nhập `LiveConfig`, `SAFE_AGENT_CONFIG_FIELDS`, `createServiceMessageHandler`, `requestConfig`).

**Mã sửa:**
- `src/agent.ts` `onEvent` (dòng ~200-217). Thứ tự bắt buộc:
```typescript
onEvent: (eventType, params) => {
  lastEventAt = Date.now()
  if (eventType === 'session_start') lastLocalSessionStartAt = lastEventAt
  if (eventType === 'session_end') {
    triggerServer?.updateDisplay({ phase: 'idle', guestName: null, endsAt: null })
  }
  // <-- bộ lọc đặt Ở ĐÂY, SAU bookkeeping, TRƯỚC outbox.append/ws.send
  const photoUrl = ...
  outbox.append(message)
  ws.send(message)
```
Lọc xong phải KHÔNG ghi `outbox.append` (ca test: 0 dòng mới trong `event-outbox.jsonl`). Trước khi nhận config (chưa có danh sách) gửi tất cả (fail-open, tương thích Agent cũ <-> server cũ).
- `src/liveConfig.ts`: `assign` dùng `switch (key)` với các `case 'logLevel'`, `'autoOpenDisplay'`, `'dslrBoothApiPort'`, `'dslrBoothPassword'` (dòng 158-183) và KHÔNG có `default`. Danh sách trigger do server đẩy, không nằm trong `SAFE_AGENT_CONFIG_FIELDS` của Agent (dòng 13-20, ghim bằng test với bản server). Thêm xử lý riêng, kiểm kiểu + không rỗng + toàn chuỗi (ASVS V5), không rơi vào `switch` rồi bị bỏ im lặng. Test hiện có ghim "bốn field" cần cập nhật (18-RESEARCH mục AGT-11).

---

### `dslrbooth-agent/test/command-retry-until-ready.test.ts` — ca mới AGT-08

**Analog:** chính file này, `harness()` dòng 1-33:
```typescript
function harness(results: Array<{ isSuccessful: boolean; rawResponse?: string; errorMessage?: string }>) {
  let now = 1_000
  let localStartAt: number | null = null
  const startSession = vi.fn(async () => results.shift() ?? { isSuccessful: false, errorMessage: 'The booth is not on the start screen' })
  const deps = { /* ... */
    getLastLocalSessionStartAt: () => localStartAt,
    readyPollMs: 2_000, readyRetryTotalMs: 4_000,
    now: () => now,
    sleep: vi.fn(async (ms: number) => { now += ms }),   // sleep giả PHẢI tiến `now` (Pitfall AGT-8-1)
  } satisfies CommandDeps
  return { handle: createCommandHandler(deps), ..., startLocalSession: () => { localStartAt = now + 1 } }
}
```
Ca (a) cùng ms: một helper mới đặt `localStartAt = now` (hiện `startLocalSession` đặt `now + 1`, nên không phủ trường hợp bằng nhau). `command-active-job-id.test.ts` có ba fixture cần cập nhật theo 18-RESEARCH.

**Mã sửa** — `src/commands.ts:79-89`:
```typescript
const arrivedAt = (deps.now ?? Date.now)()
...
const localStartAt = deps.getLastLocalSessionStartAt()
if (localStartAt !== null && localStartAt > arrivedAt) {   // gap P12-LOCAL-START-EQUALITY: `>` -> `>=`
  deps.setActiveJobId(undefined)
  const errorMessage = 'a local session started while waiting for the start screen'
  deps.logger.warn(errorMessage)
  deps.send({ type: 'ack', jobId, ok: false, errorMessage })
  return true
}
```
Ca (b) (`session_start` bắn trong `closeDisplay`) cần đọc thêm `12-VERIFICATION.md` và phần `commands.ts` quanh `closeDisplay` để chốt vị trí; ngoài phạm vi excerpt này.

---

### `dslrbooth-agent/test/trigger-bind.test.ts` (test, request-response) — AGT-12

**Analog:** `dslrbooth-agent/test/agent-lifecycle.test.ts` (role-match; nhập `net`, dùng `listen(0, '127.0.0.1')` rồi `server.address()` để hỏi OS; "property under test can only be pinned by asking the OS", comment dòng 12-19). Không có test có sẵn nào gọi `createTriggerServer` trực tiếp, nên khuôn kết nối thử là `net.connect` tới IP từ `os.networkInterfaces()` kèm đối chứng bind `0.0.0.0`; host không có iface thì `it.skip` có thông báo.

**Mã sửa** — `src/triggers/server.ts:86-93`:
```typescript
const server = app.listen(config.port, '0.0.0.0', () => {   // đổi '0.0.0.0' -> '127.0.0.1' (nhánh A)
  logger.info(`Trigger HTTP server listening on port ${config.port}`)
})
server.on('error', (err: Error) => {
  logger.error(`Trigger server error: ${err.message}`)
  config.onError?.(err)     // EADDRINUSE vẫn phải có nghĩa
})
```
`/display` và `/display-state` (dòng 76-77) cùng nghe trên cổng này; nhánh B (tách cổng) cần ca "display vẫn mở từ máy khác". Chờ kết quả MEA-06.

---

## Shared Patterns

### Khuôn bằng chứng mutation (D-05)
**Áp dụng cho:** mọi gate/test của phase.
`git show HEAD:<path> > $SCRATCH/<tên>.head` TRƯỚC khi phá; phá đúng thứ gate canh; đọc thông điệp lỗi để chắc đỏ vì hành vi; `git checkout -- <file>`; `cmp`; `git status --short` rỗng. Không `git stash`, không `state.sync`. Gate cần chuỗi truy cập biến môi trường phải dựng bằng nối chuỗi (D-04).

### Typecheck chỉ phủ `src/**`
**Áp dụng cho:** mọi gate nói "typecheck đỏ". Chỉ ba chỗ hợp lệ: nhánh `never` ở `cmsAgentRoutes.ts:116`, tham số `poller` của `createApp`, và `assign` của `LiveConfig`. `tsconfig.json` không include `test/` hay `scripts/`.

### Dựng DB test thật
**Nguồn:** `mirror-request/test/agent-event-replay.test.ts:20-45`, `db-poller.test.ts:32-52`
`fs.mkdtempSync(path.join(os.tmpdir(), '<tên>-'))` + `new LocalStore(path.join(dir, '<tên>.db'))`; `afterEach`: `store.close()` rồi `fs.rmSync(dir, { recursive: true, force: true })`. Không chạm `data/` production.

### Store giả cho `QueueService`
**Nguồn:** `queue-orphan-session-end.test.ts:11-48`, `queue-dispatch-connectivity.test.ts`
Luôn spread `...NO_PHOTO_SWEEP_STUB` và `createPendingPrintRegistry().registry` (tick() quét registry ở câu lệnh đầu tiên). Bọc `vi.useFakeTimers()` bằng `afterEach(() => vi.useRealTimers())`.

### Ghi log
Server: `queueLogger` (`labelLogger`) cho queue, `logger` cho `agentServer.ts`/`dbPoller.ts`; `labelLogger('health')` cho health. Log AGT-09 không in payload (ASVS V7). Agent: logger được tiêm (`deps.logger`), không import singleton trong `commands.ts`.

### Phong cách mã
Server (`mirror-request`): dấu chấm phẩy, nháy đơn. Agent (`dslrbooth-agent`): KHÔNG dấu chấm phẩy, nháy đơn. Giữ đúng khuôn từng repo.

### Ràng buộc `mirror-request/CLAUDE.md`
Chỉ SELECT với DB backend (OBS-04 chỉ thêm trạng thái trong RAM; `db-poller.test.ts:123-140` ghim điều này); mọi lệnh tới dslrBooth đi qua Agent qua WS; logic nghiệp vụ nằm ở server (Agent chỉ giữ một `Set` do server đẩy xuống, không hardcode danh sách).

## No Analog Found

| File | Role | Data Flow | Lý do |
|---|---|---|---|
| `dslrbooth-agent/test/trigger-bind.test.ts` | test | socket thật | Chưa test nào gọi `createTriggerServer` hay kết nối tới IP LAN của host; chỉ có khuôn dùng `net` chung của `agent-lifecycle.test.ts`. Planner dùng 18-RESEARCH mục AGT-12 cho chi tiết. |
| ca `closeDisplay` của AGT-08 | test | request-response | `harness()` có `closeDisplay: vi.fn(async () => {})` nhưng chưa ca nào bắn `session_start` bên trong nó; cần tự dựng. |

## Metadata

**Phạm vi tìm analog:** `mirror-request/test/`, `mirror-request/src/{queue,agent,ingestion,ops,cms}/`, `dslrbooth-agent/test/`, `dslrbooth-agent/src/{agent,commands,liveConfig}.ts`, `src/triggers/`
**Số dòng tham chiếu chưa tự đọc lại:** `healthRoute.ts` HealthDeps (~56-96) và `app.ts` `ServiceDeps` lấy từ 18-RESEARCH + grep; planner kiểm lại khi sửa.
**Ngày trích xuất:** 2026-10-05
