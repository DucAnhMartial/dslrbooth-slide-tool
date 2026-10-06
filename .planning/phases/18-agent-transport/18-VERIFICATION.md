---
phase: 18-agent-transport
verified: 2026-10-06T16:00:00Z
status: gaps_found
score: 3/6 must-haves verified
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
  - dslrbooth-agent/src/agent.ts
  - dslrbooth-agent/src/commands.ts
  - dslrbooth-agent/src/liveConfig.ts
  - dslrbooth-agent/src/triggers/server.ts
  - mirror-request/src/agent/agentConfigContract.ts
  - mirror-request/src/agent/agentServer.ts
  - mirror-request/src/app.ts
  - mirror-request/src/index.ts
  - mirror-request/src/ingestion/dbPoller.ts
  - mirror-request/src/ops/healthRoute.ts
  - mirror-request/src/queue/queueService.ts
covered_digest: "v2:sha256:00c4bbd74cfc25a051fed4ebc566e7cb368c21cfe4cecbb5baacb3072cb38bc5"
behavior_unverified: 2
overrides_applied: 0
gaps:
  - truth: "Đường Agent -> server không làm mất hay áp dụng sai một event nào qua restart và replay (câu mở của Goal), cụ thể: một session_end HỢP LỆ của chính khách hiện tại, được outbox gửi lại sau một lần mất kết nối/restart, vẫn phải đóng attempt của khách đó"
    status: failed
    reason: "Phép kẹp AGT-09 so timestamp của session_end với booth_state.updated_at, nhưng updated_at bị đẩy lên 'bây giờ' bởi chính session_start replay của CÙNG khách (sessionAcked -> setBoothCurrentJob, queueService.ts:598). session_end đi liền sau mang timestamp gốc cũ hơn dung sai 5000 ms nên bị bỏ như 'stale replay'. ĐÃ TÁI HIỆN bằng một test tạm do verifier viết (đã xoá): session_start + session_end cùng cũ 10 phút -> sau session_end vẫn attemptOpen=true. Không test nào của phase phủ ca này (Test 11 của queue-stale-session-end chỉ ghim ai ghi updated_at). Đây là lỗ do chính phase tự mở khi đóng M1."
    artifacts:
      - path: "mirror-request/src/queue/queueService.ts"
        issue: "khối kẹp session_end (~1047-1086) dùng booth_state.updated_at làm mốc tham chiếu, mốc này dịch chuyển khi một session_start replay được xử lý (:598)"
      - path: "mirror-request/test/queue-stale-session-end.test.ts"
        issue: "không có ca replay session_start + session_end cũ của CÙNG khách"
    missing:
      - "Đổi mốc tham chiếu: so với timestamp booth của session_start đã mở attempt hiện tại (hoặc bỏ qua kẹp khi jobId của event == job đang bind và attempt đang mở), thay vì booth_state.updated_at"
      - "Thêm test: replay session_start rồi session_end với timestamp cũ 2 phút, khẳng định session_end ĐƯỢC áp dụng (attemptOpen=false), và giữ nguyên Test 1 (khách A replay sau khi B đã mở attempt) vẫn đỏ-khi-phá"
      - "Ghi dung sai 5000 ms vẫn [ASSUMED] tới khi UAT A-9 đo được lệch đồng hồ"
behavior_unverified_items:
  - truth: "ROADMAP SC3 — trong một lượt chụp thật, countdown/countdown_start/file_download/sharing_screen không sinh dòng nào trong event-outbox.jsonl và agent_event_replay, sáu loại server xử lý vẫn tới đủ"
    test: "UAT A-10 (UAT-PENDING-v1.1.md): đo baseline wc -l event-outbox.jsonl + SELECT COUNT(*) FROM agent_event_replay trên một instance server RỜI, chụp một lượt thật, đo lại"
    expected: "Độ tăng đúng bằng số event thuộc sáu loại; không có dòng countdown*/file_download/sharing_screen"
    why_human: "Cần Agent bản mới cài trên booth + dslrBooth + máy ảnh. Phần mã/đơn vị đã có bằng chứng (4 ca đỏ khi phá bộ lọc, drift gate size-6), nhưng 'lượt chụp thật' thì không chạy được trên host này."
  - truth: "ROADMAP SC4 — từ một máy khác trong LAN, curl tới trigger bị từ chối kết nối trong khi dslrBooth cục bộ vẫn gọi được"
    test: "UAT A-12: (a) đọc URL trigger nguyên văn ở dslrBooth Settings > General > Triggers (127.0.0.1 hay localhost); (b) xác nhận không ai cần /display từ xa; (c) curl từ máy LAN khác -> ECONNREFUSED; (d) chụp thật cục bộ vẫn sinh event"
    expected: "Kết nối bị từ chối (không phải 403/200); trigger cục bộ và /display cục bộ vẫn chạy"
    why_human: "Test trigger-bind.test.ts chỉ chứng minh BIND (127.0.0.1, có đối chứng 0.0.0.0, đỏ khi phá), không chứng minh TOPOLOGY. Rủi ro localhost->::1 phía .NET vẫn [ASSUMED]; nếu URL là 'localhost' thì trigger có thể mất hẳn giữa sự kiện."
human_verification:
  - test: "A-9 — đo lệch đồng hồ booth/host bằng timestamp heartbeat; đếm warn 'session_end dropped as stale replay ... delta_ms='"
    expected: "Lệch nhỏ hơn AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS (5000 ms, [ASSUMED])"
    why_human: "Cần service sống (sau QUE-06) và Agent nối vào. Dung sai chưa bao giờ được đo."
  - test: "A-10 — xem behavior_unverified_items[0]"
    expected: "Xem trên"
    why_human: "Cần booth thật"
  - test: "A-11 — (a) npm --prefix dslrbooth-agent run build:exe và xác nhận crypto.randomUUID có mặt trong target pkg node18-win-x64; (b) cài lại Agent; (c) hai lifetime Agent -> hai event_id khác nhau, cả hai nằm trong agent_event_replay của instance server rời; start_session khi booth không ở màn start rồi bấm start tại booth -> ack 'a local session started while waiting for the start screen'"
    expected: "Build được .exe; hai event_id khác nhau không đụng PRIMARY KEY; vòng retry huỷ đúng"
    why_human: "build:exe cố ý không chạy trên host này; [ASSUMED] RESEARCH A3 vẫn mở"
  - test: "A-12 — xem behavior_unverified_items[1]"
    expected: "Xem trên"
    why_human: "Cần booth thật + một máy thứ hai cùng LAN"
---

# Phase 18: Agent Transport & Observability — Báo cáo xác minh

**Phase Goal:** Đường Agent -> server không làm mất hay áp dụng sai một event nào qua restart và replay, không chở những event không ai dùng, không mở cửa cho cả LAN, và khi ingestion chết thì `/health` nói ra.
**Verified:** 2026-10-06T16:00:00Z
**Status:** gaps_found
**Re-verification:** Không — xác minh lần đầu

## Kết luận một đoạn

Sáu plan đã làm đúng những gì chúng nói về mã: tôi tự đọc từng đoạn mã, tự chạy lại cả hai suite (server 116 file / 1360 test, Agent 23 file / 310 test, cả hai `typecheck` rc 0), và tự phá bảy hành vi (AGT-06, 07, 08, 09, 10, 11, 12, OBS-04) bằng `sed` rồi `git checkout --` — **mọi lần test đỏ**, không test nào là trang trí. Nhưng có **một lỗ thật, tái hiện được, nằm đúng trong câu mở của Goal** ("không làm mất ... một event nào qua restart và replay"): phép kẹp AGT-09 — chính thứ phase này thêm vào — bỏ nhầm `session_end` hợp lệ của khách hiện tại khi outbox gửi lại (WR-01 của code review). Tôi đã tự tái hiện nó. Vì vậy status là `gaps_found`, không phải `passed` và cũng không chỉ là `human_needed`. Ngoài ra SC3 và SC4 chỉ chứng minh được một nửa trên host này (nửa còn lại là chuyến booth, đúng như phase đã tự khai).

## Goal Achievement

### Observable Truths

Nguồn: năm Success Criteria của ROADMAP (hợp đồng, không thu hẹp) cộng một truth dẫn xuất từ câu mở của Goal (T6) vì tôi đã quan sát thấy nó bị vi phạm.

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| T1 | SC1: hai lifetime Agent cùng millisecond sinh `event_id` khác nhau (AGT-06); event mà handler ném lỗi không được `event_ack` và vẫn replay được (AGT-07) | ✓ VERIFIED | `dslrbooth-agent/src/agent.ts:251` `event_id: randomUUID()` (import `crypto:12`), không còn `${timestamp}-${n}`. Phá thành `` `${timestamp}-1` `` -> `agent-event-id.test.ts` 3/6 đỏ. AGT-07: `37efbab` là tổ tiên của HEAD; `agentServer.ts`, `localStore.ts`, `agent-event-replay.test.ts` sạch trong `git status`; hai test có mặt (`agent-event-replay.test.ts:82` đúng tên, `:97` là `does not ack when replay marker persistence fails after application` — mở rộng của tên ROADMAP, khớp theo tiền tố). Tôi chèn `markAgentEventSeen` trước `eventHandler` -> 2/4 đỏ. Hạn chế: `randomUUID` dưới target `pkg` node18 vẫn `[ASSUMED]` -> A-11(a). |
| T2 | SC2: ba lỗ thứ tự/replay đóng lại — (a) `session_start` cục bộ cùng ms vẫn huỷ vòng retry (AGT-08); (b) `session_end` replay cũ hơn `updated_at` tới khi khách mới đã mở attempt 1 không mở grace (AGT-09); (c) `sendCommand` lỗi ghi -> `dispatchJob` requeue không tiêu retry (AGT-10) | ✓ VERIFIED (theo đúng chữ của SC; xem T6 cho mặt trái của (b)) | (a) `commands.ts:83-87` chụp `getLocalSessionGeneration()` TRƯỚC `await closeDisplay()`; không còn `localStartAt`. `localSessionStartedSince` -> `false` => `agent-local-session.test.ts` 2/3 đỏ. (b) `queueService.ts:1047-1086` kẹp chỉ `session_end`, chỉ đọc store khi `timestamp` hữu hạn; `eventAt + TOL < boothAt` -> `false` => `queue-stale-session-end.test.ts` 3/16 đỏ. (c) `agentServer.ts:275-284` `ws.send(payload, cb)` gọi `onWriteFailed`; `queueService.ts:1318-1332` `onCommandWriteFailed` có `clearBusyTimer()` + guard + `requeueNoRetry`; bỏ gọi `onWriteFailed` => `agent-send-command-failure.test.ts` 3/15 đỏ. |
| T3 | SC3: trong một lượt chụp thật bốn loại trigger không dùng không sinh dòng outbox/`agent_event_replay`, sáu loại xử lý vẫn tới đủ (AGT-11) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Server: `agentConfigContract.ts:92-113,206` `SERVER_HANDLED_EVENT_TYPES` (6 loại) đẩy qua `config` dưới `forwardedEventTypes`, không nằm trong `SAFE_AGENT_CONFIG_FIELDS` nên polluted row không ghi đè được. Agent: `agent.ts:223-224` lọc sau bookkeeping (session_end vẫn reset display), trước outbox; `liveConfig.ts` fail-open (rỗng/không phải mảng/non-string bị từ chối, frame xấu sau frame tốt giữ danh sách tốt). Bỏ bộ lọc -> `agent-event-filter.test.ts` 4/10 đỏ. Drift gate size-6 có. Chưa có "lượt chụp thật" -> A-10. |
| T4 | SC4: từ máy LAN khác `curl` trigger bị từ chối kết nối, dslrBooth cục bộ vẫn gọi được (AGT-12) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | `triggers/server.ts:101` `app.listen(config.port, '127.0.0.1', ...)`; `server.on('error')` đăng ký cùng khối đồng bộ. Đổi thành `'0.0.0.0'` -> `trigger-bind.test.ts` 1/5 đỏ (đỏ vì kết nối được, theo MEASUREMENTS). Bind được chứng minh, topology thì không -> A-12. **Mệnh đề "`/display` giữ allow-list" của SC4 là SAI**: `grep -rniE "whitelist|allowlist|remoteAddress|req\.ip" dslrbooth-agent/src` -> rc=1, không dòng nào; Agent không có allow-list IP. Ý định của tiêu chí (trigger không với tới được từ LAN) là thứ được kiểm; chữ sai nên được sửa ở ROADMAP (phase đã cố ý không sửa). |
| T5 | SC5: `/health` có lần poll thành công gần nhất và cảnh báo khi quá X chu kỳ; chặn MySQL -> `degraded` một warning; ngoài giờ cursor đứng yên nhưng poll vẫn thành công -> không báo (OBS-04) | ✓ VERIFIED | `dbPoller.ts:42,141-144,172,201,208` `lastSuccessAt` riêng, đóng dấu tại đúng hai điểm trong `doPoll()` (nhánh 0 dòng và cuối try), không bao giờ từ `db_poll_cursor.updated_at`; `getStatus()` trả đúng 4 scalar, không `err.message`/dbConfig. `healthRoute.ts:353-380` push warning TRÊN khối `return` (nên `status` đổi đúng). `index.ts:32-52` dựng poller TRƯỚC `createApp`, `app.ts:30` `poller` là trường bắt buộc. Phá stamp của nhánh 0 dòng -> `db-poller-status.test.ts` 4/9 đỏ. Hằng X = 10 chu kỳ là `[ASSUMED]` (khai tường minh trong plan). |
| T6 | Goal (câu mở): một event replay HỢP LỆ không bị bỏ nhầm; cụ thể `session_end` của chính khách hiện tại, được outbox gửi lại sau restart, vẫn đóng attempt | ✗ FAILED | **Tái hiện bởi verifier**: test tạm (đã xoá, `git status` sạch) tạo job, `setBoothBusy`, gửi `session_start` rồi `session_end` đều với timestamp cũ 10 phút (booth_state.updated_at đọc lại = "bây giờ" sau session_start). Kết quả: `after end {"attemptOpen":true,"attemptNo":1}`, mong đợi `attemptOpen:false`. `session_end` bị warn "dropped as stale replay". Hậu quả: attempt không đóng, busy timer hết hạn, khách bị tính một retry. Đây là đường replay mà outbox sinh ra để phục vụ, không phải biên hiếm. |

**Score:** 3/6 truths verified (T1, T2, T5), 2 present-but-behavior-unverified (T3, T4), 1 FAILED (T6).

### Truth `backstop` và `flagged_assumptions` (honest-verifier)

Sáu truth `verification: backstop` (AGT-07 ×2, AGT-10 ×2, AGT-08 ×2) đều có bằng chứng tường minh, không phải đọc: AGT-07 (phá thứ tự -> 2/4 đỏ), AGT-10 (phá callback -> 3/15 đỏ), AGT-08 (phá generation -> 2/3 đỏ), cùng các test đã chạy xanh trong suite đầy đủ. Không truth nào phải abstain `insufficient_spec`. Một ngoại lệ cần nói rõ: backstop "AGT-10 / idempotency" nói lần gọi thứ hai cho cùng jobId là no-op; nó đúng cho lần gọi lặp lại, nhưng guard nhận diện *job* chứ không phải *lần dispatch* (WR-02) nên không đúng khi job được re-dispatch giữa hai lần.

Ba `flagged_assumptions` (AGT-06 UUID dưới `pkg`, AGT-09 dung sai 5000 ms, OBS-04 X=10 chu kỳ) được giữ là non-claim, **không** chấm gap, **không** chấm pass; mỗi cái có dòng UAT (A-11a, A-9) hoặc đã khai là `[ASSUMED]`.

### Required Artifacts

| Artifact | Expected | Status | Details |
|---|---|---|---|
| `mirror-request/src/ingestion/dbPoller.ts` | `lastSuccessAt`, `getStatus()` | ✓ VERIFIED | tồn tại, đủ nội dung, nối vào `index.ts`/`app.ts`/`healthRoute.ts`, dữ liệu thật (stamp trong `doPoll`) |
| `mirror-request/src/ops/healthRoute.ts` | cảnh báo ingestion trên khối `return` | ✓ VERIFIED | `:353-380` |
| `mirror-request/src/queue/queueService.ts` | clamp AGT-09, `onCommandWriteFailed` | ⚠️ HOLLOW một phần | wired, có test, nhưng mốc `updated_at` sai cho replay cùng khách (T6) |
| `mirror-request/src/agent/agentServer.ts` | `sendCommand(payload, onWriteFailed?)`, `meta.timestamp`, hasSeen/try/mark/ack | ✓ VERIFIED | `:185-206`, `:275-284` |
| `mirror-request/src/agent/agentConfigContract.ts` | danh sách 6 loại + trường derived | ✓ VERIFIED | `:92-113,206` |
| `dslrbooth-agent/src/agent.ts` | UUID, bộ đếm thế hệ, bộ lọc | ✓ VERIFIED | `:113,172,208-251` |
| `dslrbooth-agent/src/commands.ts` | snapshot generation trước `closeDisplay()` | ✓ VERIFIED | `:83-122` |
| `dslrbooth-agent/src/liveConfig.ts` | `assignDerived` fail-open, `never` default | ✓ VERIFIED | `:240-260` |
| `dslrbooth-agent/src/triggers/server.ts` | bind `127.0.0.1` | ✓ VERIFIED | `:101` |
| Test mới (15 file) + `18-0N-MEASUREMENTS.md` | mutation đỏ-khôi phục-`cmp` | ✓ VERIFIED | tôi chạy lại 8 mutation độc lập, tất cả đỏ, khôi phục sạch |

### Key Link Verification

| From | To | Via | Status | Details |
|---|---|---|---|---|
| `createQueueService` | `agentServer.sendCommand` | `bindSendCommand(... (err) => qs.onCommandWriteFailed(...))` | WIRED | `queueService.ts:1758-1761`; không test nào gọi được factory (mở DB production) nên có source gate riêng |
| `agentServer` event frame | `QueueService.onAgentEvent` | `meta.timestamp` (số hữu hạn) | WIRED | `agentServer.ts:195`, `queueService.ts:1049` |
| `index.ts` poller | `/health` | `createApp({... poller})` -> `createHealthRouter({ ingestion })` | WIRED | `app.ts:63,240` |
| server `config` frame | Agent bộ lọc | `forwardedEventTypes` -> `liveConfig` -> `live.getForwardedEventTypes()` | WIRED | Agent cũ không có danh sách -> `null` -> gửi tất cả (tương thích ngược) |
| trigger `onEvent` | bộ đếm `localSessionGeneration` | tăng đồng bộ trước bộ lọc | WIRED | `agent.ts:210` |

### Data-Flow Trace (Level 4)

| Artifact | Dữ liệu | Nguồn | Dữ liệu thật | Status |
|---|---|---|---|---|
| `/health.ingestion` | `lastSuccessAt`, `consecutiveFailures` | `DBPoller.doPoll()` | Có (stamp bên trong chu kỳ hoàn tất; chu kỳ lỗi chỉ tăng bộ đếm) | ✓ FLOWING |
| Agent bộ lọc | `forwardedEventTypes` | hằng server qua `config_request` | Có | ✓ FLOWING |
| clamp AGT-09 | `booth_state.updated_at` | `setBoothCurrentJob` | Dữ liệu thật nhưng **sai mốc** cho replay cùng khách | ⚠️ xem T6 |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|---|---|---|---|
| Server suite | `npm --prefix mirror-request test -- --run` | 116 file / 1360 test xanh | ✓ PASS |
| Agent suite | `npm --prefix dslrbooth-agent test -- --run` | 23 file / 310 test xanh | ✓ PASS |
| Typecheck | `npm --prefix <repo> run typecheck` | rc 0 cả hai | ✓ PASS |
| 8 mutation (AGT-06/07/08/09/10/11/12, OBS-04) | `sed` -> test đơn -> `git checkout --` | đỏ 3,2,2,3,3,4,1,4 ca; khôi phục `cmp` sạch | ✓ PASS |
| Replay cùng khách (T6) | test tạm session_start+session_end cũ 10 phút | `attemptOpen:true` (mong đợi `false`) | ✗ FAIL |
| Bất biến production | `ls -l data/`, `find data/backups -type f` | `.sqlite` 196608 B, `-wal` 0 B, 23 file backup | ✓ không đổi |

Ghi chú: chạy suite đầy đủ mở DB production (các test cũ + WR-05); `.sqlite`/`-wal` giữ nguyên byte sau lượt chạy của tôi. `-shm` có thay đổi mtime, đã biết.

### Probe Execution

Phase không khai báo probe `scripts/*/tests/probe-*.sh` -> Step 7c: SKIPPED. (Cặp probe `net.connect` của 18-06 là test vitest trong `trigger-bind.test.ts`, đã chạy trong suite.)

### Requirements Coverage

Mọi ID trong frontmatter PLAN đều có mặt ở REQUIREMENTS.md; không REQ nào mồ côi.

| Requirement | Source Plan | Mô tả | Status | Evidence |
|---|---|---|---|---|
| AGT-06 | 18-05 | `event_id` duy nhất qua restart | ✓ SATISFIED (mã); build `pkg` chờ A-11(a) | T1 |
| AGT-07 | 18-02 (verify-only) | ack sau khi áp dụng | ✓ SATISFIED | T1 |
| AGT-08 | 18-05 (nửa Agent — đính chính D-01 đúng, `localStartAt` chỉ từng ở `commands.ts`) | session_start cục bộ cùng ms huỷ retry | ✓ SATISFIED (mã); WR-04 còn hở một cửa sổ nhỏ | T2(a) |
| AGT-09 | 18-02 | replay cũ không tác động khách đang chụp | ✗ PARTIAL — đóng M1 nhưng mở lỗ mới (T6) | T2(b), T6 |
| AGT-10 | 18-03 | `sendCommand` báo thất bại thật | ✓ SATISFIED (WR-02/WR-03 là hardening mở) | T2(c) |
| AGT-11 | 18-04 | chỉ gửi loại trigger server xử lý, server đẩy xuống | ✓ SATISFIED (mã); "lượt chụp thật" chờ A-10 | T3 |
| AGT-12 | 18-06 | trigger chỉ loopback | ✓ SATISFIED (bind); topology chờ A-12 | T4 |
| OBS-04 | 18-01 | `/health` biết ingestion chết | ✓ SATISFIED | T5 |

Ghi chú sổ sách: `REQUIREMENTS.md` tick `[x]` cả 8 REQ nhưng bảng Traceability (dòng 266) còn `Pending`, và `ROADMAP.md` còn `[ ] Phase 18` / `6/6 | Not started` — nhất quán với việc phase chưa được đóng chính thức. Việc tick `[x]` AGT-09 là sớm khi T6 còn mở; tick AGT-11/AGT-12 là sớm so với A-10/A-12 (cùng quy ước "mã xong, UAT chờ" như CMS-08 của Phase 17).

### Anti-Patterns Found

Quét diff `90ea9e2..HEAD` trên `src/` và `test/` của cả hai repo: không có `TBD`/`FIXME`/`XXX`/`TODO`/`HACK` nào được thêm. Không stub, không `return null` rỗng.

| File | Line | Pattern | Severity | Impact |
|---|---|---|---|---|
| `mirror-request/src/queue/queueService.ts` | 1076-1086 | clamp dùng mốc dịch chuyển (WR-01) | 🛑 Blocker | T6 |
| `mirror-request/src/queue/queueService.ts` | 1318-1331 | guard nhận diện job, không nhận diện dispatch (WR-02) | ⚠️ Warning | lỗi ghi trễ có thể requeue nhầm một dispatch mới của cùng jobId; cần callback trễ phút (nửa-mở TCP) |
| `queueService.ts` / `agentServer.ts` | 1319 / ~488 | `onCommandWriteFailed` chạy trong callback `ws.send` không `try/catch`; `grep uncaughtException\|unhandledRejection src` không có kết quả (WR-03) | ⚠️ Warning | một lỗi SQLite ở đây làm sập tiến trình |
| `dslrbooth-agent/src/commands.ts` | 117-122 | không kiểm generation giữa `await sleep` và `startSession`; test `command-retry-until-ready.test.ts:78` ghim "gọi 2 lần" (WR-04) | ⚠️ Warning | một cuộc gọi booth thừa trong cửa sổ dài nhất của vòng lặp |
| `mirror-request/test/health-ingestion.test.ts` | 144 | `createQueueService(agentServer)` không store -> mở DB **production** (WR-05) | ⚠️ Warning | vi phạm Hard rule 1 của `mirror-request/CLAUDE.md` trong tinh thần; `.sqlite` và `-wal` không đổi byte nên chưa có ghi nào lọt; 18-05 khai đúng prohibition này sau khi 18-01 đã chạy |
| `dslrbooth-agent/README.md` | 129 | còn ghi bind `0.0.0.0:3001` (WR-06); `NFR-3.3` cũng cũ | ⚠️ Warning (tài liệu) | người vận hành đọc sai tư thế bảo mật; thuộc Phase 19 (DOC) |
| `dslrbooth-agent/src/agent.ts` | 206 | `lastEventAt` đóng dấu cả event bị lọc (IN-01) | ℹ️ Info | |
| `mirror-request/test/agent-event-types-contract.test.ts` | 64 | drift gate chỉ thấy `eventType === '<literal>'` (IN-02) | ℹ️ Info | một nhánh viết cú pháp khác có thể lọt cổng |
| `dslrbooth-agent/src/liveConfig.ts` | 256 | `['']` qua validate (IN-03) | ℹ️ Info | vẫn fail-open an toàn trên chiều "không mất event" |

### Các mục mở được yêu cầu nêu rõ

1. **WR-01 — ẢNH HƯỞNG goal, đã xác nhận bằng tái hiện** (T6, gap duy nhất trong frontmatter). Không phải suy luận từ review: tôi tự chạy nó.
2. **WR-05 — không ảnh hưởng goal; ảnh hưởng quy trình.** Đã kiểm: `.sqlite` 196608 B, `-wal` 0 B, 23 file backup sau cả lượt chạy suite của tôi. Nên sửa trước khi dựa vào suite này làm bằng chứng dài hạn.
3. **Dung sai 5000 ms `[ASSUMED]`** — không đo được trên host này; giữ làm human item A-9. Lưu ý WR-01 là lỗi độc lập với dung sai: nó xảy ra kể cả khi đồng hồ khớp tuyệt đối.
4. **Ack `a local session started while waiting for the start screen` bị `handleStall` tính retry** (`/not on the start screen/i` không khớp) — ngoài phạm vi, đã ghi ở 18-02/18-05. Không ảnh hưởng truth nào của phase, nhưng AGT-08 làm nó xảy ra thường hơn: cần một quyết định của người dùng ở phase sau, nên được nhắc ở đây để không mất.
5. **Bốn gate sai trong PLAN** (regex `ws.send` của 18-03, `indexOf("closeDisplay()")` và đếm `mkdtempSync` của 18-05, claim allow-list của 18-06): đúng chuẩn D-05 — executor sửa gate, không uốn mã, mỗi gate có đỏ-trên-HEAD/xanh-trên-mới. Không ảnh hưởng goal. PLAN vẫn mang mẫu sai; chỉ là rủi ro nếu ai chạy lại plan.

### Human Verification Required

1. **A-9 — lệch đồng hồ booth/host.** Test: đọc `timestamp` của frame `heartbeat`, so với giờ host, đối chiếu 5000 ms; đếm warn `session_end dropped as stale replay`. Expected: lệch < dung sai. Why human: cần service sống sau QUE-06 và Agent nối.
2. **A-10 — SC3 trên lượt chụp thật** (chi tiết ở `behavior_unverified_items`). Why human: booth + dslrBooth + máy ảnh, instance server rời.
3. **A-11 — cài đặt và `crypto.randomUUID` dưới `pkg`.** Test: `build:exe`, cài lại, hai lifetime Agent -> hai `event_id`; ca local-session vòng retry. Why human: `build:exe` cố ý không chạy; giả định A3 còn mở.
4. **A-12 — SC4 topology.** Test: URL trigger nguyên văn của dslrBooth (`127.0.0.1` hay `localhost`), `netstat` kiểm không ai dùng `/display` từ xa, `curl` từ máy LAN khác -> từ chối kết nối. Why human: cần máy thứ hai cùng LAN. Đây cũng là điều kiện để coi AGT-12 xong: nhánh A được chọn khi MEA-06 chưa có kết quả, và nếu có người dùng `/display` từ xa thì AGT-12 phải mở lại.

### Gaps Summary

Một gap chặn goal, một nhóm human-verification đã được phase tự khai trung thực.

**Gap (BLOCKER) — T6 / WR-01.** Phase đóng lỗ M1 (replay cũ chốt sai khách kế tiếp) bằng một phép kẹp theo tuổi event, đúng hướng và đúng D-06. Nhưng mốc tham chiếu `booth_state.updated_at` không phải "lúc attempt hiện tại mở" mà là "lần cuối `setBoothCurrentJob` được gọi", và `sessionAcked` gọi nó trên mọi `session_start` — kể cả `session_start` mà chính outbox gửi lại. Nên đúng trên đường mà outbox sinh ra để phục vụ (Agent mất kết nối hoặc service restart giữa lúc khách đang chụp, rồi gửi lại cả cặp `session_start`/`session_end`), `session_end` của chính khách đó bị coi là cũ và bị bỏ. Phase đã đo cực kỳ kỹ phía "replay của khách A tới sau khi B đã bắt đầu" (Test 1, 7, 10, 11) và không nghĩ tới phía "replay của khách A tới sau khi chính A bị replay". Đóng bằng một plan gap-closure nhỏ: đổi mốc tham chiếu sang timestamp booth của `session_start` đã mở attempt (hoặc miễn kẹp khi `jobId` khớp job đang bind và attempt đang mở), thêm test phủ ca này, và chạy lại mutation cho Test 1 để chắc việc nới kẹp không làm lộ lại M1. Gợi ý gộp vào cùng plan: WR-02 (token theo dispatch), WR-03 (`try/catch` quanh callback), WR-04 (một dòng kiểm generation sau `sleep`), WR-05 (store tạm trong `health-ingestion.test.ts`).

**Không phải gap — đã làm trung thực.** SC3/SC4 không thể "passed" trên host này và phase không giả vờ: A-10, A-12 ghi rõ phần chờ chuyến booth, kể cả rủi ro `localhost`->`::1` mà chưa nhánh mã nào đóng. Mệnh đề "`/display` giữ allow-list" của SC4 sai thực tế (Agent không có allow-list IP) và nên được sửa ở ROADMAP khi đóng phase. Đính chính D-01 về AGT-08 nửa Agent là đúng (không phải deviation).

**Deferred (Step 9b):** không có. Không phase 19/20 nào nhận WR-01; DOC-02/DOC-04 của Phase 19 nhận WR-06 (tài liệu) nhưng đó không phải gap của truth nào.

---

_Verified: 2026-10-06T16:00:00Z_
_Verifier: Claude (gsd-verifier)_
