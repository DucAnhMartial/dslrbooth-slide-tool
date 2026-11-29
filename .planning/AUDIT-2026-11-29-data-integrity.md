# Audit toàn vẹn dữ liệu khách — 2026-11-29

Câu hỏi: **"Không khách nào được mất dữ liệu, và nếu mất thì phải biết là đã mất."**

Giả thuyết của Anh cần kiểm: *"kiến trúc không có hàng đợi bền nên dữ liệu có thể mất mà không ai biết."*

Phạm vi và phương pháp như báo cáo kiến trúc cùng ngày
(`.planning/AUDIT-2026-11-29-architecture.md`): đọc mã ở HEAD `e67f727`, đọc trạng thái host, mở
read-only bản backup mới nhất (`~/mirror-request-backups/extension-service.2026-11-29T15-45-02-822Z.sqlite`).
Không chạy test, không sửa mã. Mọi nhận định có `file:dòng`.

Quy ước: **"Phát hiện được (kéo)"** = có trong `/health`/log/CMS nhưng chỉ khi có người mở ra;
**"Phát hiện được (đẩy)"** = có cảnh báo tự gửi đi; **"Im lặng"** = không chỗ nào ghi lại là đã mất.
Hôm nay chỉ có **một** đường đẩy: `ViewHealthProbe` → `ALERT_WEBHOOK_URL`
(`mirror-request/src/ops/viewHealthProbe.ts:155-162`). Không cron nào gọi `/health` (crontab chỉ
có backup).

---

## Kết luận về giả thuyết: **đúng một phần**

- **Vế "không có hàng đợi bền" — sai.** Dữ liệu khách nằm trong hai kho bền, và cả hai đều có
  ngữ nghĩa đúng:
  - SQLite WAL `synchronous = FULL` (`mirror-request/src/state/localStore.ts:663-664`); đăng ký +
    `processed_id` + `queue_job` vào trong **một** transaction (`localStore.ts:1173-1183`);
    notification có lease tự hồi (`localStore.ts:2019-2026`).
  - Outbox JSONL của Agent, ghi **trước** khi gửi (`dslrbooth-agent/src/agent.ts:261-262`), chỉ xoá
    khi server `event_ack` **sau** commit (`mirror-request/src/agent/agentServer.ts:206-208`), dedupe
    UUID ở server cùng transaction với handler (`agentServer.ts:184-208`).
  Thay bằng một công nghệ hàng đợi khác không đóng được lỗ nào ở dưới — các lỗ không nằm giữa hai kho này.
- **Vế "mất mà không ai biết" — đúng ở bốn chỗ cụ thể**, đều ở **mép** hệ thống chứ không ở giữa:
  1. Mép nguồn: con trỏ `registered_at > ?` bỏ qua vĩnh viễn những dòng hiện ra muộn với
     `registered_at` cũ hơn con trỏ (`dbPoller.ts:160,209`). Im lặng.
  2. Mép booth: trigger dslrBooth tới lúc Agent không chạy, hoặc `appendFileSync` của outbox ném
     → event không bao giờ tồn tại (`dslrbooth-agent/src/triggers/server.ts:68-82,93-96`). Im lặng ở server.
  3. **Quy thuộc ảnh**: ảnh không mất mà **về nhầm khách** (§3). Không có kho nào sai — sai là
     khoá `jobId` gắn lên event. Im lặng.
  4. Tầng phát hiện: `/health` thấy rất nhiều thứ nhưng chỉ kéo, và cửa sổ đối chiếu là 24 h
     (`config.ts:354`). Không ai mở `/health` trong 24 h là cảnh báo tự biến mất.

---

## 1. Bảng từng chặng

| # | Chặng | Nơi lưu bền | Đảm bảo giao | Điểm có thể mất | Mất có bị phát hiện? | Bằng chứng |
|---|---|---|---|---|---|---|
| 1a | `ets_web` → VIEW → `DBPoller` | Chỉ ở nguồn; con trỏ ở `db_poll_cursor` | At-least-once + dedupe `processed_id` = exactly-once cho dòng **đọc được** | (i) Dòng hiện ra muộn với `registered_at` < con trỏ (vé chuyển `valid` / đơn chuyển `completed` sau khi check-in; VIEW lọc `t.status='valid' AND o.status='completed'`) | **Im lặng** | `dbPoller.ts:160`, `06-registrations-view.sql:33,44` |
| | | | | (ii) Hai dòng cùng `registered_at` nằm vắt qua ranh giới `LIMIT 50` — dòng sau bị `>` bỏ | Đẩy: probe so `COUNT(*)` vs `COUNT(DISTINCT registered_at)` toàn VIEW và gửi alert | `viewHealthProbe.ts:145-162` |
| | | | | (iii) Dòng thiếu `id`/`name` bị bỏ, con trỏ vẫn đi qua | Log `warn` (kéo) | `dbPoller.ts:176-179,209` |
| | | | | (iv) VIEW đổi sang `DATETIME` (mysql2 trả `Date`) → bind SQLite ném mỗi nhịp, con trỏ kẹt | Kéo: `/health` báo poller lỗi liên tiếp | `dbPoller.ts:213-217`, `healthRoute.ts:412-428` |
| | | | | (v) MySQL sập | Không mất (con trỏ đứng yên); kéo + đẩy (probe) | `dbPoller.ts:213-217` |
| 1b | `POST /on-register` | `registration`/`queue_job` | Exactly-once theo `id`; **gộp theo email/phone** trong 5 phút | Vé thứ hai cùng email người mua bị coi là trùng, khách 2 không vào hàng | Log `info` (kéo) | `mirrorReceiver.ts:52-61`, `localStore.ts:1088-1096` |
| 1c | Ghi registration/job | SQLite FULL | Nguyên tử | Crash giữa ingest và `setCursor`: đọc lại, `isProcessed` bỏ qua — không mất | — | `dbPoller.ts:180-209` |
| 2 | Job → `start_session` qua WS → Agent | Job ở SQLite; **lệnh không bền** (RAM + buffer socket) | At-most-once cho lệnh; job được giữ bằng `busyTimer` | Lệnh vào buffer rồi socket chết; Agent crash giữa lệnh | Không mất khách: `busyTimer` 300 s → requeue; ghi lỗi muộn → requeue miễn phí. Nhưng crash Agent giữa lệnh **tính retry của khách**; hết 3 lượt là `failed` | `queueService.ts:1455-1494,1496-1520,418-435`, `agentServer.ts:293-308` |
| | | | | Khách `failed` (hết retry, `booth_busy_timeout`) | **Kéo yếu**: `/health` chỉ in số đếm theo trạng thái, không cảnh báo; CMS không có trang hàng chờ | `healthRoute.ts:200`, không route `/cms/queue` |
| 3a | dslrBooth trigger → Agent | Không có (HTTP GET loopback) | At-most-once | Agent tắt/crash/đang khởi động; trigger server trả lỗi | **Im lặng** ở server; hậu quả hiện ra muộn là `no_photo`/timeout | `triggers/server.ts:68-82,113` |
| 3b | Agent → outbox | `event-outbox.jsonl` trong `userData/logs` | Ghi trước khi gửi | `appendFileSync` **không fsync** → mất điện booth mất vài event cuối; `append` ném (đĩa đầy/khoá file) → event không ghi, không gửi, middleware lỗi vẫn trả 200 | Im lặng ở server; Agent log `error` | `outbox.ts:34-36`, `agent.ts:261-262`, `triggers/server.ts:93-96` |
| | | | | Event chưa ack quá 24 h bị xoá | Agent log `warn` (kéo, trên máy booth) | `outbox.ts:13,46-57` |
| | | | | Loại trigger không nằm trong `forwardedEventTypes` | Cố ý; test chống trôi | `agent.ts:226-230`, `test/agent-event-types-contract.test.ts` |
| 3c | Outbox → server → `event_ack` | `agent_event_replay` (48 h) | At-least-once + dedupe = exactly-once cho **ghi DB** | Handler ném → không ack → Agent chỉ phát lại **khi nối lại** | Log `error` (kéo) | `agentServer.ts:209-212`, `agent.ts:188-191` |
| | | | | Side effect ngoài DB (timer, broadcast) không rollback | — | `agentServer.ts:202-205` |
| 4a | `file_upload` → `pending_print.photo_url` | SQLite | Ghi đè-được trong `awaiting`/`expired`/`resolved AND photo_url IS NULL` | Không có slot (`processing_start` chưa thấy) → bỏ; URL ngoài allow-list → bỏ; `file_upload` không `jobId` khi booth đang buộc job → bỏ không log riêng | Log `warn` cho hai cái đầu; cái thứ ba chỉ có dòng info chung | `queueService.ts:1593-1626,1255-1259` |
| | | | | **Về nhầm khách** (§3) | **Im lặng** | `queueService.ts:1643-1665`, `localStore.ts:2192-2199` |
| 4b | Chốt job (3 cửa) | SQLite, **4 statement rời** ở cửa grace/operator | — | Crash giữa `completeJob` và `enqueueNotification` | Kéo: "completed job(s) have no notification record" trong cửa sổ 5 phút–24 h | `queueService.ts:829-845`, `healthRoute.ts:314-319`, `config.ts:347,354` |
| 4c | og:image → bytes → `PHOTO_STORE_DIR` | File `${jobId}.${ext}`, temp + rename; **không backup** | Thử lại 30 s/lần trong 2 h | Quá 2 h còn lỗi → giữ URL nhà cung cấp; mất đĩa → mất bytes | Kéo một phần: "completed job(s) have no event photo" chỉ kiểm có dòng, không kiểm có file | `photoAssetStore.ts:222-232`, `config.ts:302-305`, `healthRoute.ts:320-325` |
| | | | | Không có sự kiện active → không ghi `event_photo` (ảnh vẫn gửi khách) | Log `warn` | `queueService.ts:1776-1797` |
| 5 | `notification_record` → webhook | SQLite, lease `sending` | At-least-once; receiver phải dedupe theo `jobId` | `NOTIFY_WEBHOOK_URL` rỗng → không tạo dòng nào | Kéo: `/health` cảnh báo | `notificationService.ts:65-70`, `healthRoute.ts:239` |
| | | | | 7 lần trong ~5 phút rồi `failed` | Kéo: `/health` đếm `failed` (không cửa sổ); CMS gửi lại | `notificationService.ts:148-164`, `healthRoute.ts:225`, `localStore.ts:2058-2065` |
| | | | | Crash sau 200 của receiver, trước `delivered` → gửi lại | Trùng, không mất | `notificationService.ts:137-145` |
| 6 | Backup / retention / SQLite / đĩa | `VACUUM INTO` 15 phút, giữ 48, verify + restore drill | — | Cùng đĩa (log `BACKUP_SAME_DEVICE`); lịch sử 12 h; ảnh và upload không backup | Kéo: log cron | `scripts/backupDatabase.ts:206-280`, `config.ts:20`, `logs/db-backup.log` |
| | | | | Retention xoá registration cũ **kể cả job còn `queued`** | Dry-run cho thấy số; chạy tay | `OPS-RUNBOOK.md:174-179` |
| | | | | Đĩa đầy: `SQLITE_FULL` trong `tick()` (không try/catch, chạy trong `setInterval`) → process chết; PM2 bỏ cuộc sau 10 lần | **Im lặng** nếu không ai nhìn PM2 | `queueService.ts:1371-1410`, `ecosystem.config.js:103-105`, `agentServer.ts:286-288` |
| 7 | Trang khách, màn hình phòng | Đọc trực tiếp SQLite mỗi request/nhịp | — | Không mất; nhưng hiện dữ liệu **đã quy thuộc sai** nếu 4a sai | — | `status/statusRoute.ts`, `display/displayServer.ts:152-214` |

---

## 2. Kịch bản mất im lặng, xếp theo khả năng × tác động

| Hạng | Kịch bản | Khả năng | Tác động | Vì sao im lặng |
|---|---|---|---|---|
| S1 | **Ảnh về nhầm khách** (X1/X2 ở §3) | Trung bình — 12/49 slot production là `resolved` không ảnh (backup 15:45, `pending_print`), đúng trạng thái mở cửa giao muộn | Rất cao: ảnh chân dung người lạ gửi tự động qua webhook | Job "nhận nhầm" là `completed` có ảnh, mọi đối chiếu đều xanh |
| S2 | **Không ai đọc `/health`** — mọi cảnh báo kéo (notification `failed`, completed không notification, slot không ảnh, poller lỗi) | Cao | Cao: biến mọi lỗi "phát hiện được" thành im lặng; sau 24 h cửa sổ đối chiếu trôi qua (`config.ts:354`) | Không cron/uptime nào |
| S3 | **Dòng nguồn hiện ra muộn** dưới con trỏ (1a-i) | Thấp-trung bình, tuỳ quy trình bán vé (thanh toán/duyệt vé sau check-in) | Cao: khách check-in rồi không bao giờ vào hàng | Không bảng nào so VIEW với `processed_id` |
| S4 | **Agent không chạy khi dslrBooth bắn trigger** (3a) | Trung bình (Electron đóng, máy booth khởi động lại giữa giờ) | Trung bình: khách đang chụp thành `no_photo`/timeout; walk-up mất hẳn | Server chỉ thấy hậu quả, không thấy nguyên nhân |
| S5 | **Đĩa đầy → crash loop → PM2 bỏ cuộc** (6) | Thấp (49% đĩa dùng hôm nay), tăng vì `logs/db-backup.log` không xoay (2,2 MB) và ảnh local | Cao: cả service chết | Không giám sát ngoài |
| S6 | **Khách `failed` vì lỗi cấu hình dslrBooth** (sai mật khẩu, app tắt) — mỗi khách đốt 3 lượt rồi `failed` | Trung bình | Trung bình-cao: cả hàng chờ có thể bị "fail" dần | `/health` không cảnh báo job `failed`; regex NAK chỉ miễn 3 câu (`queueService.ts:885`) |
| S7 | `/on-register` gộp hai vé cùng email (1b) | Chỉ khi đường webhook còn bên gửi | Cao cho khách bị gộp | Log `info` |
| S8 | Outbox không fsync, booth mất điện (3b) | Thấp | Thấp-trung bình | — |

---

## 3. Trộn lẫn dữ liệu giữa các khách

Khoá quy thuộc của mỗi mảnh dữ liệu:

| Dữ liệu | Khoá | Ai đặt khoá | Bằng chứng |
|---|---|---|---|
| Danh tính khách | `ticket_code` = `registration.id` = `queue_job.id` | VIEW | `06-registrations-view.sql:15`, `localStore.ts:1120` |
| `session_start` | `jobId` của frame, rơi về `booth_state.current_job_id` | Agent `activeJobId` | `queueService.ts:1214`, `agent.ts:257` |
| `processing_start`/`printing` | **luôn** `current_job_id` của server; frame lệch thì bỏ | Server | `queueService.ts:726-819` |
| `file_upload` | **`jobId` của frame**, không so booth, không so composite | Agent `activeJobId` | `queueService.ts:1255-1256,1587-1667` |
| Ảnh gửi khách | `pending_print.photo_url` (ghi đè được) | `file_upload` | `localStore.ts:2192-2199` |
| Ảnh trên tường | `event_photo` (bản ghi đầu thắng) + file `${jobId}.${ext}` | lúc chốt | `localStore.ts:2432-2445`, `photoAssetStore.ts:224` |
| Payload webhook | `notification_record.photoUrl` + tên đọc lại lúc gửi | lúc gửi | `notificationService.ts:110-136` |

`activeJobId` của Agent được đặt khi nhận `start_session` (`commands.ts:141`) và **chỉ** bị xoá
khi lệnh thất bại (`:116,:123,:173`) — không xoá khi `session_end` (`agent.ts:215-217` chỉ đổi màn hình).
Đây là gốc của mọi kịch bản dưới.

| # | Kịch bản | Khả năng | Phát hiện sau đó | Guard hiện có | Sửa nhỏ nhất | Trạng thái |
|---|---|---|---|---|---|---|
| X1 | A `no_photo` (grace hết, slot `resolved`, ảnh NULL — `queueService.ts:846`) → walk-up bấm thẳng trên dslrBooth → mọi event của người lạ mang `jobId=A` → `file_upload(A)` khớp `resolved AND photo_url IS NULL` → `promoteNoPhotoToCompleted(A)` → **A nhận ảnh người lạ; tường ghi tên A** (`:1652-1665`) | Trung bình | Một dòng `warn` "arrived Ns after…" | `session_start(A)` bị bỏ vì A terminal (`:645-647`) — bỏ nhưng không ghi nhớ | Nhánh terminal của `sessionAcked()` khi booth không buộc job: niêm phong slot A (đặt `approved_by='sealed'`), predicate `setPendingPrintPhotoUrl` thêm `AND approved_by IS NOT 'sealed'` | **Mở** |
| X2 | A `no_photo` → B dispatch (`activeJobId=B`) → upload muộn của A mang `jobId=B` → ghi vào slot `awaiting` của B → B chốt trước khi upload của B về → **B nhận ảnh A**, upload thật của B bị từ chối (`:1643-1650`), A mãi `no_photo` | Trung bình (C4′ 10-02) | Kéo một phần: `/health` thấy A (slot resolved không ảnh, `healthRoute.ts:327-333`), không thấy B nhận nhầm | `printing` khớp stem (`:798-803`); `file_upload` thì không | PHO-01 thu hẹp: nếu payload có path `\Prints\` (`extractCompositePath`, `:678-711`) thì bắt buộc `compositeStem` khớp slot, lệch thì từ chối + `warn` | **Mở** |
| X3 | Retake: upload attempt 1 về sau `processing_start` attempt 2 → vào slot; `printing` attempt 2 chốt trước upload 2 → khách nhận ảnh **đã loại** của chính mình | Thấp-trung bình | Không | — | Cùng sửa X2 | Mở (cùng khách) |
| X4 | Trang `/status/:jobId` | — | — | Tên theo `jobId` của URL; 404 đồng dạng; rate-limit chỉ tính miss (`e67f727`) | — | Không trộn |
| X5 | TV: `guestName` lúc BUSY là **khách kế tiếp** (`displayServer.ts:159`) | — | — | Có chủ đích | — | Không trộn |
| X6 | Đổi sự kiện active giữa phiên → ảnh ghi vào sự kiện mới (`queueService.ts:1776`) | Thấp | Thấy trên CMS | — | Ghi runbook | Mở, nhỏ |
| X7 | VIEW không phạm vi sự kiện → khách sự kiện khác vào hàng, gọi tên trên TV phòng này; 136 job tháng 10 còn `queued` | Cao nếu `ets_web` có nhiều sự kiện | Không | — | QUE-05/QUE-06 + cổng theo `active_event` | Mở (C1) |
| X8 | `/on-register` gộp hai vé cùng email → khách 2 được trả `jobId` của khách 1 | Tuỳ deployment | Log `info` | — | Chỉ dedupe theo `id` | Mở |
| X9 | Agent thứ hai cùng token → hai booth một `booth_state` | Thấp hôm nay | Log "replaced" | — | Chặn displace khi heartbeat còn tươi (`agentServer.ts:159-164`) | Mở |
| X10 | Replay outbox rơi vào job khác | — | — | so `jobId` cho `session_start`/`processing_start`/`printing`; kẹp tuổi `session_end` (`:1130-1142`) | — | **Đóng** (trừ `file_upload` = X2) |
| X11 | Late ack/NAK của dispatch cũ thả booth khách mới | — | — | `4ab464b` (`queueService.ts:863-871`) | — | **Đóng** |
| X12 | Requeue + dispatch lại cùng `jobId` | — | — | Slot `pending_print` khoá theo `jobId`, nên upload muộn của lượt trước về đúng khách | — | Không trộn khách khác |
| X13 | Walk-in trùng nhau | — | — | khoá `walk-in-` + sha1(URL) 8 hex (`queueService.ts:1709-1730`) | — | Va chạm không đáng kể |
| X14 | Gửi lại từ CMS | — | — | chỉ `failed → retrying`, không đổi URL, không mở `delivered` (`localStore.ts:2058-2065`) | — | Không trộn |

---

## 4. Thay đổi nhỏ nhất để đóng lỗ hoặc ít nhất làm cho lỗ lộ ra

Không cái nào cần hàng đợi mới. Kho hiện có đủ; thiếu là **khoá quy thuộc**, **đối chiếu** và **đẩy cảnh báo**.

| ID | Đóng lỗ | Thay đổi | Mức | Công | File |
|---|---|---|---|---|---|
| D1 | S1/X1 | Niêm phong cửa giao muộn khi thấy `session_start` mang `jobId` terminal lúc booth trống (một UPDATE + một điều kiện predicate + test đỏ) | Cao | S | `queueService.ts:643-647`, `localStore.ts:2192-2199` |
| D2 | S1/X2/X3 | Khớp `compositeStem` cho `file_upload` khi payload có path; đo MEA-02 để biết tỉ lệ không-path | Cao | S-M | `queueService.ts:1587-1667` |
| D3 | S2 | Cron 5 phút đọc `/health`, khác `ok` thì POST `ALERT_WEBHOOK_URL`. Không đổi mã | Cao | S | crontab |
| D4 | S3, 1a-ii | Đọc chồng một cửa sổ: `WHERE registered_at > (cursor − 10 phút)`; `isProcessed` đã dedupe (`dbPoller.ts:180`). Bắt cả dòng muộn trong 10 phút lẫn dòng cùng mốc ở ranh giới. Cộng một truy vấn đối chiếu hằng ngày: `id` trong VIEW 24 h qua mà không có trong `processed_id` → log `error` | Cao | S | `dbPoller.ts:160` |
| D5 | S5 | `process.on('uncaughtException')` → log + `shutdown(1)`; `max_restarts` lớn + `exp_backoff_restart_delay`; xoay `logs/db-backup.log` | Trung | S | `index.ts:112-113`, `ecosystem.config.js` |
| D6 | S6 | Thêm cảnh báo `/health` khi có job `failed` trong cửa sổ đối chiếu; xếp `ECONNREFUSED`/`Incorrect password` vào nhóm NAK không tính retry | Trung | S | `healthRoute.ts`, `queueService.ts:885` |
| D7 | 4b | Bọc cửa grace/operator của `finalizePendingPrint` trong `store.inTransaction` như event đã làm | Trung | S | `queueService.ts:821-857,1530-1546` |
| D8 | S7/X8 | Xoá nhánh dedupe email/phone của `/on-register` | Trung | S | `localStore.ts:1088-1096` |
| D9 | 6 | Backup sang đĩa/host khác, thêm bản ngày giữ 14 ngày, rsync `PHOTO_STORE_DIR` | Trung | S | crontab, `BACKUP_DEST_DIR` |
| D10 | 3a/3b | Server ghi `/health` cảnh báo khi phiên có `session_start` mà 10 phút sau không có `processing_start` (dấu hiệu trigger rơi); Agent `fsync` sau `append` (một `openSync`/`fsyncSync` như `compact()` đã làm) | Thấp | S | `outbox.ts:34-36` |
| D11 | 3c | Agent phát lại `pending()` định kỳ (ví dụ mỗi 60 s) chứ không chỉ khi nối lại | Thấp | S | `agent.ts:188-191` |

Thứ tự đề xuất: D3 (một dòng cron, biến mọi cảnh báo kéo thành đẩy) → D1 → D2 → D4 → còn lại.

---

## Chưa kiểm tra

- Không chạy test; không chạy service (không có tiến trình nghe `:3002` lúc audit) nên không gọi `/health` thật.
- Không đọc `.env` (hook chặn) — không biết `NOTIFY_WEBHOOK_URL`, `ALERT_WEBHOOK_URL`, `NODE_ENV`
  thật, và `/on-register` còn bên gửi hay không (quyết định X8 có thật hay không).
- Chưa đo trên booth: dslrBooth có thử lại trigger khi Agent không nghe không (S4 giả định là không);
  `file_upload` có `param1` không (MEA-02); thời gian upload thật so với grace 20 s.
- Không kiểm quy trình bán vé của `ets_web` (vé/đơn có thể đổi sang `valid`/`completed` sau khi
  check-in không) — quyết định khả năng của S3.
- Không đọc `scripts/retention.ts` từng dòng (dựa vào runbook §retention và `retentionQueries.ts`).
- Không đọc `display/imageUrlResolver.ts`, `photos/photoUrlPolicy.ts` chi tiết; không kiểm file ảnh
  trong `PHOTO_STORE_DIR` thật.
- Số liệu production lấy từ bản backup 15:45 của một DB sửa lần cuối 2026-10-04 (service không chạy từ đó).
