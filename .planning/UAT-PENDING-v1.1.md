# v1.1 — Sổ việc chờ UAT và chờ truy cập booth

Sổ này gom mọi thứ **không thể xác minh từ host Linux**, để UAT làm một lượt
thay vì rải rác. Mỗi dòng ghi: ai chặn, cần gì, và REQ nào phụ thuộc.

Cập nhật ở mỗi lần đóng phase. Không xoá dòng nào — một việc đã UAT thì đổi
trạng thái thành `✓ đã xác minh` kèm ngày và bằng chứng.

## A. Chờ truy cập máy booth

Phase 13 dừng ở đây. Chi tiết đầy đủ: `.planning/phases/13-operator-gate/13-01-PLAN.md`.

| # | Việc | Cần gì trên booth | REQ chặn theo |
|---|---|---|---|
| A-1 | MEA-01 — phiên bản dslrBooth (nguyên văn, dạng `8.x.y`) + nhãn và trạng thái ô auto-update | dslrBooth cài, mở được | DOC-01, BTH-05 |
| A-2 | MEA-03 — `Settings → Sharing Status → Uploads` lúc booth rảnh, ghi bằng chữ, không ảnh | dslrBooth + fotoshare đã cấu hình | PHO-06, DOC-03 |
| A-3 | MEA-06 — có máy nào khác đang mở `http://<booth-ip>:3001/display` + `netstat -ano \| findstr :3001` | Agent **đang chạy**, cổng 3001; và một máy khác cùng LAN | AGT-12 |
| A-4 | MEA-02 — một lượt chụp thật, dump cả 10 loại trigger qua tap `:3011` | dslrBooth + **máy ảnh** + Agent đang chạy; cửa sổ đo ≤ 2 giờ | PHO-01, PHO-02 |
| A-5 | MEA-04 — `/api/lockscreen/show` + chuỗi lỗi của `/api/start` | `curl` chạy **tại booth** tới `:1500` | BTH-06 |
| A-6 | MEA-05 — `/api/share/email` ngay sau một phiên | như trên | không REQ v1.1 nào tiêu thụ |
| A-7 | OPS-01 — reboot thật host production, Agent TẮT | `sudo` trên host; Agent tắt mọi booth | OPS-01 |
| A-8 | Cài lại Agent sau khi build installer mới | từng máy booth | AGT-06, AGT-08, AGT-11, AGT-12 |
| A-9 | AGT-09 — đo lệch đồng hồ máy booth so với host: đọc `timestamp` của frame `heartbeat` mà Agent gửi 15 giây một lần (`dslrbooth-agent/src/websocket/connection.ts:158`), so với giờ host lúc nhận, ghi độ lệch bằng giây, rồi đối chiếu với `AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS` (5000 ms, `[ASSUMED]`, `mirror-request/src/queue/queueService.ts`). **Chưa đo được hôm nay:** service phải DOWN tới QUE-06 (Phase 16) và Agent không được nối production trước đó. Nếu độ lệch (booth chậm hơn host) lớn hơn dung sai thì AGT-09 đang bỏ những `session_end` HỢP LỆ — đếm số dòng `warn` `session_end dropped as stale replay … delta_ms=` trong log để biết | Agent đang chạy và nối vào một service đã qua QUE-06; đọc được giờ máy booth | AGT-09 |
| A-10 | AGT-11, tiêu chí 3 của ROADMAP — bốn loại `countdown`, `countdown_start`, `file_download`, `sharing_screen` không sinh dòng nào trong `event-outbox.jsonl` và không sinh dòng nào trong bảng `agent_event_replay`, trong khi sáu loại server xử lý (`session_start`, `capture_start`, `processing_start`, `printing`, `file_upload`, `session_end`) vẫn tới đủ. Làm bốn bước: **(a)** đo baseline TRƯỚC một lượt chụp — `wc -l` của `event-outbox.jsonl` trong `logDir` của Agent, và `SELECT COUNT(*) FROM agent_event_replay` trên một **instance server RỜI** (DB riêng, không phải production — Agent không được nối vào service production trước QUE-06, Phase 16); **(b)** chụp một lượt thật; **(c)** đo lại cả hai con số và xác nhận độ tăng đúng bằng số event thuộc sáu loại, không có `countdown*`/`file_download`/`sharing_screen`; **(d)** lưu ý khi viết kịch bản: smoke test trigger `curl "http://127.0.0.1:3001/dslrbooth-event?event_type=test"` (M2-P2.3 trong `dslrbooth-agent/.planning/PROJECT.md`) sau AGT-11 vẫn trả `200` nhưng không còn sinh dòng outbox, nên phải dùng một trong sáu loại để chứng minh việc chuyển tiếp. Chi tiết: `.planning/phases/18-agent-transport/18-04-MEASUREMENTS.md` § `AGT-11 — còn chờ chuyến booth` | Agent bản mới + dslrBooth + máy ảnh, nối vào một instance server rời (không phải production) | AGT-11 |
| A-11 | AGT-06 + AGT-08 (nửa Agent, plan 18-05) — **mã và test đã xong trên host này**, nên phần còn chờ là CÀI ĐẶT và bằng chứng trên booth thật, không phần viết mã. Bốn phần: **(a)** chạy `npm --prefix dslrbooth-agent run build:exe` và xác nhận `.exe` dựng được — đây là nơi giả định `crypto.randomUUID` có mặt trong target `node18-win-x64` của `pkg` được kiểm (`[ASSUMED]`, 18-RESEARCH A3; `build` thường chạy được nhưng không gọi `pkg`); **(b)** cài lại Agent bản mới trên từng máy booth (A-8 là việc cài chung; dòng này là phần xác nhận hai REQ); **(c)** tiêu chí 1 của ROADMAP — hai lifetime Agent (khởi động lại Agent hai lần, mỗi lần bắn một trigger thuộc sáu loại server xử lý) sinh `event_id` KHÁC NHAU trong `event-outbox.jsonl` và khi nối vào một **instance server RỜI** (không phải production) hai dòng cùng tồn tại trong `agent_event_replay` mà không đụng PRIMARY KEY của `agent_event_replay.event_id`; tiêu chí 2 — gửi một lệnh `start_session` khi booth KHÔNG ở màn hình start rồi bấm start tại booth: vòng retry phải huỷ và ack mang `a local session started while waiting for the start screen`, kể cả khi lần bấm rơi vào cùng millisecond hoặc trong lúc cửa sổ display đang đóng; **(d)** lưu ý `event_id` mới là UUID nên không còn sắp xếp được theo thời gian — thứ tự nằm ở `timestamp` và ở thứ tự dòng trong outbox; và khoảng 1/7 `event_id` có dãy từ 7 chữ số liền trở lên mà `mask()` của log server che một phần (DB lưu giá trị gốc). Chi tiết: `.planning/phases/18-agent-transport/18-05-MEASUREMENTS.md` § `Còn chờ chuyến booth (18-05)` | Agent bản mới build bằng `build:exe` + dslrBooth, nối vào một instance server rời (không phải production); máy booth cài lại được | AGT-06, AGT-08 |
| A-12 | AGT-12, tiêu chí 4 của ROADMAP (plan 18-06, **nhánh A đã được người dùng chọn: `branch-a-loopback`**) — **mã và test đã xong trên host này**: trigger server của Agent bind `127.0.0.1` thay vì `0.0.0.0`. Phần còn chờ là CÀI ĐẶT và bằng chứng topology trên booth thật. (Plan 18-06 và `18-VALIDATION.md` gọi dòng này là "UAT A-3"; số A-3 đã thuộc MEA-06 ở trên nên dòng này là A-12.) Năm phần, làm theo thứ tự: **(a) TRƯỚC KHI cài** — đọc URL trigger **NGUYÊN VĂN** ở dslrBooth `Settings → General → Triggers`. Nếu nó là `http://127.0.0.1:<port>/dslrbooth-event` thì không việc gì; nếu nó là `localhost` thì trên Windows `localhost` có thể phân giải `::1` trước, và một server bind `127.0.0.1` KHÔNG nghe IPv6, nên **trigger sẽ MẤT HẲN** — booth không bắn một event nào, và lỗi lộ ra giữa sự kiện chứ không lúc cài. Sửa URL thành `127.0.0.1` TRƯỚC khi cài. Nửa phía Node đã đo (`127.0.0.1` bind → `::1` cho `ECONNREFUSED`, `18-06-MEASUREMENTS.md`); nửa phía dslrBooth/.NET (có phân giải `localhost` ra `::1` hay không) vẫn `[ASSUMED]`, 18-RESEARCH A4, và đây là chỗ duy nhất nó được kiểm; **(b) MEA-06 (dòng A-3 ở trên) — đã bị đi trước**: người dùng chọn nhánh A khi MEA-06 CHƯA có kết quả, nên lựa chọn được đưa ra mà không biết có máy nào khác trong LAN đang mở `http://<booth-ip>:3001/display` hay không. Nhánh A **bỏ khả năng mở `/display` từ máy khác**. Hãy xác nhận không ai cần `/display` từ xa (hỏi operator, và `netstat -ano \| findstr :3001` trên booth TRƯỚC khi cài để thấy kết nối từ địa chỉ không phải loopback) **trước khi coi việc cài là chung cuộc**; nếu CÓ người dùng thì nhánh A đã làm hỏng một thứ đang chạy và AGT-12 phải mở lại (re-plan nhánh B hoặc route-gate — việc đó ngoài phạm vi 18-06); **(c) từ một máy KHÁC trong LAN**, chạy `curl 'http://<booth-ip>:3001/dslrbooth-event?event_type=file_upload&param3=print&param2=<url>'` và xác nhận nó bị **từ chối kết nối** (không phải HTTP 403, không phải 200) — tiêu chí 4 đòi đúng chữ này; **(d) dslrBooth CỤC BỘ vẫn gọi được** — một lượt chụp thật vẫn sinh event ở Agent và cửa sổ display cục bộ (`http://127.0.0.1:<port>/display`) vẫn mở; **(e) test tự động `dslrbooth-agent/test/trigger-bind.test.ts` chỉ chứng minh được BIND, không chứng minh được TOPOLOGY** (một `net.connect` từ chính host tới địa chỉ LAN của nó, có đối chứng bind mọi giao diện), nên dòng này không thay thế được bằng một test. **Rủi ro dư không nhánh nào đóng:** một tiến trình CỤC BỘ trên máy booth vẫn gọi được `/dslrbooth-event` và vẫn tăng được bộ đếm thế hệ AGT-08. Tác dụng phụ có lợi: `/display-state` (`guestName`, `upNext[].name`) không còn phát tên khách ra LAN. Chi tiết: `.planning/phases/18-agent-transport/18-06-MEASUREMENTS.md` | Agent bản mới build bằng `build:exe` (A-11(a)) + dslrBooth + một máy thứ hai cùng LAN; đọc được `Settings → General → Triggers` | AGT-12 |

**Ràng buộc Agent bật/tắt — khác nhau theo plan, đừng áp một luật chung:**

- 13-01 Task 3 (MEA-06) và 13-03 (MEA-02): Agent phải **ĐANG CHẠY**
- 13-05 (OPS-01): Agent phải **TẮT**, kèm cả hai ô tự khởi động

Ràng buộc thật là: **Agent không được nối vào một Extension Service đang chạy**
cho tới hết QUE-06 (Phase 16). Wave 1-3 service đang DOWN nên Agent chạy vô hại.

**Baseline phải còn nguyên tới khi QUE-06 dọn hàng chờ:**
`queued=136  queued_retries=0  total_retries=98` (đo 2026-10-02).
`queued_retries` tăng khỏi 0 là **điều kiện dừng**, không phải cảnh báo.

## B. Chờ UAT trên host (không cần booth)

Điền khi các phase 14, 17, 18-server đóng.

| # | Việc | Phase | Trạng thái |
|---|---|---|---|
| B-1 | OPS-04, tiêu chí 3, nửa "đĩa hoặc host khác" — cấp một `BACKUP_DEST_DIR` trên filesystem khác `/` (đĩa thứ hai, NFS/SMB, hoặc thư mục rsync sang host khác), đặt vào `mirror-request/.env`, chạy lại `npm --prefix mirror-request run db:backup` và xác nhận output in `BACKUP_OFF_DEVICE` thay vì `BACKUP_SAME_DEVICE`. Đo 2026-10-04: host chỉ có `/` (`st_dev` 64768) và `/boot`; đích hiện tại `~/mirror-request-backups` cùng `st_dev` với DB. Chi tiết: `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md` § OPS-04 | 14 | chờ |
| B-2 | STO-05 — operator chọn một **cửa sổ retention** (`RETENTION_DAYS`, số ngày; script KHÔNG có mặc định và từ chối chạy khi thiếu, `RETENTION_DAYS_MISSING`) và quyết định có bật `npm --prefix mirror-request run db:retention` theo chu kỳ hay không (v1.1 KHÔNG cài cron nào). Cơ chế đã giao và chạy trên bản copy production: mặc định chế độ khô; xoá thật cần `RETENTION_APPLY=yes-delete`, trên DB production cần thêm `RETENTION_CONFIRM_PRODUCTION=yes` và một bản backup mới hơn 24 giờ. Lưu ý trước khi bật trên production: một lần xoá thật đổi baseline § A (`total_retries=98` về 0, `registration`/`queue_job` giảm), nên làm SAU QUE-06 (Phase 16); nó xoá cả `pending_print` (mâu thuẫn với comment của bảng đó, xem SUMMARY 14-07); `event_photo` không bao giờ bị xoá. Chi tiết: `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md` § STO-05 | 14 | chờ |
| B-3 | `pending_print` bị retention xoá, trong khi comment ở `CREATE TABLE pending_print` từng cấm **mọi** đường DELETE. Tôi đã truy lý do của invariant và hoà giải comment (`377c69d`): nó bảo vệ khả năng phân biệt D-11 (ảnh về muộn hợp lệ) với D-04 (ảnh ngoài phiên), nhưng bằng chứng chỉ tới được qua `getPendingPrint(jobId)` — cả ba call site ở `queueService.ts:443,720,1358` đều khoá theo jobId — nên khi job đã bị xoá cùng lô thì bằng chứng không-thể-với-tới và sự phân biệt không phát sinh. Không đổi một dòng hành vi. **Phase 15 sở hữu ngữ nghĩa gán ảnh về muộn (PHO-01..06) và phải xác nhận lại lập luận này khi nó chạm cùng vùng mã** | 14 → 15 | chờ Phase 15 |
| B-4 | Bộ test chậm hơn và đỏ lẻ tẻ khi đĩa bị tranh, hệ quả của `synchronous=FULL`. Ba test nhạy thời gian: `cms-upload-boundary`, `queue-tick-write-transaction` (guard ≥35 nhịp trong 10 giây), `notification-sweeper-restart` (hết hạn 5000 ms). Host yên thì 54-67 s và xanh; load ~8 thì 63-185 s và có lần đỏ. **Quyết định: chấp nhận, không hạ ngưỡng nào và không thêm núm hạ `synchronous` cho test** — một núm hạ độ bền trong mã sản xuất là sai chỗ, và một cửa sổ thiếu nhịp *là* thất bại theo đúng thiết kế của guard. Nếu thấy đỏ ở đúng ba test này khi host đang tải thì đó là nguyên nhân | 14 | chấp nhận |
| B-5 | **Đặt `NOTIFY_WEBHOOK_URL` và `ALERT_WEBHOOK_URL`.** Cả hai đang rỗng. Sau khi deploy Phase 17, `/health` sẽ đọc `degraded` liên tục và watchdog mỗi phút của OPS-02 sẽ báo — đó là **kết quả đúng** của OBS-03/NOT-05, không phải hồi quy: trước đây hệ thống im lặng khi không khách nào nhận được ảnh. `ALERT_WEBHOOK_URL` cố ý **không** fallback sang kênh ảnh (NOT-05) | 17 | chờ |
| B-6 | **`/health` vẫn `degraded` kể cả sau B-5.** 6 dòng `notification_record` `failed` từ 2026-08-13/14 giữ cảnh báo `notifications.failed > 0` đúng mãi, vì cảnh báo đó **không có cửa sổ** (ngoài phạm vi Phase 17). Đường duy nhất đưa chúng về `delivered` là cửa gửi lại của CMS-08 — mà việc đó cần service UP, tức **sau QUE-06 (Phase 16)**. Nếu không muốn dùng cửa đó thì cần một quyết định về cửa sổ cho cảnh báo `failed` | 17 → 16 | chờ |
| B-7 | **Bấm thử nút "Gửi lại ảnh" trên CMS production.** Cơ chế đã đo trên bản copy với dòng thật `71NPPP54` (52 ngày tuổi): `attempts` 3 → 0 → 1, `delivered`, đúng **1** request, `blockedCount = 0`. Nhưng **chưa người nào bấm nút này trên production** và sẽ không ai bấm trước QUE-06. Vì thế CMS-08 **không** được tick trong REQUIREMENTS. Cảnh báo: nếu bấm khi `NOTIFY_WEBHOOK_URL` còn rỗng thì dòng bị re-arm về `attempts = 0`, thất bại lại, về `failed`, không ảnh nào tới khách — và đã tiêu một lượt retry. Trang xác nhận **không biết** khoá đã đặt hay chưa | 17 | chờ |
| B-8 | **Chi phí mỗi request của bốn phép đọc đối chiếu `/health`: chưa đo.** Production DOWN tới QUE-06 nên không đo được; `17-MEASUREMENTS.md` ghi "chưa đo", không ghi "không đáng kể". Đo lại sau khi service lên | 17 | chờ |

## C. Phase bị chặn cứng bởi A

| Phase | Chặn bởi |
|---|---|
| 15 Photo Pipeline Integrity | A-4 (PHO-01 ← MEA-02) |
| 16 Queue Safety & Scope | A-1, A-5 (BTH-05 ← MEA-01, BTH-06 ← MEA-04) |
| 19 Docs, Runbook & Cleanup | A-1 (DOC-01 ← MEA-01) |
| 20 Live-Booth Validation Gate | tất cả 13-19 |

## D. Trạng thái host do v1.1 tạo ra — đừng phá khi chạy phase sau

| Thứ | Ai tạo | Vì sao load-bearing |
|---|---|---|
| Dòng `PATH=/usr/local/bin:/usr/bin:/bin` ở **đầu** crontab | Phase 14, OPS-04 | `/usr/bin/node` là **v25.9.0**, `better-sqlite3` build cho **v24.15.0** (`NODE_MODULE_VERSION 141` vs `137`). Không có dòng này thì backup chết mỗi 15 phút mà không ai biết. Gán env của cron áp cho các job SAU nó, nên một dòng `PATH=` thứ hai đặt phía trên entry `*/15` cũng gây hậu quả y vậy |
| Entry crontab `*/15 * * * *` → `npm --prefix mirror-request run db:backup` | Phase 14, OPS-04 | Backup tự động. 13-05 thêm dòng watchdog phải **THÊM** chứ không ghi đè: `crontab -l \| { cat; echo '<dòng mới>'; } \| crontab -` |
| `/home/tsd/mirror-request-backups/` mode `700`, file `600` | Phase 14, OPS-04 | Chứa bản sao đầy đủ PII khách (225 đăng ký kèm tên/email/điện thoại, 23 `event_photo` kèm URL chia sẻ), tối đa 48 bản, cron làm mới mỗi 15 phút. Cùng `st_dev` với DB gốc — xem `B-1` |

13-05 đã được thêm một `<precondition>` và hai gate bảo toàn cho hai dòng crontab trên.

---
*Tạo 2026-10-04 khi Phase 13 dừng ở checkpoint booth.*
