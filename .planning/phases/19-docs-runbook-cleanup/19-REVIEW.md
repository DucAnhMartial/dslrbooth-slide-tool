---
phase: 19-docs-runbook-cleanup
reviewed: 2026-10-12T00:00:00Z
depth: standard
files_reviewed: 4
files_reviewed_list:
  - DEPLOYMENT.md
  - dslrbooth-agent/.planning/requirements.md
  - mirror-request/docs/OPS-RUNBOOK.md
  - web-slide/retired.js
findings:
  critical: 0
  warning: 2
  info: 2
  total: 4
status: issues_found
---

# Phase 19: Code Review Report

**Reviewed:** 2026-10-12
**Depth:** standard (incremental re-review, diff_base `80df291b048eb457d9b0b929e144c925cc73e460`)
**Files Reviewed:** 4
**Status:** issues_found

## Summary

Đã đối chiếu từng khẳng định mới của lát cắt này với mã nguồn đang có, không đọc báo cáo review trước hay sổ disposition.

Những điều đã kiểm và **khớp** với mã (không phải finding):

- `web-slide/retired.js`: chạy `node retired.js` và `npm start` đều in cảnh báo ra stderr và thoát với mã 1 (`rc=1`, kể cả khi stderr đi qua pipe). `process.exitCode = 1` hoạt động đúng; file không mở handle nào. `scripts.start` trong `web-slide/package.json` trỏ đúng `retired.js`; `main` vẫn là `server.js`; `README.md` của web-slide dùng `ExecStart=/usr/bin/node server.js` đúng như runbook mô tả.
- `DEPLOYMENT.md` §3: bốn khoá mọi-môi-trường (`AGENT_WS_TOKEN`, `DB_PASSWORD`, `CMS_USERNAME`, `CMS_PASSWORD_HASH`) và bốn chuỗi chỗ dành khớp từng ký tự với `required(...)` ở `mirror-request/src/config.ts:102-111`; bốn khoá chỉ-production khớp `config.ts:143-154`; `max_restarts: 10` khớp `ecosystem.config.js`. `NOTIFY_WEBHOOK_URL` / `ALERT_WEBHOOK_URL` rỗng đều đẩy cảnh báo làm `/health` thành `degraded` (`healthRoute.ts:206`, `:322`), không fallback (`config.ts:298-302`), và `sendPhotoLink` thoát trước `enqueueNotification` khi URL rỗng (`notificationService.ts:62-65`).
- Số đo §4: chạy lại thật cho ra 116 file test, 1367 test xanh, lint 0 lỗi / 21 cảnh báo, đúng dòng `Đo ngày 2026-10-12`.
- `requirements.md`: `main` = `dist/electron/main.js`; `node-windows` còn trong `package.json`, `service/install-service.js` còn được track, `npm run service:install` còn trỏ vào nó, `electron-builder.json` loại `!node_modules/node-windows/**/*`, `test/packaging-config.test.ts:130` khẳng định đúng việc đó, `src/` không import `node-windows`; bốn route của trigger server (`/dslrbooth-event`, `/health`, `/display`, `/display-state`) đều không xác thực và bind `127.0.0.1`; `startWithWindows`/`startRelayOnLaunch` mặc định `true` (`configStore.ts:75`).
- Các tham chiếu mục (OPS-RUNBOOK 14 mục, Agent runbook 9 mục, §3 §6 §8 §9 §10 §11 §12 §13 §14) đều trỏ đúng tiêu đề.

## Warnings

### WR-01: DEPLOYMENT.md mô tả kênh email/SMS và yêu cầu cấu hình SMTP/Twilio, nhưng mã không gửi email hay SMS

**File:** `DEPLOYMENT.md:45`, `DEPLOYMENT.md:176-177`, `DEPLOYMENT.md:488`, `DEPLOYMENT.md:659`
**Issue:** Tài liệu nói luồng dữ liệu kết thúc ở "email/SMS" (dòng 45), liệt kê `SMTP_HOST` `SMTP_PORT` `SMTP_SECURE` `SMTP_USER` `SMTP_PASS` `EMAIL_FROM` và `TWILIO_ACCOUNT_SID` `TWILIO_AUTH_TOKEN` `TWILIO_FROM_NUMBER` là các khoá "cần đặt" (dòng 176-177), và cổng trước sự kiện đòi "khách nhận email/SMS" (dòng 488, mục checklist dòng 659). Mã không có đường nào làm việc đó:

- `grep -rni "nodemailer\|twilio" mirror-request/src` chỉ trúng các khai báo kiểu trong `types.ts` và các giá trị mặc định trong `config.ts:186-194`; `package.json` không có dependency `nodemailer` hay `twilio`.
- `config.ts:112-113` tự ghi: "Delivery is handled by the optional photo webhook. SMTP/Twilio settings remain in the config type for backwards compatibility but are not needed."
- `notificationService.ts` chỉ `POST` JSON `{jobId, guestName, photoUrl, timestamp, mode}` tới `NOTIFY_WEBHOOK_URL`, và comment tại dòng 150-152 nói rõ "No contact details are sent". OPS-RUNBOOK không có chỗ nào nhắc SMTP hay Twilio.

Hậu quả: người triển khai mất công xin và dán thông tin SMTP/Twilio vào `.env` mà không có tác dụng, và bước kiểm "một lượt chụp thật, trọn vẹn tới email/SMS" không bao giờ thoả như viết, nên có thể kết luận sai là hệ thống hỏng hoặc, tệ hơn, tin rằng khách sẽ nhận email trong khi không có gì gửi. Chính lát cắt này vừa viết lại đúng đoạn nói về kênh giao ảnh (webhook) nhưng để nguyên các câu email/SMS bên cạnh.
**Fix:** Bỏ hai hàng Email/SMS khỏi bảng "Các khoá cần đặt nhưng không có fail-fast" (hoặc chuyển sang ghi "tồn tại trong config nhưng không dùng"); sửa dòng 45, 488, 659 thành "khách nhận ảnh qua receiver của `NOTIFY_WEBHOOK_URL`" (payload ở OPS-RUNBOOK §8), và đổi tiêu chí hoàn tất của lượt chụp thật thành "receiver nhận được POST có `jobId` và `photoUrl` đúng".

### WR-02: requirements.md AC-6 khẳng định "process exits" khi lỗi không xử lý, mã không làm vậy ở cả hai đường chạy

**File:** `dslrbooth-agent/.planning/requirements.md:144` (cũng `:43` FR-4.3 và `:185` bảng truy vết)
**Issue:** Dòng AC-6 vừa được viết lại nói: "Error logged with stack, process exits; no supervisor restarts it". Vế "process exits" sai:

- `dslrbooth-agent/src/index.ts:55-60` đăng ký `uncaughtException` và `unhandledRejection` chỉ để `logger.error(...)`. Khi đã có handler, Node **không** thoát, nên tiến trình tiếp tục chạy.
- Đường được đóng gói (`dist/electron/main.js`) không import `src/index.ts` và không có handler nào: `grep -rni "uncaught\|unhandledRejection" dslrbooth-agent/src` chỉ trúng `src/index.ts` và hai comment. Hành vi ở đó là mặc định của Electron (hộp thoại lỗi, ứng dụng không tự thoát).

Hệ quả là bảng truy vết dòng 185 (`FR-4.1–4.4 → src/index.ts (error handlers)`) cũng trỏ vào một file không thuộc ứng dụng được phát hành. Phần "no supervisor restarts it" thì đúng; cái sai là hành vi thoát, và nó đáng kể vì người đọc suy ra "lỗi nặng thì relay sẽ chết hẳn, có thể thấy được", trong khi thực tế relay có thể ở trạng thái nửa sống sau một lỗi không bắt.
**Fix:** Sửa AC-6 thành điều mã thực sự làm, ví dụ: "Legacy `src/index.ts`: error logged with stack, process keeps running. Electron app: no handler is registered, Electron's default applies; nothing logs the stack to the Agent log." Cập nhật FR-4.3 tương ứng (hoặc đánh dấu chưa đạt) và sửa dòng truy vết để không trỏ `src/index.ts` như nguồn của ứng dụng Electron.

## Info

### IN-01: Runbook §12 mô tả vòng lặp khởi động lại "mỗi vài giây" mà systemd/pm2 mặc định sẽ không duy trì

**File:** `mirror-request/docs/OPS-RUNBOOK.md:2324-2332`
**Issue:** Đoạn mới nói một entry giám sát chạy `npm start` dưới `Restart=always` biến guard thành "restart loop that reprints the warning every few seconds", và "that repeating line is the signal". Với systemd mặc định (`RestartSec=100ms`, `StartLimitBurst=5` trong 10s), unit sẽ dừng sau khoảng 5 lần với `start-limit-hit` và rơi vào trạng thái `failed`, không lặp vô hạn; pm2 cũng dừng ở `errored` sau `max_restarts` của nó. Dấu hiệu thật là vài dòng cảnh báo rồi một unit `failed`, không phải dòng lặp mãi. Lời khuyên hành động (gỡ entry) vẫn đúng.
**Fix:** Sửa thành "restarts a few times, then the supervisor gives up (systemd `failed` / `start-limit-hit`, pm2 `errored`); the warning line in the journal, or that failed state, is the signal".

### IN-02: Bảng Configuration của requirements.md thiếu khoá token của Agent

**File:** `dslrbooth-agent/.planning/requirements.md:125-132`
**Issue:** Bảng biến môi trường liệt kê `EXTENSION_SERVICE_WS_URL`, `DSLRBOOTH_*`, `TRIGGER_SERVER_PORT`, `LOG_*` nhưng không có `EXTENSION_SERVICE_WS_TOKEN`, trong khi `src/config.ts:143` đọc nó và `DEPLOYMENT.md` §7b liệt kê nó là một trong bốn giá trị cấu hình bắt buộc để Agent qua được xác thực `/agent` của máy chủ (`AGENT_WS_TOKEN` là khoá bắt buộc ở mọi môi trường). Lát cắt này đã viết lại phần mô tả sản phẩm sang Electron nhưng bảng cấu hình vẫn chỉ mô tả `.env`.
**Fix:** Thêm hàng `EXTENSION_SERVICE_WS_TOKEN | YES (bắt buộc để máy chủ chấp nhận kết nối) | — | Bearer token, phải bằng AGENT_WS_TOKEN của máy chủ`, và ghi chú rằng ứng dụng Electron nhập các giá trị này qua form chứ không qua `.env`.

---

_Reviewed: 2026-10-12_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
