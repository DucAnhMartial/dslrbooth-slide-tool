# Requirements: Extension Service

**Version:** v1.0 (đã giao, Phase 1-12) + **v1.1** (đang làm, Phase 13-20)
**Created:** 2025-07-26
**v1.1 defined:** 2026-10-02

## Core Value

Mỗi khách đăng ký đều được phục vụ đúng thứ tự, không bỏ lỡ đăng ký nào, và nhận được ảnh kết quả tự động.

## Authentication & Security

- [x] **AUTH-01**: Agent xác thực qua token/API key khi kết nối WebSocket
- [x] **AUTH-02**: Endpoint /on-register chỉ chấp nhận IP reverse proxy (403 ngoài whitelist)
- [x] **AUTH-03**: Thông tin nhạy cảm (email, SĐT) được mask một phần trong log

## Ingestion

- [x] **ING-01**: Nhận đăng ký qua POST /on-register (mirror từ proxy), trả 200 ngay, xử lý async
- [x] **ING-02**: Đọc DB backend read-only (SELECT) định kỳ để bắt đăng ký bị miss
- [x] **ING-03**: Cursor DB polling được lưu trong local state, không ghi ngược DB thật

## Queue & Booth State

- [x] **QUE-01**: Queue toàn cục (FIFO) — đúng thứ tự đăng ký
- [x] **QUE-02**: Idempotency — không xử lý trùng đăng ký đã qua (dựa record id)
- [x] **QUE-03**: Khi booth IDLE + queue có job → dispatch job đầu tiên gửi start_session xuống Agent
- [x] **QUE-04**: Nhận session_end → booth IDLE → tự động dispatch job tiếp theo
- [x] **BTH-01**: State machine quản lý IDLE/BUSY
- [x] **BTH-02**: Timeout an toàn — nếu BUSY > 5 phút không nhận session_end, tự động reset IDLE + log warning

## Agent Communication

- [x] **AGT-01**: WS server chấp nhận Agent duy nhất, xác thực token
- [x] **AGT-02**: Gửi lệnh {type: "command", action: "start_session", jobId, mode} khi dispatch
- [x] **AGT-03**: Nhận ack {jobId, ok, errorMessage} từ Agent
- [x] **AGT-04**: Nhận event từ Agent (session_start, countdown_start, countdown, capture_start, file_download, processing_start, sharing_screen, file_upload, printing, session_end)
- [x] **AGT-05**: Heartbeat — nếu > 30s không nhận, Agent offline

## Guest Notification

- [x] **NOT-01**: file_upload event → tra jobId → tìm thông tin liên hệ → gửi ảnh qua webhook trigger
- [x] **NOT-02**: Retry giới hạn khi gửi thất bại — log để xử lý thủ công

## Client-facing API

- [x] **API-01**: GET /status/:jobId — vị trí trong queue cho khách
- [x] **API-02**: WS /display — feed realtime: tên khách hiện tại + trạng thái Agent

## Local State Store

- [x] **STO-01**: SQLite lưu queue, booth state, cursor, job history, processed ids — persist qua restart

## Display & Operator UI

Added 2026-08-12 sau lần chạy end-to-end sạch đầu tiên (job `BZWCWFN6`). Chưa
map vào phase nào.

- [ ] **UI-01**: Màn hình chờ (ảnh/countdown) hiển thị **ngay khi màn hình được
  mở**, không phụ thuộc vào việc đã có request nào chưa. Hôm nay `web-slide`
  chỉ vẽ gì đó sau khi nhận webhook đầu tiên, nên trước khách đầu tiên màn hình
  trong phòng là trắng — trạng thái "chưa có ai" và "hỏng" nhìn giống hệt nhau.
  Idle phải là một trạng thái được vẽ có chủ đích, không phải là chỗ trống.
- [ ] **UI-02**: Cấu hình Agent qua UI thay vì sửa `.env` trên máy booth
  (hoãn từ Phase 6 — xem `06-CONTEXT.md` mục `<deferred>`).

## CMS cho màn hình sự kiện (v2 — chưa cam kết)

Nêu 2026-08-12. Vấn đề vận hành: mỗi khách hàng lại phải **code lại giao diện**.
Đo trên code hiện tại — `web-slide/index.html` là **500 dòng layout cứng**, và
`web-slide/server.js:39` giữ khách trong `const customers = []` **chỉ trong RAM**
(mất sạch khi restart, trần 50). Không có nơi nào để cấu hình thứ gì.

- [ ] **CMS-01**: Cấu hình theo sự kiện, không phải theo commit — logo, nền,
  màu, font, ảnh chờ (UI-01), tiêu đề/lời chào, QR/CTA, số ảnh hiển thị, thời
  gian mỗi ảnh, kiểu layout. Đổi khách hàng = đổi cấu hình, không deploy.
- [ ] **CMS-02**: Một server phục vụ nhiều sự kiện / nhiều màn hình cùng lúc;
  mỗi màn hình biết nó thuộc sự kiện nào.
- [ ] **CMS-03**: Cấu hình và lịch sử ảnh phải **sống qua restart** — hiện tại
  cả hai đều không.
- [ ] **CMS-04**: CMS có đăng nhập. Xem CMS-05 để biết vì sao đây không phải
  chuyện "làm sau cũng được".

### CMS-05 — những gì đang hở NGAY BÂY GIỜ

`web-slide` đang NAT ra Internet công cộng (`:3001`), `app.use(cors())`, không
một lớp xác thực nào. Đo trên `server.js`:

- `DELETE /api/customers` (dòng 145) — **bất kỳ ai trên Internet xoá sạch màn
  hình giữa sự kiện**, không cần gì cả.
- `POST /webhook` (dòng 61) — nhận file 20MB ẩn danh, ghi thẳng vào `./uploads/`.
- Nhánh base64 (dòng 78, 118) — tên file là
  `` `${Date.now()}-b64.${ext}` `` với `ext` lấy từ `body.image_type` do người
  gọi tự đặt, chỉ qua `.replace('image/','')`. Path traversal ra ngoài
  `./uploads/` thì **không** làm được (tiền tố `<timestamp>-b64.` luôn đứng
  trước, nên mọi `..` phải đi sau một thư mục không tồn tại → `ENOENT`). Cái
  làm được là **đuôi file tuỳ ý bên trong `./uploads/`**, mà thư mục đó được
  `express.static` phục vụ (dòng 18): kẻ gọi ghi được `.html` / `.svg` / `.js`
  chứa script và nó chạy trên chính origin của màn hình sự kiện. Stored XSS +
  hosting file tuỳ ý, không phải ghi đè `server.js`.

### Quan sát kiến trúc

`index.html` chỉ nối tới SSE `/events` của chính `web-slide` (dòng 458). Nó
**không hề dùng** `WS /display` mà Extension Service đã dựng ở Phase 5 (API-02).
Tức là đang có hai đường phát tới cùng một màn hình, và đường đang chạy là đường
không biết gì về hàng đợi, tên khách đang chụp, hay Agent còn sống hay không.
Quyết định CMS nên giải quyết luôn chuyện này, chứ không đắp thêm một tầng nữa
lên trên.

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| AUTH-01 | 3 | Complete |
| AUTH-02..03, ING-01..03 | 1 | Complete (AUTH-03's non-ingestion log surfaces closed by Phase 5, plan 05-04 — see WINDOWS ledger item 5, fixed) |
| STO-01 | 1 | Complete |
| QUE-01..04, BTH-01..02 | 2 | Complete |
| AGT-01..05 | 3 | Complete |
| NOT-01..02 | 4 | Complete |
| API-01..02 | 5 | Complete — gate approved 2026-08-11 (05-05); both manual-only verifications (room screen, real guest phone) explicitly declined pending a live Agent link, carried forward as open follow-ups, not blocking |
| ING-02..03 | 6 | Complete — cutover verified `human_needed`; the Agent/booth/slideshow leg it left unproven is now proven live (job `BZWCWFN6`, 2026-08-12 07:08–07:10) |
| UI-01..02 | 8 (+9 extends UI-01) | Complete — audited 2026-08-13; UI-01's at-the-TV legibility judgment remains a human gate |
| CMS-01..04 | 8 | Complete — audited 2026-08-13; two documented narrowings: CMS-01 idle-image/background share one column (deferred D-3), CMS-02 narrowed to one-active-event by human decision (08-CONTEXT D-01/D-12) |
| CMS-05 | 8 | **Closed** — web-slide off (:3001 refused, verified live), all three exposures structurally closed in the replacement (D-15); audited 2026-08-13 |

**Coverage:** 28 total, mapped: 28. Full audit with per-requirement verdicts and
runtime findings: `.planning/AUDIT-2026-08-13.md` — headline: 0 NOT-MET, but
`NOTIFY_WEBHOOK_URL` still points at retired web-slide (delivery failing in
production) and `ack_error_message` is a never-written column.

---

# v1.1 Requirements — Production Hardening & Audit Closure

**Defined:** 2026-10-02
**Nguồn:** `.planning/AUDIT-2026-10-02-architecture.md` (C/H/M/L) và
`.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md` (C4′/H10/M10-M12/L6/§7)

Mỗi REQ dưới đây dẫn chiếu đúng một phát hiện có bằng chứng. Không có REQ nào
tồn tại vì "best practice".

## Measurement on the real booth (gate)

Phase 13 chặn Phase 15 và 16: hai phát hiện nặng nhất (C4′ và BTH-05/06) không
chốt được phương án mà chưa có số đo.

- [ ] **MEA-01**: Operator ghi lại phiên bản dslrBooth đang chạy trên máy booth và tắt auto-update của nó — REFERENCE §6.1; treo từ DEPLOYMENT §11 mục 4; quyết định booth có ở hoặc trên v8.3.0 — mức sàn để `/api/cancel` chạy đúng — và sàn API v6.40. **Đính chính 2026-10-11:** bản trước của dòng này đặt `/api/cancel` giữa hai phiên bản v8.2.0 và v8.3.0; không có lựa chọn đó — release notes của hãng ghi `/api/cancel` ở v8.3.0 (2026-08-10; https://dslrbooth.com/releases/lumabooth_windows/, đọc 2026-10-11) và không ghi ở v8.2.0
- [ ] **MEA-02**: Operator dump trọn bộ key của payload `file_upload` trên một lượt chụp thật, xác nhận `param1` tới được Agent và trỏ vào `\Prints\` khi `param3='print'` — REFERENCE §6.2; là mảnh khoá của PHO-01
- [ ] **MEA-03**: Operator ghi lại `Settings → Sharing Status → Uploads` ở trạng thái bình thường, để biết "0 pending" trông thế nào trước khi cần đọc nó lúc có sự cố — REFERENCE §6.3
- [ ] **MEA-04**: Operator xác nhận `/api/lockscreen/show` với PIN đã cấu hình, `/api/start` khi đó trả đúng `The booth is locked`, và booth mở lại được bằng tay tại chỗ — REFERENCE §6.4
- [ ] **MEA-05**: Operator xác nhận `/api/share/email` gửi đúng ảnh của phiên vừa chụp, và đo xem nó có đẩy một upload đang pending đi nhanh hơn không — REFERENCE §6.5
- [ ] **MEA-06**: Operator xác nhận có hay không máy nào khác đang mở `http://<booth-ip>:3001/display` — quyết định AGT-12 bind loopback được hay phải tách cổng — REFERENCE §6.6

## Operations

- [ ] **OPS-01**: Extension Service tự khởi động lại sau khi máy chủ reboot (`pm2 startup systemd` + `pm2 save`) — C2; bằng chứng: `pm2 list` rỗng trong khi God Daemon chạy từ Sep 30
- [ ] **OPS-02**: PM2 không bỏ cuộc im lặng sau 10 lần restart; giới hạn được nâng kèm backoff, và việc phát hiện dựa trên `/health` chứ không dựa trên việc PM2 đã bỏ cuộc — C2
- [ ] **OPS-03**: `.env`, file SQLite, `data/backups/`, `logs/` không còn world-readable, và bước đặt quyền nằm trong checklist `DEPLOYMENT.md` §12 — H4; bằng chứng: `-rw-rw-r-- .env`, `-rw-r--r--` trên DB và 10 bản backup
- [ ] **OPS-04**: Database được backup tự động theo chu kỳ ra đĩa hoặc host khác bằng `.backup`/`VACUUM INTO` (không phải `cp`), giữ N bản luân phiên — C3; điểm hồi phục gần nhất hiện là 2026-08-21, cùng đĩa

## Local state store

- [x] **STO-02**: Mọi giao dịch đã commit chịu được mất điện, không chỉ chịu được process crash (`synchronous = FULL`) — H1; `better-sqlite3` build với `SQLITE_DEFAULT_WAL_SYNCHRONOUS=1` nên mặc định là NORMAL
- [x] **STO-03**: Nạp một đăng ký là một giao dịch nguyên tử — H2; hiện `upsertRegistration → markProcessed → enqueueJob` là ba câu lệnh rời, crash ở giữa làm mất khách im lặng
- [x] **STO-04**: Database có `schema_version`; migration có định danh và thứ tự thay vì 15 nhánh `PRAGMA table_info` + `if`
- [x] **STO-05**: Có script retention xoá `registration` và `queue_job` theo cặp, không để job mồ côi làm notification `failed` vĩnh viễn — M7
- [x] **STO-06**: `agent_event_replay` được purge định kỳ, không chỉ lúc khởi động — M3
- [x] **STO-07**: `tick()` không mở một write transaction vô điều kiện 4 lần/giây khi không có gì để sweep — M6b

## Photo pipeline integrity

- [ ] **PHO-01**: Một `file_upload` được gán cho job theo `compositeStem(param1)` đối chiếu `pending_print.composite_path`, không theo `jobId` do Agent đóng dấu — C4′; hiện upload về muộn bị gán cho khách kế tiếp và **gửi ảnh người này cho người khác**
- [ ] **PHO-02**: Nếu MEA-02 cho thấy `param1` không tồn tại: Agent xoá `activeJobId` khi `session_end`, và server từ chối một `file_upload` không định danh được thay vì đoán — C4′ đường dự phòng; đổi "gửi sai ảnh" thành "không gửi"
- [ ] **PHO-03**: Bytes ảnh của khách có bản sao local, được serve qua route riêng dùng lại khuôn `serveUploadedAsset()`, và `image_url` ưu tiên bản local — H7; hiện 23/23 ảnh chỉ tồn tại trên fotoshare.co, mà vendor đã gọi là "legacy" (v8.1.10)
- [ ] **PHO-04**: Một `event_photo` chưa resolve được `image_url` được thử lại theo chu kỳ, trong cửa sổ `captured_at` giới hạn và có `LIMIT` — H8; hiện gọi đúng một lần, timeout 4s, swallow mọi lỗi, không bao giờ thử lại
- [ ] **PHO-05**: `photoUrl` được parse và kiểm allow-list host (đọc từ `.env`, **không hardcode** `fotoshare.co`) trước khi bền hoá và gửi cho khách — M9 + REFERENCE §7.4
- [ ] **PHO-06**: Operator nhận cảnh báo khi N job liên tiếp chốt mà `photo_url` NULL trong khi `processing_start` vẫn tới bình thường — H10; chữ ký của "chụp được, upload không ra" (subscription hết hạn, hàng đợi upload ùn)

## Queue safety and scope

- [ ] **QUE-05**: Job `queued` quá cũ được đóng thành `failed` với `stall_reason='stale_queue_expiry'`, không tiêu ngân sách retry của khách — C1
- [ ] **QUE-06**: 136 job `queued` tồn đọng được dọn trước lần Agent kết nối kế tiếp — C1; `queued_at` từ 2026-08-27 tới 2026-09-03, sau khi booth đã ngừng hoạt động
- [ ] **QUE-07**: Ingestion chỉ nạp đăng ký thuộc phạm vi sự kiện đang phát — C1 bước 2; hiện VIEW chọn mọi ticket `valid`+`completed` của toàn bộ `ets_web`, không có điều kiện sự kiện
- [ ] **QUE-08**: `/health` cảnh báo khi độ sâu hàng chờ vượt ngưỡng — C1/H6
- [ ] **QUE-09**: `getNextQueuedJob()` có tiebreaker `rowid ASC`, biến hành vi đúng-trên-thực-tế thành cam kết tường minh — L2

## Booth control

- [ ] **BTH-03**: NAK của dslrBooth được phân loại ba nhóm (tạm thời / vĩnh viễn / không rõ); lỗi cấu hình vĩnh viễn requeue **không** tiêu retry của khách và sinh một cảnh báo — M10; đo được: `Incorrect password` ×2, `Cannot GET /api/start` ×1, `ECONNREFUSED` ×1, tất cả đều đang đốt budget khách
- [ ] **BTH-04**: Ngân sách chống booth-busy (`nak_count`) tồn tại qua restart — M2; hiện in-memory nên restart lặp làm job quay vòng vô hạn
- [ ] **BTH-05**: Một phiên đã `start` mà không có ai đứng được huỷ bằng `/api/cancel` thay vì chờ `SESSION_TIMEOUT_MS` 300 giây — phụ thuộc MEA-01
- [ ] **BTH-06**: Booth được khoá bằng `/api/lockscreen/show` khi không có sự kiện hoặc không có khách, để người lạ không bấm start sinh upload mồ côi — phụ thuộc MEA-04; phải quyết định trạng thái mặc định khi Agent mất kết nối (fail-open hay fail-closed)

## CMS operator console

- [ ] **CMS-06**: Operator xem được danh sách hàng chờ kèm `queued_at` và tuổi từng job (chỉ đọc, không phá ranh giới D-01 "CMS không ghi vào queue") — M8; hiện CMS chỉ đọc `getQueueLength()`, một con số, và con số đó đang là 136 mà không có cảnh báo nào
- [ ] **CMS-07**: Operator huỷ được job trong hàng chờ qua một cửa có xác nhận gõ tay, cùng khuôn `deleteEventPhotos` — C1; hôm nay cách duy nhất là `sqlite3 UPDATE` trên production giữa sự kiện
- [ ] **CMS-08**: Operator gửi lại được một notification đã `failed` từ CMS — H3; OPS-RUNBOOK §8 hiện chỉ có đường `UPDATE` tay

## Ingestion

- [ ] **ING-04**: `/on-register` không còn mặc định `mode:'standard'`; `mode` được validate theo đúng bốn giá trị dslrBooth cho phép (`print|gif|boomerang|video`) — L6

## Guest notification

- [x] **NOT-03**: Cửa sổ retry gửi ảnh đủ dài để chịu một outage receiver vài phút, **giữ nguyên** bất biến không-gửi-hai-lần ở predicate SQL — H3; hiện ~3 giây, 6 khách đã mất ảnh với `lastError='fetch failed'`
- [x] **NOT-04**: Sweep gửi thông báo có `LIMIT`; một receiver treo không chặn ảnh của khách vừa chụp — M6
- [x] **NOT-05**: Alert hệ thống đi qua kênh riêng, không dùng chung `NOTIFY_WEBHOOK_URL` với ảnh khách — audit §6.2; đã là accepted risk ở OPS-RUNBOOK §10

## Observability

- [x] **OBS-01**: `/health` cảnh báo khi một job `completed` không có `notification_record` hoặc không có `event_photo` sau X phút — H9; đo được: 42 `completed` / 22 có `event_photo` / 9 có notification / **3 delivered**
- [x] **OBS-02**: `/health` cảnh báo khi `pending_print` ở `resolved` mà `photo_url IS NULL` — C4/H9; hiện 12/49 dòng, 1 trong số đó `approved_by='printing'`
- [x] **OBS-03**: `photoDelivery: 'disabled'` là một `warning`, không phải một trường thông tin — H9; hệ quả của trạng thái đó là **không khách nào nhận được ảnh**, và không bề mặt nào khác nói ra điều đó
- [x] **OBS-04**: `/health` biết lần poll DB thành công gần nhất và cảnh báo khi ingestion đã chết — H6; hiện `mysql2` lỗi là poller tắt vĩnh viễn mà `/health` vẫn `ok`
- [ ] **OBS-05**: Nếu vendor đổi hành vi retake (một job tới `processing_start` lần thứ hai mà `attempt_no` vẫn 1) thì có một `error` và một số đếm vào `/health`, không im lặng — REFERENCE §7.2

## Agent transport

- [ ] **AGT-06**: `event_id` của Agent là duy nhất qua các lần restart — H5 = gap `P12-EVENT-ID-RESTART`. Mã **đã sửa** ở 18-05: `crypto.randomUUID()` mint đúng một lần (`dslrbooth-agent/src/agent.ts:251`), 6 test xanh, cổng nguồn assert đúng một lời gọi. Còn `[ ]` vì `crypto.randomUUID` dưới target `pkg node18-win-x64` vẫn `[ASSUMED]` — chờ UAT **A-11** trên booth
- [x] **AGT-07**: Một event chỉ được `event_ack` sau khi đã áp dụng thành công — gap `P12-EVENT-APPLY-ACK`. **Đã commit** ở `37efbab` (`git merge-base --is-ancestor 37efbab HEAD` thành công; 3 file, +61/−9); xác minh lại ở 18-02 theo D-02: `agentServer.ts:191` áp dụng → `:198` `markAgentEventSeen` → `:201` `event_ack`, 4 test của `agent-event-replay.test.ts` xanh, mutation `MUT-AGT07` đỏ đúng chiều. (Dòng cũ ghi "bản sửa đã có trong working tree, cần commit" — sai, đính chính 2026-10-09.)
- [x] **AGT-08**: Một `session_start` cục bộ xảy ra cùng millisecond với lúc nhận lệnh vẫn huỷ được vòng retry readiness — gap `P12-LOCAL-START-EQUALITY`
- [x] **AGT-09**: Một event replay cũ hơn `booth_state.updated_at` không tác động lên khách đang chụp — M1; kẹp theo **tuổi event**, không theo jobId (vì D-06 đúng khi không tin jobId)
- [x] **AGT-10**: `sendCommand()` báo thất bại khi socket không thực sự nhận lệnh — M5
- [ ] **AGT-11**: Agent chỉ gửi những loại trigger mà server thật sự xử lý; danh sách do **server đẩy xuống** qua `config`, không hardcode trong Agent — M11. Mã **đã sửa** ở 18-04 xuyên hai repo: một nguồn chân lý sáu loại, `LiveConfig.assignDerived` fail-open (`liveConfig.ts:256`), cổng chống lệch assert size = 6 **trước**. Còn `[ ]` vì tiêu chí 3 đòi một **lượt chụp thật** — chờ UAT **A-10**
- [ ] **AGT-12**: Trigger server của Agent chỉ nghe trên loopback — M12. Checkpoint quyết định của 18-06 chọn `branch-a-loopback`, nên **không** tách cổng: một dòng `app.listen(config.port, '127.0.0.1', …)` (`dslrbooth-agent/src/triggers/server.ts:101`) đóng cả `/dslrbooth-event` và `/display-state` với LAN. 3 test `trigger-bind.test.ts` hỏi OS và assert `ECONNREFUSED` có đối chứng `0.0.0.0`. Còn `[ ]` vì test chứng minh **bind**, không chứng minh **topology** — chờ UAT **A-12**

## Docs and runbook

- [ ] **DOC-01**: Claim phiên bản `/api/cancel` được sửa đúng ở `07-EVIDENCE` và `11-RESEARCH-OPERATOR` (repo ghi v8.3.0, release notes liệt kê v8.2.0), giải quyết bằng số đo của MEA-01. **Đính chính 2026-10-11:** vế "release notes liệt kê v8.2.0" là sai — trang release notes của hãng (https://dslrbooth.com/releases/lumabooth_windows/, đọc 2026-10-11) ghi `/api/cancel` ở v8.3.0 (2026-08-10), nên repo và hãng khớp nhau và không còn xung đột nào để giải. Nửa ngoài-booth (rút lại xung đột bịa, trích hãng kèm ngày, giữ chỗ cho phiên bản chạy thật) đã làm ở `19-02-PLAN.md`; nửa trên booth — phiên bản chạy thật, một số đo MEA-01 chưa ai thực hiện — còn **hoãn**: marker hoãn MEA-01 nằm ở các chỗ giữ chỗ và được điền lại theo hàng UAT `A-14` / `19-05-PLAN.md`. Vì vậy ô này còn `[ ]`.
- [x] **DOC-02**: Bảng retention `OPS-RUNBOOK` §2 có một hàng cho mỗi bảng trong **tám** bảng tăng trưởng mà mã tạo ra — `registration`, `webhook_replay`, `processed_id`, `queue_job`, `notification_record`, `agent_event_replay`, `pending_print`, `event_photo` (đối chiếu với các câu `CREATE TABLE IF NOT EXISTS` trong `mirror-request/src/state/localStore.ts`) — M3; hiện thiếu bốn hàng, gồm `notification_record`. `agent_event_replay` được mô tả là bị purge (cửa sổ 48 giờ do `REPLAY_RETENTION_MS` đặt, `mirror-request/src/agent/agentServer.ts`; chạy một lần lúc khởi tạo rồi mỗi giờ theo `REPLAY_PURGE_INTERVAL_MS`), không phải tăng vô hạn. **Đính chính 2026-10-11:** bản trước của dòng này đếm thiếu bảng và gọi sai một bảng đã bị purge là tăng không giới hạn; tập bảng được lấy từ mã chứ không từ danh sách viết tay.
- [ ] **DOC-03**: Runbook ghi rõ mô hình attempt **chỉ hoạt động khi nút Retake BẬT**, rằng hành vi đó **không được vendor tài liệu hoá**, và phiên bản dslrBooth được pin — REFERENCE §7.2/§7.3. Nửa còn hoãn: dòng pin phiên bản là marker hoãn MEA-01 cho đến khi MEA-01 đo được; việc điền lại theo hàng UAT `A-14` và `19-05-PLAN.md`, nên ô này chỉ được tick sau plan đó.
- [x] **DOC-04**: Runbook ghi **ba** chuỗi lỗi `/api/start` có trong tài liệu vendor (`not on the start screen`, `not an enabled booth mode`, `The booth is locked`) cộng **bốn** chuỗi đo được ở production (`not on the start screen` ×30 — trùng tài liệu; `Incorrect password` ×2, `Cannot GET /api/start` ×1, `ECONNREFUSED` ×1 — không có trong tài liệu), và cách đọc từng chuỗi — REFERENCE §1.2
- [x] **DOC-05**: `npm start` của `web-slide` không chạy được bằng tay: in cảnh báo và `exit 1` — L3

## Live-booth validation

- [ ] **VAL-01**: Năm kịch bản retake của Phase 11 chạy trên booth thật với auto-print TẮT và một khách thứ hai thật đang chờ; kết quả được ghi lại — treo từ `11-VALIDATION.md`
- [ ] **VAL-02**: UAT bước 8 — một lượt chụp thật từ đăng ký tới khi khách nhận ảnh — treo từ DEPLOYMENT §11 mục 2
- [ ] **VAL-03**: UAT bước 9 và 10 — đóng Agent về tray, reboot máy booth, relay tự lên — treo từ DEPLOYMENT §11 mục 3

## v1.1 Out of Scope

| Hạng mục | Lý do |
|---|---|
| Redesign kiến trúc nền tảng | audit §8: điểm nghẽn là máy ảnh (~60 khách/giờ) còn phần mềm đo 59,1 đăng ký/giây ở FULL với ingestion nguyên tử — thừa ~3.500 lần (đo 2026-10-05, 14-06). Toàn bộ Critical/High sửa được mà không đổi kiến trúc |
| Multi-booth chung một hàng chờ | Ngưỡng duy nhất phá kiến trúc. Target Architecture đã viết ở audit §8.9; chỉ làm khi có yêu cầu thật |
| High Availability active-active | Sự kiện vài giờ, luôn có người tại chỗ; RTO ~2 phút với 0 mất mát là đủ. Làm HA phải phá mô hình một-writer |
| SQLite → Postgres | 180 KB hôm nay, +20 MB/năm |
| Xoá mã Phase 11 (retake) | Quyết định tắt nút Retake là quyết định thương mại chưa chốt |
| Đổi nhà cung cấp sharing | v1.1 chỉ giảm phụ thuộc bằng PHO-03, không rời fotoshare.co |
| Bảng user / truy vết operator nào duyệt | `approved_by='operator'` chưa ghi operator nào — improvement, không phải redesign; chưa cần với một tài khoản |
| L1 keyset cursor `(registered_at, id)` | Đã có detector (`total != distinct_registered_at`), residual = 0. Chỉ làm khi detector báo |
| L5 SSRF theo DNS | `isFetchableShareUrl()` chỉ chặn địa chỉ literal và tự nói ra điều đó; bề mặt hẹp, URL từ Agent đã xác thực |

## v1.1 Traceability

| Requirement | Phase | Status |
|---|---|---|
| MEA-01..06, OPS-01..03 | 13 | Pending |
| OPS-04, STO-02..07 | 14 | Pending |
| PHO-01..06 | 15 | Pending |
| QUE-05..09, BTH-03..06, ING-04 | 16 | Pending |
| NOT-03..05, CMS-08, OBS-01..03 | 17 | Pending |
| AGT-06..12, OBS-04 | 18 | Pending |
| DOC-01..05 | 19 | Pending |
| VAL-01..03, OBS-05 | 20 | Pending |
| CMS-06..07 | 16 | Pending |

**Coverage v1.1:** 58 requirement, mapped 58, unmapped 0 ✓

**Phụ thuộc giữa phase:** 13 → {15, 16, 19}; tất cả → 20. Chặn mềm: 13 → 18 chỉ cho AGT-12 (loopback hay tách cổng đọc MEA-06); AGT-06..11 và OBS-04 không chờ 13.

---
*v1.1 requirements defined: 2026-10-02 từ audit kiến trúc cùng ngày*
