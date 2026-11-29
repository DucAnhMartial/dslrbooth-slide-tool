# Audit kiến trúc hệ thống Photobooth — 2026-11-29

Phạm vi: `mirror-request/` (Extension Service), `dslrbooth-agent/` (relay Windows/Electron),
CI (`.github/workflows/ci.yml`), triển khai (`mirror-request/ecosystem.config.js`, cron backup,
`scripts/backupDatabase.ts`, `scripts/retention.ts`), tài liệu (`CLAUDE.md`, `README.md`,
`DEPLOYMENT.md`, `SECURITY.md`, hai runbook, `.planning/`). HEAD = `e67f727` (đã gồm toàn bộ
lô sửa 2026-11-29). Bỏ qua `web-slide/` (đã ngưng) và `dslrbooth-agent-rs/` (không có trong cây).

Phương pháp: đọc mã + đọc trạng thái máy (quyền file, cron, cổng đang nghe, bản backup mới nhất
mở read-only). Không chạy test suite, không sửa mã. Mọi nhận định có `file:dòng`.

Báo cáo đi kèm: `.planning/AUDIT-2026-11-29-data-integrity.md` (từng chặng dữ liệu khách: lưu ở
đâu, mất ở đâu, mất có ai biết không).

---

## Tóm tắt điều hành

- **Kiến trúc vẫn đúng cho bài toán và không cần redesign.** Một process, một SQLite, một booth;
  ba ranh giới cứng được giữ ở mọi chỗ em đã kiểm (§1.3). Lô sửa 2026-11-29 đóng đúng các lỗ ở
  tầng thực thi (late ack, replay nguyên tử, thứ tự shutdown, guard `start_session`), không thêm lớp nào.
- **Rủi ro lớn nhất còn lại là trộn ảnh giữa các khách, và nó vẫn mở.** Agent giữ `activeJobId`
  sau khi phiên kết thúc (`dslrbooth-agent/src/commands.ts:141`, chỉ xoá khi lỗi `:116,:123,:173`),
  server tin `jobId` trên `file_upload` (`queueService.ts:1255-1256`) và còn một cửa "giao muộn"
  cho job đã đóng `no_photo` (`localStore.ts:2196`, `queueService.ts:1652-1665`). Hai kịch bản
  thực tế gửi ảnh người này cho người khác (§3b). C4′ của audit 2026-10-02 chưa đóng (PHO-01/02 chờ MEA-02).
- **Hàng chờ vẫn không có phạm vi sự kiện và không có hạn dùng.** Bản backup 15:45 hôm nay còn
  **136 job `queued`** từ tháng 10; VIEW nạp mọi vé `valid` của toàn `ets_web`
  (`docs/migrations/06-registrations-view.sql:12-45`). Agent nối vào là dispatch hết (C1 cũ, Phase 16 chưa bắt đầu).
- **Tầng vận hành tiến bộ nhưng chưa xong:** backup tự động đã chạy, có verify + restore drill
  (log `RESTORE_DRILL_OK`), nhưng **cùng đĩa** (log `BACKUP_SAME_DEVICE`) và chỉ giữ 48 bản = 12 giờ.
  `pm2 startup` vẫn thiếu (`DEPLOYMENT.md:636`), service **không chạy** trên host này lúc audit
  (không có tiến trình nào nghe :3002). `.env` mode `664`, SQLite sống `644` — H4 chưa làm.
- **Quan sát là kiểu "kéo", không "đẩy".** `/health` rất tốt (đối chiếu completed ↔ notification ↔
  ảnh, poller, streak), nhưng chỉ có **một** thứ tự đẩy cảnh báo: `viewHealthProbe`
  (`src/ops/viewHealthProbe.ts:160`). Không cron nào gọi `/health`. Mọi cảnh báo khác chỉ có khi có người mở trang.
- **Bảo mật tổng thể ổn ở tầng logic, yếu ở tầng vận chuyển:** Agent và CMS đều chạy HTTP/WS
  thuần (`DEPLOYMENT.md:385` `ws://…:3002/agent`; cookie CMS cố ý không `Secure`,
  `src/cms/cmsAuth.ts:215-235`); webhook giao ảnh đi ra không ký (`notificationService.ts:137-142`);
  Agent vẫn ghi share URL của khách vào log 14 ngày (`triggers/server.ts:78`, M13 cũ).
- **Thêm booth thứ hai với cùng token là hỏng ngay, im lặng:** kết nối mới đẩy kết nối cũ
  (`agentServer.ts:159-164`), hai Agent sẽ đá nhau liên tục và sự kiện của hai máy đổ vào một
  `booth_state` (`localStore.ts:716`). Đây là "thứ hỏng đầu tiên", trước mọi giới hạn tải.
- **Tài liệu kế hoạch đã trôi khỏi mã:** `STATE.md` dừng ở 2026-10-14/Phase 15; bảng ROADMAP ghi
  Phase 18 "9/9 — Not started"; Traceability trong `REQUIREMENTS.md:261-269` ghi mọi REQ v1.1 là
  `Pending` dù Phase 14/17 đã xong. Người đọc `.planning/` sẽ hiểu sai cái gì đã giao.

---

## Sơ đồ hệ thống

```mermaid
flowchart LR
  subgraph SRC["MySQL ets_web (của bên bán vé)"]
    V["VIEW photobooth.registrations<br/>SQL SECURITY DEFINER, SELECT-only"]
  end
  subgraph SRV["Máy chủ Linux — 1 process Node (PM2 mirror-service), :3002 0.0.0.0"]
    P["DBPoller 3s, LIMIT 50<br/>cursor registered_at"]
    R["POST /on-register<br/>IP allow-list + HMAC"]
    S[("SQLite WAL, synchronous=FULL<br/>LocalStore ~2.8k dòng")]
    Q["QueueService ~2k dòng<br/>tick 250ms, timer trong RAM"]
    A["AgentServer WS /agent<br/>Bearer token, 1 kết nối"]
    D["DisplayServer WS /display<br/>IP allow-list, 50 kết nối"]
    ST["GET /status/:jobId<br/>capability = ticket_code"]
    C["/cms (IP allow-list + session)"]
    H["/health (loopback ∪ CMS IP)"]
    N["NotificationService<br/>sweep 3s, lease"]
    PH["photos: og:image resolve,<br/>copy về PHOTO_STORE_DIR, sweeper"]
    VP["ViewHealthProbe → ALERT_WEBHOOK_URL"]
  end
  subgraph BOOTH["PC booth Windows (sau NAT)"]
    AG["Agent Electron<br/>outbox JSONL, activeJobId"]
    T["Trigger server 127.0.0.1:3001"]
    DB["dslrBooth Local API :1500"]
  end
  FS["fotoshare.co (share host)"]
  WH["Receiver NOTIFY_WEBHOOK_URL"]
  TV["Màn hình phòng"]
  G["Điện thoại khách"]

  V -->|SELECT| P --> S
  R --> S
  S <--> Q
  Q --> A
  A <-->|"ws:// command / ack / event / event_ack"| AG
  AG -->|HTTP| DB
  DB -->|"trigger GET"| T --> AG
  DB -->|upload| FS
  PH -->|HTTPS| FS
  Q --> PH --> S
  Q --> N -->|"POST không ký"| WH
  S --> D --> TV
  S --> ST --> G
  VP --> V
```

---

## 1. Bối cảnh hệ thống, luồng dữ liệu, ranh giới tin cậy

### 1.1. Luồng đầu-cuối

1. **Đăng ký.** `DBPoller.doPoll()` chạy `SELECT … WHERE registered_at > ? ORDER BY registered_at ASC LIMIT ?`
   (`src/ingestion/dbPoller.ts:160`) rồi `ingestRegistration()` — registration + `processed_id` +
   `queue_job` trong một transaction (`src/state/localStore.ts:1173-1183`), cursor ghi sau vòng lặp
   (`dbPoller.ts:209`). Đường thứ hai `POST /on-register` (`src/ingestion/mirrorReceiver.ts`) đi cùng
   `ingestRegistration()`. `jobId = registration.id = ticket_code` (`localStore.ts:1120`, VIEW `:15`).
2. **Hàng chờ.** `tick()` mỗi 250 ms (`queueService.ts:299-302`) → `beginAnnouncement()` (booth
   `ANNOUNCING`, đếm ngược 5-10 s, `:1412-1437`) → `dispatchJob()` gửi `start_session`
   (`:1472-1494`) → `dispatched` + `setBoothBusy` + `busyTimer`.
3. **Booth.** Agent nhận `command`, đóng màn chờ, **đóng dấu `activeJobId`** trước khi gọi API
   (`dslrbooth-agent/src/commands.ts:141`), gọi `/api/start`, trả `ack` (`:169,:177`).
   dslrBooth bắn trigger HTTP về `127.0.0.1:3001` (`triggers/server.ts:68-82,113`); Agent tạo
   `event` có `event_id = randomUUID()`, `jobId = activeJobId`, ghi outbox rồi gửi (`agent.ts:253-262`).
4. **Sự kiện → job.** `AgentServer` dedupe theo `event_id`, áp handler + seen-marker trong một
   transaction, rồi `event_ack` (`agentServer.ts:183-212`). `QueueService.onAgentEvent()`
   (`queueService.ts:1122-1290`) điều phối: `session_start` mở attempt, `processing_start` mở
   `pending_print`, `file_upload` ghi `photo_url`, `printing`/grace/operator là ba cửa vào
   `finalizePendingPrint()` (`:821-857`).
5. **Ảnh.** Chốt job → `completeJob` + `recordPhotoHistory` (`event_photo`) + `sendNotification`
   (`:841-845`). `resolveAndStorePhotoImage()` đọc og:image, chép bytes về `PHOTO_STORE_DIR`
   (`:1830-1865`, `photoAssetStore.ts:222-232`); `photoImageSweeper` thử lại (`index.ts:35-44`).
6. **Khách / phòng / thông báo.** `GET /status/:jobId` (`status/statusRoute.ts`), `WS /display`
   (`display/displayServer.ts:77-123`), webhook `NOTIFY_WEBHOOK_URL` (`notificationService.ts:85-166`).

### 1.2. Ranh giới tin cậy

| Ranh giới | Phía tin | Phía không tin | Cơ chế | Bằng chứng |
|---|---|---|---|---|
| MySQL → server | VIEW (do người khác sở hữu) | — | Tài khoản `SELECT`-only, VIEW `DEFINER` | `06-registrations-view.sql:8-11`, `SECURITY.md` |
| Internet/LAN → `/on-register` | proxy trong allow-list | mọi IP khác | IP + HMAC + timestamp + webhook-id | `mirrorReceiver.ts:21-38`, `webhookAuth.ts:73-77` |
| Booth → `/agent` | ai có `AGENT_WS_TOKEN` | — | Bearer, `timingSafeEqual` | `agentServer.ts:106-117,129-135` |
| Agent → server (nội dung frame) | — | mọi field | jobId đối chiếu `booth_state`, `photoUrl` qua allow-list host | `queueService.ts:618-622,755-763`, `:1593-1600` |
| TV → `/display`, `/display-screen`, `/photos` | IP trong allow-list | mọi IP khác | chỉ lớp mạng | `app.ts:151-157,281-292`, `displayServer.ts:91` |
| Khách → `/status/:jobId` | người biết `ticket_code` | — | 404 đồng dạng + rate-limit theo IP chỉ tính miss | `statusRoute.ts`, commit `e67f727` |
| Operator → `/cms` | IP allow-list **và** session scrypt | — | hai lớp độc lập | `app.ts:253`, `cmsIpGate.ts`, `cmsAuth.ts:44-66` |
| Server → receiver thông báo | — | — | **không ký, không token** | `notificationService.ts:137-142` |
| dslrBooth → Agent | loopback | trình duyệt cross-site | Host + `Sec-Fetch-Site` guard | `triggers/server.ts:58-66` |

### 1.3. Ba ranh giới cứng — có được giữ thật không

1. **Không ghi DB nguồn — giữ.** Lệnh SQL duy nhất tới MySQL trong `src/` là `SELECT`
   (`dbPoller.ts:160`, `viewHealthProbe.ts:145`, các script `ops/` chỉ đọc). Hàng rào thật nằm ở
   quyền tài khoản (`SECURITY.md` "DB nguồn chỉ đọc"), mã chỉ là lớp thứ hai.
2. **Server không gọi dslrBooth — giữ.** Không có client HTTP nào tới `:1500` trong `mirror-request/src`;
   mọi lệnh đi qua `AgentServer.sendCommand()` (`agentServer.ts:293-308`). Đường fetch ra ngoài duy
   nhất của server là share host (og:image) và receiver webhook.
3. **Logic ở server — giữ phần lớn, có hai chỗ Agent đang quyết định:**
   - `activeJobId` sống ở Agent và **là khoá quy thuộc** cho `file_upload` (`agent.ts:257`,
     `queueService.ts:1255`). Quyết định "ảnh này của ai" thực chất nằm ở một biến RAM của Agent
     không bao giờ được xoá sau phiên thành công. Đây là gốc của §3b.
   - Agent tự lọc trigger theo `forwardedEventTypes` (`agent.ts:226-230`) — nhưng danh sách do
     server đẩy (`agentConfigContract.ts:113,206`) và có test chống trôi
     (`test/agent-event-types-contract.test.ts`). Chấp nhận được.
   - Vòng retry "chờ màn hình start" 45 s (`commands.ts:146-160`) là logic, nhưng là logic vận
     chuyển, đúng chỗ.

---

## 2. Ranh giới thành phần và độ gắn kết

### 2.1. Trách nhiệm module

| Module | Vai trò | Nhận xét |
|---|---|---|
| `src/index.ts` (113 dòng) | dựng đối tượng, `listen`, shutdown | Wiring rõ; shutdown đúng thứ tự từ `8978639` (store đóng cuối, `:105-109`). Không có timeout cho `server.close` và không có `uncaughtException` (`agentServer.ts:286` tự ghi nhận). |
| `src/app.ts` (295) | toàn bộ route + thứ tự mount | Tài sản thật: test dựng đúng wiring này (`test/phase8-cutover-readiness.test.ts`). |
| `state/localStore.ts` (2814) | **mọi** SQL | God object có chủ đích: một file chứa toàn bộ bất biến "omission-as-guarantee". 20 migration có `schema_version` (`:310-330,1035-1056`). |
| `queue/queueService.ts` (2012) | máy trạng thái + timer + ảnh + walk-in + log tóm tắt | God object **thật**: giữ 8 timer/field RAM (`:91-121,199-221`), phân tích payload dslrBooth (`:678-724`), chính sách NAK (`:880-905`), photo history (`:1752-1800`), resolve/copy ảnh (`:1830-1860`). |
| `agent/agentServer.ts` (365) | transport WS + dedupe event | Gọn. Biết `store` chỉ để dedupe + purge. |
| `notifications/notificationService.ts` (248) | sweep + lease + retry | Gọn, không timer RAM nào quyết định đúng/sai. |
| `display/*`, `status/*`, `cms/*` | đọc store, render | Đọc trực tiếp `LocalStore`; `DisplayServer` đọc thêm `queue.getAnnouncement()`. |
| `ops/*` | `/health`, probe VIEW, SIGHUP | `healthRoute.ts` 507 dòng, phần lớn là các câu cảnh báo — đúng chỗ. |

### 2.2. God objects — có nên tách?

- `LocalStore` **không nên tách**. Lý do audit 10-02 §8.7 vẫn đúng: mọi bất biến idempotency nằm
  trong predicate SQL (`completeJob` `:1232-1237`, `enqueueNotification` `:1967-1980`,
  `setPendingPrintPhotoUrl` `:2192-2199`, `requeueWithRetry` `:1377-1383`), một file là một chỗ để
  kiểm lại khi đổi DB.
- `QueueService` **nên giảm, không nên chia lớp.** Đề xuất nhỏ nhất (K8): chuyển
  `extractCompositePath`/`compositeStem` (`:678-724`) và `resolveAndStorePhotoImage` +
  `recordWalkInPhoto` (`:1709-1860`) ra `photos/` dưới dạng hàm thuần. Không đổi hành vi, bớt ~250
  dòng khỏi máy trạng thái, và đặt luật quy thuộc ảnh (§3b) vào một file test được độc lập.
- Seam test tốt: mọi thời gian inject qua constructor (`queueService.ts:236-297`), mọi I/O ngoài
  inject qua `bind*` (`:430-466`). Đổi lại, 10+ test phải truyền `CONFIG` thiếu khoá nên constructor
  có 6 nhánh fallback "fixture cũ" (`:280-296`) — nợ test chảy ngược vào mã sản phẩm.

### 2.3. Hướng phụ thuộc

`index → app → {status, cms, ops, display} → LocalStore`; `QueueService → LocalStore, photos`;
`AgentServer → LocalStore`. Không có vòng import nào em thấy. Ngoại lệ: `getConfig()` gọi ở cấp
module trong `notificationService.ts:6` và field của `AgentServer` (`agentServer.ts:60`) — import
là đọc env, nên test phải pin env (`vitest.config.ts`, đúng như `CLAUDE.md` quy định).

### 2.4. Hợp đồng trùng giữa server và Agent

| Hợp đồng | Server | Agent | Giữ đồng bộ bằng gì |
|---|---|---|---|
| Field cấu hình an toàn | `agentConfigContract.ts` | `liveConfig.ts` | `test/agent-config-message.test.ts:23` import thẳng `../../dslrbooth-agent/src/liveConfig` — **contract test thật duy nhất** |
| Loại event được xử lý | `SERVER_HANDLED_EVENT_TYPES` | lọc ở `agent.ts:226` | đẩy lúc chạy + test drift `agent-event-types-contract.test.ts` |
| Frame `command`/`ack`/`event`/`event_ack`/`heartbeat`/`config_request` | `agentServer.ts:176-229`, parse `Record<string,unknown>` | `commands.ts`, `agent.ts:194-201`, `connection.ts:160` | **không có gì** — hai bên tự viết chuỗi, không type chung, không test chéo |
| Ngữ nghĩa `errorMessage` của NAK | regex `queueService.ts:885` | chuỗi ở `commands.ts:80,116,124` | không có — đổi câu chữ ở Agent là đổi chính sách retry ở server |

Lỗ cụ thể: chính sách "NAK không tính retry" phụ thuộc vào **câu chữ tiếng Anh** do Agent sinh
(`/not on the start screen|start_session is already in progress|disconnected while waiting/i`).
Agent đổi chữ (`'agent stopped or disconnected while waiting…'` — `commands.ts:124` khớp nhờ chữ
"disconnected while waiting") là khách bị tính retry oan. Đề xuất K9: một test ở `mirror-request`
import các hằng chuỗi từ Agent như cách `agent-config-message.test.ts` đã làm.

---

## 3. Trạng thái và nhất quán

### 3.1. Schema, migration, transaction

- WAL + `synchronous = FULL` đúng thứ tự (`localStore.ts:663-664`), có `pragmaSnapshot()` để
  `/health` đọc lại (`:2798-2803`).
- 15 bảng; `schema_version` + mỗi migration một transaction (`:1035-1056`). **Bản SQLite sống
  trên host (`data/extension-service.sqlite`, sửa lần cuối 2026-10-04) chưa có `schema_version`**
  — mở read-only bản backup 15:45: `no such table: schema_version`. Tức là mã HEAD chưa từng chạy
  trên dữ liệu production; lần khởi động đầu sẽ chạy 20 migration trên file thật. Không nguy hiểm
  (mỗi up() có guard `PRAGMA table_info`), nhưng là một lần deploy chưa diễn tập.
- Transaction dùng ở: ingestion (`:1175`), finalize (`:2224`), expire (`:2291`), delete event
  (`:2683`), retention, migration, **và toàn bộ handler event có `event_id`** (`agentServer.ts:206`).
  Không dùng ở: cửa grace (timer, `queueService.ts:1530-1546`) và cửa operator — chuỗi
  `markPendingPrintFinalized → completeJob → recordEventPhoto → enqueueNotification` ở
  `:829-845` là 4 statement rời. Crash giữa chúng để lại `completed` không notification — `/health`
  phát hiện được (`healthRoute.ts:314-319`) nhưng không tự sửa (xem báo cáo data-integrity H5).
- Side effect trong transaction event không rollback được: `tick()` → `beginAnnouncement()` gửi WS
  và đặt `setTimeout` từ bên trong `inTransaction` (`agentServer.ts:202-206` tự ghi nhận). Nếu
  handler ném sau đó, DB rollback nhưng timer/announcement vẫn chạy.

### 3.2. Idempotency event Agent

- Dedupe theo `event_id` UUID, marker ghi cùng transaction với handler (`f4e913c`,
  `agentServer.ts:190-208`), giữ 48 h > outbox 24 h (`agentServer.ts:17-27`, `outbox.ts:13`). Đúng.
- Event áp dụng thất bại thì **không** `event_ack`, nhưng Agent chỉ phát lại outbox **khi nối lại**
  (`agent.ts:188-191`). Trong cùng một kết nối, event lỗi nằm chờ vô hạn; nếu lỗi là vĩnh viễn
  (poison) thì mỗi lần nối lại đều ném lại.
- `ack` của command không qua outbox (`commands.ts:169,177` gửi thẳng); mất `ack` được `busyTimer`
  và guard late-ack (`queueService.ts:859-871`) xử lý. Đúng.
- `session_end` có kẹp tuổi theo `timestamp` booth (`queueService.ts:1130-1142`); các event khác
  không kẹp tuổi, chỉ dựa vào so `jobId` với `booth_state.current_job_id`.

### 3.3. Phục hồi sau restart / mất kết nối

- `recover()` (`queueService.ts:357-405`) xử lý ba nhánh: mid-grace → chốt ngay qua cửa grace;
  BUSY còn trẻ → giữ + hẹn giờ phần còn lại; còn lại → IDLE + requeue không tính retry. Fix
  `baec4ec` (attemptNo >= 1) đúng.
- Agent rớt sau `session_start`: giữ booth BUSY, chờ replay (`:940-965`); hết `SESSION_TIMEOUT_MS`
  mà Agent vẫn offline → requeue miễn phí (`:1500-1511`). Grace hoãn khi offline (`:1530-1546`).
- **Bộ đếm NAK booth-busy vẫn trong RAM** (`busyNakCounts`, `:200`; M2 cũ). Restart giữa chuỗi 8 lần
  từ chối là đếm lại từ 0 — chỉ ảnh hưởng thời gian chờ, không mất dữ liệu.

### 3a. Giả định một booth — cái gì hỏng khi có booth thứ hai

| Điểm | Bằng chứng | Hậu quả với 2 booth cùng token |
|---|---|---|
| Một kết nối, kết nối mới đẩy kết nối cũ | `agentServer.ts:57,159-164` | Hai Agent đá nhau mỗi 2-30 s (backoff `agent.ts:85-86`); mỗi lần đá chạy `onAgentDisconnected` → requeue |
| `booth_state` một hàng | `localStore.ts:715-719` `CHECK (id = 1)` | Event của booth 2 mở attempt/pending_print cho job của booth 1 |
| Timer scalar | `queueService.ts:91,117,119-121,199-201` | Một bộ timer cho hai phiên |
| `activeJobId` theo máy | `agent.ts:98` | Hai máy đóng dấu hai job khác nhau, server chỉ chấp nhận một |

Không có guard nào chặn cấu hình này — chỉ một dòng `warn` "Agent WS replaced" (`:161`). Đề xuất
nhỏ nhất (K6): **từ chối kết nối thứ hai khi kết nối hiện tại còn heartbeat tươi** (đẩy chỉ khi
`Date.now() - lastHeartbeat > heartbeatTimeoutMs`), và đưa số lần "replaced" vào `/health`. Một
booth hợp lệ nối lại sau rớt mạng vẫn vào được sau tối đa một chu kỳ watchdog.

### 3b. Rủi ro trộn lẫn dữ liệu giữa các khách

Cách dữ liệu được buộc vào job:

- **Danh tính:** `jobId = registration.id = ticket_code` (`06-registrations-view.sql:15`,
  `localStore.ts:1120`), `ROW_NUMBER() … rn = 1` mỗi vé một lần (`:34-36,45`). Tên lấy lúc đọc qua
  `getJobRegistration()` (join `queue_job.registration_id`).
- **Event → job:** Agent đóng dấu `jobId = activeJobId` (`agent.ts:257`). Server:
  `session_start` dùng `jobId ?? current_job_id` (`queueService.ts:1214`), từ chối nếu booth đang
  buộc job khác (`:618-622`) hoặc job đã terminal (`:645-647`); `processing_start`/`printing` bỏ qua
  nếu `jobId ≠ current_job_id` (`:755-763`) và luôn quy về `current_job_id` (`:766-775`);
  `printing` còn phải khớp `compositeStem` với slot (`:798-803`). **`file_upload` dùng `jobId` của
  frame, không đối chiếu booth, không đối chiếu composite** (`:1255-1256` → `:1587-1667`).
- **Ảnh → khách:** `pending_print.photo_url` (khoá `jobId`), ghi đè được khi slot `awaiting`/`expired`
  hoặc `resolved AND photo_url IS NULL` (`localStore.ts:2192-2199`). `event_photo` khoá `jobId`,
  `INSERT OR IGNORE` — bản ghi đầu thắng (`:2432-2445`). File ảnh `${jobId}.${ext}` (`photoAssetStore.ts:224`).
- **Notification:** dựng lúc gửi từ `notification_record.photoUrl` + `getJobRegistration(jobId)`
  (`notificationService.ts:110-136`); gửi lại CMS chỉ mở `failed → retrying`, không đổi URL
  (`localStore.ts:2058-2065`).

| # | Kịch bản (chuỗi sự kiện → ai nhận dữ liệu của ai) | Khả năng | Phát hiện sau đó? | Guard hiện có | Sửa nhỏ nhất | Trạng thái |
|---|---|---|---|---|---|---|
| X1 | Khách A kết thúc, grace 20 s hết khi upload chưa về → A `no_photo`, slot `resolved`, `photo_url NULL` (`queueService.ts:846`). Sau đó **một phiên walk-up bấm trực tiếp trên dslrBooth** (không có dispatch). Agent vẫn giữ `activeJobId = A` (`commands.ts:141`, không xoá ở `agent.ts:215-217`) → `file_upload` của người lạ mang `jobId = A` → `setPendingPrintPhotoUrl(A)` khớp nhánh `resolved AND photo_url IS NULL` → `promoteNoPhotoToCompleted(A)` → **A nhận ảnh người lạ qua webhook, tường ảnh ghi tên A** (`:1652-1665`). | Trung bình: walk-up là luồng có thiết kế (Phase 12-02); 12/49 slot production là `resolved` không ảnh (backup 15:45) | Chỉ một dòng `warn` "arrived Ns after its job was already closed…" (`:1660`). `/health` không thấy (job giờ là `completed` có ảnh) | `session_start` của walk-up bị bỏ qua vì A terminal (`:645-647`) — nhưng chỉ bỏ qua, không ghi nhớ | Trong nhánh terminal của `sessionAcked()` khi booth **không** buộc job nào: niêm phong cửa giao muộn của job đó (UPDATE `pending_print` đặt `approved_by='sealed'` và thêm `AND approved_by <> 'sealed'` vào predicate `setPendingPrintPhotoUrl`). Một statement + một test. | **Mở** |
| X2 | A `no_photo` như X1, rồi B được dispatch (Agent đặt `activeJobId = B`). Upload muộn của A (đo được tới 26 s, audit 10-02 §8.7) tới khi `activeJobId = B` → `file_upload jobId=B`. Nếu B đã có slot `awaiting`, URL của A ghi vào slot B (`localStore.ts:2196`). B được chốt (cửa `printing` hoặc grace) trước khi upload của chính B về → **B nhận ảnh A**; upload thật của B bị từ chối (`resolved` + có ảnh) và ảnh A mất khỏi A | Trung bình — đúng hình dạng C4′ đã đo (12/49 slot) | Một phần: `/health` đếm slot `resolved` không ảnh (`healthRoute.ts:327-333`) — thấy A, không thấy B nhận nhầm | `printing` có khớp stem (`:798-803`) nhưng `file_upload` thì không | PHO-01: trong `onFileUpload`, nếu payload có đường dẫn `\Prints\` (`extractCompositePath` đã viết sẵn, `:678-711`) thì so `compositeStem` với `pending.compositePath`, lệch thì từ chối + `warn`. Không cần chờ MEA-02 để làm nhánh "có path"; nhánh "không path" giữ hành vi cũ | **Mở** (C4′, PHO-01/02 chờ MEA-02) |
| X3 | Retake: upload của attempt 1 (bị loại) về sau `processing_start` attempt 2 (slot bị ghi đè, `photo_url=NULL`, `localStore.ts:2160-2166`) → ghi vào slot; attempt 2 chốt bằng `printing` trước khi upload attempt 2 về → khách nhận ảnh **mình** đã loại | Thấp-trung bình | Không | không | Cùng sửa X2 (khớp stem) | Mở — cùng khách, không lộ dữ liệu người khác |
| X4 | `file_upload` **không** có `jobId` (Agent vừa khởi động lại, walk-up đầu tiên) khi booth đang buộc job A → bị bỏ qua hoàn toàn (`queueService.ts:1255-1259`, không nhánh `else`) | Thấp | Chỉ dòng info chung của `logAgentEvent` | — | Thêm `warn` ở nhánh còn thiếu | Mở (mất, không trộn) |
| X5 | Ingest qua `/on-register`: hai vé khác nhau cùng email người mua (VIEW lấy `COALESCE(p.email, c.email)`, `:31`) trong 5 phút → `findDuplicateRegistration` trả job của vé đầu (`localStore.ts:1088-1096`, `mirrorReceiver.ts:52-61`) → **khách 2 không vào hàng, được trả `jobId` của khách 1** | Chỉ khi đường webhook còn dùng; poller không dùng hàm này | Một dòng `info` | — | Bỏ nhánh email/phone, chỉ dedupe theo `id` (poller đã sống tốt chỉ với `processed_id`) | Mở, phụ thuộc deployment |
| X6 | Agent thứ hai dùng cùng token (§3a) → event của hai booth vào một `booth_state` | Thấp hôm nay, chắc chắn khi "thêm booth" | Dòng warn "replaced" | — | K6 | Mở |
| X7 | VIEW không phạm vi sự kiện → khách check-in ở **sự kiện khác** trong `ets_web` vào hàng, được gọi tên trên TV phòng này (`displayServer.ts:159`), ảnh gắn vào sự kiện đang active (`queueService.ts:1776`) | Cao nếu `ets_web` có nhiều sự kiện cùng lúc; 136 job cũ đang chờ | Không | không | QUE-05 TTL + ING-04 cổng `active_event` | Mở (C1 cũ) |
| X8 | Đổi sự kiện active trên CMS giữa phiên → ảnh của khách thuộc sự kiện cũ ghi vào sự kiện mới (`writePhotoHistory` đọc `getActiveEventId()` lúc chốt, `:1776`) | Thấp | Có thể thấy trên CMS | — | Chấp nhận, ghi runbook | Mở, nhỏ |
| X9 | Replay outbox sau nối lại rơi vào job hiện tại khác | — | — | `session_start`/`processing_start`/`printing` so `jobId` với booth (`:618,755`); `session_end` kẹp tuổi (`:1130-1142`); dedupe UUID | — | **Đã đóng** (trừ `file_upload`, = X2) |
| X10 | Late ack/NAK của dispatch cũ thả booth của khách mới | — | — | guard `4ab464b` (`queueService.ts:863-871`) | — | **Đã đóng** |
| X11 | Trang `/status/:jobId` hiện tên người khác | — | — | tên đọc theo `jobId` của URL (`statusRoute.ts` `getJobRegistration(jobId)`), 404 đồng dạng | — | Không có rủi ro trộn; chỉ là capability = `ticket_code` |
| X12 | TV hiện tên "khách tiếp theo" trong lúc người khác đang chụp | — | — | thiết kế (`displayServer.ts:147-159`) | — | Không phải trộn dữ liệu; là API-02 cũ |

Hai dòng X1/X2 là lý do em xếp trộn ảnh lên đầu danh sách khuyến nghị: hậu quả là gửi ảnh chân dung
người lạ cho một khách thật qua kênh tự động, không ai phải thao tác sai, và `/health` không báo.

---

## 4. Độ tin cậy và vận hành

### 4.1. Lỗi theo từng phụ thuộc ngoài

| Phụ thuộc | Khi hỏng | Đánh giá | Bằng chứng |
|---|---|---|---|
| MySQL | poller `warn`, đếm `consecutiveFailures`, `/health` báo; probe đẩy alert khi VIEW lỗi | Tốt | `dbPoller.ts:213-217`, `healthRoute.ts:412-428`, `viewHealthProbe.ts:155-162` |
| Agent link | requeue miễn phí trước `session_start`, giữ phiên sau đó, grace hoãn | Tốt | `queueService.ts:940-965,1500-1511,1530-1546` |
| dslrBooth tắt/sai mật khẩu | NAK có lý do (`recordAckError`) nhưng **tính retry của khách**: lỗi cấu hình đốt 3 lượt rồi `failed` từng khách một | **Sai hướng** (M10/BTH-03 cũ, chưa làm) | `queueService.ts:880-905` regex chỉ 3 câu |
| Share host (fotoshare) | resolve 4 s + sweeper 30 s trong 2 h; bytes chép về local | Tốt | `index.ts:35-44`, `config.ts:302-305` |
| Receiver webhook | 7 lần trong ~5 phút, `failed` → CMS gửi lại | Tốt | `config.ts:270-271`, `notificationService.ts:148-164`, `cmsNotificationRoutes.ts:120-128` |
| Đĩa đầy | SQLite ném → handler event lỗi, không ack; `tick()` ném trong `setInterval` | **Chưa thiết kế** — không có `uncaughtException`, một throw trong timer là chết process | `agentServer.ts:286-288` |
| Mất điện server | FULL fsync | Tốt (trong giới hạn LVM) | `localStore.ts:635-664` |
| Mất điện booth | outbox `appendFileSync` không fsync | Mất vài event cuối | `outbox.ts:34-36` |

### 4.2. Quan sát

- `/health` là điểm mạnh nhất của hệ thống: cảnh báo cho non-production, HMAC rỗng, notification
  failed, `NOTIFY_WEBHOOK_URL` rỗng, job kẹt, đối chiếu completed ↔ notification ↔ event_photo ↔
  slot, streak upload, poller, `ALERT_WEBHOOK_URL` rỗng (`healthRoute.ts:209-428`).
- **Nhưng không ai gọi nó.** Không cron, không uptime check; crontab chỉ có backup. Kênh đẩy duy
  nhất là `ViewHealthProbe` (`viewHealthProbe.ts:71,160`). Đề xuất K3: một dòng cron
  `curl -s localhost:3002/health | <nếu status ≠ ok thì POST lên ALERT_WEBHOOK_URL>` mỗi 5 phút —
  dùng lại hết logic có sẵn, không thêm mã vào service.
- Log: winston, mask string-only (`logging/logger.ts`), xoay 14 ngày. `logs/db-backup.log` của cron
  **không xoay** (2,2 MB hôm nay, mỗi 15 phút 4 dòng).

### 4.3. Backup / retention

- Backup: `VACUUM INTO`, `integrity_check`, so số dòng, restore drill, file `600` trong thư mục `700`
  (`scripts/backupDatabase.ts:134-137,206-218,248,280`). Log hôm nay: `BACKUP_OK`, `RESTORE_DRILL_OK`.
- Giới hạn: cùng thiết bị (`BACKUP_SAME_DEVICE … st_dev=64768`), `BACKUP_KEEP_COUNT=48` × 15 phút =
  **12 giờ lịch sử** (`config.ts:20`). Một hỏng hóc logic phát hiện sau 12 giờ là không còn bản sạch.
  `PHOTO_STORE_DIR` và `CMS_UPLOAD_DIR` không nằm trong backup.
- Retention: chạy tay, **xoá registration cũ bất kể job còn `queued`** (`OPS-RUNBOOK.md:174-179`);
  không cron. Chấp nhận được khi chạy tay có dry-run.

### 4.4. Triển khai / rollback

- PM2 `max_restarts: 10, restart_delay: 2000` (`ecosystem.config.js:103-105`) — 20 giây crash loop
  là PM2 bỏ cuộc (C2 cũ, chưa sửa); `pm2 startup` chưa chạy (`DEPLOYMENT.md:598,636`).
- Lúc audit: không có tiến trình nghe `:3002`, PM2 không có app nào. Service production **không chạy**.
- Rollback = `git checkout` + `npm run build` + `pm2 restart`; không có artifact build lưu sẵn. Với
  20 migration chờ chạy lần đầu (§3.1), rollback sau khi migrate là chạy mã cũ trên schema mới —
  an toàn vì chỉ có `ADD COLUMN`, nhưng chưa diễn tập.
- Agent: installer Electron + đường rollback `pkg` nhắm `node18-win-x64` (`dslrbooth-agent/package.json` `build:exe`).

### 4.5. Điểm lỗi đơn

Một host, một đĩa, một process, một file SQLite, một booth, một kết nối Agent. Đúng với quy mô;
cái cần là **RTO có giới hạn** (pm2 startup + max_restarts) và **bản sao ngoài đĩa**, không phải HA.

---

## 5. Kiến trúc bảo mật

| Bề mặt | Authn/authz | Lỗ còn lại | Bằng chứng |
|---|---|---|---|
| `WS /agent` | Bearer + `timingSafeEqual` | Đi `ws://` thuần qua mạng địa điểm → token đọc được trên dây; ai có token **đẩy được Agent thật** và tiêm event (URL ảnh vẫn qua allow-list host). Không `maxPayload` (mặc định ws 100 MiB) | `agentServer.ts:106-140,120-123`, `DEPLOYMENT.md:385` |
| `/cms` | IP allow-list → session scrypt, throttle login, `HttpOnly; SameSite=Lax` | HTTP thuần, cookie không `Secure` (cố ý, `cmsAuth.ts:215-226`); session trong `Map` RAM (`:125`) mất khi restart | |
| `/on-register` | IP + HMAC + timestamp + replay-id | Fail-fast production bắt buộc secret (`config.ts:146-151`) | |
| `/display*`, `/photos`, `/uploads` | chỉ IP | Ảnh chân dung khách chỉ được bảo vệ bằng lớp mạng; allow-list rỗng = mở toàn bộ ngoài production (`ipAllowlist.ts:31`) | `app.ts:265-292` |
| `/status/:jobId` | capability `ticket_code` | Trả `guestName`; rate-limit chỉ tính miss (`e67f727`) là đúng hướng | |
| `/health` | loopback ∪ CMS IP | — | `app.ts:240` |
| Webhook giao ảnh đi ra | **không ký** | Receiver không phân biệt được POST thật/giả chứa tên + URL ảnh | `notificationService.ts:137-142` |
| Trigger `127.0.0.1:3001` | loopback + Host + `Sec-Fetch-Site` | Đã đóng DNS-rebinding/CSRF (`c130d79`) | `triggers/server.ts:58-66,113` |

Secrets: `.env` server mode **664** (đọc được bởi mọi user trên host), SQLite sống **644**, `logs/`
**775** — đo `stat` lúc audit; H4/OPS-03 chưa làm. Backup thì đúng `600/700`. Agent mã hoá cấu hình
bằng `safeStorage` (`electron/safeStorageEncryptor.ts`). Log Agent ghi nguyên `params` của trigger
(`triggers/server.ts:78`) — gồm share URL của ảnh khách, giữ 14 ngày (`logging/logger.ts` Agent,
`maxFiles: '14d'`), không mask (M13 cũ, **mở**; fix `7ac6d20` chỉ che log WS).

Cổng: server `:3002` bind `0.0.0.0` (`config.ts:173`) phục vụ chung khách công khai, TV, CMS, Agent;
MySQL chỉ `127.0.0.1:3306`; Agent `:3001` loopback; dslrBooth `:1500` trên máy booth.

---

## 6. Khả năng mở rộng

- Tải thật: 1 booth, ~60 khách/giờ là trần vật lý của máy ảnh; phần mềm đo được ~59 đăng ký/giây ở
  FULL (ROADMAP v1.1). Hàng trăm khách/sự kiện là không đáng kể.
- Đường nóng: `tick()` 4 Hz chỉ đọc khi không có slot hết hạn (`queueService.ts:1292,1313`);
  `DisplayServer` dựng snapshot một lần/nhịp cho tối đa 50 màn hình (`displayServer.ts:15,123,242`).
- **Thứ hỏng đầu tiên khi thêm booth:** §3a — không phải CPU, không phải SQLite, mà là
  `agentConn` đơn + displace. **Khi thêm sự kiện song song trên cùng server:** VIEW không phạm vi
  (X7) và `active_event CHECK (id = 1)` (`localStore.ts:831-832`). Đường rẻ nhất cho nhiều sự kiện
  vẫn là ngưỡng A của audit 10-02: một stack đầy đủ cho mỗi sự kiện — **với điều kiện** VIEW được
  lọc theo sự kiện, nếu không hai stack sẽ cùng nạp mọi check-in.

---

## 7. Kiến trúc test và CI

- `mirror-request`: 129 file test, ~1.428 `it(`; `dslrbooth-agent`: 26 file. CI chạy typecheck → lint
  → test → build cho server, typecheck → build → test cho Agent, cộng gitleaks toàn lịch sử
  (`.github/workflows/ci.yml:20-97`).
- Được bảo vệ tốt: máy trạng thái (≈40 file `queue-*`), replay/late-ack/disconnect (`agent-*`),
  durability (`local-store-durability`, `ingest-registration-atomic`, `schema-version`), thứ tự
  mount (`phase8-cutover-readiness`, `cms-upload-ip-order`), `/health` (5 file), backup/retention.
- Chưa bảo vệ:
  - **Quy thuộc `file_upload` theo composite** — không test nào cho X1/X2 (có
    `queue-walkin-photo`, `queue-file-upload-print` nhưng đều với `jobId` đúng).
  - Hợp đồng frame WS giữa hai dự án (§2.4) — không contract test; câu chữ NAK có thể trôi.
  - Process-level: không test nào khởi động `dist/index.js` thật (chỉ `createApp`), nên lỗi trong
    `index.ts` (thứ tự `start`, shutdown) chỉ được bảo vệ bằng review.
  - Agent không có lint (`CLAUDE.md`).
- Mẫu dễ flaky: 29 file dùng `setTimeout`/`sleep` thật, 29 file dùng fake timers; test mạng thật với
  WS server cục bộ (`agent-websocket`, `agent-config-message`). Commit `aa431b8` đã phải sửa một test
  đua với receiver — dấu hiệu loại test này cần đo trong store thay vì đo thời gian.
- CI không chạy `npm audit`, không build installer Agent (cố ý, `ci.yml:58-61`).

---

## 8. Đối chiếu audit 2026-10-02

| Mục 10-02 | Trạng thái 2026-11-29 | Bằng chứng |
|---|---|---|
| C1 TTL + dọn 136 job, phạm vi sự kiện | **Mở** — 136 `queued` còn trong backup 15:45; không mã TTL; Phase 16 chưa bắt đầu | `grep` không thấy QUE-05/ING-04 trong `src/` |
| C2 pm2 startup, max_restarts | **Mở** | `ecosystem.config.js:104`, `DEPLOYMENT.md:636` |
| C3 backup tự động | **Một phần** — cron + verify + drill; cùng đĩa, 12 h | crontab, `logs/db-backup.log` |
| C4′ upload muộn gán sai khách | **Mở** | §3b X1/X2 |
| H1 `synchronous=FULL` | Xong | `localStore.ts:664` |
| H2 ingestion nguyên tử | Xong | `localStore.ts:1173-1183` |
| H3 cửa sổ retry ~5 phút | Xong | `config.ts:270-271` |
| H4 quyền file | **Mở** | `.env` 664, sqlite 644 |
| H5 `event_id` UUID + commit fix | Xong | `agent.ts:255`, `f4e913c` |
| H6 poller vào `/health` | Xong | `healthRoute.ts:412-428` |
| H7 lưu bytes ảnh local | Xong (chưa backup) | `photoAssetStore.ts:222-232` |
| H8 sweep `image_url` | Xong | `photoImageSweeper.ts` |
| H9 reconciliation | Xong, nhưng chỉ kéo | `healthRoute.ts:305-365` |
| M1 kẹp tuổi event replay | Xong cho `session_end` | `queueService.ts:1130-1142` |
| M2 persist NAK count | Mở | `queueService.ts:200` |
| M3 purge replay định kỳ | Xong | `agentServer.ts:342-359` |
| M4 outbox compact nguyên tử | Xong (+fsync, +EPERM) | `outbox.ts:76-102`, `173e9f6` |
| M5 `ws.send` báo thành công sớm | Một phần (callback lỗi ghi; half-open vẫn để watchdog) | `agentServer.ts:270-308` |
| M6/M6b sweep LIMIT, tick write | Xong | `localStore.ts:2007-2016`, `queueService.ts:1292,1313` |
| M7 FK `queue_job`→`registration` | Mở, chấp nhận | retention đếm `orphanJobs` thay thế |
| M8 trang xem hàng chờ | Mở | không route `/cms/queue` |
| M10 lỗi cấu hình dslrBooth tính retry | Mở | `queueService.ts:885` |
| M13 log Agent ghi share URL | Mở | `triggers/server.ts:78` |
| `schema_version` | Xong (chưa chạy trên DB sống) | §3.1 |
| Tách kênh alert | Xong | `config.ts:341`, `alert-channel-isolation.test.ts` |
| Trigger server loopback (AGT-12) | Xong | `triggers/server.ts:113` |
| §8.9 target multi-booth | Vẫn đúng, vẫn chưa cần; thêm bước "chặn displace" trước bước (a) | §3a |
| Obsolete | "notification ~3 giây" (H3), "event_id trùng" (H5), "tick ghi 4 Hz" (M6b) — không còn là vấn đề | |

---

## Khuyến nghị

Ưu tiên cái xoá/thu hẹp hơn cái thêm lớp.

| ID | Vấn đề | Mức | Công | Đề xuất nhỏ nhất | File |
|---|---|---|---|---|---|
| K1 | X1: walk-up sau job `no_photo` gửi ảnh người lạ cho khách cũ | Cao | S | Khi `session_start` mang `jobId` đã terminal và booth không buộc job: niêm phong slot của job đó; thêm điều kiện vào predicate `setPendingPrintPhotoUrl`. Một test đỏ trước | `queueService.ts:643-647,1652-1665`, `localStore.ts:2192-2199` |
| K2 | X2/X3: `file_upload` không đối chiếu composite | Cao | S-M | Trong `onFileUpload`, nếu payload có path `\Prints\` thì so `compositeStem` với slot, lệch thì từ chối + warn. Đo MEA-02 song song để biết nhánh không-path phổ biến cỡ nào | `queueService.ts:678-724,1587-1667` |
| K3 | `/health` không ai đọc | Cao | S | Cron 5 phút: curl `/health`, `status≠ok` thì POST lên `ALERT_WEBHOOK_URL`. Không đổi mã service | crontab, `DEPLOYMENT.md` |
| K4 | 136 job cũ + VIEW không phạm vi | Cao | M | Trước mọi lần nối Agent: dọn backlog bằng tay (QUE-06); sau đó cổng `received_at ≥ active_event.activated_at` trong `tick()` thay vì đổi VIEW | `queueService.ts:1371-1410`, `localStore.ts:1203` |
| K5 | Service không tự lên, PM2 bỏ cuộc sau 20 s | Cao | S | `pm2 startup systemd && pm2 save`; `max_restarts` lớn + `exp_backoff_restart_delay` | `ecosystem.config.js:103-105` |
| K6 | Agent thứ hai đẩy Agent thứ nhất | Trung | S | Chỉ displace khi kết nối cũ quá `heartbeatTimeoutMs`; ngược lại đóng kết nối mới 4009 + `warn`; đếm vào `/health` | `agentServer.ts:159-164` |
| K7 | Quyền file secret/PII | Trung | S | `chmod 600 .env data/*.sqlite*; chmod 700 data logs` + `umask 077` trong ecosystem | host |
| K8 | `QueueService` ôm cả phân tích ảnh | Thấp | M | Dời `extractCompositePath/compositeStem/resolveAndStorePhotoImage/recordWalkInPhoto` ra `photos/` dạng hàm; xoá 6 nhánh fallback fixture trong constructor bằng cách sửa test | `queueService.ts:280-296,678-724,1709-1860` |
| K9 | Chính sách retry phụ thuộc câu chữ Agent | Trung | S | Test ở server import chuỗi NAK từ `dslrbooth-agent/src/commands.ts` (như `agent-config-message.test.ts:23`); thêm lỗi cấu hình (`ECONNREFUSED`, `Incorrect password`) vào nhóm không tính retry (BTH-03) | `queueService.ts:885` |
| K10 | Backup cùng đĩa, 12 h | Trung | S | `BACKUP_DEST_DIR` sang đĩa/host khác (rsync sau `BACKUP_OK`); thêm một bản/ngày giữ 14 ngày; đưa `PHOTO_STORE_DIR` vào rsync | `scripts/backupDatabase.ts`, crontab |
| K11 | Log Agent ghi share URL | Trung | S | Log `eventType` + tên khoá của `params`, không giá trị | `dslrbooth-agent/src/triggers/server.ts:78` |
| K12 | Webhook đi ra không ký | Trung | S | Ký HMAC body bằng secret riêng, header như `webhookAuth.ts` | `notificationService.ts:137-142` |
| K13 | `/on-register` dedupe theo email gộp nhầm khách | Trung | S | Xoá nhánh email/phone, chỉ dedupe theo `id` — hoặc xoá hẳn đường webhook nếu không còn bên gửi | `localStore.ts:1088-1096`, `mirrorReceiver.ts:52-61` |
| K14 | Timer ném là chết process | Trung | S | `process.on('uncaughtException')` log + `shutdown(1)` để PM2 khởi động sạch, thay vì chết giữa chừng | `index.ts:112-113` |
| K15 | Tài liệu `.planning` trôi | Thấp | S | Cập nhật `STATE.md`, bảng ROADMAP, Traceability theo trạng thái thật (bảng §8) | `.planning/*.md` |
| K16 | Agent/CMS qua HTTP thuần | Thấp-Trung | M | Nếu booth và server không chung LAN: đặt TLS ở reverse proxy và đổi `ws://`→`wss://`; nếu chung LAN: ghi rõ giả định vào `SECURITY.md` | `DEPLOYMENT.md:385` |

---

## Đã tốt, nên giữ

- Ba ranh giới cứng, giữ ở mọi chỗ em kiểm (§1.3).
- Toàn bộ SQL trong một file, idempotency trong predicate SQL ("omission-as-guarantee").
- `createApp()` tách khỏi `index.ts`; test dựng đúng wiring thật.
- Ingestion nguyên tử; `synchronous=FULL` có lý do ghi tại chỗ; `schema_version`.
- Event Agent: UUID, outbox append-before-send, dedupe + marker cùng transaction, giữ marker 48 h > 24 h.
- Guard late ack, guard ghi lỗi WS muộn, guard `start_session` chồng nhau và generation counter ở Agent.
- `/health` đối chiếu chéo nhiều bảng — chỉ thiếu người đọc.
- Backup có verify thật (integrity + số dòng + restore drill), quyền `600/700`.
- Tải ảnh: allow-list host, giới hạn byte/redirect/timeout, temp + rename, og:image SSRF guard.
- Trigger server loopback + Host/Sec-Fetch; `/display` WS giới hạn 1 KB/khung và 50 kết nối.
- Chú thích "vì sao" kèm số đo và ngày đo.

## Chưa kiểm tra

- Không chạy `npm test`/`typecheck`/`build` ở cả hai dự án; số test lấy bằng đếm `it(`.
- Không đọc `.env` (bị chặn bởi hook bảo vệ secret) — không biết `NODE_ENV`, `NOTIFY_WEBHOOK_URL`,
  `ALERT_WEBHOOK_URL`, allow-list thật trên host. Không biết `/on-register` còn bên gửi hay không.
- Không chạy service; không gọi `/health` thật (service không chạy lúc audit).
- Không đọc chi tiết: `cms/*Pages.ts`, `display/slidesPage.ts`, `displayPage.ts`, `imageUrlResolver.ts`
  (chỉ dựa vào commit `bb6b750`/`a68a91d`), `electron/ipcHandlers.ts`, `configStore.ts`,
  `liveConfig.ts`, `scripts/retention.ts` (chỉ qua runbook), toàn bộ `OPS-RUNBOOK.md` (2.691 dòng, chỉ đọc các mục liên quan).
- Không kiểm trên booth thật: payload `file_upload` có `param1` không (MEA-02), thứ tự upload/printing, hành vi walk-up thật.
- Không kiểm MySQL grants (`SHOW GRANTS`) và định nghĩa VIEW đang chạy (chỉ đọc file migration).
- Ghi chú phụ: lệnh `pm2 ls` em chạy để xem trạng thái đã **khởi tạo một PM2 daemon rỗng** dưới user
  `tsd` (trước đó không có daemon). Em định `pm2 kill` để trả lại như cũ nhưng lệnh bị chặn; daemon
  rỗng không chạy app nào, Anh có thể để nguyên hoặc tự `pm2 kill`.
