---
phase: 18-agent-transport
plan: 01
subsystem: observability
tags: [health, ingestion, dbpoller, obs-04, mutation-evidence, tsc-gate]

requires:
  - phase: 17-delivery-reliability
    provides: "healthRoute.ts với nhánh OBS-03/NOT-05 đặt trên khối return, seam deps.now và deps.uptimeSeconds, hai builder fixture storeWith()/cfg()"
provides:
  - "DBPoller.getStatus(): snapshot thuần bốn khoá scalar (state enum disabled|unavailable|running, lastSuccessAt, consecutiveFailures, intervalMs), không err.message và không trường nào của dbConfig"
  - "lastSuccessAt riêng, đóng dấu bên trong doPoll() tại đúng hai điểm thành công (nhánh 0 dòng và cuối thân try sau setCursor), không bao giờ ở .then() của start()"
  - "GET /health: ingestion chết (unavailable) hoặc không hoàn tất poll nào quá 10 chu kỳ -> status degraded với đúng một warning hằng; ngoài giờ sự kiện khi con trỏ đứng yên mà poll vẫn thành công -> im lặng"
  - "ServiceDeps.poller là trường BẮT BUỘC: tsc từ chối một src/index.ts không truyền poller; poller được dựng trước createApp"
  - "18-01-MEASUREMENTS.md: dòng 18-01 BASE, chín mutation (sáu của plan + ii-move, x1, x2) với thông điệp đỏ nguyên văn và RESTORED_CMP_OK"
affects: [18-02, 18-03, 19-docs, 20]

actuals:
  tokens: 10493   # chars/4 trên các dòng thêm vào của diff 30ef3f5..HEAD (41972 ký tự, gồm MEASUREMENTS), trước commit docs của SUMMARY này
  tasks: 3
  commits: 3      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 30ef3f504eab311007e02631874dc6f8a97a392c
plan_head_after: e82245a708381f764f1a337c03b9a0482a6b79a8

tech-stack:
  added: []
  patterns:
    - "trạng thái sức khoẻ của một vòng lặp nền lấy từ lần chạy HOÀN TẤT gần nhất do chính vòng lặp đóng dấu, không từ con trỏ dữ liệu (con trỏ chỉ tiến khi có dữ liệu mới)"
    - "wiring không được tsc ép (HealthDeps.ingestion tuỳ chọn) được canh bằng một test đi qua createApp THẬT; wiring được tsc ép (ServiceDeps.poller bắt buộc) được canh bằng typecheck trên src/**"
    - "fake poller trong test cố ý trả THỪA khoá (host, user, lastError) để một báo cáo dựng bằng spread bị lộ ra"
    - "một script chạy mutation dùng chung (lưu HEAD, vá, chạy, git checkout --, cmp, git status) thay vì chín lần gõ tay"

key-files:
  created:
    - mirror-request/test/db-poller-status.test.ts
    - mirror-request/test/health-ingestion.test.ts
    - .planning/phases/18-agent-transport/18-01-MEASUREMENTS.md
  modified:
    - mirror-request/src/ingestion/dbPoller.ts
    - mirror-request/src/ops/healthRoute.ts
    - mirror-request/src/app.ts
    - mirror-request/src/index.ts

key-decisions:
  - "Đóng dấu thành công ở HAI chỗ trong doPoll() (nhánh 0 dòng và cuối try), không ở .then() của start(): doPoll() tự bắt mọi lỗi nên promise không bao giờ reject và .then chạy cả khi chu kỳ đầu thất bại"
  - "HealthDeps.ingestion là TUỲ CHỌN còn ServiceDeps.poller là BẮT BUỘC: vắng deps = không có thông tin = không cảnh báo (giữ bốn expect(report.warnings).toEqual([])), còn production không thể quên truyền vì tsc từ chối"
  - "Chưa từng thành công được ân hạn bằng uptimeSeconds (age = uptime) thay vì một trường startedAt mới; unavailable báo ngay, disabled chỉ thành warning khi mode === production"
  - "Báo cáo dựng ingestion từ ba trường được đặt tên (state, ageMs, consecutiveFailures), không spread getStatus(): đóng đường lộ host/user/lỗi nếu poller sau này trả thêm khoá"
  - "MUT-OBS-ii được chạy ở dạng THÊM một dòng vào .then() (cô lập đúng thứ gate canh) và ghi cả dạng 'chuyển' nguyên văn của plan như một biến thể, vì dạng chuyển đỏ 6/9 test và không chứng minh được riêng điểm đó"

patterns-established:
  - "Mọi gate chứng cứ của 18-01 đều qua phá-đỏ-khôi phục-cmp; Test 5 qua createApp thật là lớp duy nhất bắt MUT-OBS-v (tsc rc 0 dưới mutation đó)"

requirements-completed: [OBS-04]

coverage:
  - id: D1
    description: "DBPoller giữ lastSuccessAt riêng và getStatus() bốn scalar; hai điểm đóng dấu trong doPoll(); chu kỳ thất bại không bao giờ bị đóng dấu"
    requirement: OBS-04
    verification:
      - kind: unit
        ref: "mirror-request/test/db-poller-status.test.ts (9 ca) + MUT-OBS-i/ii/iii/x1/x2 đỏ đúng lý do"
        status: pass
    human_judgment: false
  - id: D2
    description: "/health chuyển degraded với đúng một warning ingestion khi poller unavailable hoặc quá 10 chu kỳ, kèm ân hạn khởi động, hai biên ngưỡng, seam ngưỡng và quy tắc disabled theo mode"
    requirement: OBS-04
    verification:
      - kind: unit
        ref: "mirror-request/test/health-ingestion.test.ts Test 2-4, 8-15 + MUT-OBS-iv đỏ ở assertion status"
        status: pass
    human_judgment: false
  - id: D3
    description: "Nửa 'không báo' của tiêu chí 5: con trỏ đứng yên qua năm chu kỳ 0 dòng trên LocalStore THẬT mà /health im lặng"
    requirement: OBS-04
    verification:
      - kind: unit
        ref: "mirror-request/test/db-poller-status.test.ts#Test 6"
        status: pass
    human_judgment: false
  - id: D4
    description: "Wiring poller -> createApp -> createHealthRouter -> status, với typecheck ép phần index.ts và test createApp thật ép phần app.ts"
    requirement: OBS-04
    verification:
      - kind: integration
        ref: "mirror-request/test/health-ingestion.test.ts#Test 5/6 (createApp THẬT, GET /health 200); npm --prefix mirror-request run typecheck rc 0; MUT-OBS-v và MUT-OBS-vi"
        status: pass
    human_judgment: false
  - id: D5
    description: "Hành vi của /health với một poller và MySQL THẬT trên host production"
    requirement: OBS-04
    verification: []
    human_judgment: true
    rationale: "Service production phải DOWN tới QUE-06 (Phase 16) nên không quan sát được; toàn bộ bằng chứng là LocalStore tạm và createPool đã spy. /gsd-verify-work cần quyết định bằng chứng đó có đủ hay cần một lần quan sát sau QUE-06."
  - id: D6
    description: "Probe biên xác định (2026-10-05) trả OBS-04 là category unclassified, status unresolved"
    requirement: OBS-04
    verification: []
    human_judgment: true
    rationale: "Giữ unresolved có chủ đích theo flagged_assumptions của plan: không được tự giải bằng một backstop; nếu cần một biên cụ thể cho OBS-04 thì là câu hỏi cho người dùng."

duration: 10min
completed: 2026-10-06
status: complete
---

# Phase 18 Plan 01: OBS-04 /health biết ingestion chết Summary

**`/health` nay chuyển `degraded` với đúng một warning khi poller DB không khởi động được hoặc không hoàn tất một lần poll nào quá 10 chu kỳ, và vẫn im lặng ngoài giờ sự kiện khi con trỏ đứng yên; trạng thái đó là một `lastSuccessAt` riêng của `DBPoller` đóng dấu tại hai điểm thành công bên trong `doPoll()`, nối tới `status` qua `ServiceDeps.poller` bắt buộc.**

## Performance

- **Duration:** 10 min
- **Started:** 2026-10-06T02:54:00Z
- **Completed:** 2026-10-06T03:04:00Z
- **Tasks:** 3 (1 tracer + 2 auto)
- **Files modified:** 7 (4 mã nguồn, 2 file test mới, 1 file MEASUREMENTS)

## Accomplishments

- **Task 1 (tracer, `8d6cac0`)** — slice dọc hết chiều: `doPoll()` -> `getStatus()` -> `ServiceDeps.poller` -> `createApp` -> `createHealthRouter` -> nhánh warning TRÊN khối `return` -> `status`. Nhánh ingestion nằm cùng chỗ nhánh OBS-03 và dùng lại đúng biến `nowMs` (một đồng hồ). `index.ts` dựng `poller` trước `createApp`. Tracer được xác minh đầu-cuối bằng cách chạy lại `<verify>` (health-ingestion, health-endpoint, typecheck, hai gate tĩnh) trước khi mở rộng; không cần checkpoint vì `<verify>` chỉ có `<automated>` và `human_verify_mode` là `end-of-phase`.
- **Task 2 (`da37240`)** — `test/db-poller-status.test.ts`, 9 ca: nhiều chu kỳ 0 dòng, chu kỳ đầu thất bại (đúng cái bẫy `.then`), thất bại sau thành công, `unavailable`, `disabled`, ingest ném, đường có dòng mới, ca tích hợp con trỏ đứng yên trên `LocalStore` thật (assert CẢ con trỏ không đổi VÀ `/health` im lặng, với uptime 100000s để ân hạn không phải thứ giữ im lặng), và control riêng tư.
- **Task 3 (`e82245a`)** — Test 8-15: hai biên `10*intervalMs -/+ 1`, seam `ingestionStaleCycles`, ân hạn uptime, `unavailable` báo ngay, `disabled` chỉ thành warning ở production, một dòng mang số đếm, control riêng tư qua bốn trạng thái. Sáu mutation (i)-(vi) của OBS-04 cộng ba biến thể/bổ sung đã chạy và ghi lại.

## Mutation evidence (đầy đủ ở `18-01-MEASUREMENTS.md`)

| Mutation | Phá cái gì | Đỏ vì (nguyên văn) | Ca nào đỏ |
|---|---|---|---|
| i | dấu thứ nhất xuống sau `return` nhánh 0 dòng | `expected null to be 1791244800000` | Test 1, 2, 2b, 6 (4/9) |
| ii | thêm dấu vào `.then()` của `start()` | `expected 1791244800000 to be null` | Test 2, 5, 7 (3/9) |
| iii | bỏ `consecutiveFailures += 1` | `expected +0 to be 1` | Test 2, 2b, 5, 7 (4/9) |
| iv | `status` tính trước lệnh push | `expected 'ok' to be 'degraded'` | Test 2, 9, 10, 11, 12, 13 (6/13) |
| v | xoá `ingestion` khỏi `createHealthRouter` ở `app.ts` | `expected [] to have a length of 1 but got +0` | CHỈ Test 5, 6 (2/44); `typecheck` rc 0 |
| vi | xoá `poller` khỏi `createApp` ở `index.ts` | `error TS2345 ... Property 'poller' is missing ... but required in type 'ServiceDeps'` | `typecheck` rc 2 (hợp lệ vì `src/**`) |

Cả chín đều đỏ ở assertion hoặc `tsc`, không có lỗi bind, `TypeError` hay timeout; mỗi cái được khôi phục bằng `git checkout --` (không `git stash`), `cmp` im lặng, không còn `M` nào trên `src/`.

## Task Commits

1. **Task 1: slice dọc OBS-04** — `8d6cac0` (feat)
2. **Task 2: phía poller** — `da37240` (test)
3. **Task 3: phía /health, biên ngưỡng, sáu mutation** — `e82245a` (test)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Sai giả định trong test của chính plan: `getCursor` trả `undefined`, không phải `null`**
- **Found during:** Task 2 (Test 5)
- **Issue:** Test viết `expect(store.getCursor('registrations')).toBeNull()` đỏ với `expected undefined to be null`.
- **Fix:** Sửa test (`?? null`), không sửa mã: `LocalStore.getCursor` trả `undefined` khi chưa có con trỏ và đó là hành vi đã có.
- **Files modified:** `mirror-request/test/db-poller-status.test.ts`
- **Commit:** `da37240`

### Bổ sung ngoài plan (additive, không đổi hành vi plan)

- **Test 5b** (đường có dòng mới stamps `lastSuccessAt`) và hai mutation **x1** (bỏ điểm đóng dấu thứ hai) và **x2** (bỏ cả hai phép gán `pollerState`). Lý do: không có chúng, điểm đóng dấu thứ hai và hai trạng thái tắt có thể bị xoá mà cả bộ vẫn xanh — đúng loại gate "trông như bằng chứng" của D-05.
- **MUT-OBS-ii** chạy ở hai dạng. Plan viết "chuyển việc đóng dấu vào `.then()`"; dạng nguyên văn đỏ 6/9 test (ii-move) nên không cô lập được điều gate canh. Dạng thêm-một-dòng (đỏ 3/9, trong đó Test 2 là ca then chốt) được dùng làm mutation chính; cả hai được ghi.
- **Test 1 của Task 1** (đóng dấu nhánh 0 dòng) cần `createRequire` nên được hoãn sang Task 2 đúng như plan cho phép ("hoãn Test 1 sang Task 2 và ghi rõ trong SUMMARY"); nó là Test 1 của `db-poller-status.test.ts`.
- `HealthReport.ingestion` chỉ xuất hiện khi poller được truyền (spread có điều kiện), nên body của mọi fixture cũ không đổi.

**Total deviations:** 1 auto-fixed (test), 4 bổ sung additive. **Impact:** không đổi phạm vi; không file nào ngoài `files_modified` của plan bị chạm.

## Cổng của plan

- `npm --prefix mirror-request run typecheck` rc 0 (và rc 2 dưới MUT-OBS-vi, đúng ý).
- `npm --prefix mirror-request test`: **113 file / 1318 test**, 1 đỏ lần chạy đầy đủ đầu tiên: `notification-sweep-limit.test.ts` "test 3: one sweep against a hung receiver costs `sweepLimit` requests" với `expected 4 to be 5` (một so sánh đếm yêu cầu có `sleep(30)` trong lúc host tải, file không do plan này sửa). Chạy riêng ba lần liên tiếp: 7/7 xanh cả ba. Không phải một trong ba file chậm đã biết trong plan (`cms-upload-boundary`, `queue-tick-write-transaction`, `notification-sweeper-restart`) nhưng cùng loại (thời gian dưới tải) nên không kết luận là hồi quy; ghi ở đây thay vì sửa (ngoài phạm vi).
- `tsc --outDir <scratch>` (tương đương `npm run build` nhưng không ghi vào `dist/`) rc 0; `git diff --check` sạch.
- Cổng phạm-vi-file so với `18-01 BASE`: `localStore.ts`, `viewHealthProbe.ts`, `queueService.ts`, `agentServer.ts`, `config.ts`, `docs/OPS-RUNBOOK.md` không đổi (cả commit lẫn working tree). `MIGRATIONS` vẫn 20 (không chạm `localStore.ts`).

## Environment observations (không do plan này gây ra, không đổi)

Hai số baseline của D-03 không khớp lúc bắt đầu, đo TRƯỚC khi sửa gì và không đổi sau đó:
- `pm2 jlist` trả bốn tiến trình `client-v2.0` (x2) và `server_v2` (x2), không phải `[]`. Không có tiến trình nào tên `mirror-request`/`extension-service`; dường như là dự án khác trên cùng host. Plan này không chạy `pm2 start/restart/resurrect`.
- `mirror-request/data/backups/` có **19** file, không phải 23 như D-03. Plan này không chạm thư mục đó. Đáng để người dùng xem lại D-03/D-07 của Phase 13 (gate đếm 23).

## Issues Encountered

- `.planning/state.json`, `.planning/STATE.md` bẩn sẵn và `.planning/milestone.lock` chưa theo dõi từ trước plan (công cụ GSD, D-04): báo, không revert.

## Known Stubs

None.

## Threat Flags

None — bề mặt mới duy nhất là khoá `ingestion` (ba scalar) trên body `/health`, đã nằm trong T-18-01 và được Test 6/7/15 canh.

## User Setup Required

None.

## Next Phase Readiness

18-02/18-03 không phụ thuộc kết quả này. OBS-04 chưa quan sát được trên production (service DOWN tới QUE-06); `D5`/`D6` ở khối `coverage` là hai điểm còn cho `/gsd-verify-work`.

## Self-Check: PASSED

- FOUND: `mirror-request/test/db-poller-status.test.ts`, `mirror-request/test/health-ingestion.test.ts`, `.planning/phases/18-agent-transport/18-01-MEASUREMENTS.md`, `mirror-request/src/ingestion/dbPoller.ts`, `mirror-request/src/ops/healthRoute.ts`
- FOUND commits: `8d6cac0`, `da37240`, `e82245a`
