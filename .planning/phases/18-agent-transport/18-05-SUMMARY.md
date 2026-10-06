---
phase: 18-agent-transport
plan: 05
subsystem: agent-transport
tags: [agt-06, agt-08, event-id, uuid, generation-counter, d01-correction, mutation-evidence, agent-only]
status: complete

requires:
  - phase: 18-agent-transport
    provides: "18-04 đặt bộ lọc AGT-11 trong onEvent của agent.ts sau bookkeeping và trước outbox.append; plan này sửa cùng khối và giữ nguyên thứ tự đó"
provides:
  - "dslrbooth-agent/src/agent.ts: event_id là crypto.randomUUID(), mint đúng một lần ngay trước outbox.append(message) và gửi chính object đó; let eventSequence bị xoá; đường replay outbox.pending() không đổi nên gửi lại id đã lưu"
  - "dslrbooth-agent/src/agent.ts + commands.ts: bộ đếm thế hệ local session (localSessionGeneration) tăng đồng bộ trong onEvent TRƯỚC bộ lọc AGT-11; CommandDeps.getLocalSessionGeneration() thay getLastLocalSessionStartAt(); handler chụp thế hệ ngay khi vào nhánh start_session, TRƯỚC await deps.closeDisplay(), và so lại trước startSession đầu tiên cùng sau mỗi lần booth trả busy"
  - "test/agent-event-id.test.ts (6 ca): Agent thật + WebSocketServer thật + file outbox thật, Date.now cố định bằng mockReturnValue, hai lifetime có logDir riêng"
  - "test/command-retry-until-ready.test.ts: ca bằng-ms (7), ca closeDisplay (8, startSession gọi ĐÚNG 0 lần), thế hệ có trước lệnh (9), re-snapshot mỗi lệnh (9b), control session_start của chính lệnh (9c), sleep giả tiến now (10)"
  - "test/agent-local-session.test.ts (3 ca, thêm ngoài plan): chứng minh phần nối dây trigger HTTP -> bộ đếm -> handler trong một Agent thật, kể cả thứ tự bộ đếm trước bộ lọc AGT-11"
  - "18-05-MEASUREMENTS.md: dòng 18-05 BASE, ## Đính chính D-01 (18-05) với grep nguyên văn, bảy lần chạy mutation, hai gate nguồn của plan bị sai và cách sửa, ## Hệ quả cần người dùng quyết (18-05), ## Còn chờ chuyến booth (18-05)"
  - "UAT-PENDING-v1.1.md dòng A-11: build:exe, cài lại từng máy booth, tiêu chí 1 và 2 của ROADMAP trên booth thật"
affects: [18-06, 19-docs, 20]

actuals:
  tokens: 14100   # chars/4 trên các dòng thêm vào của diff 047fc94..7fb96df (56257 ký tự, gồm MEASUREMENTS và test), trước commit docs của SUMMARY này; ước lượng của plan là 90000, lệch nhiều vì plan tính cả đọc ngữ cảnh
  tasks: 3
  commits: 3      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 047fc9472a42cbc662784044f032063fefa0a633
plan_head_after: 7fb96df7ebf6f41a8b0040a84f82f5837c364dea

tech-stack:
  added: []
  patterns:
    - "danh tính bền là UUID mint một lần trước khi ghi outbox: không persist gì, không race giữa hai tiến trình, replay gửi lại đúng object đã lưu"
    - "quyết định huỷ dựa trên bộ đếm thế hệ chụp ở đầu nhánh, so bằng ==, không bao giờ so hai mốc thời gian"
    - "mutation chạy trên mã cũ cần dep cũ: dùng một BẢN SAO TẠM của file test có thêm đúng getter cũ, giữ file test thật nguyên"

key-files:
  created:
    - dslrbooth-agent/test/agent-event-id.test.ts
    - dslrbooth-agent/test/agent-local-session.test.ts
    - .planning/phases/18-agent-transport/18-05-MEASUREMENTS.md
  modified:
    - dslrbooth-agent/src/agent.ts
    - dslrbooth-agent/src/commands.ts
    - dslrbooth-agent/test/command-retry-until-ready.test.ts
    - dslrbooth-agent/test/command-active-job-id.test.ts
    - .planning/UAT-PENDING-v1.1.md

key-decisions:
  - "Đính chính D-01: AGT-08 là nửa AGENT (commands.ts:83-84), không phải queueService.ts. Ghi ở 18-05-MEASUREMENTS.md kèm grep nguyên văn, tham chiếu commands.ts và 12-VERIFICATION.md; 18-CONTEXT.md giữ nguyên chữ cũ"
  - "AGT-08 dùng bộ đếm thế hệ, không dùng >=. Đo được cả ba lý do: >= xanh ở ca bằng-ms nhưng đỏ ở ca closeDisplay (không đóng lỗ thứ hai) và đỏ ở ca 'thế hệ có trước lệnh' (cancel nhầm khách)"
  - "Bộ đếm tăng TRƯỚC bộ lọc AGT-11: một session_start bị lọc vẫn là một local session đã xảy ra. Được giữ bằng một ca đầu-cuối (Test E2), không chỉ bằng gate nguồn"
  - "event_id không còn sắp xếp được; thứ tự nằm ở timestamp và thứ tự dòng trong outbox. Không sửa mask() của server dù 15,3% UUID bị che một phần"

patterns-established:
  - "Một gate nguồn dựa trên chỉ số vị trí văn bản (indexOf) phải được thử trên các biến thể sai của mã: hai phép tìm của gate AGT-08 trong plan đỏ trên mã đúng vì khai báo interface xuất hiện trước thân hàm"

requirements-completed: [AGT-06, AGT-08]

coverage:
  - id: D1
    description: "event_id là UUID mint một lần: hai lifetime Agent dưới cùng một Date.now() cố định sinh hai id khác nhau; id trong dòng outbox bằng id trên dây; replay gửi lại id đã lưu và không thêm dòng outbox"
    requirement: AGT-06
    verification:
      - kind: integration
        ref: "dslrbooth-agent/test/agent-event-id.test.ts#Test 1..Test 6 (6 passed; MUT-A06-i đỏ Test 1,2,6; MUT-A06-ii đỏ Test 3,4)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Một session_start cục bộ cùng millisecond với lúc nhận lệnh, hoặc bắn trong lúc await closeDisplay(), huỷ vòng retry readiness: ca closeDisplay assert startSession gọi đúng 0 lần; ca thế hệ có trước lệnh không huỷ nhầm"
    requirement: AGT-08
    verification:
      - kind: unit
        ref: "dslrbooth-agent/test/command-retry-until-ready.test.ts#Test 7, Test 8, Test 9, Test 9b, Test 9c, Test 10 (9 passed; MUT-A08-i/ii/iii đỏ ở assertion)"
        status: pass
      - kind: integration
        ref: "dslrbooth-agent/test/agent-local-session.test.ts#Test E1, E2, E3 (MUT-A08-iv/v đỏ ở assertion)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Đính chính D-01 (AGT-08 là nửa Agent) nằm trên bản ghi với grep nguyên văn, commands.ts và 12-VERIFICATION.md"
    requirement: AGT-08
    verification: []
    human_judgment: true
    rationale: "Là một thay đổi của bản ghi quyết định, không phải hành vi chạy được; người dùng đọc 18-05-MEASUREMENTS.md § Đính chính D-01 để xác nhận"
  - id: D4
    description: "Cài nửa Agent lên máy booth, build:exe (randomUUID trong pkg node18 là [ASSUMED]) và xác nhận tiêu chí 1 và 2 của ROADMAP trên booth thật"
    verification: []
    human_judgment: true
    rationale: "Cần máy booth và build installer Windows; service phải DOWN tới QUE-06 nên không làm được từ host này. Ghi ở UAT-PENDING-v1.1.md A-11"

duration: 11min
completed: 2026-10-06
---

# Phase 18 Plan 05: AGT-06 + AGT-08 Summary

**`event_id` là UUID mint đúng một lần trước outbox (hai lifetime Agent trong cùng một millisecond không còn đụng PRIMARY KEY của `agent_event_replay`), và vòng retry readiness huỷ bằng bộ đếm thế hệ chụp trước `await closeDisplay()` thay cho phép so timestamp; bảy lần chạy mutation, đỏ ở assertion, và đính chính D-01 nằm trên bản ghi.**

## Performance

- **Duration:** 11 phút (2026-10-06T03:54:11Z tới 04:05Z, chưa kể phần cập nhật STATE/ROADMAP)
- **Tasks:** 3 (một `tracer`, hai `auto`), 3 commit sản phẩm
- **Files:** 5 sửa, 3 tạo (không tính file GSD tự ghi)
- **Baseline đo trước khi sửa:** Agent 20 files / 290 tests, `tsc --noEmit` rc 0. Sau plan: **22 files / 305 tests**, typecheck rc 0, `npm run build` rc 0. Server không đụng (không file nào dưới `mirror-request/src`).

## Accomplishments

- **AGT-06.** `crypto.randomUUID()` thay `${timestamp}-${eventSequence++}` ở `agent.ts`; `eventSequence` bị xoá; mint ngay trước `outbox.append`, nên frame trên dây và dòng JSONL mang cùng id và replay gửi lại id đã lưu. Test dùng `mockReturnValue` (không `Once`), hai lifetime với `logDir` riêng. Trên mã cũ Test 1 đỏ đúng lý do: `expected '1780000000000-0' not to be '1780000000000-0'`.
- **AGT-08.** `getLastLocalSessionStartAt(): number | null` được thay bằng `getLocalSessionGeneration(): number`; `commands.ts` chụp thế hệ vào `generationAtEntry` ngay khi vào nhánh `start_session` đã validate, trước `await deps.closeDisplay()`. `agent.ts` tăng bộ đếm đồng bộ trong `onEvent` trước bộ lọc AGT-11. `AgentStatus` không đổi.
- **Ca phân biệt được hai phương án.** Test 8: `session_start` bắn trong lúc `closeDisplay()` chờ, `startSession` gọi đúng 0 lần, `setActiveJobId` thấy `['job-8', undefined]`, ack `local-session`. Đo trực tiếp: dưới `>=` Test 7 (bằng-ms) XANH còn Test 8 ĐỎ, nên một tiêu chí chỉ phủ bằng-ms không chốt được lựa chọn.
- **Đính chính D-01** ghi ở `18-05-MEASUREMENTS.md § Đính chính D-01 (18-05)`: `grep -rn localStartAt --include=*.ts mirror-request/src dslrbooth-agent/src` trả đúng hai dòng, `commands.ts:83` và `:84`, kèm tham chiếu `12-VERIFICATION.md` và 18-RESEARCH Phát hiện 1.
- **Bảy lần chạy mutation** (A06-i, A06-ii, A08-i, A08-ii cộng ba lần thêm: `>=`, tăng sau bộ lọc, getter hằng 0), mỗi lần lưu bản gốc trước, khôi phục bằng `git checkout --`, `cmp` sạch. Không lần nào đỏ vì timeout, bind error hay `TypeError`.

## Task Commits

1. **Task 1 (tracer): AGT-06** — `1abbbe7` `feat(18-05): AGT-06 event_id is a UUID minted once ...`
2. **Task 2: AGT-08** — `a228eee` `feat(18-05): AGT-08 local-session generation counter replaces the timestamp comparison ...`
3. **Task 3: ghi nhận** — `7fb96df` `docs(18-05): record seven mutations, ... and the booth-install UAT line`

Tracer: sau Task 1 gate nguồn, test và typecheck được chạy lại trên mã cuối của plan; `agent-event-filter.test.ts` (cổng hồi quy AGT-11 của 18-04) xanh cả 10 ca ở mọi bước.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Gate sai] Gate nguồn AGT-08 của plan đỏ trên đúng mã plan yêu cầu**
- **Found during:** Task 2, chạy gate `node -e` đầu tiên
- **Issue:** `iClose = sC.indexOf("closeDisplay()")` rơi vào dòng khai báo của `interface CommandDeps` (chỉ số 406, trước nhánh validate ở 1021); và phép `search(/Generation|generation/)` trên `slice(0, iClose)` bắt trúng chữ trong chính interface. Sửa riêng hai chỗ vẫn chưa đủ: chữ `generation` còn xuất hiện trong hai closure đặt trước `await`, nên gate chỉ-tìm-chữ xanh cả khi bản chụp bị dời xuống sau `await`.
- **Fix:** sửa GATE trong scratchpad (neo `await deps.closeDisplay()`, và chỉ chấp nhận một lệnh GÁN `const <tên> = deps.getLocalSessionGeneration()` giữa nhánh validate và `await`), không sửa mã. Kiểm D-05: xanh trên mã mới, đỏ trên bản chụp-sau-await, đỏ trên `commands.ts` cũ, đỏ trên `agent.ts` có phép tăng sau bộ lọc.
- **Files modified:** không có (gate không nằm trong repo). **`18-05-PLAN.md` vẫn mang hai phép tìm sai đó**; chạy nguyên văn gate trong PLAN.md sẽ đỏ trên mã đúng.
- **Commit:** mô tả ở `7fb96df` (MEASUREMENTS)

**2. [Rule 1 - Gate sai] Gate hình dạng test AGT-06 đếm call site của `mkdtempSync`, không đếm số lần gọi**
- **Found during:** Task 1
- **Issue:** yêu cầu `nMkdtemp >= 2` trên văn bản; test gọi `mkdtempSync` một chỗ trong helper `startLifetime()` được gọi hai lần, nên đo ra 1 dù hai lifetime có `logDir` riêng.
- **Fix:** thêm một assertion lúc chạy (`expect(a.lifetime.logDir).not.toBe(b.lifetime.logDir)`) và sửa gate trong scratchpad thành "≥ 1 lời gọi và có assertion đó"; gate sửa đỏ khi assertion bị xoá. `PLAN.md` vẫn mang phép đếm cũ.
- **Commit:** `1abbbe7`

**3. [Rule 2 - Thiếu coverage thiết yếu] Thêm `test/agent-local-session.test.ts` (không có trong `files_modified`)**
- **Found during:** Task 2
- **Issue:** mọi ca của handler đều dùng dep giả; dòng nối `getLocalSessionGeneration: () => localSessionGeneration` và thứ tự "tăng trước bộ lọc" trong `agent.ts` chỉ được giữ bằng gate nguồn. Một lỗi nối dây (getter trả hằng số) qua được toàn bộ test đơn vị.
- **Fix:** ba ca đầu-cuối với Agent thật, booth không bao giờ sẵn sàng, `readyRetryTotalMs: 1500` để một cancel bị bỏ lọt kết thúc bằng một ack KHÁC thông điệp (đỏ ở assertion, không ở timeout). MUT-A08-iv (tăng sau bộ lọc) đỏ Test E2; MUT-A08-v (getter hằng 0) đỏ E1 và E2.
- **Files modified:** `dslrbooth-agent/test/agent-local-session.test.ts`
- **Commit:** `a228eee`

**4. [Dự đoán của plan lệch với đo được, ghi nhận không bẻ gate]**
- `MUT-A06-ii` (mint lần hai lúc gửi): plan chỉ dự đoán Test 3 đỏ; đo được Test 4 CŨNG đỏ (replay gửi id đã lưu, khác id của frame đầu). Test 1 xanh đúng như plan nói.
- `MUT-A08-ii` (chụp sau await): plan dự đoán Test 8 đỏ, Test 7 xanh. Đúng, nhưng Test 9b (dùng cùng cơ chế `closeDisplay`) cũng đỏ.
- Ba mutation thêm (`>=`, tăng-sau-bộ-lọc, getter-hằng-0) nằm ngoài danh sách bốn của plan; chúng đo trực tiếp ba lý do mà plan nêu về `>=` và phủ phần nối dây.

**Total deviations:** 4 (hai gate sai sửa ở scratchpad, một test thêm ngoài danh sách file, một nhóm dự đoán lệch). **Impact:** không đổi phạm vi hành vi; `PLAN.md` còn hai phép gate sai, cần sửa trước khi chạy lại plan này.

## Hệ quả cần người dùng quyết

Plan này làm ca "khách bị huỷ vì người khác bấm start tại booth **bị tính một retry**" xảy ra thường hơn, và KHÔNG sửa nó. Ack mang `a local session started while waiting for the start screen` không khớp `/not on the start screen/i` ở `mirror-request/src/queue/queueService.ts:818`, nên rơi vào `handleStall(jobId, 'agent_nak', reason)` (dòng 833). Thuộc nửa server (không thuộc AGT-08), đã được 18-02 ghi lại; chi tiết và hai hướng sửa ở `18-05-MEASUREMENTS.md § Hệ quả cần người dùng quyết (18-05)`. Cần quyết: nhận vào một plan hay đưa vào Backlog.

## Còn chờ chuyến booth

Mã và test chạy đầy đủ trên host. Phần chưa làm được: `npm --prefix dslrbooth-agent run build:exe` (giả định `crypto.randomUUID` có trong target `node18-win-x64` của `pkg` là `[ASSUMED]`; `npm run build` chỉ là `tsc` cộng copy assets, không gọi `pkg`), cài lại từng máy booth, và xác nhận tiêu chí 1 và 2 của ROADMAP trên booth thật. Dòng **A-11** trong `.planning/UAT-PENDING-v1.1.md`. Không `build:exe`, không cài Agent, không `pm2` trong plan này.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới. T-18-14 (`event_id` trùng khoá) và T-18-15 (huỷ vòng retry bỏ lọt local session) đều mitigate bằng mã và mutation đã ghi. Rủi ro dư giữ nguyên như plan nêu: `/dslrbooth-event` không xác thực nên một tiến trình cục bộ vẫn tăng được bộ đếm thế hệ; đó là T-18-16 của 18-06.

## Production invariants

Không chạm `mirror-request/`, không chạm `data/`, không `pm2`, không `state.sync`. Cổng phạm vi file (so với `18-05 BASE`) xác nhận `liveConfig.ts`, `triggers/server.ts`, `outbox.ts`, toàn bộ `mirror-request/src` và `docs/OPS-RUNBOOK.md` không đổi. `.planning/state.json` (đã sửa) và `.planning/milestone.lock` (chưa theo dõi) do GSD ghi, được báo và không revert.

## Self-Check: PASSED

- File tồn tại: `dslrbooth-agent/test/agent-event-id.test.ts`, `dslrbooth-agent/test/agent-local-session.test.ts`, `.planning/phases/18-agent-transport/18-05-MEASUREMENTS.md`, `dslrbooth-agent/src/agent.ts`, `dslrbooth-agent/src/commands.ts`.
- Commit tồn tại: `1abbbe7`, `a228eee`, `7fb96df`.
- Gate (bản đã sửa ở scratchpad) rc 0 trên mã cuối: AGT-06 nguồn, AGT-06 hình dạng test, AGT-06 bản ghi, AGT-08 nguồn, AGT-08 hình dạng test, phạm vi + bản ghi, dòng UAT.
- `npm --prefix dslrbooth-agent test`: 22 files / 305 tests; `typecheck` rc 0; `build` rc 0; `git diff --check` sạch.
