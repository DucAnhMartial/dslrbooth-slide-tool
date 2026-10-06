---
phase: 18-agent-transport
plan: 03
subsystem: agent-transport
tags: [agt-10, ws, send-callback, late-failure, busy-timer, mutation-evidence]

requires:
  - phase: 18-agent-transport
    provides: "18-02: agentServer.ts và queueService.ts đã có đối số meta + phép kẹp AGT-09; sessionEnded(): void không đổi"
  - phase: 03-agent-connectivity
    provides: "nhánh sent === false của dispatchJob (6e63c5e) — khuôn của chuỗi requeueNoRetry/setBoothIdle/tick"
provides:
  - "AgentServer.sendCommand(payload, onWriteFailed?) dùng callback của ws.send(data, cb) và gọi onWriteFailed(err) khi cb nhận lỗi; vẫn trả boolean ĐỒNG BỘ; nhánh không-kết-nối và sendEvent không đổi"
  - "QueueService.onCommandWriteFailed(jobId, err): guard (job còn 'dispatched' VÀ booth còn gắn đúng jobId, không thì warn + return) rồi clearBusyTimer -> warn -> requeueNoRetry -> setBoothIdle -> tick"
  - "createQueueService truyền closure thứ hai vào agentServer.sendCommand; bindSendCommand và dispatchJob không đổi"
  - "test/agent-send-command-failure.test.ts (15 test): ws THẬT + _socket.destroy() cho tầng transport, store dựng tay cho tầng queue, và một test e2e dựng lại đúng closure"
  - "18-03-MEASUREMENTS.md: dòng 18-03 BASE, MUT-A10-i..iii và năm mutation bổ sung với thông điệp đỏ nguyên văn, cách đọc tiêu chí 2, trần thiệt hại half-open, lý do bác bufferedAmount"
affects: [18-05, 19-docs, 20]

actuals:
  tokens: 9000    # chars/4 trên các dòng thêm vào của diff 41870ee..HEAD (35909 ký tự, gồm MEASUREMENTS và test), trước commit docs của SUMMARY này
  tasks: 3
  commits: 3      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 41870eed28a39390af5891b7d40400986338753b
plan_head_after: a6c13ee16c6f2157aef886753e4105a991dcb0a9

tech-stack:
  added: []
  patterns:
    - "lỗi ghi socket là báo-MUỘN: callback của ws.send luôn bất đồng bộ nên giá trị trả về đồng bộ không mang được nó; đường báo-muộn phải tự bảo vệ bằng guard hai điều kiện và tự clear busy-timer"
    - "một cặp test đối chứng cho mỗi cơ chế: Test 5 (timer đã clear) với Test 11 (timer vẫn chạy ở đường thành công); Test 1 (có lỗi thì báo) với Test 2 (gửi tốt thì không báo)"
    - "dòng wiring không test được (createQueueService không nhận store) thì được bảo vệ bởi cổng nguồn, và phép đo MUT-A10-viii chứng minh test không thay thế được cổng đó"

key-files:
  created:
    - mirror-request/test/agent-send-command-failure.test.ts
    - .planning/phases/18-agent-transport/18-03-MEASUREMENTS.md
  modified:
    - mirror-request/src/agent/agentServer.ts
    - mirror-request/src/queue/queueService.ts

key-decisions:
  - "Phương án A (báo-muộn, giữ chữ ký đồng bộ), không phải phương án B (dispatchJob async): callback của ws không bao giờ chạy đồng bộ (đo với ws 8.21.1), và 21 file test dựng stub sendCommand đồng bộ"
  - "Guard của đường báo-muộn kiểm CẢ HAI: job còn 'dispatched' và booth còn gắn đúng jobId. MUT-A10-iv/v đo được rằng bỏ một trong hai là bị đúng một test riêng bắt"
  - "clearBusyTimer() có mặt vì startBusyTimer đã chạy ở dispatchJob trước khi callback tới; thiếu nó thì handleStall tiêu một retry sau SESSION_TIMEOUT_MS"
  - "Bác phiên bản bufferedAmount > 0 của ROADMAP: bufferedAmount ngay sau gửi bình thường là 0 nên nhánh gần như không bao giờ nổ"
  - "Sửa biểu thức chính quy của cổng nguồn agentServer trong plan (không uốn mã) vì nó đỏ trên chính dạng ws.send(JSON.stringify(payload), cb) mà <action> yêu cầu; cổng sửa được kiểm D-05 trên bản HEAD"

patterns-established:
  - "Test về một sự kiện KHÔNG BAO GIỜ xảy ra (callback bị bỏ) chỉ quan sát được bằng vi.waitFor hết hạn; thông điệp đỏ là assertion nhưng chậm ~2s, và được ghi như vậy thay vì giấu"

requirements-completed: [AGT-10]

coverage:
  - id: D1
    description: "Một lỗi ghi socket THẬT (ws THẬT, _socket.destroy(), readyState còn OPEN) đi từ callback của ws.send tới onWriteFailed đúng một lần với ERR_STREAM_DESTROYED; gửi tốt không bao giờ báo lỗi; callback chưa chạy lúc sendCommand trả về"
    requirement: AGT-10
    verification:
      - kind: integration
        ref: "mirror-request/test/agent-send-command-failure.test.ts#Test 1, Test 2, Test 3 + MUT-A10-i (Test 2 đỏ: expected \"spy\" to not be called at all, but actually been called 1 times) + MUT-A10-vii (Test 1, 3 đỏ)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Đường báo-muộn requeue không tiêu retry và clear busy-timer; closure dựng đúng như createQueueService đi từ lỗi ghi thật tới requeueNoRetry"
    requirement: AGT-10
    verification:
      - kind: integration
        ref: "mirror-request/test/agent-send-command-failure.test.ts#Test 4, Test 5, Test 1b + MUT-A10-ii (Test 5 đỏ: requeueWithRetry được gọi với 'job-a')"
        status: pass
    human_judgment: false
  - id: D3
    description: "Guard hai điều kiện: callback tới sau ack, booth gắn job khác, gọi hai lần, jobId lạ đều là no-op có một dòng warn, không bao giờ im lặng"
    requirement: AGT-10
    verification:
      - kind: unit
        ref: "mirror-request/test/agent-send-command-failure.test.ts#Test 6-10 + MUT-A10-iii (8 đỏ) + MUT-A10-iv (Test 6) + MUT-A10-v (Test 7)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Watchdog SESSION_TIMEOUT_MS vẫn chạy trên đường gửi thành công (clearBusyTimer không tắt nhầm)"
    requirement: AGT-10
    verification:
      - kind: unit
        ref: "mirror-request/test/agent-send-command-failure.test.ts#Test 11 + MUT-A10-vi (đỏ: expected \"spy\" to be called 1 times, but got 0 times; Test 5 vẫn xanh)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Dòng wiring ở createQueueService truyền đối số thứ hai vào sendCommand (không test được vì hàm mở DB production)"
    requirement: AGT-10
    verification:
      - kind: command
        ref: "cổng nguồn queueService của plan: AGT-10 QUEUE OK; MUT-A10-viii đỏ ở cổng, 15/15 test vẫn xanh"
        status: pass
    human_judgment: false
  - id: D6
    description: "Ca TCP half-open (kernel nhận byte vào buffer, không callback lỗi) vẫn do heartbeat watchdog 30 giây đảm nhận"
    requirement: AGT-10
    verification: []
    human_judgment: true
    rationale: "AGT-10 KHÔNG đóng ca này (audit M5). Không có cách quan sát nó bằng ws trong một test; ghi như một trần thiệt hại, không phải một phép đo."

duration: 8min
completed: 2026-10-06
status: complete
---

# Phase 18 Plan 03: AGT-10 báo-muộn khi ghi lệnh xuống socket thất bại Summary

**`sendCommand(payload, onWriteFailed?)` gắn callback của `ws.send` (không bao giờ đồng bộ), và một đường báo-muộn `QueueService.onCommandWriteFailed` — có guard hai điều kiện và `clearBusyTimer()` — requeue job mà không tiêu retry; bằng chứng dùng `ws` THẬT với `_socket.destroy()` và tám mutation đã ghi.**

## Performance

- **Duration:** 8 min (03:42:27Z -> 03:50:13Z)
- **Tasks:** 3 (1 tracer + 2 auto)
- **Files modified:** 4 (2 mã nguồn, 1 file test mới, MEASUREMENTS mới)

## Accomplishments

- **Task 1 (tracer, `330cc80`)** — dòng `18-03 BASE` ghi TRƯỚC khi sửa mã. `agentServer.ts`: tham số thứ hai tuỳ chọn, `ws.send(JSON.stringify(payload), (err) => { if (err) onWriteFailed?.(err); })`, comment ghi ba điều đã đo và ca half-open nằm ngoài phạm vi. `queueService.ts`: `onCommandWriteFailed`, và closure ở `createQueueService`. Tracer được xác minh đầu-cuối bằng cách chạy lại `<verify>` (`human_verify_mode` là `end-of-phase`, `<verify>` chỉ có `<automated>`): test mới, ba file hồi quy, `typecheck`, hai cổng nguồn.
- **Task 2 (`78dbf9e`)** — Test 6-11 và mutation: ba mutation của plan cộng năm mutation bổ sung, thông điệp đỏ nguyên văn và ca nào vẫn xanh ở từng cái.
- **Task 3 (`a6c13ee`)** — suite đầy đủ **116 file / 1360 test xanh** (baseline 115/1345, +1 file/+15 test), `typecheck` và `build` rc 0, cổng phạm vi file xanh, mục cách đọc tiêu chí 2.

## Mutation evidence (đầy đủ ở `18-03-MEASUREMENTS.md`)

| Mutation | Phá cái gì | Đỏ vì (nguyên văn) | Ca nào đỏ / vẫn xanh |
|---|---|---|---|
| A10-i | bỏ `if (err)` | `expected "spy" to not be called at all, but actually been called 1 times` (dòng 99) | chỉ Test 2; **Test 1 vẫn xanh** |
| A10-ii | bỏ `clearBusyTimer()` khỏi đường báo-muộn | cùng thông điệp, `1st spy call: [ "job-a" ]` ở `requeueWithRetry` (dòng 233) | chỉ Test 5; **Test 4 vẫn xanh** |
| A10-iii | bỏ guard | `expected "spy" to not be called ...` (Test 6/7/9), `to be called 1 times, but got 2 times` (Test 8) | 8/15 đỏ; **Test 4, 5, 11, 1-3, 1b vẫn xanh** |
| A10-iv (thêm) | bỏ nửa `status` của guard | như trên | Test 6, 10; **Test 7 vẫn xanh** |
| A10-v (thêm) | bỏ nửa booth-binding | như trên | Test 7, 10; **Test 6 vẫn xanh** |
| A10-vi (thêm) | `clearBusyTimer()` đặt nhầm trong `dispatchJob` | `expected "spy" to be called 1 times, but got 0 times` (dòng 349) | chỉ Test 11; **Test 5 vẫn xanh** (xanh vì lý do sai) |
| A10-vii (thêm) | `sendCommand` bỏ callback | `expected "spy" to be called at least once` | Test 1, 3, 1b (đều qua `vi.waitFor` hết hạn ~2s) |
| A10-viii (thêm) | wiring bỏ đối số thứ hai | 15/15 test vẫn xanh; cổng nguồn đỏ `createQueueService KHONG TRUYEN DOI SO THU HAI VAO sendCommand` | chỉ cổng nguồn |

Không mutation nào đỏ vì lỗi bind hay `TypeError`. Mỗi cái khôi phục bằng `git checkout --` (không `git stash`) và `cmp` sạch (`RESTORED_CMP_OK`).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Cổng nguồn `agentServer` của plan có biểu thức chính quy sai**
- **Found during:** Task 1, chạy `<verify>`
- **Issue:** `/ws\.send\([^)]*,\s*\(/` không vượt qua được `)` của `JSON.stringify(payload)`, nên cổng báo đỏ trên chính dạng mã mà `<action>` của plan yêu cầu (`sendCommand KHONG DUNG DANG CALLBACK CUA ws.send`).
- **Fix:** KHÔNG uốn mã. Sửa cổng (bản scratch) thành `/ws\.send\(JSON\.stringify\(payload\),\s*\(/` và kiểm D-05: trên bản `HEAD` cổng sửa vẫn đỏ (`sendCommand KHONG NHAN onWriteFailed`), trên mã mới xanh. Chữ ký `sendCommand` được giữ trên một dòng vì cổng tìm chuỗi `sendCommand(payload`.
- **Files modified:** không file repo nào (cổng nằm trong PLAN.md, bản sửa chỉ ở scratch); ghi vào `18-03-MEASUREMENTS.md`.
- **Commit:** `78dbf9e` (ghi chép)

**2. [Rule 2 - Missing critical] Thêm Test 1b — closure dựng lại đúng như `createQueueService` trên `ws` thật**
- **Found during:** Task 1
- **Issue:** `key_links` của plan nói wiring cần "một test dựng lại đúng closure đó trên store tạm", nhưng `<behavior>` chỉ liệt kê Test 1-5. Không có nó thì lỗi ghi thật và `QueueService` chưa bao giờ gặp nhau trong một test.
- **Fix:** Test 1b: `dispatchJob` (gọi trực tiếp, private) trên socket đã `destroy()`, closure y hệt production, `vi.waitFor` tới `requeueNoRetry` một lần và `requeueWithRetry` không lần nào.
- **Commit:** `330cc80`

Kỳ vọng của plan cho MUT-A10-iii là "Test 6 (và Test 8) đỏ, Test 4 vẫn xanh": đo được đúng như vậy, và rộng hơn (8 đỏ). Không kỳ vọng nào của plan sai lần này.

**Total deviations:** 2 (1 sửa cổng, 1 thêm test). **Impact:** không thay đổi phạm vi; mã nguồn đúng như `<action>`.

## Trần thiệt hại (nói rõ để "AGT-10 đã đóng" không bị đọc quá)

**AGT-10 KHÔNG bắt được ca TCP half-open**: kernel nhận byte vào buffer gửi, phía kia không đọc, `ws.send` không gọi callback lỗi nào. Ca đó vẫn do heartbeat watchdog 30 giây đảm nhận (audit M5). Phiên bản `bufferedAmount > 0` của ROADMAP cũng không bắt được (`bufferedAmount` ngay sau gửi bình thường là `0`), nên không được thêm vào.

Hai giới hạn khác của chính bằng chứng này: (a) test truy cập `ws._socket`, một thuộc tính riêng; test báo `UNOBSERVABLE:` thay vì `TypeError` nếu `ws` đổi tên nó. (b) Test 1, 3, 1b của mutation A10-vii đỏ bằng `vi.waitFor` hết hạn chứ không bằng một assertion tức thì.

## Auth Gates

Không có.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới ngoài threat model của plan (T-18-08, T-18-09 đều đã giảm thiểu: callback + `clearBusyTimer()`, guard hai điều kiện).

## Quan sát ngoài phạm vi

- Một test có sẵn ở suite server mở DB production (mtime của `-shm` dịch chuyển khi chạy cả suite) trong khi `.sqlite` (196608 byte) và `-wal` (0 byte) giữ nguyên — đã ghi nhận ở ngoài plan này.
- `.planning/state.json` bẩn và `.planning/milestone.lock` chưa theo dõi do công cụ GSD ghi; không revert.
- Baseline production không đổi: `data/backups/` 23 file (đếm đệ quy), `.sqlite` 196608 byte, `-wal` 0; `localStore.ts` không bị chạm nên `MIGRATIONS` vẫn 20 entry; không chạy `pm2`.

## Self-Check: PASSED
