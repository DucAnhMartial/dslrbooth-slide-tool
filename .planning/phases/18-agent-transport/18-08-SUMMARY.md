---
phase: 18-agent-transport
plan: 08
subsystem: agent-transport
tags: [agt-08, agt-10, wr-03, wr-04, gap-closure, uncaught-exception, readiness-retry, mutation-evidence]
status: complete
gap_closure: true

requires:
  - phase: 18-agent-transport
    provides: "18-03 dựng AgentServer.sendCommand(payload, onWriteFailed?) và QueueService.onCommandWriteFailed (AGT-10); 18-05 dựng bộ đếm thế hệ AGT-08 trong commands.ts với snapshot đặt trước await closeDisplay(). Plan này làm cứng hai mã đó, không đổi chữ ký hay vị trí snapshot."
provides:
  - "mirror-request/src/agent/agentServer.ts: callback của ws.send trong sendCommand thoát sớm khi không có lỗi, gọi onWriteFailed?.(err) trong try, và catch ghi đúng một dòng logger.error mang jobId và thông điệp của lỗi do handler ném (token 'write-failure handler threw'); không in payload của lệnh, không in err gốc của socket"
  - "mirror-request/test/agent-send-command-failure.test.ts: 16 ca (15 cũ + Test 12). Test 12 khẳng định logger.error ĐÃ được gọi, nên không thể xanh trong khi lệnh vẫn rc 1"
  - "dslrbooth-agent/src/commands.ts: một phép kiểm localSessionStartedSince() giữa await sleep(deps.readyPollMs) và startSession kế tiếp"
  - "dslrbooth-agent/test/command-retry-until-ready.test.ts: một assertion đổi có chủ ý (startSession 2 -> 1) cộng một assertion mới (deps.sleep được gọi đúng 1 lần); vẫn 310 test"
  - "18-08-MEASUREMENTS.md: MUT-WR03-A và MUT-WR04-A với thông điệp đỏ nguyên văn, ca xanh, cmp"
affects: [18-VERIFICATION, 18-09]

actuals:
  tokens: 2553    # chars/4 trên các dòng thêm vào của diff 3545ed6..f61e443 (mã, test, MEASUREMENTS), trước commit docs của SUMMARY này; ước lượng của plan là 70000 vì plan tính cả đọc ngữ cảnh
  tasks: 3
  commits: 3      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 3545ed6a9c066e218204b330d8ac7bd92feeaa66
plan_head_after: f61e44377c941bf5d65b1cb7a3d544e8373261b1

tech-stack:
  added: []
  patterns:
    - "lưới chặn tại chỗ cho mã chạy trong callback bất đồng bộ khi tiến trình không có handler uncaughtException: try/catch + một dòng error truy được, không nuốt im lặng"
    - "kiểm thế hệ ngay sau mỗi await dài trước khi chạm tài nguyên vật lý (booth)"

key-files:
  created:
    - .planning/phases/18-agent-transport/18-08-MEASUREMENTS.md
  modified:
    - mirror-request/src/agent/agentServer.ts
    - mirror-request/test/agent-send-command-failure.test.ts
    - dslrbooth-agent/src/commands.ts
    - dslrbooth-agent/test/command-retry-until-ready.test.ts

key-decisions:
  - "WR-03 chỉ thêm try/catch tại chỗ, không thêm handler uncaughtException/unhandledRejection cấp tiến trình: đó là quyết định vận hành riêng và nó sẽ che mất chính bằng chứng mà Test 12 dựa vào"
  - "Dòng logger.error chỉ mang jobId và thông điệp của lỗi do handler ném; Test 12 khẳng định nó không chứa ERR_STREAM_DESTROYED hay 'start_session' (ASVS V7)"
  - "WR-04 dùng cùng bộ đếm thế hệ của AGT-08, không dựng cơ chế thứ hai; snapshot generationAtEntry không được di chuyển"
  - "WR-02 không được thực hiện (hoãn có chủ ý, ghi nhận bằng hàng A-13 do 18-09 viết)"

patterns-established:
  - "Khi một lỗi không bắt được làm vitest in Unhandled Errors và exit rc 1 trong khi dòng tổng kết vẫn xanh, ca test phải khẳng định một hệ quả quan sát được (logger.error) chứ không chỉ khẳng định handler đã chạy"

requirements-completed: [AGT-08, AGT-10]

coverage:
  - id: D1
    description: "Một lỗi ném ra từ onWriteFailed trên socket đã destroy() được chặn lại tại chỗ, để lại đúng một dòng logger.error mang jobId, và không còn Unhandled Errors / rc 1 (WR-03)"
    requirement: AGT-10
    verification:
      - kind: integration
        ref: "mirror-request/test/agent-send-command-failure.test.ts#Test 12 (socket ws thật); đỏ trước khi sửa với 'expected \"spy\" to be called at least once' cộng Uncaught Exception tại agentServer.ts:281:16 và rc 1; MUT-WR03-A mở lại gap với cùng thông điệp"
        status: pass
    human_judgment: false
  - id: D2
    description: "Một session_start cục bộ trong lúc chờ readyPollMs huỷ vòng retry TRƯỚC khi chạm booth lần nữa; vòng retry vẫn chạy bình thường khi không có session_start cục bộ (WR-04)"
    requirement: AGT-08
    verification:
      - kind: integration
        ref: "dslrbooth-agent/test/command-retry-until-ready.test.ts#aborts when a walk-up guest starts locally during the wait (startSession 1 lần, deps.sleep 1 lần); hai ca đối chứng ba lần gọi xanh; MUT-WR04-A đỏ đúng 1/310 với 'expected \"spy\" to be called 1 times, but got 2 times'"
        status: pass
    human_judgment: false
  - id: D3
    description: "WR-03 chưa được chứng minh trên lỗi SQLite thật (Error mô phỏng thông điệp SQLITE_BUSY); WR-04 chưa đóng cửa sổ giữa lời gọi startSession và lúc promise resolve"
    requirement: AGT-10
    human_judgment: true
    rationale: "Hai điểm này là non-claim đã khai báo trong flagged_assumptions của plan; không test nào khẳng định được"
---

# Phase 18 Plan 08: WR-03 và WR-04 Summary

**`AgentServer.sendCommand` chặn lỗi ném ra từ `onWriteFailed` ngay trong callback của `ws.send` và để lại một dòng `logger.error` mang `jobId`; vòng retry readiness của Agent kiểm lại bộ đếm thế hệ AGT-08 ngay sau `await sleep`, nên một khách đi ngang bấm start trong lúc chờ không còn để lọt thêm một lệnh tới booth.**

## Performance

- **Tasks:** 3/3, **Files:** 5 (2 mã, 2 test, 1 MEASUREMENTS)
- **Commits:** `9df0dcc` (WR-03), `bed3416` (WR-04), `f61e443` (MEASUREMENTS)

## Accomplishments

- WR-03 đóng. Test 12 chạy RED trên mã chưa sửa với đúng hai tín hiệu planner đã đo: khẳng định `logger.error` đỏ (`expected "spy" to be called at least once`) VÀ khối `Unhandled Errors` / `Uncaught Exception` trỏ `src/agent/agentServer.ts:281:16`, lệnh thoát rc 1. Sau khi sửa: 16/16 xanh, không còn `Unhandled Errors`.
- WR-04 đóng. Test đổi trước, RED với `expected "spy" to be called 1 times, but got 2 times`, rồi xanh sau khi thêm đúng một dòng kiểm.
- `MUT-WR03-A` (bỏ try/catch) làm 1/16 đỏ ở khẳng định `logger.error`, kèm `Uncaught Exception` tại `agentServer.ts:291:7` và rc 1; 15 ca còn lại xanh. `MUT-WR04-A` (bỏ phép kiểm) làm đúng 1/310 đỏ; hai ca đối chứng, Test 7 và Test 8 xanh. Cả hai khôi phục bằng `git checkout --`, `cmp` sạch.
- Suite đầy đủ: server **116 file / 1367 test** (1366 + Test 12), Agent **23 file / 310 test**, `tsc --noEmit` rc 0 ở cả hai repo. Bất biến production: `.sqlite` 196608 B, `-wal` 0 B, `data/backups/` 23 file (`find -type f`).

## Task Commits

1. **Task 1 (tracer):** `9df0dcc` `fix(18-08)` — try/catch + dòng log + Test 12. Verify end-to-end (16 test xanh, `GATE-WR03 ok`, typecheck rc 0) trước khi sang Task 2.
2. **Task 2:** `bed3416` `fix(18-08)` — phép kiểm sau sleep + đổi một assertion.
3. **Task 3:** `f61e443` `docs(18-08)` — `18-08-MEASUREMENTS.md`.

## Assertion đã đổi có chủ ý (ngoại lệ được nêu tên)

`dslrbooth-agent/test/command-retry-until-ready.test.ts`, ca `aborts when a walk-up guest starts locally during the wait`: `expect(h.startSession).toHaveBeenCalledTimes(2)` thành `toHaveBeenCalledTimes(1)`, cộng `expect(h.deps.sleep).toHaveBeenCalledTimes(1)`. Khẳng định cũ ghim chính hành vi WR-04 mô tả là sai. Khẳng định về `deps.sleep` phân biệt "cửa sổ đã đóng" với "vòng lặp đã bị tắt", và phân biệt ca này với Test 7 (nơi `deps.sleep` không được gọi). Đây là assertion duy nhất đổi; không ca nào được thêm vào suite Agent (vẫn 310). Số dòng của assertion này giờ là 84 (không còn 78) vì comment chèn phía trên.

## Deviations from Plan

None - plan executed exactly as written.

Cả hai cổng nguồn (`GATE-WR03`, `GATE-WR04`) đỏ trên mã trước khi sửa (`GATE-WR03-2`: `try {` gần nhất ở offset 5100, trước `ws.send` ở 7666; `GATE-WR04`: n=2) và xanh trên đúng mã mà `<action>` quy định (n=3), nên không cổng nào cần sửa và PLAN.md không còn mẫu xấu nào mà tôi biết.

### Quan sát nhỏ (không phải sai lệch)

- Số test server quan sát được là 1367 (sàn orchestrator 1366 sau 18-07, cộng Test 12). Văn bản plan ghi sàn cũ 1360/1361; ghi số quan sát được.
- Số đo "handler chỉ khẳng định đã chạy thì vẫn xanh trong khi rc 1" là đo của planner; tôi không chạy lại biến thể đó, chỉ quan sát hình dạng đỏ của ca khẳng định `logger.error`.

## Known Stubs

Không có.

## Non-claim còn lại

- WR-03 không được chứng minh trên lỗi SQLite thật; ca test ném một `Error` mô phỏng thông điệp `SQLITE_BUSY: database is locked`.
- WR-04 chỉ đóng cửa sổ `readyPollMs`; một `session_start` rơi giữa lời gọi `startSession` và lúc promise resolve vẫn bị phát hiện ở vòng sau, tức sau một lần gọi booth, như hôm nay.
- WR-02 (token theo lần dispatch qua seam `bindSendCommand`) KHÔNG được thực hiện; hoãn có chủ ý, theo dõi bằng hàng `A-13` trong `.planning/UAT-PENDING-v1.1.md` do 18-09 viết. Ack `a local session started while waiting for the start screen` ở phía server cũng không bị đụng.

## Threat Flags

Không có bề mặt bảo mật mới ngoài `<threat_model>` của plan (T-18-23, T-18-24, T-18-25, T-18-26 được xử lý bởi các thay đổi trên).

## Self-Check: PASSED

- File tồn tại: `mirror-request/src/agent/agentServer.ts`, `mirror-request/test/agent-send-command-failure.test.ts`, `dslrbooth-agent/src/commands.ts`, `dslrbooth-agent/test/command-retry-until-ready.test.ts`, `.planning/phases/18-agent-transport/18-08-MEASUREMENTS.md`.
- Commit tồn tại: `9df0dcc`, `bed3416`, `f61e443`.
