# Phase 17 — Delivery Reliability: context

**Nguồn:** `.planning/ROADMAP.md` § Phase 17; audit H3, H9, M6, §6.2, §5.
**REQ:** NOT-03, NOT-04, NOT-05, CMS-08, OBS-01, OBS-02, OBS-03 (7).
**Người dùng không thảo luận phase này** — họ nói "cứ làm các phase khác đi rồi
tổng hợp lại để tôi UAT sau". Mọi D-xx dưới đây là **quyết định của Claude**,
không phải lựa chọn đã chốt của người dùng. Nếu một quyết định sai thì đổi nó.

## Điểm nguy hiểm riêng của phase này

**D-01 — Cơ chế này, nếu thử sai, sẽ GỬI ẢNH THẬT CHO KHÁCH THẬT.**
`notification_record` có 11 dòng: 5 `delivered`, **6 `failed` với `attempts >= 3`**
và `lastError = 'fetch failed'`. Sáu dòng đó là nạn nhân thật của H3 — ảnh từ
2026-08-13 và 2026-08-14. Mọi phép thử NOT-03 và CMS-08 phải chạy trên **bản copy**
với receiver trỏ về một cổng chết (`127.0.0.1:1`). **Không được** có đường nào trong
phase này gửi một request thật tới `NOTIFY_WEBHOOK_URL` của production. Gửi lại ảnh
hai tháng tuổi cho một khách là một sự cố, không phải một phép thử.

**D-02 — Service production giữ nguyên trạng DOWN.** Không `pm2 start`. Mọi quan sát
`/health` làm trên instance tách biệt, trên bản copy, cổng khác, `DB_HOST=127.0.0.1
DB_PORT=1` (vì `ViewHealthProbe` không tự tắt khi `DB_USER` rỗng — audit L7), cwd là
thư mục trống (vì `dotenv.config()` đọc `.env` của cwd).

## Bất biến không được đổi

**D-03 — NOT-03 CHỈ nới thời gian.** Chốt "không gửi hai lần" nằm trong predicate SQL
của `claimNotification()` và `enqueueNotification()` (`WHERE status NOT IN
('delivered','failed')`) — đó là idiom "omission-as-guarantee" của dự án và **không
được sửa một ký tự**. Audit đề nghị 6 retry × base 5000 ms = 5/10/20/40/80/160 s
≈ 5 phút. Tiêu chí đòi `attempts > 3` và **đúng một** lần gửi thành công kể cả khi
hai sweep chồng nhau — nên phép thử phải thật sự cho hai sweep chồng nhau.

**D-04 — Hai cột mới nếu cần thì đi qua `MIGRATIONS`,** không phải một nhánh
`PRAGMA table_info` mới. 14-05 đã thay 22 nhánh `if` bằng 20 entry có định danh;
đừng mở lại lối cũ.

## Chỗ phải đảo một lập luận có chủ đích của mã hiện tại

**D-05 — OBS-03 đảo một câu trong header của `healthRoute.ts`:** "báo một lựa chọn
cố ý như một lỗi là cách dạy người ta bỏ qua". Câu đó **đúng nói chung** và sai ở
đúng ca này, vì hệ quả của `NOTIFY_WEBHOOK_URL` rỗng là **không khách nào nhận được
ảnh**, và không bề mặt nào khác nói ra điều đó. Việc đảo phải **tường minh**: một
comment nêu rõ đang đảo lập luận nào và vì sao ca này là ngoại lệ. Đảo im lặng là
cách để người sau tưởng đó là sơ suất rồi "sửa" lại.

**D-06 — OBS-01 phải có cận lookback có giới hạn.** 33 job `completed` lịch sử không
có dòng notification nào. Nếu OBS-01 quét không giới hạn thì `/health` ở `degraded`
vĩnh viễn — và một health page luôn đỏ dạy người ta bỏ qua nó, đúng điều
`healthRoute.ts` sợ. Cửa sổ X đề nghị 5 phút (lớn hơn mọi chặng async trong chuỗi)
và lookback phải chặn lại, không quét cả đời DB.

## Kênh alert

**D-07 — NOT-05: payload ảnh khách KHÔNG BAO GIỜ đi qua kênh alert, và ngược lại.**
Đây là nâng một "accepted risk" của `OPS-RUNBOOK` §10 thành việc phải làm. Hai tính
chất phải cùng đúng: (a) alert hệ thống (`ER_VIEW_INVALID`, `ER_NO_SUCH_USER` của
`viewHealthProbe`) vẫn tới được khi `NOTIFY_WEBHOOK_URL` **rỗng**; (b) không đường
nào gửi URL ảnh khách qua kênh alert. Tính chất (b) cần một gate, không chỉ một câu.

## CMS-08 — UI

**D-08 — Đây là thêm một control vào CMS đã có (Phase 9), không phải thiết kế một
bề mặt mới.** Theo đúng pattern của CMS hiện tại: cùng cách xác thực, cùng khuôn
form, cùng kiểu thông báo. Vì vậy **không spawn `gsd-ui-researcher`** và không sinh
`UI-SPEC.md` — ROADMAP ghi `UI hint: yes` nhưng phạm vi thật là một nút kèm cửa xác
nhận. Nếu planner thấy phạm vi lớn hơn thế thì nói ra, đừng tự mở rộng.

**D-09 — Cửa gửi lại phải có xác nhận,** vì bấm nhầm là gửi ảnh cho khách. Và nó
phải đi qua đúng đường mã mà sweeper dùng, không phải một đường gửi thứ hai — hai
đường gửi là hai nơi để mất bất biến không-gửi-hai-lần.

## Đã đo, dùng được ngay

- `notification_record`: 11 dòng — 5 `delivered` (đều `attempts = 1`), 6 `failed`
  (`attempts >= 3`, `lastError = 'fetch failed'`). Cột: `jobId, status, attempts,
  lastError, updatedAt, photoUrl, dueAt`.
- Index đã có: `idx_notification_status_due` — comment tại chỗ ghi rõ dòng terminal
  tích tụ cả sự kiện và predicate phải bước qua chúng.
- **`NOTIFY_WEBHOOK_URL` của production đang RỖNG** — người dùng xác nhận 2026-10-05.
  Tôi không đọc được `.env` (hook chặn secret và tôi không lách), nên đây là câu trả
  lời của người dùng, không phải số tôi đo. Hệ quả: `sendPhotoLink()` return trước
  `enqueueNotification()` nên **không dòng notification nào được tạo**, và `/health`
  chỉ đếm `notifications.failed > 0` nên con số đó mãi là 0. Tức **ngay lúc này**
  production ở trạng thái không khách nào nhận được ảnh và không bề mặt nào nói ra.
  Vì vậy 6 dòng `failed` là **lịch sử** (từ thời còn receiver, 2026-08), không phải
  trạng thái đang diễn ra — và OBS-03 là requirement giá trị nhất của phase này, vì
  nó là thứ duy nhất sẽ nói ra sự im lặng hiện tại.
  (`.env.example` có hai dòng khai biến này, dòng 8 và 28 — đừng lấy nó làm bằng chứng
  về production.)
- Baseline hàng chờ: `queued=136 queued_retries=0 total_retries=98`. Phase 17 không
  được làm số này đổi.
- DB production: 13 bảng, `.sqlite` 196608 byte, `-wal` 0, `synchronous = 2` qua
  `LocalStore`. `schema_version` **chưa** có trên production (xuất hiện lần đầu khi
  service được deploy lại với mã 14-05).
- Test baseline: 104 file / 1204 test xanh.

## Ranh giới

- `OPS-RUNBOOK.md` §8 và §10 **không sửa ở phase này** — đó là DOC-02/DOC-04,
  Phase 19.
- Không chạm `data/backups/` (23 file, D-07 của Phase 13 khoá) và không sửa crontab
  (dòng 1 là `PATH=` load-bearing của OPS-04).

---
*Viết 2026-10-05. Mọi D-xx là Claude's discretion — người dùng chưa duyệt từng cái.*
