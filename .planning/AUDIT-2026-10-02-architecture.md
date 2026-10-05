# Audit kiến trúc hệ thống Photobooth — 2026-10-02

Phạm vi: `mirror-request/` (Extension Service), `dslrbooth-agent/` (relay),
`web-slide/` (đã khai tử), schema SQLite production, VIEW MySQL,
`ecosystem.config.js`, `DEPLOYMENT.md`, `docs/OPS-RUNBOOK.md`, `.planning/`.

Mọi nhận định dưới đây đều có bằng chứng từ mã nguồn, từ file cấu hình, từ
quyền file thật, hoặc từ truy vấn chạy trên **bản copy của database
production** (`mirror-request/data/extension-service.sqlite`,
`integrity_check = ok`, 225 registration / 220 queue_job / 23 event_photo).
Không có nhận định nào suy từ "best practice".

---

## 0. Hình dạng kiến trúc, ngắn gọn

```
ets_web (MySQL, của người khác)
   │  VIEW photobooth.registrations — SQL SECURITY DEFINER, 6 cột, SELECT-only
   ▼
DBPoller  3s/nhịp · LIMIT 50 · con trỏ registered_at (so sánh chuỗi lexical)
   │
   ├─► SQLite (13 bảng từ 2026-10-05; 14 sau khi deploy 14-05) ─ queue FIFO ─► WS /agent ─► Agent ─► dslrBooth Local API
   │                                      ▲   │
   │                          event (outbox) ─┘
   ▼
WS /display (250ms, diff-serialize) · GET /status/:jobId · /cms · NOTIFY_WEBHOOK_URL
```

Một process Node. Một file SQLite. Một booth (`booth_state` có `CHECK (id = 1)`).
Một kết nối Agent (`agentConn` đơn, kết nối mới displace kết nối cũ). Toàn bộ
quyết định nghiệp vụ ở server; Agent 2.900 dòng và không giữ trạng thái nghiệp vụ nào.

> **Tài liệu đi kèm:** `REFERENCE-dslrbooth-lumabooth-2026-10-02.md` — đối chiếu
> toàn bộ Local API (7 endpoint, code dùng 1) và 10 loại trigger (code dùng 6)
> của dslrBooth/LumaBooth với mã nguồn. **Nó sửa C4 của file này** và thêm
> C4′/H10/M10/M11/M12/L6.

> **Bổ sung sau phản hồi:** §7 audit riêng **chuỗi dữ liệu ảnh của khách** —
> 9 chặng, chỉ 1 chặng có retry, không chặng nào được đối chiếu. Mục H7 ở dưới
> chỉ nói về chỗ lưu bytes và là một góc nhìn quá hẹp; **C4/H8/H9/M9 ở §7 là
> phần thực chất** về mất ảnh.

**Đánh giá tổng:** kiến trúc này **phù hợp với bài toán** và chất lượng thực
thi ở tầng logic nghiệp vụ cao hơn mức trung bình rõ rệt — idempotency nằm
trong predicate SQL, mọi giá trị thời gian có sàn dẫn xuất, mọi quyết định khó
đều có bằng chứng đo thật kèm theo. Vấn đề nghiêm trọng còn lại **không nằm ở
thiết kế logic**, mà nằm ở ba chỗ: (a) ranh giới ingestion không có khái niệm
"sự kiện", (b) tầng vận hành/độ bền (khởi động lại, backup, fsync, quyền file),
(c) một vài gap đã được chính dự án phát hiện nhưng chưa đóng.

---

## 1. CRITICAL

### C1 — Hàng chờ không có phạm vi sự kiện và không có hạn dùng: 136 job `queued` đang nằm chờ dispatch vào một booth trống

**Hiện trạng.** `photobooth.registrations` chọn **mọi** ticket của **toàn bộ**
`ets_web`, không có bất kỳ điều kiện nào về sự kiện. DBPoller chạy 3 giây/nhịp
không điều kiện (không có cờ bật/tắt — OPS-RUNBOOK §10 nói rõ). `registration`
và `queue_job` **không có cột `event_id`**; "sự kiện đang phát" chỉ là một con
trỏ toàn cục trong `active_event` và chỉ ảnh hưởng tới hiển thị/lịch sử ảnh.
Job ở trạng thái `queued` **không bao giờ hết hạn**.

**Bằng chứng.**
- `mirror-request/src/ops/registrationsViewSql.ts` — `REGISTRATIONS_INNER_SELECT`:
  `WHERE t.status = 'valid' AND o.status = 'completed'`. Không có điều kiện sự kiện.
- `src/state/localStore.ts` — `CREATE TABLE queue_job (...)` và
  `CREATE TABLE registration (...)`: không có `event_id`.
- `src/cms/cmsEventRoutes.ts:35` — "Note what is absent: **no queue MUTATION**,
  no booth-state method, no registration method." Tức CMS **không có cách nào**
  dọn hàng chờ.
- DB production: `SELECT status, COUNT(*) FROM queue_job GROUP BY status` →
  `completed 42 · failed 30 · no_photo 12 · queued 136`.
- `SELECT MIN(queued_at), MAX(queued_at) FROM queue_job WHERE status='queued'` →
  `2026-08-27T15:45:13Z` … `2026-09-03T09:16:11Z`, trong khi
  `booth_state.updated_at = 2026-08-21T11:18:18.772Z`. Nghĩa là 136 job này
  được nạp **sau khi booth ngừng hoạt động**, hoàn toàn do bán vé bình thường.
- `db_poll_cursor.registrations.last_value = '2026-09-03 09:16:10.714643'` —
  poller đã chạy tới ngày đó.

**Rủi ro.** Lần kế tiếp Agent kết nối, `tick()` sẽ dispatch lần lượt 136 job
vào một buồng không có ai đứng. Mỗi job: announcement 7s → `start_session` →
dslrBooth chụp thật (đếm ngược và bắn shutter bất kể có người hay không) →
không ai bấm gì → `busyTimer` `SESSION_TIMEOUT_MS = 300_000` → `handleStall()`
→ requeue với retry, 3 lượt → `failed`. Khoảng **15 phút cho mỗi job ≈ 34 giờ
booth bị chặn**, và khách thật xếp hàng phía sau không bao giờ tới lượt.

Nhánh xấu hơn: nếu dslrBooth tự quay về màn hình start sau khi hết thời gian ở
sharing screen, nó bắn `session_end` → `sessionEnded()` mở grace (20s) →
`finalizePendingPrint(jobId,'grace')` → có `photo_url` trong slot (do
`file_upload` đã ghi) → `completeJob()` + `recordPhotoHistory()` +
`sendNotification()`. Khi đó **136 người mua vé thật sẽ nhận email kèm ảnh một
buồng trống**, và những ảnh đó lên tường sự kiện.

**Mức độ: Critical.** **Phạm vi:** toàn hệ thống — booth, hàng chờ, màn hình
phòng, lịch sử ảnh, thông báo cho khách, uy tín với khách hàng.

**Failure scenario.** Đây chính xác là cái DEPLOYMENT.md §9 mục 5 và
OPS-RUNBOOK §10 "Standing operator action required" đã cảnh báo — cho **một**
job (`3X818VEJ`, đã phải `UPDATE` tay thành `failed`). Cơ chế sinh ra một job
đó vẫn còn nguyên và từ đó tới nay đã sinh thêm 136 job nữa. Tài liệu xử lý nó
như một việc thủ công một lần, không như một lỗi hệ thống.

**Đề xuất (theo thứ tự nên làm).**
1. **TTL cho job `queued`** — rẻ nhất, đóng được thiệt hại ngay: một sweep cạnh
   `sweepNoPhotoJobs()` đóng mọi job `queued` có `queued_at < now - STALE_QUEUE_MS`
   thành `failed` với `stall_reason = 'stale_queue_expiry'`. Phải nằm **ngoài**
   `handleStall()`/`requeueWithRetry()` để không tiêu ngân sách retry của khách,
   đúng kỷ luật mà `closeJobNoPhoto()` đã theo.
2. **Phạm vi sự kiện cho ingestion** — lời giải đúng về gốc: thêm điều kiện
   sự kiện/loại vé vào VIEW, hoặc chặn `enqueueJob()` khi `active_event` rỗng.
3. **Cảnh báo `queued > N` trong `/health`** (xem H6).
4. **Một cửa CMS để huỷ hàng chờ**, cùng khuôn xác nhận-gõ-tay mà
   `deleteEventPhotos` đã dùng.

**Trade-off.**
- (1) thêm một đường ghi terminal mới vào `queue_job`; chọn `STALE_QUEUE_MS`
  quá nhỏ là giết khách thật đang chờ lâu. Đề nghị 6 giờ — lớn hơn mọi phiên
  thật (đo 30-60 giây) vài trăm lần, nhỏ hơn khoảng cách giữa hai sự kiện.
- (2) phá hợp đồng "VIEW đúng 6 cột" (`REGISTRATIONS_VIEW_COLUMNS`) và cần sửa
  DDL trên MySQL — tức cần lại cửa sổ cutover như Phase 6. Đắt, nhưng đây là
  chỗ duy nhất sửa được tận gốc.
- (4) phá ranh giới D-01 "CMS không bao giờ ghi vào queue". Ranh giới đó có lý,
  nhưng cái giá đang trả là người vận hành phải chạy `sqlite3 UPDATE` trên
  production giữa sự kiện — rủi ro cao hơn hẳn một nút có xác nhận.

---

### C2 — Service không tự khởi động lại sau reboot, và PM2 bỏ cuộc sau 10 lần restart

**Hiện trạng.** `pm2 startup systemd` chưa bao giờ chạy. `ecosystem.config.js`
đặt `max_restarts: 10` — sau 10 lần crash, PM2 không thử nữa.

**Bằng chứng.**
- `pm2 list` trên host này trả về **bảng rỗng**, trong khi `PM2 God Daemon`
  (pid 647718) đã chạy từ Sep 30. Tức process `mirror-service` không có trong
  danh sách và không được PM2 giữ.
- `mirror-request/data/extension-service.sqlite-wal` còn sót **4.1 MB** (so với
  DB 155 KB), mtime `2026-09-03 09:17` → lần đóng cuối không sạch.
- `DEPLOYMENT.md` §11 mục 1: "**`pm2 startup systemd` chưa chạy** (cần sudo).
  Máy chủ reboot là service không tự lên."
- `ecosystem.config.js`: `max_restarts: 10`, `restart_delay: 2000`.

**Rủi ro.** Toàn bộ nghiệp vụ dừng mà không có tín hiệu nào: không nạp đăng ký,
không dispatch, màn hình phòng mất feed, không gửi ảnh — trong khi `ets_web`
vẫn bán vé và khách vẫn quét QR. Kết hợp với C1, mỗi giờ service chết là thêm
job tích vào hàng chờ.

**Mức độ: Critical.** **Phạm vi:** toàn hệ thống.

**Failure scenario.** Đã xảy ra. Đây là **trạng thái hiện tại của host**, không
phải giả thuyết.

**Đề xuất.** `pm2 startup systemd` + `pm2 save`; thay `max_restarts: 10` bằng
giá trị cao hơn (ví dụ 50) kèm `exp_backoff_restart_delay`; thêm một cron
loopback gọi `curl localhost:3002/health` — `healthRoute.ts` đã cố ý cho
loopback qua allow-list đúng để làm việc này.

**Trade-off.** Bỏ hẳn `max_restarts` nghĩa là một lỗi `.env` sẽ crash-loop mãi
thay vì dừng và lộ ra; vì vậy nên **tăng chứ không bỏ**, và dùng `/health` làm
tín hiệu phát hiện chứ không dùng "PM2 đã bỏ cuộc" làm tín hiệu.

---

### C3 — Không có backup tự động: toàn bộ state nằm trên một file, một đĩa, một máy

**Hiện trạng.** `data/extension-service.sqlite` là nguồn sự thật duy nhất cho
registration, hàng chờ, booth state, `pending_print`, cấu hình sự kiện, lịch sử
ảnh, notification và cấu hình Agent. Không có job backup, không có bản sao ngoài
máy, không có RPO/RTO nào được định nghĩa.

**Bằng chứng.**
- `ls -la mirror-request/data/backups/` → 10 file do người tạo tay, đặt tên theo
  phase (`extension-service.pre-phase11.sqlite`,
  `...20260812T070319Z.pre-inprogress-cleanup.bak`, …), **mới nhất 2026-08-21**,
  nằm **cùng đĩa cùng thư mục** với DB gốc.
- `grep -rniE "backup|cron|litestream|rsync"` trên toàn repo: không có script,
  không có cron, không có unit timer nào.
- `ROADMAP.md:103` — mitigation cho "SQLite corruption on crash" được ghi là
  "Write-ahead log; **backup before migrations**", tức backup chỉ trước migration.
- `OPS-RUNBOOK.md` §2 — "This service does **not** delete data automatically…
  There is no built-in retention job, TTL, or cleanup tooling."

**Rủi ro.** Mất file = mất toàn bộ lịch sử ảnh sự kiện, cấu hình sự kiện, và
liên kết job↔khách (thứ duy nhất dùng để trả lời khiếu nại "tôi không nhận được
ảnh"). Nạp lại từ `ets_web` chỉ lấy lại được registration — **không** lấy lại
được ảnh, không lấy lại được cấu hình, không lấy lại được ai đã được gửi ảnh.

**Mức độ: Critical** (data durability). **Phạm vi:** toàn bộ dữ liệu nghiệp vụ.

**Failure scenario.** Đĩa lỗi hoặc file bị xoá giữa sự kiện → khách đang xếp
hàng biến mất khỏi hệ thống, tường ảnh trắng, và không có điểm hồi phục nào gần
hơn 2026-08-21.

**Đề xuất.** `sqlite3 <db> ".backup '<dest>'"` (hoặc `VACUUM INTO`) theo cron
5-15 phút trong giờ sự kiện, ghi ra **đĩa hoặc host khác**, giữ N bản luân
phiên. Phải dùng `.backup`/`VACUUM INTO` chứ không `cp`: `cp` một DB WAL đang mở
cho ra bản copy không nhất quán.

**Trade-off.** Thêm một tiến trình ngoài phải vận hành và theo dõi. Chi phí mỗi
lần backup là đọc toàn DB — hiện 180 KB, không đáng kể, nên không cần
Litestream/WAL-shipping ở quy mô này; nếu DB lớn lên (xem M3/retention) thì xem
lại.

---

## 2. HIGH

### H1 — `synchronous = NORMAL` trong WAL: commit không fsync, mất giao dịch khi mất điện

**Hiện trạng.** `localStore.ts` chỉ đặt `journal_mode = WAL` và không đặt
`synchronous`. Build SQLite của `better-sqlite3` compile với
`SQLITE_DEFAULT_WAL_SYNCHRONOUS=1`, nên **mọi** database WAL mở bằng thư viện
này chạy ở `synchronous = NORMAL` chứ không phải FULL.

**Bằng chứng.**
- `src/state/localStore.ts:287` — `this.db.pragma('journal_mode = WAL');` và
  không có dòng `synchronous` nào trong cả file (`grep` xác nhận).
- Đo trên DB production: `PRAGMA synchronous` → `1`; `wal_autocheckpoint` → `1000`.
- `node_modules/better-sqlite3/deps/defines.gypi:16` →
  `'SQLITE_DEFAULT_WAL_SYNCHRONOUS=1'`.
- Kiểm chứng: file mới chưa WAL → `synchronous = 2`; cùng file sau khi mở lại ở
  chế độ WAL → `synchronous = 1`. Tức nguyên nhân là build flag, không phải code.

**Rủi ro.** WAL + NORMAL an toàn trước **process crash** (`pm2 restart`, OOM) —
đó là điều mọi comment trong `localStore.ts` nói đúng. Nhưng **không** an toàn
trước mất điện/kernel panic: giao dịch đã commit mà WAL chưa fsync sẽ mất. Cụ
thể là registration vừa nạp, `pending_print` vừa mở, `event_photo` vừa ghi,
`notification_record` vừa enqueue. Header của bảng `pending_print` khẳng định
"It is durable, unlike the in-memory Set it replaces, because a restart
mid-session is a documented event" — đúng cho restart, **không** đúng cho mất
điện. Venue sự kiện là đúng loại nơi mất điện là chuyện thật.

**Mức độ: High.** **Phạm vi:** mọi bảng.

**Đề xuất.** Thêm `this.db.pragma('synchronous = FULL');` ngay sau dòng WAL.
Khối lượng ghi thực tế rất thấp (vài giao dịch mỗi phiên chụp), nên chi phí
fsync gần như không đo được ở quy mô này.

**Trade-off.** Mỗi commit tốn một fsync. Có một nguồn ghi tần số cao cần để ý:
`tick()` chạy 250ms và `sweepPendingPrints()` mở một transaction mỗi nhịp (xem
M6b). Nếu không muốn FULL thì **phải** ghi rõ trong OPS-RUNBOOK rằng độ bền chỉ
tới mức process-crash — để không ai dựa vào một bảo đảm không tồn tại.

---

### H2 — Nạp đăng ký không nguyên tử: crash giữa `markProcessed` và `enqueueJob` làm mất khách vĩnh viễn

**Hiện trạng.** Cả hai đường nạp đều thực hiện 3-4 câu lệnh rời rạc, không
transaction:
- `dbPoller.ts`: `upsertRegistration()` → `markProcessed()` → `enqueueJob()`
- `mirrorReceiver.ts`: `upsertRegistration()` → `saveRawPayload()` →
  `markProcessed()` → `enqueueJob()`

**Bằng chứng.** `grep -n "db.transaction" src/state/localStore.ts` → chỉ 3 chỗ
dùng transaction trong cả store (`markPendingPrintFinalized`,
`expirePendingPrints`, `activateEvent`). Không có chỗ nào cho đường ingestion.

**Rủi ro.** Chết giữa `markProcessed()` và `enqueueJob()` → `processed_id` đã
có id, `queue_job` chưa có dòng. Vòng poll sau: `this.store.isProcessed(row.id)`
→ `true` → `continue`. Khách **mất khỏi hệ thống, im lặng, không log**. Con trỏ
chưa advance cũng không cứu được, vì chính `processed_id` là cái loại nó ra.

**Mức độ: High** (data integrity — lost update, im lặng).

**Failure scenario.** `pm2 restart` / OOM / mất điện đúng lúc đang nạp một batch
`LIMIT 50` → tới 50 khách mất, không ai biết.

**Đề xuất.** Một method `LocalStore.ingestRegistration()` bọc cả ba lệnh trong
`this.db.transaction(...)`, dùng bởi cả poller và webhook. Nếu chưa muốn
transaction thì ít nhất đảo thứ tự: `enqueueJob()` **trước** `markProcessed()`
— thừa một job còn dễ chữa hơn mất một khách.

**Trade-off.** Gần như không có: cùng process, cùng DB, transaction của
better-sqlite3 là đồng bộ. Cần chú ý `enqueueJob()` hiện có một `logger.info` và
hai query đọc (`getQueuePosition`, `getQueueLength`) ở bên trong — nên đẩy phần
log ra ngoài transaction để nó không kéo dài giữ write-lock.

---

### H3 — Ngân sách retry gửi ảnh cho khách chỉ khoảng 3 giây; 6 khách đã mất ảnh thật

**Hiện trạng.** `NOTIFY_MAX_RETRIES = 2`, `NOTIFY_RETRY_BASE_DELAY_MS = 1000`;
`attemptDelivery()` đặt `dueAt = Date.now() + baseDelayMs * 2 ** (nextAttempt - 1)`.
Nghĩa là: lần 1 ngay, lần 2 sau 1 giây, lần 3 sau 2 giây, rồi `failed` **vĩnh
viễn**. Tổng cửa sổ chịu lỗi của một khách là **~3 giây**.

**Bằng chứng.** DB production, 6 dòng `notification_record` ở trạng thái
`failed` với `attempts = 3`, `lastError = 'fetch failed'`:
`71NPPP54`, `2HXGXV7B`, `E001MR0D` (2026-08-13) và `JHTX6378`, `4BKK501K`,
`9ZB3QK9G` — ba cái cuối trong **khoảng 2 phút** ngày 2026-08-14
(`02:39:10`, `02:40:22`, `02:41:46`). Đối chiếu: 5 dòng `delivered` đều có
`attempts = 1`. Tức: hoặc đi ngay lần đầu, hoặc mất luôn.

**Rủi ro.** Receiver nhấp nháy 5 giây là mất ảnh của khách đứng ở booth lúc đó.
`failed` là terminal theo thiết kế (`enqueueNotification()`'s
`WHERE status NOT IN ('delivered','failed')`), và OPS-RUNBOOK §8 nói rõ cách
hồi phục duy nhất là `UPDATE` tay. 6 khách đã rơi vào đó.

**Mức độ: High.** **Phạm vi:** mọi khách.

**Đề xuất.** **Giữ nguyên bất biến "không gửi hai lần"** — nó nằm trong
predicate SQL của `claimNotification()`/`enqueueNotification()` và đó là thiết
kế đúng. Chỉ nới **thời gian**: `NOTIFY_MAX_RETRIES = 6` +
`NOTIFY_RETRY_BASE_DELAY_MS = 5000` → 5s/10s/20s/40s/80s/160s ≈ 5 phút tổng;
hoặc giữ 2 retry và nâng base lên 30s. Thêm một cửa "gửi lại" trên CMS thay cho
`sqlite3 UPDATE`.

**Trade-off.** Khách nhận ảnh chậm hơn khi receiver thật sự chết (đổi lại outage
ngắn không còn giết ảnh). Nới retry **không** làm tăng nguy cơ gửi trùng, vì
chốt nằm ở predicate chứ không ở số lần. Một dòng ở trạng thái `retrying` lâu
hơn cũng nghĩa là `/health` báo `degraded` muộn hơn — nên cảnh báo nên dựa trên
`retrying` quá lâu, không chỉ trên `failed > 0`.

---

### H4 — Quyền file: `.env` chứa secret và SQLite chứa PII đều world-readable, kể cả 10 bản backup

**Bằng chứng (`stat -c '%A %n'`).**
```
-rw-rw-r--  mirror-request/.env                       ← DB_PASSWORD, AGENT_WS_TOKEN,
                                                        WEBHOOK_HMAC_SECRET, CMS_PASSWORD_HASH
-rw-r--r--  mirror-request/data/extension-service.sqlite
-rw-r--r--  mirror-request/data/backups/*.sqlite  (3 file)
-rw-r--r--  mirror-request/data/backups/*.bak     (7 file)
-rw-rw-r--  dslrbooth-agent/.env
drwxrwxr-x  mirror-request/data, data/backups, logs
```
`registration.raw_payload` giữ nguyên JSON gốc với email và số điện thoại —
OPS-RUNBOOK §2 tự nói: "treat the database file itself as sensitive (**file
permissions**, backup encryption, access control)". Thực tế quyền file là 644.

**Rủi ro.** Bất kỳ user local nào đọc được: `AGENT_WS_TOKEN` (đủ để giả làm
booth và bơm event — `isValidBearerToken()` là toàn bộ cơ chế xác thực của
`/agent`), `WEBHOOK_HMAC_SECRET` (đủ để giả webhook đăng ký), mật khẩu DB, và
toàn bộ email + điện thoại của 225 khách, nhân 11 bản copy.

**Mức độ: High** (bảo mật + nghĩa vụ dữ liệu cá nhân). **Phạm vi:** mọi khách
từng đăng ký, và tính toàn vẹn của link Agent.

**Đề xuất.** `chmod 600` cho `.env` và `data/*.sqlite*`; `chmod 700` cho
`data/`, `data/backups/`, `logs/`; thêm bước này vào checklist
`DEPLOYMENT.md` §12. Cân nhắc xoá `raw_payload` sau N ngày — nó chỉ phục vụ
debug ingestion.

**Trade-off.** Không có trade-off kỹ thuật (process chạy cùng user nên
`data/uploads` vẫn đọc được). Chi phí duy nhất là phải nhớ đặt lại quyền sau mỗi
lần copy file bằng tay.

---

### H5 — `event_id` của Agent có thể trùng qua các lần restart, làm một event hợp lệ bị tombstone (gap dự án đã tự phát hiện, **chưa sửa**)

**Hiện trạng.** `dslrbooth-agent/src/agent.ts`: `let eventSequence = 0` khởi tạo
trong `createAgent()`, và `event_id: ${timestamp}-${eventSequence++}`. Sau một
lần restart, chuỗi đếm quay về 0.

**Bằng chứng.**
- `src/agent.ts` — `event_id: \`${timestamp}-${eventSequence++}\``.
- `.planning/phases/12-event-resilience/12-VERIFICATION.md` xếp loại
  `P12-EVENT-ID-RESTART` là **blocker**: "A restarted process producing its
  first event in the same millisecond as the prior process's first event
  generates the same durable key."
- `git log` sau `3b23cc9` (12-03) chỉ còn commit `docs(...)` — không có commit
  nào sửa `agent.ts`. `git diff` hiện tại cũng không chạm file này.

**Rủi ro.** `agent_event_replay.event_id` là PRIMARY KEY. Nếu trùng, server
`hasSeenAgentEvent()` → trả `event_ack` → Agent `markAcked()` → event biến mất
khỏi outbox **vĩnh viễn** mà chưa bao giờ được áp dụng. Nếu event đó là
`printing` hoặc `file_upload`: khách mất ảnh và job chốt sai.

**Mức độ: High** (xác suất thấp, tổn thất không hồi phục được).

**Đề xuất.** `crypto.randomUUID()` cho `event_id` — không cần persist gì, không
cần epoch. Kèm test hai lifetime cùng clock như 12-VERIFICATION đã chỉ.

**Trade-off.** id dài hơn trong outbox và log; mất tính sắp-thứ-tự-theo-id,
nhưng frame đã có `timestamp` và outbox đã giữ thứ tự theo file nên không mất gì
thật.

**Ghi nhận tích cực, kèm một rủi ro riêng.** Gap chị em
`P12-EVENT-APPLY-ACK` (ack + mark seen chạy **trước** handler) **đã được sửa**
— `git diff` cho thấy `agentServer.ts` giờ chạy `eventHandler()` trước, mark+ack
sau, có `try/catch`, kèm hai test mới (`leaves an identified event replayable
when application fails`, `does not ack when replay marker persistence fails`).
Nhưng **sửa này đang uncommitted**. Một sửa lỗi mất-dữ-liệu nằm trong working
tree là rủi ro riêng của nó — nên commit ngay.

---

### H6 — Không có tín hiệu nào cho biết ingestion đã chết: `/health` không biết đến DBPoller

**Hiện trạng.** `HealthDeps` chỉ nhận `store`, `agent`, `config`. Không có trạng
thái poller, không có "lần poll thành công gần nhất", không có cảnh báo độ sâu
hàng chờ. Mọi lỗi của poller đều là `logger.warn` rồi thử lại.

**Bằng chứng.**
- `src/ops/healthRoute.ts` — `interface HealthDeps { store, agent, config, … }`;
  `buildHealthReport()` chỉ sinh 4 loại warning: mode ≠ production, thiếu
  `WEBHOOK_HMAC_SECRET`, `notifications.failed > 0`, và booth giữ một job quá
  150 giây. Không có gì về ingestion.
- `src/ingestion/dbPoller.ts` — nhánh `catch` khi `require('mysql2')` lỗi:
  `logger.warn('DB poller: mysql2 not available, skipping…')`, `this.running = false`,
  `return`. Poller **tắt vĩnh viễn**, `/health` vẫn trả `status: 'ok'`.
- `src/ops/viewHealthProbe.ts` — chỉ page khi lỗi là `ER_VIEW_INVALID`/
  `ER_NO_SUCH_USER`; mọi lỗi kết nối chỉ `warn`, **0 alert**. Và alert đi qua
  `NOTIFY_WEBHOOK_URL` — tức nếu khoá đó rỗng thì cũng không có alert
  (`dispatchAlert()` warn rồi return).

**Rủi ro.** MySQL down, grant bị thu, hay `mysql2` thiếu → đăng ký ngừng vào
hàng chờ, mọi màn hình trông bình thường, `/health` nói `ok`. Đây **chính xác**
là thất bại mà header của `healthRoute.ts` nói nó tồn tại để chống: "what made
them dangerous was not severity but silence".

**Mức độ: High** (observability).

**Đề xuất.** Thêm vào `HealthDeps` một `lastPollOkAt` do DBPoller cập nhật, và
cảnh báo khi quá X lần `DB_POLL_INTERVAL_MS`; thêm cảnh báo `queued > N` (ghép
với C1); đếm số vòng poll lỗi liên tiếp; cấp cho alert của `viewHealthProbe`
một kênh riêng thay vì dùng chung `NOTIFY_WEBHOOK_URL` (OPS-RUNBOOK §10 đã ghi
đây là accepted risk — nên nâng lên thành việc phải làm).

**Trade-off.** Rất nhỏ. Một cái bẫy cần tránh: **đừng** suy ra sức khoẻ từ
`db_poll_cursor.updated_at` — con trỏ chỉ advance khi có dòng mới, nên "cursor
cũ" là trạng thái bình thường ngoài giờ sự kiện. Phải là một trường "last poll
ok" riêng.

---

### H7 — Bytes ảnh của khách nằm hoàn toàn ở fotoshare.co; hệ thống chỉ giữ URL

**Hiện trạng.** `event_photo` có `photo_url` (trang share) và `image_url`
(file og:image), không có đường dẫn local nào. Không có bước nào tải bytes về.
Toàn bộ sản phẩm bàn giao cho khách — và toàn bộ tường ảnh sự kiện — là link tới
một dịch vụ bên thứ ba.

**Bằng chứng.**
- `src/state/localStore.ts` — `CREATE TABLE event_photo (jobId, event_id,
  guest_name, photo_url TEXT NOT NULL, image_url TEXT, captured_at)`.
- `src/display/imageUrlResolver.ts` header nói thẳng: "A third party can be slow,
  be down, change its markup, or **stop serving a photo months later**; **D-10
  accepted that cost when it chose to store a reference rather than bytes**."
- `grep` toàn repo: không có đường ghi file ảnh nào ngoài `data/uploads` (chỉ
  dùng cho logo/background/QR của CMS).

**Rủi ro.** fotoshare đổi template → `image_url` không resolve được (đã xảy ra
một lần với kiểu lỗi gần nhất: trang share đặt trong `<img src>` làm tường ảnh
vỡ hết, 2026-08-13). fotoshare hết hạn link hoặc tài khoản dừng → **mọi ảnh
trong lịch sử và mọi link đã gửi cho khách chết cùng lúc**, không có bản sao nào.

**Mức độ: High** (durability — là rủi ro mất dữ liệu lớn nhất còn lại sau C3).
**Phạm vi:** mọi ảnh của mọi sự kiện.

**Đề xuất.** Tại `resolvePhotoImageUrl()` — nơi đã fetch sẵn — tải bytes về
`data/photos/<jobId>.jpg` và serve qua một route dùng lại khuôn
`serveUploadedAsset()` (sniff magic bytes, allow-list 4 kiểu, không
`express.static`). `image_url` ưu tiên bản local, fallback về fotoshare.

**Trade-off.** Đĩa: ~300 KB/ảnh (đã đo trong `imageUrlResolver.ts`) → ~150 MB
cho 500 khách — chấp nhận được, nhưng cần policy xoá theo sự kiện (gắn vào
`deleteEventPhotos` đã có). Thêm một route phải gate và một phụ thuộc vào đĩa
trên đường chụp — nên viết file **sau** khi dòng `event_photo` đã an toàn, đúng
như `recordPhotoHistory()` đang làm với `try/catch` riêng: "History is the
strictly less important of the two; it fails alone."

---

## 3. MEDIUM

### M1 — `sessionEnded()` bỏ qua hoàn toàn jobId của event, nên một event replay cũ có thể chốt sai khách
`queueService.ts:sessionEnded()` chỉ đọc `getBoothCurrentJobId()` và **không**
so với jobId trong event, trong khi `onPrintComposite()` thì có (D-06's
cross-check). Agent replay toàn bộ outbox khi reconnect
(`agent.ts`: `for (const event of outbox.pending()) ws.send(event)`).
Chốt bảo vệ hiện có là `attemptNo === 0` (commit `30301fb`), nên một
`session_end` cũ tới **trước** khi khách mới bấm start thì bị bỏ qua — và trong
thực tế replay xảy ra ngay lúc kết nối nên gần như luôn như vậy. Nhưng nếu
khách mới đã mở attempt 1, `session_end` cũ sẽ `closeBoothAttempt()` + mở grace
→ `finalizePendingPrint` sau `RETAKE_GRACE_MS` **giữa lúc khách đang chụp**.
Đó là đúng lớp lỗi của sự cố 2026-08-21, chỉ khác nguyên nhân. An toàn hiện tại
dựa vào timing, không dựa vào cấu trúc.
**Đề xuất:** kẹp theo **tuổi event** — bỏ qua event có `timestamp` cũ hơn
`booth_state.updated_at`. **Trade-off:** không dùng jobId để kẹp, vì
`session_end` của dslrBooth có payload `{}` và Agent stamp jobId cũ — chính lý
do D-06 không tin jobId. Kẹp theo thời gian là cách duy nhất không mâu thuẫn
với D-06.

### M2 — Ngân sách chống booth-busy nằm trong RAM, reset sau mỗi restart
`busyNakCounts`, `dispatchHoldUntil`, `captureCounts`,
`jobIdMismatchWarnLogged`, `agentOfflineDispatchSkipLogged`, `announcingJobId`
đều in-memory. Cái duy nhất có hệ quả nghiệp vụ là `busyNakCounts`: 8 lần NAK
"not on the start screen" thì `failJob('booth_busy_timeout')`. Restart → đếm lại
từ 0 → booth kẹt + service restart lặp = job quay vòng vô hạn, không bao giờ
`failed`, chặn hàng chờ.
**Đề xuất:** thêm cột `nak_count` trên `queue_job` theo đúng khuôn
`PRAGMA table_info` + `ALTER TABLE ADD COLUMN` mà `migrate()` đã dùng 15 lần.
**Trade-off:** một cột và một ghi mỗi NAK. Đừng dùng lại `retries` — nó cố ý
không bị charge ở đường này (D-01).

### M3 — `agent_event_replay` chỉ được purge lúc khởi động, và không có trong bảng retention
`purgeAgentEventReplay()` chỉ được gọi trong constructor `AgentServer`. Một
tiến trình chạy nhiều tuần thì bảng chỉ lớn lên. Quan trọng hơn: bảng này
**không có trong bảng retention của OPS-RUNBOOK §2** (chỉ liệt kê
`registration`, `webhook_replay`, `processed_id`, `queue_job`) — đó mới là gap
thật, vì nó nghĩa là người vận hành không biết nó tồn tại.
**Đề xuất:** gọi purge định kỳ (mỗi giờ) **và** thêm bảng vào §2.
**Trade-off:** cửa sổ purge phải luôn > `MAX_AGE_MS` của outbox (24h); 48h hiện
tại là đúng — đừng hạ.

### M4 — Compact outbox của Agent không nguyên tử
`dslrbooth-agent/src/outbox.ts:compact()` dùng `fs.writeFileSync(this.filePath, …)`
— truncate rồi ghi. Mất điện giữa hai bước làm mất **toàn bộ** event chưa ack.
Compact chạy mỗi 100 ack, tức khá thường xuyên trong một sự kiện.
**Đề xuất:** ghi `<file>.tmp` rồi `fs.renameSync()` (atomic trên cùng
filesystem). **Trade-off:** không đáng kể.

### M5 — `sendCommand()` báo thành công khi `ws.send()` chỉ mới vào buffer
`agentServer.ts:sendCommand()` trả `true` ngay sau `ws.send(...)`, không
callback, không kiểm `bufferedAmount`. Với TCP half-open, lệnh mất mà server
vẫn `setBoothBusy()` + `startBusyTimer(300s)`. Thiệt hại có trần: heartbeat
watchdog `HEARTBEAT_TIMEOUT_MS = 30_000` sẽ phát hiện và `onAgentDisconnected()`
→ `requeueNoRetry()` (không tiêu retry). Nên trần là ~30 giây, không phải 5 phút
— thiết kế này đã đúng, chỉ chưa chặt.
**Đề xuất:** dùng callback `ws.send(payload, (err) => …)` và coi lỗi như
`sent === false` (đường đã có sẵn, commit `6e63c5e`).
**Trade-off:** `sendCommand` phải thành async hoặc báo lỗi muộn, làm phức tạp
call site đồng bộ của `dispatchJob()`. Phiên bản tối thiểu: log warn khi
`bufferedAmount > 0`.

### M6 — Notification sweep tuần tự: head-of-line blocking
`sweep()` lặp `await this.attemptDelivery(row)` **tuần tự** với
`NOTIFY_FETCH_TIMEOUT_MS = 10_000`. 20 dòng due + receiver treo = 200 giây cho
một vòng, trong đó ảnh của khách vừa chụp xếp sau hàng. `getDueNotifications()`
không có `LIMIT`.
**Đề xuất:** thêm `LIMIT` (5-10) vào `getDueNotifications()` — thay đổi nhỏ
nhất và đủ, vì sweep chạy lại mỗi 3 giây.
**Trade-off:** chạy song song cũng an toàn (chốt vẫn là predicate của
`claimNotification()`), nhưng làm khó lập luận hơn — `LIMIT` đổi ít hơn.

### M6b — `tick()` mở một write transaction 4 lần/giây suốt đời tiến trình
`sweepPendingPrints()` → `expirePendingPrints()` bọc `SELECT` + `UPDATE` trong
`db.transaction`, và `tick()` chạy `setInterval(…, 250)`. `UPDATE` khớp 0 dòng
nên không ghi page, nhưng vẫn là một giao dịch mỗi 250ms, vô điều kiện. Hiện
không đo được tác động (DB 180 KB), nhưng nó là chi phí cố định sẽ tương tác
với H1 nếu đổi sang `synchronous = FULL`.
**Đề xuất:** chỉ chạy sweep khi có dòng `awaiting` (một `SELECT COUNT` rẻ, hoặc
giữ một cờ in-memory được set bởi `openOrOverwritePendingPrint`), hoặc giảm tần
số của riêng sweep xuống 1-2 giây — `PENDING_PRINT_EXPIRY_MS` là 600 giây nên độ
chính xác 250ms không có giá trị nào.
**Trade-off:** một cờ in-memory là trạng thái thứ hai phải đúng; `SELECT COUNT`
có index sẵn thì an toàn hơn. Đừng dời `sweepPendingPrints()` ra khỏi vị trí đầu
`tick()` — comment ở đó giải thích vị trí đó là load-bearing.

### M7 — Không enforce referential integrity giữa `queue_job` và `registration`
Schema không khai `FOREIGN KEY` nào (dù `PRAGMA foreign_keys` = ON theo mặc
định của better-sqlite3). `getJobRegistration()` trả `undefined` khi thiếu →
`attemptDelivery()` ghi `failed: 'registration not found'`. Thực tế hai id
giống nhau nên ít xảy ra — nhưng OPS-RUNBOOK §2 nói chính người vận hành phải tự
xoá dòng cũ bằng tay, và xoá `registration` mà không xoá `queue_job` sẽ làm job
mồ côi và notification `failed` vĩnh viễn.
**Đề xuất:** viết script retention xoá **theo cặp**, đừng thêm FK.
**Trade-off:** `ALTER TABLE` của SQLite không thêm được FK — phải recreate
table, mà D-14 cấm tuyệt đối ("no DROP, no table recreate, no data touched").
Nên lời giải đúng ở đây là script + tài liệu, không phải schema.

### M8 — Người vận hành không có màn hình nào xem được hàng chờ
Đã ghi trong `DEPLOYMENT.md` §11 ở mức "ưu tiên thấp". **Với C1 thì nó không còn
là ưu tiên thấp**: không thấy được 136 job thì không ai biết mình đang ngồi
trên đó. CMS hiện chỉ đọc `getQueueLength()` — một con số, và con số đó đang là
136 mà không có cảnh báo nào.
**Đề xuất:** một trang CMS chỉ-đọc liệt kê `queued` kèm `queued_at` và tuổi.
Chỉ-đọc nên không phá ranh giới D-01.

---

## 4. LOW

- **L1 — Mất dòng ở biên batch khi `registered_at` trùng.** Đã được tài liệu
  hoá đầy đủ (OPS-RUNBOOK §10 "The tie detector") **và có detector thật**
  (`total != distinct_registered_at` trong `viewHealthProbe`), residual hiện là
  0 nhờ D-01 chọn `event_manager_attendance.created_at`. Giữ nguyên là đúng.
  Chỉ chuyển sang keyset `(registered_at, id) > (?, ?)` **khi** detector báo.
  Trade-off: đổi format cursor và kéo theo `seedRegistrationsCursor` — không
  đáng làm trước khi có bằng chứng.
- **L2 — Thiếu tiebreaker `rowid ASC` trong `getNextQueuedJob()`.** Đã ghi, đã
  đo ổn định qua 200 lần đọc. Thêm vào là biến hành-vi-đúng-thực-tế thành cam
  kết tường minh; rủi ro bằng 0. Nên làm vì rẻ.
- **L3 — `web-slide` còn source trong repo** với `app.use(express.static(__dirname))`
  và `uploads/`. README nói rõ "If this app is still running somewhere, that is
  the bug"; không chạy trên host này. Giữ làm tham chiếu layout là quyết định
  hợp lý (D-08). Chỉ nên đổi `package.json` `"start"` thành một lệnh in cảnh báo
  và `exit 1`, để không ai `npm start` được bằng tay.
- **L4 — Session CMS in-memory, không có inactivity timeout.** Quyết định có lý
  (D-14) và đã bound size (`MAX_SESSIONS = 100`, eviction oldest-first).
  Không đổi.
- **L5 — SSRF chỉ chặn theo địa chỉ literal.** `isFetchableShareUrl()` tự nói:
  "a public hostname whose DNS answer is a private address still passes".
  Bề mặt hẹp (URL đến từ Agent đã xác thực), và đã được ghi thật. Để nguyên.

---

### L7 — `ViewHealthProbe` không tự tắt khi `DB_USER` rỗng, khác với `DBPoller`

**Hiện trạng.** `DBPoller.start()` có guard tường minh — `mirror-request/src/ingestion/dbPoller.ts:38-41`:

```js
if (!this.dbConfig.user) {
  logger.warn('DB poller skipped: DB_USER not configured');
  return;
}
```

`ViewHealthProbe.start()` đọc cùng `DB_USER` nhưng **không có guard tương đương** — `mirror-request/src/ops/viewHealthProbe.ts:88-97` đi thẳng tới `mysql.createPool({ ... user: this.dbConfig.user ... })`. `index.ts` khởi động cả hai cạnh nhau trong cùng callback của `app.listen`.

**Bằng chứng.** Phát hiện 2026-10-04 khi dựng instance tách biệt cho phép đo STO-07 (plan 14-03) với `DB_USER` rỗng: poller ghi "skipped" đúng thiết kế, probe vẫn mở kết nối tới `DB_HOST` thật và nhận `ER_ACCESS_DENIED_ERROR`. Đã đọc lại cả hai file để xác nhận bất đối xứng nằm ở mã, không ở cấu hình.

**Rủi ro.** Một instance được dựng có chủ đích *không* nói chuyện với DB nguồn vẫn mở kết nối tới nó. Production đặt `DB_USER` mặc định `extension_service_ro` nên đường này không bật ở đó; nó bật ở mọi instance test, dev, hoặc instance quan sát.

**Mức độ nghiêm trọng.** Low. Không mất dữ liệu, không ghi vào `ets_web` (probe chỉ `SELECT`, hard rule 2 vẫn giữ), không lộ secret. Điều bị phá là một bảo đảm vận hành: "để `DB_USER` rỗng là tắt mọi đường tới DB nguồn" chỉ đúng với một nửa hệ thống.

**Phạm vi ảnh hưởng.** Mọi lần khởi động service với `DB_USER` rỗng.

**Failure scenario.** Một người dựng instance trên bản copy để điều tra sự cố, cố ý để `DB_USER` rỗng để chắc chắn không chạm production, và probe vẫn gửi kết nối thất bại tới DB nguồn mỗi chu kỳ. Nếu DB nguồn khoá tài khoản theo số lần thất bại thì việc điều tra làm hỏng chính thứ đang được điều tra.

**Đề xuất cải thiện.** Thêm vào `ViewHealthProbe.start()` đúng guard mà `DBPoller.start()` đã có, trước `createPool`, cùng mức log `warn`.

**Trade-off.** Gần như không có: ba dòng, cùng khuôn với mã ngay cạnh. Giá phải trả là `/health` báo probe "disabled" thay vì "error" ở các instance đó — mà đó là sự thật đúng hơn.


## 5. CAP và các trade-off phân tán — hiện đặt ở đâu, có đúng không

| Biên | Lựa chọn hiện tại | Đánh giá |
|---|---|---|
| **Trong lòng service** | **C** tuyệt đối: một process, một writer, một file SQLite, một booth (`CHECK (id = 1)`), một kết nối Agent | **Đúng, không nên đổi.** Bài toán là một buồng chụp vật lý — không có chỗ nào cần quorum hay replica. Giá phải trả là **A**: service là SPOF cứng và **không thể scale ngang** (state ở file, timer ở RAM, session ở `Map`, rate-limit ở `Map`). Nếu có booth thứ hai, đây là chỗ phải thiết kế lại thật, không phải thêm instance. |
| **Server ↔ Agent** (qua NAT/WAN) | **AP** + at-least-once + idempotent apply (outbox JSONL, `event_id`, `agent_event_replay`, `event_ack`) | **Đúng.** Booth phải chụp tiếp khi mạng đứt, server hoà giải sau. `startReleaseGraceTimer()` còn hoãn chốt khi Agent offline (`ef09206`) — đúng, vì chốt sớm trong lúc mù là ghi một kết cục sai và **bền**. Còn hai lỗ: H5 (id trùng) và M1 (replay cũ). |
| **Server ↔ `ets_web`** | **AP** cho ingestion: poll, cursor, VIEW hỏng không chặn khởi động (D-09) | **Đúng** — biến outage ingestion thành outage toàn phần là tệ hơn. Giá phải trả là C1 (không có phạm vi) và L1 (biên batch). |
| **Server → webhook ảnh khách** | Thực tế là **at-most-once**: `failed` là terminal, không auto-retry | **Đây là chỗ duy nhất trade-off bị đặt lệch.** Ưu tiên "không gửi hai lần" là đúng; nhưng cửa sổ 3 giây (H3) làm mất luôn phần "rồi cũng sẽ gửi". Sửa bằng cách nới thời gian, **không** nới bất biến. |
| **Server → màn hình phòng** | **AP**: poll 250ms + diff-serialize, client nhận snapshot đầy đủ khi connect | **Đúng và đã đo**: CPU phẳng theo số màn hình vì snapshot dựng và `JSON.stringify` một lần mỗi nhịp (DEPLOYMENT §9: 30 màn hình, CPU 34.7%). |
| **Bytes ảnh** | Chỉ giữ **reference**, bytes ở fotoshare.co (D-10) | **Quyết định có ý thức, nhưng hệ quả vượt mức đã tính** — xem H7. Đây là rủi ro durability lớn nhất còn lại sau C3. |

**SPOF, liệt kê thẳng:** Extension Service (1 process, không HA, không tự start
— C2) · file SQLite (1 đĩa, không backup tự động — C3) · MySQL `ets_web` (của
người khác, không ai bên đó biết VIEW này tồn tại — OPS-RUNBOOK gọi đây là
"the single largest standing risk") · 1 booth PC · fotoshare.co (H7) ·
`NOTIFY_WEBHOOK_URL` dùng chung cho cả ảnh khách và alert hệ thống (H6).

---

## 6. Tổng hợp

### 6.1. Cần xử lý ngay

| # | Việc | Chi phí | Tại sao ngay |
|---|---|---|---|
| 1 | **C1** — TTL cho job `queued` + dọn 136 job hiện có | nửa ngày | Lần Agent kết nối kế tiếp là 34 giờ booth bị chặn, và có nhánh gửi ảnh buồng trống cho 136 khách thật |
| 2 | **C2** — `pm2 startup systemd` + `pm2 save`, nâng `max_restarts` | 15 phút (cần sudo) | Service **đang không chạy** trên host này |
| 3 | **H4** — `chmod 600/700` cho `.env`, DB, backups, logs | 1 phút | Token Agent, HMAC secret và PII của 225 khách đang world-readable, nhân 11 bản |
| 4 | **H1** — thêm `pragma('synchronous = FULL')` | 1 dòng | Mọi bảo đảm "durable" trong code chỉ đúng tới mức process-crash, không tới mất điện |
| 5 | **H5** — commit bản sửa `agentServer.ts` đang uncommitted; đổi `event_id` sang `randomUUID()` | 1 giờ | Một sửa lỗi mất-dữ-liệu nằm trong working tree; blocker còn lại đã được chính dự án phân loại |
| 6 | **C3** — cron `.backup` ra đĩa/host khác | nửa ngày | Điểm hồi phục gần nhất là 2026-08-21, cùng đĩa |
| 7 | **H2** — bọc đường ingestion trong một transaction | 1-2 giờ | Crash giữa hai statement làm mất tới 50 khách, im lặng |
| 8 | **C4′** (REFERENCE §4) — upload đến muộn bị gán cho sai khách → **gửi ảnh người này cho người khác**; cộng cảnh báo `pending_print` `resolved` + `photo_url IS NULL` | 20 phút (cảnh báo) + 1 ngày (gán theo `param1`) | 12/49 dòng đã rơi vào bước 2 của scenario; `file_upload.param1` là mảnh khoá, **cần đo trên booth trước** |
| 9 | **H9** (§7) — reconciliation sweep + `photoDelivery:'disabled'` thành warning | 2-3 giờ | 42 job `completed` / 9 có notification / **3 delivered**; đường mất ảnh phổ biến nhất là đường `/health` mù hoàn toàn |

### 6.2. Nên cải thiện trung hạn

- **H3** — nới cửa sổ retry gửi ảnh lên ~5 phút (giữ nguyên predicate
  idempotency) + một cửa "gửi lại" trên CMS.
- **C4 bước 2** (§7) — cho server tự lấy bytes composite từ đường dẫn nó đọc
  trong `pending_print.composite_path` (qua một `command` mới, Agent vẫn chỉ thi
  hành), để chặng dslrBooth→fotoshare không còn là single point of failure của
  sản phẩm.
- **H8** (§7) — sweep retry `event_photo WHERE image_url IS NULL` (có cửa sổ
  `captured_at` + `LIMIT`).
- **M9** (§7) — parse + allow-list host cho `photoUrl` trước khi bền hoá và gửi.
- **H6** — `lastPollOkAt` và `queued > N` vào `/health`; kênh alert riêng cho
  `viewHealthProbe`, không dùng chung `NOTIFY_WEBHOOK_URL`.
- **H7** — lưu bytes ảnh về local trong `resolvePhotoImageUrl()`, serve qua
  khuôn `serveUploadedAsset()`, gắn xoá vào `deleteEventPhotos`.
- **C1 bước 2** — phạm vi sự kiện ở tầng ingestion (VIEW hoặc `active_event`
  gate). Đây là lời giải gốc; TTL chỉ là băng.
- **M1** — kẹp event theo tuổi (`timestamp` vs `booth_state.updated_at`).
- **M2** — persist `nak_count`.
- **M8** — trang CMS chỉ-đọc xem hàng chờ.
- **M3, M4, M5, M6, M6b, M7, L2, L3** — các việc nhỏ, rẻ, không đụng kiến trúc.
- **Gate chưa đóng (đã biết, không phải phát hiện mới):** 5 kịch bản retake
  trên booth thật (`11-VALIDATION.md`), UAT bước 8/9/10, và
  `P12-LOCAL-START-EQUALITY`. Không nên chạy sự kiện thật trước khi đóng.

### 6.3. Đã thiết kế tốt — **không nên thay đổi**

1. **Ba ranh giới kiến trúc** (không ghi vào `ets_web`; không gọi dslrBooth trực
   tiếp từ server; toàn bộ logic ở server). Bằng chứng: VIEW
   `SQL SECURITY DEFINER` + grant chỉ `SELECT ON photobooth`; Agent chỉ có
   `commands.ts` gọi API và không quyết định gì; Agent 2.900 dòng, không bảng
   trạng thái. Đây là lý do Agent gần như không bao giờ phải cài lại trên từng
   máy booth. **Đừng phá để tiện.**
2. **"Omission-as-guarantee" trong SQL.** `completeJob()` có
   `AND status='in_progress'`; `enqueueNotification()` có
   `WHERE status NOT IN ('delivered','failed')`; `claimNotification()`,
   `setPendingPrintPhotoUrl()`, `markPendingPrintFinalized()` cùng khuôn.
   Idempotency nằm trong predicate, không nằm trong một `if` mà một lần refactor
   có thể xoá. **Đừng chuyển sang flag ở tầng ứng dụng.**
3. **Một cửa chốt duy nhất `finalizePendingPrint()` với ba cửa vào**
   (`printing`/`grace`/`operator`) + `approved_by` được ghi lại, cộng mô hình
   attempt (`attempt_open`/`attempt_no`) **bền** trong `booth_state` nên retake
   đúng qua cả restart. **Đừng thêm trạng thái booth thứ tư.**
4. **Tách "chốt job" và "nhả booth" thành hai mốc riêng** (D-02 → D11-05), dựa
   trên đo thật: composite đến **trước** `session_end` 26 giây ở phiên này và
   **sau** 1 giây ở phiên khác. Mọi thiết kế dựa vào thứ tự event của dslrBooth
   đều sai; thiết kế này không dựa vào.
5. **Sweep theo deadline thay vì handler theo event** cho `no_photo` và
   `pending_print` expiry, vì `session_end` có payload `{}` và không quy được về
   job. `getJobsAwaitingNoPhotoClose()` quy thuộc bằng **cấu trúc của dòng dữ
   liệu**, không bằng payload. **Đừng đưa lại discriminator theo payload.**
6. **Ingestion không bao giờ chặn khởi động** (D-09). Đúng trade-off.
7. **Ranh giới dữ liệu khách trên bề mặt công khai:** `buildSnapshot()` cố ý
   không gọi bất kỳ method trả raw `queue_job` row; `/health` chỉ `COUNT(*)`;
   mọi log là template string vì masker chỉ chạy trên string. Những bảo đảm
   "bằng sự vắng mặt" này rất dễ bị phá bởi một thay đổi vô tình — và đã được
   comment đúng tại chỗ dễ phá.
8. **Upload asset:** sniff magic bytes, mint tên file **từ nội dung**,
   allow-list 4 kiểu, không `express.static`, không SVG, và thứ tự middleware
   (IP gate trước parser) được giải thích và có test đo 4MB. Đúng cách.
   **Đừng thay bằng thư viện mime.**
9. **Clamp mọi giá trị thời gian theo sàn dẫn xuất**
   (`pendingPrintExpiryMs >= 307_000`,
   `noPhotoCloseDelayMs >= pendingPrintExpiry + countdown`,
   `boothReleaseTimeout >= 30_000`) tính từ **giá trị của chính instance** chứ
   không từ module constant. Nghĩa là một `.env` sai **không thể** tạo ra một
   cửa sổ không an toàn. Giữ.
10. **Hai lớp độc lập cho CMS** (IP allow-list mount **trước** router, rồi
    session) với test chứng minh hai lớp từ chối độc lập; `CMS_IP_WHITELIST`
    tách khỏi `DISPLAY_IP_WHITELIST`; `scrypt` với N=2^14 có lý do đo được
    (`maxmem` 32MB) chứ không phải chọn bừa. Giữ.
11. **Tài liệu.** `OPS-RUNBOOK` §6 (vocabulary `stall_reason`), §8 (vocabulary
    notification), §14 (mô hình attempt + ba cửa + cách trả lời khiếu nại), và
    các mục "Accepted risks"/"Known gaps" **nói thật**, kể cả những chỗ bất
    lợi. Cộng `.planning/` với `12-VERIFICATION.md` tự xếp loại blocker cho
    chính mình. Đây là tài sản thật — phần lớn các phát hiện Medium/Low ở trên
    chỉ là xác nhận lại những gì tài liệu đã nói. **Đừng để nó tụt lại sau mã
    nguồn.**

---

## 7. Bổ sung: chuỗi dữ liệu ảnh của khách — một chiều, gần như không retry, không ai đối chiếu

Mục H7 ở trên chỉ nói về **chỗ lưu** bytes. Đó là một phát hiện quá hẹp. Thứ
đáng audit là **cả chuỗi** từ lúc shutter bật tới lúc khách mở được ảnh, vì đó
là sản phẩm duy nhất khách mua. Chuỗi đó có 9 chặng và **chỉ 1 chặng có retry
thật**.

### 7.1. Chuỗi, và retry ở từng chặng

| # | Chặng | Retry? | Bền? | Server kiểm chứng được? |
|---|---|---|---|---|
| 1 | dslrBooth chụp → composite ghi ra `…\Prints\*.jpg` trên đĩa máy booth | — | có (đĩa booth) | **Không.** Chỉ biết **đường dẫn** qua `processing_start`; không có kênh nào lấy file |
| 2 | **dslrBooth → fotoshare.co (upload)** | **Không có** — của vendor, server không thấy | — | **Không** |
| 3 | dslrBooth → Agent (trigger HTTP localhost:3001) | **Không có** | — | Không |
| 4 | Agent → server (`file_upload` qua WS) | **Có** — outbox JSONL + `event_id` + `event_ack` (Phase 12) | có | — |
| 5 | server → `pending_print.photo_url` | — | có (nhưng xem **H1**) | — |
| 6 | **server → fotoshare (resolve `og:image`)** | **Không có** | `image_url` NULL **vĩnh viễn** | — |
| 7 | server → `NOTIFY_WEBHOOK_URL` | 3 lần / **~3 giây** (**H3**) | có | chỉ biết HTTP 2xx |
| 8 | receiver → khách (email/SMS/trang) | **Không có** | — | **Không** |
| 9 | khách mở link → fotoshare serve bytes | — | **không có bản sao nào** (**H7**) | **Không bao giờ** |

Chặng **2** là chặng duy nhất tạo ra ảnh của khách trên Internet, và nó nằm
**hoàn toàn ngoài tầm nhìn** của server. Chặng 4 — chặng duy nhất được làm
đúng về độ bền — là chặng mà dự án đã bỏ cả Phase 12 vào. Phần còn lại của
chuỗi vẫn như cũ.

---

### C4 — ~~Chặng 2 hỏng là mất ảnh vĩnh viễn~~ → **ĐÃ SỬA LẠI, xem C4′**

> **CORRECTION 2026-10-02** (sau khi tra tài liệu Lumasoft — xem
> `REFERENCE-dslrbooth-lumabooth-2026-10-02.md` §3): **phần "mất vĩnh viễn" của
> C4 là SAI.** dslrBooth **có hàng đợi upload bền và tự retry** ("As long as you
> keep the booth app running while there is a connection to the internet, your
> files will continue to upload", `Settings → Sharing Status → Uploads`). Một
> lần mạng chập **không** làm mất ảnh.
>
> Chế độ hỏng thật thì **khác và nghiêm trọng hơn**: `file_upload` bắn ở thời
> điểm **upload hoàn tất** (có thể 30 phút sau khi chụp), và Agent đóng dấu
> `activeJobId` **tại thời điểm đó** — tức upload của khách A bị gán cho khách
> B đang đứng ở booth, rồi **gửi ảnh của A cho B**. Toàn bộ phân tích và cách
> sửa ở **C4′** trong `REFERENCE-…md` §4.
>
> Phần còn lại của C4 dưới đây **vẫn đúng và vẫn giữ**: 12/49 dòng
> `pending_print` `resolved` mà `photo_url IS NULL` là thật; server vẫn ghi
> `no_photo` lên một phiên đã chụp thành công; và vẫn không có kênh nào lấy
> được file composite từ đĩa booth. Chỉ **nguyên nhân** và **thời gian sống của
> ảnh** là khác: ảnh không mất, nó **đến muộn và bị gán sai**.

#### Nội dung gốc (giữ lại để đối chiếu)

**Hiện trạng.** Nếu dslrBooth upload lên fotoshare thất bại, nó **không bắn
`file_upload`**. Server khi đó:
- `processing_start` đã tới → slot `pending_print` đã mở với `composite_path`;
- `printing` hoặc grace hết hạn → `finalizePendingPrint()` → `result.photoUrl`
  là `undefined` → `this.store.closeJobNoPhoto(jobId, now)` → khách thành
  `no_photo`, `/status/:jobId` báo không có ảnh.

**Server biết file đó tồn tại và biết nó ở đâu** —
`composite_path = C:\dslrBooth\<event>\Prints\<timestamp>.jpg`, được ghi vào
`pending_print` và vào log (`composite=…`). Nhưng **kiến trúc không có kênh nào
chuyển file**: giao thức WS chỉ có `command`/`ack`/`event`/`config_request`/
`heartbeat`, Agent không có đường upload, và quy tắc 2 cấm server gọi booth.
Ảnh tồn tại trên một đĩa cách đó vài mét và vĩnh viễn không tới được khách.

**Bằng chứng (DB production).**
- `SELECT COUNT(*) FROM pending_print WHERE photo_url IS NULL` → **12 / 49 dòng**,
  tất cả đều đã `status='resolved'`.
- Phân theo cửa chốt: `approved_by='grace'` → **5**, `approved_by='printing'` →
  **1**, `NULL` (dòng trước Phase 11) → 6.
- Dòng `approved_by='printing'` là dòng đáng nói nhất: composite đó đã **được
  duyệt in** — nghĩa là nó thật, nó tồn tại, và nó đã ra giấy — mà khách vẫn
  không có bản số nào.
- Đối chiếu: `event_photo` có 23 dòng với `image_url` đều trỏ
  `https://cdn-bz-op.fotoshare.co/b…`, tức 100% ảnh tồn tại đều phụ thuộc chặng
  2 thành công.

**Rủi ro.** Đây là **đường mất ảnh có khả năng xảy ra cao nhất trong toàn hệ
thống**, vì nó chỉ cần wifi venue chập một nhịp đúng lúc dslrBooth upload. Và
nó im lặng theo cách tệ nhất: server không báo lỗi gì, nó **kết luận ngược lại**
— ghi một kết cục terminal (`no_photo`) lên một phiên đã chụp thành công. Khách
đứng trước booth, thấy đèn flash, thấy ảnh trên màn hình booth, rồi được hệ
thống nói là không có ảnh.

**Mức độ: Critical** (data durability — mất dữ liệu đã tồn tại, không hồi phục).
**Phạm vi:** mọi khách, mọi sự kiện.

**Failure scenario.** Wifi venue nghẽn 10 giây lúc dslrBooth đang upload →
upload fail → không `file_upload` → grace hết 20s → `closeJobNoPhoto()` →
`SESSION_SUMMARY … outcome=no_photo print_composite=yes approved_by=grace`.
Dòng log đó **đã nói đúng sự thật** (`print_composite=yes` nghĩa là composite
có thật) nhưng không ai đọc nó, và không có cảnh báo nào.

**Đề xuất, theo thứ tự rẻ → đúng.**
1. **Rẻ nhất, làm được ngay:** cảnh báo. `logSessionSummary()` đã có đủ dữ kiện
   — `outcome=no_photo` **kèm** `print_composite=yes` là chữ ký chính xác của
   chặng 2 hỏng. Đưa điều kiện đó vào `/health` (đếm `pending_print` có
   `status='resolved' AND photo_url IS NULL` trong N giờ qua) và vào runbook.
   Không sửa được ảnh đã mất, nhưng người vận hành biết **ngay trong sự kiện**
   để chụp lại cho khách — thay vì biết sau một tuần từ khiếu nại.
2. **Đúng về gốc:** cho Agent một đường upload file. Agent **đã** có
   `composite_path` trong payload `processing_start` và file nằm trên đĩa cùng
   máy. Thêm một chặng "Agent đọc file và POST bytes về server khi không thấy
   `file_upload` trong X giây", server lưu vào `data/photos/` (cùng hạ tầng
   H7 đề xuất) và dùng nó làm `image_url`/`photo_url` nội bộ. Khi đó chặng 2
   không còn là single point of failure của sản phẩm.
3. **Kẹp dslrBooth:** bật lại cấu hình upload-retry của dslrBooth nếu phiên bản
   hỗ trợ, và ghi phiên bản dslrBooth vào runbook (`DEPLOYMENT.md` §11 mục 4
   đã treo việc này).

**Trade-off.**
- (1) chỉ là quan sát, không sửa mất mát; nhưng nó là 20 phút việc và biến một
  mất mát im lặng thành một mất mát biết trước. Nên làm trước mọi thứ khác.
- (2) **phá một ranh giới thật**: Agent hiện là "ống dẫn thuần, không chứa
  logic" (quy tắc 3), và đọc file + quyết định khi nào gửi là logic. Cách giữ
  được tinh thần quy tắc: **server** ra quyết định ("tôi không thấy upload cho
  job này, gửi tôi file ở đường dẫn X") qua một `command` mới, Agent chỉ thi
  hành — vẫn là ống dẫn, chỉ là ống dẫn hai hướng. Đổi lại phải cấp thêm quyền
  đọc filesystem cho Agent và phải gác đường upload đó cẩn thận (path phải do
  server đọc từ `pending_print.composite_path`, **không** nhận từ Agent, hoặc
  là SSRF/LFI ở chiều ngược).
- (3) phụ thuộc vendor, không kiểm soát được.

---

### H8 — Chặng 6 không có retry: một lần fotoshare chậm là ảnh vỡ trên tường cả sự kiện

**Hiện trạng.** `resolvePhotoImageUrl()` gọi resolver **đúng một lần**, dưới
`void` (fire-and-forget), swallow mọi lỗi, với `RESOLVE_TIMEOUT_MS = 4_000`.
Không có sweep nào quét lại `event_photo` có `image_url IS NULL`.

**Bằng chứng.**
- `src/queue/queueService.ts:resolvePhotoImageUrl()` — `try { const direct =
  await this.resolveImageUrl(shareUrl); if (!direct) return; … } catch { warn }`.
  Không có vòng lặp, không có `dueAt`, không có bảng công việc.
- `src/display/imageUrlResolver.ts` — `RESOLVE_TIMEOUT_MS = 4_000`, với comment
  "Short on purpose: this runs while a guest is walking away from a booth."
- Comment tại call site nói thẳng hệ quả và chấp nhận nó: "if it never arrives
  the screen behaves exactly as it did before this change" — tức **quay về đúng
  lỗi 2026-08-13** (trang share nằm trong `<img src>` → ảnh vỡ trên mọi TV).
- DB hiện tại: `event_photo WHERE image_url IS NULL` → **0 / 23**. Tức đang
  chạy tốt — nhưng 23 lần thử trên LAN tốt không chứng minh được gì về retry;
  đó là **may**, không phải thiết kế.

**Rủi ro.** Mạng venue chậm hơn 4 giây một lần duy nhất → `image_url` NULL
**vĩnh viễn** cho dòng đó → ảnh của khách đó vỡ trên tường suốt sự kiện. Đây là
nửa sửa dở của sự cố 2026-08-13: họ thêm cơ chế resolve nhưng không thêm retry
cho cơ chế đó, nên cùng một triệu chứng quay lại với một nguyên nhân hẹp hơn.

**Mức độ: High.** **Phạm vi:** màn hình phòng (không ảnh hưởng link gửi khách —
khách nhận `photo_url`, là trang share, vẫn mở được).

**Đề xuất.** Một sweep mỗi 30 giây: `SELECT jobId, photo_url FROM event_photo
WHERE image_url IS NULL AND captured_at > ?` (giới hạn 1-2 giờ gần nhất, LIMIT
nhỏ) → gọi lại resolver. Dùng lại đúng khuôn `dueAt`/backoff mà
`notification_record` đã có nếu muốn chặt hơn.

**Trade-off.** Thêm một vòng quét nữa và thêm request ra fotoshare — cần
`LIMIT` + cửa sổ thời gian để không bao giờ quét lại toàn bộ lịch sử ảnh (bảng
này cố ý không bao giờ xoá, D-11). Giới hạn theo `captured_at` là cái chặn thật:
một ảnh 3 ngày trước mà vẫn NULL thì resolve lại cũng vô nghĩa.

---

### H9 — `completed` là một khẳng định của server về chính nó; không có chỗ nào đối chiếu, và đường mất ảnh phổ biến nhất là đường `/health` không thấy

**Hiện trạng.** Ba bảng ghi ba sự thật khác nhau về cùng một khách —
`queue_job.status`, `event_photo`, `notification_record` — và **không có cơ chế
nào so chúng với nhau**. Một job có thể `completed` mà không có dòng
`event_photo` nào và không có dòng `notification_record` nào, và đó là trạng
thái **hợp lệ** với code hiện tại.

**Bằng chứng (DB production).**
```
job status='completed'                              : 42
  ...có dòng event_photo                            : 22
  ...có dòng notification_record                    :  9
  ...notification_record.status='delivered'         :  3
  ...KHÔNG có dòng notification_record nào          : 33
```
*(Lưu ý trung thực: 42 dòng này trải nhiều phase với cơ chế khác nhau, nên
không quy toàn bộ 33 cho thiết kế hôm nay. Nhưng kết luận cấu trúc không phụ
thuộc vào dữ liệu lịch sử — xem ngay dưới.)*

Đường đi tới "completed, không có notification" vẫn mở nguyên trong mã hiện tại:
`NotificationService.sendPhotoLink()` kiểm `if (!this.webhookUrl) { warn;
return; }` **trước** `enqueueNotification()`. Nghĩa là khi `NOTIFY_WEBHOOK_URL`
rỗng — và `healthRoute.ts` nói rõ đó là **trạng thái cấu hình đúng sau khi khai
tử `web-slide`**: "An empty NOTIFY_WEBHOOK_URL is the configured state after
web-slide's retirement, and reporting a deliberate choice as a fault is how a
health page teaches people to ignore it" — thì **không có dòng nào được tạo**.

Và đây là chỗ nó khép lại thành một lỗ thật: `/health` chỉ cảnh báo
`notifications.failed > 0`. Một khách **không bao giờ có dòng notification** thì
không bao giờ được đếm vào `failed`, nên **vĩnh viễn vô hình**. Tức cơ chế quan
sát duy nhất cho "khách không nhận được ảnh" chỉ thấy được đường thất bại **ít
nghiêm trọng hơn** (có thử, thử hỏng) và **mù hoàn toàn** với đường nghiêm
trọng hơn (chưa bao giờ thử).

**Rủi ro.** Hệ thống báo thành công cho một việc nó chưa làm. Không ai phát
hiện trong sự kiện; chỉ phát hiện khi khách khiếu nại — và lúc đó
`SESSION_SUMMARY` đã rotate (log giữ 14 ngày).

**Mức độ: High** (observability + tính đúng của khẳng định nghiệp vụ).
**Phạm vi:** mọi khách.

**Đề xuất — đây là thứ duy nhất biến "tin tưởng một phía" thành "có kiểm
chứng".** Một reconciliation sweep, chạy thưa (1-5 phút), không nằm trên đường
chụp:
- job `completed` mà `NOT EXISTS (SELECT 1 FROM notification_record WHERE
  jobId = …)` sau X phút → warn + đếm vào `/health`;
- job `completed` mà `NOT EXISTS (SELECT 1 FROM event_photo WHERE jobId = …)`
  → warn (ảnh không lên tường);
- `pending_print` `resolved` mà `photo_url IS NULL` → đếm, đây là chữ ký của C4;
- `event_photo` có `image_url IS NULL` quá X phút → đếm, chữ ký của H8.
Bốn con số đó vào `/health.warnings` là đủ. Không cần bảng mới, không cần cột
mới — toàn bộ đã có trong schema.

Đồng thời: **`photoDelivery: 'disabled'` phải là một `warning`, không phải một
trường thông tin.** Lý lẽ trong `healthRoute.ts` đúng về nguyên tắc chung ("báo
một lựa chọn cố ý như một lỗi là cách dạy người ta bỏ qua health page") nhưng
sai ở ca này: hệ quả của lựa chọn đó là **không khách nào nhận được ảnh**, và
không có bề mặt nào khác nói ra điều đó.

**Trade-off.** Thêm một sweep và bốn con số vào `/health`. Rủi ro thật là báo
động giả: một job vừa `completed` mili-giây trước chưa kịp có `event_photo`, nên
**phải** có cửa sổ X (đề nghị 5 phút, lớn hơn mọi chặng async trong chuỗi). Nếu
chọn X quá nhỏ, `/health` sẽ `degraded` suốt sự kiện và người vận hành học cách
bỏ qua nó — đúng cái `healthRoute.ts` sợ.

---

### M9 — `photoUrl` nhận từ Agent không được kiểm chứng gì trước khi bền hoá và gửi cho khách

**Hiện trạng.** `queueService.ts:1322` (và `:1395` cho walk-in):
`const photoUrl = String(payload.photoUrl ?? payload.param2 ?? '');`
Chỉ kiểm **không rỗng**. Sau đó chuỗi đó được ghi vào `pending_print.photo_url`,
vào `event_photo.photo_url`, đẩy lên `WS /display`, và **gửi cho khách** qua
`NOTIFY_WEBHOOK_URL`. Không parse URL, không kiểm scheme, không allow-list host.

**Bằng chứng.** `isFetchableShareUrl()` tồn tại và đúng — nhưng nó chỉ được gọi
ở `imageUrlResolver.ts:118`, tức nó gác **request của chính server** (chống
SSRF), **không** gác giá trị được lưu và được gửi. Hai việc khác nhau, và chỉ
một việc được làm.

**Rủi ro.** Vendor đổi format `param3`/`param2`, hoặc một trigger cấu hình sai
trên booth, sẽ làm một chuỗi rác được bền hoá và email cho khách — và
`notification_record.status` vẫn là `delivered` vì receiver trả 2xx. Đây **không
phải** XSS: tôi đã kiểm `displayPage.ts`/`slidesPage.ts` và mọi giá trị từ khách
đều đi qua `textContent` hoặc thuộc tính `src`, không qua `innerHTML` — phần đó
làm đúng và không nên sửa.

**Mức độ: Medium.** **Phạm vi:** khách bị ảnh hưởng bởi một thay đổi phía vendor.

**Đề xuất.** Parse `new URL()` + allow-list host ở `onFileUpload` trước khi ghi;
không hợp lệ thì log một dòng rõ ràng và để job đi đường `no_photo` thật, thay
vì gửi rác và báo thành công.

**Trade-off.** Allow-list host nghĩa là đổi nhà cung cấp sharing phải sửa config
— nên để nó là một khoá `.env` (danh sách), không hardcode. Và phải chấp nhận:
chặt hơn ở đây sẽ biến một số ca "gửi rác" thành "không gửi", tức mất ảnh **lộ
ra** thay vì mất ảnh **ngụy trang**. Đó là đánh đổi đúng hướng.

---

### 7.2. "Tin tưởng một phía" theo nghĩa bảo mật, nói cho đủ

Server xác thực Agent **một lần**, bằng một bearer token tĩnh
(`isValidBearerToken()` so sánh `AGENT_WS_TOKEN`), không rotate, không hết hạn —
và token đó đang **world-readable** trong `.env` (H4). Sau khi qua cổng đó,
server tin **mọi** khẳng định của Agent: `session_start` của job nào,
`printing` cho composite nào, `file_upload` với `photoUrl` nào. Và một kết nối
mới **đẩy** kết nối cũ ra (`logger.warn('Agent WS replaced: …')`).

Hệ quả: ai đọc được file `.env` đều có thể chiếm link booth và bơm `file_upload`
với `photoUrl` bất kỳ cho job đang bound — tức gửi ảnh của người khác, hoặc một
URL bất kỳ, cho một khách thật. Không có nguồn thứ hai nào để đối chiếu, vì
chặng 1-3 không có kênh độc lập nào về tới server.

Dự án **đã làm đúng phần khó** của chuyện này ở chiều logic: `onPrintComposite()`
không tin `jobId` của event mà đối chiếu với `booth_state.current_job_id` (D-06),
`sessionAckedFromEvent()` cũng vậy. Nhưng đối chiếu đó chỉ trả lời "event này
thuộc job nào", không trả lời "nội dung event này có thật không". Với `photoUrl`
thì **không có gì để đối chiếu** — và đó là lý do M9 (validate) và C4 bước 2
(server tự lấy bytes từ đường dẫn **nó tự đọc từ DB**, không nhận từ Agent) đáng
làm: cả hai đều là cách thêm một nguồn sự thật thứ hai vào một chuỗi hiện chỉ
có một.

---

## 8. Architecture hiện tại còn phù hợp hay cần redesign?

Phần này không mặc định giữ, cũng không mặc định đổi. Kết luận đi sau bằng chứng.

### 8.1. Kết luận trước, để đọc phần sau có hướng

**Architecture hiện tại CÒN PHÙ HỢP, và tôi không đề xuất redesign.**

Lý do quyết định, một câu: **điểm nghẽn của hệ thống là cái máy ảnh, không phải
kiến trúc** — và khoảng cách giữa hai con số đó là khoảng **3.500 lần** (hiệu chỉnh 2026-10-04; con số 8.400 trong bản gốc dựa trên một phép đo không tái hiện được — xem khối hiệu chỉnh ở §8 dưới).

Nhưng kết luận đó đi kèm hai điều kiện, và cả hai đều quan trọng:

1. **Nó chỉ đúng tới một ngưỡng rất cụ thể: booth thứ hai dùng chung một hàng
   chờ.** Vượt ngưỡng đó thì đây không phải "thêm instance", mà là redesign thật
   của tầng queue + booth binding. §8.5 chỉ ra đúng dòng mã làm nó bất khả thi
   hôm nay.
2. **Toàn bộ 3 Critical và 10 High của audit này đều là `Fix implementation`,
   không có cái nào cần đổi kiến trúc.** Đó là bằng chứng mạnh nhất chống
   redesign: nếu kiến trúc là nguyên nhân, thì ít nhất một vấn đề nghiêm trọng
   phải đòi đổi kiến trúc mới sửa được. Không có cái nào.

Điều tôi **không** kết luận: rằng hệ thống này đơn giản. Nó không. §8.8 nói về
chỗ đó, và nó là lý do duy nhất tôi suy nghĩ lại về kết luận trên.

### 8.2. Requirement và quy mô thật — đo, không ước

| Chiều | Số đo | Nguồn |
|---|---|---|
| Booth | **1** | `booth_state` có `CHECK (id = 1)` |
| Sự kiện đồng thời | **1** | `active_event` có `CHECK (id = 1)` |
| Khách/sự kiện | ~60 đo được, vài trăm là trần thực tế | load test DEPLOYMENT §9 |
| Người vận hành | 1 tài khoản CMS | `CMS_USERNAME` đơn, `MAX_SESSIONS = 100` |
| Màn hình phòng | 12 và 30 đã test | DEPLOYMENT §9 |
| Dữ liệu | **180 KB** / 225 registration / 220 job / 23 ảnh | DB production |

**Trần thông lượng vật lý.** Một phiên chụp đo được **30-60 giây**
(`healthRoute.ts`: "far above a real session — measured at 30-60 seconds"), cộng
`NEXT_GUEST_COUNTDOWN_MS` 7 giây → **40-70 giây/khách** → **51-90 khách/giờ**,
thực tế ~45-60.

**Trần thông lượng của phần mềm.** Đo trên chính stack này: **141-152 đăng
ký/giây**, 0 request bị từ chối, CPU 34.7% ở mức 400 đăng ký / 100 luồng / 30
màn hình. Tức **~507.600 đăng ký/giờ**.

> **507.600 / 60 ≈ 8.400.** Phần mềm có thừa khoảng 8.400 lần năng lực so với
> cái cổ chai vật lý nó đang phục vụ. Không có lượng scale phần mềm nào tăng
> được số khách/giờ khi chỉ có một cái máy ảnh.


> **Hiệu chỉnh 2026-10-04 (Phase 14, plan 14-04 / STO-02).** Con số `141-152
> đăng ký/giây` ở trên **không tái hiện được**. Đo lại trên cùng đường mã, cùng
> host, 5 vòng xen kẽ, N=2000, bỏ 200 warm-up: `synchronous=NORMAL` chỉ cho
> **65,9 đăng ký/giây** (trung vị; khoảng 65,4-69,7), và `synchronous=FULL` —
> trạng thái mới sau STO-02 — cho **43,6** (khoảng 36,1-49,5). Tỉ số
> FULL/NORMAL là **0,66**; mỗi fsync thêm khoảng 2,3 ms.
>
> Vì số cũ không lặp lại, **không** được nội suy `141-152 × 0,66`. Phép so có
> nghĩa là FULL-hôm-nay với trần vật lý: `43,6 / 0,0167 ≈` **2.600 lần**, và ở
> điều kiện xấu nhất đã đo (đĩa bị tranh nặng, FULL còn 17,5/giây) là
> **≈ 1.050 lần**.
>
> **Cập nhật 2026-10-05 (plan 14-06 / STO-03).** Sau khi ingestion thành một
> transaction, hình dạng mã **thực sự chạy** đo được **59,1 đăng ký/giây** ở FULL
> (khoảng 58,6-60,0), tức `≈` **3.500 lần** trần vật lý. Phép so được làm **trong
> cùng một phiên** với hình dạng ba-câu-lệnh-rời (49,7/giây cùng lúc đó) cho tỉ số
> **1,19** — gộp transaction làm thông lượng *tốt hơn*, không tệ hơn. So chéo phiên
> với số 43,6 của 14-04 sẽ cho 1,36 và phóng đại lợi ích, nên không dùng.
>
> **Kết luận của §8 không đổi** — dù lấy 1.050 lần (cận dưới đo được lúc đĩa bị
> tranh nặng, hình dạng cũ, chưa đo lại cho hình dạng mới) hay 3.500 lần (hình dạng
> thật, host bình thường), đều là thừa áp đảo so với ~60 khách/giờ, và điểm nghẽn
> vẫn là máy ảnh. Nhưng con số `8.400` là sai và không được dùng lại. Chi tiết và điều kiện đo: `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md` § STO-02.

Dung lượng: ~800 byte/đăng ký → 25.000 đăng ký/năm ≈ **20 MB/năm**. SQLite xử lý
mức đó trong một thập kỷ. Dung lượng **không phải** một ngưỡng.

### 8.3. SPOF và High Availability

SPOF liệt kê thẳng, không giảm nhẹ: Extension Service (1 process) · file SQLite
(1 đĩa) · MySQL `ets_web` (của người khác) · 1 máy booth · fotoshare.co · 1
kênh `NOTIFY_WEBHOOK_URL` dùng chung cho cả ảnh khách và alert.

**HA có phải requirement không?** Tôi cho là **không**, và đây là lập luận:
- Một sự kiện kéo dài vài giờ, **luôn có người vận hành tại chỗ**.
- Mất mát khi service chết **không phải mất dữ liệu**: SQLite bền, hàng chờ đã
  persist, `recover()` hoà giải lại booth state, `getDueNotifications()` tự nhặt
  lại row dở. RTO thực tế = thời gian `pm2 restart` ≈ **1-2 phút, 0 mất mát**.
- Để có HA thật (active-active) phải externalize **ba** thứ cùng lúc: state
  (SQLite → DB server), timer (hoặc leader election), và link Agent (Agent chỉ
  nối tới **một** endpoint). Đó là redesign toàn phần để đổi RTO từ 2 phút
  xuống 10 giây, cho một hệ thống có người đứng cạnh.

**Nhưng** — và đây là chỗ lập luận trên bị phá hôm nay: **C2**. RTO "2 phút" chỉ
đúng nếu có ai khởi động lại. `pm2 startup systemd` chưa chạy, `pm2 list` đang
rỗng. RTO thực tế hôm nay là **"tới khi có người nhận ra"** — không có trần.
Đó là `Fix implementation` 15 phút, không phải lý do để làm HA.

### 8.4. Data consistency / durability

Mô hình nhất quán hiện tại là **mạnh và đúng cho bài toán**: một process, một
writer, event loop đơn luồng của Node tuần tự hoá mọi handler, idempotency nằm
trong predicate SQL. Không có race nào giữa hai writer, vì không có hai writer.

Lỗ hổng tìm được **không phải lỗ hổng mô hình**, mà là ba chỗ thực thi chưa dùng
đúng công cụ đã có:
- **H1** — thiếu một dòng `pragma('synchronous = FULL')`
- **H2** — thiếu `db.transaction()` quanh 3 câu lệnh ingestion
- **C4′** — gán upload theo jobId do Agent đóng dấu thay vì theo composite

Cả ba đều sửa trong vài giờ, không chạm kiến trúc. **Không có vấn đề nhất quán
nào ở đây đòi một DB phân tán, một consensus, hay một event log.**

### 8.5. Giới hạn scale — ngưỡng chính xác ở đâu

Đây là phần quan trọng nhất của §8. Ba ngưỡng, rất khác nhau về giá.

#### Ngưỡng A — Sự kiện thứ hai, **độc lập** → **miễn phí hôm nay**
Hai sự kiện ở hai nơi, hai hàng chờ riêng: chạy **hai stack hoàn chỉnh** — hai
process, hai file SQLite, hai cổng, hai `AGENT_WS_TOKEN`. **Không cần một dòng
code nào.** Đây là câu trả lời cho ~90% nhu cầu "tăng số event/booth" trong
thực tế của một đơn vị cho thuê buồng chụp, và nó đã sẵn sàng.
Cái phải thêm: một quy ước đặt tên/cổng và một mục trong DEPLOYMENT. Hết.

#### Ngưỡng B — **Booth thứ hai dùng CHUNG một hàng chờ** → **redesign thật**
Đây là ngưỡng duy nhất phá kiến trúc. Và nó không phải "chạy thêm instance":
hai process không thể cùng điều phối một hàng chờ SQLite, vì state điều phối
nằm **trong RAM của process**, không trong DB.

Đúng những chỗ chặn, để không phải đoán:

| Chỗ chặn | Vì sao chặn |
|---|---|
| `AgentServer.agentConn` là **một field đơn**, và kết nối mới **đẩy** kết nối cũ ra (`Agent WS replaced: … displaced by …`) | Booth thứ hai nối vào là booth thứ nhất **bị ngắt**. Đây là dòng mã khiến multi-booth bất khả thi, không phải schema |
| `booth_state` `CHECK (id = 1)`; `active_event`, `agent_config` cũng vậy | Một hàng, một booth, một sự kiện — theo thiết kế |
| `getNextQueuedJob()` không có booth affinity | Không có khái niệm "job này cho booth nào" |
| `busyTimer`, `releaseGraceTimer`, `announcementTimer`, `announcingJobId`, `announcementEndsAt`, `captureCounts`, `busyNakCounts`, `dispatchHoldUntil` là **scalar trong RAM**, không phải Map theo booth | Hai booth cần hai bộ timer độc lập |
| `getStore()` singleton + session/rate-limit trong `Map` của process | Không chia sẻ được giữa process |

#### Ngưỡng C — HA thật, multi-tenant, hoặc nhiều khách hàng trên một server
Cùng loại với B nhưng đắt hơn: thêm chiều tenant vào toàn bộ data model, và
externalize state + timer. Hôm nay: một deployment cho một khách hàng.

#### Ngưỡng KHÔNG phải ngưỡng
Số khách/sự kiện (~3.500× headroom, đo 2026-10-05) · số màn hình (CPU **phẳng** theo số màn
hình, đã đo — snapshot dựng và `JSON.stringify` **một lần** mỗi nhịp) · dung
lượng dữ liệu (20 MB/năm) · số người vận hành (session Map chứa 100).

### 8.6. Khả năng recovery khi component lỗi — đánh giá theo từng component

| Component chết | Hành vi hiện tại | Đánh giá |
|---|---|---|
| **Agent / mạng booth** | `onAgentDisconnected()` → `requeueNoRetry()` (không tiêu budget khách) → booth IDLE; grace **hoãn** khi offline; outbox JSONL replay khi nối lại | **Tốt.** Đây là phần được đầu tư nhất (Phase 12) và nó đúng |
| **Extension Service** | SQLite bền; `recover()` hoà giải booth state theo tuổi wall-clock; notification tự due lại qua lease | **Tốt về mặt dữ liệu**, nhưng **C2** làm RTO vô hạn, và **M2** làm `busyNakCounts` reset |
| **MySQL `ets_web`** | Poller `warn` rồi retry, **không chặn khởi động** (D-09) | **Đúng trade-off**, nhưng **H6**: không ai biết nó chết |
| **dslrBooth** | `/api/start` trả `ECONNREFUSED`/`Incorrect password` → **M10**: tiêu budget retry của khách cho một lỗi cấu hình | **Sai hướng**, sửa được dễ |
| **fotoshare.co** | Upload có hàng đợi bền của dslrBooth (REFERENCE §3) → ảnh không mất, nhưng **C4′** gán sai chủ | **Chỗ yếu nhất còn lại** |
| **Receiver thông báo** | 3 lần trong **~3 giây** rồi `failed` vĩnh viễn (**H3**) | **Sai hướng**, sửa bằng config |
| **Đĩa** | Không có backup tự động (**C3**) | **Chỗ yếu nhất về durability** |

Không có dòng nào trong bảng này nói "cần kiến trúc khác". Bốn dòng nói "cần
sửa thực thi", hai dòng nói "cần thêm quan sát".

### 8.7. Maintainability — và đây là chỗ tôi phải công bằng cả hai chiều

**Chiều xấu, nói trước.** 14.381 dòng TypeScript cho một thứ về bản chất là:
một hàng chờ FIFO, một state machine ba trạng thái, một feed hiển thị, và một
bộ gửi thông báo. Cùng với: 13 bảng SQLite (14 sau khi deploy STO-04), 6 trạng thái job, 3 trạng thái booth
**cộng** mô hình attempt, 3 cửa duyệt, 5 trạng thái notification, 4 trạng thái
`pending_print`, 2 con trỏ poll, 2 bảng chống replay, **15 lần `ALTER TABLE`
theo kiểu `PRAGMA table_info` + `if`** và **không có bảng `schema_version`**,
1041 test. Một người mới cần đọc rất nhiều trước khi được phép sửa.

**Nhưng độ phức tạp đó không phải tự sinh ra.** Gần như mọi mảnh đều truy được
về một hành vi **đo được** của dslrBooth: `session_end` payload rỗng và bắn 3
lần/phiên → nên phải sweep theo deadline; composite ở param cuối chứ không phải
`param2` → nên phải quét `\Prints\`; mỗi attempt kể cả bị loại đều upload → nên
phải có cửa duyệt; `printing` cũng bắn khi in lại ảnh cũ → nên phải so
composite stem.

> **Nguồn độc phức tạp chi phối hệ thống này không phải domain, mà là biên tích
> hợp với dslrBooth.** Domain thật đơn giản: xếp hàng, gọi tên, chụp, gửi ảnh.

Đó là lý do REFERENCE §7.3 (tắt nút Retake) quan trọng hơn vẻ ngoài: nó là một
đề xuất **giảm** kiến trúc, bằng một công tắc trong app booth, không phải một
dòng code. Và REFERENCE §5 cho thấy có **3 endpoint API chưa dùng** mà mỗi cái
thay thế được một hệ thống con tự xây.

**Chiều tốt, và nó là tài sản thật:**
- **Toàn bộ SQL nằm trong MỘT class, MỘT file** (`LocalStore`, 2064 dòng). Đây
  là thuộc tính kiến trúc **giá trị nhất** của dự án cho tương lai: nếu một ngày
  phải đổi SQLite → Postgres (ngưỡng B/C), đó là một file phải viết lại, không
  phải một codebase phải truy. Rất ít dự án ở quy mô này giữ được tính chất đó.
- `createApp()` tách khỏi `index.ts` nên wiring thật được test, không phải một
  bản sao của wiring.
- Mọi giá trị thời gian inject qua constructor, không `getConfig()` trong thân
  method → test lái được thời gian.
- Comment giải thích **vì sao**, kèm số đo và ngày đo. Đây là thứ giữ cho hệ
  thống không bị regress bởi một refactor "cho gọn".
- `.planning/` tự xếp loại blocker cho chính mình (`12-VERIFICATION.md`).

**Thứ thiếu, và nó rẻ:** không có bảng `schema_version`. 15 lần migration bằng
`PRAGMA table_info` + `if` là idempotent và an toàn, nhưng không ai trả lời được
"database này đang ở version nào" ngoài cách đọc hết `migrate()`. Đây là
`Architectural improvement` đáng làm sớm vì nó rẻ và nó càng để lâu càng đắt.

### 8.8. Phân loại ba nhóm

#### Nhóm 1 — `Fix implementation` (KHÔNG đổi kiến trúc)
**Toàn bộ 3 Critical và 10 High nằm ở đây.** C1 (TTL hàng chờ), C2 (pm2
startup), C3 (cron backup), H1 (`synchronous = FULL`), H2 (transaction
ingestion), H3 (nới cửa sổ retry), H4 (`chmod`), H5 (`randomUUID` cho
`event_id`), H6 (tín hiệu poller vào `/health`), H8 (sweep retry `image_url`),
H9 (reconciliation sweep), C4′ (gán upload theo `compositeStem(param1)`), H10,
M1-M12, L1-L6.

> Nếu kiến trúc là nguyên nhân, ít nhất một vấn đề nghiêm trọng phải cần đổi
> kiến trúc mới sửa được. **Không có cái nào.** Đây là lập luận chính.

#### Nhóm 2 — `Architectural improvement` (cải thiện một phần, có mục đích rõ)

| Việc | Đổi gì về kiến trúc | Khi nào |
|---|---|---|
| **Lưu bytes ảnh về local** (H7 + C4′ bước 2) | Hệ thống thôi làm **chỉ mục của URL bên thứ ba** và trở thành **chủ sở hữu tài sản**. Thêm một chiều dữ liệu Agent→server và một asset store | Sớm. fotoshare.co đã bị vendor gọi là "legacy" (REFERENCE §7.4) |
| **Event scoping cho ingestion** (C1 bước 2) | Thêm chiều phạm vi vào data model; VIEW đổi hợp đồng 6 cột | Sau khi TTL đã chặn thiệt hại |
| **Bảng `schema_version`** | Migration có định danh và thứ tự, thay vì 15 nhánh `if` | Sớm, vì càng để càng đắt |
| **Tách kênh alert khỏi `NOTIFY_WEBHOOK_URL`** | Hai mối quan tâm thôi dùng chung một đường ra | Cùng lúc với H6 |
| **Tắt nút Retake ở booth** (REFERENCE §7.3) | **Xoá** một hệ thống con, không thêm. 0 dòng code | Khi có câu trả lời thương mại |

#### Nhóm 3 — `Architectural redesign` (nền tảng) — **chưa cần, và đây là điều kiện kích hoạt**

Chỉ làm khi vượt **ngưỡng B hoặc C** ở §8.5. Không làm trước.

---

### 8.9. Target Architecture — chỉ cho ngưỡng B (N booth, một hàng chờ)

Viết sẵn để khi ngưỡng đến thì không phải thiết kế từ đầu, **không phải để làm bây giờ.**

**Current.** 1 process · 1 SQLite · `booth_state CHECK(id=1)` · `agentConn` đơn,
kết nối mới đẩy kết nối cũ · `getNextQueuedJob()` FIFO toàn cục không booth
affinity · mọi timer là scalar trong RAM.

**Problem.** Booth thứ hai nối vào **ngắt** booth thứ nhất. Không có cách biểu
diễn "job này thuộc booth nào". Hai process không chia sẻ được timer. Nên
multi-booth **không** đạt được bằng cách chạy thêm instance.

**Target.**
1. `booth` table thay `booth_state` một hàng: `(booth_id PK, state, current_job_id, attempt_open, attempt_no, updated_at, last_seen_at)`.
2. `queue_job` + `pending_print` thêm `booth_id` (nullable: NULL = "bất kỳ booth nào").
3. Agent xác thực bằng **token riêng cho từng booth** và khai `booth_id` lúc
   connect; `AgentServer.agentConn` thành `Map<booth_id, conn>`; **bỏ hành vi
   displace** — kết nối trùng `booth_id` mới là lỗi, không phải việc bình thường.
4. Dispatcher đổi từ "lấy job kế tiếp" thành "ghép (job queued cũ nhất) × (booth
   IDLE)". Mọi timer thành `Map` theo `booth_id`.
5. **Chỉ khi cần đa process/HA (ngưỡng C):** SQLite → Postgres; dispatcher dùng
   `SELECT … FOR UPDATE SKIP LOCKED`; giữ **đúng một** dispatcher bằng advisory
   lock; session + rate limit ra ngoài process.

**Lợi ích.** N booth một hàng chờ · một sự kiện lớn nhiều buồng · và (ở bước 5)
HA thật.

**Trade-off.** Bước 1-4 giữ nguyên SQLite và giữ nguyên mô hình một writer —
tức giữ được **toàn bộ** tính chất nhất quán mạnh hiện tại, là thứ đang làm hệ
thống này đúng. Bước 5 **phá** nó: đổi "một writer, không race" thành "nhiều
writer, phải lập luận về khoá" — và mọi bất biến `omission-as-guarantee` trong
`LocalStore` phải được kiểm lại từng cái dưới lăng kính concurrency. Đó là phần
đắt và rủi ro nhất, nên **đừng gộp nó vào bước 1-4**.

**Migration path.** (a) `booth` table + `booth_id` nullable, một booth mặc định
→ hành vi không đổi, deploy được ngay · (b) `Map` connection + per-booth token,
vẫn một booth · (c) timer thành Map, vẫn một booth · (d) **lúc này mới** cắm
booth thứ hai · (e) chỉ khi cần HA: đổi DB.
Bốn bước đầu **không đổi hành vi** nên mỗi bước deploy được độc lập và rollback
được — đó là điều kiện để không phải một cutover lớn như Phase 6.

**Khi nào.** Khi có **yêu cầu thật** về hai booth **cùng một hàng chờ**. Hai
booth hai sự kiện độc lập thì dùng ngưỡng A: hai stack, miễn phí, hôm nay.

### 8.10. Ngưỡng nào khiến architecture hiện tại không còn phù hợp — bảng tra

| Ngưỡng | Hôm nay | Khi vượt thì phải làm gì |
|---|---|---|
| Khách/giờ | ~60 (vật lý), phần mềm thừa ~3.500× (đo 2026-10-05) | Không bao giờ là ngưỡng với 1 booth |
| Màn hình phòng | 30 đã test, CPU phẳng | Chưa thấy ngưỡng |
| Dung lượng | 180 KB, +20 MB/năm | SQLite chịu được một thập kỷ |
| **Booth, sự kiện độc lập** | 1 | **Chạy thêm stack. Miễn phí, hôm nay** |
| **Booth, chung hàng chờ** | **1 — ngưỡng cứng** | **§8.9 bước a→d** |
| Sự kiện đồng thời/1 server | 1 (`CHECK(id=1)`) | §8.9 + chiều tenant |
| RTO yêu cầu | ~2 phút nếu có người; **vô hạn hôm nay (C2)** | < 1 phút không người trực → §8.9 bước e |
| Người vận hành cần truy vết ai làm gì | `approved_by='operator'`, không ghi **operator nào** | Thêm bảng user — improvement, không redesign |
| Nhiều khách hàng/1 server | 1 deployment/khách hàng | Redesign (ngưỡng C) |

### 8.11. Điều tôi sẽ nói nếu chỉ được nói một câu

Kiến trúc này không cần đổi; nó cần được **hoàn thiện ở tầng vận hành** (backup,
tự khởi động, fsync, quan sát) và **giảm bớt ở tầng tích hợp** (dùng 3 endpoint
API đang bỏ không, cân nhắc tắt Retake, lấy bytes ảnh về). Việc nguy hiểm nhất
có thể làm với nó bây giờ là một cuộc redesign: nó sẽ phá mô hình một-writer —
thứ đang làm hệ thống đúng — để mua một năng lực scale mà cái máy ảnh không cho
phép dùng.

---

## 9. Đối chiếu với audit 2026-08-13: cái gì đã đóng, cái gì bị định nghĩa lại

Phần này bổ sung sau khi đọc `.planning/AUDIT-2026-08-13.md` và bảng
Traceability của `REQUIREMENTS.md`. Nó không thêm phát hiện kỹ thuật mới, nhưng
nó đổi cách đọc hai phát hiện đã có — và nó là thứ một audit nên nói mà audit
này ban đầu đã bỏ sót.

### 9.1. Đã đóng thật

**`ack_error_message` là schema chết** (audit 08-13, mục 3): "có trong DDL,
**không một câu UPDATE nào** trong toàn src/… OPS-RUNBOOK gợi ý query một cột
luôn NULL — một cái bẫy cho người debug lần sau."

→ **Đã đóng.** `LocalStore.recordAckError()` tồn tại và được gọi từ
`onAgentAck()`. Bằng chứng: cột đó hiện có dữ liệu thật và chính nó cho tôi
bốn chuỗi lỗi ở §1.2 của REFERENCE — gồm `The booth is not on the start screen
to start a session` ×30 và `Incorrect password` ×2. Nói cách khác: việc sửa đó
chính là thứ làm cho phần phân tích NAK (M10) của audit hôm nay **khả thi**.
Đây là một ví dụ sạch về việc một sửa lỗi quan sát trả lãi.

### 9.2. Chưa đóng — và bị định nghĩa lại thành trạng thái bình thường

**R1, audit 08-13, xếp "BLOCKER cho sự kiện thật", ưu tiên số 1:**

> "**`NOTIFY_WEBHOOK_URL` trỏ vào xác web-slide**… Cutover D-06 tắt đúng tiến
> trình biến này trỏ vào; 5 `delivered` là từ trước cutover, 2 `failed` gần
> nhất là sau. NOT-01 MET trong code nhưng **đang hỏng trong deployment**."

Và đề xuất xử lý số 1: "đổi `NOTIFY_WEBHOOK_URL` sang đích thật… **hoặc để
trống có chủ đích nếu chưa có đích**; hiện mỗi lượt chụp đốt 3 lần retry vào
một cổng chết."

Bảy tuần sau, trạng thái là: nhánh "để trống" được chọn, và **được hợp thức
hoá trong mã nguồn**. `healthRoute.ts` nay viết:

> "An empty NOTIFY_WEBHOOK_URL is **the configured state** after web-slide's
> retirement, and reporting a deliberate choice as a fault is how a health page
> teaches people to ignore it."

**Vấn đề không phải lập luận đó sai.** Lập luận đó đúng về nguyên tắc chung.
Vấn đề là cái nhu cầu nằm dưới R1 — *khách phải nhận được ảnh* — chưa bao giờ
được đáp ứng, trong khi tín hiệu báo rằng nó chưa được đáp ứng thì bị **tắt đi
một cách có chủ đích**. Kết quả đo được ở **H9**: 42 job `completed`, 9 có dòng
`notification_record`, **3** `delivered`, và **33 job `completed` không có bất
kỳ dòng notification nào** — vì `sendPhotoLink()` return sớm trước
`enqueueNotification()` khi URL rỗng, nên không có gì để `/health` đếm là
`failed`.

Đây là lý do **OBS-03** ("`photoDelivery:'disabled'` phải là một warning") nằm
trong v1.1 chứ không phải là một ý kiến về style. Và nó là lý do **NOT-05**
(tách kênh alert) đi kèm: cùng một biến rỗng cũng làm `viewHealthProbe` không
gửi được alert nào.

### 9.3. Bài học quy trình, nói thẳng

Một blocker được chuyển thành "trạng thái cấu hình đúng" mà không ai kiểm lại
rằng nhu cầu gốc đã được đáp ứng chưa. Không có bước nào trong quy trình hiện
tại bắt được việc đó: `12-VERIFICATION.md` kiểm *phase truths*,
`/health` kiểm *runtime*, nhưng **không có gì kiểm "mục R1 của audit trước đã
thực sự đóng chưa"**.

Đó là chỗ **OBS-01** (reconciliation sweep) đáng giá hơn vẻ ngoài: nó không chỉ
là một cảnh báo kỹ thuật, nó là cái duy nhất trong hệ thống sẽ nói "có khách
`completed` mà không ai chứng minh được họ đã nhận ảnh" — tức nó bắt được đúng
loại trôi dạt đã xảy ra ở đây.

---

## 10. Truy vết: phát hiện → REQ-ID → phase

Để audit này không thành một tài liệu đọc-rồi-quên. Chi tiết REQ ở
`.planning/REQUIREMENTS.md` mục `# v1.1 Requirements`.

| Phát hiện | REQ-ID | Phase |
|---|---|---|
| **C1** hàng chờ không phạm vi, 136 job tồn đọng | QUE-05, QUE-06, QUE-07, QUE-08, CMS-07 | 16 |
| **C2** không tự khởi động lại, PM2 bỏ cuộc | OPS-01, OPS-02 | 13 |
| **C3** không có backup tự động | OPS-04 | 14 |
| **C4′** upload về muộn bị gán sai khách | PHO-01, PHO-02 (+ MEA-02) | 15 (gate 13) |
| **H1** `synchronous = NORMAL` | STO-02 | 14 |
| **H2** ingestion không nguyên tử | STO-03 | 14 |
| **H3** cửa sổ retry ~3 giây | NOT-03, CMS-08 | 17 |
| **H4** quyền file world-readable | OPS-03 | 13 |
| **H5** `event_id` trùng qua restart | AGT-06 (+ AGT-07) | 18 |
| **H6** `/health` không biết poller | OBS-04 | 18 |
| **H7** bytes ảnh chỉ ở fotoshare | PHO-03 | 15 |
| **H8** `image_url` không retry | PHO-04 | 15 |
| **H9** `completed` không ai đối chiếu | OBS-01, OBS-02, OBS-03 | 17 |
| **H10** không biết upload ùn / hết subscription | PHO-06 (+ MEA-03) | 15 (gate 13) |
| **M1** `sessionEnded()` bỏ qua jobId | AGT-09 | 18 |
| **M2** `nak_count` in-memory | BTH-04 | 16 |
| **M3** purge chỉ lúc khởi động | STO-06, DOC-02 | 14, 19 |
| **M4** compact outbox không nguyên tử | STO-04..07 (nhóm store) | 14 |
| **M5** `ws.send` không callback | AGT-10 | 18 |
| **M6** sweep tuần tự | NOT-04 | 17 |
| **M6b** tick mở transaction 4Hz | STO-07 | 14 |
| **M7** không có FK, xoá lệch cặp | STO-05 | 14 |
| **M8** operator không xem được hàng chờ | CMS-06 | 16 |
| **M9** `photoUrl` không validate | PHO-05 | 15 |
| **M10** NAK vĩnh viễn đốt budget khách | BTH-03, DOC-04 | 16, 19 |
| **M11** 4 trigger vô dụng đi hết đường ống | AGT-11 | 18 |
| **M12** trigger server mở `0.0.0.0`, không auth | AGT-12 (+ MEA-06) | 18 (gate 13) |
| **L2** thiếu tiebreaker `rowid` | QUE-09 | 16 |
| **L3** `web-slide` còn `npm start` | DOC-05 | 19 |
| **L6** `mode:'standard'` không hợp lệ | ING-04 | 16 |
| **REFERENCE §7.2** retake không được tài liệu hoá | OBS-05, DOC-03, VAL-01 | 20, 19 |
| **REFERENCE §7.4** `/api/cancel` version lệch | DOC-01 (+ MEA-01) | 19 (gate 13) |
| **REFERENCE §5** 3 endpoint API chưa dùng | BTH-05, BTH-06 (+ MEA-01, MEA-04, MEA-05) | 16 (gate 13) |
| **Gate v1.0** P12 × 3 | AGT-06, AGT-07, AGT-08 | 18 |
| **Gate v1.0** 11-VALIDATION, UAT 8/9/10 | VAL-01, VAL-02, VAL-03 | 20 |
| **§8** kết luận kiến trúc | — ghi vào `PROJECT.md` → Key Decisions, **không phải việc phải làm** | — |

**Không đưa vào v1.1** (có lý do, xem `REQUIREMENTS.md` → `## v1.1 Out of Scope`):
L1 (keyset cursor — đã có detector, residual 0), L4 (session CMS — đã bound),
L5 (SSRF theo DNS — bề mặt hẹp, đã ghi thật), và toàn bộ §8.9 Target
Architecture (chỉ khi vượt ngưỡng booth thứ hai chung hàng chờ).

---

## 11. Bổ sung 2026-10-02 (lúc nạp context Phase 13)

### M13 — Logger của Agent không mask, đang ghi capability URL của ảnh khách vào file giữ 14 ngày — **Medium**

**Hiện trạng.** `dslrbooth-agent/src/triggers/server.ts:66` in **trọn bộ**
params của mọi trigger ở mức `info`:

```
logger.info(`Trigger received: ${eventType} ${JSON.stringify(params)}`)
```

`logLevel` mặc định là `info`, và `dslrbooth-agent/src/logging/logger.ts`
**không có bộ mask nào** — nó chỉ có `timestamp`, `errors({stack:true})` và một
`printf`. Đích đến là `${config.logDir}/app-%DATE%.log`, `maxFiles: '14d'`.

**Rủi ro.** `file_upload.param2` là URL trang share của ảnh khách — một
**capability URL**: ai đọc được nó đều xem được ảnh. Phía server, điều này đã
được cấm tường minh và có comment giải thích (`queueService.ts`,
`logAgentEvent()`): *"`param2`/`photoUrl` carry the fotoshare URL, which is a
capability URL to the guest's photo: anyone who can read the log can view the
photo, rotated logs keep it for fourteen days, and the masking filter
recognises emails and phone numbers but has no concept of a URL — nothing
downstream will catch a leak, so the prohibition has to hold here."*

Cùng một giá trị, cùng một cửa sổ 14 ngày, cùng một lập luận — nhưng **phía
Agent thì đang ghi**. Tức bảo đảm T-07-20 chỉ đúng một nửa hệ thống, và nửa còn
lại là máy đặt ở địa điểm sự kiện.

**Mức độ: Medium.** Bề mặt hẹp hơn server (file cục bộ trên máy booth, không
có route nào phục vụ nó), nhưng đó là máy ít được kiểm soát nhất trong hệ
thống, và log của nó là thứ operator được yêu cầu gửi đi khi debug.

**Đề xuất.** Thêm một bộ mask vào logger của Agent, hoặc — rẻ hơn và khớp với
mẫu đã có ở server — đổi dòng `Trigger received:` thành một allow-list theo
loại event, đúng cách `agentEventDetail()` đã làm: giữ `param3`, giữ composite
path, **không** in `param2`.

**Trade-off.** Đây là thay đổi phía Agent → cần build lại installer và cài lại
trên từng máy booth, nên nó phải đi cùng một đợt với AGT-11/AGT-12
(**Phase 18**), không phải một bản vá riêng. Và phải cẩn thận không làm mất
chính thứ mà MEA-02 cần đo: việc siết log phải xảy ra **sau** khi Phase 13 đã
dump trọn payload, nếu không ta vừa đóng mất công cụ đo của mình.

**Hệ quả vận hành ngay, trước khi sửa** (đã ghi vào `13-CONTEXT.md` D-14): log
thô thu về từ booth để đo MEA-02 **chứa capability URL**, nên không được commit
vào repo và phải xoá sau khi trích số đo.

→ REQ: chưa có REQ-ID; thêm vào Phase 18 khi plan nó. Truy vết ở §10 cần một
dòng mới khi điều đó xảy ra.
