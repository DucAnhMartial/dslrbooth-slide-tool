# Phase 13: Operator Gate - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-10-02
**Phase:** 13-operator-gate
**Areas discussed:** none — user deferred all four to Claude's discretion

---

## Cách người dùng kết thúc thảo luận

Bốn gray area được trình ra. Người dùng trả lời:
**"Không cần thảo luận đâu cứ theo rcm của bạn đi"**.

Nên **không area nào được thảo luận**, và toàn bộ D-01..D-14 trong CONTEXT.md
là đề xuất của Claude, không phải lựa chọn người dùng đã cân nhắc từng mục.
CONTEXT.md mở đầu mục `<decisions>` bằng đúng ghi chú đó, để một agent sau
không đọc chúng như ràng buộc đã khoá.

---

## Các area đã trình ra (không ai được chọn)

### 1. Cách đo `file_upload.param1` (MEA-02)

| Option | Description | Selected |
|--------|-------------|----------|
| Đọc log Agent có sẵn | `triggers/server.ts:66` đã in trọn params ở mức `info`; retention 14 ngày nên log 2026-08-18 đã mất, cần một lượt chụp mới | |
| Listener thô thay Agent | Ghi nguyên văn query string, không qua bộ lọc `typeof value === 'string'` của Agent | |
| Cả hai, cùng một lượt chụp | — | ✓ *(Claude chốt, D-01)* |

**Vì sao Claude chọn cả hai:** trigger server của Agent lọc
`typeof value === 'string'`, nên một `param1` lặp (Express đọc thành array) bị
bỏ âm thầm. Đọc log Agent một mình **không phân biệt được** "dslrBooth không
gửi" với "Agent đã bỏ" — và hai kết luận đó dẫn tới hai Phase 15 khác nhau.

### 2. Chứng minh OPS-01 an toàn

| Option | Description | Selected |
|--------|-------------|----------|
| Reboot thật, Agent tắt | Dựa vào `isAgentOnlineCb()` — không Agent thì `tick()` không dispatch | ✓ *(Claude chốt, D-05)* |
| Store tạm / `.env` tạm | Không chạm DB production | |
| Kéo QUE-06 lên Phase 13 | Dọn hàng chờ trước khi bật service | |

**Vì sao:** store tạm chỉ chứng minh "pm2 khởi động được một process", không
chứng minh "service production tự lên sau reboot" — đo sai thứ. Kéo QUE-06 lên
là đổi phạm vi phase để mua một an toàn mà `isAgentOnlineCb()` đã cho sẵn, và
đã được chứng minh một lần trong production (job `3X818VEJ`).

### 3. PII trong backup và log

| Option | Description | Selected |
|--------|-------------|----------|
| Siết quyền là đủ | `chmod 600/700`, giữ nguyên 10 bản backup | ✓ *(Claude chốt, D-07)* |
| Xoá bản cũ trước khi siết | Giảm số bản chứa PII | |
| Gộp thành một bản mã hoá | — | |

**Vì sao:** 10 bản đó là **điểm hồi phục duy nhất đang tồn tại** (gần nhất
2026-08-21) cho tới khi OPS-04 (Phase 14) xanh. Xoá chúng trước lúc đó là đổi
một rủi ro bảo mật thành một rủi ro mất dữ liệu — hướng sai.

### 4. Nơi ghi số đo

| Option | Description | Selected |
|--------|-------------|----------|
| Một file `13-MEASUREMENTS.md` | Mỗi MEA một mục, mỗi mục kết bằng dòng `**Quyết định:**` | ✓ *(Claude chốt, D-11)* |
| Mỗi MEA một file | — | |
| Có commit ảnh chụp màn hình | — | ✗ *(Claude từ chối, D-12)* |

**Vì sao không commit ảnh:** ảnh `Sharing Status` có thể chứa tên sự kiện của
khách hàng và thumbnail ảnh khách. Chữ đủ để tái lập số đo; ảnh không thêm gì
mà thêm rủi ro.

---

## Claude's Discretion

Toàn bộ phase. Những chỗ Claude **cố ý để mở** cho planner: ngôn ngữ và vị trí
của listener MEA-02; cổng cho listener tạm (không dùng lại `3001`); thứ tự giữa
khối MEA và khối OPS; giá trị `max_restarts` và cơ chế kiểm tra `/health`
(cron hay systemd timer); địa chỉ email test cho MEA-05.

---

## Phát hiện mới trong lúc nạp context

**Logger của Agent không mask và đang ghi capability URL của ảnh khách.**
`dslrbooth-agent/src/logging/logger.ts` không có bộ mask nào, trong khi
`triggers/server.ts:66` in trọn params ở mức `info` — gồm `param2`
(`https://fotoshare.co/i/...`) — vào `logs/app-*.log`, giữ 14 ngày. Đúng giá
trị mà server **cố ý từ chối log** (T-07-20). Không có trong audit
2026-10-02 → đã thêm vào audit (M13) và deferred sang Phase 18 (D-09, D-10).

**Giả thuyết mạnh về MEA-02.** Bằng chứng cũ đã nghiêng về "không có `param1`":
trong cả hai lần đo, `processing_start` hiện `param1..param5` và `printing`
hiện `param1..param3`, nhưng `file_upload` chỉ hiện `param2` và `param3`.
Nếu số đo xác nhận, PHO-01 chết và Phase 15 đi nhánh B (D-03).

---

## Deferred Ideas

- Mask cho logger Agent → Phase 18
- Xoá/mã hoá 10 bản backup cũ → Phase 14, sau OPS-04
- `/api/share/email` làm kênh gửi dự phòng → milestone sau
- Khoá booth khi không có sự kiện (fail-open/fail-closed) → Phase 16, BTH-06
- Dọn hàng chờ → Phase 16, QUE-06 (cố ý không kéo lên)
