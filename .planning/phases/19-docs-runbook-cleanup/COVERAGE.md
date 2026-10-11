# API Coverage — Phase 19 (Docs, Runbook & Cleanup)

No external API integration: Phase 19 chỉ sửa tài liệu — cả năm REQ (DOC-01..DOC-05) viết hoặc sửa văn xuôi, và đoạn mã chạy được duy nhất của phase là `web-slide/retired.js`, một file in một dòng ra stderr rồi thoát 1 và không `require` gì cả; không plan nào trong phase mở một client, một SDK hay một endpoint mới tới bất kỳ dịch vụ bên ngoài nào.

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
