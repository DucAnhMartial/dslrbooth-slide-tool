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
