---
phase: 18-agent-transport
plan: 07
subsystem: agent-transport
tags: [agt-09, wr-01, gap-closure, stale-replay-clamp, attempt-start-mark, mutation-evidence, server-only]
status: complete
gap_closure: true

requires:
  - phase: 18-agent-transport
    provides: "18-02 dựng phép kẹp AGT-09 trong onAgentEvent và AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS; plan này đổi MỐC THAM CHIẾU của phép kẹp, không đổi nguyên tắc kẹp theo tuổi event"
provides:
  - "mirror-request/src/queue/queueService.ts: trường private QueueService.attemptOpenedBoothAt (mốc đồng hồ BOOTH của session_start đã mở attempt đang mở), đúng một nơi ghi (nhánh session_start) và một nơi đọc (nhánh session_end); phép kẹp so với mốc này, quay về booth_state.updated_at khi mốc trống; dòng warn mang thêm ref=attempt_start | ref=booth_updated_at; không đọc jobId; sessionAckedFromEvent và sessionEnded giữ nguyên chữ ký"
  - "mirror-request/test/queue-stale-session-end.test.ts: 22 ca (16 cũ + Test 12..17); Test 1 và 7 nối hậu tố ref=booth_updated_at (thay đổi assertion CÓ CHỦ Ý duy nhất)"
  - "UAT-PENDING-v1.1.md hàng A-9: chỉ dòng ref=booth_updated_at đo được lệch đồng hồ; ref=attempt_start là tuổi event cùng đồng hồ, phải loại khỏi phép đếm; dung sai vẫn [ASSUMED]"
  - "18-07-MEASUREMENTS.md: bốn mục ### MUT-WR01-A..D với thông điệp đỏ nguyên văn, ca đỏ tách HÀNH VI / TOKEN, ca xanh, cmp"
affects: [18-VERIFICATION]

actuals:
  tokens: 6183    # chars/4 trên các dòng thêm vào của diff d48a846..941291a (mã, test, MEASUREMENTS, UAT), trước commit docs của SUMMARY này; ước lượng của plan là 100000 vì plan tính cả đọc ngữ cảnh
  tasks: 3
  commits: 3      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: d48a8466823abaffe5f7cee1c88dbaf154ba0401
plan_head_after: 941291ae8b3aa6e7edf867a39867a7663564771d

tech-stack:
  added: []
  patterns:
    - "mốc tham chiếu cùng đồng hồ với event: tuổi event đo bằng hiệu hai số đọc của MỘT đồng hồ thì không chịu lệch đồng hồ; chỉ đường lui mới so hai đồng hồ"
    - "phát hiện 'một attempt vừa mở' bằng attempt_no trước/sau thay vì đổi chữ ký hàm bị ghim bởi test khác"

key-files:
  created:
    - .planning/phases/18-agent-transport/18-07-MEASUREMENTS.md
  modified:
    - mirror-request/src/queue/queueService.ts
    - mirror-request/test/queue-stale-session-end.test.ts
    - .planning/UAT-PENDING-v1.1.md

key-decisions:
  - "Mốc theo đồng hồ booth của session_start mở attempt, KHÔNG miễn trừ theo jobId: miễn trừ jobId để bản sao cũ của session_end attempt 1 đóng nhầm attempt 2 của chính khách đó (D-06, ca retake); Test 14 ghim ca đó và MUT-WR01-D làm nó đỏ"
  - "Đường session_start không có timestamp XOÁ mốc (undefined) thay vì giữ, và không thêm phép đọc store nào trên đường đó; MUT-WR01-C chứng minh"
  - "Một session_start bị bỏ qua không được dời mốc; phát hiện bằng attempt_no trước/sau, MUT-WR01-B chứng minh"

patterns-established:
  - "Hai khẳng định trong một ca test có thể đỏ vì hai lý do khác nhau (hành vi vs token nhãn); mutation phải ghi tách, nếu không một mutation chỉ đổi nhãn bị đọc nhầm là bằng chứng hành vi"

requirements-completed: [AGT-09]

coverage:
  - id: D1
    description: "session_end hợp lệ của CHÍNH khách hiện tại, được outbox gửi lại cùng session_start với timestamp cũ 2 phút, đóng attempt của khách đó (gap WR-01)"
    requirement: AGT-09
    verification:
      - kind: integration
        ref: "mirror-request/test/queue-stale-session-end.test.ts#Test 12 (qua WebSocket thật); đỏ trên HEAD d48a846 với 'expected { attemptOpen: true, attemptNo: 1 } to deeply equal { attemptOpen: false, attemptNo: 1 }'; MUT-WR01-A mở lại gap, cùng thông điệp"
        status: pass
    human_judgment: false
  - id: D2
    description: "M1 vẫn đóng: session_end cũ của khách KHÁC tới sau khi attempt đã mở vẫn bị bỏ kèm ref=attempt_start; bản sao cũ của attempt 1 không đóng attempt 2 (retake); session_start bị bỏ qua không dời mốc"
    requirement: AGT-09
    verification:
      - kind: integration
        ref: "mirror-request/test/queue-stale-session-end.test.ts#Test 13, Test 14, Test 16; MUT-WR01-D đỏ Test 13/14/16 ở khẳng định hành vi trong khi Test 12 xanh; MUT-WR01-B đỏ Test 16"
        status: pass
    human_judgment: false
  - id: D3
    description: "Đường lui booth_state.updated_at hoạt động cả hai chiều khi mốc trống, và session_start không có timestamp xoá mốc cũ"
    requirement: AGT-09
    verification:
      - kind: integration
        ref: "mirror-request/test/queue-stale-session-end.test.ts#Test 15, Test 17; MUT-WR01-C đỏ Test 17 ở khẳng định chính"
        status: pass
    human_judgment: false
  - id: D4
    description: "Dung sai 5000 ms (AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS) vẫn là [ASSUMED]; lệch đồng hồ máy booth thật chưa được đo"
    requirement: AGT-09
    human_judgment: true
    rationale: "Chỉ UAT A-9 đo được lệch đồng hồ thật, trên các dòng warn mang ref=booth_updated_at; không test nào khẳng định được giá trị đo"
---

# Phase 18 Plan 07: Đổi mốc tham chiếu của phép kẹp AGT-09 Summary

**Phép kẹp `session_end` giờ so với đồng hồ BOOTH của `session_start` đã mở attempt (`attemptOpenedBoothAt`, quay về `booth_state.updated_at` khi mốc trống), nên outbox gửi lại cả cặp của CÙNG một khách đóng được attempt, trong khi `session_end` cũ của khách khác vẫn bị bỏ; không đọc `jobId`, M1 vẫn đóng và bác bỏ được bằng MUT-WR01-D.**

## Performance

- **Duration:** khoảng 9 phút (bắt đầu đọc plan tới lúc hoàn tất số đo)
- **Tasks:** 3/3, **Files:** 4 (1 mã, 1 test, 1 UAT, 1 MEASUREMENTS)
- **Commits:** `921e771` (mã + Test 12, 13), `e8851df` (Test 14..17 + UAT A-9), `941291a` (MEASUREMENTS)

## Accomplishments

- Gap WR-01 đóng. Test 12 đỏ trên HEAD với đúng thông điệp planner đã đo (`expected { attemptOpen: true, attemptNo: 1 } to deeply equal { attemptOpen: false, attemptNo: 1 }`), xanh sau khi sửa.
- Cả hai tính chất cùng đúng một lúc và cùng bác bỏ được: gap (Test 12, MUT-WR01-A) và M1 (Test 13/14/16, MUT-WR01-D, với Test 12 xanh dưới D).
- Suite đầy đủ: server **116 file / 1366 test** (sàn 1360 + 6), Agent **23 file / 310 test**, `tsc --noEmit` rc 0 ở cả hai repo. `queue-ignored-branches.test.ts` 10/10, hai chữ ký bị ghim nguyên vẹn. Cả hai cổng nguồn `GATE-WR01` (marks=4, sigs=1) và `GATE-A9`, `GATE-MEA` xanh.
- Bất biến production: `.sqlite` 196608 B, `-wal` 0 B, `data/backups/` 23 file (`find -type f`).

## Task Commits

1. **Task 1 (tracer):** `921e771` `fix(18-07)` — mốc mới + token `ref` + Test 12, 13, đổi Test 1 và 7. Tracer verify end-to-end: 28 test xanh, typecheck rc 0, cổng nguồn xanh trước khi sang Task 2.
2. **Task 2:** `e8851df` `test(18-07)` — Test 14..17 và hàng UAT A-9.
3. **Task 3:** `941291a` `docs(18-07)` — `18-07-MEASUREMENTS.md`.

## Deviations from Plan

### Quan sát khác dự đoán của plan (không phải sửa mã; ghi đúng như đo)

**1. [Quan sát] Test 13 trên HEAD ĐỎ ở token, plan dự đoán xanh**
- **Found during:** Task 1, bước chạy RED
- **Chi tiết:** Test 13 có khẳng định `ref=attempt_start`, mà HEAD chưa in token đó, nên ca đỏ ở khẳng định TOKEN; khẳng định HÀNH VI của nó xanh trên HEAD (đúng ý "M1 vốn đã đóng trên mã cũ").

**2. [Quan sát] MUT-WR01-A: Test 14 đỏ ở HÀNH VI, plan dự đoán chỉ ở token**
- **Found during:** Task 3
- **Chi tiết:** nhánh retake của `sessionAckedFromEvent` không gọi `setBoothCurrentJob`, nên `updated_at` đứng yên ở `session_start` đầu; bản sao `session_end` cũ (t0+30s) mới hơn nó và đóng nhầm attempt 2 (`expected { attemptOpen: false, attemptNo: 2 } to deeply equal { attemptOpen: true, attemptNo: 2 }`). Tức là trong ca retake mốc mới gánh hành vi thật. Không ảnh hưởng vai trò của D (D vẫn là mutation duy nhất làm hành vi Test 13 đỏ).

**3. [Quan sát] MUT-WR01-A: Test 17 đỏ ở bước DỰNG, plan dự đoán xanh**
- **Found during:** Task 3
- **Chi tiết:** ca dùng `session_start` cũ 10 phút rồi `session_end` ở t0+30s; dưới A cả hai bị so với `updated_at` = bây giờ nên `session_end` bị bỏ ngay ở khẳng định dựng (dòng 402), trước khi tới chỗ ca canh việc xoá mốc. Đỏ vì hành vi thật của mã (không phải bind/TypeError/treo). Giữ nguyên ca đúng `<behavior>` của plan và ghi lại, không sửa ca cho khớp dự đoán. Nếu muốn Test 17 chỉ đỏ ở đúng chỗ nó canh, có thể đóng attempt đầu bằng `setBoothIdle()` thay vì `session_end`; để cho người rà soát quyết định.

**Total deviations:** 0 sửa mã/cổng; 3 quan sát lệch dự đoán, đã ghi trong `18-07-MEASUREMENTS.md`. Không cổng nào của plan đỏ trên mã mà `<action>` của nó quy định, nên không phải sửa cổng và PLAN.md không còn mẫu xấu nào mà tôi biết.

## Điểm lệch nhỏ so với văn bản plan

- `key_links` nhắc một test ghim số lời gọi `openBoothAttempt()` và một ca "booth đã dispatch khách mới nhưng `session_start` chưa tới" trong Task 2, nhưng `<behavior>` và tiêu chí chỉ liệt kê Test 14..17 (đúng 22 ca, +6). Tôi làm đúng 6 ca. Bất biến một-người-ghi hiện được ghi bằng comment ở khai báo trường và canh bởi MUT-WR01-B/C, chưa có test đếm lời gọi `openBoothAttempt()`.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt bảo mật mới ngoài `<threat_model>` của plan. Dòng `warn` chỉ mang `jobId`, `delta_ms`, `ref`, không `payload` (T-18-20).

## Còn lại / Next

- `AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS` 5000 ms vẫn `[ASSUMED]`; UAT A-9 là nơi duy nhất đo.
- STATE.md `§ Current Position` và dòng `Phase:` do các verb `gsd_run` cập nhật; xem phần cuối nếu phải sửa lại.
- Sẵn sàng cho 18-08 (cùng wave, chạy sau; không chồng `files_modified`).

## Self-Check: PASSED

- Tệp tồn tại: `18-07-MEASUREMENTS.md`, `queueService.ts`, `queue-stale-session-end.test.ts`, `UAT-PENDING-v1.1.md`.
- Commit tồn tại: `921e771`, `e8851df`, `941291a`; `git rev-list --count d48a846..HEAD` = 3 trước commit SUMMARY.
- Mutation đã khôi phục: `cmp` identical to HEAD sau cả bốn lần; `git status --short` chỉ còn hai mục GSD ghi sẵn (`.planning/state.json` M, `.planning/milestone.lock` ??), không revert.
