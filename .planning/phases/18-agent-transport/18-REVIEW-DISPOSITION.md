---
phase: 18-agent-transport
source: 18-REVIEW.md
review_status: issues_found
recorded: 2026-10-12
findings:
  critical: 0
  warning: 1
  info: 1
  total: 2
dispositions:
  open: 2
  fixed: 0
  deferred: 0
  rejected: 0
---

# Phase 18 — Code Review Disposition (lượt review lại có giới hạn, 2026-10-12)

Một dòng cho mỗi finding của `18-REVIEW.md`. Mặc định là `open` — đã được nhìn thấy và
ghi nhận, **chưa** được xử lý. Code review là advisory; nó không chặn Phase 18.

**Phạm vi của lượt này:** đúng một file, `mirror-request/src/queue/queueService.ts`, vì
đó là file nguồn duy nhất trong tập `covered_files` của phase thay đổi kể từ lần review
2026-10-06 (commit `0b7c22c`, một hunk `+16/−3` nằm hoàn toàn trong một khối comment).

**ID của bản này KHÔNG trỏ cùng finding với bản 2026-10-06.** Reviewer đánh số theo từng
báo cáo. Bản ledger đầy đủ chín finding của lượt trước — gồm quyết định `deferred` của
WR-02 kèm lý do, mục `## Đính chính WR-05`, mục `## Chờ quyết định của người dùng` và mục
"Bảy chỗ reviewer soi kỹ và xác nhận ĐÚNG" — được giữ nguyên văn ở
`18-REVIEW-DISPOSITION.pre-rereview.md` (và báo cáo cũ ở `18-REVIEW.pre-rereview.md`).
Xem mục `## Mang theo từ lượt 2026-10-06` bên dưới.

## Dispositions

| ID | Severity | Tóm tắt | Disposition | Ghi chú |
|----|----------|---------|-------------|---------|
| WR-01 | Warning | Comment mới ở `queueService.ts:1825-1827` khai sai rằng dòng `bindSendCommand` "has its own source gate (GATE-WR05)" | `open` | **Đã xác minh bằng phép đọc, không suy luận.** `GATE-WR05` là lệnh `node -e` ở `18-09-PLAN.md:247`; nó `readdirSync("mirror-request/test")`, lọc `*.test.ts`, tìm `createQueueService(` thiếu `process.env.LOCAL_STORE_PATH`. Nó **không** đọc `queueService.ts` — chuỗi `queueService` không xuất hiện trong lệnh. Bảng ở `18-09-PLAN.md:137` cũng tự ghi phạm vi là "chạy trên `mirror-request/test/`". Cổng thật từng phủ dòng đó là lệnh `node -e` không tên ở `18-03-PLAN.md:232` (in `AGT-10 QUEUE OK`), và nó chỉ sống trong `<verify>` của một plan, không có trong repo. `agent-send-command-failure.test.ts:391` tự khai trong tên `describe` là "closure composed exactly as the store-less factory … wires it" — một bản sao tay, nên nó vẫn xanh nếu dòng factory bị xoá. Kết luận: **không gì trong repo canh dòng đó**, trái hẳn điều comment hàm ý. Chưa sửa: đây là một dòng dưới `src/`, ngoài phạm vi mọi plan đã có. |
| IN-01 | Info | 12/16 dòng comment thêm vào là lịch sử sửa đổi và chuyện vệ sinh test, đặt sai chỗ trong khối `if (agentServer)` | `open` | Nội dung đã có ở `18-REVIEW-DISPOSITION.pre-rereview.md` và `18-09-MEASUREMENTS.md`. Đề nghị của reviewer: chuyển phần cảnh báo hai-handle lên doc comment của `createQueueService`, giữ lại 3 dòng về đường late-failure trong khối `if`. |

## Hệ quả lan sang báo cáo xác minh

`18-VERIFICATION.md:128` **lặp lại** chính mệnh đề sai của WR-01: nó viết "cổng nguồn
`GATE-WR05` vẫn xanh sau commit" như thể cổng đó phủ dòng `bindSendCommand`. Đây là chuỗi
lan truyền đáng ghi lại: `18-09` viết comment sai → verifier đọc comment rồi lặp lại nó
trong báo cáo → chỉ một lượt review có giới hạn vào đúng file đó mới bắt được. Dòng 128
chưa sửa, cùng lý do như WR-01: nó chờ một quyết định, không chờ một task.

## Mang theo từ lượt 2026-10-06

Các quyết định sau **vẫn còn hiệu lực** và không bị lượt này thay thế — chúng không có
dòng ở bảng trên chỉ vì lượt này không review lại các file đó:

- `WR-02` (cũ) — guard của `onCommandWriteFailed` nhận diện job, không nhận diện lần
  dispatch: `deferred` do THIẾU THÔNG TIN, chờ phép đo `A-13`.
- `WR-01`/`WR-03`/`WR-04`/`WR-05` (cũ) — `fixed` ở `18-07`/`18-08`/`18-09`.
- `WR-06` (cũ) — `closed`, đã đóng ở `19-01-PLAN.md`.
- `IN-01`/`IN-02`/`IN-03` (cũ) — `open`.
- Hai mục chờ quyết định của người dùng: (a) `handleStall` tính một retry cho khách bị
  người đi ngang huỷ phiên; (b) mệnh đề allow-list `/display` của ROADMAP Success
  Criterion 4 — mục (b) nay đã được ROADMAP đính chính ngày 2026-10-09.
