---
status: partial
phase: 18-agent-transport
source: [18-VERIFICATION.md]
started: 2026-10-08
updated: 2026-10-09
---

## Current Test

[testing paused — 5 items outstanding]

## Tests

### 1. A-10 — SC3: bốn loại trigger vô dụng không còn chảy xuống đĩa
expected: Không dòng `countdown`/`countdown_start`/`file_download`/`sharing_screen` nào trong `event-outbox.jsonl` và `agent_event_replay`; sáu loại kia tới đủ
result: blocked
blocked_by: physical-device
reason: "tạm thời gác lại toàn bộ UAT. tập trung vào hoàn thiện sản phẩm đã nhé. Tôi sẽ UAT sau"
why_human: Cần Agent bản mới cài trên booth + dslrBooth + máy ảnh. Bằng chứng mã/đơn vị đã mạnh (4 ca đỏ khi phá bộ lọc, drift gate assert size 6), nhưng "lượt chụp thật" không chạy được trên host này. Agent không được nối production trước QUE-06 nên cần instance server rời hoặc stub.

### 2. A-12 — SC4: trigger không với được từ LAN
expected: |
  (a) Đọc URL trigger **nguyên văn** ở dslrBooth `Settings → General → Triggers` TRƯỚC khi cài — nếu là `localhost` thì đổi sang `127.0.0.1`;
  (b) xác nhận không ai cần `/display` từ máy khác;
  (c) `curl` từ một máy khác trong LAN → `ECONNREFUSED` (không phải 403, không phải 200);
  (d) chụp thật cục bộ vẫn sinh event.
result: blocked
blocked_by: physical-device
reason: "tạm thời gác lại toàn bộ UAT. tập trung vào hoàn thiện sản phẩm đã nhé. Tôi sẽ UAT sau"
why_human: `trigger-bind.test.ts` chứng minh được **bind** (`127.0.0.1`, có đối chứng `0.0.0.0`, đỏ khi phá) chứ không chứng minh **topology**. Rủi ro `localhost` → `::1` phía .NET vẫn `[ASSUMED]` — nếu URL là `localhost` thì trigger có thể mất hẳn giữa sự kiện. Nhánh A được chọn khi MEA-06 chưa có kết quả.

### 3. A-11 — build:exe và AGT-06 trên booth thật
expected: |
  (a) `npm --prefix dslrbooth-agent run build:exe` chạy được và `crypto.randomUUID` có mặt trong target `pkg node18-win-x64`;
  (b) cài lại Agent;
  (c) hai lifetime Agent sinh hai `event_id` khác nhau, cả hai nằm trong `agent_event_replay` của instance server rời, không đụng PRIMARY KEY;
  (d) `start_session` khi booth không ở màn start rồi bấm start tại booth → ack `a local session started while waiting for the start screen`, vòng retry huỷ đúng.
result: blocked
blocked_by: release-build
reason: "tạm thời gác lại toàn bộ UAT. tập trung vào hoàn thiện sản phẩm đã nhé. Tôi sẽ UAT sau"
why_human: `build:exe` cố ý không chạy trên host này (`npm run build` không gọi `pkg`). `crypto.randomUUID` dưới target `pkg node18` vẫn `[ASSUMED]` từ 18-05.

### 4. A-9 — đo lệch đồng hồ booth/host
expected: Lệch nhỏ hơn `AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS` (5000 ms, `[ASSUMED]`). Đọc `timestamp` của heartbeat Agent; đếm dòng warn `session_end dropped as stale replay … delta_ms=`.
result: blocked
blocked_by: server
reason: "tạm thời gác lại toàn bộ UAT. tập trung vào hoàn thiện sản phẩm đã nhé. Tôi sẽ UAT sau"
why_human: Cần service sống (sau QUE-06) và Agent nối vào. **Chỉ đếm các dòng `ref=booth_updated_at`** — một `delta_ms` đo theo mốc `ref=attempt_start` là tuổi event trên **cùng một đồng hồ**, không phải lệch đồng hồ, nên gộp hai loại sẽ làm sai phép đo (18-07 ghi điều này).

### 5. A-13 — cửa sổ kích hoạt của WR-02
expected: Đo xem một callback lỗi `ws.send` có thể tới **sau** một lần re-dispatch của cùng `jobId` hay không. Nếu có, WR-02 (token theo lần dispatch, so `dispatched_at`) cần một plan; nếu không, đóng lại là `rejected`.
result: blocked
blocked_by: other
reason: "tạm thời gác lại toàn bộ UAT. tập trung vào hoàn thiện sản phẩm đã nhé. Tôi sẽ UAT sau"
why_human: WR-02 hoãn vì **thiếu thông tin**, không vì khó. Bản sửa phải xuyên một token qua seam `bindSendCommand` mà 18-03 vừa dựng, và cửa sổ kích hoạt chưa bao giờ được đo. Header của `agentServer.ts` còn khai ca TCP half-open ngoài phạm vi và giao cho heartbeat watchdog 30 giây.

## Summary

total: 5
passed: 0
issues: 0
pending: 0
skipped: 0
blocked: 5

## Gaps

Không có gap nào đang mở. `18-VERIFICATION.md` chấm **4/6 must-have, 0 FAILED**; hai must-have còn lại
(T3, T4) là *present but behavior-unverified*, tương ứng SC3 và SC4 — chúng là năm mục trên, không phải lỗi.

Gap duy nhất của lượt verify trước (WR-01 — clamp AGT-09 bỏ nhầm `session_end` của chính khách hiện tại
khi outbox gửi lại) **đã đóng** ở 18-07 và verifier tự chạy lại mutation để xác nhận cả hai nửa cùng đúng:
`MUT-WR01-D` cho `3 failed | 19 passed` với Test 13 đỏ ở assertion hành vi và Test 12 giữ xanh.

## Dọn khi đóng phase (không cái nào chặn)

1. **Comment trong `src/` còn mang tiền đề sai**: `queueService.ts:1826-1828`, bên trong `createQueueService()`,
   vẫn ghi rằng gọi factory trong test sẽ mở DB production. Phép đo bác bỏ (xem `## Đính chính WR-05` trong
   `18-REVIEW-DISPOSITION.md`). 18-09 không sửa được vì plan của nó không được chạm `src/`.
2. **Tiêu chí 4 của ROADMAP sai về sự thật**: mệnh đề "`/display` giữ allow-list" mô tả một allow-list IP
   **không tồn tại** trong Agent — `grep -rniE "whitelist|allowlist|remoteAddress|req\.ip" dslrbooth-agent/src`
   trả rc 1. `DISPLAY_IP_WHITELIST` là của service.
3. **REQUIREMENTS.md**: dòng AGT-07 còn ghi "bản sửa **đã có trong working tree**, cần commit" dù `37efbab`
   đã commit và đã được xác minh. AGT-06, AGT-07, AGT-11, AGT-12 còn `[ ]` — chúng chờ A-10/A-11/A-12.
4. **WR-06**: `dslrbooth-agent/README.md:129` còn ghi `0.0.0.0:3001`, và `NFR-3.3` trong
   `dslrbooth-agent/.planning/requirements.md` cũng vậy. Phase 19 sở hữu DOC-02/DOC-04.
5. **Quyết định chờ người dùng**: ack `a local session started while waiting for the start screen` không khớp
   `/not on the start screen/i` nên rơi vào `handleStall(…, 'agent_nak')` (`queueService.ts:836` → `:851`) và
   khách bị người đi ngang huỷ **vẫn bị tính một retry**. AGT-08 và WR-04 đều làm nó nổ thường hơn. Plan hay Backlog?

---

## Trạng thái sau lượt dọn 2026-10-09

Bốn trong năm mục trên đã đóng; mục 5 đã thành Backlog theo quyết định của người dùng.

| # | Mục | Trạng thái |
|---|-----|-----------|
| 1 | Comment sai tiền đề ở `queueService.ts` | ✅ đã sửa (`0b7c22c`). Bản trong `test/health-ingestion.test.ts:141-154` **đã đúng từ 18-09**, không phải sửa |
| 2 | Tiêu chí 4 ROADMAP ("`/display` giữ allow-list") | ✅ đã đính chính (`34768ac`) — allow-list đó không tồn tại trong Agent (`grep` rc 1); `DISPLAY_IP_WHITELIST` là của service |
| 3 | REQUIREMENTS.md AGT-07 + AGT-06/11/12 | ✅ đã sửa (`34768ac`). AGT-07 → `[x]` (`37efbab` là ancestor của HEAD). AGT-06/11/12 giữ `[ ]` nhưng mô tả nay đúng: mã đã sửa, chờ A-11/A-10/A-12 |
| 4 | WR-06 — `README.md:129` còn `0.0.0.0:3001` | ⏭ **Phase 19** sở hữu (DOC-02/DOC-04) |
| 5 | Ack walk-up bị tính một retry | ✅ đã thành **Phase 999.3** trong `## Backlog` của ROADMAP (`34768ac`), kèm số đo: `commands.ts:90` phát *"waiting for the start screen"*, `queueService.ts:836` so `/not on the start screen/i` → không khớp → `:851` `handleStall(…, 'agent_nak')` |

**Hai cổng `verify:post` đã đóng:**

- `18-VALIDATION.md` → `status: validated`, 8/8 REQ COVERED, 0 gap, `nyquist_compliant: false` **có chủ ý** (PARTIAL — sáu hàng Manual-Only còn `[ASSUMED]`). Commit `e3ae02b`.
- `18-SECURITY.md` → `status: verified`, **29 threat, `threats_open: 0`** (27 mitigate + 2 accept), ASVS L1. Commit `1de1cd3`.
- `ui-review`: skipped — 0 file frontend trong phase, không có `18-UI-SPEC.md`.

### ⚠ Việc còn nợ: verification đang `stale`

Commit `0b7c22c` chạm `mirror-request/src/queue/queueService.ts` (**chỉ comment** — `git diff`
không có dòng mã nào đổi, `typecheck` rc 0, suite server 116/1367 xanh sau đó), nhưng digest của
`18-VERIFICATION.md` phủ file đó nên `gsd_run query verification.status` nay trả `stale`.

Đây là cái giá đã biết trước khi sửa, **không** phải một hồi quy. Cách đóng đúng (#4682) là chạy
lại VERIFIER — `18-VERIFICATION.md` chỉ được verifier ghi, không ai sửa digest bằng tay:

```
/gsd-execute-phase 18      # resume ở verification gate, chạy lại gsd-verifier, sinh lại digest
```

Kết quả mong đợi không đổi: `human_needed`, 4/6 must-have, 0 FAILED — nội dung mã không đổi,
chỉ digest cần làm mới. Làm việc này **sau khi** Phase 19 xong để verifier chỉ phải chạy một lần.
