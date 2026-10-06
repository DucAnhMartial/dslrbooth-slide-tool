---
phase: 18-agent-transport
plan: 02
subsystem: agent-transport
tags: [agt-07, agt-09, ws, session-end, clock-skew, mutation-evidence, replay]

requires:
  - phase: 12-event-resilience
    provides: "frame event mang timestamp từ Agent; AGT-07 (37efbab): hasSeenAgentEvent -> eventHandler -> markAgentEventSeen -> event_ack"
  - phase: 11-booth-session
    provides: "guard attemptNo === 0 trong sessionEnded(); D-06 không tin jobId của Agent; setBoothCurrentJob ghi updated_at"
provides:
  - "AGT-07 được XÁC MINH trên bản ghi trước khi plan sửa agentServer.ts: ANCESTOR_OK, git status rỗng cho ba file, hai test có mặt (tên thứ hai dài hơn chuỗi ROADMAP), 4/4 test xanh, MUT-AGT07 đỏ vì hành vi, RESTORED_CMP_OK"
  - "AgentEventHandler nhận đối số thứ tư TUỲ CHỌN meta?: { timestamp?: number } lấy từ msg.timestamp chỉ khi là number; biên áp dụng -> mark -> ack của 37efbab không xê dịch"
  - "QueueService.onAgentEvent(eventType, jobId?, payload?, meta?) bỏ một session_end (và CHỈ session_end) có timestamp + AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS < Date.parse(booth_state.updated_at), kèm một dòng queueLogger.warn mang jobId và delta_ms, không mang payload"
  - "AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS = 5000, hằng đặt tên, [ASSUMED] vì chưa có số đo lệch đồng hồ"
  - "createQueueService chuyển tiếp đối số thứ tư; sessionEnded(): void không đổi một ký tự; logAgentEvent vẫn là câu lệnh đầu tiên"
  - "test/queue-stale-session-end.test.ts (16 test): tracer qua dây WS thật + control + vắng timestamp + store giả không có getBoothStateDetailed + NaN/Infinity/chuỗi + hai biên dung sai + chống kẹp quá rộng (file_upload, printing, processing_start) + session_start không bị kẹp + attempt_open nguyên vẹn + ghim giả thiết updated_at trên LocalStore THẬT"
  - "18-02-MEASUREMENTS.md: dòng 18-02 BASE, MUT-AGT07 và tám mutation AGT-09 (3 của plan + 5 bổ sung) với thông điệp đỏ nguyên văn, 11 lần RESTORED_CMP_OK, rủi ro lệch đồng hồ chưa đo, quan sát ngoài phạm vi"
  - "UAT-PENDING-v1.1.md dòng A-9: đo lệch đồng hồ booth/host qua timestamp của heartbeat, đối chiếu với hằng dung sai, nêu rõ chưa đo được tới QUE-06"
affects: [18-03, 18-05, 19-docs, 20]

actuals:
  tokens: 9400    # chars/4 trên các dòng thêm vào của diff 5373da1..HEAD (37602 ký tự, gồm MEASUREMENTS và test), trước commit docs của SUMMARY này
  tasks: 3
  commits: 3      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 5373da1ca65ed567ac6dc8b92c42d8aa28fab6ae
plan_head_after: 354cb13a18875d3e940d9b0f336f4e8a294a2591

tech-stack:
  added: []
  patterns:
    - "kẹp theo TUỲ TUỔI EVENT (hai đồng hồ gặp nhau ở đúng một phép so sánh), không theo jobId; chỉ loại event mà một lần bỏ nhầm suy giảm êm"
    - "đọc store SAU khi xác nhận tham số vào là số hữu hạn, vì tsc không phủ test/ và 8/19 file test dựng store giả bằng object thuần"
    - "mỗi test là bằng chứng chỉ khi có ít nhất một mutation chỉ riêng nó bắt được: Test 8/8b/9 (MUT-ii), Test 2 (MUT-iv), Test 6 (MUT-v), Test 3-5 (MUT-vi), Test 1 qua dây (MUT-vii), Test 11 (MUT-viii)"

key-files:
  created:
    - mirror-request/test/queue-stale-session-end.test.ts
    - .planning/phases/18-agent-transport/18-02-MEASUREMENTS.md
  modified:
    - mirror-request/src/agent/agentServer.ts
    - mirror-request/src/queue/queueService.ts
    - .planning/UAT-PENDING-v1.1.md

key-decisions:
  - "Kẹp CHỈ session_end: booth_state.updated_at là mốc dispatch/ack của khách hiện tại, nên timestamp < updated_at là điều kiện HỢP LỆ của một file_upload về muộn (Phase 12 SC2) và của session_start khi đồng hồ booth chậm; kẹp rộng hơn mất ảnh khách hoặc hỏng mọi phiên"
  - "Phép kẹp đặt trong onAgentEvent (nơi có meta), không thêm tham số cho sessionEnded(): queue-ignored-branches.test.ts:352 ghim chính xác sessionEnded(): void"
  - "Dung sai 5000 ms khác 0 vì hai máy không bao giờ đồng bộ tuyệt đối, và không lớn vì khoảng cách thật giữa session_end của A và updated_at của B là RETAKE_GRACE_MS + NEXT_GUEST_COUNTDOWN_MS (hàng chục giây); [ASSUMED] cho tới khi UAT A-9 đo được"
  - "Dòng warn mang jobId và delta_ms, không mang payload (mask() chỉ che dãy >= 7 chữ số); delta_ms để lệch đồng hồ lớn tự lộ ra trong log"
  - "MUT-A09-iii được ghi theo đúng điều đo được (Test 1 ĐỎ khi đảo < thành >), không theo kỳ vọng của plan; ý định của kỳ vọng đó được chứng minh bằng mutation bổ sung MUT-A09-iv"

patterns-established:
  - "Một comment trong mã nguồn không được chứa chuỗi /* (ví dụ 'src/**'): test nguồn của 11-06 (queue-first-session-start-race) bóc comment khối bằng regex và một /** trong comment ăn mất phần mã phía sau"

requirements-completed: [AGT-07, AGT-09]

coverage:
  - id: D1
    description: "AGT-07 xác minh trước khi chạm agentServer.ts: 37efbab trong HEAD, git status rỗng cho ba file, hai test trong suite đã commit, suite 4/4 xanh, MUT-AGT07 đỏ vì hành vi"
    requirement: AGT-07
    verification:
      - kind: unit
        ref: "mirror-request/test/agent-event-replay.test.ts (4 ca) + MUT-AGT07: 'unexpected message: {\"type\":\"event_ack\",\"event_id\":\"evt-retry\"}' và 'expected \"spy\" to be called once, but got 0 times'"
        status: pass
    human_judgment: false
  - id: D2
    description: "Một session_end replay cũ hơn booth_state.updated_at (quá dung sai), tới sau khi khách mới đã mở attempt 1, không mở grace và không đụng attempt_open; đi từ dây WS tới một dòng warn + return"
    requirement: AGT-09
    verification:
      - kind: integration
        ref: "mirror-request/test/queue-stale-session-end.test.ts#Test 1 (AgentServer + ws client + LocalStore thật) + #Test 10 + MUT-A09-i/iii/vii đỏ ở assertion"
        status: pass
    human_judgment: false
  - id: D3
    description: "Phép kẹp áp dụng cho đúng một loại event: file_upload/printing/processing_start cũ vẫn tới handler, session_start cũ vẫn mở attempt 1"
    requirement: AGT-09
    verification:
      - kind: unit
        ref: "mirror-request/test/queue-stale-session-end.test.ts#Test 8, 8b, 9 + MUT-A09-ii (Test 1 vẫn xanh, ba ca này đỏ)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Biên dung sai đúng (strict <; tol-1 và đúng tol không bị bỏ; tol+1 bị bỏ với delta_ms = tol+1) và store chỉ được đọc sau khi timestamp là số hữu hạn"
    requirement: AGT-09
    verification:
      - kind: unit
        ref: "mirror-request/test/queue-stale-session-end.test.ts#Test 3-7 + MUT-A09-v (<=) và MUT-A09-vi (đọc store sớm)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Giả thiết nền: setBoothCurrentJob đổi booth_state.updated_at còn openBoothAttempt/closeBoothAttempt thì không, đo trên LocalStore THẬT"
    requirement: AGT-09
    verification:
      - kind: unit
        ref: "mirror-request/test/queue-stale-session-end.test.ts#Test 11 + MUT-A09-viii (đỏ: expected '2026-10-06T10:00:30.000Z' to be '2026-10-06T10:00:00.000Z')"
        status: pass
    human_judgment: false
  - id: D6
    description: "Dung sai 5000 ms trước lệch đồng hồ thật giữa máy booth và server"
    requirement: AGT-09
    verification: []
    human_judgment: true
    rationale: "[ASSUMED]: không có số đo lệch đồng hồ nào trong repo. Chỉ đo được khi service sống và Agent nối (sau QUE-06) bằng timestamp của heartbeat; UAT-PENDING A-9. Nếu booth chậm hơn host quá dung sai thì AGT-09 bỏ session_end hợp lệ và busy-timer tiêu một retry."
  - id: D7
    description: "Probe biên xác định (2026-10-05) trả AGT-09 là category unclassified, status unresolved"
    requirement: AGT-09
    verification: []
    human_judgment: true
    rationale: "Giữ unresolved có chủ đích theo flagged_assumptions của plan: không tự giải bằng backstop."

duration: 12min
completed: 2026-10-06
status: complete
---

# Phase 18 Plan 02: AGT-07 xác minh, AGT-09 kẹp session_end theo tuổi event Summary

**AGT-07 được xác minh trên bản ghi (chưa chạm `agentServer.ts`) rồi `timestamp` của frame WS được dẫn qua `AgentEventHandler` thành đối số thứ tư tuỳ chọn tới `QueueService.onAgentEvent`, nơi một `session_end` cũ hơn `booth_state.updated_at` quá `AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS` (5000 ms) bị bỏ với một dòng `warn` mang `delta_ms` — chỉ `session_end`, và store chỉ được đọc khi `timestamp` là số hữu hạn.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-10-06T03:05:00Z
- **Completed:** 2026-10-06T03:17:00Z
- **Tasks:** 3 (1 tracer + 2 auto)
- **Files modified:** 5 (2 mã nguồn, 1 file test mới, MEASUREMENTS mới, UAT-PENDING)

## Accomplishments

- **Task 1 (tracer, `f5a7a5b`)** — Bước 0 chạy TRƯỚC khi sửa `agentServer.ts`: `18-02 BASE: 5373da1…`, `ANCESTOR_OK`, `git status --short` rỗng cho ba file, `git show --stat 37efbab` (3 file, 61+/9-), hai tên test (`grep -c` = 1 và 1; tên thứ hai thật là `… after application`), suite 4/4 xanh, rồi `MUT-AGT07` đảo thứ tự cũ: đỏ `unexpected message: {"type":"event_ack","event_id":"evt-retry"}` và `expected "spy" to be called once, but got 0 times`, khôi phục `RESTORED_CMP_OK`. Sau đó mới sửa: đối số `meta` ở `agentServer.ts`, hằng + phép kẹp + wiring ở `queueService.ts`, và file test 16 ca. Tracer được xác minh đầu-cuối bằng cách chạy lại `<verify>` (`human_verify_mode` là `end-of-phase` và `<verify>` chỉ có `<automated>`, không cần checkpoint).
- **Task 2 (`7e4a017`)** — Test 5-11 đã nằm trong cùng file test ở commit Task 1 (một file, viết một lần); task này là phần bằng chứng: tám mutation chạy và ghi vào `18-02-MEASUREMENTS.md` kèm thông điệp đỏ nguyên văn.
- **Task 3 (`354cb13`)** — suite đầy đủ **114 file / 1334 test xanh** (baseline 111/1296 + hai file của 18-01 + một file của plan này), `typecheck` và `build` rc 0, dòng UAT A-9, và mục `## Quan sát ngoài phạm vi (18-02)`.

## Mutation evidence (đầy đủ ở `18-02-MEASUREMENTS.md`)

| Mutation | Phá cái gì | Đỏ vì (nguyên văn, rút gọn) | Ca nào đỏ |
|---|---|---|---|
| AGT07 | mark + `event_ack` TRƯỚC `eventHandler` | `unexpected message: {"type":"event_ack","event_id":"evt-retry"}`; `expected "spy" to be called once, but got 0 times` | 2/4 của `agent-event-replay` |
| A09-i | xoá khối kẹp | `expected { attemptOpen: false, attemptNo: 1 } to deeply equal { attemptOpen: true, attemptNo: 1 }` | Test 1, 7, 10 (3/16) |
| A09-ii | nới kẹp ra mọi loại event | `expected "onFileUpload" to be called 1 times, but got 0 times` | Test 8, 8b, 9; **Test 1 vẫn xanh** |
| A09-iii | đảo `<` thành `>` | `expected { attemptOpen: true, attemptNo: 1 } to deeply equal { attemptOpen: false, attemptNo: 1 }` | Test 1, 2, 6, 7, 10 (5/16) |
| A09-iv (bổ sung) | bỏ mọi `session_end` có timestamp | cùng thông điệp của Test 2 | Test 2, 6; **Test 1 vẫn xanh** |
| A09-v (bổ sung) | `<` thành `<=` | `expected true to be false // Object.is equality` | chỉ Test 6 |
| A09-vi (bổ sung) | đọc store trước phép kiểm `typeof` | `expected "getBoothStateDetailed" to not be called at all, but actually been called 1 times`; `TypeError: this.store.getBoothStateDe…` | Test 3, 4, 4b, 5 (7/16) |
| A09-vii (bổ sung) | `agentServer.ts` thôi truyền `timestamp` | Test 1 `expected { attemptOpen: false … } to deeply equal { attemptOpen: true … }` | chỉ Test 1 (tầng queue không thấy) |
| A09-viii (bổ sung) | `openBoothAttempt()` ghi `updated_at` (tạm sửa `localStore.ts`) | `expected '2026-10-06T10:00:30.000Z' to be '2026-10-06T10:00:00.000Z'` | chỉ Test 11 |

Không mutation nào đỏ vì lỗi bind, cú pháp hay timeout; mỗi cái khôi phục bằng `git checkout --` (không `git stash`) và `cmp` sạch (11 dòng `RESTORED_CMP_OK` trong MEASUREMENTS). `localStore.ts` bị sửa tạm đúng một lần (A09-viii) và không nằm trong diff cuối.

## Task Commits

1. **Task 1: AGT-07 xác minh + tracer AGT-09** — `f5a7a5b` (feat)
2. **Task 2: tám mutation của AGT-09** — `7e4a017` (test)
3. **Task 3: dòng UAT lệch đồng hồ + quan sát ngoài phạm vi** — `354cb13` (docs)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Một comment `src/**` trong `queueService.ts` làm đỏ test nguồn của 11-06**
- **Found during:** Task 1 (cổng hồi quy `queue-first-session-start-race.test.ts`)
- **Issue:** Comment của phép kẹp viết `tsconfig only includes src/**`. Test nguồn của 11-06 bóc comment khối bằng `/\/\*[\s\S]*?\*\//g`; chuỗi `/**` trong một comment `//` mở một "comment khối" giả và ăn mất đoạn mã tới `*/` kế tiếp, nên nhánh `session_start` biến mất khỏi văn bản được kiểm.
- **Fix:** viết lại comment ("the src tree"). Không đổi hành vi.
- **Files modified:** `mirror-request/src/queue/queueService.ts`
- **Commit:** `f5a7a5b`

**2. [Rule 1 - Bug] Chữ ký đa dòng của `onAgentEvent` không qua cổng nguồn của plan**
- **Found during:** Task 1 (cổng nguồn)
- **Issue:** cổng tìm `onAgentEvent(eventType` theo văn bản; chữ ký tách dòng (`onAgentEvent(\n    eventType`) không khớp.
- **Fix:** giữ chữ ký trên một dòng, như hiện trạng của file.
- **Files modified:** `mirror-request/src/queue/queueService.ts`
- **Commit:** `f5a7a5b`

### Kỳ vọng sai của plan

**3. MUT-A09-iii: plan viết "Test 1 vẫn XANH", đo được Test 1 ĐỎ.** Đảo `<` thành `>` bỏ session_end MỚI và để lọt session_end CŨ, nên Test 1 đỏ cùng Test 2 (5/16 đỏ). Ghi đúng điều đã đo; ý định của kỳ vọng (chứng minh Test 2 canh một thứ Test 1 không canh) được chứng minh bằng mutation bổ sung MUT-A09-iv (bỏ mọi `session_end` có timestamp: Test 1 xanh, chỉ Test 2 và 6 đỏ). Theo D-05, không uốn gate cho khớp kỳ vọng.

### Bổ sung ngoài plan (additive)

- Test 4b (meta có nhưng không có khoá `timestamp`), Test 8b (`printing`/`processing_start` cũ vẫn tới `onPrintComposite`), ca "đúng bằng dung sai" trong Test 6, và Test 5 chạy thêm `-Infinity`. Mutation MUT-A09-iv..viii, mỗi cái cô lập một ca mà không có nó bộ test vẫn xanh.
- Plan xếp Test 5-11 vào Task 2; vì cùng một file test nên chúng được commit ở Task 1 và commit Task 2 chỉ chứa MEASUREMENTS.

**Total deviations:** 2 auto-fixed (cả hai trong mã/cổng của chính plan), 1 kỳ vọng của plan được đính chính bằng số đo, bổ sung additive. **Impact:** không đổi phạm vi; không file nào ngoài `files_modified` (cộng `UAT-PENDING-v1.1.md` mà Task 3 chỉ định) bị chạm trong diff cuối.

## Cổng của plan

- `npm --prefix mirror-request test`: **114 file / 1334 test, không đỏ** (lần chạy đầy đủ một lượt; không gặp `notification-sweep-limit` đỏ như ở 18-01).
- `npm --prefix mirror-request run typecheck` và `run build` rc 0. Cả hai chỉ phủ `src/**`: chúng bắt chữ ký giữa `agentServer.ts` và `queueService.ts`, và không nói gì về `test/`.
- Cổng nguồn AGT-09 (đã lọc comment): `sessionEnded(): void {` nguyên, `onAgentEvent` nhận `meta`, `logAgentEvent` đầu tiên, đúng một `getBoothStateDetailed` trong thân và đứng sau `typeof`, hằng đặt tên, `delta_ms`, `createQueueService` chuyển tiếp đối số thứ tư — OK. Cổng hình dạng test và cổng MEASUREMENTS — OK.
- Cổng phạm-vi-file so với `18-02 BASE`: `localStore.ts`, `dbPoller.ts`, `healthRoute.ts`, `app.ts`, `index.ts`, `viewHealthProbe.ts`, `docs/OPS-RUNBOOK.md` không đổi (cả commit lẫn working tree); `git diff --check` sạch.
- `queue-ignored-branches.test.ts` (ghim `sessionEnded(): void {` ở dòng 352), `queue-orphan-session-end`, `queue-event-coverage`, `queue-first-session-start-race`, `agent-event-replay` còn xanh.

## Environment observations (không do plan này gây ra)

- **`pm2 jlist` không rỗng** (bốn tiến trình `client-v2.0` x2, `server_v2` x2, không có tiến trình nào của dự án này) — đúng như orchestrator đã đo; không `pm2 start/restart/resurrect`.
- **`mirror-request/data/backups/`: 23 file khi đếm đệ quy (`find backups -type f`)**, khớp D-03. Con số "19" trong SUMMARY của 18-01 là `ls | wc -l` không đệ quy (hai thư mục con): không phải một baseline lệch.
- `.sqlite` 196608 byte, `-wal` 0 byte, mtime của `.sqlite` vẫn `2026-10-04 08:08` (không có ghi). Lưu ý nhỏ: sau lần chạy suite đầy đủ, mtime của `-shm` và của thư mục `data/` dịch về 03:15 — file test của plan này (chạy riêng, đã kiểm lại) KHÔNG làm điều đó (mọi store của nó nằm trên `mkdtemp`), nên đó là một test có sẵn nào đó trong suite mở DB production; nội dung DB không đổi. Đáng để người dùng cân nhắc, ngoài phạm vi plan này.
- `.planning/state.json` bẩn và `.planning/milestone.lock` chưa theo dõi từ trước plan (công cụ GSD, D-04): báo, không revert.
- Phần "Phase:" của `§ Current Position` trong STATE.md được kiểm lại sau khi cập nhật (xem cuối SUMMARY nếu bị đổi).

## Quan sát ngoài phạm vi (chi tiết ở MEASUREMENTS)

`onAgentAck` tính một retry cho ack `ok:false` có thông điệp `a local session started while waiting for the start screen` (regex `/not on the start screen/i` không khớp). Không thuộc AGT-08 hay AGT-09; không sửa. Người dùng quyết.

## Issues Encountered

None ngoài hai lỗi Rule 1 ở trên.

## Known Stubs

None.

## Threat Flags

None — `meta.timestamp` là trường đã có trên dây từ Phase 12 và nằm trong ranh giới "Agent -> AgentServer" của threat_model; T-18-04..07 đều được phủ (Test 1/10 + MUT-A09-i; Test 8/9 + MUT-A09-ii; MUT-AGT07; dòng warn không có `payload`).

## User Setup Required

None. Việc chờ chuyến booth: UAT-PENDING-v1.1.md dòng A-9 (đo lệch đồng hồ).

## Next Phase Readiness

18-03 không phụ thuộc kết quả này. Hai thứ chưa đo được nằm trên bản ghi thay vì trong đầu ai đó: lệch đồng hồ booth/host (D6, A-9) và retry của ca walk-up (mục quan sát ngoài phạm vi).

## Self-Check: PASSED

- FOUND: `mirror-request/test/queue-stale-session-end.test.ts`, `.planning/phases/18-agent-transport/18-02-MEASUREMENTS.md`, `mirror-request/src/agent/agentServer.ts`, `mirror-request/src/queue/queueService.ts`
- FOUND commits: `f5a7a5b`, `7e4a017`, `354cb13`
