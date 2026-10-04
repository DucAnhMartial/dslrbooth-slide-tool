# Phase 14 — Durability & Integrity: context

**Nguồn:** `.planning/ROADMAP.md` § Phase 14; audit C3, H1, H2, M3, M6b, M7, §8.7.
**REQ:** OPS-04, STO-02..07 (7).
**Người dùng không thảo luận phase này** — họ nói "cứ làm các phase khác đi rồi
tổng hợp lại để tôi UAT sau". Mọi quyết định D-xx dưới đây là **của Claude**, không
phải lựa chọn đã chốt của người dùng. Nếu một quyết định sai thì đổi nó, đừng bảo
vệ nó vì nó đã được viết ra.

## Bối cảnh đặc biệt: Phase 14 chạy TRƯỚC Phase 13

Thứ tự bình thường là 13 → 14. Người dùng không truy cập được máy booth nên 13
dừng ở checkpoint (`.planning/UAT-PENDING-v1.1.md` § A). Phase 14 không phụ thuộc
13, nhưng việc đảo thứ tự tạo ra hai hệ quả mà plan phải xử lý.

- **D-01 — Backup tự động KHÔNG được ghi vào `mirror-request/data/backups/`.**
  13-02 có một gate hardcode `[ "$(find mirror-request/data/backups -type f | wc -l)" = "23" ]`
  (và T-13-13 dựa vào nó). OPS-04 ghi vào đó là làm vỡ gate của Phase 13 ngay lần
  backup đầu. Đồng thời ROADMAP vốn yêu cầu OPS-04 ghi "ra đĩa hoặc host khác",
  nên đích đến phải nằm **ngoài** `data/backups/`, tốt nhất ngoài cả repo. 23 file
  cũ không bị chạm — D-07 của Phase 13 vẫn sở hữu chúng tới khi OPS-04 xanh.

- **D-02 — OPS-04 phải tự đặt quyền kín, không chờ OPS-03.** OPS-03 (siết quyền,
  Phase 13) chưa chạy. Ràng buộc ROADMAP: backup mới phải là `-rw-------` trong thư
  mục `drwx------`, "nếu không bước `stat` của Phase 13 hồi quy ngay lần backup đầu".
  Nên OPS-04 tạo file ở mode `600` trong thư mục `700` **ngay từ đầu**, không phải
  tạo rồi chmod sau. Điều này là tập con của OPS-03 và idempotent, không xung đột.

## Thứ tự bên trong phase

- **D-03 — STO-07 phải xong TRƯỚC STO-02.** ROADMAP: "`synchronous = FULL` làm mỗi
  commit tốn một fsync, nên bỏ write transaction vô điều kiện 4 lần/giây của `tick()`
  trước khi nhân nó với fsync." Làm ngược là tự tay nhân 4 fsync/giây lên service.
  Đây là ràng buộc wave, không phải lời nhắc trong văn xuôi.

- **D-04 — STO-04 (`schema_version`) nên đáp trước STO-03/STO-05.** STO-03 và STO-05
  đều chạm đường ghi; có danh sách migration có định danh trước thì hai cái sau không
  phải thêm nhánh `PRAGMA table_info` mới. ROADMAP gọi đây là thứ tự mềm.

## Quan sát mà không được chạm production

- **D-05 — Tiêu chí STO-07 cần một service ĐANG CHẠY, và không được là service
  production.** Tiêu chí đòi quan sát 10 giây không có write transaction. Nhưng ràng
  buộc v1.1: không Agent nào được nối vào service production trước QUE-06 (Phase 16),
  và Phase 13 — chỗ khởi động service — chưa chạy. Giải: chạy một instance **tách
  biệt** trên bản **copy** của DB, cổng khác, không token Agent. Không `pm2 start`
  cho `mirror-service`.

- **D-06 — Mọi phép thử phá huỷ chạy trên bản copy, không bao giờ trên DB production.**
  Và chú ý: **cập nhật 2026-10-04** — WAL 4.0 MB treo trên DB 152 KB nay đã được checkpoint (`.sqlite` 196608 byte, `-wal` 0) bởi một lệnh kiểm của orchestrator mở `LocalStore` read-write. Không mất dữ liệu (`integrity_check=ok`, sáu bảng khớp backup OPS-04 lúc 08-00-03). Lời khuyên không đổi — vẫn không dùng `cp` — nhưng bằng chứng `159/153/69` bên dưới là **lịch sử**, không còn tái hiện được trên DB hiện tại. Mở nó read-write
  là checkpoint cái WAL đó vào DB — một mutation thật. Một bản copy bằng `cp` thuần sẽ
  **mất** WAL (đã đo: `queued` đọc ra 69 thay vì 136), nên copy phải dùng
  `.backup`/`VACUUM INTO` hoặc chép cả ba file `.sqlite`, `-wal`, `-shm`.

- **D-07 — Đo lại thông lượng sau STO-02 và ghi số.** Audit đo 141-152 đăng ký/giây
  với `synchronous=NORMAL`. FULL thêm một fsync mỗi commit. Số mới phải được ghi, vì
  luận điểm "thừa ~8.400 lần" của audit §8 dựa trên con số cũ. Nếu số mới vẫn thừa
  xa so với ~60 khách/giờ của máy ảnh thì kết luận không đổi — nhưng phải là số đo,
  không phải suy đoán.

## Ranh giới mà ROADMAP đã cắm, không được vượt

- **D-08 — OPS-04 dùng `.backup` hoặc `VACUUM INTO`, không `cp`.** `cp` một DB WAL
  đang mở cho bản không nhất quán. Đích đến (đĩa nào, host nào) là quyết định của
  operator — plan phải để nó cấu hình được, không hardcode.
- **D-09 — STO-04 không DROP, không recreate table, không đụng dữ liệu.** SQLite
  không thêm FK bằng `ALTER TABLE`, nên **STO-05 là script, không phải ràng buộc
  schema**. Chạy migrate lần hai không được đổi byte dữ liệu nào.
- **D-10 — STO-06: cửa sổ purge phải luôn lớn hơn `MAX_AGE_MS` của outbox (24 giờ).**
  48 giờ hiện tại là đúng. Đừng hạ.
- **D-11 — STO-07: đừng dời `sweepPendingPrints()` khỏi đầu `tick()`** —
  `queueService.ts:1158`, comment ở đó giải thích vị trí là load-bearing.

## Con số cần tự đếm, đừng tin văn xuôi

- **D-12 — ROADMAP nói "15 nhánh `PRAGMA table_info` + `if`".** Tôi grep được **7**
  lần xuất hiện mẫu `table_info` trong `localStore.ts`. Hai con số không khớp. Plan
  phải **tự đếm** số nhánh thật và ghi con số đo được, không chép lại "15".

## Đã đo, dùng được ngay

- `PRAGMA synchronous` qua chính kết nối `better-sqlite3`: **`1`** (NORMAL).
  `journal_mode`: `wal`. Đo 2026-10-04 trên DB production, readonly.
- DB production 152 KB, WAL 4.0 MB (stale).
- `data/backups/`: 23 file (`find -type f`), gồm hai thư mục con
  `live-rescue-20260820/` và `repo-stale-20260820/`; `live-rescue-20260820/uploads/`
  chứa **3 ảnh khách thật** ở quyền `644`.
- Baseline hàng chờ: `queued=136 queued_retries=0 total_retries=98`. Phase 14 không
  được làm số này đổi.

---
*Viết 2026-10-04. Mọi D-xx là Claude's discretion — người dùng chưa duyệt từng cái.*
