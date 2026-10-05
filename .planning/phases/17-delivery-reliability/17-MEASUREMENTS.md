# Phase 17 — Số đo Delivery Reliability

## Quy ước ghi số đo

Theo khuôn của `14-MEASUREMENTS.md`: mỗi khoản là một mục `## <REQ-ID>`, mục chưa đo ghi rõ plan nào sẽ điền, và mỗi mục đã điền kết thúc bằng một dòng `**Quyết định:**`. File này do 17-01 tạo; 17-02, 17-04 và 17-05 bổ sung mục của mình.

Ba ràng buộc áp cho mọi mục:

- Chỉ ghi số đếm (`COUNT(*)`), không ghi giá trị cột nào của `registration`, `event_photo` hay `notification_record`.
- Không dán URL fotoshare, kể cả đã bỏ mã. Nếu cần nhắc, chỉ ghi **host** (`fotoshare.co`) và không ghi đường dẫn. `14-MEASUREMENTS.md` ghi hình dạng `https://fotoshare.co/i/<8 ký tự>`: con số 8 đó **sai**, token thật dài **7** ký tự (đo cả sáu dòng `failed`, 2026-10-05). Đường dẫn `/i/<token>` là bearer credential của ảnh một người thật.
- Không commit bản copy hay bản backup nào của DB. Chúng nằm ngoài repo và được xoá khi hết việc.

## Trạng thái production trước phase (17-01)

Ngày đo: 2026-10-05. Máy: host production Linux, user `tsd`. Service `mirror-service` KHÔNG chạy (`pm2 jlist` trả `[]`).

**`NOTIFY_WEBHOOK_URL` của production đang RỖNG.** Nguồn: **người dùng xác nhận 2026-10-05**, không phải số đo. Hook của môi trường chặn việc đọc `.env` và phase này không lách nó, nên đây là câu trả lời của người dùng chứ không phải điều tôi đã quan sát. (`.env.example` khai khoá này ở hai dòng — 8 và 28 — nên file đó không phải bằng chứng về production.)

Hệ quả, theo từng bước trong mã:

1. `sendPhotoLink()` kiểm `if (!this.webhookUrl) { warn; return; }` **trước** `enqueueNotification()`, nên khi khoá rỗng **không dòng `notification_record` nào được tạo**.
2. `buildHealthReport()` chỉ cảnh báo khi `notifications.failed > 0`; không có dòng nào thì con số đó vĩnh viễn là 0.
3. Vậy khách chưa bao giờ được thử gửi ảnh thì vô hình: trước OBS-03, **không bề mặt nào** trong hệ thống nói ra rằng không khách nào nhận được ảnh.
4. Sáu dòng `failed` trong `notification_record` là **lịch sử** từ 2026-08, thời còn receiver; chúng không phải trạng thái đang diễn ra. Cửa sổ 3 giây hôm nay không sinh thêm dòng nào, vì không dòng nào được tạo.

Baseline (đo trên bản copy ba file `.sqlite`/`-wal`/`-shm` mở `readonly`, DB gốc không bị mở):

| Đại lượng | Giá trị |
|---|---|
| `queued` / `queued_retries` / `total_retries` | 136 / 0 / 98 |
| `notification_record` | 11 dòng, trong đó 6 `failed` |
| `.sqlite` | 196608 byte |
| `-wal` | 0 byte |
| Số bảng | 13 |
| `schema_version` | chưa có trên production (xuất hiện lần đầu khi service được deploy lại với mã 14-05) |
| `mirror-request/data/backups/` | 23 file |
| Test baseline trước phase | 104 file / 1204 test, toàn bộ xanh |
| `pm2 jlist` | `[]` |

**Cảnh báo trước cho người vận hành.** Sau khi service được deploy lại với mã của phase này, `/health` sẽ đọc `degraded` và watchdog `/health` mỗi phút của OPS-02 (Phase 13) sẽ báo liên tục, cho tới khi operator đặt `NOTIFY_WEBHOOK_URL`. Đó là **kết quả đúng** của OBS-03 — production đang ở trạng thái không khách nào nhận được ảnh, và lần đầu tiên có một bề mặt nói ra — **không phải một lỗi mới** của Phase 17 và không phải hồi quy.

**Quyết định:** Phase 17 coi trạng thái "không khách nào nhận được ảnh" là điều kiện xuất phát, không phải hệ quả của phase. Số đo sau phase chỉ so được với bảng trên; mọi dòng `notification_record` sau này mà bảng này không có đều do phase hoặc do vận hành sau nó tạo ra. Production có receiver hay không là việc của operator, không phải của phase này.

## NOT-03 — cửa sổ retry (17-01)

Ngày đo: 2026-10-05. Cấu hình đổi ở `src/config.ts`; `notificationService.ts` và ba mệnh đề `WHERE` của `LocalStore` **không đổi một ký tự** (D-03).

| | Trước | Sau |
|---|---|---|
| `NOTIFY_MAX_RETRIES` | 2 | 6 |
| `NOTIFY_RETRY_BASE_DELAY_MS` | 1000 | 5000 |
| Các khoảng chờ | 1 s, 2 s | 5, 10, 20, 40, 80, 160 s |
| Tổng cửa sổ | 1 + 2 = **3 giây** | 5+10+20+40+80+160 = **315 giây** (≈ 5,25 phút) |
| Tổng số attempt | 3 | 7 |

Ý nghĩa của `NOTIFY_MAX_RETRIES` không đổi (số retry **sau** lần đầu, D-15), nên 6 cho 7 attempt, không phải 6.

**Bằng chứng là test loopback trên store thật, KHÔNG phải quan sát trên production** — production không có receiver (mục trên), nên cửa sổ retry không đo được ở đó và phase này không khẳng định đã đo. Bằng chứng gồm, trong `test/notification-retry-window.test.ts` (8 test, `LocalStore` thật ở file tạm + `http.Server` thật ở `127.0.0.1`, cổng egress `test/helpers/loopbackOnlyFetch.ts` chặn mọi host ngoài loopback):

- Một receiver huỷ socket 3 request đầu rồi trả 200: dòng kết thúc `delivered`, `attempts` > 3, receiver đếm đúng 4 request và 1 response 200, với **hai** instance `NotificationService` chạy sweep chồng nhau trên một store.
- Control: cấu hình CŨ (`maxRetries: 2`, `baseDelayMs: 1`) trên cùng receiver kết thúc `failed`, `attempts === 3`, `lastError === 'fetch failed'` — đúng chữ ký sáu dòng production 2026-08.
- Số học: sáu khoảng `dueAt` đọc lại từ chính store khớp 5/10/20/40/80/160 s (sai số ≤ 300 ms), tổng ≥ 300000 ms; lần fail thứ bảy là terminal.
- Hai dòng, claim chéo: sweep A giữ snapshot `[r1, r2]`, đỗ trong fetch của `r1`; sweep B lấy trọn `r2`; khi A đi tiếp tới `r2` trong snapshot đã cũ, `claimNotification(r2)` trả `false` và receiver đếm đúng 1 request cho `r2`.

**Giới hạn cần đọc kèm.** Receiver trong test chết 3 request chứ không chết "vài phút" theo thời gian thật (làm vậy mất ≥ 5 phút mỗi lần chạy); `baseDelayMs` ở test 1 là 5 ms. Hình dạng (dòng sống sót qua một outage và được gửi đúng một lần) được chứng minh bằng receiver thật, còn con số 5 phút được chứng minh bằng số học ở test 3 và bằng cổng tĩnh trên `config.ts`. Không có quan sát nào về độ trễ thật trên mạng.

**Một phát hiện về test hai dòng.** Plan mô tả claim chéo như thứ bắt được "predicate claim đã bị nới". Đo thật cho thấy điều đó **chưa đủ**: một dòng `delivered` giữ lại mốc lease mà lần claim của nó đã ghi vào `dueAt` (`saveNotification()` không đụng `dueAt` khi không được đưa giá trị), và `now` của sweep A được chốt trước lần claim của B, nên claim của A trên `r2` bị chặn bởi mệnh đề `dueAt <= ?` **một mình** — nới danh sách `status IN (...)` thêm `'delivered'` vẫn để test xanh (đã thử, test không đỏ). Test do đó kéo `dueAt` của `r2` về quá khứ giữa bước B và bước A (trạng thái mọi dòng `delivered` đạt tới khi lease hết hạn), để chỉ còn mệnh đề `status` đứng giữa khách và ảnh thứ hai. Sau đổi, nới danh sách đó làm test đỏ (`expected [ …(3) ] to deep equally contain { jobId: 'job-t6b', result: false }`), và bỏ mệnh đề `WHERE` của `enqueueNotification()` làm test 4 đỏ.

**Quyết định:** Tiêu chí 1 của ROADMAP đạt ở phần cửa sổ và phần "đúng một lần": mặc định cho 315 s trên 7 attempt (≥ 300000 ms), và một dòng thật phục hồi với `attempts` > 3 cùng đúng một POST 2xx kể cả khi hai sweep chồng nhau. **Chưa** đạt ở nghĩa "receiver production down vài phút rồi lên lại" — không có receiver production để quan sát, và test không chạy trong thời gian thật.

## NOT-04 — LIMIT của sweep (17-02)

Ngày đo: 2026-10-05. Phần store của NOT-04, CMS-08, OBS-01 và OBS-02 nằm trong `localStore.ts`; đây là plan duy nhất của phase này thêm SQL. Ba mệnh đề `WHERE` của `enqueueNotification()`, `getDueNotifications()` và `claimNotification()` **không đổi một ký tự** (`LIMIT ?` và `ORDER BY` được thêm bên ngoài mệnh đề `WHERE`).

### `LIMIT` của một vòng sweep

| | Trước | Sau |
|---|---|---|
| SQL | `ORDER BY dueAt ASC`, không `LIMIT` | `ORDER BY attempts ASC, dueAt ASC LIMIT ?` |
| `NOTIFY_SWEEP_LIMIT` | không có | 5 (khai ở 17-01, đọc ở `NotificationService`, không bao giờ ở `localStore.ts`) |
| Chặn trên một vòng với receiver treo | 20 dòng × 10 s = **200 s** (audit M6) | 5 × 10 s = **50 s** |
| Limit vô nghĩa (`0`, `-3`, `NaN`, `Infinity`, `undefined`) | không áp dụng | kẹp về 1, không bao giờ bỏ `LIMIT` |

Đo trên `LocalStore` thật + `http.Server` thật ở `127.0.0.1` nhận request và không bao giờ trả lời (`test/notification-sweep-limit.test.ts`, test 3): 20 dòng đến hạn, `sweepLimit: 5`, `fetchTimeoutMs: 60` → receiver nhận đúng **5** request (không phải 20), mười lăm dòng còn lại giữ nguyên `attempts = 0`. Thời gian vòng đo được ~300-360 ms (5 × 60 ms cộng ghi SQLite mỗi dòng); không giới hạn sẽ là 20 × 60 = 1200 ms. Đây là phép đo thời gian thật trên loopback, **không phải** quan sát trên production (production không có receiver).

`attempts ASC` đứng trước `dueAt ASC`: với `ORDER BY dueAt ASC` thuần, một dòng `attempts = 0` của khách vừa chụp đứng thứ 21/21 sau 20 dòng đã retry hai lần với `dueAt` cũ hơn và không nằm trong 5 dòng đầu; với thứ tự mới nó đứng đầu (test 4, và nó đỏ khi đổi lại thứ tự — đã thử). Không starvation (test 5): khi nhóm `attempts = 0` đã backoff, vòng kế tiếp phục vụ nhóm `attempts = 2`, rồi nửa còn lại.

Đánh đổi đã chấp nhận: thứ tự mới làm SQLite không dùng `idx_notification_status_due` cho bước sắp xếp. Chặn trên của chi phí là tập các dòng **non-terminal đã đến hạn** (mệnh đề `WHERE` lọc dòng terminal TRƯỚC khi sắp), tức bị chặn bởi số khách đang chờ gửi chứ không phải tuổi của bảng; vì vậy không thêm index `(status, attempts, dueAt)`.

### Bốn con số đối chiếu (nửa store — 17-04 sẽ đo lại qua `/health`)

Bản copy tạo bằng **chính script của 14-01**, không `cp`:

`BACKUP_SOURCE_PATH=/opt/mirror_request_dslrobooth/mirror-request/data/extension-service.sqlite BACKUP_DEST_DIR=<workdir>/db BACKUP_KEEP_COUNT=1 npm --prefix mirror-request run db:backup`

(`<workdir>` là `mktemp -d /tmp/p17-obs-XXXXXX`, ngoài repo và ngoài `data/backups/`; log `BACKUP_OK ... 196608`, `RESTORE_DRILL_OK`; `BACKUP_SAME_DEVICE` là cảnh báo cố hữu của OPS-04, không phải lỗi của phép đo này.) Bản copy được mở bằng một `LocalStore` rồi chạy bốn phép đọc, mỗi cửa sổ một hàng. Cùng mã, cùng dữ liệu:

| Cửa sổ | `completed` thiếu `notification_record` | `completed` thiếu `event_photo` | `pending_print` `resolved` + `photo_url IS NULL` | `completed` có `completed_at IS NULL` |
|---|---|---|---|---|
| Phủ dữ liệu 2026-08 (`completed_at` từ 1786031126865 đến 1787311077626, lùi/tiến thêm 1 ngày) | **33** | **20** | **12** | **0** |
| Mặc định của production hôm nay (`fromMs = now - 86_400_000`, `toMs = now - 300_000`, tức 24 giờ lùi, 5 phút grace) | **0** | **0** | **0** | **0** |

Hàng thứ hai là bằng chứng của D-06: 33 job lịch sử không ghim `/health` ở `degraded`, vì cửa sổ có cả hai cận (24 giờ lùi, 5 phút grace). 33 khớp audit H9 (42 job `completed` trừ 9 có `notification_record` = 33, audit dòng 1384) và 12 khớp tử số của "12/49" ở audit C4′. Tôi **không** tìm thấy một số của audit để đối chiếu với 20 (thiếu `event_photo`), nên không khẳng định nó khớp. `EXPLAIN QUERY PLAN` trên bản copy (đo lại lần hai sau khi đổi index sang partial, xem dưới; số 33/20/12/0 và 0/0/0/0 giống hệt lần đầu): `SEARCH j USING COVERING INDEX idx_queue_job_status_completed_at (status=? AND completed_at>? AND completed_at<?)` cho phép đọc có cửa sổ, và `SEARCH queue_job USING COVERING INDEX idx_queue_job_status_completed_at (status=? AND completed_at=?)` cho phép đọc thứ tư — index mới được dùng.

**Index là PARTIAL (`WHERE status = 'completed'`), và đó là điều đo được chứ không phải thiết kế trước.** Bản đầu là `(status, completed_at)` thuần như plan viết. Chạy cả suite thì `test/queue-length-count.test.ts` ("reads through the index rather than scanning the table") đỏ: `SELECT COUNT(*) FROM queue_job WHERE status = 'queued'` — truy vấn của nhịp 4 Hz — đã chuyển sang `idx_queue_job_status_completed_at`, vì nó là một index *covering* thứ hai cùng cột dẫn `status`. Cùng chi phí (vẫn `SEARCH`, không `SCAN`) nhưng là một đổi kế hoạch trên truy vấn nóng nhất của service do một index thêm cho truy vấn mỗi phút. Giới hạn vào dòng `completed` thì nó không thể phục vụ truy vấn nào không nói `status = 'completed'`: kế hoạch của `count queued`, `next queued`, `queued list` và `position` đo lại đều vẫn dùng `idx_queue_job_status_queued_at`, như trước. Index partial cũng nhỏ hơn và không tốn công ghi cho các chuyển trạng thái `queued`/`in_progress` mà đường 4 Hz ghi.

Chỉ ghi số đếm; bản copy mang đầy đủ PII của 225 khách và đã **xoá** khi xong (`/tmp/p17-obs-*` không còn). DB gốc: `.sqlite` 196608 byte, `-wal` 0 byte, `data/backups/` 23 file — không đổi.

**Phát hiện đo được nên ghi.** Một mutation trên mã thật đã thử cho từng khẳng định: bỏ cận trên, bỏ cận dưới, mở `status` sang `failed/no_photo/queued`, bỏ `photo_url IS NULL`, bỏ index — mỗi lần đúng test liên quan đỏ. Riêng bài học của 17-01 (test claim chéo không bắt được `status IN` bị nới vì `dueAt <= ?` chặn trước): test 6b của `notification-operator-requeue.test.ts` kéo `dueAt` của dòng đã `delivered` về quá khứ giữa hai sweep, và nới `claimNotification()` thêm `'delivered'` làm nó đỏ — đã thử.

**Quyết định:** `LIMIT ?` vô điều kiện (5 mặc định) thay cho truy vấn không giới hạn: một vòng sweep với receiver treo bị chặn ở 50 giây, không phải 200, và dòng `attempts = 0` đi trước. Cửa sổ đối chiếu mặc định của 17-04 là 24 giờ lùi / 5 phút grace; cả hai cận nằm trong `WHERE`. `idx_queue_job_status_completed_at` nằm trong `createIndexes()`; không thêm index cho `pending_print`, không thêm cột, `MIGRATIONS` còn 20 entry.

## OBS-01/OBS-02 — đối chiếu trên bản copy (17-04)

17-04 BASE: a42381170017584b69eb208f9d0b7de37588995e

Ngày đo: 2026-10-05. Đo **qua `/health`**, tức qua `buildHealthReport()` trong tiến trình, trên một bản copy; 17-02 đã đo bốn phép đọc ở tầng store, mục này đo lại chúng ở tầng mà tiêu chí 4 nói tới. Trước khi tạo bản copy, hai quan sát độc lập cùng nói production đang tắt: `pm2 jlist` không có `mirror-service` và `:3002` bị refuse.

Bản copy tạo bằng **chính script của 14-01**, không `cp`:

`BACKUP_SOURCE_PATH=/opt/mirror_request_dslrobooth/mirror-request/data/extension-service.sqlite BACKUP_DEST_DIR=<workdir>/db BACKUP_KEEP_COUNT=1 npm --prefix mirror-request run db:backup`

(`<workdir>` là `mktemp -d /tmp/p17-health-XXXXXX`, ngoài repo và ngoài `data/backups/`; log `BACKUP_OK ... 196608`, `RESTORE_DRILL_OK`; `BACKUP_SAME_DEVICE` là cảnh báo cố hữu của OPS-04.) Bản copy đọc ra: `queue_job` 220 (`completed` 42, `queued` 136), `notification_record` 11 (6 `failed`), `registration` 225, `event_photo` 23, `pending_print` 49. Hàng chờ trên bản copy: `queued=136 queued_retries=0 total_retries=98`, đúng baseline. `completed_at` của job `completed` từ 1786031126865 đến 1787311077626.

### Hai hàng, cùng mã, cùng dữ liệu, cùng đồng hồ thật

`now = 1791180803077` (đồng hồ thật, một giá trị cho cả hai hàng). Hai hàng khác nhau ở **đúng một giá trị cấu hình**, `HEALTH_RECONCILE_LOOKBACK_MS`; `HEALTH_RECONCILE_GRACE_MS` là 300000 ở cả hai. Cả hai hàng đặt `NOTIFY_WEBHOOK_URL` và `ALERT_WEBHOOK_URL` thành một URL loopback, để hai cảnh báo của OBS-03 và NOT-05 không lẫn vào phép đếm.

| Hàng | `HEALTH_RECONCILE_LOOKBACK_MS` | `completed` thiếu `notification_record` | `completed` thiếu `event_photo` | `pending_print` `resolved` + `photo_url IS NULL` | `completed` không có `completed_at` | Cảnh báo đối chiếu | `status` |
|---|---|---|---|---|---|---|---|
| A | **5236076212** (tính bằng `now - 1786031126865 + 86_400_000`, ≈ 60,6 ngày; không hardcode vì nó đổi theo ngày chạy) | **33** | **20** | **12** | **0** | 3 | `degraded` |
| B | **86400000** (mặc định) | **0** | **0** | **0** | **0** | 0 | `degraded` (xem dưới) |

**Vì sao phải hai hàng.** Tiêu chí 4 của ROADMAP đòi `/health` *báo* 33 / 20 / 12 trên bản copy production, mà dữ liệu đó trải từ 2026-08-06 đến 2026-08-21. D-06, và chính ghi chú 2 của ROADMAP cho phase này, đòi lookback có giới hạn để 33 job lịch sử không ghim `/health` ở `degraded` vĩnh viễn. Ở cửa sổ **mặc định** (24 giờ lùi), với dữ liệu tháng Tám và đồng hồ tháng Mười, hai yêu cầu không thể cùng đúng: số báo được là 0. Hàng A đạt tiêu chí 4 bằng một **cấu hình mà người vận hành đặt được thật** (một lookback đủ rộng), không bằng một đồng hồ giả. Hàng B **là** bằng chứng của D-06: cùng mã, cùng dữ liệu, `0 / 0 / 0 / 0`. Sự khác nhau giữa hai hàng chính là phép chứng minh rằng cửa sổ có giới hạn, không phải một câu nói rằng nó có.

**Đây là một diễn giải lại tiêu chí 4, không phải một pass thẳng.** Tiêu chí 4 như viết ("`/health` báo ... với con số đo được trên bản copy production") chỉ đạt ở cấu hình của hàng A. Ở cấu hình mặc định, thứ đạt được là D-06. Hai điều này được phép cùng tồn tại chỉ vì chúng khác nhau ở một khoá cấu hình; ai đọc "đạt" mà bỏ cụm "ở lookback phủ 2026-08" là đang đọc sai.

**Hàng B vẫn `degraded`, và không phải vì đối chiếu.** Chính cảnh báo còn lại là `6 photo notification(s) have permanently failed after exhausting their retries`: sáu dòng `failed` của 2026-08 (mục "Trạng thái production trước phase"). Chúng là lịch sử nhưng `notifications.failed > 0` không có cửa sổ, nên chúng **ghim `/health` ở `degraded` cho tới khi được gửi lại hoặc xoá**. Đây là điều cần người dùng biết: D-06 đã giữ 33 dòng đối chiếu ra khỏi trang, nhưng trang vẫn không xanh sau deploy, vì sáu dòng này (cùng hai khoá webhook rỗng). CMS-08 (17-05, gửi lại) là đường đưa sáu dòng đó về `delivered`; mục này không đổi cảnh báo `failed` (ngoài phạm vi 17-04).

### Phần lịch sử `pending_print`

12 trên 49 dòng `pending_print` là `resolved` với `photo_url IS NULL` (chữ ký C4' của audit: upload về muộn gán sai khách), một trong 12 dòng có `approved_by='printing'`. Cả 12 nằm ngoài cửa sổ mặc định và chỉ hiện ở hàng A. Một dòng *mới* rơi vào trạng thái này sẽ hiện trong 24 giờ kể từ `resolved_at`: đủ cho một sự kiện, và PHO-* của Phase 15 là nơi đóng nguyên nhân.

**Một khoảng trống đã nêu, vẫn mở.** Trong ba số 33 / 20 / 12, chỉ **33** (42 `completed` trừ 9 có `notification_record`, audit H9) và **12** (tử số của 12/49, audit C4') có nguồn trong audit để đối chiếu. **20** (thiếu `event_photo`) không có số nào của audit để so; tôi không suy ra một nguồn cho nó.

### Chi phí và cảnh báo trước

- **Chi phí mỗi lần gọi `/health` của bốn phép đọc thêm: chưa đo.** Service production đang DOWN và phải ở yên cho tới QUE-06, nên không có request thật nào để đo, và watchdog `/health` mỗi phút của OPS-02 chưa chạy trên mã này. Điều có được là một chặn trên lập luận, không phải một phép đo: ba phép có cửa sổ dùng `idx_queue_job_status_completed_at` hoặc quét `pending_print` 49 dòng (17-02 đo `EXPLAIN QUERY PLAN`), phép thứ tư là `COUNT` trên predicate theo `status`. Không ghi "không đáng kể".
- **Sau deploy `/health` sẽ đọc `degraded` và watchdog mỗi phút của OPS-02 sẽ báo liên tục**, vì `ALERT_WEBHOOK_URL` rỗng (cảnh báo mới của plan này, nửa vận hành của NOT-05), `NOTIFY_WEBHOOK_URL` rỗng (OBS-03, 17-01), và sáu dòng `failed` lịch sử. Đó là kết quả **đúng** của phase, không phải một hồi quy: ba điều đó đều đang đúng trên production và hôm nay không bề mặt nào nói ra.
- Chỉ ghi số đếm; bản copy mang PII của 225 khách và đã xoá khi xong. DB gốc: `.sqlite` 196608 byte, `-wal` 0 byte, `data/backups/` 23 file; `pm2 jlist` là `[]`.

**Quyết định:** Tiêu chí 4 đạt tới đâu: **`/health` báo 33 / 20 / 12 / 0 và `degraded` ở cấu hình lookback phủ 2026-08 (hàng A, 5236076212 ms), và 0 / 0 / 0 / 0 ở cấu hình mặc định (hàng B)** — một diễn giải lại có chủ ý, vì ở cửa sổ mặc định tiêu chí và D-06 mâu thuẫn. Phần "một job vừa `completed` mili-giây trước không gây báo động giả" và "không dòng nào trong cửa sổ bị bỏ" đạt bằng test trên store thật (`test/health-reconciliation.test.ts`), không bằng phép đo này. Chi phí mỗi request chưa đo. `/health` trên production vẫn `degraded` sau deploy dù đối chiếu im lặng, vì sáu dòng `failed` lịch sử và hai khoá webhook rỗng.

## CMS-08 — gửi lại trên bản copy (17-05)

17-05 BASE: 2e539c377570a6bb07a244845351f48e2e8819ca

Ngày đo: 2026-10-05. Đo **in-process** trên bản copy, qua một `createCmsRouter` thật (đăng nhập thật bằng `POST /cms/login`) cộng `LocalStore` thật và `NotificationService` thật. Service production DOWN suốt phép đo (`pm2 jlist` là `[]`, cổng 3002 không ai nghe — hai quan sát độc lập trước khi bắt đầu).

Bản copy tạo bằng chính script của 14-01, ba lần (mỗi lần chạy một bản mới để dòng luôn là `failed` nguyên trạng), không `cp`:

`BACKUP_SOURCE_PATH=/opt/mirror_request_dslrobooth/mirror-request/data/extension-service.sqlite BACKUP_DEST_DIR=<workdir>/db<N> BACKUP_KEEP_COUNT=1 npm --prefix mirror-request run db:backup`

(`<workdir>` là `mktemp -d /tmp/p17-cms08-XXXXXX`, ngoài repo và ngoài `data/backups/`; mỗi lần `BACKUP_OK ... 196608` và `RESTORE_DRILL_OK`; `BACKUP_SAME_DEVICE` là cảnh báo cố hữu của OPS-04.) Bản copy đọc ra `notification_record` 11 dòng: 5 `delivered`, 6 `failed` với `attempts = 3`, `lastError = 'fetch failed'`, cả 6 có `photoUrl`. Dòng được chọn: **`71NPPP54`** (một trong sáu jobId đã có trong ROADMAP).

### Ba lớp chặn egress — viết trước mọi lần chạy

| Lớp | Cơ chế | Nó là bằng chứng hay lời khai? |
|---|---|---|
| 1 | `installLoopbackOnlyFetch()` (17-01) bọc `globalThis.fetch`, NÉM LỖI cho mọi hostname ngoài `127.0.0.1`/`localhost`/`[::1]`, đếm `allowedCount`/`blockedCount` | Quan sát: con số do chính tiến trình đã chạy sinh ra |
| 2 | Script **từ chối khởi động**: đọc lại `NOTIFY_WEBHOOK_URL` mà `NotificationService` sẽ nhận, `new URL()` nó, `process.exit(1)` nếu hostname không thuộc tập loopback — **trước** khi mở DB hay dựng service | Quan sát: xem bảng từ chối bên dưới |
| 3 | `photoUrl` của dòng trên bản copy ghi lại thành `http://127.0.0.1:<cổng>/resend-probe.jpg`, để `resolveDisplayableImageUrl()` thoát ở dòng 70 (`DIRECT_IMAGE_PATH`) **trước khi có request nào được tạo** | Quan sát: `blockedCount` là 0 |

**Vì sao lớp 3 là bắt buộc.** `attemptDelivery()` gọi `resolveDisplayableImageUrl()` ở dòng 147, **trước** webhook `fetch` ở dòng 165, và `resolveImageUrl.ts` dòng 76 là một `doFetch(url, { redirect: 'follow' })` thật tới chính `photoUrl`. Cả sáu dòng thật là `fotoshare.co/i/<7 ký tự>` không có phần mở rộng ảnh, nên một webhook trỏ cổng chết **không** chặn đường này: một sweep sẽ gửi một GET thật tới `fotoshare.co` mang bearer capability của một khách. Lớp 1 không thấy các hop redirect bên trong undici (giới hạn đã ghi trong header của helper) — đó là lý do lớp 3 không thừa: không có request đầu tiên thì không có chuỗi redirect để bỏ sót.

**Thay thế được khai báo, không phải gieo dữ liệu giả.** Chỉ `photoUrl` bị đổi, và chỉ trên bản copy: host gốc là **`fotoshare.co`** (đường dẫn có dạng `/i/<7 ký tự>` — token không được ghi vào file này), URL thay vào có host `127.0.0.1`, kết thúc `resend-probe.jpg`. Danh tính của dòng (jobId thật, `status='failed'`, `attempts=3`, `lastError='fetch failed'`, `registration` thật với tên thật) giữ nguyên.

**Phép từ chối khởi động (lớp 2) — chạy thật, bốn URL, trước khi chạm bất cứ thứ gì** (đường dẫn DB truyền vào là một file không tồn tại để chứng minh nó thoát trước khi mở DB):

| URL webhook đặt cho script | Kết quả |
|---|---|
| `https://example.invalid/hook` | `REFUSED_TO_START: webhook hostname "example.invalid" is not loopback`, exit 1 |
| `http://127.0.0.1.evil.invalid/x` (tiền tố `127.0.0.1` nhưng là host khác) | `REFUSED_TO_START ... "127.0.0.1.evil.invalid" is not loopback`, exit 1 |
| `http://[::2]:1/x` (IPv6 loopback giả) | `REFUSED_TO_START ... "[::2]" is not loopback`, exit 1 |
| rỗng (khoá webhook không có giá trị) | `REFUSED_TO_START: NOTIFY_WEBHOOK_URL is not a parseable URL`, exit 1 |

**Đối chứng của lớp 1 — `blockedCount` có khả năng khác 0 trong chính pipeline này.** Trên một bản copy thứ ba, `photoUrl` được đổi thành một URL không-loopback, không phần mở rộng ảnh, với host `blocked-probe.invalid` (TLD `.invalid` không bao giờ phân giải; không phải `fotoshare.co`, không có token thật). Kết quả: `Image resolve for 71NPPP54: fetch failed (loopbackOnlyFetch: refused a request to non-loopback host "blocked-probe.invalid")`, `EGRESS allowedCount=1 blockedCount=1 blockedHosts=["blocked-probe.invalid"]`. Tức là nếu lớp 3 không có, đường dòng 147 **sẽ** chạm helper và bị chặn; vì vậy `blockedCount = 0` ở hai lần chạy dưới đây nghĩa là "không request nào được thử", không phải "helper mù".

### Hai lần chạy

Lệnh (từ một thư mục trống, `env -i` để `getConfig()` không đọc `.env`, khoá webhook đặt tường minh; `dotenv` không ghi đè biến đã có):

- Lần một: `NOTIFY_WEBHOOK_URL=http://127.0.0.1:1`
- Lần hai: `NOTIFY_WEBHOOK_URL=http://127.0.0.1:35627` (cổng ephemeral, receiver capture do chính script dựng)

Mỗi lần: đăng nhập → `GET /cms/notifications` (200, có dòng) → `GET /cms/notifications/resend?job=71NPPP54` (200; nêu tên khách; nói `attempts` sẽ đặt lại về 0; tuổi ảnh **52 ngày**; không có URL nào trên trang; GET không ghi gì) → `POST /cms/api/notifications/resend` (200, `{"requeued":true}`) → `NotificationService.sweep()`.

| | `attempts` trước | sau `POST` | sau sweep | `status` cuối | `lastError` | request tới receiver | `allowedCount` | `blockedCount` |
|---|---|---|---|---|---|---|---|---|
| Lần một (cổng chết `127.0.0.1:1`) | 3 | 0 (`retrying`) | **1** | `retrying` (đã đi tới receiver, thất bại, có backoff) | `fetch failed` | 0 (không ai nghe để đếm; `allowedCount = 1` là một lần thử tới `127.0.0.1:1`) | 1 | **0** |
| Lần hai (receiver capture loopback) | 3 | 0 (`retrying`) | **1** | `delivered` | (xoá) | **đúng 1**, tập khoá `guestName,jobId,mode,photoUrl,timestamp` (đúng năm khoá) | 1 | **0** |

Lần hai chạy sweep chồng nhau bằng **hai instance** `NotificationService` chia nhau MỘT store (`Promise.all` bốn sweep, rồi một sweep nữa), vì với một instance cờ `sweeping` biến sweep thứ hai thành no-op và phép thử xanh rỗng. Receiver vẫn nhận **đúng 1** request. Giới hạn của phép này, nói thẳng: hai sweep đầu của `Promise.all` chạy phần đồng bộ (đọc due, `claimNotification`) nối tiếp nhau trước khi `await` đầu tiên, nên sweep thứ hai thấy hàng đã bị claim; cái giữ bất biến là predicate SQL của `claimNotification()` (đã có test riêng từ 17-01), không phải phép đo này. Năm dòng `failed` còn lại của bản copy vẫn `failed` với `attempts = 3` sau cả hai lần (`failed_after = 5`): sweeper không chạm chúng.

Body của lần hai chứa tên thật và URL ảnh của một khách thật nên **không được in và không được ghi ra file**: receiver chỉ đếm request và so tập khoá. Script đo, ba bản copy và `logs/` của nó nằm trong `<workdir>` / scratchpad; `rm -rf /tmp/p17-cms08-*` đã chạy, script xoá, không commit.

### Production sau phép đo

`pm2 jlist` là `[]`; cổng 3002 không ai nghe; `.sqlite` 196608 byte, `-wal` 0 byte; `data/backups/` 23 file; hàng chờ `queued=136 queued_retries=0 total_retries=98`; `notification_record` 11 dòng với 6 `failed` (`attempts=3`, `lastError='fetch failed'`) và 5 `delivered`; không còn `/tmp/p17-cms08-*`.

### Những gì phép đo này KHÔNG chứng minh

- **Nút chưa bao giờ được một con người bấm trên CMS production.** Service production DOWN và phải DOWN tới QUE-06 (Phase 16), nên không ai bấm được nó ở phase này. Bằng chứng là `supertest` trên `createCmsRouter` thật (`test/cms-notification-resend.test.ts`, 21 test) cộng phép đo in-process này trên bản copy. Việc một operator thật mở `/cms/notifications` trên màn hình thật, đọc tên khách và bấm là việc của UAT.
- **`resolveDisplayableImageUrl()` không được chạy trên host thật.** Vì lớp 3, đường dòng 147 thoát ở `DIRECT_IMAGE_PATH`; phép đo chứng minh chuỗi CMS → `requeueFailedNotification()` → sweeper → webhook, không chứng minh việc phân giải trang chia sẻ `fotoshare.co`.
- **Production hôm nay có `NOTIFY_WEBHOOK_URL` rỗng** (người dùng xác nhận 2026-10-05, CONTEXT.md). `NotificationService.start()` vẫn chạy sweeper khi khoá đó rỗng, và `attemptDelivery()` gọi `fetch(this.webhookUrl)` (dòng 170). Đọc từ mã, **không đo**: nếu một operator bấm "Gửi lại ảnh" khi khoá còn rỗng thì dòng được re-arm về `attempts = 0`, sweeper thử `fetch` tới một URL rỗng, thất bại, và sau `NOTIFY_MAX_RETRIES + 1` lần dòng lại về `failed` mà không ảnh nào đi tới ai. Trang xác nhận không biết khoá có được đặt hay không. Cửa này chỉ hữu ích sau khi `NOTIFY_WEBHOOK_URL` được cấu hình (OBS-03 sẽ nói ra sự im lặng đó trên `/health`).

**Quyết định:** Tiêu chí 5 đạt tới đâu: **đạt ở mức đo được không cần người — một `notification_record` `failed` THẬT (`71NPPP54`, `attempts=3`, `fetch failed`, 52 ngày tuổi) được đưa về `retrying`/`attempts=0` từ CMS qua một cửa có xác nhận, được gửi đúng 1 lần tới một receiver loopback (`delivered`, `attempts=1`, năm khoá), và đi hết đường nhưng không tới đâu khi receiver là cổng chết (`attempts` 0 → 1, `fetch failed`); `blockedCount = 0` ở cả hai lần, `blockedCount = 1` ở đối chứng.** Không đạt: nút chưa từng được một con người bấm trên production (UAT, sau QUE-06), và chưa có phép đo nào trên phân giải `fotoshare.co` thật. Không dòng nào trong sáu dòng production được động tới.
