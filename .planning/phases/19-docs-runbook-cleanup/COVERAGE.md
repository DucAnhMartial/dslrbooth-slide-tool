# API Coverage — Phase 19 (Docs, Runbook & Cleanup)

No external API integration: Phase 19 chỉ sửa tài liệu; đoạn mã chạy được duy nhất là `web-slide/retired.js` (in một dòng rồi thoát 1, không `require` gì). Không plan nào mở client, SDK hay endpoint mới tới dịch vụ bên ngoài.

Chi tiết của bản khai trên, tách ra khỏi dòng khai báo vì cổng `api-coverage.verify-pre` giới hạn phần lý do ở 200 ký tự: cả năm REQ của phase (`DOC-01`..`DOC-05`) chỉ viết hoặc sửa văn xuôi, không REQ nào thêm một bề mặt gọi ra ngoài.

## Vì sao probe báo `detected: true`, và vì sao đó là dương tính giả

`api-coverage.cjs` trả về đúng **một** tín hiệu: động từ `consumes` cộng danh từ `webhook`.
Đoạn khớp mà chính probe in ra là một **chuỗi trong một script cổng** nằm trong một PLAN của
Phase 19 (`if(!/ALERT_WEBHOOK_URL/.test(cfg))die("UNOBSERVABLE: ALERT_WEBHOOK_U…`). Tức là từ
khoá nằm trong một probe *đọc tên biến môi trường trong tài liệu*, không nằm trong mã gọi một
API. Probe bỏ khối fence trước khi quét nhưng một chuỗi JS trong một thẻ `<automated>` không
phải khối fence, nên nó lọt.

Đã tự kiểm lại phạm vi phase thay vì tin kết luận trên:

- `NOTIFY_WEBHOOK_URL` và `ALERT_WEBHOOK_URL` là hai webhook **đi ra** mà
  `mirror-request` đã có từ các phase trước (NOT-01/NOT-02 và NOT-05). Phase 19 **mô tả**
  chúng trong `DEPLOYMENT.md` và `OPS-RUNBOOK.md`; nó không thêm, không đổi, không gọi.
- `git diff --stat` giữa `PHASE 19 BASE` (`c424cc1`) và HEAD trên
  `mirror-request/src`, `mirror-request/test`, `dslrbooth-agent/src`, `dslrbooth-agent/test`
  là rỗng, và cổng P9 của `19-01-PLAN.md` giữ nó rỗng cho cả phase.
- Việc đọc trang release notes của hãng (`19-02-PLAN.md` Task 1) là **một phép đo một lần**
  trên một trang HTML công khai để đính chính một claim về phiên bản, không phải một tích hợp:
  không có capability surface nào để liệt kê, không có khoá, không có SDK, và kết quả được ghi
  vào sổ kèm ngày đọc.

Theo nhánh dương-tính-giả mà `ai-integration` quy định: **không** bịa một hàng capability nào
cho một tích hợp không tồn tại. Đây là bản khai có lý do thay cho một ma trận, và cổng
`api-coverage.verify-pre` nhận bản khai này.

_Ghi: 2026-10-11 (lượt gap-closure Phase 19, `19-06` + `19-07`)._
