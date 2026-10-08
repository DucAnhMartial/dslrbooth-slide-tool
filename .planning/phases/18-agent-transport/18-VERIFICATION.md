---
phase: 18-agent-transport
verified: 2026-10-08T05:00:00Z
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
  - dslrbooth-agent/test/command-retry-until-ready.test.ts
  - mirror-request/src/agent/agentConfigContract.ts
  - mirror-request/src/agent/agentServer.ts
  - mirror-request/src/app.ts
  - mirror-request/src/index.ts
  - mirror-request/src/ingestion/dbPoller.ts
  - mirror-request/src/ops/healthRoute.ts
  - mirror-request/src/queue/queueService.ts
  - mirror-request/test/agent-send-command-failure.test.ts
  - mirror-request/test/health-ingestion.test.ts
  - mirror-request/test/queue-stale-session-end.test.ts
covered_digest: "v2:sha256:499e4eb9d726ad75c63ee9ce43d88239d8b2e02810748996d6716cd034698886"
behavior_unverified: 2
overrides_applied: 0
re_verification:
  previous_status: gaps_found
  previous_score: 3/6
  gaps_closed:
    - "T6 / WR-01 — session_end hợp lệ của chính khách hiện tại, được outbox replay, đóng attempt (đóng bởi 18-07, 921e771)"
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

# Phase 18: Agent Transport & Observability — Báo cáo xác minh (lần 2, sau gap closure)

**Phase Goal:** Đường Agent -> server không làm mất hay áp dụng sai một event nào qua restart và replay, không chở những event không ai dùng, không mở cửa cho cả LAN, và khi ingestion chết thì `/health` nói ra.
**Verified:** 2026-10-08T05:00:00Z
**Status:** human_needed
**Re-verification:** Có — sau gap closure 18-07, 18-08, 18-09. Gap duy nhất của lần trước (T6 / WR-01) đã đóng; không có regression.

## Kết luận một đoạn

Gap duy nhất của lần xác minh trước đã đóng, và tôi tự chứng minh được cả hai nửa của nó chứ không dựa vào SUMMARY. Nửa "cùng khách được áp dụng" do Test 12 giữ (đỏ khi bỏ mốc). Nửa "khách khác vẫn bị bỏ", tức M1, do Test 13/14/16 giữ, và `MUT-WR01-D` (thêm `&& openedAt === undefined` vào điều kiện bỏ) đỏ đúng ở khẳng định HÀNH VI của Test 13 trong khi Test 12 vẫn xanh. Tôi chạy lại mutation đó: `Tests 3 failed | 19 passed (22)`, ba ca đỏ là Test 13, 14, 16, Test 12 xanh. Không còn gap, không còn FAILED. Status là `human_needed` chứ không phải `passed` vì SC3 và SC4 vẫn chỉ chứng minh được phần mã trên host này (UAT A-10, A-12), cộng ba giả định giữ nguyên là non-claim và hai dòng UAT mới/được chú thích (A-9, A-13).

## Goal Achievement

### Observable Truths

Nguồn: năm Success Criteria của ROADMAP (hợp đồng, không thu hẹp) cộng T6 dẫn xuất từ câu mở của Goal.

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| T1 | SC1: hai lifetime Agent cùng ms sinh `event_id` khác nhau (AGT-06); event mà handler ném lỗi không được `event_ack` và vẫn replay được (AGT-07) | ✓ VERIFIED | Không đổi từ lần trước; `git diff 90ea9e2..HEAD` chỉ thêm 18-07/08 vào `queueService.ts`, `agentServer.ts`, `commands.ts`; phần `agent.ts` event_id và `agent-event-replay.test.ts` không bị chạm. Suite đầy đủ xanh. Hạn chế: `randomUUID` dưới `pkg` node18 vẫn `[ASSUMED]` -> A-11(a). |
| T2 | SC2: (a) `session_start` cục bộ cùng ms vẫn huỷ vòng retry (AGT-08); (b) `session_end` replay cũ hơn mốc không mở grace cho khách mới (AGT-09); (c) `sendCommand` lỗi ghi -> requeue không tiêu retry (AGT-10) | ✓ VERIFIED | (a) `commands.ts` vẫn chụp generation trước `closeDisplay()`; WR-04 thêm một lần kiểm sau `sleep` (xem dưới). (b) Clamp nay có mốc đúng (T6). (c) `agentServer.ts` `ws.send(payload, cb)` -> `onWriteFailed`; WR-03 bọc `try/catch` (xem dưới). |
| T3 | SC3: bốn loại trigger không dùng không sinh dòng outbox/`agent_event_replay` trong lượt chụp thật (AGT-11) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Không đổi. Mã + đơn vị mạnh (bộ lọc fail-open, drift gate size-6, 4 ca đỏ khi phá). "Lượt chụp thật" không chạy được -> A-10. |
| T4 | SC4: từ máy LAN khác `curl` trigger bị từ chối kết nối, dslrBooth cục bộ vẫn gọi được (AGT-12) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Không đổi. `triggers/server.ts` bind `127.0.0.1`; `trigger-bind.test.ts` chứng minh BIND, không chứng minh TOPOLOGY -> A-12. **Chữ của SC4 sai:** `grep -rniE "whitelist\|allowlist\|remoteAddress\|req\.ip" dslrbooth-agent/src` -> rc=1 (tôi chạy lại), Agent không có allow-list IP nên mệnh đề "`/display` giữ allow-list" mô tả thứ không tồn tại. Ý định (trigger không với tới từ LAN) là thứ được kiểm; chữ cần sửa ở ROADMAP, cố ý không sửa ở đây. |
| T5 | SC5: `/health` có lần poll thành công gần nhất và cảnh báo khi quá X chu kỳ; ngoài giờ cursor đứng yên nhưng poll thành công -> không báo (OBS-04) | ✓ VERIFIED | Không đổi (`dbPoller.ts`, `healthRoute.ts`, `index.ts`, `app.ts` chỉ chịu diff của chính phase, 18-07..09 không chạm). X=10 chu kỳ vẫn `[ASSUMED]`. |
| T6 | Goal (câu mở): `session_end` hợp lệ của chính khách hiện tại, được outbox replay, vẫn đóng attempt; và `session_end` cũ của khách KHÁC vẫn không đóng attempt đang mở | ✓ VERIFIED | Xem mục "Đóng gap WR-01" ngay dưới. |

**Score:** 4/6 truths verified (T1, T2, T5, T6); 2 present-but-behavior-unverified (T3, T4); 0 FAILED. Không truth nào là `coincidental-reliance`.

### Đóng gap WR-01 (T6) — kiểm chứng độc lập

**Mã.** `queueService.ts:201` khai `attemptOpenedBoothAt: number | undefined`. Nhánh `session_start` (`:1157-1186`) đọc `attemptNo` trước và sau `sessionAckedFromEvent`, chỉ đóng dấu mốc khi `attemptNo` thật sự đổi; một `session_start` bị bỏ qua (job terminal, binding khác) không dời mốc; `session_start` không có timestamp thì XOÁ mốc. Nhánh `session_end` (`:1117-1131`) dùng `openedAt` nếu có, ngược lại `Date.parse(booth_state.updated_at)`; warn mang `ref=attempt_start|booth_updated_at`. Không dòng nào đọc `jobId` để quyết định bỏ hay giữ (đúng D-06). Tiền đề "chỉ có hai `openBoothAttempt()` và cả hai nằm trong `sessionAckedFromEvent`" tôi grep lại: `:572`, `:595`, không chỗ nào khác trong file.

**Chạy thật, không dựa SUMMARY** (mỗi lần `cmp` với bản gốc, `git status` sạch):

| Mutation tôi tự áp | Kết quả | Ý nghĩa |
|---|---|---|
| Baseline | `22 passed (22)` | |
| `MUT-WR01-D`: thêm `&& openedAt === undefined` vào điều kiện bỏ (ảnh gương của bản sửa) | `3 failed \| 19 passed`: Test 13 đỏ ở `expected { attemptOpen: false } to deeply equal { attemptOpen: true }`, cùng Test 14, 16; **Test 12 XANH** | Bản sửa "chỉ làm một nửa" bị bắt ở chiều M1, và hai tính chất được đo độc lập bởi hai ca khác nhau |
| Bỏ mốc (`openedAt = undefined`, quay về bug cũ) | `4 failed`: Test 12, 13, 14, 17 | Test 12 đỏ -> gap thật sự được test giữ. Test 13 đỏ ở đây là do token `ref=attempt_start`; hành vi vẫn đúng, đúng như MEASUREMENTS đã tách |

Test 12 chạy trên `LocalStore` thật và `AgentServer` thật qua WebSocket thật (không mock store), `session_start` rồi `session_end` đều cũ 2 phút, khẳng định `{ attemptOpen: false, attemptNo: 1 }` và không có warn "dropped as stale replay". Test 13 là ca khách khác với `jobId: 'PREVIOUS-GUEST'` và timestamp cũ hơn `session_start` 120 s, khẳng định `attemptOpen` còn `true`.

**Các cạnh tôi nghĩ tới thêm và không thấy lỗ.** (i) Retake: attempt 2 mở dời mốc sang `session_start` thứ hai; bản sao cũ của `session_end` attempt 1 cũ hơn mốc nên bị bỏ (Test 14). (ii) Khách A kết thúc rồi B được dispatch nhưng chưa `session_start`: mốc vẫn là của A, một `session_end` cũ của A có thể lọt qua clamp, nhưng rơi vào guard `attemptNo === 0` trong `sessionEnded()` (`:446-460`), vốn có từ trước phase và là thứ đã chặn nó trước 18-07. (iii) Restart: mốc ở RAM mất, clamp quay về `updated_at`, tức hành vi cũ; replay cặp `start`+`end` sau restart đặt mốc lại từ chính `session_start` replay đầu tiên. (iv) Hai đồng hồ khác nhau chỉ gặp nhau ở đường fallback; đường chính so hai số đọc của CÙNG đồng hồ booth nên không phụ thuộc lệch đồng hồ — đúng như 18-07 khai.

### WR-03, WR-04, WR-05

| Finding | Kiểm chứng | Kết quả |
|---|---|---|
| WR-03 (`try/catch` quanh `onWriteFailed`) | `agentServer.ts` có `try { onWriteFailed?.(err) } catch → logger.error(...jobId...reason)`. Tôi gỡ try/catch: `agent-send-command-failure.test.ts` Test 12 đỏ **và** vitest báo `Errors 1 error` / `Uncaught Exception`, `rc=1` — đúng lỗi "summary vẫn nói passed mà rc 1" mà finding mô tả | ✓ `fixed`, mutation đỏ |
| WR-04 (kiểm generation sau `sleep`) | `commands.ts` có một `if (localSessionStartedSince()) return abortForLocalSession()` ngay sau `await sleep(...)`. Tôi gỡ dòng đó: `command-retry-until-ready.test.ts` "aborts when a walk-up guest starts locally during the wait" đỏ, `1 failed \| 8 passed` | ✓ `fixed`, mutation đỏ. Thay đổi khẳng định duy nhất `startSession` 2 -> 1 ở `:84` đúng nghĩa: cuộc gọi thừa trong cửa sổ chờ biến mất |
| WR-05 (store của `health-ingestion.test.ts`) | `build()` nay dùng `new QueueService(store)` trên cùng store `mkdtemp`; comment trong file nêu đúng tiền đề đã đính chính | ✓ `fixed`. **Tôi không mang forward tuyên bố "mở DB production"**. Bất biến production sau cả lượt chạy suite của tôi: `.sqlite` 196608 B, `-wal` 0 B, `data/backups/` 23 file (đếm đệ quy), `git status` chỉ còn hai mục `.planning/` đã có từ đầu |
| WR-02 | `deferred`, A-13 có trong `UAT-PENDING-v1.1.md`. Không chấm gap: cửa sổ chưa bao giờ đo, `agentServer.ts` tự khai ca nửa mở thuộc watchdog heartbeat | giữ làm human item |

### Truth `backstop` và `flagged_assumptions` (honest-verifier)

Sáu truth `verification: backstop` đều có bằng chứng tường minh từ lần trước (mutation đỏ), không phải đọc, và 18-07..09 không chạm các test ấy ngoài thay đổi `startSession` 2 -> 1 đã nêu. Ba `flagged_assumptions` giữ là non-claim, không chấm gap, không chấm pass: AGT-06 UUID dưới `pkg` (A-11a), AGT-09 dung sai 5000 ms (A-9), OBS-04 X=10. Lưu ý trung thực về AGT-09: 18-07 làm dung sai này BỚT load-bearing (đường chính không dùng nó để so hai đồng hồ), không giải quyết nó.

### Required Artifacts

| Artifact | Expected | Status | Details |
|---|---|---|---|
| `mirror-request/src/queue/queueService.ts` | clamp AGT-09 có mốc `attemptOpenedBoothAt`, `onCommandWriteFailed` | ✓ VERIFIED | Hết HOLLOW của lần trước; wired, có test hành vi trên store + transport thật |
| `mirror-request/src/agent/agentServer.ts` | `sendCommand(payload, onWriteFailed?)` có try/catch | ✓ VERIFIED | |
| `dslrbooth-agent/src/commands.ts` | snapshot generation + recheck sau sleep | ✓ VERIFIED | |
| `mirror-request/test/queue-stale-session-end.test.ts` | Test 12-17 | ✓ VERIFIED | 22 ca, mutation đỏ-khôi phục tôi tự chạy |
| `mirror-request/test/health-ingestion.test.ts` | một store cho `createApp` và `QueueService` | ✓ VERIFIED | |
| Các artifact còn lại của lần trước | | ✓ VERIFIED | Không đổi |

### Key Link Verification

| From | To | Via | Status |
|---|---|---|---|
| `AgentServer` event frame | `QueueService.onAgentEvent` | `meta.timestamp` | WIRED (Test 12/13 đi qua WebSocket thật) |
| `session_start` branch | `session_end` branch | `attemptOpenedBoothAt` | WIRED |
| `createQueueService` | `agentServer.sendCommand` | `(err) => qs.onCommandWriteFailed(...)` | WIRED (`:1830-1834`, có source gate) |
| `agentServer.sendCommand` callback | `logger.error` | try/catch | WIRED |
| Các link còn lại | | | Không đổi |

### Data-Flow Trace (Level 4)

| Artifact | Dữ liệu | Nguồn | Dữ liệu thật | Status |
|---|---|---|---|---|
| clamp AGT-09 | `attemptOpenedBoothAt` | timestamp booth của `session_start` đã mở attempt | Có (Test 12 đi qua đường thật) | ✓ FLOWING |
| `/health.ingestion` | `lastSuccessAt` | `DBPoller.doPoll()` | Có | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|---|---|---|---|
| Server suite | `npm --prefix mirror-request test -- --run` (một lần) | 116 file / 1367 test xanh, rc 0, không `Errors` | ✓ PASS |
| Agent suite | `npm --prefix dslrbooth-agent test -- --run` (một lần) | 23 file / 310 test xanh, rc 0 | ✓ PASS |
| Typecheck | `npm --prefix <repo> run typecheck` | rc 0 cả hai (chỉ phủ `src/**`) | ✓ PASS |
| `MUT-WR01-D` | `sed` -> `queue-stale-session-end.test.ts` | Test 13/14/16 đỏ, Test 12 xanh | ✓ PASS (mutation bị bắt) |
| Bỏ mốc | `sed` -> cùng file | Test 12/13/14/17 đỏ | ✓ PASS |
| Gỡ try/catch WR-03 | `sed` -> `agent-send-command-failure.test.ts` | Test 12 đỏ, `Uncaught Exception`, rc 1 | ✓ PASS |
| Gỡ recheck WR-04 | `sed` -> `command-retry-until-ready.test.ts` | 1 ca đỏ | ✓ PASS |
| Khôi phục | `cmp` với bản sao | giống hệt; `git status` chỉ `.planning/state.json`, `.planning/milestone.lock` | ✓ |
| Bất biến production | `ls -l data/`, `find data/backups -type f` | `.sqlite` 196608 B, `-wal` 0, 23 file | ✓ không đổi |

### Probe Execution

Phase không khai báo probe `scripts/*/tests/probe-*.sh` -> Step 7c: SKIPPED. (Cặp probe `net.connect` của 18-06 là test vitest, đã chạy trong suite.)

### Requirements Coverage

| Requirement | Source Plan | Status | Evidence |
|---|---|---|---|
| AGT-06 | 18-05 | ✓ SATISFIED (mã); `pkg` chờ A-11(a) | T1 |
| AGT-07 | 18-02 (verify-only) | ✓ SATISFIED | T1 |
| AGT-08 | 18-05, 18-08 | ✓ SATISFIED; WR-04 đã đóng cửa sổ nhỏ còn hở | T2(a) |
| AGT-09 | 18-02, 18-07 | ✓ SATISFIED — đóng M1 và không còn mở lỗ mới | T2(b), T6 |
| AGT-10 | 18-03, 18-08 | ✓ SATISFIED (WR-03 đóng; WR-02 hoãn, A-13) | T2(c) |
| AGT-11 | 18-04 | ✓ SATISFIED (mã); "lượt chụp thật" chờ A-10 | T3 |
| AGT-12 | 18-06 | ✓ SATISFIED (bind); topology chờ A-12 | T4 |
| OBS-04 | 18-01 | ✓ SATISFIED | T5 |

Không REQ mồ côi. **Sổ sách lệch, không phải gap:** `REQUIREMENTS.md` hiện tick `[x]` AGT-08/09/10 và OBS-04 nhưng còn `[ ]` AGT-06/07/11/12; dòng AGT-07 còn ghi "bản sửa đã có trong working tree, cần commit" trong khi commit `37efbab` đã là tổ tiên của HEAD (tôi xác nhận lần trước), và bảng Traceability (`:266`) còn `Pending`. Quy ước "mã xong, UAT chờ" nhất quán với AGT-06/11/12. Riêng AGT-07 là mã đã xong và đã được mutation chứng minh nên tick `[ ]` chỉ là chữ cũ; nên chỉnh khi đóng phase.

### Anti-Patterns Found

Quét diff `90ea9e2..HEAD` trên `src/` và `test/` của cả hai repo: không `TBD`/`FIXME`/`XXX`/`TODO`/`HACK` nào được thêm. Không stub.

| File | Line | Pattern | Severity | Impact |
|---|---|---|---|---|
| `mirror-request/src/queue/queueService.ts` | 1826-1828 | Comment trong `createQueueService()` còn nói "it takes no store, so new QueueService() inside it opens the production DB" — **tiền đề này sai** (`vitest.config.ts:16` ghim `LOCAL_STORE_PATH` cho mọi test; đã đo ba lần). 18-09 ghi nhận và không được phép sửa `src/` | ℹ️ Info (lỗi tài liệu trong source, không phải hành vi) | Có thể khiến người sau tin lại WR-05 cũ. Nên sửa một dòng comment ở lần chạm tiếp theo. Thân của nó đúng ở chỗ khác: factory không gọi được trong test an toàn vì lý do cô lập, và source gate riêng vẫn hợp lệ |
| `dslrbooth-agent/README.md` | 129 | còn ghi bind `0.0.0.0:3001` (WR-06), `NFR-3.3` cũng cũ | ⚠️ Warning (tài liệu) | Người vận hành đọc sai tư thế bảo mật. Thuộc Phase 19 (DOC-02/DOC-04) |
| `dslrbooth-agent/src/agent.ts` | 206 | `lastEventAt` đóng dấu cả event bị lọc (IN-01) | ℹ️ Info | |
| `mirror-request/test/agent-event-types-contract.test.ts` | 64 | drift gate chỉ thấy `eventType === '<literal>'` (IN-02) | ℹ️ Info | |
| `dslrbooth-agent/src/liveConfig.ts` | 256 | `['']` qua validate (IN-03) | ℹ️ Info | vẫn fail-open an toàn |

Không có 🛑 Blocker.

### Human Verification Required

1. **A-9 — lệch đồng hồ booth/host.** Chỉ đếm warn `ref=booth_updated_at`; dòng `ref=attempt_start` là tuổi event cùng đồng hồ và phải loại khỏi phép đếm. Cần service sống sau QUE-06.
2. **A-10 — SC3 trên lượt chụp thật** (`behavior_unverified_items[0]`). Cần Agent bản mới + dslrBooth + máy ảnh + instance server rời.
3. **A-11 — `build:exe` và `crypto.randomUUID` dưới `pkg` node18**, hai lifetime Agent -> hai `event_id`, ca `start_session` + bấm start tại booth. `build:exe` cố ý chưa chạy.
4. **A-12 — SC4 topology.** URL trigger nguyên văn của dslrBooth (`127.0.0.1` hay `localhost`; rủi ro `::1` phía .NET vẫn `[ASSUMED]`), xác nhận không ai cần `/display` từ xa (nhánh A được chọn trước khi MEA-06 có kết quả), `curl` từ máy LAN khác -> từ chối kết nối.
5. **A-13 — cửa sổ WR-02.** Hoãn có chủ ý, cần đo trên service sống.

### Gaps Summary

Không còn gap. Gap WR-01 đóng bằng mã đúng hướng (mốc là chính `session_start` đã mở attempt, không bao giờ đọc `jobId`), cả hai nửa của tính chất đều có test hành vi trên store và transport thật, và mutation ảnh gương `MUT-WR01-D` bị bắt đúng chỗ. WR-03/WR-04 đóng và mỗi cái có mutation đỏ độc lập tôi tự chạy. WR-05 đã đính chính, tuyên bố sai về DB production không được mang tiếp. Phase chưa thể `passed` vì năm mục phải có chuyến booth hoặc service sống (A-9..A-13), đúng như phase đã tự khai trung thực từ đầu.

**Việc nên làm khi đóng phase (không chặn):** sửa chữ SC4 trong ROADMAP (bỏ mệnh đề allow-list không tồn tại); sửa comment sai trong `createQueueService()`; đồng bộ tick và dòng AGT-07 trong `REQUIREMENTS.md`; WR-06 giao Phase 19.

**Deferred (Step 9b):** không có gap nào bị chuyển. WR-06 là tài liệu và do Phase 19 nhận; WR-02 có UAT A-13.

---

_Verified: 2026-10-08T05:00:00Z_
_Verifier: Claude (gsd-verifier)_
