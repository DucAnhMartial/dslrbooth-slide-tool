# Audit kiến trúc hệ thống Photobooth — 2026-11-29 (bản cập nhật lần 2)

Phạm vi: `mirror-request/` (Extension Service), `dslrbooth-agent/` (Agent Electron/TS),
**`dslrbooth-agent-rs/` (Agent Rust/Tauri 2, mới)**, CI (`.github/workflows/ci.yml`), triển khai
(`mirror-request/ecosystem.config.js`, `scripts/healthAlert.sh`, `scripts/backupDatabase.ts`),
tài liệu (`DEPLOYMENT.md`, `SECURITY.md`, hai runbook, `.planning/`). Bỏ qua `web-slide/` (đã ngưng).

- Bản 1: HEAD `e67f727`. **Bản này: nhánh `fix/arch-audit-2026-11-29`, HEAD `5c16800`** (64 commit sau `e67f727`).
- Phương pháp: đọc mã và test của từng sửa (không tin commit message), chạy ba bộ test read-only trong
  worktree tạm (đã xoá):
  - `mirror-request`: `npx vitest run` → **134 file, 1558 test, xanh**.
  - `dslrbooth-agent`: `npm run build` + `npx vitest run` → **27 file, 336 test, xanh**.
  - `dslrbooth-agent-rs`: `cargo test -p agent-core` → **104 test / 11 binary, xanh**. `agent-app`: 0 test Rust.
- Máy này là **máy dev**. Trạng thái host (cron, PM2, quyền file, backup) không phải trạng thái
  production, nên các việc host được đánh **Chuyển sang vận hành** (`DEPLOYMENT.md` §11a), không đo lại ở đây.
- Báo cáo đi kèm: `.planning/AUDIT-2026-11-29-data-integrity.md`. Đánh giá khắc phục độc lập:
  `.planning/DATA-INTEGRITY-REMEDIATION-2026-11-29.md` (A1–A19, R1–R16).

---

## Cập nhật 2026-11-29 (lần 2)

**Cái gì đã đổi từ bản 1**

- Lane Q (quy thuộc ảnh, hàng chờ), Lane O (poller, `/health`, transport, crash), Lane A (Agent TS)
  đã gộp, cộng hai vòng review và sửa (`7295348`…`b1a3395`).
- Các sửa chính, đã kiểm trong mã và test:
  - Niêm phong cửa giao muộn (X1).
  - Quy thuộc `file_upload` theo stem `\Prints\` (X2/X3), cộng walk-in khi stem không khớp.
  - Cổng dispatch theo lúc kích hoạt sự kiện (K4).
  - Finalize một transaction (D7).
  - Giữ hàng khi dslrBooth lỗi cấu hình, cộng test câu NAK import từ Agent (K9).
  - Poller đọc chồng 10 phút mỗi 60 s và đối soát 24 h mỗi giờ (D4).
  - Năm cảnh báo `/health` mới: failed, phiên không `processing_start`, đĩa, hàng bị giữ, Agent bị từ chối.
  - Chặn Agent thứ hai (K6), ký webhook (K12), `uncaughtException` cộng backoff PM2 (K14/K5).
  - Script cảnh báo đẩy có dead-man ping (K3).
  - Agent TS: log chỉ ghi khoá param, outbox fsync, phát lại 60 s, gửi kể cả khi ghi outbox lỗi.
- Quyết định của Anh:
  - Không dùng message broker.
  - Đổi sang một sự kiện **khác** thì khách đang chờ của sự kiện cũ bị giữ lại và hiện trong `/health`.
  - 136 job cũ được đóng thành `stale_backlog` trên host thật theo `DEPLOYMENT.md` §11a.5.
- Thành phần mới: **`dslrbooth-agent-rs/`**, bản viết lại Agent cùng hợp đồng với bản TS. Phần Windows
  đã biên dịch nhưng chưa từng chạy (§9).

**Kết luận mới**

- Kiến trúc vẫn đúng và vẫn không cần redesign.
- **Rủi ro số 1 của bản 1 (trộn ảnh) đã đóng cho mọi upload mang đường dẫn `\Prints\`.** Nhánh upload
  không có đường dẫn vẫn mở và chờ MEA-02 trên booth thật.
- **Mã đã xong phần của nó. Phần còn lại chủ yếu là việc host** (cron, `pm2 startup`, chmod, backup
  ngoài đĩa, đóng 136 job) và **việc đo** (MEA-02, khoá sự kiện trong `ets_web`).
- Lô sửa sinh ra **ba rủi ro mới đáng sửa trước sự kiện**:
  - **N1.** Agent Rust trả câu lỗi khác khi dslrBooth tắt, nên server không nhận ra lỗi cấu hình và
    đánh rớt khách.
  - **N2.** Xoá sự kiện đang phát là mở cổng cho toàn bộ backlog.
  - **N3.** Trong lúc giữ hàng vì lỗi cấu hình, TV gọi tên cùng một khách mỗi phút.
- Đếm trạng thái K1–K16: 7 Đã đóng, 3 Đóng một phần, 4 Chuyển sang vận hành, 1 Chờ đo, 1 Còn mở (K15).

---

## Tóm tắt điều hành

- **Kiến trúc vẫn đúng cho bài toán.** Vẫn một process, một SQLite và một booth. Ba ranh giới cứng vẫn
  giữ (§1.3). Lô sửa thêm điều kiện vào predicate SQL và cảnh báo `/health`, không thêm lớp hay hạ tầng nào.
- **Trộn ảnh: đóng khi payload có `\Prints\`.** Ba cơ chế:
  - Upload mang stem của slot khác thì được chuyển cho chủ thật (`queueService.ts:1588-1609`).
  - Walk-up dưới `jobId` cũ thì niêm phong cửa giao muộn (`queueService.ts:638-642`, `localStore.ts:2245-2250`).
  - Stem không khớp slot nào thì giữ làm ảnh walk-in, không gửi cho ai.
  Khi upload không có đường dẫn thì hành vi cũ giữ nguyên, nên X2/X3 chờ MEA-02. Mà MEA-02 hiện **không
  đo được từ log** (N5).
- **Hàng chờ có cổng sự kiện, nhưng chưa có phạm vi sự kiện ở nguồn.** Job nhận trước lúc kích hoạt sự
  kiện thì không được gọi, và `/health` đếm số đó (`localStore.ts:1195-1224`, `healthRoute.ts:293-299`).
  Check-in cùng ngày của sự kiện khác trong `ets_web` vẫn lọt (X7, chờ khoá sự kiện). Có một lỗ mới:
  không có sự kiện nào đang phát thì cổng mở hết (N2).
- **Quan sát đã có đường đẩy**, nhưng chưa được cài:
  - `scripts/healthAlert.sh` báo khi trạng thái đổi và khi `/health` không trả lời, và ping dead-man
    (`HEALTHCHECK_PING_URL`). Có test chạy thật script (`test/health-alert-script.test.ts`).
  - Chỉ chạy được khi cron được cài trên host (§11a.3).
  - Che chữ số trong khoá trạng thái nên số đếm tăng không báo lại (N4).
- **Độ tin cậy process:** `uncaughtException`/`unhandledRejection` → `shutdown(1)` có hạn 5 s
  (`index.ts:115-131`), PM2 `max_restarts: 100000` + `exp_backoff_restart_delay`
  (`ecosystem.config.js:28-29`), cảnh báo đĩa (`app.ts:241-249`). Còn thiếu `pm2 startup` và chính sách
  mới chưa được áp trên host (§11a.1).
- **Bảo mật:**
  - Webhook giao ảnh ký HMAC khi đặt `NOTIFY_WEBHOOK_SECRET` (`notificationService.ts:186-197`).
  - Agent không còn ghi share URL vào log.
  - Giả định LAN cho HTTP/WS thuần đã ghi vào `SECURITY.md`.
  - `.env`/SQLite/log cần chmod trên host (§11a.2).
- **Booth thứ hai cùng token không còn làm hai Agent đá nhau:** kết nối thứ hai bị đóng 4009 khi
  heartbeat của kết nối đầu còn tươi, và `/health` báo trong 15 phút (`agentServer.ts:160-169`).
  Đánh đổi: một Agent thật nối lại sau half-open có thể bị chặn tới 30 s (N8).
- **Agent Rust:**
  - Lõi `agent-core` tương đương bản TS ở mọi điểm hợp đồng đã kiểm, có test pin câu NAK và regex server.
  - Phần Tauri (DPAPI, tray, autostart, installer) chưa từng chạy.
  - Hai rủi ro đáng kể: câu lỗi kết nối lệch (N1) và lưu config không fsync (N6).
- **Tài liệu kế hoạch vẫn trôi:**
  - `STATE.md` dừng ở 2026-10-14, Phase 15.
  - Traceability `REQUIREMENTS.md:259-269` vẫn ghi `Pending` hết.
  - K15 còn mở.

---

## Sơ đồ hệ thống

```mermaid
flowchart LR
  subgraph SRC["MySQL ets_web (của bên bán vé)"]
    V["VIEW photobooth.registrations<br/>SQL SECURITY DEFINER, SELECT-only<br/>chưa có event_id"]
  end
  subgraph SRV["Máy chủ Linux — 1 process Node (PM2 mirror-service, backoff), :3002 0.0.0.0"]
    P["DBPoller 3s LIMIT 50<br/>+ đọc chồng 10' mỗi 60s<br/>+ đối soát 24h mỗi giờ"]
    R["POST /on-register<br/>IP + HMAC, dedupe theo id"]
    S[("SQLite WAL, synchronous=FULL")]
    Q["QueueService<br/>cổng sự kiện, giữ hàng khi booth lỗi cấu hình (RAM)<br/>quy thuộc ảnh theo stem / niêm phong"]
    A["AgentServer WS /agent<br/>Bearer, 1 kết nối, từ chối kết nối 2 (4009)"]
    D["DisplayServer WS /display"]
    ST["GET /status/:jobId"]
    C["/cms"]
    H["/health (+5 cảnh báo mới)"]
    N["NotificationService<br/>ký HMAC nếu có secret"]
    PH["photos/: compositePath, asset store, sweeper"]
    VP["ViewHealthProbe"]
  end
  subgraph HOST["Cron trên host (chưa cài)"]
    HA["healthAlert.sh mỗi 5'"]
  end
  subgraph BOOTH["PC booth Windows"]
    AG["Agent: Electron (TS) HOẶC Tauri (Rust)<br/>outbox JSONL fsync, replay 60s"]
    T["Trigger 127.0.0.1:3001"]
    DB["dslrBooth Local API :1500"]
  end
  FS["fotoshare.co"]
  WH["Receiver NOTIFY_WEBHOOK_URL"]
  AL["ALERT_WEBHOOK_URL"]
  DM["Dead-man (healthchecks.io)"]

  V -->|SELECT| P --> S
  R --> S
  S <--> Q
  Q --> A
  A <-->|"ws:// (LAN) command/ack/event/event_ack"| AG
  AG -->|HTTP| DB
  DB -->|trigger GET| T --> AG
  DB -->|upload| FS
  PH -->|HTTPS| FS
  Q --> PH --> S
  Q --> N -->|"POST (ký nếu có secret)"| WH
  S --> D
  S --> ST
  VP --> V
  VP --> AL
  HA -->|GET loopback| H
  HA -->|đổi trạng thái| AL
  HA -->|ping khi đọc được báo cáo| DM
```

---

## 1. Bối cảnh hệ thống, luồng dữ liệu, ranh giới tin cậy

### 1.1. Luồng đầu-cuối (chỉ ghi chỗ đổi so với bản 1)

1. **Đăng ký.** Truy vấn tiến không đổi: `registered_at > ? ORDER BY registered_at LIMIT ?`
   (`dbPoller.ts:186-192`). Con trỏ đặt bằng dòng cuối lô (`:203-206`). Mới:
   - Sau truy vấn tiến, trong `try` riêng, `rereadUnderCursor()` đọc lại khoảng `(cursor − 10 phút, cursor]`
     mỗi 60 s, và `(cursor − 24 h, cursor]` mỗi giờ (`:208-216, 247-278`).
   - Cả hai lần đọc không có LIMIT. Không lần nào xuống dưới `registrations_floor`; lần start đầu tự đặt
     sàn bằng con trỏ (`:95-98`, `seedRegistrationsCursor.ts:128-129`).
   - Phép trừ thời gian giữ đúng dạng chuỗi của VIEW (`shiftSourceTime`, `:43-46`). Bẫy `T…Z` mà bản
     đánh giá khắc phục nêu đã được tránh.
   - `/on-register` chỉ dedupe theo `id` (`mirrorReceiver.ts:54-63`, `localStore.ts:1081-1087`).
2. **Hàng chờ.** `tick()` (`queueService.ts:1336-1375`). Mới:
   - `getNextQueuedJob()` chỉ trả job có `registration.received_at ≥ active_event.updated_at` khi có sự
     kiện đang phát (`localStore.ts:1195-1224`).
   - Kích hoạt lại **cùng** sự kiện thì giữ mốc cắt (`localStore.ts:2455-2463`).
   - Khi booth lỗi cấu hình thì `dispatchHoldUntil` giữ hàng 60 s mỗi lần (`queueService.ts:846-851`).
3. **Booth.** Agent không đổi về hành vi lệnh. `activeJobId` **vẫn không bị xoá** sau phiên thành công:
   - TS: `dslrbooth-agent/src/agent.ts:175,272`.
   - Rust: `crates/agent-core/src/agent.rs:295-297`.
   Server giờ không còn tin nó một mình khi có stem (bước 5).
4. **Sự kiện → job.** Dedupe `event_id` cùng transaction như cũ (`agentServer.ts:190-222`). Agent phát
   lại phần chưa ack mỗi 60 s (`agent.ts:182-207`).
5. **Ảnh.** `onFileUpload()` (`queueService.ts:1545-1670`):
   - Upload có `\Prints\` mà stem khác slot của `jobId` trên frame: tìm chủ bằng stem trong các slot mở
     trong vòng 1 h (`localStore.ts:2257-2262`).
   - Đúng một chủ thì gán cho chủ đó. Nhiều chủ thì từ chối. Không có chủ thì từ chối, và nếu booth
     trống thì giữ làm ảnh walk-in.
   - Slot đã niêm phong chỉ nhận upload có stem khớp (`stemVerified`, `:1637-1645`).
   - Finalize một transaction (`:776-791`).
6. **Khách / phòng / thông báo.** Không đổi, trừ việc webhook có header ký (`notificationService.ts:186-197`).

### 1.2. Ranh giới tin cậy

| Ranh giới | Phía tin | Phía không tin | Cơ chế | Bằng chứng |
|---|---|---|---|---|
| MySQL → server | VIEW | — | Tài khoản `SELECT`-only. Mã chỉ `SELECT` (test `db-poller.test.ts:116`) | `dbPoller.ts:188,254` |
| `/on-register` | proxy trong allow-list | IP khác | IP + HMAC + timestamp + webhook-id; dedupe chỉ theo `id` | `mirrorReceiver.ts:21-63` |
| Booth → `/agent` | ai có `AGENT_WS_TOKEN` | — | Bearer `timingSafeEqual`; **một** Agent sống, kết nối thứ hai bị 4009 | `agentServer.ts:106-169` |
| Agent → server (nội dung) | — | mọi field | jobId so với `booth_state`; **stem `\Prints\` so với slot**; `photoUrl` qua allow-list host | `queueService.ts:1563-1609` |
| TV / ảnh | IP allow-list | — | chỉ lớp mạng | `app.ts` |
| Khách → `/status/:jobId` | biết `ticket_code` | — | 404 đồng dạng, rate-limit miss | `statusRoute.ts` |
| Operator → `/cms` | IP + session | — | hai lớp | `cmsIpGate.ts`, `cmsAuth.ts` |
| Server → receiver ảnh | — | — | **HMAC nếu `NOTIFY_WEBHOOK_SECRET` khác rỗng** (mặc định rỗng = không ký) | `config.ts:335-337`, `notificationService.ts:186-197` |
| dslrBooth → Agent | loopback | trình duyệt cross-site | Host + `Sec-Fetch-Site` (TS và Rust giống nhau) | `triggers/server.ts:56-66`; `agent-core/src/trigger.rs:56-82,134` |
| Webview Tauri → lõi Agent | UI cục bộ | nội dung từ xa | CSP `default-src 'self'`, không URL từ xa, không plugin shell/fs/updater | `agent-app/tauri.conf.json:24`, `capabilities/default.json` |

### 1.3. Ba ranh giới cứng

1. **Không ghi DB nguồn — giữ.** Hai câu SQL mới của poller đều là `SELECT` (`dbPoller.ts:254`).
   Bản đánh giá khắc phục đã loại hướng binlog/CDC vì nó cần quyền vượt VIEW.
2. **Server không gọi dslrBooth — giữ.** Không có client `:1500` nào trong `mirror-request/src`.
   Bản Rust gọi `:1500` từ Agent, đúng vai (`agent-core/src/dslrbooth.rs`).
3. **Logic ở server — giữ tốt hơn bản 1.** Quyết định "ảnh này của ai" khi có stem đã chuyển về
   server (`queueService.ts:1588-1609`). Hai chỗ Agent vẫn quyết:
   - `activeJobId` cho upload không có stem.
   - Danh sách `forwardedEventTypes`, do server đẩy xuống.

---

## 2. Ranh giới thành phần và độ gắn kết

### 2.1. Trách nhiệm module (thay đổi)

| Module | Dòng (bản 1 → nay) | Nhận xét |
|---|---|---|
| `src/index.ts` | 113 → 131 | Có `crash()`: log, `shutdown(1)`, ép `exit(1)` sau 5 s (`:115-131`) |
| `queue/queueService.ts` | 2012 → 2018 | Bớt phần phân tích path (chuyển ra `photos/compositePath.ts`). Thêm quy thuộc stem và `boothFault` RAM (`:204,846-851,1883`). `resolveAndStorePhotoImage`/`recordWalkInPhoto` **vẫn nằm đây** (`:1710-1860`) |
| `state/localStore.ts` | 2814 → 2879 | Thêm `sealPendingPrint`, `findPendingPrintsByComposite`, cổng sự kiện, `countFailedJobs`, `countSessionsWithoutProcessingStart` — đều là predicate SQL, đúng mẫu "omission-as-guarantee" |
| `ingestion/dbPoller.ts` | ~230 → 307 | Đọc chồng / đối soát trong cùng kết nối, sau truy vấn tiến, có `try` riêng |
| `ops/healthRoute.ts` | 507 → 587 | Năm cảnh báo mới; nguồn cấp qua `deps` tuỳ chọn (`app.ts:241-253`) |
| `photos/compositePath.ts` | mới, 62 | Hàm thuần, có test riêng (`test/photo-composite-path.test.ts`) |
| `scripts/healthAlert.sh` | mới, 84 | Bash + node inline; trạng thái ở `logs/health-alert.state` |

### 2.2. God objects

- `LocalStore`: vẫn **không tách**. Mọi bất biến mới nằm trong predicate:
  - niêm phong: `approved_by IS NOT 'sealed' OR ?` (`localStore.ts:2236-2239`);
  - cổng sự kiện (`:1201-1205`).
- `QueueService`: **K8 làm một phần.** Mới dời `extractCompositePath`/`compositeStem` ra
  (`236affd`). Còn ở lại:
  - `resolveAndStorePhotoImage` và `recordWalkInPhoto` (`queueService.ts:1710-1860`);
  - 6 nhánh fallback cho fixture cũ trong constructor (`:280-296`).
  - Luật quy thuộc mới (`:1588-1609`) làm `onFileUpload` dài hơn và có đệ quy một tầng
    (`this.onFileUpload(owner.jobId, payload)`, `:1600`). Đệ quy đó kết thúc vì lần gọi thứ hai có
    stem bằng slot của chủ.

### 2.3. Hướng phụ thuộc

Không đổi; không có vòng import mới. `healthRoute` vẫn không đọc config trực tiếp. Cảnh báo đĩa nhận
`fs.statfsSync` qua `deps` (`app.ts:241-249`).

### 2.4. Hợp đồng trùng giữa server và Agent

| Hợp đồng | Giữ đồng bộ bằng gì (nay) |
|---|---|
| Field cấu hình an toàn | TS: `test/agent-config-message.test.ts` (import thẳng). Rust: `agent-core/tests/contract.rs` đọc `agentConfigContract.ts` |
| Loại event | test drift `agent-event-types-contract.test.ts` + Rust `contract.rs` |
| **Câu NAK "booth bận"** | TS: hằng `NAK_*` (`dslrbooth-agent/src/commands.ts:64-66`), được `test/queue-nak-backoff.test.ts:86-100` import. **Đóng K9 cho bản TS.** Rust: `contract.rs:48-78` biên dịch regex của `queueService.ts` và kiểm câu Rust. Pin này **một chiều**: không test nào trong `mirror-request/test` đọc bản Rust |
| **Câu lỗi cấu hình dslrBooth** | Regex `ECONNREFUSED\|Cannot GET /api/start\|Incorrect password` (`queueService.ts:846`). TS gửi `Connection failed: ${err.message}` (`dslrbooth-agent/src/dslrbooth/client.ts:69`), và message của Node chứa `ECONNREFUSED`. **Rust gửi `Connection failed: {e.without_url()}`** (`agent-core/src/dslrbooth.rs:68,80`). `Display` của reqwest là mô tả cấp trên ("error sending request"), không có `ECONNREFUSED` → **N1** |
| Frame `command`/`ack`/`event` | Vẫn không có type chung. Bản Rust thêm `contract.rs` cho config/event types, chưa có cho cấu trúc frame |

---

## 3. Trạng thái và nhất quán

### 3.1. Schema, migration, transaction

- Không có migration mới. Các cột dùng lại: `pending_print.approved_by`, `opened_at`,
  `active_event.updated_at`.
- **D7 đóng.** `finalizePendingPrint` bọc `markPendingPrintFinalized → completeJob/closeJobNoPhoto →
  recordPhotoHistory → enqueue → setBoothIdle` trong `store.inTransaction` (`queueService.ts:776-791`).
  Khi lồng trong transaction event thì đó là savepoint. `sendNotification` là `void`: phần gửi chạy sau.
  - Test: `queue-photo-attribution.test.ts:97` ném giữa chừng ở cửa operator → không có ghi nửa vời.
- Side effect trong transaction (timer, broadcast) vẫn không rollback được. Đã biết và chấp nhận.
- Ghi chú bản 1 vẫn đúng: DB production chưa có `schema_version`, nên lần start đầu ở HEAD sẽ chạy
  migration trên file thật. §11a không nhắc việc này. Nên backup trước lần start đầu (§11a đã yêu cầu
  backup trước mọi bước ghi DB).

### 3.2. Idempotency event Agent

- Dedupe UUID cùng transaction: không đổi.
- **D11 đóng.** Agent phát lại `outbox.pending()` mỗi 60 s khi đang nối:
  - TS: `agent.ts:182-207`; test `agent-event-id.test.ts` "D11 — pending events are replayed every 60 s".
  - Rust: `agent.rs:216-230`.
- **Event "độc" vẫn chỉ thấy bằng log.** Handler ném chỉ ghi `logger.error` (`agentServer.ts:222`).
  Không có bộ đếm nào vào `/health`; bản đánh giá khắc phục đề xuất ở A10 nhưng chưa làm.
- Gửi kể cả khi ghi outbox lỗi:
  - TS: `agent.ts:276-282`; test `agent-event-id.test.ts:365`.
  - Rust: `agent.rs:301-304`.

### 3.3. Phục hồi sau restart / mất kết nối

- `recover()` không đổi.
- **Mới: `boothFault` sống trong RAM** (`queueService.ts:204`):
  - Restart là mất trạng thái giữ hàng. Lần dispatch đầu sau restart sẽ gặp lại NAK cấu hình và giữ lại;
    NAK này không tính lượt của khách. Không mất dữ liệu.
  - Chỉ một ack tốt mới xoá trạng thái (`:827`). Cảnh báo `/health` "queue is held" (`healthRoute.ts:287-292`)
    sống theo process.
  - Chấp nhận được; đó là lý do không cần ghi bền.
- **Mới: probe giữ hàng gọi khách thật.** Cứ hết 60 s giữ hàng, `tick()` chạy `beginAnnouncement()` với
  khách đầu hàng (`queueService.ts:1363-1374`). TV đếm ngược tên khách đó, rồi `start_session` nhận NAK,
  và job quay về đầu hàng vì `requeueNoRetry` giữ `queued_at` (`localStore.ts:1414-1416`).
  Booth hỏng 20 phút là cùng một khách bị gọi 20 lần → **N3**.
- `busyNakCounts` vẫn trong RAM (M2), không đổi.

### 3a. Giả định một booth

| Điểm | Nay | Bằng chứng |
|---|---|---|
| Kết nối mới đẩy kết nối cũ | **Đổi:** chỉ đẩy khi heartbeat cũ quá `heartbeatTimeoutMs`; còn tươi thì kết nối mới bị đóng 4009, đếm `refused`, `/health` báo trong 15 phút | `agentServer.ts:160-169`, `healthRoute.ts:321-328`, test `agent-replacement.test.ts:116`, `health-endpoint.test.ts:570-586` |
| `booth_state` một hàng | Không đổi | `localStore.ts` `CHECK (id = 1)` |
| Timer scalar, `boothFault` scalar | Không đổi; thêm một scalar | `queueService.ts:204` |
| Agent TS và Rust cùng cài trên một PC | Cổng 3001 quyết định bản nào chạy; bản thua không mở WS (`agent.rs:413-434`). Cả hai cùng autostart → bản nào chạy là ngẫu nhiên (N7) | `agent-app/src/main.rs:204-221` |

- Đánh đổi của K6 (**N8**): một Agent thật nối lại sau socket half-open bị từ chối tới khi heartbeat
  cũ hết hạn, tối đa `HEARTBEAT_TIMEOUT_MS` (30 s), cộng backoff của Agent (tối đa 30 s).
  - Booth đã có cơ chế giữ BUSY và hoãn grace khi offline, nên không mất khách.
  - Nhưng `/health` sẽ báo "a second Agent shares AGENT_WS_TOKEN?" sau mỗi lần Wi-Fi chập. Báo động
    giả loại này làm người trực quen bỏ qua.

### 3b. Rủi ro trộn lẫn dữ liệu giữa các khách

Khoá quy thuộc nay:

- `file_upload` có `\Prints\` → khoá là **stem composite**, so với `pending_print.composite_path` của
  slot mở trong vòng 1 h (`queueService.ts:1588-1609`, `localStore.ts:2257-2262`).
- `file_upload` không có đường dẫn → khoá vẫn là `jobId` do Agent đóng dấu. Cửa giao muộn bị niêm
  phong nếu đã có walk-up.

| # | Kịch bản (bản 1) | Trạng thái | Bằng chứng | Việc còn lại |
|---|---|---|---|---|
| X1 | Walk-up sau job `no_photo` → A nhận ảnh người lạ | **Đã đóng** (`80ca818`, `a9fe6b8`). `session_start` mang `jobId` đã terminal khi booth trống thì niêm phong slot; predicate từ chối upload không có stem khớp; ảnh thành walk-in | `queueService.ts:638-642,1637-1645`; `localStore.ts:2233-2250`; test `queue-photo-attribution.test.ts:63-96` (cả đối chứng: upload thật của A có stem A vẫn tới A) | Nhánh hở: `session_start` của walk-up bị rơi **và** upload không có stem. Đi cùng X2 (chờ MEA-02) |
| X2 | Upload muộn của A mang `jobId=B` → B nhận ảnh A | **Chờ đo** — đóng khi có stem (`6cdb5bb`, `794593f`, `615d811`, `fad844c`): ảnh về A, kể cả trước khi slot B mở; trùng stem thì từ chối; slot quá 1 h không được tính | `queueService.ts:1588-1609`; test `queue-photo-attribution.test.ts:125-190` | Không có stem thì vẫn trộn được. MEA-02 → PHO-01 (đã có) hoặc PHO-02. Todo `.planning/todos/pending/2026-11-29-measure-booth-and-ets-web-for-data-integrity.md`; xem N5 |
| X3 | Retake: upload của lần đã loại vào slot lần sau | **Chờ đo** — đóng khi có stem | test `queue-photo-attribution.test.ts:191` | Như X2 |
| X4 | `file_upload` không `jobId` khi booth đang buộc job → bỏ, không warn | **Còn mở** (mất, không trộn) | `queueService.ts:1219-1224` vẫn không có nhánh `else` | Thêm một dòng `warn` |
| X5 | `/on-register` gộp hai vé cùng email | **Đã đóng** (`3c13cc4`) | `localStore.ts:1081-1087`, `mirrorReceiver.ts:54-63`; test `on-register-dedup.test.ts:95,202,219` | — |
| X6 | Agent thứ hai cùng token | **Đã đóng** (K6, `a9c7872`) | §3a | N8 (báo động giả) |
| X7 | VIEW không phạm vi sự kiện | **Đóng một phần** — cổng `received_at ≥ kích hoạt` chặn backlog; `/health` đếm số bị giữ | `localStore.ts:1195-1224`; test `queue-active-event-gate.test.ts:42-75` | Sự kiện khác cùng ngày vẫn lọt → cần `event_id` trong VIEW (**Chờ đo** khoá sự kiện trong `ets_web`); 136 job → **vận hành** §11a.5; N2 |
| X8 | Đổi sự kiện giữa phiên → ảnh ghi vào sự kiện mới | **Còn mở**, nhỏ — `recordPhotoHistory` vẫn đọc `getActiveEventId()` lúc chốt | `queueService.ts:1777` | Ghi runbook |
| X9 | Replay rơi vào job khác | **Đã đóng**; nay gồm cả `file_upload` có stem | như bản 1 + X2 | — |
| X10 | Late ack/NAK | **Đã đóng** | `4ab464b` | — |
| X11 | `/status` hiện tên người khác | Không rủi ro | — | — |
| X12 | TV hiện khách kế tiếp | Không rủi ro (thiết kế) | — | — |

**Rủi ro mới trong luật quy thuộc**

- Luật stem tin `param1` do Agent gửi. Đó vẫn là phía không tin, nhưng ai có token đã giả được mọi
  event từ trước. Không mở bề mặt mới.
- `findPendingPrintsByComposite` dùng `instr()` (so chuỗi con) rồi so stem chính xác trong JS
  (`queueService.ts:1592-1593`). Đúng.
- Đổi 24 h thành 1 h (`fad844c`) làm upload kẹt hơn 1 h không tìm được chủ. Ảnh đó bị từ chối và giữ
  làm walk-in nếu booth trống, không bao giờ gửi nhầm. Tài liệu Lumabooth nói hàng upload có thể chờ
  tới 30 phút (`REFERENCE-dslrbooth-lumabooth-2026-10-02.md:186-200`), nên 1 h đủ biên.
- A3 của bản đánh giá khắc phục: người lạ bấm trong 20 s grace của A thì được coi là retake. Vẫn mở và
  đã được chấp nhận (quyết định sản phẩm).

---

## 4. Độ tin cậy và vận hành

### 4.1. Lỗi theo từng phụ thuộc ngoài

| Phụ thuộc | Khi hỏng (nay) | Đánh giá | Bằng chứng |
|---|---|---|---|
| MySQL | Như cũ. Lần đọc lại lỗi không chặn truy vấn tiến, và không chạy lại mỗi 3 s | Tốt | `dbPoller.ts:208-216,261-268`; test `db-poller.test.ts:523` |
| Dòng nguồn hiện ra muộn | Nạp trong ≤ 60 s nếu nằm trong 10 phút dưới con trỏ; nạp trong ≤ 1 h kèm log `error` và cảnh báo `/health` nếu trong 24 h | Tốt | `dbPoller.ts:263-277`, `healthRoute.ts:507-512`; test `db-poller.test.ts:461,481,504` |
| Agent link | Như cũ | Tốt | — |
| dslrBooth tắt / sai mật khẩu / sai cổng | **Agent TS:** giữ hàng, không tính lượt, cảnh báo `/health`. **Agent Rust:** "app tắt" có thể không được nhận ra (N1) | Tốt cho TS; **sai cho Rust** | `queueService.ts:846-851`; test `queue-nak-backoff.test.ts:102-130` |
| Share host | Như cũ | Tốt | — |
| Receiver webhook | Như cũ, cộng ký HMAC | Tốt | — |
| Đĩa đầy | Cảnh báo dưới `HEALTH_DISK_MIN_FREE_PCT` (10%); lỗi trong timer thì shutdown sạch và PM2 khởi động lại có backoff | Tốt, nếu cron đẩy được cảnh báo | `app.ts:241-249`, `healthRoute.ts:301-318`, `index.ts:115-131` |
| Mất điện booth | Outbox fsync (TS và Rust). **Config Rust không fsync** (N6) | Tốt / yếu | `outbox.ts:34-45`; `agent-core/src/config_store.rs:147-149` |

### 4.2. Quan sát

- Năm cảnh báo `/health` mới, đều có test:

  | Cảnh báo | Bằng chứng | Test |
  |---|---|---|
  | Job `failed` trong cửa sổ | `healthRoute.ts:393-399` | `health-failed-and-untriggered.test.ts:59` |
  | Phiên không có `processing_start` sau 10 phút | `:401-407` | `health-failed-and-untriggered.test.ts:77` |
  | Đĩa | `:301-318` | `health-endpoint.test.ts:551` |
  | Hàng bị giữ (lỗi cấu hình booth, cổng sự kiện) | `:287-299` | `health-endpoint.test.ts:534` |
  | Agent bị từ chối | `:321-328` | `health-endpoint.test.ts:570` |
  | Đối soát nạp bù | `:507-512` | — |

  `countFailedJobs` dùng `dispatched_at` thay cho thời điểm fail (`localStore.ts:1889-1895`). Nhờ đó 136
  job `stale_backlog` (dispatch từ tháng 10) không làm cảnh báo D6 đứng mãi.
- **`healthAlert.sh` (K3)** đạt các tính chất A12 yêu cầu:
  - báo khi `curl` lỗi hoặc trả rác (`:34-55`);
  - chỉ báo khi trạng thái đổi (`:57-62`);
  - ping dead-man chỉ khi đọc được báo cáo (`:50-52`);
  - POST lỗi thì không lưu trạng thái, lần sau gửi lại (`:78-84`);
  - chạy được dưới PATH tối giản của cron (`:12-14`).
  `/health` trả 200 cả khi degraded (`healthRoute.ts:571-574`), nên `curl -f` đúng. Còn hai khoảng trống:
  - **N4:** khoá trạng thái thay mọi chữ số bằng `#` (`:46`). "1 job failed" rồi "12 job failed" là
    cùng một trạng thái, nên không báo lại. Không có nhắc lại hằng ngày (A12 điểm 2).
  - Chưa có cảnh báo nguyên nhân "Agent offline khi có việc" (A8) và "event application failed" (A10).
- Log: poller đọc chồng mỗi 60 s ghi một dòng `info` "already ingested via mirror webhook" cho
  **mỗi** dòng đã xử lý trong 10 phút (`dbPoller.ts:286-288`). Câu sai nghĩa và gây nhiễu log (N11).
  Dòng hỏng (thiếu `id`/`name`) bị `warn` lại mỗi phút trong 10 phút (`:282-284`) và vẫn không vào `/health`.

### 4.3. Backup / retention

Không đổi mã. Backup ra ngoài đĩa, bản ngày giữ 14 ngày và rsync `PHOTO_STORE_DIR` → **vận hành**
§11a.4. Retention vẫn xoá registration của job `queued` (A18 chưa làm). Rủi ro mới: retention xoá
`processed_id`; nếu `RETENTION_DAYS < 1` thì lần đối soát 24 h sẽ nạp lại khách cũ. Chưa có assert.

### 4.4. Triển khai / rollback

- PM2: `max_restarts: 100000`, `exp_backoff_restart_delay: 100` (`ecosystem.config.js:28-29`); test
  `crash-restart.test.ts:24`. Áp lên host cần `pm2 delete && pm2 start && pm2 save` (§11a.1), vì PM2 nhớ
  cấu hình cũ. `pm2 startup` vẫn chưa làm.
- `crash()` ép `process.exit(1)` sau 5 s (`index.ts:122`). Test `crash-restart.test.ts:16` **chỉ so mẫu
  chuỗi trong mã nguồn** (regex trên `index.ts`), không chạy process thật. Lỗ "không test nào khởi động
  `dist/index.js`" của bản 1 vẫn còn.
- Agent: hai artifact (Electron và Tauri). Đường lùi về Electron có trong `OPS-RUNBOOK-AGENT.md` §10.3.

### 4.5. Điểm lỗi đơn

Không đổi. RTO giờ có giới hạn ở tầng PM2. Thứ còn thiếu là `pm2 startup` (sau reboot) và bản sao ngoài đĩa.

---

## 5. Kiến trúc bảo mật

| Bề mặt | Nay | Lỗ còn lại | Bằng chứng |
|---|---|---|---|
| `WS /agent` | Bearer; một Agent sống; người có token **không còn đẩy được Agent thật** đang sống | `ws://` thuần (giả định LAN đã ghi); không `maxPayload` | `agentServer.ts:106-169`, `SECURITY.md` "Giả định vận chuyển" |
| `/cms` | Không đổi | HTTP thuần, cookie không `Secure` (đã ghi) | — |
| `/on-register` | Dedupe theo `id` | — | — |
| Webhook giao ảnh | Ký HMAC (`X-Webhook-Timestamp/Id/Signature`, cùng sơ đồ `/on-register`) khi có secret | Mặc định không ký. `X-Webhook-Id` sinh mới mỗi lần thử (`notificationService.ts:191`), nên receiver không dedupe được theo header, phải dùng `jobId` trong body (N10) | test `notification-webhook.test.ts:124,133` |
| Log Agent | Chỉ tên khoá param (TS `triggers/server.ts:79`, Rust `trigger.rs:107-110`) | — | test `trigger-log-redaction.test.ts` |
| Shell Tauri | CSP chặt; IPC 10 lệnh cho webview `main`; không updater; secret bằng DPAPI phạm vi user | DPAPI lỗi thì mật khẩu dslrBooth rơi về plaintext **không cảnh báo** (token thì có) (`config_store.rs:277`); `build.rs` không có allow-list lệnh | §9 |
| `/health` | Không đổi | Dòng "hàng bị giữ" nói số, không có PII | — |

Secrets trên host (`.env` 664, SQLite 644 ở lần đo bản 1) → **vận hành** §11a.2. Máy này là máy dev nên
không đo lại.

Ghi chú cho K16: nếu đặt reverse proxy TLS mà không bật `trust proxy` thì mọi IP allow-list và cổng
loopback của `/health` thấy mọi request là proxy. `SECURITY.md` đã cảnh báo đúng chỗ này.

---

## 6. Khả năng mở rộng

- Tải mới từ poller:
  - Mỗi 60 s một `SELECT` 10 phút không LIMIT.
  - Mỗi giờ một `SELECT` 24 h không LIMIT trên VIEW có `ROW_NUMBER()`, nên MySQL quét toàn VIEW, timeout
    10 s (`dbPoller.ts:254-256`).
  - Ở quy mô vài trăm đến vài nghìn khách mỗi ngày thì không đáng kể. Nếu VIEW lớn tới mức quá 10 s, lần
    đối soát lỗi và chỉ `warn`; truy vấn tiến không bị ảnh hưởng (`:213-215`).
  - Ba truy vấn chạy tuần tự trên một kết nối, có cờ `polling` chống chồng nhịp (`:178`). Pool 2 kết nối.
- `findPendingPrintsByComposite` chạy `instr()` trên `pending_print` 1 h, mỗi upload có stem lệch.
  Không đáng kể.
- Thứ hỏng đầu tiên khi thêm booth: nay là **từ chối kết nối thứ hai** (thấy được) thay vì hai Agent đá
  nhau (im lặng). Nhiều booth vẫn cần `booth_state` theo booth. Nhiều sự kiện song song vẫn cần `event_id`
  trong VIEW (X7).

---

## 7. Kiến trúc test và CI

- `mirror-request`: 134 file / 1558 test, xanh. Thêm 136 file trong `test/` (gồm helper).
  `dslrbooth-agent`: 27 file / 336 test, xanh. `agent-core`: 104 test.
- Test mới bảo vệ đúng chỗ bản 1 nói thiếu:
  - quy thuộc `file_upload` theo composite (`queue-photo-attribution.test.ts`, 12 ca, store thật);
  - câu NAK import từ Agent TS;
  - script cảnh báo chạy thật bằng bash (`health-alert-script.test.ts`, gồm PATH của cron và trường hợp
    thiếu node).
- Còn thiếu:
  - Test process thật cho `index.ts`. `crash-restart.test.ts` chỉ so mẫu chuỗi.
  - Test ở `mirror-request` đọc câu lỗi của **Agent Rust**. `contract.rs` chỉ pin chiều Rust → server,
    và chỉ cho regex "bận", không cho regex lỗi cấu hình (N1).
  - Test cho N2 (không có sự kiện đang phát), N3 (thông báo TV khi giữ hàng).
  - `agent-app` có 0 test Rust. DPAPI, nhập khoá Electron, tray và installer chưa từng chạy (`OPS-RUNBOOK-AGENT.md` §10.4).
- CI (`.github/workflows/ci.yml`):
  - Thêm job `agent-rs` (Linux: `fmt --check`, clippy core `-D warnings`, `cargo test -p agent-core`, test
    UI node; `:85-114`).
  - Thêm job `agent-rs-windows` (clippy app+core, build NSIS, upload artifact; `:116-152`).
  - Thiếu `--locked`, `cargo audit`, ký mã. `@tauri-apps/cli@2` không pin phiên bản (`:143`).
  - Trên runner Windows, test `the_display_launcher_is_a_no_op_off_windows` (`agent-core/tests/trigger.rs:172`)
    thật sự mở Edge và gọi taskkill.
  - Vẫn không có `npm audit`.

---

## 8. Đối chiếu audit 2026-10-02

| Mục 10-02 | Bản 1 (e67f727) | Nay (5c16800) | Bằng chứng |
|---|---|---|---|
| C1 TTL + dọn 136 job, phạm vi sự kiện | Mở | **Đóng một phần**: cổng sự kiện + cảnh báo; dọn 136 → vận hành §11a.5; phạm vi VIEW → chờ đo; QUE-05 TTL không làm (cổng thay thế) | `localStore.ts:1195-1224` |
| C2 pm2 startup, max_restarts | Mở | **max_restarts đóng**; `pm2 startup` → vận hành | `ecosystem.config.js:28-29` |
| C3 backup tự động | Một phần | Không đổi; ngoài đĩa → vận hành §11a.4 | — |
| C4′ upload muộn gán sai khách | Mở | **Đóng khi có stem**; không stem → chờ MEA-02 | §3b X2 |
| H4 quyền file | Mở | → vận hành §11a.2 | — |
| H9 reconciliation | Xong, chỉ kéo | Có đường đẩy trong repo (`healthAlert.sh`), chưa cài | §4.2 |
| M2 persist NAK count | Mở | Mở (chấp nhận) | `queueService.ts:201` |
| M5 half-open | Một phần | Không đổi; cả hai Agent không có read timeout; K6 làm half-open nối lại chậm thêm ≤ 30 s | §3a |
| M8 trang hàng chờ | Mở | Mở | — |
| M10 lỗi cấu hình dslrBooth tính retry | Mở | **Đóng cho Agent TS**; Agent Rust: N1 | `queueService.ts:846` |
| M13 log Agent ghi share URL | Mở | **Đóng** (TS + Rust) | `triggers/server.ts:79` |
| §8.9 target multi-booth | Thêm bước chặn displace | Bước chặn displace **đã làm** | `agentServer.ts:160` |
| Các mục "Xong" khác (H1–H3, H5–H8, M1, M3, M4, M6, schema_version, alert channel, AGT-12) | Xong | Không đổi | — |

---

## 9. Agent Rust/Tauri (`dslrbooth-agent-rs/`) — mới

**Kiến trúc**

- Workspace hai crate; `default-members = agent-core` (`dslrbooth-agent-rs/Cargo.toml:5`).
- **`agent-core`** là Rust thuần, chạy đa nền tảng. Gồm:
  - `agent` (vòng đời, trigger→event, replay);
  - `ws` (tungstenite + rustls/webpki-roots, backoff 2→30 s, heartbeat 15 s);
  - `outbox` (JSONL, fsync, compact tmp+fsync+rename, bỏ sau 24 h);
  - `trigger` (axum, 127.0.0.1, Host/Sec-Fetch guard, trang display);
  - `commands` (`start_session`, chờ start screen 45 s, câu NAK);
  - `dslrbooth` (reqwest tới `:1500`);
  - `live_config`;
  - `config_store` (JSON v1, nhập một lần từ Electron, kể cả giải mã khoá os_crypt v10);
  - `desktop` (logic cho các lệnh IPC);
  - `logging`/`log_tail`;
  - `display` (Edge kiosk, taskkill; no-op ngoài Windows, `display.rs:29,72`).
- **`agent-app`** là shell Tauri 2: tray, single-instance, autostart, 10 lệnh IPC (`main.rs:93-132,257-268`),
  DPAPI dưới `#[cfg(windows)]` (`secrets.rs:34-80`), bundle NSIS.

**Tương đương với bản TS** (đã kiểm bằng mã và `cargo test`)

| Điểm | Kết quả | Bằng chứng |
|---|---|---|
| Outbox fsync khi append, compact nguyên tử, bỏ sau 24 h, replay khi nối và mỗi 60 s | Giống | `outbox.rs:56-65,89-105,143-159`; `agent.rs:73-74,216-230` |
| Gửi kể cả khi ghi outbox lỗi | Giống (câu log khác, không ảnh hưởng) | `agent.rs:301-304` |
| Log trigger chỉ khoá | Giống | `trigger.rs:107-110` (`13b055a`) |
| Guard loopback | Giống | `trigger.rs:56-82,134` |
| `activeJobId` | Giống, kể cả việc **không xoá** sau thành công/`session_end` | `commands.rs:140,147,186`; `agent.rs:295-297` |
| Câu NAK "bận" | Giống từng byte; `contract.rs` pin và chạy regex server | `commands.rs:19-23`; `tests/contract.rs:48-78` |
| **Câu lỗi kết nối dslrBooth** | **Khác**: `Connection failed: {reqwest Display}` không chứa `ECONNREFUSED` | `dslrbooth.rs:68,80` vs TS `client.ts:69` → **N1** |
| Live config | Giống (pin vào `agentConfigContract.ts`) | `live_config.rs:16-30`, `contract.rs:31-46` |
| wss | rustls + ring (`dc4d6e4`) | `agent-core/Cargo.toml` |

**Bảo mật shell**

- Capability chỉ cấp `core:event:allow-listen/unlisten`. Mọi lệnh app mặc định gọi được từ webview `main`.
- CSP `default-src 'self'`, không inline script, `frame-src 'none'` (`tauri.conf.json:24`).
- Không có URL từ xa, không plugin shell/fs/updater.
- Identifier `com.dslrbooth.agent.rs` khác Electron (`90782b5`), nên hai bản không ghi đè cài đặt của nhau.
- DPAPI phạm vi user, không entropy: mọi process cùng user giải mã được, giống Electron `safeStorage`.
- Mật khẩu dslrBooth rơi về plaintext **không cảnh báo** khi DPAPI lỗi (`config_store.rs:277`).
- Snapshot gửi UI không chứa secret. Mật khẩu bị gỡ khỏi lỗi reqwest bằng `without_url()` (`0cb1b84`).

**Phần chỉ chạy trên Windows, chưa xác minh**

DPAPI, nhập khoá Electron từ `Local State`, tray, autostart, Edge kiosk, taskkill, installer NSIS. Tất cả
đều biên dịch trên CI Windows; không phần nào được test tự động hay chạy trên booth thật
(`OPS-RUNBOOK-AGENT.md` §10.4). `ad1754f` sửa "không taskkill PID bị tái dùng" và "lưu config nguyên tử".
Nhưng lưu config chỉ là tmp + rename **không fsync** (`config_store.rs:147-149`) → **N6**.

**Rollback / sống chung với Electron**

- Runbook §10.2 (nâng cấp) và §10.3 (lùi về Electron); `README.md:55-64`.
- Config Electron được nhập một lần và không bị ghi lại, nên lùi về Electron là dùng lại config cũ.
- Hai bản dùng chung thư mục outbox và log (`desktop.rs:159-160`), nên event chưa ack đi theo khi đổi bản.
- Rust app bật autostart ở mỗi lần chạy (`main.rs:204-221`). Quên bước gỡ autostart của Electron thì cả
  hai cùng lên lúc boot, và bản nào giữ cổng 3001 là ngẫu nhiên (**N7**). Bản thua không mở WS
  (`agent.rs:413-434`), nên không gây "hai Agent một token".

**CI.** Xem §7.

---

## Trạng thái khuyến nghị K1–K16

| ID | Vấn đề | Trạng thái | Bằng chứng (commit · fix · test) | Việc còn lại |
|---|---|---|---|---|
| K1 | X1: walk-up sau `no_photo` | **Đã đóng** | `80ca818`, `a9fe6b8` · `queueService.ts:638-642,1637-1645`, `localStore.ts:2233-2250` · `queue-photo-attribution.test.ts:63-96` | Nhánh "`session_start` rơi + không stem" đi cùng K2 |
| K2 | X2/X3: `file_upload` không đối chiếu composite | **Chờ đo** (đóng khi có stem) | `6cdb5bb`, `794593f`, `615d811`, `fad844c` · `queueService.ts:1586-1609`, `localStore.ts:2257-2262` · `queue-photo-attribution.test.ts:114-215` | MEA-02 → PHO-02 nếu không có `param1`; sửa N5 để đo được. Todo `.planning/todos/pending/2026-11-29-measure-booth-and-ets-web-for-data-integrity.md` |
| K3 | `/health` không ai đọc | **Chuyển sang vận hành** | `55cae16`, `7295348` · `scripts/healthAlert.sh` · `health-alert-script.test.ts` (7 ca) | Cài cron + logrotate + `HEALTHCHECK_PING_URL` (§11a.3); N4 |
| K4 | 136 job + VIEW không phạm vi | **Đóng một phần** | `6d70879`, `1fd30fc`, `89678d5`, `b1a3395`, `1b4f3fa` · `localStore.ts:1195-1224,2455-2463`, `healthRoute.ts:293-299` · `queue-active-event-gate.test.ts`, `health-endpoint.test.ts:534`, `cms-activate-confirm-copy.test.ts` | 136 job → §11a.5; `event_id` trong VIEW → chờ đo (cùng todo); N2 |
| K5 | PM2 bỏ cuộc, không tự lên | **Chuyển sang vận hành** | `0ad94a1` · `ecosystem.config.js:28-29` · `crash-restart.test.ts:24` | `pm2 delete/start/save` + `pm2 startup systemd` (§11a.1) |
| K6 | Agent thứ hai đẩy Agent thứ nhất | **Đã đóng** | `a9c7872`, `1b4f3fa` · `agentServer.ts:160-169`, `healthRoute.ts:321-328` · `agent-replacement.test.ts:116`, `health-endpoint.test.ts:570` | N8 |
| K7 | Quyền file secret/PII | **Chuyển sang vận hành** | — · `DEPLOYMENT.md` §11a.2 | chmod trên host |
| K8 | `QueueService` ôm phân tích ảnh | **Đóng một phần** | `236affd` · `photos/compositePath.ts` · `photo-composite-path.test.ts` | Dời `resolveAndStorePhotoImage`/`recordWalkInPhoto` (`queueService.ts:1710-1860`); xoá 6 nhánh fallback (`:280-296`) |
| K9 | Chính sách retry phụ thuộc câu chữ Agent | **Đã đóng** (Agent TS) | `db6e33c`, `ae87e98`, `f8848aa` · `queueService.ts:846-856`, `dslrbooth-agent/src/commands.ts:64-66` · `queue-nak-backoff.test.ts:86-130`; Rust `tests/contract.rs:48-78` | **N1** cho Agent Rust |
| K10 | Backup cùng đĩa, 12 h | **Chuyển sang vận hành** | — · `DEPLOYMENT.md` §11a.4 | Đích ngoài đĩa, bản ngày 14 ngày, rsync ảnh |
| K11 | Log Agent ghi share URL | **Đã đóng** | `98e47c5`, `13b055a` · `triggers/server.ts:79`, `trigger.rs:107-110` · `trigger-log-redaction.test.ts` | — |
| K12 | Webhook đi ra không ký | **Đóng một phần** | `f5db004` · `notificationService.ts:186-197`, `config.ts:335-337` · `notification-webhook.test.ts:124,133` | Đặt `NOTIFY_WEBHOOK_SECRET` trên host; header idempotency cố định theo `jobId` (N10); ghi hợp đồng dedupe cho receiver |
| K13 | `/on-register` dedupe theo email | **Đã đóng** | `3c13cc4` · `localStore.ts:1081-1087`, `mirrorReceiver.ts:54-63` · `on-register-dedup.test.ts:95,202,219` | — |
| K14 | Timer ném là chết process | **Đã đóng** | `0ad94a1` · `index.ts:115-131` · `crash-restart.test.ts:16` (chỉ so mẫu mã nguồn) | Test process thật (§7) |
| K15 | Tài liệu `.planning` trôi | **Còn mở** | `STATE.md` `last_updated: 2026-10-14`; `REQUIREMENTS.md:259-269` toàn `Pending` | Cập nhật theo §8 và bảng này |
| K16 | Agent/CMS HTTP thuần | **Đã đóng** (phương án "chung LAN thì ghi rõ") | `b8f7149` · `SECURITY.md` "Giả định vận chuyển" | Nếu booth không chung LAN: TLS proxy + `wss://` (vận hành) |

Đếm: **Đã đóng 7** (K1, K6, K9, K11, K13, K14, K16) · **Đóng một phần 3** (K4, K8, K12) ·
**Chuyển sang vận hành 4** (K3, K5, K7, K10) · **Chờ đo 1** (K2) · **Còn mở 1** (K15).

### Phát hiện mới (xếp hạng, sửa nhỏ nhất)

| # | Phát hiện | Mức | Bằng chứng | Sửa nhỏ nhất |
|---|---|---|---|---|
| N1 | **Đã sửa 2026-11-30**: Rust gửi đúng câu `Connection failed: connect ECONNREFUSED 127.0.0.1:<port>` như bản TS; server nhận thêm `connection refused|actively refused`; test contract chạy client Rust thật trên cổng đóng và so với regex server. — Agent Rust: khi dslrBooth tắt, NAK là `Connection failed: <reqwest Display>`. Câu này không chứa `ECONNREFUSED`, nên không khớp regex lỗi cấu hình. Rơi vào nhánh tính lượt, và **từng khách bị `failed`**, đúng M10 cũ. [suy luận từ cách reqwest in lỗi; chưa chạy trên Windows] | Cao (khi ship bản Rust) | `agent-core/src/dslrbooth.rs:68,80`; `queueService.ts:846`; TS `client.ts:69` | Server thêm `^Connection failed:` vào regex lỗi cấu hình (cả hai Agent đều có tiền tố này); thêm test ở `mirror-request` đọc câu từ bản Rust |
| N2 | **Đã sửa 2026-11-30**: xoá sự kiện đang phát giữ nguyên mốc cắt; trước lần kích hoạt đầu tiên cổng vẫn mở như cũ. — Xoá sự kiện đang phát → `setActiveEvent(null)` → cổng mở → mọi job `queued` bị giữ (backlog, khách sự kiện cũ) được gọi khi Agent nối. Trước khi kích hoạt sự kiện đầu tiên cũng vậy | Trung-cao | `localStore.ts:2752,1195-1199` | Không có sự kiện đang phát thì không dispatch, cộng cảnh báo `/health`. Hoặc tối thiểu chạy §11a.5 trước khi nối Agent và ghi runbook |
| N3 | **Đã sửa 2026-11-30**: TV hiện trạng thái "Booth đang tạm dừng" cố định (không đếm ngược), snapshot chỉ có `boothPaused`. — Giữ hàng vì lỗi cấu hình booth: mỗi 60 s, TV gọi tên cùng một khách đầu hàng, rồi khách đó bị NAK và quay về đầu hàng | Trung | `queueService.ts:850,1363-1393`; `localStore.ts:1414-1416` | Khi `boothFault` đang đặt thì gửi lệnh thăm dò mà không `beginAnnouncement` (hoặc TV hiện "booth tạm dừng") |
| N4 | **Đã sửa 2026-11-30**: khoá degraded kèm ngày, nhắc lại mỗi ngày. — `healthAlert.sh` thay mọi chữ số bằng `#` trong khoá trạng thái. Số job failed, số bị giữ hay số Agent bị từ chối tăng lên cũng không báo lại; không có nhắc lại hằng ngày | Trung | `healthAlert.sh:46` | Thêm `$(date +%F)` vào khoá khi degraded (nhắc một lần/ngày); hoặc giữ chữ số của cảnh báo D6 |
| N5 | **Đã sửa 2026-11-30**: dòng `file_upload` có `prints_path=yes stem=…`/`prints_path=no`. — MEA-02 không đo được từ log: Agent chỉ ghi tên khoá; server ghi `upload_type` cho `file_upload` và im lặng khi stem khớp slot. Không ai thấy `param1` có trỏ vào `\Prints\` không | Trung (chặn K2) | `triggers/server.ts:79`; `queueService.ts:1000-1003` | `agentEventDetail` ghi thêm `prints_path=yes/no` (hoặc stem, là timestamp, không phải PII) cho `file_upload` |
| N6 | **Đã sửa 2026-11-30**: `sync_all` trước rename. — Agent Rust lưu config bằng tmp + rename không fsync. Mất điện có thể để lại file rỗng → đọc ra mặc định → không nhập lại từ Electron → booth không nối được | Trung | `config_store.rs:147-149` | `File::create` + `write_all` + `sync_all` trước rename, như `outbox.rs:147-151` |
| N7 | Cài Rust mà không gỡ autostart Electron: cả hai lên lúc boot, bản giữ 3001 là ngẫu nhiên | Trung-thấp | `agent-app/src/main.rs:204-221`; runbook §10.2 | Rust app cảnh báo trên UI khi thấy config Electron và cổng 3001 đã bị giữ; runbook ghi bắt buộc |
| N8 | K6: Agent thật nối lại sau half-open bị từ chối ≤ 30 s, và `/health` báo "second Agent" giả trong 15 phút | Thấp | `agentServer.ts:160,337`; `healthRoute.ts:321-328` | Đổi câu cảnh báo ("hoặc Agent nối lại sau mạng chập"); chỉ báo khi `count ≥ 3` |
| N9 | Cổng sự kiện so `received_at` (lúc server nhận) với lúc kích hoạt. Khách check-in trước khi operator bấm kích hoạt thì bị giữ | Thấp (theo quyết định của Anh) | `localStore.ts:1218-1223` | Runbook: kích hoạt sự kiện trước giờ mở cửa; `/health` đã báo số bị giữ |
| N10 | `X-Webhook-Id` mới mỗi lần thử, nên receiver không dedupe theo header | Thấp | `notificationService.ts:191` | Dùng id của `notification_record` hoặc `jobId` làm `X-Webhook-Id` |
| N11 | Đọc chồng mỗi 60 s ghi `info` "already ingested via mirror webhook" cho mọi dòng trong 10 phút; dòng hỏng `warn` lại mỗi phút và không vào `/health` | Thấp | `dbPoller.ts:282-288` | Lần đọc lại bỏ qua im lặng những dòng đã xử lý; đếm dòng hỏng vào `/health` |
| N12 | CI Rust: CLI Tauri không pin, không `--locked`/`cargo audit`; `agent-app` 0 test; test display mở Edge thật trên runner Windows; DPAPI lỗi thì mật khẩu thành plaintext không cảnh báo | Thấp | `ci.yml:138-143`; `tests/trigger.rs:172`; `config_store.rs:277` | Pin `@tauri-apps/cli@<x.y.z>`; thêm `--locked`; một test DPAPI round-trip `#[cfg(windows)]`; `warn_unavailable=true` cho mật khẩu |

Thứ tự đề xuất: N1 và N2 (trước khi cho bất kỳ Agent nào nối vào production) → N5 (để đo được MEA-02)
→ N3, N4, N6 → còn lại.

---

## Đã tốt, nên giữ

- Ba ranh giới cứng (§1.3). Mọi sửa mới là `SELECT` hoặc predicate SQL nội bộ.
- Luật quy thuộc dựa trên một sự thật của booth (stem composite) thay vì biến RAM của Agent; mơ hồ thì
  từ chối, không đoán; ảnh bị từ chối thành walk-in, không mất.
- Finalize một transaction; niêm phong là một predicate, không phải cờ trong RAM.
- Poller: đọc lại tách khỏi đường tiến, có sàn, giữ đúng định dạng chuỗi nguồn, mỗi cửa sổ có nhịp riêng.
- `/health` trả 200 khi degraded, không có PII; mỗi cảnh báo nói hậu quả và việc phải làm.
- Script cảnh báo có test chạy thật, kể cả PATH của cron.
- Câu NAK là hằng được import bởi test phía bên kia; bản Rust có contract test đọc chính file của server.
- Agent Rust: lõi thuần có test, phần Windows cô lập trong `agent-app`; identifier riêng; config Electron
  không bị ghi đè nên lùi về được.
- Chú thích "vì sao" kèm số đo, ngày đo, mã audit.

## Chưa kiểm tra

- Không chạy service, không gọi `/health` thật; máy này là máy dev. Không đo lại quyền file, cron, PM2,
  backup.
- Không đọc `.env`. Không biết `NOTIFY_WEBHOOK_SECRET`, `ALERT_WEBHOOK_URL`, `HEALTHCHECK_PING_URL` thật, và
  không biết `/on-register` còn bên gửi hay không.
- N1 dựa trên cách `reqwest::Error` hiện thực `Display` (chỉ in mô tả cấp trên). Chưa chạy bản Rust với
  dslrBooth tắt để xem câu thật.
- Không chạy `cargo test -p agent-app`, `cargo clippy`, hay build Windows. Không chạy Agent Rust trên Windows.
  Phần §9 có nhờ một lượt đọc mã độc lập, rồi em kiểm lại các dòng chính (`config_store.rs:147-149,277`,
  `dslrbooth.rs:68,80`, `main.rs:204-221`, `contract.rs:48-50`).
- Không kiểm trên booth thật: MEA-02, dslrBooth có thử lại trigger không, hàng upload có FIFO không,
  Lumabooth v8.5.x (todo `2026-11-29-measure-and-update-code-for-lumabooth-v8-5-2.md`).
- Không kiểm `SHOW GRANTS`, không kiểm khoá sự kiện trong `ets_web`.
- Không đọc chi tiết `cms/*Pages.ts` ngoài trang xác nhận kích hoạt, `display/*`, `scripts/retention.ts`.
- Không thử chạy câu SQL ở §11a.5 (tài liệu nói đã chạy thử trên store tạm).
