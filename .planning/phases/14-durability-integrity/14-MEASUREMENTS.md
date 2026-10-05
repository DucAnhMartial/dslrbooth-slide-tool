# Phase 14 — Số đo Durability & Integrity

## Quy ước ghi số đo

Theo khuôn của `13-MEASUREMENTS.md`: mỗi khoản là một mục `## <REQ-ID>`, mục chưa đo ghi `CHƯA ĐO`, mỗi mục kết thúc bằng một dòng `**Quyết định:**`. File này do 14-01 tạo; 14-03, 14-04, 14-05, 14-06 và 14-07 bổ sung mục của mình.

Ba ràng buộc áp cho mọi mục:

- Chỉ ghi số đếm (`COUNT(*)`), không ghi giá trị cột nào của `registration` hay `event_photo`.
- Không dán URL fotoshare, kể cả đã bỏ mã: hình dạng duy nhất được phép là `https://fotoshare.co/i/<8 ký tự>`.
- Không commit bản copy hay bản backup nào của DB. Chúng nằm ngoài repo và được xoá khi hết việc.

## OPS-04 — Backup DB tự động

Ngày đo: 2026-10-04 (UTC 06:52–06:53). Máy: host production Linux, user `tsd`. Service `mirror-service` KHÔNG chạy trong suốt lần đo (`pm2 jlist` trả `[]`, cổng 3002 từ chối kết nối).

**Cơ chế đã chạy được.** `npm --prefix mirror-request run db:backup` mở DB gốc bằng `{ readonly: true }`, chạy `VACUUM INTO` sang `<tên>.partial`, xác minh bản đó, ghi manifest rồi mới đổi tên thành `.sqlite`, sau đó xoay vòng và khôi phục thử. Output của một lần chạy thật (đường dẫn rút gọn):

```
BACKUP_SAME_DEVICE source st_dev=64768 dest st_dev=64768: the destination is on the same disk as the database, so the "another disk or host" half of OPS-04 is NOT met
BACKUP_OK …/extension-service.2026-10-04T06-52-45-792Z.sqlite 184320
BACKUP_ROTATED 0 1
RESTORE_DRILL_OK extension-service.2026-10-04T06-52-45-792Z.sqlite
```

### Đích đến và đĩa

- `BACKUP_DEST_DIR` thực tế đã dùng: `/home/tsd/mirror-request-backups` (default của `config.ts`, nằm ngoài repo và ngoài `mirror-request/data/`). Mode thư mục: `700`.
- `st_dev` của DB gốc (`mirror-request/data/extension-service.sqlite`): **64768**. `st_dev` của đích: **64768**. Hai số trùng nhau.
- `findmnt` trên host chỉ có **hai** filesystem ext4: `/` (`/dev/mapper/ubuntu--vg-ubuntu--lv`, `st_dev` 64768) và `/boot` (`/dev/sda2`, `st_dev` 2050, 1.9G, không phải chỗ cho dữ liệu). Không đĩa thứ hai, không NFS/SMB, không USB.
- Dung lượng `/` lúc đo: 96G, đã dùng 84G, còn 7.3G (93%). Plan ghi 8.2G; còn ít hơn 0.9G so với lúc lập plan. 48 bản × ~184 KB ≈ 8.6 MB nên giới hạn này chưa đáng lo, nhưng đĩa đang đầy 93%.

### Bản backup mới nhất

- Tên: `extension-service.2026-10-04T06-52-45-792Z.sqlite`
- Kích thước: 184320 byte. Mode: `600` (thư mục chứa `700`).
- `journal_mode` của nguồn: `wal`; `synchronous` của nguồn: `1` (NORMAL). `journal_mode` của bản backup: `delete`, một file, không sidecar `-wal`/`-shm`.
- Sáu số dòng trong manifest:

| Bảng | Số dòng |
|---|---|
| `registration` | 225 |
| `queue_job` | 220 |
| `processed_id` | 224 |
| `notification_record` | 11 |
| `event_photo` | 23 |
| `pending_print` | 49 |

`registration = 225` và `queue_job = 220` khớp số đọc được cùng cả WAL; một bản `cp` chỉ file `.sqlite` cho `159` và `153` (đo trước đó, vẫn qua `integrity_check`). Nguồn không đổi sau khi backup: DB 155648 byte, WAL 4120032 byte, baseline hàng chờ `queued=136 queued_retries=0 total_retries=98`.

### Chu kỳ và giữ lại

- Cron đã cài: `*/15 * * * *` (mỗi 15 phút), output nối vào `mirror-request/logs/db-backup.log` kèm `2>&1`. Chọn 15 phút vì đó là đầu thưa của khoảng 5–15 phút mà audit § C3 đề xuất cho giờ sự kiện.
- `BACKUP_KEEP_COUNT` = 48 (default) nên lịch sử là 48 × 15 phút = 12 giờ, đủ một ngày sự kiện.
- **Crontab cần một dòng `PATH=/usr/local/bin:/usr/bin:/bin`.** Đo trong môi trường giống cron: với `PATH=/usr/bin:/bin`, lệnh dùng `/usr/bin/node` (v25.9.0) thay vì `/usr/local/bin/node` (v24.15.0) mà `better-sqlite3` đã được build cho, và script chết với `NODE_MODULE_VERSION 137 … requires 141`. Lỗi đó vẫn vào `logs/db-backup.log` nhờ `2>&1` nên không im lặng, nhưng backup sẽ không bao giờ chạy được. Dòng `PATH=` là dòng crontab đầu tiên; 13-05 thêm entry `/health` phía dưới và không được xoá nó.
- `logs/db-backup.log` tăng khoảng vài trăm byte mỗi lần chạy (khoảng 60 KB/ngày); chưa có xoay vòng riêng cho file này.

### Điểm hồi phục

Điểm hồi phục gần nhất của toàn bộ state nghiệp vụ **không còn là 2026-08-21** (bản chép tay cùng đĩa, chưa ai thử khôi phục). Nay là `2026-10-04T06:52:45Z`, và mỗi chu kỳ tự khôi phục bản mới nhất vào một thư mục tạm, so sáu số dòng với manifest của chính nó rồi xoá thư mục đó (`RESTORE_DRILL_OK`). Đây là nửa đo được của tiêu chí 3.

**Quyết định:** Cơ chế OPS-04 đã xanh: bản backup nhất quán gồm cả WAL, mode `600` trong thư mục `700`, đích ngoài repo, giữ 48 bản, khôi phục thử mỗi chu kỳ, cron `*/15` đã cài. Nửa **"ra đĩa hoặc host khác" của tiêu chí 3 CHƯA ĐẠT**: `st_dev` của đích và của nguồn trùng nhau (64768) vì host chỉ có một filesystem dữ liệu, nên mất đĩa `/` là mất cả DB lẫn mọi bản backup. Việc đó cần operator cấp một đích trên filesystem hoặc host khác rồi chạy lại `db:backup` tới khi in `BACKUP_OFF_DEVICE`; nó được theo dõi ở `.planning/UAT-PENDING-v1.1.md` § B, dòng `B-1`. Không đóng OPS-04 hoàn toàn khi `B-1` còn `chờ`.

## STO-07 — write transaction vô điều kiện của tick()

Ngày đo: 2026-10-04 (UTC 07:05–07:15). Máy: host production Linux, user `tsd`. Service `mirror-service` KHÔNG chạy trong suốt lần đo (`pm2 jlist` trả `[]`, cổng 3002 từ chối kết nối). Các số dưới đây lấy từ một instance TÁCH BIỆT (D-05), không từ service production.

### Cách đo

- Bản copy: `/tmp/claude-1000/-opt-mirror-request-dslrobooth/93fd46f5-6363-41fd-9710-7927a1a7481c/scratchpad/sto07-pkg9RI/db/extension-service.2026-10-04T07-05-27-475Z.sqlite`, tạo bằng `npm run db:backup` (`VACUUM INTO`), không `cp`. Đọc ra `registration = 225`, `queue_job = 220`, `queued = 136`, `pending_print = 49` với `awaiting = 0` và 0 dòng `awaiting` quá hạn; 0 ứng viên của `getJobsAwaitingNoPhotoClose()`; `notification_record` chỉ có `delivered = 5`, `failed = 6` (không dòng nào tới hạn để gửi). Bản copy bị xoá ở cuối plan.
- Instance chạy `src/index.ts` thật, cổng `3099`, `HOST=127.0.0.1`, `NODE_ENV=staging`, `AGENT_WS_TOKEN` dùng một lần, `DB_USER` rỗng (`DB poller skipped: DB_USER not configured`), `NOTIFY_WEBHOOK_URL` rỗng. Chạy với cwd là một thư mục trống (không có `.env`) nên không đọc secret thật nào; thêm `DB_HOST=127.0.0.1 DB_PORT=1` vì view probe KHÔNG tự tắt khi `DB_USER` rỗng (lần thử đầu nó đã mở một kết nối MySQL tới host thật và bị `ER_ACCESS_DENIED_ERROR`; từ đó nó chỉ nhận `ECONNREFUSED` cục bộ).
- Khởi động DƯỚI `strace -f -c -e trace=fcntl` (`ptrace_scope = 1`). Mỗi lần chạy: chờ `/health` trả lời, +5 giây cho startup lắng (`queue.recover()`), rồi +0 giây (A) hoặc +10 giây (B), rồi `kill -TERM` đúng pid node. Một lần chạy khởi động nóng (không tính) để DB copy đã ở WAL. A và B mỗi cái chạy 2 lần để ước nhiễu.
- `PRAGMA synchronous` đọc qua `LocalStore` thật trên bản copy: **`1`** (NORMAL), `journal_mode = wal`. Đúng như wave 2 đòi: 14-04 chưa chạy.

### Số đo TRƯỚC khi sửa (mã ở HEAD `ca46f5b`)

| Lần | A (+0 s) | B (+10 s) | B − A | (B − A) / 4 |
|---|---|---|---|---|
| 1 | 358 | 846 | 488 | 122 |
| 2 | 358 | 846 | 488 | 122 |

Hai lần giống hệt nhau, nên nhiễu giữa các lần chạy là 0 trên số `fcntl`.

### Hiệu chuẩn: `(B − A) / 4` là chặn trên LỎNG, không phải số write transaction

Hằng số 4 `fcntl` / write transaction 0 dòng của plan là đúng (đo lại: 49 `fcntl` ở N=0, 1649 ở N=400, tức 4,00 mỗi vòng `SELECT`+`UPDATE`-khớp-0-dòng trong `db.transaction`). Nhưng plan không đo ra rằng **một `SELECT` thuần cũng tốn `fcntl`**: cùng script chỉ với `SELECT COUNT(*)`, 49 ở N=0 và 849 ở N=400, tức **2,00 mỗi lần đọc** (khoá đọc của WAL trên `-shm`). Mỗi `tick()` ở HEAD chạy 4 lần đọc nữa ngoài write transaction (`getJobsAwaitingNoPhotoClose`, `getBoothCurrentJobId`, `getBoothState`, `getNextQueuedJob`), cộng notification sweep mỗi 3 giây đọc `getDueNotifications`.

Vì vậy `(B − A) / 4 = 122` là **chặn trên**, và nó lỏng gần gấp ba so với ~40: phần lớn `fcntl` của cửa sổ 10 giây là các lần ĐỌC. Khớp số học: 40 nhịp × (4 + 2 × 4 lần đọc) = 480, cộng ~8 từ notification sweep ≈ 488. Mô hình này (40 write transaction, ~164 lần đọc) khớp số đo, nhưng nó là suy luận từ hai hằng số đã hiệu chuẩn, không phải một phép đếm trực tiếp. Phép đếm trực tiếp số write transaction là proxy trong tiến trình của test `queue-tick-write-transaction.test.ts`.

**Quyết định:** số "hôm nay" của tiêu chí 5 đã được ĐO chứ không suy từ `4/giây × 10 giây`: cửa sổ 10 giây ở HEAD tốn **488 `fcntl`** trên một instance thật. Con số này CHƯA tự nó chứng minh "~40 write transaction"; nó chỉ nhất quán với 40 khi đi kèm hai hằng số hiệu chuẩn ở trên. Ý nghĩa của phép đo sau khi sửa phải đọc theo mô hình `Δ = −4·W + 2·G` (W write transaction bị bỏ, G lần đọc cổng thêm vào), không theo "về 0".

### Số đo SAU khi sửa (mã ở `8e592d8`), cùng instance, cùng bản copy, cùng file env

Trước mỗi cửa sổ, trên bản copy qua kết nối `{ readonly: true }`: `awaiting AND expires_at <= now` = 0, ứng viên của `getJobsAwaitingNoPhotoClose()` = 0 (nên cả hai sweep không có việc để GHI trong cửa sổ). Một lần chạy nóng (không tính) để index mới đã được tạo trên bản copy, nên lần khởi động của A'/B' không mang chi phí `CREATE INDEX`.

| | A (+0 s) | B (+10 s) | B − A | (B − A) / 4 (chặn trên) |
|---|---|---|---|---|
| Trước khi sửa (`ca46f5b`) | 358 | 846 | 488 | 122 |
| Sau khi sửa (`8e592d8`) | 320 | 728 | 408 | 102 |

A' và B' cũng chạy 2 lần và giống hệt nhau (320/728 cả hai lần), nên nhiễu giữa các lần chạy là 0.

**Mô hình, và vì sao 408 không phải là 0.** Hiệu `408 − 488 = −80` đúng bằng dự đoán `Δ = −4·W + 2·G` với W = 40 write transaction bị bỏ và G = 40 lần đọc cổng thêm vào (`−160 + 80`). Phần dư 408 `fcntl` KHÔNG phải write transaction: nó là các lần ĐỌC. Mỗi `tick()` vẫn chạy 4 lần đọc (`getJobsAwaitingNoPhotoClose`, `getBoothCurrentJobId`, `getBoothState`, `getNextQueuedJob`) cộng 1 lần đọc cổng mới, mỗi lần 2 `fcntl`; cộng notification sweep mỗi 3 giây. Plan quy phần dư cho notification sweep; đó là nguồn nhỏ (~8), nguồn lớn là các lần đọc của chính `tick()`. `(B' − A') / 4 = 102` vì thế là một chặn trên rất lỏng và KHÔNG được đọc là "102 write transaction". Chỉ số `fcntl` tổng không thể về 0 chừng nào `tick()` còn đọc.

### Phép đếm TRỰC TIẾP write transaction (đối chiếu thứ ba, ngoài plan)

Vì chặn trên ở trên lỏng, tôi tìm một chữ ký đếm thẳng được. Mỗi write transaction trên DB WAL lấy khoá ghi của WAL: `fcntl(…, F_SETLK, {l_type=F_WRLCK, l_start=120, l_len=1}) = 0` (byte 120 của `-shm`); một lần đọc thuần không lấy khoá đó. Hiệu chuẩn bằng script lặp 40 vòng: 40 write transaction cho 41 lần cấp khoá (1 lần dư là mở/đóng kết nối), 40 lần đọc thuần cho 1 lần (cũng chỉ là mở/đóng). Chạy lại instance DƯỚI `strace -f -tt -e trace=fcntl` và đếm lần cấp khoá đó chỉ trong cửa sổ 10,01 giây (sau 5 giây lắng):

| Mã | `fcntl` trong cửa sổ | Lần cấp khoá ghi WAL (= write transaction) |
|---|---|---|
| trước (`ca46f5b`, dựng từ `git archive`) | 488 | **40** |
| sau (`8e592d8`) | 403 | **0** |

488 khớp đúng B − A của lần đo `-c` trước; 403 so với 408 lệch 5 vì hai phép đo cắt cửa sổ ở hai thời điểm khác nhau (một bên theo tổng đời tiến trình, một bên theo mốc thời gian). Đây là phép đếm trực tiếp đầu tiên cho thấy "40 → 0" trên một tiến trình thật, và nó độc lập với mô hình ở trên.

### Số nhịp `tick()` trong cửa sổ (nửa mà `strace` không nói được)

Một `QueueService` thật, `LocalStore` thật trên file tạm, timer thật 250 ms, bảng `pending_print` rỗng, 10001 ms: **39 nhịp `tick()`** (đếm qua `getBoothState`, được gọi vô điều kiện), **39 lần đọc cổng**, **0 lần `expirePendingPrints`**. Test `queue-tick-write-transaction.test.ts` đòi ≥ 35 nhịp và ≥ 35 lần đọc cổng. Phép thử đảo: tạm bỏ dòng cổng khỏi `sweepPendingPrints()`, cùng cửa sổ cho **39** lần `expirePendingPrints` (đỏ), tức bản trước khi sửa mở 39 write transaction trong 10 giây và test phân biệt được hai bản.

**Quyết định:** tiêu chí 5, mệnh đề cuối, **ĐẠT** với ba bằng chứng độc lập: (1) trong tiến trình, 0 lần `expirePendingPrints` trên 39 nhịp sống; (2) trên strace, số lần cấp khoá ghi WAL trong cửa sổ 10 giây giảm từ 40 xuống 0; (3) tổng `fcntl` giảm 488 → 408 đúng như mô hình `−4·W + 2·G` dự đoán. Số "hôm nay" được ĐO, không suy từ `4/giây × 10 giây`: 40 write transaction trong 10 giây. `(B' − A') / 4 = 102` không về 0 và không phải số write transaction; phần dư là các lần đọc của `tick()` (4 lần đọc + 1 lần đọc cổng mỗi nhịp) cộng notification sweep, đã nêu ở trên thay vì làm tròn xuống 0. `PRAGMA synchronous` vẫn `1`: plan này không đổi nó (14-04).

## STO-02 — PRAGMA synchronous = FULL, và chi phí của nó

Ngày đo: 2026-10-04 (UTC 07:32–08:05). Máy: host production Linux, user `tsd`. Service `mirror-service` KHÔNG chạy trong suốt lần đo (`pm2 jlist` trả `[]`, cổng 3002 từ chối kết nối). Mọi DB ghi trong phép đo là file mới trong một thư mục tạm của phiên (cùng `st_dev` 64768 với DB production, vì host chỉ có một filesystem dữ liệu), đã xoá; DB production không bị mở read-write.

### Giá trị pragma, đọc qua CHÍNH kết nối `LocalStore` mở

Qua `LocalStore.pragmaSnapshot()` (đọc `PRAGMA` trên `this.db`, không qua kết nối khác, không qua CLI), trên một file đã được mở một lần rồi mở LẠI để nó đã ở WAL:

| | `synchronous` | `journal_mode` |
|---|---|---|
| trước 14-04 (đo 2026-10-04 trên DB production, readonly) | `1` (NORMAL) | `wal` |
| sau 14-04, `LocalStore` trên file đã ở WAL | **`2`** (FULL) | `wal` |
| control: kết nối `better-sqlite3` thô, `journal_mode = WAL`, không đặt `synchronous` | `1` (NORMAL) | `wal` |

Dòng control là thứ khiến hai dòng trên có nghĩa: build SQLite của `better-sqlite3` ở máy này vẫn mang `SQLITE_DEFAULT_WAL_SYNCHRONOUS=1`, nên `2` ở dòng giữa là do dòng `pragma('synchronous = FULL')` chứ không phải mặc định. Dòng đó nằm NGAY SAU `pragma('journal_mode = WAL')` (dòng 315 và 316 của `localStore.ts`). Một chi tiết đo được: trên một file MỚI, `LocalStore` cũng đọc `1` khi thiếu dòng pragma (RED của commit `1db4d10` đỏ ở cả hai test `synchronous`), vì `journal_mode = WAL` chạy trước khi pragma được đọc, nên file mới đã ở WAL ngay lúc đó. Test 1 và test 2 vì vậy chứng minh cùng một điều ở hai trạng thái file; test 4 (control) mới là thứ chứng minh phép đo thấy được sự khác biệt.

### Thông lượng đăng ký: FULL so với NORMAL, cùng host, cùng ngày

Hình dạng đo: ba câu lệnh rời của `dbPoller.ts:117-127`, `upsertRegistration` → `markProcessed` → `enqueueJob` = **ba transaction ngầm = ba fsync mỗi đăng ký ở FULL**. Đây là hình dạng của audit nên so được với audit, và cũng là hình dạng BI QUAN NHẤT: 14-06 (STO-03) gộp ba câu lệnh vào MỘT transaction và phải đo lại ở đó.

Điều kiện: N = 2000 đăng ký mỗi lần chạy, bỏ 200 lần đầu (warm-up), tính trên 1800; DB là file mới mở lại ở WAL; `LOG_LEVEL=error`; `env -i` với cwd là một thư mục trống; `mirror-service` TẮT; FULL và NORMAL chạy xen kẽ (FULL, NORMAL, FULL, NORMAL, ...) để tải nền của host trôi đều qua hai nhóm. Nhóm NORMAL là đối chứng đo trên cùng host: cùng `LocalStore`, rồi `pragma('synchronous = NORMAL')` trên kết nối đó; `pragmaSnapshot()` xác nhận `synchronous = 1` cho nhóm này và `2` cho nhóm FULL trong từng lần chạy.

Điều kiện KHÔNG phải "host rỗng": trong lúc đo, các phiên khác trên cùng host vẫn chạy (load average 2,5–4,3 trên 6 lõi; `/proc/pressure/io` avg10 dao động 0,25–20 %), và ngay sau lần chạy thử đầu IO pressure đã lên tới 78 % (một lần biên dịch `rustc` của dự án khác đang chạy trên host ở thời điểm đo bộ test, 07:43). Vì thế mỗi số dưới đây là trung vị của nhiều lần chạy chứ không phải một lần, và khoảng giá trị được ghi cạnh nó.

Lô chính (5 vòng, đăng ký/giây):

| Vòng | FULL | NORMAL | FULL / NORMAL |
|---|---|---|---|
| 1 | 43,6 | 69,7 | 0,63 |
| 2 | 36,1 | 65,8 | 0,55 |
| 3 | 41,4 | 65,4 | 0,63 |
| 4 | 49,5 | 65,9 | 0,75 |
| 5 | 47,1 | 66,8 | 0,71 |

| Nhóm | Đăng ký/giây (trung vị, khoảng) | Độ trễ mỗi đăng ký p50 / p99 / max |
|---|---|---|
| FULL (đo hôm nay) | **43,6** (36,1–49,5) | 19,7–23,3 ms / 43,7–98,9 ms / 120–226 ms |
| NORMAL (đo hôm nay) | **65,9** (65,4–69,7) | 12,9–14,8 ms / 33,4–37,9 ms / 79–275 ms |
| NORMAL (audit 2026-10-02: 141–152/giây) | 141–152, không đo lại được | không có |

Tỉ số FULL / NORMAL của hôm nay, tính trên trung vị: **0,66** (khoảng theo từng vòng 0,55–0,75). Chênh lệch p50 khoảng 7 ms trên ba commit, tức ~2,3 ms mỗi fsync, khớp với một phép đo riêng `fsync` trên cùng đĩa (p50 3,5 ms, p99 11 ms khi host đang có tải).

Lô thử trước đó (3 vòng, chạy lúc IO pressure còn cao): FULL 41,1 / 17,5 / 33,8 và NORMAL 56,9 / 58,0 / 50,1 đăng ký/giây; độ trễ max 1833 ms ở một vòng FULL. Tôi giữ nó ở đây vì nó cho thấy cận dưới thật: khi đĩa đang bị tranh, FULL rơi xuống 17,5/giây và một đăng ký có thể giữ event loop gần 2 giây (API của `better-sqlite3` là đồng bộ). NORMAL cũng chịu ảnh hưởng (max 749 ms ở một vòng), nên đó là hiệu ứng của đĩa bị tranh nhiều hơn là riêng của FULL, nhưng FULL phơi nó ra thường hơn.

Một điều không được suy ra từ bảng: số NORMAL hôm nay (65,9/giây) thấp hơn số NORMAL của audit (141–152/giây) gần 2,2 lần trên cùng đường mã. Hôm nay đĩa đang có tải nền và tôi không dựng lại điều kiện của audit; vì vậy số FULL tuyệt đối (43,6/giây) KHÔNG so được với 141–152, và tôi không nội suy "141–152 × 0,66" thành một số FULL. Phép so có nghĩa là FULL-hôm-nay với NORMAL-hôm-nay: tỉ số 0,66.

### So với trần thật

Máy ảnh chụp khoảng 60 khách/giờ ≈ `0,0167` đăng ký/giây. FULL-hôm-nay chia cho `0,0167`:

- trung vị: 43,6 / 0,0167 ≈ **2.600 lần** (43,6 × 60);
- vòng FULL thấp nhất của lô chính: 36,1 → ≈ 2.170 lần;
- vòng FULL thấp nhất của cả hai lô, lúc đĩa bị tranh nặng: 17,5 → ≈ 1.050 lần.

Câu "thừa ~8.400 lần" của audit § 8 tương ứng với 141 / 0,0167 ≈ 8.460 ở NORMAL. Với số MỚI ĐO ở FULL, đúng là "thừa ~2.600 lần" (và không dưới ~1.000 lần trong điều kiện xấu nhất đã đo), không còn là 8.400. Kết luận kiến trúc của § 8 vẫn đứng vững, nhưng trên con số mới.

### Chi phí lên bộ test (ngoài plan, nhưng đo được và đáng biết)

`synchronous = FULL` làm các test ghi nhiều commit vào file tạm chậm đi rõ rệt khi đĩa bị tranh. Cùng điều kiện tải (load average ~8, rustc đang chạy), một lần chạy `npm test` với dòng pragma bị tắt tạm: 57,6 s tổng, 117 s thời gian test, chỉ hai test mới của plan này đỏ (đúng như mong đợi vì pragma bị tắt). Với FULL, năm lần chạy trong khoảng 07:33–07:47 dưới tải tương tự: 63–185 s tổng, 173–775 s thời gian test (hai lần xanh nhưng có 2 lỗi chưa bắt, ba lần còn lại có test đỏ), và một tập test nhạy thời gian đỏ lẻ tẻ (`cms-upload-boundary`, `queue-tick-write-transaction`, `notification-sweeper-restart` hết hạn 5000 ms). Khi tải hạ xuống (IO pressure thấp): 54–58 s, 100 file / 1169 test xanh hai lần liên tiếp. Ngoài ra FULL làm lộ một lỗi tiềm ẩn có sẵn trong ba file test: `QueueService` không `start()` nhưng sự kiện `printing` vẫn gài một timer thông báo 5–10 giây, và timer đó nổ vào DB đã đóng khi file test chạy đủ lâu (`TypeError: The database connection is not open`, 2–6 lỗi chưa bắt mỗi lần chạy). Đã sửa bằng `stop()` trong `afterEach` ở ba file (commit `90662e1`); không đổi hành vi sản xuất.

### Ranh giới của bằng chứng

Thứ đo được ở đây là `PRAGMA synchronous = 2` qua kết nối của `LocalStore`, và một tỉ số thông lượng FULL/NORMAL trên một microbenchmark. Nó KHÔNG phải một phép thử mất điện end-to-end: SQLite giờ phát lệnh fsync ở mỗi commit, còn điều gì xảy ra bên dưới (hành vi barrier của LVM trên `/dev/mapper/ubuntu--vg-ubuntu--lv`, cache ghi của đĩa ảo, hypervisor) nằm ngoài những gì host này quan sát được và KHÔNG được kiểm trong phase này. Microbenchmark cũng chỉ đo ba câu lệnh ghi trên một host đang có tải nền, không đo service chịu được bao nhiêu khách/giây khi có đủ poller, notification sweep, display feed và một Agent đang nối.

**Quyết định:** STO-02 đóng ở mức SQLite: `LocalStore` mở kết nối với `synchronous = 2` trên file đã ở WAL, có test và có control chứng minh phép đo thấy được sự khác biệt. Chi phí đã đo: thông lượng ba-câu-lệnh-rời giảm còn khoảng 0,66 so với NORMAL cùng ngày (43,6 so với 65,9 đăng ký/giây, trung vị 5 vòng), tức vẫn thừa ~2.600 lần so với ~60 khách/giờ của máy ảnh (không dưới ~1.050 lần ở điều kiện xấu nhất đã đo), nên luận điểm kiến trúc của audit § 8 đứng vững với con số mới thay cho ~8.400. Không tuyên bố an toàn trước mất điện end-to-end; việc kiểm barrier của tầng LVM bên dưới vẫn mở và không thuộc phase này. 14-06 phải đo lại thông lượng ở hình dạng một-transaction.

## STO-04 — schema_version và migration có định danh

Ngày đo: 2026-10-05 (UTC). Máy: host production Linux, user `tsd`. Task 1 chỉ ĐẾM trên `mirror-request/src/state/localStore.ts` (2142 dòng ở HEAD `8cb848c`; plan ghi 2064 dòng, tệp đã dài thêm ở 14-03/14-04). Không mở DB nào.

### Ba cách đếm, ba con số (D-12)

Lệnh đã chạy: một script `node -e` đọc `localStore.ts`, bỏ các dòng chỉ chứa comment (`//`, `*`, `/*`) rồi đếm; cộng hai phép `grep` thô để đối chiếu.

| # | Cái được đếm | Cách đếm | Số đo | Plan ghi | Chênh |
|---|---|---|---|---|---|
| 1 | câu `this.db.exec('ALTER TABLE … ADD COLUMN …')` thật | regex `this\.db\.exec\(.ALTER TABLE` trên mã đã bỏ comment | **20** | 20 | 0 |
| 2 | nhánh `if (` trong thân `migrate()` | regex `^\s*if \(` trên đoạn từ `migrate(): void {` tới `upsertRegistration(` | **22** | 22 | 0 |
| 3 | câu `prepare('PRAGMA table_info…')` thật | regex `prepare\(.PRAGMA table_info` trên mã đã bỏ comment (bắt cả nháy đơn lẫn nháy kép) | **6** | 6 | 0 |

Hai phép `grep` thô, để thấy sai số mà D-12 cảnh báo:

- `grep -c 'ALTER TABLE' localStore.ts` = **24**, tức 4 lần nằm trong comment (chênh 4 so với 20 câu thật);
- `grep -c 'table_info' localStore.ts` = **7**, một lần nằm trong comment ở dòng 708 (chênh 1 so với 6 câu thật). Một `grep -c "prepare('PRAGMA table_info"` (chỉ nháy đơn) cho **4**, vì hai câu (`event`, `event_photo`) dùng nháy kép: một `grep` thô cho ba con số khác nhau (7, 6 thật, 4) tuỳ mẫu.

Cách 2 tách ra được: 20 guard cột + 1 guard backfill `notifColumnAdded` + 1 guard vòng lặp `items.length > 0` của backfill `caption_items` = 22. Cách 3: 6 bảng được đọc `table_info` (`registration`, `notification_record`, `booth_state`, `pending_print`, `event`, `event_photo`), và một lần đọc phục vụ nhiều guard cột (`event` phục vụ 9 guard).

Cả ba số khớp giá trị plan ghi từ 2026-10-04; không có chênh lệch nào cần ghi lại.

### Đối chiếu với hai con số cũ: 15 và 7

- **15** là con số của ROADMAP § Phase 14 ("15 nhánh `PRAGMA table_info` + `if`") và của audit § 8.7 ("15 lần `ALTER TABLE`"). Không cách đếm nào trên mã hiện tại cho 15: các số đo được là 20, 22 và 6.
- **7** là con số 14-CONTEXT D-12 ghi lại khi `grep` mẫu `table_info`. Đó là số lần `grep` khớp, kể cả một lần nằm trong comment, chứ không phải số nhánh migration (số đúng của cách đếm thứ ba là 6, và nó đếm bảng được đọc chứ không đếm migration).

Cả hai đều KHÔNG phải số nhánh migration. Không con số nào trong hai con số đó được chép vào mã hay test của plan này.

### Lựa chọn

Dãy version dùng con số thứ nhất, **20**. Mỗi version tương ứng đúng MỘT cột được thêm: đó là đơn vị duy nhất có thể đánh version một cách có nghĩa (một cột có tên `<bảng>.<cột>` để người vận hành đọc), và cũng là đơn vị mà một migration tương lai (Phase 15/16) sẽ thêm vào. Con số 22 trộn guard backfill và guard vòng lặp vào cùng hàng với guard cột, mà hai thứ đó không phải thay đổi schema. Con số 6 đếm bảng, không đếm thay đổi: một bảng có thể nhận nhiều cột. Một người đọc sau đếm lại bằng cách 2 hay 3 sẽ ra số khác, và đây là lý do con số 20 được chọn.

**Quyết định:** dãy `schema_version` chạy từ 1 tới **20**, một version cho mỗi câu `ALTER TABLE … ADD COLUMN` thật, theo đúng thứ tự `migrate()` đang thực thi. Số 15 (ROADMAP, audit § 8.7) và số 7 (D-12) không được dùng.

### Adoption trên bản copy production: `MAX(version)` và hai hash

Ngày đo: 2026-10-05 (UTC 01:58–02:05). `mirror-service` KHÔNG chạy (`pm2 jlist` trả `[]`). Mã đo: HEAD `460d58f` (có `schema_version` và `MIGRATIONS`).

**Bản copy.** Tạo bằng `npm --prefix mirror-request run db:backup` (`VACUUM INTO`, `BACKUP_KEEP_COUNT=1`, đích là một thư mục `700` trong thư mục scratch của phiên, không `cp`): `RESTORE_DRILL_OK`, 196608 byte. Đọc qua kết nối `{ readonly: true }` TRƯỚC adoption: `registration = 225`, `queue_job = 220`, `queued = 136`, `total_retries = 98`, và KHÔNG có bảng `schema_version`.

**Số bảng: 13 trước, 14 sau, KHÔNG phải 12 và 13.** Plan và orchestrator ghi DB production có 12 bảng (thiếu cả `agent_event_replay` lẫn `schema_version`). Số đo hôm nay: **13** bảng, trong đó có `agent_event_replay`. Số 12 đã cũ: `mirror-request/data/extension-service.sqlite` có mtime `2026-10-04 08:08:54Z`, đúng lúc lệnh kiểm của orchestrator mở `LocalStore` read-write để checkpoint WAL (`bootstrap()` khi đó tạo `agent_event_replay`). Mtime đó KHÔNG đổi qua toàn bộ plan này (kiểm lại sau khi đo), nên không phải do 14-05. Lần adoption tạo đúng MỘT bảng mới, `schema_version`, và không bảng nào khác: 13 → **14**.

**Adoption và mở lại.**

| | `MAX(version)` | `COUNT(*)` | `registration` | `queue_job` | `queued` | `total_retries` | bảng |
|---|---|---|---|---|---|---|---|
| trước adoption | (không có bảng) | (không có bảng) | 225 | 220 | 136 | 98 | 13 |
| sau lần mở thứ nhất (adoption) | **20** | **20** | 225 | 220 | 136 | 98 | 14 |
| sau lần mở thứ hai | **20** | **20** | 225 | 220 | 136 | 98 | 14 |

`MAX(version) = COUNT(*) = 20` = con số migration đã đếm ở trên (20). Dãy `1..20` liên tục, tên `<bảng>.<cột>` từ `registration.received_at` tới `event_photo.image_url`. Số dòng ba bảng nghiệp vụ không đổi qua hai lần mở: bằng chứng "không đụng dữ liệu" của D-09 ở mức bảng.

**Hash.** `VACUUM INTO` từ một kết nối `{ readonly: true }` sang một file mới rồi `sha256` file đó:

| | sha256 |
|---|---|
| canonA (sau lần mở thứ nhất, sau adoption) | `040a2590124c98b7bc03c16a408c6725ade0f9b6c2a479b602bbe6a956527e13` |
| canonB (sau lần mở thứ hai) | `040a2590124c98b7bc03c16a408c6725ade0f9b6c2a479b602bbe6a956527e13` |

**canonA = canonB.** Toàn bộ `applied_at` (cả 20 giá trị) bằng nhau giữa hai lần mở, đọc tách riêng, nên không có version nào bị ghi lại.

**Vì sao phép thử này hợp lệ.** `VACUUM INTO` byte-deterministic cho cùng nội dung logic. Đo lại hôm nay trên chính bản copy sau adoption: ba lần `VACUUM INTO` (liên tiếp, liên tiếp, rồi sau 1,2 giây) cho cùng `040a2590124c98b7` ở cả ba; và A = B là cặp hash hai phía của một lần mở lại không đổi nội dung logic. (Plan trích hai hằng số đo 2026-10-04 trên một DB khác, `ffeb907a337decb6` và `61ede8002bbda5fd`; chúng cùng chứng minh tính chất đó nhưng không phải số của bản copy này, nên hằng số dùng làm cơ sở ở đây là bộ ba `040a2590124c98b7` đo hôm nay.) Vì vậy hai hash bằng nhau là chứng minh ở mức byte rằng `migrate()` lần hai không ghi gì, kể cả không ghi lại `applied_at`.

**Quyết định:** tiêu chí 4 của Phase 14 **ĐẠT** theo câu chữ: `SELECT MAX(version) FROM schema_version` trên một bản copy DB production trả **20** (= `COUNT(*)` = số migration đã đếm), và chạy `migrate()` lần hai không đổi byte dữ liệu nào (canonA = canonB = `040a2590124c98b7…`, `applied_at` giữ nguyên, 225/220/136 không đổi). Số bảng của production là 13 chứ không phải 12 (xem trên); lần adoption chỉ thêm `schema_version`. DB production CHƯA nhận `schema_version` cho tới khi mã này được triển khai và service mở nó.

## STO-03 — ingestRegistration(): một transaction, và thông lượng của hình dạng đó

Ngày đo: 2026-10-05 (UTC 02:14–02:26). Máy: host production Linux, user `tsd`. `mirror-service` KHÔNG chạy (`pm2 jlist` trả `[]`). Mọi DB ghi trong phép đo là file mới trong thư mục tạm của phiên, đã xoá; script đo nằm ở scratch, không commit. DB production không bị mở read-write: `.sqlite` 196608 byte, mtime `2026-10-04 08:08:54` không đổi, `-wal` 0 byte, `data/backups/` 23 file, baseline `queued=136 registration=225 total_retries=98` đọc lại trên một bản copy readonly sau phép đo.

### Bằng chứng đóng H2: một lỗi chèn vào giữa đường, không phải một lời khẳng định

Lỗi được chèn vào đường thật bằng `vi.spyOn(store, 'enqueueJobRow')` ném ngay sau `markProcessed()`, rồi các hàng được đọc lại trên một `LocalStore` thật. Hai phép đo, mỗi phép có một control đi kèm:

| Mức | Trước (call site cũ, ba/bốn câu lệnh rời) | Sau (`ingestRegistration`) |
|---|---|---|
| store: lỗi sau `markProcessed` | `processed_id` ĐÃ commit khi `queue_job` chưa có (đo bằng phép thử đảo: bỏ `db.transaction` thì test 1 đỏ với `isProcessed = true`) | `isProcessed` false, `getRegistration` undefined, `getJob` undefined |
| poller: lỗi, rồi một vòng poll nữa | test 7 đỏ trên call site cũ: registration và `processed_id` còn lại sau vòng lỗi, nên vòng sau bỏ qua khách ở cửa `isProcessed` | vòng lỗi để store trống và con trỏ chưa tiến; vòng sau cho đúng MỘT `queue_job`, `isProcessed` true, con trỏ bằng `registered_at` của hàng đó |
| `/on-register`: lỗi, rồi POST lại | test 10 đỏ trên call site cũ: `isProcessed` true sau lỗi, nên POST lại bị cửa `isProcessed` chặn | `isProcessed` false sau lỗi (HTTP 500), POST lại trả `{ accepted: true }` và có đúng một job |

Bán kính thiệt hại đã đóng: `dbPoller.ts` đọc `LIMIT 50` mỗi batch (`this.batchSize`), nên trước thay đổi này một crash giữa hai câu lệnh có thể làm mất tới 50 khách mà không có dòng log nào; sau thay đổi, bán kính là 0 ở mức SQLite (không còn trạng thái nửa vời để một crash để lại). Con trỏ vẫn đặt `setCursor` SAU vòng lặp và không tiến qua một batch lỗi, nên dòng lỗi được đọc lại ở vòng sau (đã kiểm ở test 7).

### Thông lượng: hình dạng một transaction so với ba câu lệnh rời, cùng phiên

Điều kiện giữ ĐÚNG như § STO-02: N = 2000 đăng ký mỗi lần chạy, bỏ 200 lần đầu, tính trên 1800; file mới mở lại ở WAL; `LOG_LEVEL=error`; `env -i`, cwd là thư mục trống; `mirror-service` tắt; 5 vòng xen kẽ; `pragmaSnapshot()` xác nhận `synchronous` bằng 2 (FULL) hoặc 1 (NORMAL) trong từng lần chạy; mỗi lần chạy kiểm lại đủ 2000 dòng ở cả `registration`, `processed_id`, `queue_job`. Khác với 14-04, lần này đo CẢ hai hình dạng trong cùng phiên, vì số của 14-04 nằm ở một phiên khác với tải nền khác và không so thẳng được. Điều kiện KHÔNG phải "host rỗng": load average 2,30 và `/proc/pressure/io` avg10 1,05 lúc bắt đầu, các phiên khác vẫn chạy. Một lần chạy thử 1 vòng trước đó (không đưa vào bảng) cho cùng hướng: 49,3 so với 55,7 ở FULL.

Hình dạng "thật" là hình dạng service chạy: mỗi đăng ký kèm phần log vị trí của `enqueueJob()` (hai query đọc `getQueuePosition`/`getQueueLength`). Ba câu lệnh rời gọi `upsertRegistration` → `markProcessed` → `enqueueJob`; một transaction gọi `store.ingestRegistration({...})`.

Đăng ký/giây, 5 vòng:

| Vòng | FULL, rời | FULL, `ingestRegistration` | NORMAL, rời | NORMAL, `ingestRegistration` |
|---|---|---|---|---|
| 1 | 44,8 | 59,1 | 72,1 | 76,0 |
| 2 | 50,4 | 58,6 | 67,6 | 75,8 |
| 3 | 49,7 | 58,7 | 70,9 | 81,2 |
| 4 | 50,6 | 60,0 | 69,6 | 77,1 |
| 5 | 49,7 | 60,0 | 70,8 | 69,2 |
| **trung vị (khoảng)** | **49,7** (44,8–50,6) | **59,1** (58,6–60,0) | **70,8** (67,6–72,1) | **76,0** (69,2–81,2) |

Độ trễ mỗi đăng ký ở FULL, p50 / p99 / max theo khoảng 5 vòng: rời 18,4–18,9 ms / 48,4–68,1 ms / 128–380 ms; một transaction 14,8–17,0 ms / 39,4–46,5 ms / 90–160 ms.

**Tỉ số `ingestRegistration` / rời ở FULL, cùng phiên: 1,19** (trung vị; từng vòng 1,32 / 1,16 / 1,18 / 1,19 / 1,21). Ở NORMAL: 1,11 (từng vòng 1,05 / 1,12 / 1,15 / 1,11 / 0,98 — một vòng dưới 1, nên ở NORMAL hiệu ứng nằm trong nhiễu). Atomic ingestion làm thông lượng TỐT HƠN, không tệ hơn, ở FULL.

So với số của 14-04 (FULL + ba câu lệnh rời: **43,6**, khoảng 36,1–49,5; phiên khác, tải khác): FULL + một transaction hôm nay là 59,1, tức 1,36 lần. Con số 1,36 trộn hiệu ứng của hình dạng với chênh lệch giữa hai phiên (hôm nay chính hình dạng cũ đo được 49,7 chứ không phải 43,6), nên tôi KHÔNG dùng nó làm tỉ số; tỉ số cùng phiên 1,19 mới là con số có nghĩa.

### Vì sao tỉ số KHÔNG gần 3, và nó nói gì về fsync

Kỳ vọng nguyên lý: ba câu lệnh rời ở FULL là BA transaction ngầm nên ba fsync mỗi đăng ký; một `db.transaction` là MỘT. Nếu fsync chi phối thì tỉ số phải gần 3. Đo được **1,19, không gần 3**, và tôi không làm tròn nó. Lý do đo được: ở hình dạng thật, chi phí mỗi đăng ký bị phần log vị trí chi phối, không phải fsync. Ở NORMAL (không fsync mỗi commit) hình dạng thật vẫn mất p50 12–14 ms, còn cùng ba lần ghi mà không có phần log chỉ mất p50 0,3–0,5 ms (bảng dưới): khoảng 12 ms của ~13 ms là hai query đọc của `getQueuePosition`/`getQueueLength`, chạy trên một hàng chờ mà phép đo làm lớn dần tới 2000 dòng `queued`. Production có 136 dòng `queued`, nên với hình dạng thật số tuyệt đối ở production có thể cao hơn; điều này suy ra từ cơ chế, tôi KHÔNG đo ở kích thước hàng chờ của production.

Để thấy riêng hiệu ứng fsync, tôi đo thêm một cặp bổ sung (cùng phiên, cùng điều kiện, KHÔNG phải hình dạng service chạy): cùng ba lần ghi nhưng bỏ phần log/đọc. Cặp "rời" gọi `enqueueJobRow` thay `enqueueJob`; cặp "một transaction" bọc đúng thân của `ingestRegistration` trong script đo (script tự dựng lại thân đó, không gọi phương thức).

| Hình dạng bổ sung (chỉ ghi) | FULL, đăng ký/giây (trung vị, khoảng) | NORMAL (trung vị, khoảng) | p50 FULL |
|---|---|---|---|
| ba câu lệnh rời | 232,9 (189,9–242,3) | 1631,8 (1321,8–1732,0) | 3,6–4,3 ms |
| một transaction | 458,9 (428,9–535,8) | 1697,1 (1589,0–1865,1) | 1,4–2,1 ms |
| tỉ số một transaction / rời | **2,19** (từng vòng 2,42 / 2,19 / 2,24 / 1,88 / 1,89) | 1,14 (nhiễu) | |

Chỉ khi bỏ phần log thì tỉ số mới lên tới 2,19: gần 3 hơn nhiều nhưng vẫn dưới 3, vì phần thực thi câu lệnh (~0,4 ms ở NORMAL) không đổi. Suy ra từ p50, không đo riêng: p50 rời ≈ 0,4 + 3f và p50 một-transaction ≈ 0,4 + f cho f ≈ 1,2–1,5 ms mỗi fsync ở host này lúc đo, thấp hơn ~2,3 ms mỗi fsync mà 14-04 suy ra khi host tải nặng hơn. Hai phát hiện cùng đứng: gộp ba commit thành một ĐÚNG là chia ba số fsync (tỉ số 2,19 trên đường chỉ-ghi), nhưng ở quy mô và hình dạng service thực sự chạy, fsync không phải thành phần chi phối, nên lợi ích còn 1,19. Điều này khớp câu "chi phí fsync gần như không đo được ở quy mô này" của audit § H1 trade-off, với một giới hạn: nó đúng cho hình dạng thật vì phần log vị trí lấn át, không phải vì fsync rẻ.

Tỉ số FULL / NORMAL trong cùng phiên (để so với 0,66 của 14-04): hình dạng rời 0,70 (từng vòng 0,62–0,75), hình dạng một transaction 0,78 (0,72–0,87); trên đường chỉ-ghi: rời 0,15, một transaction 0,26. Tức gộp transaction thu hẹp cái giá của FULL, nhưng không xoá nó.

### So với trần thật

Máy ảnh chụp khoảng 60 khách/giờ ≈ `0,0167` đăng ký/giây. Hình dạng service thực sự chạy (một transaction, FULL):

- trung vị: 59,1 / 0,0167 ≈ **3.500 lần** (59,1 × 60 = 3.546); khoảng 58,6–60,0 cho 3.516–3.600 lần;
- cùng phiên, hình dạng rời cũ: 49,7 × 60 ≈ 2.980 lần (số 14-04: 43,6 × 60 ≈ 2.600 lần).

Đây là một microbenchmark trên host đang có tải nền: nó KHÔNG chứa lần đo dưới điều kiện đĩa bị tranh nặng như lô thử của 14-04 (FULL xuống 17,5/giây, ~1.050 lần), nên cận dưới "không dưới ~1.000 lần" của 14-04 chưa được đo lại cho hình dạng mới. Nó cũng không phải phép thử service chịu được bao nhiêu khách/giây khi có poller, notification sweep, display feed và Agent đang nối.

**Quyết định:** STO-03 đóng ở mức SQLite theo đúng câu chữ của tiêu chí 2: một lỗi chèn ngay sau `markProcessed` (test 1, test 7, test 10 chạy trên đường thật, mỗi test có control, và một phép thử đảo chứng minh test bắt được thiếu transaction) không để lại `processed_id` nào thiếu `queue_job`, và vòng poll kế tiếp nạp khách đó đúng một lần với con trỏ tiến đúng; poller và `/on-register` dùng chung một `LocalStore.ingestRegistration()`; bán kính thiệt hại đi từ tới 50 khách mỗi batch về 0. Con số "thừa ~8.400 lần" của audit § 8 ĐÃ ĐỔI: 14-04 sửa nó thành ~2.600 lần cho hình dạng ba-câu-lệnh-rời ở FULL, và hình dạng service thực sự chạy giờ đo được ~3.500 lần (59,1 đăng ký/giây, khoảng 58,6–60,0). Kết luận kiến trúc (thông lượng thừa xa so với ~60 khách/giờ) vẫn đứng vững trên con số mới. Atomic ingestion cải thiện thông lượng 1,19 lần ở FULL cùng phiên chứ không làm nó tệ đi; tỉ số không gần 3 và lý do đã nêu ở trên. Không tuyên bố an toàn trước mất điện end-to-end: phép thử này không đo hành vi barrier của tầng LVM bên dưới, và việc đó vẫn mở như đã ghi ở § STO-02.

## STO-05 — retention xoá theo cặp: phép SO trên bản copy production

Đo 2026-10-05 (02:39-02:41Z), trên **bản copy** của DB production, không phải DB production. Bản copy gốc do `npm --prefix mirror-request run db:backup` tạo (`VACUUM INTO`, một file, `RESTORE_DRILL_OK`), rồi `cp` thành hai bản độc lập (an toàn vì một file `journal_mode = delete` không có `-wal`). Hai bản đọc ra giống hệt production: `registration=225 queue_job=220 processed_id=224 notification_record=11 pending_print=49 event_photo=23 queued=136 total_retries=98`, `integrity_check = ok`, 0 `queue_job` mồ côi. `pm2 jlist` là `[]` suốt phép đo; không service nào được khởi động; mọi phép đo chạy với `env -i`, giá trị giả, `DB_HOST=127.0.0.1 DB_PORT=1`, `NOTIFY_WEBHOOK_URL=http://127.0.0.1:1`, cwd là thư mục trống.

**Cửa sổ dùng cho phép thử: `RETENTION_DAYS=40`** (cutoff `2026-08-26T02:40:55Z`). Đây là một giá trị chọn cho PHÉP THỬ, vì nó cắt `received_at` của dữ liệu thật thành hai phần (89 dòng từ 2026-08-10 đến 2026-08-21, và 136 dòng từ 2026-08-27 trở đi); nó KHÔNG phải một khuyến nghị nghiệp vụ. Cửa sổ thật là quyết định của operator, dòng `B-2` của `UAT-PENDING-v1.1.md`.

### Hai nửa của phép so

Baseline đã là 0 `queue_job` mồ côi và 0 `registration not found` (xem trên), nên "0 sau khi chạy" một mình không chứng minh gì. Nửa xấu phải được TẠO RA bằng đúng thao tác `OPS-RUNBOOK.md` § 2 hướng dẫn hôm nay.

| Cách xoá, cùng cutoff 40 ngày, cùng 89 `registration` | `registration` đã xoá | `queue_job` mồ côi sau khi xoá | `notification_record` mang `registration not found` sau một vòng sweep thật |
|---|---|---|---|
| xoá lẻ (thao tác runbook hiện tại: chỉ `DELETE FROM registration`) | 89 | **84** | **74** |
| xoá theo cặp (`npm run db:retention`) | 89 | **0** | **0** |

Cách đọc nửa xấu, không làm tròn: 89 `registration` bị xoá lẻ để lại **84** job mồ côi (5 `registration` trong bản copy vốn không có `queue_job`, xem "Phát hiện" dưới). Để sinh triệu chứng M7 tôi giả lập đúng điều xảy ra ở production khi một ảnh về cho job đó: `enqueueNotification()` cho cả 84 job mồ côi (kích thích tổng hợp, `photoUrl` là một URL `.invalid`), rồi `NotificationService.sweep()` thật. Kết quả **74**, không phải 84: 10 trong 84 job đã có sẵn một `notification_record` ở trạng thái cuối (`delivered`/`failed`), và `enqueueNotification()` có `WHERE status NOT IN ('delivered','failed')` nên không kéo chúng lại. Sau nửa xấu: `notification_record` = 85 (11 + 74), trong đó `failed` = 80 (6 `fetch failed` có sẵn + 74 `registration not found`).

Nửa tốt: không có job mồ côi nào để kích thích, nên vòng sweep thật sau retention thấy 0 hàng đến hạn và 0 `registration not found`. Phép so ở đây mạnh ở nửa xấu (cùng dữ liệu, cùng cutoff, 84 và 74 so với 0 và 0), không ở chỗ cùng một kích thích được áp lên cả hai.

### Nửa tốt: nguyên văn đầu ra

Lệnh: `RETENTION_DB_PATH=<copy> RETENTION_DAYS=40 RETENTION_APPLY=yes-delete RETENTION_BATCH_LIMIT=50 BACKUP_DEST_DIR=<workdir>/db npm --prefix mirror-request run db:retention`. Chế độ khô trước đó cho `RETENTION_CANDIDATES registrations=89 orphan_jobs=0`, `RETENTION_DRY_RUN`, và bản copy không đổi.

```
RETENTION_TARGET db=<workdir>/good/db.sqlite mode=apply
RETENTION_CUTOFF days=40 epoch_ms=1787712056663 iso=2026-08-26T02:40:56.663Z
RETENTION_CANDIDATES registrations=89 orphan_jobs=0
RETENTION_DELETED batches=2 pending_print=49 notification_record=11 queue_job=84 processed_id=88 registration=89
RETENTION_AFTER registrations=0 orphan_jobs=0
RETENTION_OK
```

### Trước và sau trên bản copy (nửa tốt)

| Bảng | Trước | Sau | Đã xoá |
|---|---|---|---|
| `registration` | 225 | 136 | 89 |
| `queue_job` | 220 | 136 | 84 |
| `processed_id` | 224 | 136 | 88 |
| `notification_record` | 11 | 0 | 11 |
| `pending_print` | 49 | 0 | 49 |
| `event_photo` | **23** | **23** | 0 |
| `queued` (trong `queue_job`) | 136 | 136 | 0 |
| `total_retries` | 98 | 0 | cả 98 nằm trên các job đã xoá |

- **`event_photo`: 23 trước, 23 sau, bằng nhau.** Đó là bằng chứng của ngoại lệ có ý (audit § C3) trên dữ liệu thật, không chỉ trên fixture của test 3.
- Sau khi chạy: 0 `queue_job` không có `registration`, 0 `processed_id` không có `registration`, 0 `registration` không có `queue_job` hay `processed_id` trong 136 khách còn lại, `integrity_check = ok`, `min(received_at)` còn lại `2026-08-27T15:45:13Z` (đúng bên kia cutoff).
- Cả 136 job `queued` đều thuộc nhóm khách còn lại nên không job nào đang xếp hàng bị xoá. `total_retries` về 0 vì 98 lần retry đều nằm trên các job cũ đã bị xoá.

### Phát hiện, nêu ra thay vì làm im

1. **Một lần chạy xoá thật trên production sẽ đổi baseline của `UAT-PENDING-v1.1.md` § A** (`total_retries=98` về 0, `registration=225` và `queue_job=220` giảm). § A gọi baseline là điều kiện dừng tới khi QUE-06 (Phase 16) dọn hàng chờ, và `queued_retries` là con số chặn chứ `total_retries` thì không; nhưng người đọc § A bằng mắt sẽ thấy "baseline đổi". `B-2` ghi điều này.
2. **`pending_print` bị xoá, và comment ở `CREATE TABLE pending_print` nói "no cleanup or DELETE path may be added anywhere".** Plan này yêu cầu xoá nó (gate đòi `DELETE FROM pending_print` trong thân phương thức), và tôi làm theo plan, nhưng hai điều này mâu thuẫn chữ-với-chữ. Lập luận cho phía plan: bằng chứng mà comment bảo vệ (phân biệt ảnh đến muộn hợp lệ với ảnh ngoài phiên) chỉ có nghĩa chừng nào khách còn có thể sinh ảnh, mà cutoff tối thiểu 1 ngày xa hơn `expires_at` hàng bậc. Lập luận cho phía comment: nó viết tuyệt đối. Tôi KHÔNG sửa comment. Cần một quyết định của người dùng, ghi trong SUMMARY.
3. Trong bản copy production có **5 `registration` không có `queue_job` và 1 không có `processed_id`** từ trước khi có STO-03 (đúng loại trạng thái H2 mô tả; `ingestRegistration()` ngăn nó từ giờ). Retention xoá chúng cùng với khách cũ nếu quá cutoff; nó không sửa chúng.
4. **Tồn dư không đóng được bằng script:** một ảnh về MUỘN cho một job đã bị xoá vẫn có thể `enqueueNotification()` (bảng `notification_record` không có khoá ngoại) và rồi `failed` với `registration not found`. Cutoff tính bằng ngày còn ảnh về tính bằng phút nên nó không xảy ra trong thực tế, nhưng đó là một giới hạn của "script thay vì ràng buộc" (D-09), không phải một lỗi của script.

### Các cửa chặn, đã chạy

| Cửa | Kết quả đo |
|---|---|
| thiếu `RETENTION_DAYS` | `RETENTION_DAYS_MISSING`, rc 1, không mở file nào |
| mặc định (không `RETENTION_APPLY`, hoặc `true`, `1`) | `RETENTION_DRY_RUN`, rc 0, bản copy giữ nguyên 225 và byte-bằng-byte (test) |
| xoá thật nhắm vào đường dẫn production (so cả đường dẫn lẫn inode, kể cả qua symlink) mà thiếu `RETENTION_CONFIRM_PRODUCTION=yes` | `REFUSING_PRODUCTION`, rc 1 |
| xoá thật có xác nhận mà không có backup mới hơn 24 giờ | `NO_RECENT_BACKUP`, rc 1 |
| `RETENTION_DAYS` là 0, phân số, hay rác | `RETENTION_DAYS_INVALID`, rc 1 |

Hai cửa `REFUSING_PRODUCTION` và `NO_RECENT_BACKUP` được thử bằng cách đặt `LOCAL_STORE_PATH` về một bản copy, KHÔNG bằng cách chạy xoá thật vào file production thật.

### Kiểm thử

`test/retention-paired-delete.test.ts` (7 test) và `test/retention-script.test.ts` (6 test), toàn bộ trên `LocalStore` thật trong thư mục tạm. Một phép thử đảo: thay `this.db.transaction` bằng hàm gọi thẳng làm test 7 đỏ (`unprocessed queue_job: expected +0 to be 2`).

**Quyết định:** STO-05 đóng ở mức cơ chế và bằng chứng: `registration` và `queue_job` bị xoá theo cặp cùng ba bảng khoá theo cùng id trong một transaction mỗi lô, và phép SO trên bản copy production cho 84 job mồ côi cùng 74 `registration not found` khi xoá lẻ so với 0 và 0 khi xoá theo cặp; `event_photo` giữ nguyên 23. Việc CHỌN cửa sổ retention và việc BẬT chạy định kỳ chưa được ai quyết, nên script không có mặc định, mặc định chế độ khô, và không có cron nào được cài; đó là `B-2`. Lệnh xoá thật chưa bao giờ chạy trên DB production.
