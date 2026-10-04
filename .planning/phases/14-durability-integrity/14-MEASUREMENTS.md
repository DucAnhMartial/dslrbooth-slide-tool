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
