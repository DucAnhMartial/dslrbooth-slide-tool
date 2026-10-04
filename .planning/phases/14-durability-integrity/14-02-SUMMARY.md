---
phase: 14-durability-integrity
plan: 02
subsystem: infra
tags: [sqlite, websocket, timer, replay-protection, sto-06]

requires:
  - phase: 12-event-resilience
    provides: "bảng agent_event_replay và purgeAgentEventReplay() của AGT-07 (commit 37efbab, Phase 18) — plan này chỉ thêm timer, không sửa nhánh type === 'event'"
provides:
  - "AgentServer purge agent_event_replay mỗi giờ trong khi process chạy, không chỉ lúc khởi động"
  - "replayPurgeIntervalMs / replayRetentionMs inject được qua hàm tạo"
  - "test/agent-event-replay-purge.test.ts: 6 test timer thật, có phép lọc theo kiểu đối số"
affects: [19-docs-runbook]

actuals:
  tokens: 1903    # chars/4 trên các dòng thêm vào của diff (7613 ký tự), ước 42000
  tasks: 2
  commits: 2      # đo: git rev-list --count a464641..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: a464641706bda022ce3cdc51a1ec9701122f26c7
plan_head_after: 7fa8750abd1c8672b0f9b75ad17601e82c6d7ea2

tech-stack:
  added: []
  patterns:
    - "timer có vòng đời cùng cặp start()/stop() với heartbeat watchdog; start tự gọi stop trước setInterval nên không bao giờ có hai timer"
    - "timer .unref() và thân timer try/catch: lỗi SQLite chỉ thành logger.warn, không làm chết process"
    - "test phân biệt hành vi mới với cũ bằng kiểu đối số: constructor gọi purge không đối số, timer gọi với một number"

key-files:
  created:
    - mirror-request/test/agent-event-replay-purge.test.ts
  modified:
    - mirror-request/src/agent/agentServer.ts

key-decisions:
  - "Chu kỳ purge 1 giờ là một đánh đổi chứ không phải số đo: bảng agent_event_replay chưa tồn tại trong DB production (đo 2026-10-04) nên không có tốc độ tăng trưởng thật để hiệu chỉnh"
  - "Cửa sổ giữ nguyên 48 giờ, lớn hơn MAX_AGE_MS 24 giờ của outbox Agent (D-10); gate so hai hằng số từ hai file bằng số học"
  - "Call site purge trong constructor giữ nguyên; timer là phần bổ sung (audit M3 nói 'và', không phải 'chuyển')"

patterns-established:
  - "Mutation check cho test timer: bỏ một dòng gọi start khỏi start() rồi chạy lại, 4/6 test đỏ, control và default vẫn xanh"

requirements-completed: [STO-06]

coverage:
  - id: D1
    description: "agent_event_replay được purge định kỳ trong khi process chạy: một dòng cũ hơn cửa sổ biến mất không cần restart, dòng mới còn"
    requirement: "STO-06"
    verification:
      - kind: unit
        ref: "mirror-request/test/agent-event-replay-purge.test.ts#removes a stale row without a restart"
        status: pass
      - kind: unit
        ref: "mirror-request/test/agent-event-replay-purge.test.ts#control: keeps a fresh row over the same observation window"
        status: pass
      - kind: unit
        ref: "mirror-request/test/agent-event-replay-purge.test.ts#purges more than once and from the timer, not only from the constructor"
        status: pass
    human_judgment: false
  - id: D2
    description: "timer chết đúng lúc stop(); mặc định là một giờ; lỗi purge trong timer không làm chết process"
    requirement: "STO-06"
    verification:
      - kind: unit
        ref: "mirror-request/test/agent-event-replay-purge.test.ts#stop() stops the timer; #defaults to an hourly interval; #a purge failure inside the timer is caught"
        status: pass
    human_judgment: false
  - id: D3
    description: "cửa sổ purge 48h > MAX_AGE_MS 24h của outbox Agent (D-10)"
    requirement: "STO-06"
    verification:
      - kind: other
        ref: "gate node đọc REPLAY_RETENTION_MS từ agentServer.ts và MAX_AGE_MS từ dslrbooth-agent/src/outbox.ts: 'D-10 OK: cua so server 48h > outbox MAX_AGE 24h'"
        status: pass
    human_judgment: false

duration: ~10min (PLAN_START_TIME không được ghi; ước theo thời gian các lệnh test 07:00-07:01Z)
completed: 2026-10-04
status: complete
---

# Phase 14 Plan 02: purge định kỳ agent_event_replay Summary

**`AgentServer` giờ purge `agent_event_replay` mỗi giờ bằng một `setInterval` `.unref()` cùng vòng đời với heartbeat watchdog, cửa sổ vẫn 48 giờ (lớn hơn 24 giờ của outbox Agent), và test timer thật chứng minh một dòng cũ biến mất không cần restart.**

## Performance

- **Duration:** khoảng 10 phút (không ghi `PLAN_START_TIME` chính xác)
- **Completed:** 2026-10-04
- **Tasks:** 2 (Task 1 tracer, Task 2 test)
- **Files modified:** 2 (1 tạo mới, 1 sửa)

## Accomplishments

- M3 đóng: trước đây `purgeAgentEventReplay()` chỉ có một call site (constructor), nên process chạy nhiều tuần chỉ làm bảng lớn lên. Nay `start()` gọi `startReplayPurgeTimer()`, `stop()` gọi `stopReplayPurgeTimer()`, ngay cạnh cặp watchdog.
- Chu kỳ (`replayPurgeIntervalMs`, mặc định `REPLAY_PURGE_INTERVAL_MS` = 1 giờ) và cửa sổ (`replayRetentionMs`, mặc định `REPLAY_RETENTION_MS` = 48 giờ) inject được qua constructor, nên test lái được thời gian.
- Phép quan sát phân biệt được hành vi mới với cũ: constructor gọi `purgeAgentEventReplay()` không đối số, timer gọi với một `number`. Test đếm riêng các lần gọi có đối số `number`.
- Mutation check: tôi tạm thay dòng `this.startReplayPurgeTimer();` trong `start()` bằng comment, 4/6 test đỏ (stale row, purge từ timer, stop, lỗi purge), còn control và default xanh (vì chúng không phụ thuộc timer chạy). Đã `git checkout --` khôi phục file về đúng HEAD.
- Dòng log của timer chỉ nêu số dòng đã xoá và tuổi cửa sổ, không nêu `event_id` (T-14-12).

## Task Commits

1. **Task 1 (tracer): timer purge theo chu kỳ** - `48570de` (feat)
2. **Task 2: test timer thật** - `7fa8750` (test)

**Plan metadata:** commit docs ngay sau SUMMARY này.

## Files Created/Modified

- `mirror-request/src/agent/agentServer.ts` - hai hằng số module, hai khoá constructor, field `replayPurgeTimer`, cặp `startReplayPurgeTimer()`/`stopReplayPurgeTimer()`, hai dòng gọi trong `start()`/`stop()`. Diff chỉ gồm các hunk ở khai báo, constructor, `start()`, `stop()` và cuối class; nhánh `type === 'event'` không có hunk nào.
- `mirror-request/test/agent-event-replay-purge.test.ts` - 6 test, timer thật (`replayPurgeIntervalMs: 40`, `replayRetentionMs: 5000`, quan sát 200 ms), mỗi test một store trong thư mục tạm.

## Decisions Made

Xem `key-decisions` ở frontmatter. Không có quyết định nào đụng tới cửa sổ 48 giờ.

## Deviations from Plan

### Thay đổi so với chữ của plan

**1. Test 6 thêm ngoài năm test của plan.** Test "a purge failure inside the timer is caught" ép `purgeAgentEventReplay` ném lỗi khi gọi từ timer và xác nhận không có `uncaughtException`. Lý do: T-14-11 (high) mitigate bằng `try/catch`, và plan không có test nào khoá nó. Mutation check ở trên cũng làm test này đỏ, tức nó chạm đúng đường timer.

**2. Test 3 thêm một assert phụ.** Ngoài `timerCalls >= 2`, nó assert có một lần gọi không đối số (`c.length === 0`), tức call site của constructor vẫn còn. Đây là chốt cho prohibition thứ hai (không chuyển call site).

**3. Số baseline suite.** Plan ghi 96 file / 1143 test; baseline thật lúc bắt đầu là 97 / 1152 (sau 14-01). Sau plan: **98 file / 1158 test**, xanh, đúng +1 file / +6 test.

**4. Chứng minh RED bằng mutation thay vì commit `test` riêng.** Plan đặt cả Task 1 (tracer, `tdd="true"`) trước Task 2, nên không có thời điểm test tồn tại trước mã. Tôi đảo bằng mutation sau khi có cả hai (xem Accomplishments).

**Total deviations:** 0 tự sửa lỗi + 4 thay đổi cần ghi nhận. **Impact:** không đổi phạm vi.

## Issues Encountered

- Văn bản plan còn một vài chỗ cũ (câu `Cây làm việc có một diff CHƯA COMMIT ...` trong `fails_when` của gate bảy dấu hiệu, và `96/1143`). Gate đọc nội dung file nên vẫn đúng; tôi chạy nguyên văn và nó xanh. Không dừng vì chúng.
- Gate `typecheck` chỉ phủ `src/**/*`; test file không được `tsc` kiểm kiểu, nhưng vitest biên dịch nó và chạy xanh (cùng điều đã ghi ở 14-01).

## Known Stubs

None.

## Threat Flags

None. Plan không thêm endpoint, đường auth, truy cập file hay thay đổi schema.

## Hard constraints giữ nguyên

- `pm2 jlist` là `[]`, không start Extension Service.
- Không mở DB production; test chỉ dùng `LocalStore` trong thư mục tạm riêng và xoá trong `afterEach`. Baseline hàng chờ `136/0/98` không bị chạm (không có lệnh nào của plan này đọc hay ghi DB đó).
- `mirror-request/data/backups/` vẫn 23 tệp; crontab không bị sửa.
- Không có `fotoshare.co/i/<8>` hay dữ liệu khách trong code, test hay log.
- `OPS-RUNBOOK.md` § 2 không bị sửa (bảng `agent_event_replay` vào bảng retention là DOC-02, Phase 19).

## User Setup Required

None.

## Next Phase Readiness

Sẵn sàng cho 14-03. Plan này không chạm `localStore.ts`, nên không làm khó năm plan còn lại cùng sửa file đó.

## Self-Check: PASSED

- Đã tồn tại: `mirror-request/test/agent-event-replay-purge.test.ts`, `mirror-request/src/agent/agentServer.ts`.
- Commit có trong `git log`: `48570de`, `7fa8750`.
- Gate chạy lại sau cùng: `typecheck` rc 0, STRUCTURE OK (2 call site), D-10 OK (48h > 24h), TEST SHAPE OK, bảy dấu hiệu còn đủ, suite 98 file / 1158 test xanh.
