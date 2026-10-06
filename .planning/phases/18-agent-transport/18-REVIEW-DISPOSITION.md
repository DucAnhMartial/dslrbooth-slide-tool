---
phase: 18-agent-transport
source: 18-REVIEW.md
review_status: issues_found
recorded: 2026-10-06
findings:
  critical: 0
  warning: 6
  info: 3
  total: 9
dispositions:
  open: 9
  fixed: 0
  deferred: 0
  rejected: 0
---

# Phase 18 — Code Review Disposition

Một dòng cho mỗi finding của `18-REVIEW.md`. Mặc định là `open` — tức đã được nhìn
thấy và ghi nhận, **chưa** được xử lý. Mục đích của sổ này là để một finding đã
triage phân biệt được với một finding bị quên, vì bản thân các con số đếm trong
REVIEW.md chỉ nói có bao nhiêu finding, không nói điều gì đã xảy ra với từng cái.

Code review là advisory — nó không chặn Phase 18. Không finding nào là Critical.

## Dispositions

| ID | Severity | Tóm tắt | Disposition | Ghi chú |
|----|----------|---------|-------------|---------|
| WR-01 | Warning | Clamp AGT-09 bỏ nhầm `session_end` của chính khách hiện tại khi outbox gửi lại | `open` | **Đã xác minh bởi orchestrator.** `sessionAcked` gọi `store.setBoothCurrentJob(jobId)` (`queueService.ts:598`) đẩy `updated_at` lên hiện tại; `session_end` replay đi liền sau mang timestamp gốc cũ hơn dung sai 5000 ms nên bị bỏ → attempt không đóng, busy timer hết hạn, khách bị tính một retry. Không test nào phủ. Finding có hệ quả cao nhất của lượt review này. |
| WR-02 | Warning | Guard của `onCommandWriteFailed` nhận diện job, không nhận diện lần dispatch | `open` | Lỗi ghi socket tới trễ có thể requeue nhầm một lần dispatch mới của cùng jobId. Đề xuất token theo lần dispatch (so `dispatched_at`). |
| WR-03 | Warning | `onCommandWriteFailed` chạy trong callback `ws.send` không `try/catch`, `src/` không có handler `uncaughtException` | `open` | Một lỗi SQLite ném ra ở đây làm sập service. |
| WR-04 | Warning | Không kiểm generation giữa `await sleep` và `startSession` kế tiếp | `open` | Một `session_start` tới trong lúc chờ vẫn để lọt thêm một lần gọi booth, và `command-retry-until-ready.test.ts:78` đang khẳng định đúng hành vi "gọi 2 lần". Liên quan AGT-08 nhưng không phải cùng lỗ mà bộ đếm thế hệ đóng. |
| WR-05 | Warning | Test mới `health-ingestion.test.ts:144` mở DB **production** | `open` | **Đã xác minh bởi orchestrator.** `createQueueService(agentServer)` một tham số → mặc định `CONFIG.LOCAL_STORE_PATH`. Đây là nguyên nhân `-shm` mtime dịch sau mỗi lần chạy suite. Ba file test làm vậy (`cms-upload-boundary`, `cms-upload-ip-order`, và file mới này) — 18-01 thêm cái thứ ba. Trớ trêu: 18-05 khai đúng prohibition này, nhưng viết sau khi 18-01 đã chạy. `.sqlite` và `-wal` không đổi byte nào, nên chưa có ghi nào lọt. |
| WR-06 | Warning | `dslrbooth-agent/README.md:129` vẫn ghi `0.0.0.0:3001` | `open` | **Đã xác minh.** Trái với AGT-12 sau `branch-a-loopback`. `NFR-3.3` trong `dslrbooth-agent/.planning/requirements.md` cũng cũ như vậy. Thuộc loại tài liệu — Phase 19 sở hữu DOC-02/DOC-04. |
| IN-01 | Info | `lastEventAt` ghi cả với event bị lọc, trái mô tả của chính field | `open` | — |
| IN-02 | Info | Drift gate chỉ nhận dạng `eventType === '<literal>'` | `open` | Một nhánh viết bằng cú pháp khác có thể lọt qua cổng chống lệch của AGT-11. |
| IN-03 | Info | Danh sách `['']` qua được validate nhưng không khớp event thật nào | `open` | Fail-open vẫn an toàn (không mất event), chỉ là validate chưa chặt. |

## Ngoài phạm vi, đã loại trước khi review

Sáu mục sau được nêu cho reviewer là out-of-scope vì đã biết và đã ghi ở nơi khác;
chúng **không** phải finding của lượt này và không có dòng ở bảng trên:

- `viewHealthProbe.ts` thiếu guard `DB_USER` rỗng — audit L7, ROADMAP Backlog
- `OPS-RUNBOOK.md` cũ — Phase 19 sở hữu DOC-02/DOC-04
- Ack `a local session started while waiting for the start screen` không khớp
  `/not on the start screen/i` ở `queueService.ts:818` → `handleStall` ở 833 tính một
  retry cho khách bị người đi ngang huỷ. Đã ghi ở 18-02 và 18-05 cho người dùng quyết.
- Test có sẵn mở DB production (nay WR-05 cho thấy có cả một test **mới**)
- `crypto.randomUUID` dưới target `pkg` node18 chưa kiểm — `build:exe` cố ý không chạy
- ~15,3% UUID mất chữ số qua `mask()` trong log server — thay đổi legibility đã chấp nhận

## Bảy chỗ reviewer soi kỹ và xác nhận ĐÚNG

Ghi lại để lần sau không phải soi lại:

- `dbPoller.ts` — hai điểm stamp đều trong `doPoll()`, nhánh `records.length === 0` vẫn stamp, không chỗ nào suy sức khoẻ từ `db_poll_cursor.updated_at`
- `healthRoute.ts` — `warnings.push` nằm **trên** khối `return`, nên `status` đổi đúng
- `liveConfig.ts` — `assignDerived` từ chối mảng rỗng, `null`, không phải mảng, phần tử không phải chuỗi; frame xấu sau frame tốt vẫn giữ danh sách tốt; nhánh `default` kiểu `never` có hiệu lực với `tsc`
- `agent.ts` — thứ tự trong `onEvent` đúng: reset display `session_end` → bump generation → bộ lọc AGT-11 → outbox
- `commands.ts` — snapshot generation lấy trước `await closeDisplay()`, và lấy riêng cho từng command
- `triggers/server.ts` — `server.on('error')` đăng ký cùng khối đồng bộ với `listen`
- Clamp AGT-09 — chỉ đọc store khi `timestamp` là số hữu hạn, và chỉ trong nhánh `session_end`

Ba Hard rule của `mirror-request/CLAUDE.md` không bị vi phạm.
