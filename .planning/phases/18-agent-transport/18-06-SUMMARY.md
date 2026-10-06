---
phase: 18-agent-transport
plan: 06
subsystem: agent-transport
tags: [agt-12, loopback-bind, trigger-server, probe-pair-with-control, mutation-evidence, branch-a, agent-only]
status: complete

requires:
  - phase: 18-agent-transport
    provides: "18-05 đã sửa agent.ts và commands.ts (AGT-06, AGT-08); plan này không chạm hai file đó, chỉ đổi địa chỉ bind trong triggers/server.ts và ghi rằng bộ đếm thế hệ AGT-08 vẫn tăng được bởi một tiến trình cục bộ"
provides:
  - "dslrbooth-agent/src/triggers/server.ts: app.listen bind 127.0.0.1 thay vì 0.0.0.0; server.on('error') vẫn ngay sau listen trong cùng khối đồng bộ; config.onError?.(err) còn nguyên; comment tại chỗ nêu bốn điều plan đòi"
  - "dslrbooth-agent/test/trigger-bind.test.ts (5 ca, 0 skipped trên host này): cặp probe net.connect tới IPv4 không-loopback của host (ECONNREFUSED) + ĐỐI CHỨNG cùng probe tới server bind mọi giao diện (kết nối được); loopback vẫn nhận /dslrbooth-event 200 và onEvent một lần; occupant trên 0.0.0.0 vẫn cho EADDRINUSE tới onError; onError tới trong một turn của event loop"
  - "18-06-MEASUREMENTS.md: dòng 18-06 BASE, dòng 18-06 BRANCH: branch-a-loopback, ghi rõ MEA-06 chưa có kết quả mà người dùng vẫn chọn, đính chính tiêu chí 4, hai mutation, đo ::1, mục rủi ro dư"
  - "UAT-PENDING-v1.1.md dòng A-12: đọc URL trigger NGUYÊN VĂN ở Settings → General → Triggers trước khi cài, MEA-06, curl từ máy khác bị từ chối, dslrBooth cục bộ còn gọi được, bind không phải topology"
affects: [19-docs, 20]

actuals:
  tokens: 6500    # chars/4 trên các dòng thêm vào của diff e414d23..d776d70 (server.ts, test, MEASUREMENTS, UAT), trước commit docs của SUMMARY này; ước lượng của plan là 70000 vì plan tính cả đọc ngữ cảnh
  tasks: 3
  commits: 2      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này (Task 1 là checkpoint, không có commit)
plan_head_before: e414d2315906168ddee3bfeb2a7dea317c97b00c
plan_head_after: d776d70149322a9f2ca06b21d595a8ff72ad316d

tech-stack:
  added: []
  patterns:
    - "tính chất 'chỉ nghe loopback' chỉ quan sát được bằng cách hỏi OS: một cặp probe net.connect cùng helper, cùng kiểu cổng, chỉ khác địa chỉ bind, trong đó nửa đối chứng chứng minh nửa kia đo đúng một biến"
    - "probe trả tên lỗi OS nguyên văn (và TIMEOUT riêng) thay vì boolean, để một ca đỏ cho biết đỏ vì kết nối được hay vì một lý do mạng khác"

key-files:
  created:
    - dslrbooth-agent/test/trigger-bind.test.ts
    - .planning/phases/18-agent-transport/18-06-MEASUREMENTS.md
  modified:
    - dslrbooth-agent/src/triggers/server.ts
    - .planning/UAT-PENDING-v1.1.md

key-decisions:
  - "Nhánh A (bind 127.0.0.1) do MỘT CON NGƯỜI chọn ở checkpoint decision blocking-human, khi MEA-06 CHƯA có kết quả. Ghi nguyên văn ở 18-06-MEASUREMENTS.md: lựa chọn được đưa ra mà không biết có máy nào khác trong LAN đang mở /display hay không"
  - "Không bind thêm ::1. Cân nhắc rồi bỏ: cần listen thứ hai, handler error thứ hai, đường close thứ hai, và một ca EADDRNOTAVAIL trên host không có IPv6 mà onError sẽ đọc thành 'cổng bị chiếm'. Rủi ro ::1 được đóng bằng dòng UAT A-12(a), không bằng mã"
  - "Test 5 dùng occupant bind 0.0.0.0 dù prohibition của plan nói chỉ một server (đối chứng) được bind ngoài loopback: đó là phép đo thật 'occupant 0.0.0.0 vẫn làm 127.0.0.1 trả EADDRINUSE'. Hai plan-text mâu thuẫn; theo phép đo, giảm nhẹ bằng finally + tuần tự + một hằng duy nhất"
  - "Dòng UAT mới là A-12, không phải 'A-3' như plan và 18-VALIDATION gọi: A-3 đã thuộc MEA-06"
  - "KHÔNG sửa ROADMAP.md tiêu chí 4 ('/display giữ allow-list' sai: Agent không có allow-list IP nào). Việc đổi chữ tiêu chí là của người dùng"

patterns-established:
  - "Một mutation 'dời handler ra sau setTimeout' trên một EventEmitter làm sự kiện error phát khi chưa có listener, và Node ném uncaught exception: bằng chứng trực tiếp cho lý do onError tồn tại, và nó khiến vitest exit non-zero kể cả khi không assertion nào đỏ"

requirements-completed: [AGT-12]

coverage:
  - id: D1
    description: "Trigger server chỉ nghe loopback: kết nối tới IPv4 không-loopback của host trên cổng trigger bị ECONNREFUSED, trong khi cùng probe tới một server bind mọi giao diện kết nối được (đối chứng)"
    requirement: AGT-12
    verification:
      - kind: integration
        ref: "dslrbooth-agent/test/trigger-bind.test.ts#a connect to the host's non-loopback IPv4 ... is refused + CONTROL (5 passed, 0 skipped; MUT-A12-i đỏ vì 'connected', đối chứng vẫn xanh)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Loopback vẫn gọi được /dslrbooth-event (200, onEvent một lần) và EADDRINUSE từ một cổng đang bị giữ vẫn tới onError trong một turn của event loop; hai ca agent-lifecycle.test.ts:276,309 còn xanh"
    requirement: AGT-12
    verification:
      - kind: integration
        ref: "dslrbooth-agent/test/trigger-bind.test.ts#loopback still reaches /dslrbooth-event, #a port already held on every interface ..., #onError fires within ONE turn (MUT-A12-ii đỏ hai ca); dslrbooth-agent/test/agent-lifecycle.test.ts (10 passed)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Bằng chứng topology của tiêu chí 4: curl từ một máy KHÁC trong LAN bị từ chối kết nối trong khi dslrBooth cục bộ vẫn gọi được; đọc URL trigger nguyên văn (rủi ro localhost -> ::1); xác nhận không ai cần /display từ xa"
    requirement: AGT-12
    verification: []
    human_judgment: true
    rationale: "Test tự động chỉ chứng minh BIND, không chứng minh TOPOLOGY; cần máy booth thật và một máy thứ hai cùng LAN. Phía dslrBooth/.NET của giả định ::1 vẫn [ASSUMED]. Ghi ở UAT-PENDING-v1.1.md A-12"
  - id: D4
    description: "Lựa chọn nhánh A được đưa ra khi MEA-06 chưa có kết quả, và chi phí đã chấp nhận (mất /display từ máy khác) cùng rủi ro dư (tiến trình cục bộ bơm event giả, tăng bộ đếm AGT-08) nằm trên bản ghi"
    requirement: AGT-12
    verification: []
    human_judgment: true
    rationale: "Là một bản ghi quyết định; người dùng đọc 18-06-MEASUREMENTS.md § nhánh đã chọn và § rủi ro dư để xác nhận nó trung thực về cái được đóng và không được đóng"

duration: 6min
completed: 2026-10-06
---

# Phase 18 Plan 06: AGT-12 Summary

**Trigger server của Agent bind `127.0.0.1` (một dòng), được chứng minh bằng một cặp probe `net.connect` hỏi OS có đối chứng bind mọi giao diện, `MUT-A12-i` đỏ vì kết nối được chứ không vì lỗi mạng, và chi phí của nhánh người dùng chọn khi MEA-06 chưa có kết quả (mất `/display` từ máy khác, `::1` chưa kiểm, tiến trình cục bộ vẫn bơm được) nằm trên bản ghi.**

## Performance

- **Duration:** khoảng 6 phút của agent tiếp nối này (2026-10-06T15:15Z tới 15:21Z, chưa kể STATE/ROADMAP); Task 1 là checkpoint do một agent trước dừng lại và người dùng trả lời.
- **Tasks:** 3 (một `checkpoint:decision`, một `tracer`, một `auto`), 2 commit sản phẩm.
- **Files:** 2 sửa, 2 tạo (không tính file GSD tự ghi).
- **Baseline đo trước khi sửa:** Agent 22 files / 305 tests. Sau plan: **23 files / 310 tests**, 0 skipped, `tsc --noEmit` rc 0, `npm run build` rc 0. Server không đụng (không file nào dưới `mirror-request/src`), nên suite server không chạy lại.

## Accomplishments

- **Một dòng.** `triggers/server.ts:86` `'0.0.0.0'` -> `'127.0.0.1'`. `server.on('error')` vẫn ngay sau `listen` trong cùng khối đồng bộ, `config.onError?.(err)` còn nguyên. Hệ quả có thật ngoài route trigger: file này cũng phục vụ `/display` và `/display-state`, nên `/display-state` (`guestName`, `upNext[].name`) không còn phát tên khách ra LAN. Đó là tác dụng phụ có lợi của nhánh người dùng chọn, không phải mục tiêu của AGT-12.
- **Test đi trước mã.** `trigger-bind.test.ts` chạy trên mã cũ cho đúng một ca đỏ, `expected 'connected' to be 'ECONNREFUSED'`; sau khi đổi dòng thì 5/5 xanh và `agent-lifecycle.test.ts` 10/10 (hai ca `EADDRINUSE` chiếm cổng bằng `0.0.0.0` vẫn có nghĩa, phép đo của research đứng vững).
- **Cặp probe chạy thật.** Host có `ens18 192.168.12.100` nên không `it.skip`. Probe trả tên lỗi OS nguyên văn, nên `EHOSTUNREACH`/DNS/timeout hiện thành chuỗi khác `ECONNREFUSED`.
- **`MUT-A12-i`** (trả về `0.0.0.0`): Test 1 đỏ vì `Received: "connected"`; đối chứng và ba ca còn lại vẫn xanh; gate nguồn của plan cũng đỏ. `cmp` sạch.
- **`MUT-A12-ii`** (dời `server.on('error')` ra sau `setTimeout`): **hai** ca đỏ, không một như plan dự đoán, kèm `Uncaught Exception: listen EADDRINUSE` chính là thứ `onError` tồn tại để ngăn. Test 1, 2, 3 xanh. `cmp` sạch.
- **Đo `::1`** (scratchpad, không phải test): server bind `127.0.0.1` cho `::1 -> ECONNREFUSED`. Nửa phía dslrBooth/.NET vẫn `[ASSUMED]`.
- **Dòng UAT A-12** với năm phần, bắt đầu bằng đọc URL NGUYÊN VĂN ở `Settings → General → Triggers` trước khi cài.

## Task Commits

1. **Task 1: chọn nhánh (checkpoint:decision, blocking-human)** — không có commit. Người dùng trả lời `branch-a-loopback`; MEA-06 chưa có kết quả và người dùng vẫn chọn.
2. **Task 2 (tracer): bind 127.0.0.1 + cặp probe có đối chứng** — `70a678a` `feat(18-06): AGT-12 trigger server binds 127.0.0.1 ...`
3. **Task 3: mutation, rủi ro dư, dòng UAT** — `d776d70` `docs(18-06): record MUT-A12-i/ii, the ::1 risk and the accepted cost of branch A, add UAT row A-12`

Tracer: sau Task 2, test, typecheck và cả hai gate nguồn/hình dạng được chạy lại trên mã cuối của plan (Task 3 không đổi mã); `agent-lifecycle.test.ts` xanh ở mọi bước.

## Files Created/Modified

- `dslrbooth-agent/src/triggers/server.ts` — địa chỉ bind, và comment nêu lý do.
- `dslrbooth-agent/test/trigger-bind.test.ts` — test đầu tiên gọi `createTriggerServer` trực tiếp.
- `.planning/phases/18-agent-transport/18-06-MEASUREMENTS.md` — BASE, BRANCH, MEA-06, đính chính tiêu chí 4, hai mutation, đo `::1`, rủi ro dư.
- `.planning/UAT-PENDING-v1.1.md` — dòng A-12.

## Deviations from Plan

**1. [Rule 1 - Plan-text mâu thuẫn] Hai server bind `0.0.0.0` trong file, không một**
- **Found during:** Task 2, viết Test 5
- **Issue:** prohibition của plan và gate `nZero<=2` nói chỉ MỘT server (đối chứng) được bind ngoài loopback, nhưng Test 5 của chính plan đòi occupant bind `0.0.0.0`. Một occupant `127.0.0.1` không chứng minh gì cho hai ca `agent-lifecycle`.
- **Fix:** theo phép đo. Hai server chỉ ở cổng ephemeral, mỗi cái đóng trong `finally` của ca của nó, vitest chạy tuần tự trong một file, và file chỉ có MỘT chuỗi `0.0.0.0` (hằng `EVERY_INTERFACE`). Ca thứ ba (thứ tự handler) dùng occupant `127.0.0.1`.
- **Commit:** `70a678a`

**2. [Rule 1 - Hình dạng test] Năm ca, không sáu**
- Test 4 của plan (một ca `it.skip` riêng) cần một assertion rỗng để tồn tại. Thay bằng `it.skipIf(host không có IPv4 không-loopback)` trên Test 1 và Test 2, tiêu đề mang lý do và nêu rằng không có bằng chứng tự động, cộng một `console.warn` mức module. Trên host này không ca nào bị bỏ qua.
- **Commit:** `70a678a`

**3. [Dự đoán của plan lệch với đo được, ghi nhận không bẻ gate]**
- `MUT-A12-ii`: plan nói chỉ Test 6 đỏ. Đo được cả Test 5 (ca `EADDRINUSE`) cũng đỏ, vì nó cũng assert `onError` sau một `setImmediate`. Test 1, 2, 3 xanh đúng như plan nói.
- **Commit:** `d776d70` (bản ghi)

**4. [Số liệu đính chính] Plan, ROADMAP và 18-RESEARCH nói grep allow-list "chỉ trả hai dòng comment trong `liveConfig.ts`"**
- Chạy đúng lệnh đó hôm nay trả **không dòng nào** (exit 1). Có thể 18-04 đã viết lại các comment. Kết luận không đổi và mạnh hơn: Agent không có allow-list IP nào, kể cả không có comment nhắc tới một cái. Tìm rộng hơn `allow-?list` chỉ thấy bốn comment về allow-list khoá cấu hình.
- **Commit:** `70a678a`

**5. [Nhãn] Dòng UAT là A-12, không phải "A-3"** như plan và `18-VALIDATION.md` gọi: A-3 đã thuộc MEA-06. Comment đầu file test và dòng UAT đều nói A-12; dòng UAT nêu rõ cặp tên.

Hai gate nguồn/hình dạng của plan **không sai** trên mã plan quy định (khác 18-03 và 18-05): chạy nguyên văn cho `AGT-12 SOURCE OK` và `AGT-12 TEST SHAPE OK`.

**Total deviations:** 5 (một plan-text mâu thuẫn, một hình dạng test, một dự đoán lệch, hai đính chính nhãn/số liệu). **Impact:** không đổi phạm vi hành vi hay file; không có gate sai nào cần sửa.

## Hệ quả cần người dùng quyết

1. **Tiêu chí 4 của ROADMAP** vẫn mang vế "`/display` giữ allow-list" mà không đúng và không được làm. ROADMAP.md **không** bị sửa. Cần quyết: đổi chữ tiêu chí hay chấp nhận như đã ghi.
2. **MEA-06 vẫn chưa có kết quả.** Nó là việc duy nhất ROADMAP nói phase còn chờ; quyết định đã đi trước nó. Nếu A-12(b) thấy có người dùng `/display` từ xa, nhánh A đã làm hỏng một thứ đang chạy và AGT-12 phải mở lại (re-plan nhánh B hoặc route-gate, ngoài phạm vi 18-06).
3. **`::1`**: rủi ro sống, nửa phía .NET `[ASSUMED]`. Đóng bằng A-12(a), không bằng mã. Nếu A-12(a) thấy `localhost`, cách rẻ nhất là sửa URL trong dslrBooth thành `127.0.0.1`.

## Còn chờ chuyến booth

Dòng **A-12** trong `.planning/UAT-PENDING-v1.1.md`. `build:exe` KHÔNG chạy (D-03; `npm run build` không gọi `pkg`), nên không khẳng định kết quả `build:exe` nào; `crypto.randomUUID` trong `node18-win-x64` vẫn `[ASSUMED]` từ 18-05 (A-11(a)).

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới. T-18-16 (giả mạo qua `/dslrbooth-event`) và T-18-17 (`/display-state` lộ tên khách) mitigate bằng một dòng bind và đã đo; T-18-18 (thứ tự `listen`/`server.on('error')`) mitigate bằng Test 5, Test 6, `agent-lifecycle.test.ts` và `MUT-A12-ii`. **Rủi ro dư giữ nguyên, không phải đã giải:** một tiến trình CỤC BỘ trên máy booth vẫn gọi được `/dslrbooth-event` và tăng được bộ đếm thế hệ AGT-08 của 18-05 (`agent.ts:210`).

## Production invariants

Không chạm `mirror-request/`, không chạm `data/`, không `pm2`, không crontab, không `state.sync`, không `build:exe`, không máy booth, không firewall. Cổng phạm vi file (so với `18-06 BASE`) xác nhận `agent.ts`, `commands.ts`, `liveConfig.ts`, `display/launcher.ts`, `config.ts`, `agent-lifecycle.test.ts`, toàn bộ `mirror-request/src` và `docs/OPS-RUNBOOK.md` không đổi. `.planning/state.json` (đã sửa) và `.planning/milestone.lock` (chưa theo dõi) do GSD ghi, được báo và không revert.

## Self-Check: PASSED

- File tồn tại: `dslrbooth-agent/test/trigger-bind.test.ts`, `dslrbooth-agent/src/triggers/server.ts`, `.planning/phases/18-agent-transport/18-06-MEASUREMENTS.md`, `.planning/UAT-PENDING-v1.1.md`.
- Commit tồn tại: `70a678a`, `d776d70`.
- Bốn gate `node -e` của plan rc 0 trên mã cuối: nguồn, hình dạng test, phạm vi + bản ghi, dòng UAT.
- `npm --prefix dslrbooth-agent test`: 23 files / 310 tests, 0 skipped; `typecheck` rc 0; `build` rc 0; `git diff --check` sạch.
