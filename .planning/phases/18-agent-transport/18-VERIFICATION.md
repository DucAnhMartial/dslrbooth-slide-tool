---
phase: 18-agent-transport
verified: 2026-10-12T02:30:00Z
status: human_needed
score: 4/6 must-haves verified
covered_files:
  - .planning/phases/18-agent-transport/18-01-PLAN.md
  - .planning/phases/18-agent-transport/18-01-SUMMARY.md
  - .planning/phases/18-agent-transport/18-02-PLAN.md
  - .planning/phases/18-agent-transport/18-02-SUMMARY.md
  - .planning/phases/18-agent-transport/18-03-PLAN.md
  - .planning/phases/18-agent-transport/18-03-SUMMARY.md
  - .planning/phases/18-agent-transport/18-04-PLAN.md
  - .planning/phases/18-agent-transport/18-04-SUMMARY.md
  - .planning/phases/18-agent-transport/18-05-PLAN.md
  - .planning/phases/18-agent-transport/18-05-SUMMARY.md
  - .planning/phases/18-agent-transport/18-06-PLAN.md
  - .planning/phases/18-agent-transport/18-06-SUMMARY.md
  - .planning/phases/18-agent-transport/18-07-PLAN.md
  - .planning/phases/18-agent-transport/18-07-SUMMARY.md
  - .planning/phases/18-agent-transport/18-08-PLAN.md
  - .planning/phases/18-agent-transport/18-08-SUMMARY.md
  - .planning/phases/18-agent-transport/18-09-PLAN.md
  - .planning/phases/18-agent-transport/18-09-SUMMARY.md
  - dslrbooth-agent/src/agent.ts
  - dslrbooth-agent/src/commands.ts
  - dslrbooth-agent/src/liveConfig.ts
  - dslrbooth-agent/src/triggers/server.ts
  - dslrbooth-agent/test/agent-event-filter.test.ts
  - dslrbooth-agent/test/agent-event-id.test.ts
  - dslrbooth-agent/test/command-retry-until-ready.test.ts
  - dslrbooth-agent/test/trigger-bind.test.ts
  - mirror-request/src/agent/agentConfigContract.ts
  - mirror-request/src/agent/agentServer.ts
  - mirror-request/src/app.ts
  - mirror-request/src/index.ts
  - mirror-request/src/ingestion/dbPoller.ts
  - mirror-request/src/ops/healthRoute.ts
  - mirror-request/src/queue/queueService.ts
  - mirror-request/src/state/localStore.ts
  - mirror-request/test/agent-event-replay.test.ts
  - mirror-request/test/agent-event-types-contract.test.ts
  - mirror-request/test/agent-send-command-failure.test.ts
  - mirror-request/test/db-poller-status.test.ts
  - mirror-request/test/health-ingestion.test.ts
  - mirror-request/test/queue-stale-session-end.test.ts
covered_digest: "v2:sha256:fd4f91562b397ec5d2d96a179282f9a1a35a30b60cd69dea32724fede26accff"
behavior_unverified: 2
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 4/6
  gaps_closed: []
  gaps_remaining: []
  regressions: []
behavior_unverified_items:
  - truth: "ROADMAP SC3 — trong một lượt chụp thật, countdown/countdown_start/file_download/sharing_screen không sinh dòng nào trong event-outbox.jsonl và agent_event_replay, sáu loại server xử lý vẫn tới đủ"
    test: "UAT A-10 (UAT-PENDING-v1.1.md): đo baseline wc -l event-outbox.jsonl + SELECT COUNT(*) FROM agent_event_replay trên một instance server RỜI, chụp một lượt thật, đo lại"
    expected: "Độ tăng đúng bằng số event thuộc sáu loại; không có dòng countdown*/file_download/sharing_screen"
    why_human: "Cần Agent bản mới cài trên booth + dslrBooth + máy ảnh. Phần mã/đơn vị có bằng chứng (4 ca đỏ khi phá bộ lọc, drift gate size-6) nhưng 'lượt chụp thật' không chạy được trên host này."
  - truth: "ROADMAP SC4 — từ một máy khác trong LAN, curl tới trigger bị từ chối kết nối trong khi dslrBooth cục bộ vẫn gọi được"
    test: "UAT A-12: (a) đọc URL trigger nguyên văn ở dslrBooth Settings > General > Triggers (127.0.0.1 hay localhost); (b) xác nhận không ai cần /display từ xa; (c) curl từ máy LAN khác -> ECONNREFUSED; (d) chụp thật cục bộ vẫn sinh event"
    expected: "Kết nối bị từ chối (không phải 403/200); trigger cục bộ và /display cục bộ vẫn chạy"
    why_human: "trigger-bind.test.ts chỉ chứng minh BIND (127.0.0.1, có đối chứng 0.0.0.0, đỏ khi phá), không chứng minh TOPOLOGY. Rủi ro localhost->::1 phía .NET vẫn [ASSUMED]."
human_verification:
  - test: "A-9 — đo lệch đồng hồ booth/host bằng timestamp heartbeat; CHỈ đếm warn 'session_end dropped as stale replay ... ref=booth_updated_at'"
    expected: "Lệch nhỏ hơn AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS (5000 ms, [ASSUMED])"
    why_human: "Cần service sống (sau QUE-06) và Agent nối vào. Dung sai chưa bao giờ được đo. Dòng ref=attempt_start là tuổi event trên cùng một đồng hồ, không phải lệch đồng hồ."
  - test: "A-10 — xem behavior_unverified_items[0]"
    expected: "Xem trên"
    why_human: "Cần booth thật"
  - test: "A-11 — (a) npm --prefix dslrbooth-agent run build:exe, xác nhận crypto.randomUUID có mặt trong target pkg node18-win-x64; (b) cài lại Agent; (c) hai lifetime Agent -> hai event_id khác nhau trong agent_event_replay của instance server rời; start_session khi booth không ở màn start rồi bấm start tại booth -> ack 'a local session started while waiting for the start screen'"
    expected: "Build được .exe; hai event_id khác nhau không đụng PRIMARY KEY; vòng retry huỷ đúng"
    why_human: "build:exe cố ý không chạy trên host này; [ASSUMED] RESEARCH A3 vẫn mở"
  - test: "A-12 — xem behavior_unverified_items[1]"
    expected: "Xem trên"
    why_human: "Cần booth thật + một máy thứ hai cùng LAN"
  - test: "A-13 — đo cửa sổ của WR-02: callback lỗi của ws.send tới trước hay sau một lần re-dispatch của cùng jobId"
    expected: "Nếu callback có thể tới sau, cần token theo lần dispatch luồn qua bindSendCommand (việc plan lại)"
    why_human: "Cần service sống sau QUE-06 và Agent nối vào; cửa sổ chưa bao giờ được đo. WR-02 là deferred, không phải bỏ quên."
---

# Phase 18: Agent Transport & Observability — Báo cáo xác minh (lần 3, sau khi `covered_digest` báo `stale`)

**Phase Goal:** Đường Agent -> server không làm mất hay áp dụng sai một event nào qua restart và replay, không chở những event không ai dùng, không mở cửa cho cả LAN, và khi ingestion chết thì `/health` nói ra.
**Verified:** 2026-10-12T02:30:00Z
**Status:** human_needed
**Re-verification:** Có — kích hoạt bởi `verification status` trả `stale`. Không gap mới, không regression, không đổi trạng thái so với lần trước.

## Kết luận một đoạn

Digest cũ `v2:sha256:499e4eb9...` lệch vì **đúng một file được phủ đã đổi** kể từ `bcc7de6`: `mirror-request/src/queue/queueService.ts`, do commit `0b7c22c` ("correct the false production-DB premise in createQueueService"). Tôi đo bằng `git diff bcc7de6 HEAD`: thay đổi chỉ gồm 13 dòng thêm / 3 dòng bớt, **toàn bộ nằm trong một khối comment `//` ở `:1825-1841`, không một dòng mã nào đổi**. Đó chính là bản sửa cho mục Info mà báo cáo lần trước ghi ("comment trong `createQueueService()` còn nói tiền đề sai"). Không must_have nào bị ảnh hưởng; `regressions: []`. Hai truth `PRESENT_BEHAVIOR_UNVERIFIED` (SC3, SC4) giữ nguyên vì cần booth thật + dslrBooth + máy ảnh, host này là Linux không có cả ba.

## Cái gì đã đổi kể từ `bcc7de6` (đo, không suy)

Vòng lặp `git diff --stat bcc7de6 HEAD -- <file>` trên từng file trong danh sách `covered_files` cũ cho **một** file đổi:

| File được phủ | Đổi? | Bản chất |
|---|---|---|
| `mirror-request/src/queue/queueService.ts` | CÓ (`0b7c22c`) | Chỉ comment. Diff: hunk duy nhất `@@ -1823,9 +1823,22 @@` nằm trong `if (agentServer) {`; các dòng `qs.bindSendCommand((cmd) => agentServer.sendCommand(...(err) => qs.onCommandWriteFailed(cmd.jobId, err),` là dòng ngữ cảnh, không `+`/`-`. Comment mới đính chính tiền đề "mở DB production" (đã bị 18-09 đo bác bỏ) |
| 32 file được phủ còn lại | KHÔNG | `git diff` rỗng |

Các file KHÔNG nằm trong danh sách phủ nhưng đã đổi từ `bcc7de6`: `18-REVIEW-DISPOSITION.md` (WR-06 `open` -> `closed`, đóng bởi Phase 19), `18-SECURITY.md`, `18-UAT.md`, `18-VALIDATION.md` (mới/đổi, là tài liệu của phase), `dslrbooth-agent/README.md` + `dslrbooth-agent/.planning/requirements.md` (sửa `0.0.0.0` -> `127.0.0.1`, đóng WR-06), `mirror-request/docs/OPS-RUNBOOK.md`. Không file nào là mã chạy của phase.

Xác nhận hậu kiểm: `typecheck` cả hai repo `rc=0` sau thay đổi (tôi chạy lại); 7 file test phía server + 5 file test phía Agent chạy ở dưới đều xanh.

**Sai lệch nhỏ cần ghi:** danh sách `covered_files` cũ có **33** mục chứ không phải 35. Lần này tôi mở rộng lên **40** mục (thêm `localStore.ts` và sáu file test mà tôi trực tiếp chạy làm bằng chứng: `agent-event-replay`, `agent-event-types-contract`, `db-poller-status`, `agent-event-filter`, `agent-event-id`, `trigger-bind`) để digest phủ đúng thứ tôi đã đo. Digest mới `v2:sha256:fd4f9156...` lấy từ `gsd_run query verification.fingerprint`, không viết tay.

## Goal Achievement

### Observable Truths

Nguồn: năm Success Criteria của ROADMAP (hợp đồng; SC4 đọc theo chữ ĐÃ ĐÍNH CHÍNH 2026-10-09) cộng T6 dẫn xuất từ câu mở của Goal.

| # | Truth | Status | Evidence (đo lần này) |
|---|-------|--------|----------|
| T1 | SC1: hai lifetime Agent cùng ms sinh `event_id` khác nhau (AGT-06); event mà handler ném lỗi không được `event_ack` và vẫn replay được (AGT-07) | ✓ VERIFIED | `dslrbooth-agent/src/agent.ts:12` `import { randomUUID } from 'crypto'`, `:251` `event_id: randomUUID()`. Đã chạy `agent-event-id.test.ts`: Test 1 "two Agent lifetimes under the SAME fixed millisecond produce DIFFERENT event_id", Test 6 xanh. Đã chạy `agent-event-replay.test.ts`: hai ca đúng tên ROADMAP SC1, `leaves an identified event replayable when application fails` và `does not ack when replay marker persistence fails after application`, đều xanh. `git status --short` trên ba file `agentServer.ts`, `localStore.ts`, `agent-event-replay.test.ts` rỗng; `git merge-base --is-ancestor 37efbab HEAD` thành công. Hạn chế: `randomUUID` dưới `pkg` node18 vẫn `[ASSUMED]` -> A-11(a) |
| T2 | SC2: (a) `session_start` cục bộ cùng ms vẫn huỷ vòng retry (AGT-08); (b) `session_end` replay cũ hơn mốc không mở grace cho khách mới (AGT-09); (c) `sendCommand` lỗi ghi -> requeue không tiêu retry (AGT-10) | ✓ VERIFIED | (a) `command-retry-until-ready.test.ts` Test 7 (equal millisecond), Test 8 (`startSession` đúng 0 lần), Test 9/9b/9c/10 xanh. (b) `queue-stale-session-end.test.ts` 22 ca xanh gồm Test 1 (drop khi cũ 60 s), Test 2 (đối chứng timestamp tươi mở grace), Test 10 (grace không finalize job). (c) `agent-send-command-failure.test.ts` xanh: Test 1 socket bị huỷ báo `ERR_STREAM_DESTROYED` đúng một lần; Test 1b "dispatchJob over a real destroyed socket ends in requeueNoRetry, not a retry"; Test 5 busy timer đã clear |
| T3 | SC3: bốn loại trigger không dùng không sinh dòng outbox/`agent_event_replay` trong lượt chụp thật (AGT-11) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Phần mã đo được: `agent.ts:222-226` `forwarded !== null && !forwarded.has(eventType)` -> `return` TRƯỚC khi tạo `event_id`/ghi outbox; `agent-event-filter.test.ts` 10 ca xanh (Test 1 không dòng outbox + không frame; Test 3 fail-open; Test 5 `session_end` bị lọc vẫn reset display); `agent-event-types-contract.test.ts` drift gate xanh gồm ca size 6 và ca "sáu nhánh nhưng một cái khác" -> đỏ set. **Mutation tôi tự áp:** đổi dòng `:223` thành `if (false && ...)` -> `4 failed \| 6 passed` (Test 1, 4, 5, 13), khôi phục `cmp` giống hệt. "Lượt chụp thật" không chạy được trên host này -> A-10 |
| T4 | SC4 (chữ đã đính chính): từ máy LAN khác `curl` trigger bị từ chối kết nối, dslrBooth cục bộ vẫn gọi được (AGT-12) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Phần bind đo được: `dslrbooth-agent/src/triggers/server.ts:101` `app.listen(config.port, '127.0.0.1', ...)`. `trigger-bind.test.ts` 5 ca xanh, gồm "a connect to the host's non-loopback IPv4 on the trigger port is refused" và đối chứng "CONTROL: the same probe against a server deliberately bound to every interface connects". **Mutation tôi tự áp:** đổi `'127.0.0.1'` -> `'0.0.0.0'` -> đúng ca "refused" đỏ (`1 failed \| 4 passed`), khôi phục `cmp` giống hệt. `grep -rniE "whitelist\|allowlist\|remoteAddress\|req\.ip" dslrbooth-agent/src` -> rc=1 (khớp lời đính chính của ROADMAP). Test chứng minh BIND, không chứng minh TOPOLOGY (URL dslrBooth, `localhost`->`::1`, máy LAN thứ hai) -> A-12. Rủi ro dư RR-18-01 (tiến trình cục bộ vẫn gọi được) đã ghi ở `18-SECURITY.md`, không phải gap mới |
| T5 | SC5: `/health` có lần poll thành công gần nhất và cảnh báo khi quá X chu kỳ; ngoài giờ cursor đứng yên nhưng poll thành công -> không báo (OBS-04) | ✓ VERIFIED | `healthRoute.ts:70` `lastSuccessAt: number \| null`, `:357` tính `ageMs`. `db-poller-status.test.ts` xanh: Test 1 (mọi chu kỳ 0 dòng dời `lastSuccessAt`, không tính là lỗi), Test 6 "a cursor that does not move over five empty cycles is NOT an alarm - on a real LocalStore", Test 3 `mysql2` không tạo được -> `unavailable`. `health-ingestion.test.ts` xanh: Test 5 "GET /health is 200 and degraded, with one ingestion warning, when the poller is stale" qua `createApp()` thật; Test 3/4/8 các ca im lặng; Test 6/15 không rò host/user/lỗi. X=10 chu kỳ vẫn `[ASSUMED]` |
| T6 | Goal (câu mở): `session_end` hợp lệ của chính khách hiện tại, được outbox replay, vẫn đóng attempt; và `session_end` cũ của khách KHÁC vẫn không đóng attempt đang mở | ✓ VERIFIED | `queueService.ts:201` `attemptOpenedBoothAt`, `:1117` đọc, `:1178`/`:1184` xoá/đặt. `queue-stale-session-end.test.ts` Test 12 (cùng khách, cả hai event cũ 2 phút -> vẫn đóng) và Test 13 (khách khác -> vẫn bị bỏ) xanh. **Mutation tôi tự áp:** đặt `:1117` thành `const openedAt = undefined as number \| undefined;` (quay về bug WR-01) -> `4 failed` (Test 12, 13, 14, 17), khôi phục `cmp` giống hệt. Test 12 đỏ nghĩa là gap thật sự do test giữ |

**Score:** 4/6 truths verified (T1, T2, T5, T6); 2 present-but-behavior-unverified (T3, T4); 0 FAILED. Không truth nào là `coincidental-reliance`.

### Tác động của thay đổi `0b7c22c` lên các must_have

Không có. Thay đổi là comment thuần trong `createQueueService()`; câu lệnh `qs.bindSendCommand(...)` không nằm trong hunk. T2(c) (AGT-10) là truth duy nhất đi qua dòng đó: `agent-send-command-failure.test.ts` Test 1b ("closure composed exactly as the store-less factory in queueService.ts wires it") và cổng nguồn `GATE-WR05` vẫn xanh sau commit. Mục Info "comment sai trong `createQueueService()`" của lần trước **đã đóng**.

### Đã đóng/cập nhật bên ngoài phase kể từ lần trước (không đổi verdict)

| Mục lần trước | Nay |
|---|---|
| ROADMAP SC4 nêu allow-list không tồn tại | ROADMAP đã có "Đính chính 2026-10-09", tôi xác minh theo chữ đã đính chính |
| `REQUIREMENTS.md` dòng AGT-07 ghi "cần commit" | Đã đính chính trong `REQUIREMENTS.md:222` (`37efbab` là tổ tiên của HEAD, tôi tái xác nhận). Bảng Traceability `:266` vẫn `Pending` và AGT-06/11/12 vẫn `[ ]` theo quy ước "mã xong, UAT chờ" |
| WR-06 (`README.md` ghi `0.0.0.0`) | `closed` ở `18-REVIEW-DISPOSITION.md` (đóng bởi `19-01`) |

### Hai mục đã ghi sẵn, không nêu lại thành gap

`18-REVIEW-DISPOSITION.md` đã ghi hai điều để người dùng quyết: `handleStall` tính một lần retry cho khách walk-up đã huỷ, và chữ SC4 về allow-list `/display` (nay đã có Đính chính trong ROADMAP). Cả hai là việc đã biết, tôi không coi là gap mới.

### Required Artifacts

| Artifact | Expected | Status | Details |
|---|---|---|---|
| `mirror-request/src/queue/queueService.ts` | clamp AGT-09 có mốc `attemptOpenedBoothAt`, `onCommandWriteFailed`, comment factory đúng | ✓ VERIFIED | Mã không đổi từ `bcc7de6`; comment nay đúng |
| `mirror-request/src/agent/agentServer.ts` | `sendCommand(payload, onWriteFailed?)` | ✓ VERIFIED | Không đổi; Test 12 trong `agent-send-command-failure.test.ts` xanh |
| `dslrbooth-agent/src/agent.ts` | `randomUUID()` + bộ lọc fail-open | ✓ VERIFIED | `:251`, `:222-226`; mutation đỏ |
| `dslrbooth-agent/src/triggers/server.ts` | bind loopback | ✓ VERIFIED | `:101`; mutation đỏ |
| `dslrbooth-agent/src/commands.ts` | snapshot generation + recheck sau sleep | ✓ VERIFIED | Test 7-10 xanh |
| `mirror-request/src/ingestion/dbPoller.ts`, `ops/healthRoute.ts` | trạng thái poll + cảnh báo ingestion | ✓ VERIFIED | Level 4: `lastSuccessAt` đến từ `doPoll()`, Test 5b ca poll có dòng cũng đóng dấu |
| Các artifact còn lại | | ✓ VERIFIED | Không đổi |

### Key Link Verification

| From | To | Via | Status |
|---|---|---|---|
| `AgentServer` event frame | `QueueService.onAgentEvent` | `meta.timestamp` | WIRED (Test 12/13 qua WebSocket thật) |
| `session_start` branch | `session_end` branch | `attemptOpenedBoothAt` | WIRED (`:1117` đọc, `:1184` ghi; mutation đỏ) |
| `createQueueService` | `agentServer.sendCommand` | `(err) => qs.onCommandWriteFailed(...)` | WIRED (Test 1b dựng đúng closure này trên socket thật; mã trong `if (agentServer)` không đổi) |
| `SERVER_HANDLED_EVENT_TYPES` | `config` push | `agentConfigContract.ts:92`, `:206` | WIRED -> `liveConfig.ts` -> `agent.ts:222` |
| `DBPoller.doPoll()` | `/health` | `lastSuccessAt` | WIRED (Test 5 qua `createApp()` thật) |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|---|---|---|---|
| Phía server, 7 file phủ phase | `npx vitest run test/agent-event-replay.test.ts test/agent-event-replay-purge.test.ts test/agent-event-types-contract.test.ts test/agent-send-command-failure.test.ts test/db-poller-status.test.ts test/health-ingestion.test.ts test/queue-stale-session-end.test.ts` | `Test Files 7 passed (7)`, `Tests 75 passed (75)` | ✓ PASS |
| Phía Agent, 5 file phủ phase | `npx vitest run test/agent-event-filter.test.ts test/agent-event-id.test.ts test/command-retry-until-ready.test.ts test/trigger-bind.test.ts test/command-active-job-id.test.ts` | `Test Files 5 passed (5)`, `Tests 33 passed (33)` | ✓ PASS |
| Typecheck | `npm --prefix mirror-request run typecheck`; `npm --prefix dslrbooth-agent run typecheck` | rc 0 cả hai | ✓ PASS |
| Suite đầy đủ | Không chạy lại; orchestrator đo ngay trước khi gọi: server 116 file / 1367 test rc 0, Agent 23 file / 310 test rc 0 | Tôi mang số này làm baseline, không tự đo | (nguồn: orchestrator) |
| `MUT-BIND` (`127.0.0.1` -> `0.0.0.0`) | `sed` trên `triggers/server.ts` | `1 failed \| 4 passed`, đúng ca "refused" | ✓ PASS (mutation bị bắt), khôi phục `cmp` |
| `MUT-MARK` (`openedAt = undefined`) | `sed` dòng 1117 `queueService.ts` | `4 failed`: Test 12, 13, 14, 17 | ✓ PASS (mutation bị bắt), khôi phục `cmp` |
| `MUT-FILTER` (`if (false && ...)`) | `sed` dòng 223 `agent.ts` | `4 failed \| 6 passed`: Test 1, 4, 5, 13 | ✓ PASS (mutation bị bắt), khôi phục `cmp` |
| Cây làm việc sau mutation | `git status --short dslrbooth-agent mirror-request` | rỗng | ✓ |

Ba mutation trên là phép đo mới của lần này; chúng bao các truth T3, T4, T6. Mutation cho T2(c) (WR-03), WR-04, `MUT-WR01-D` do lần xác minh trước đã chạy và không có file nguồn liên quan nào đổi từ đó (chỉ comment), nên tôi không lặp lại.

### Probe Execution

Phase không khai báo probe `scripts/*/tests/probe-*.sh` -> Step 7c: SKIPPED. (Cặp probe `net.connect` của 18-06 là test vitest trong `trigger-bind.test.ts`, đã chạy ở trên.)

### Requirements Coverage

Mọi ID trong `requirements:` của chín PLAN đều có trong `REQUIREMENTS.md`: `[AGT-06, AGT-08]`, `[AGT-07, AGT-09]`, `[AGT-08, AGT-10]`, `[AGT-09]`, `[AGT-10]`, `[AGT-11]`, `[AGT-12]`, `[OBS-04]` x2. Phủ đủ tám ID.

| Requirement | Source Plan | Status | Evidence |
|---|---|---|---|
| AGT-06 | 18-05 | ✓ SATISFIED (mã); `pkg` chờ A-11(a) | T1 |
| AGT-07 | 18-02 (verify-only) | ✓ SATISFIED | T1 |
| AGT-08 | 18-05, 18-08 | ✓ SATISFIED | T2(a) |
| AGT-09 | 18-02, 18-07 | ✓ SATISFIED | T2(b), T6 |
| AGT-10 | 18-03, 18-08 | ✓ SATISFIED (WR-02 hoãn, A-13) | T2(c) |
| AGT-11 | 18-04 | ✓ SATISFIED (mã); "lượt chụp thật" chờ A-10 | T3 |
| AGT-12 | 18-06 | ✓ SATISFIED (bind); topology chờ A-12 | T4 |
| OBS-04 | 18-01 | ✓ SATISFIED | T5 |

Không REQ mồ côi. Sổ sách: `REQUIREMENTS.md` tick `[x]` AGT-07/08/09/10 + OBS-04, còn `[ ]` AGT-06/11/12 theo quy ước "mã xong, UAT chờ" (đã nhất quán, không phải gap). Bảng Traceability `:266` ghi `AGT-06..12, OBS-04 | 18 | Pending` — cũ so với tick trên; nên đồng bộ khi đóng phase.

### Anti-Patterns Found

Không `TBD`/`FIXME`/`XXX` mới trong file phủ (diff từ `bcc7de6` chỉ là comment ở `queueService.ts`, tôi đọc toàn bộ hunk). Mục Info cũ về comment sai trong `createQueueService()` đã đóng.

| File | Line | Pattern | Severity | Impact |
|---|---|---|---|---|
| `dslrbooth-agent/src/agent.ts` | ~206 | `lastEventAt` đóng dấu cả event bị lọc (IN-01) | ℹ️ Info | `open` trong disposition |
| `mirror-request/test/agent-event-types-contract.test.ts` | ~64 | drift gate chỉ thấy `eventType === '<literal>'` (IN-02) | ℹ️ Info | `open` |
| `dslrbooth-agent/src/liveConfig.ts` | ~256 | `['']` qua validate (IN-03) | ℹ️ Info | vẫn fail-open an toàn |

Không có Blocker.

### Human Verification Required

Giữ nguyên năm mục, nhất quán với năm dòng của `18-UAT.md` (cả năm `blocked`, kèm nguyên văn lời người dùng "tạm thời gác lại toàn bộ UAT..."). Tôi không ghi hay sửa `18-UAT.md`, và không đề xuất đổi bộ mục.

1. **A-10 — SC3 trên lượt chụp thật** (`behavior_unverified_items[0]`).
2. **A-12 — SC4 topology** (`behavior_unverified_items[1]`).
3. **A-11 — `build:exe` và `crypto.randomUUID` dưới `pkg` node18**; hai lifetime Agent -> hai `event_id`; ca `start_session` + bấm start tại booth.
4. **A-9 — lệch đồng hồ booth/host** (chỉ đếm `ref=booth_updated_at`).
5. **A-13 — cửa sổ WR-02** (hoãn có chủ ý).

### Gaps Summary

Không có gap. Thay đổi duy nhất trong file được phủ là comment (`0b7c22c`) và nó sửa một mục Info đã ghi. Ba mutation mới đều bị bắt ở đúng chỗ và đã khôi phục sạch. Status vẫn `human_needed` vì hai truth hành vi (SC3, SC4) cùng ba mục giả định (A-9, A-11, A-13) cần booth thật, dslrBooth, máy ảnh, `pkg` trên Windows hoặc service sống; host này (Linux) không có cái nào. Chúng không được nâng thành verified và cũng không bị chấm failed.

**Việc nên làm khi đóng phase (không chặn):** đồng bộ bảng Traceability `REQUIREMENTS.md:266`; hai mục người dùng quyết đã ghi ở disposition (`handleStall` với khách walk-up đã huỷ; chữ SC4 — nay đã có Đính chính).

**Deferred (Step 9b):** không gap nào bị chuyển. WR-02 có UAT A-13.

---

_Verified: 2026-10-12T02:30:00Z_
_Verifier: Claude (gsd-verifier)_
