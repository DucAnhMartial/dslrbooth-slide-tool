---
phase: 19-docs-runbook-cleanup
reviewed: 2026-10-11T12:44:00Z
depth: standard
files_reviewed: 6
files_reviewed_list:
  - DEPLOYMENT.md
  - dslrbooth-agent/.planning/requirements.md
  - dslrbooth-agent/README.md
  - mirror-request/docs/OPS-RUNBOOK.md
  - web-slide/package.json
  - web-slide/retired.js
findings:
  critical: 1
  warning: 4
  info: 2
  total: 7
status: issues_found
---

# Phase 19: Code Review Report

**Reviewed:** 2026-10-11T12:44:00Z
**Depth:** standard
**Files Reviewed:** 6
**Status:** issues_found

## Summary

Phase 19 là phase tài liệu. Đoạn mã chạy được duy nhất là `web-slide/retired.js` cùng dòng `scripts.start` trong `web-slide/package.json`. Tôi đã chạy cả hai: `node retired.js` và `npm start` đều in đúng một dòng stderr, thoát với mã 1, không bind cổng và không tạo `uploads/`. `retired.js` không `require` gì cả nên không có đường nào khác để nó bind cổng. Phần mã này đạt yêu cầu. Chỉ có hai điểm nhỏ ở mức Info.

Phần tài liệu thì không sạch. `OPS-RUNBOOK.md` phần lớn khớp với mã. Tôi đối chiếu từng giá trị với nguồn và chúng đều đúng:

- Mặc định `NOTIFY_MAX_RETRIES=6` và `NOTIFY_RETRY_BASE_DELAY_MS=5000`, tổng 315 giây.
- `ALERT_WEBHOOK_URL` không có fallback (`config.ts:302`, `healthRoute.ts:322`).
- Ngưỡng 8 lần từ chối thì `booth_busy_timeout`, nhịp giữ 10 giây nhân đôi tới trần 60 giây (`queueService.ts:836-847`).
- `readyRetryTotalMs=45000`, `readyPollMs=2000`.
- Các chuỗi lỗi của Agent (`Unknown action`, `Request timeout (10s)`, `Connection failed`, `Invalid JSON response`, chuỗi "a local session started…").
- Các biến `RETENTION_*`, `BACKUP_KEEP_COUNT`, `maxFiles: '14d'` và `maxSize: '20m'`.
- Cửa sổ replay 48 giờ và nhịp 1 giờ.
- Nhãn nút `Gửi lại ảnh` và route `/cms/api/notifications/resend`.
- Lệnh `better-sqlite3` kèm `dbstat` chạy được trên bản copy DB production. Số liệu 225/220/224/49/23/11 khớp từng dòng, và đúng là không có bảng `schema_version`.
- Tiêu đề mục §12 "The cutover: retiring `web-slide`" tồn tại, nên tham chiếu trong `retired.js` và `web-slide/README.md` không gãy.
- `BOOTH_RELEASE_TIMEOUT_MS` đúng là vestigial. `boothReleaseTimeoutMs` chỉ được gán và không được đọc ở đâu.

Không thấy bí mật hay PII khách bị lộ. Chỉ có email/điện thoại tổng hợp (`@example.com`, `0000000000`) và digest của image builder.

Vấn đề thật nằm ở `DEPLOYMENT.md`, file vừa được sửa trong phase nhưng vẫn còn một hướng dẫn mâu thuẫn trực tiếp với runbook mà chính phase này viết. Ngoài ra còn các con số cũ và hai dòng trong `requirements.md` sai so với mã.

## Critical Issues

### CR-01: DEPLOYMENT.md bảo vận hành đặt `NOTIFY_WEBHOOK_URL=` rỗng, trong khi rỗng nghĩa là không khách nào nhận được ảnh

**File:** `DEPLOYMENT.md:24` và `DEPLOYMENT.md:201`
**Issue:** Hai chỗ nói cùng một điều sai.

- Dòng 24 (bảng §0): "`NOTIFY_WEBHOOK_URL` đã để trống để không còn gọi tới nó".
- Dòng 201 (§3): "Đặt `NOTIFY_WEBHOOK_URL=` (trống) — `web-slide` đã ngưng."

`mirror-request/docs/OPS-RUNBOOK.md` nói ngược lại, và phần đó nằm trong phạm vi sửa của Phase 19.

- §12 (dòng 2028-2035): "`NOTIFY_WEBHOOK_URL` did not move, and was not removed… Turning `NOTIFY_WEBHOOK_URL` off to 'stop feeding the screen' would break NOT-01/NOT-02 and stop guests receiving their photos".
- §3 (dòng 313): rỗng thì service cảnh báo và bỏ qua việc giao ảnh.
- `.env.example`: "while it is EMPTY no notification is ever created and no guest receives a photo, and /health reports `degraded`".
- Mục B-5 trong `UAT-PENDING-v1.1.md` (được runbook trích ở dòng 1848) yêu cầu đặt cả hai khoá.

Người triển khai làm đúng theo `DEPLOYMENT.md` sẽ có một hệ thống chụp được ảnh nhưng không gửi email/SMS nào cho khách. `/health` báo `degraded` liên tục. Đây là tài liệu triển khai dẫn thẳng tới sự cố chức năng. Phase 19 đã sửa các dòng quanh đó (§3 dòng 187-199) nhưng bỏ sót hai dòng này.

Bảng "không có fail-fast" ở §3 (dòng 150-160) cũng không liệt kê `NOTIFY_WEBHOOK_URL`, `ALERT_WEBHOOK_URL`, `NOTIFY_MAX_RETRIES` hay `NOTIFY_RETRY_BASE_DELAY_MS`. Checklist §12 không có dòng nào nhắc đặt chúng.
**Fix:**
```markdown
<!-- dòng 24 -->
| `web-slide` | — | **Đã ngưng dùng.** Giữ lại trong repo làm tham chiếu. `NOTIFY_WEBHOOK_URL` thì KHÔNG để trống: đó là kênh giao ảnh cho khách (OPS-RUNBOOK §8, §12) |

<!-- dòng 201 -->
Đặt `NOTIFY_WEBHOOK_URL` thành địa chỉ receiver giao ảnh thật, và `ALERT_WEBHOOK_URL`
thành receiver cảnh báo hệ thống (hai khoá tách biệt, không fallback — OPS-RUNBOOK §3).
Để một trong hai rỗng thì /health đọc `degraded`; để NOTIFY_WEBHOOK_URL rỗng thì
không khách nào nhận ảnh.
```
Thêm hai dòng tương ứng vào bảng "không có fail-fast" và vào checklist §12.

## Warnings

### WR-01: DEPLOYMENT.md giữ các số kiểm thử và lint đã cũ, tự mâu thuẫn trong cùng file

**File:** `DEPLOYMENT.md:220`, `DEPLOYMENT.md:221`, `DEPLOYMENT.md:463`, `DEPLOYMENT.md:576`, `DEPLOYMENT.md:585`
**Issue:** Cùng một tài liệu nêu ba bộ số khác nhau cho cùng một câu hỏi.

- Dòng 220 ghi `npm test  # 82 file, 967 test`.
- Dòng 463 và 576 ghi "87/87 file, 1041/1041".
- Dòng 221 và 585 ghi lint "0 lỗi (12 cảnh báo là baseline)".

Tôi chạy `vitest run` trong `mirror-request` hôm nay và kết quả là 116 file, 1367 test, tất cả đều xanh. `eslint .` cho 0 lỗi và **21** cảnh báo. Người vận hành đối chiếu "12 cảnh báo" sẽ tưởng có 9 cảnh báo mới do thay đổi gần đây, hoặc ngược lại bỏ qua một lỗi thật vì tin đó là baseline. Phase 19 sửa DEPLOYMENT.md nhưng không làm mới các con số này.
**Fix:** Bỏ số cố định khỏi mã khối (`npm test  # phải xanh toàn bộ`, `npm run lint  # 0 lỗi`) và ghi số đo kèm ngày ở một chỗ duy nhất, chẳng hạn "đo 2026-10-11: 116 file, 1367 test; lint 21 cảnh báo". Dòng 463 và 576 là mô tả thời điểm Phase 11 đóng, nên thêm nhãn "tại lúc đóng Phase 11".

### WR-02: DEPLOYMENT.md xếp `CMS_USERNAME` và `CMS_PASSWORD_HASH` vào nhóm "không có fail-fast"

**File:** `DEPLOYMENT.md:150-156` (bảng "Các khoá cần đặt nhưng không có fail-fast", hàng CMS)
**Issue:** `mirror-request/src/config.ts:110-111` gọi `required('CMS_USERNAME', 'replace-with-cms-username')` và `required('CMS_PASSWORD_HASH', 'replace-with-cms-password-hash')`. OPS-RUNBOOK §3 ghi hai khoá này là "Required in **every** environment" và "Startup throws". Hai khoá này có fail-fast, và có cả khi không phải production. Người đọc DEPLOYMENT.md sẽ nghĩ bỏ trống thì service vẫn lên. Trong thực tế service từ chối khởi động và pm2 crash-loop tới `max_restarts: 10`, đúng kịch bản §3 nói là cần tránh.
**Fix:** Chuyển hàng CMS ra khỏi bảng "không có fail-fast" và thêm một đoạn: "Hai khoá CMS bắt buộc ở mọi môi trường (không chỉ production); thiếu hoặc còn giá trị `replace-with-…` thì service không khởi động".

### WR-03: `requirements.md` NFR-3.4 mâu thuẫn với README và mã của trigger server

**File:** `dslrbooth-agent/.planning/requirements.md:70`
**Issue:** Dòng NFR-3.4 vẫn ghi `No unauthenticated admin endpoints | Only /health public`. Phase 19 vừa sửa NFR-3.3 ngay phía trên, và `README.md:129` mới viết rằng `/dslrbooth-event` và `/display-state` không xác thực gì. `src/triggers/server.ts:56,77,78` đăng ký công khai bốn route: `/dslrbooth-event`, `/health`, `/display` và `/display-state`. Chỉ `/health` public là sai. Điều đúng là việc lắng nghe trên loopback mới là kiểm soát truy cập duy nhất, và chính NFR-3.3 mới sửa đã nói điều đó. Hai dòng liền kề trong cùng bảng đang nói ngược nhau.
**Fix:**
```markdown
| NFR-3.4 | No endpoint on the trigger server authenticates; access control is the loopback bind (NFR-3.3) | `/dslrbooth-event`, `/health`, `/display`, `/display-state` are all reachable only from this machine |
```

### WR-04: `requirements.md` NFR-4.3 vẫn mô tả Agent là Windows Service dùng `node-windows`

**File:** `dslrbooth-agent/.planning/requirements.md:77` (cũng dòng 4 và dòng 141, AC-5)
**Issue:** NFR-4.3 ghi "Windows Service: auto-start on boot, restart on crash | `node-windows`". `DEPLOYMENT.md` §7 và `OPS-RUNBOOK-AGENT.md` §6 mô tả sản phẩm thật là một ứng dụng Electron có tray, kèm hai ô "tự chạy relay" và "khởi động cùng Windows", đóng gói bằng electron-builder. `package.json` có `electron` ^43.4.0. `grep node-windows dslrbooth-agent/src` không ra kết quả nào, nên thư viện chỉ còn nằm trong `package.json`. Phase 19 dọn NFR-3.3 nhưng để lại tiêu chí nghiệm thu AC-5 ("Agent installed as Windows Service") không còn đúng với bản đã giao. Đây là sai lệch có sẵn từ trước, nhưng cùng bảng, cùng mục đích "tài liệu nói sai về thứ nó mô tả".
**Fix:** Sửa NFR-4.3 và AC-5 theo mô hình Electron tray, hoặc ghi chú rõ "superseded by Phase 10 Electron packaging". Nếu `node-windows` thật sự không còn dùng, gỡ khỏi `package.json` ở một phase mã nguồn riêng.

## Info

### IN-01: `retired.js` gọi `process.exit(1)` ngay sau `console.error`

**File:** `web-slide/retired.js:19-24`
**Issue:** Trên Linux stderr nối với file, TTY hay pipe đều ghi đồng bộ, nên dòng cảnh báo không bị mất. Tôi đã chạy thử và thấy dòng in ra đầy đủ. Tuy nhiên `process.exit()` cắt ngang mọi thao tác ghi bất đồng bộ còn dở. Node nêu rõ pipe có thể bất đồng bộ trên Windows, và đó là nền tảng của máy booth. Chỉ có `npm start` bị chặn, nên rủi ro thực rất thấp. Chỗ này đáng sửa vì cả mục đích của file là "in đúng một dòng rồi thoát".
**Fix:**
```js
console.error(MESSAGE)
process.exitCode = 1
```
Process sẽ tự thoát khi không còn việc, vì file không mở handle nào.

### IN-02: Dưới một supervisor có `Restart=always`, `npm start` thoát mã 1 sẽ thành vòng lặp khởi động lại liên tục

**File:** `web-slide/retired.js:24`, `web-slide/README.md:147`
**Issue:** `web-slide/README.md` vẫn có unit systemd mẫu chạy `node server.js` và OPS-RUNBOOK §12 hướng dẫn tìm supervisor đang giữ nó. Nếu có host nào đang chạy một supervisor gọi `npm start` với chính sách restart, thay đổi này biến "app chạy" thành "app crash-loop in một dòng stderr mỗi vài giây". Điều đó vẫn tốt hơn việc app chạy thật. Nhưng runbook §12 mô tả guard là "ngăn bind cổng" mà không nhắc tới hệ quả này, nên người thấy log lặp có thể hiểu nhầm là service hỏng.
**Fix:** Thêm một câu vào đoạn "`npm start` in `web-slide` is guarded" của OPS-RUNBOOK §12: một supervisor còn sống sẽ restart-loop và in lại cảnh báo. Đó là tín hiệu để gỡ supervisor, không phải để sửa app.

---

_Reviewed: 2026-10-11T12:44:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
