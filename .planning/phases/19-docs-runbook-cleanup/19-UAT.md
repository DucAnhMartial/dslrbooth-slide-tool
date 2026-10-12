---
status: testing
phase: 19-docs-runbook-cleanup
source: [19-VERIFICATION.md]
started: 2026-10-12T02:46:26Z
updated: 2026-10-12T02:46:26Z
---

## Current Test

number: 1
name: MEA-01 (chặn 19-05) — một người đứng tại máy booth đọc phiên bản dslrBooth ở màn hình About và trạng thái auto-update, ghi vào `.planning/phases/13-operator-gate/13-MEASUREMENTS.md` dòng 20, rồi chạy 19-05
expected: |
  Năm chỗ giữ chỗ marker được điền nguyên văn số đo; DOC-01 và DOC-03 mới được tick.
  Vì sao cần người: không có cách đọc phiên bản của một ứng dụng trên máy booth từ repo.
  Agent không được suy ra từ bản mới nhất hay từ tài liệu.
awaiting: user response

## Tests

### 1. MEA-01 (chặn 19-05) — đọc phiên bản dslrBooth ở màn hình About và trạng thái auto-update trên máy booth, ghi vào `13-MEASUREMENTS.md` dòng 20, rồi chạy 19-05
expected: Năm chỗ giữ chỗ marker được điền nguyên văn số đo; DOC-01 và DOC-03 mới được tick
result: [pending]

### 2. Đọc `OPS-RUNBOOK` §2 như người đang dọn đĩa (19-03 D6)
expected: Biết bảng nào chiếm chỗ, chạy lệnh chỉ đọc nào; hiểu rằng không gì lên lịch `db:retention`; mục "What Phases 15 and 16 will invalidate here" đọc như một bàn giao
result: [pending]

### 3. Đọc đoạn "With Retake OFF, the behaviour is unmeasured" và bốn sự thật bất lợi ở `OPS-RUNBOOK` §14 (19-04 D4)
expected: Đọc như bản tường trình trung thực về cấu hình chưa ai thử, không phải khuyến nghị đội lốt câu rào đón
result: [pending]

### 4. Đọc ba khối "Đính chính 2026-10-11" (`07-EVIDENCE`, `11-RESEARCH-OPERATOR`, `REFERENCE` §7.4), khối "Đính chính 2026-10-12 (v8.1.26)" ở `PROJECT.md:106` / `ROADMAP.md:91`, và hàng UAT `A-14` (19-02 D5; 19-07)
expected: Đọc như sửa lại niềm tin cũ của chính dự án, không khẳng định hành vi `/api/cancel` trước v8.3.0 như sự thật; `A-14` đủ rõ để một người lạ ở booth làm theo
result: [pending]

### 5. Đọc đoạn "npm start in web-slide is guarded; node server.js is not" ở `OPS-RUNBOOK` §12 (19-01 D2; 19-07 human-check)
expected: Hiểu giới hạn của guard (`node server.js` và unit systemd mẫu vẫn khởi động được app đã ngưng) và hiểu việc cần làm khi thấy cảnh báo lặp là gỡ entry supervisor. Lưu ý IN-01 của review — câu "restart loop mỗi vài giây" có thể quá lời với systemd/pm2 mặc định
result: [pending]

### 6. Đọc mục con mới của `DEPLOYMENT.md` §3 (ba nhóm khoá: bắt buộc mọi môi trường / chỉ production / không fail-fast) như người dựng `.env` lần đầu (19-06 human-check)
expected: Phân biệt được ba nhóm và hiểu hai khoá webhook là hai kênh không fallback
result: [pending]

## Summary

total: 6
passed: 0
issues: 0
pending: 6
skipped: 0
blocked: 0

## Gaps
