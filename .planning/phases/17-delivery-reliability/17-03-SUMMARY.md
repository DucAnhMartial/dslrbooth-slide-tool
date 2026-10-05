---
phase: 17-delivery-reliability
plan: 03
subsystem: ops-alerting
tags: [alert-channel, privacy-boundary, not-05, d-07, viewHealthProbe, egress-gate, mutation-tested]

requires:
  - phase: 17-delivery-reliability
    provides: "17-01: ALERT_WEBHOOK_URL khai ở config.ts/types.ts/.env.example (mặc định rỗng, không fallback); test/helpers/loopbackOnlyFetch.ts"
provides:
  - "viewHealthProbe đọc config.ALERT_WEBHOOK_URL; option đổi tên thành alertWebhookUrl; KHÔNG fallback về khoá webhook ảnh khách"
  - "Dòng warn của nhánh skip nêu khoá MỚI (ALERT_WEBHOOK_URL)"
  - "Header của defaultAlert() mở bằng 'NOT-05 reverses', trích lập luận cũ, giữ nguyên hình dạng fetch, gắn D-07"
  - "test/alert-channel-isolation.test.ts: 9 test, hai http.Server thật ở hai cổng khác nhau, so tập khoá đã sort bằng đẳng thức, hai chiều"
  - "test/view-health-probe.test.ts: suite cũ đổi tên tham số + 6 test mới (alertFn ném lỗi, ER_ACCESS_DENIED, 4 test receiver thật)"
affects: [17-04, 17-05]

actuals:
  tokens: 7673    # chars/4 trên các dòng thêm vào của diff trong mirror-request (30692 ký tự)
  tasks: 2
  commits: 3      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: fe1e4770c33b61d205030e5db52e5da05eb328e2
plan_head_after: 97ccf66f0177695df8bb5de63d374878f1e45481

tech-stack:
  added: []
  patterns:
    - "nạp một bản MỚI của module bằng vi.resetModules() + import() động dưới một môi trường đặt cả hai khoá, để thấy probe/service chọn khoá nào từ config (một fallback kiểu '||' chỉ lộ ra khi cả hai khoá cùng có mặt)"
    - "nhét một khách sentinel (tên, email, photoUrl) vào chính store mà probe dùng: probe nào kéo dữ liệu khách vào alert sẽ đặt chuỗi sentinel lên dây"
    - "mutation test chạy trong bản sao scratch của cây mã (không có .env), không chạm cây làm việc"

key-files:
  created:
    - mirror-request/test/alert-channel-isolation.test.ts
  modified:
    - mirror-request/src/ops/viewHealthProbe.ts
    - mirror-request/test/view-health-probe.test.ts

key-decisions:
  - "Test 'không fallback' (Test 5 của Task 1 trong plan) nằm ở alert-channel-isolation.test.ts (test 6), không ở view-health-probe.test.ts: nó cần nạp module mới dưới env có cả hai khoá, và cần đến hai receiver"
  - "Test 2 (chiều ngược) cũng nạp NotificationService mới dưới env có cả hai khoá, dù URL vẫn truyền tường minh làm tham số thứ ba: để một rò rỉ kiểu config.ALERT_WEBHOOK_URL || this.webhookUrl lộ ra"
  - "Cấm '@' trên thân alert chỉ áp cho ER_VIEW_INVALID và nhánh lệch COUNT; ER_NO_SUCH_USER thật của MySQL mang '<user>'@'<host>' của tài khoản definer nên '@' là hợp lệ ở đó"
  - "Không đánh dấu NOT-05 hoàn tất: 17-04 cũng khai NOT-05 (nửa vận hành: cảnh báo /health khi ALERT_WEBHOOK_URL rỗng)"

requirements-completed: []

coverage:
  - id: D1
    description: "Tính chất (a): alert hệ thống (ER_VIEW_INVALID, ER_NO_SUCH_USER, lệch COUNT) tới một http.Server thật bằng defaultAlert() thật khi khoá webhook ảnh khách là chuỗi rỗng"
    requirement: "NOT-05"
    verification:
      - kind: integration
        ref: "mirror-request/test/view-health-probe.test.ts#NOT-05 (a) — ER_VIEW_INVALID / ER_NO_SUCH_USER / COUNT mismatch arrives"
        status: pass
      - kind: integration
        ref: "mirror-request/test/alert-channel-isolation.test.ts#test 3 (property (a) at the body level)"
        status: pass
    human_judgment: true
    rationale: "Trên production ALERT_WEBHOOK_URL cũng đang rỗng (mặc định): alert vẫn không đi đâu cho tới khi operator đặt khoá. Test chứng minh cơ chế, không chứng minh production có receiver."
  - id: D2
    description: "Tính chất (b), chiều 1: URL ảnh khách không vào kênh alert: bốn khoá chính xác + vắng mặt các chuỗi cấm trên thân thô, receiver ảnh nhận 0, trên cả ba đường phát alert"
    requirement: "NOT-05"
    verification:
      - kind: integration
        ref: "mirror-request/test/alert-channel-isolation.test.ts#test 1 (x3)"
        status: pass
      - kind: other
        ref: "cổng tĩnh Task 1 chiều 1 (viewHealthProbe.ts đã lọc comment không chứa khoá ảnh khách; không '||'/'??' sau ALERT_WEBHOOK_URL)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Tính chất (b), chiều 2: alert không vào kênh ảnh khách: payload ảnh đúng năm khoá, receiver alert nhận 0; hai tập khoá giao đúng ['timestamp']"
    requirement: "NOT-05"
    verification:
      - kind: integration
        ref: "mirror-request/test/alert-channel-isolation.test.ts#test 2 và test 4"
        status: pass
      - kind: other
        ref: "cổng tĩnh Task 1 chiều 2 (notificationService.ts đã lọc comment không chứa ALERT_WEBHOOK_URL)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Không fallback và khoá được đọc đúng là ALERT_WEBHOOK_URL"
    requirement: "NOT-05"
    verification:
      - kind: integration
        ref: "mirror-request/test/alert-channel-isolation.test.ts#test 6 (no fallback) và test 7"
        status: pass
    human_judgment: false
  - id: D5
    description: "Kỷ luật catch không nới; credential MySQL không vào log; dòng skip nêu khoá mới; comment đảo lập luận tường minh"
    verification:
      - kind: unit
        ref: "mirror-request/test/view-health-probe.test.ts#alert function that throws / ER_ACCESS_DENIED_ERROR / when alertWebhookUrl is empty"
        status: pass
      - kind: other
        ref: "cổng tĩnh Task 1: 'NOT-05 reverses' và 'D-07' có mặt trong viewHealthProbe.ts"
        status: pass
    human_judgment: false

duration: 25min
completed: 2026-10-05
status: complete
---

# Phase 17 Plan 03: NOT-05 Summary

**`viewHealthProbe` giờ phát alert hệ thống qua `ALERT_WEBHOOK_URL` riêng, không fallback về kênh ảnh khách; ranh giới "URL ảnh khách không đi qua kênh alert và ngược lại" được giữ bằng bốn phép kiểm (hai cổng tĩnh + hai test hành vi trên hai `http.Server` thật), và mọi phép kiểm tôi dựa vào đã được bẻ thử bằng 16 mutation trên mã đều đỏ.**

## Accomplishments

- **Nguồn URL.** Constructor đọc `opts.alertWebhookUrl ?? config.ALERT_WEBHOOK_URL;` và không có gì sau đó. Field private và option đổi tên thành `alertWebhookUrl`. `app.ts`/`index.ts` không đổi (`createViewHealthProbe(store)` không truyền URL).
- **Dòng skip.** `'View health probe: ALERT_WEBHOOK_URL is not configured; skipping alert'`. Một test khẳng định không dòng warn nào nhắc `NOTIFY_WEBHOOK`.
- **Comment đảo lập luận.** Header của `defaultAlert()` mở bằng `NOT-05 reverses this method's earlier argument (Phase 17, D-07)`, trích lập luận cũ ("rather than inventing a second webhook URL ... Don't Hand-Roll"), nói rõ cái gì vẫn đúng (hình dạng `fetch`, không có `AlertService`; `NOTIFY_FETCH_TIMEOUT_MS` vẫn dùng chung), hai hệ quả khiến phải tách (không alert nào tới khi khoá ảnh rỗng, kể cả `ER_VIEW_INVALID`; URL ảnh khách là bearer credential), `OPS-RUNBOOK` §10 là accepted risk nay thành việc đã làm, và rằng việc không có fallback là có chủ ý.
- **Kỷ luật `catch`** của `runOnce()`/`dispatchAlert()` không đổi một ký tự; thêm test khoá nó lại.
- **Suite:** 109 file / 1255 test xanh (baseline 108 / 1240: +1 file, +15 test). `typecheck` exit 0.

## Task Commits

| Task | Commit | Nội dung |
|---|---|---|
| 1 RED | `f2f6caa` | test: đổi tên tham số, 11 test đỏ (rename bị bỏ qua nên probe rơi về khoá cũ rỗng) |
| 1 GREEN | `76f62d0` | feat: `ALERT_WEBHOOK_URL`, không fallback, comment đảo lập luận, dòng skip |
| 2 | `97ccf66` | test: `alert-channel-isolation.test.ts` (9 test) + sửa kiểu hai chỗ trong suite probe |

## Mutation: mỗi phép kiểm tôi dựa vào đã bị bẻ thử và đỏ

Chạy trong một bản sao scratch của `mirror-request` (không `.env`, `node_modules` symlink), cây làm việc không bị chạm; sau mỗi lần so lại bằng `cmp` với repo. Mọi mutation đỏ **vì hành vi**, không vì lỗi cú pháp hay bind (đã đọc thông điệp assertion từng cái).

| # | Mutation | Phép kiểm đỏ |
|---|---|---|
| A | `ALERT ... \|\| <khoá ảnh>` | test 6 (không fallback) |
| D | fallback chỉ khi option là `''` tường minh | test 6, **probe thứ hai** (probe thứ nhất xanh: nên probe thứ hai có lý do tồn tại) |
| E | probe đọc khoá ảnh thay vì khoá alert | test 1 x3, 3, 6, 7 |
| F | probe không đọc config nào (`?? ''`) | test 1 x3, 3, 7 |
| G | thêm khoá `photoUrl` vào payload | test 1 x3, 3 và test "key set" cũ |
| H | nối `JSON.stringify(getJobRegistration(...))` vào `message` | test 1 x3 (chuỗi sentinel) |
| I | thêm khoá `email` vào payload ảnh | test 2 |
| J | POST ảnh tới `config.ALERT_WEBHOOK_URL \|\| this.webhookUrl` | test 2 |
| K | như J nhưng qua `process.env['ALERT_WEBHOOK'+'_URL']` (né cổng tĩnh) | test 2 |
| K2 | probe fallback qua `process.env['NOTIFY_WEBHOOK'+'_URL']` (né cổng tĩnh chiều 1) | test 6 |
| L | bỏ khoá `mode` (4 khoá) | test 2 |
| T5 | hai receiver dùng chung một cổng | cả 8 test dùng `twoReceivers()` + test 5 (ném lỗi, không PASS) |
| N | `dispatchAlert` ném lại sau khi warn | 3 test (suite cũ + test mới + test 500) |
| O | ghi `JSON.stringify(this.dbConfig)` vào dòng warn | test ER_ACCESS_DENIED |
| P | dòng skip nêu lại khoá CŨ | test dòng skip + test 6 |
| Q | bỏ `if (!response.ok) throw` | test receiver trả 500 |

Cổng tĩnh (script tôi chép nguyên văn từ plan, chạy trên bản sao): M1 (`\|\| <khoá ảnh>`), M2 (`?? ''` sau khoá), bỏ `NOT-05 reverses`, bỏ `D-07`, thêm khoá alert vào mã của `notificationService.ts` → đều đỏ đúng thông điệp; thêm khoá alert **chỉ trong comment** của `notificationService.ts` → xanh (bộ lọc comment không chặn quá tay).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Plan gate bị mù] Cổng tĩnh "đã tiêu thụ ALERT_WEBHOOK_URL" xanh khi probe không đọc khoá**
- **Found during:** Task 1, mutation M7 (`config.ALERT_WEBHOOK_URL` -> `config.OTHER`)
- **Issue:** kiểm `strip.indexOf("ALERT_WEBHOOK_URL") < 0` thoả bởi chính chuỗi trong dòng log skip (`'... ALERT_WEBHOOK_URL is not configured ...'`), tức là một probe không đọc khoá nào vẫn qua cổng. Không sửa/nới cổng (theo chỉ dẫn).
- **Fix:** bù bằng test hành vi: test 7 (khoá đặt một mình thì là thứ probe POST tới) và mutation F xác nhận nó đỏ. Cổng giữ nguyên.
- **Files modified:** `mirror-request/test/alert-channel-isolation.test.ts`
- **Commit:** `97ccf66`

**2. [Rule 1 - Plan sai tiền đề] Cấm `@` trên thân alert không đúng cho mọi lỗi MySQL**
- **Found during:** Task 2, khi viết thân thử cho `ER_NO_SUCH_USER`
- **Issue:** thông điệp thật của MySQL cho `ER_NO_SUCH_USER` là `The user specified as a definer ('<user>'@'<host>') does not exist` — chứa `@`. Plan cấm `@` trên mọi thân alert.
- **Fix:** `@` bị cấm trên đường `ER_VIEW_INVALID` và đường lệch COUNT; với `ER_NO_SUCH_USER` chỉ cấm bốn chuỗi còn lại và sentinel. Ghi rõ trong comment đầu file.
- **Commit:** `97ccf66`

**3. [Rule 2 - Missing critical] Test chiều ngược lại không thấy được rò rỉ qua config**
- **Found during:** Task 2, thiết kế mutation J/K
- **Issue:** `NotificationService` import tĩnh đọc config lúc import; nếu env alert chỉ đặt sau đó, một rò rỉ `config.ALERT_WEBHOOK_URL || ...` không bao giờ lộ.
- **Fix:** test 2 nạp NotificationService mới sau khi đặt env có cả hai khoá (URL vẫn truyền tường minh làm tham số thứ ba). J và K đỏ.
- **Commit:** `97ccf66`

### Chênh lệch nhỏ so với plan

- Các test hành vi 1-3 của Task 1 (receiver thật cho ba đường alert) nằm trong `view-health-probe.test.ts`; Test 5 của Task 1 (không fallback) nằm ở `alert-channel-isolation.test.ts` (test 6), vì nó cần nạp module mới dưới env hai khoá.
- Khách sentinel (`Sentinel Guest`, `sentinel@example.invalid`, photoUrl `.jpg` ở host `fotoshare.example`) nằm trong chính store mà probe dùng, và `Sentinel`/`SENTINEL`/`sentinel` nằm trong danh sách chuỗi cấm. Plan không đòi; thêm vì một alert không bao giờ chạm store thì mutation H mới có thứ để lộ.
- `tsc` của dự án chỉ bao `src/**`. Tôi chạy một `tsc --noEmit` riêng (tsconfig ở scratchpad, không commit) trên hai file test: còn lỗi `TS1470` (`import.meta`, đã có sẵn ở suite cũ) và `TS2835` (import động thiếu đuôi), đều do cấu hình tạm, không phải lỗi kiểu của test; hai lỗi `.includes` trên `never` thật sự đã sửa.
- Plan nói đổi tên tham số làm suite cũ đỏ "ở 6 chỗ"; thực tế có 3 chỗ dùng tên (`makeProbe`, test skip, `makeProbe` của audit); phần còn lại đỏ vì rơi về khoá cũ.

**Total deviations:** 3 sửa tự động (2 Rule 1, 1 Rule 2). **Impact:** deviation 1 quan trọng nhất: một cổng của plan xanh với một probe không đọc khoá nào; chỉ test hành vi mới bắt được.

## Issues Encountered

- **Giới hạn thật của phép kiểm, không đóng:** các test chứng minh không nhánh nào HÔM NAY đưa trường khách vào `AlertPayload.message`. Chúng **không** chứng minh một `err.message` MySQL tương lai không chứa dữ liệu hàng. Quan sát đo được: `ER_NO_SUCH_USER` đã mang tên tài khoản definer (`'user'@'host'`) lên receiver alert. Đó là tài khoản backend, không phải khách, nhưng nó cho thấy `message` là nội dung do upstream sinh. Giữ nguyên trong `flagged_assumptions`, **không** nâng thành "đã đóng".
- **Cổng tĩnh chiều 1 có thể bị né bằng nối chuỗi** (K2 trong bảng trên). Cổng tĩnh chặn trường hợp phổ biến; test 6 là thứ bắt trường hợp bị né. Không có cách chặn một mã cố tình né bằng grep.
- **Production:** `ALERT_WEBHOOK_URL` mặc định rỗng, nên **hôm nay vẫn không alert hệ thống nào tới ai** (trước plan này cũng vậy, vì khoá ảnh rỗng). Plan không làm mất alert nào đang chạy nhưng tạo một im lặng mới có thể bị quên; 17-04 thêm cảnh báo `/health` cho nó. Cho tới khi 17-04 xong và operator đặt khoá, tính chất (a) đúng ở mức cơ chế, chưa đúng ở mức vận hành.
- **Không đọc `.env` của production** (hook chặn). Các test chạy với cwd `mirror-request` nên `dotenv` nạp `.env` thật; mọi URL trong test đều là tham số tường minh hoặc đặt bằng `process.env` trước khi nạp module, và cổng egress kết thúc với `blockedCount === 0` (assert ở `afterAll` của cả hai file). Mutation chạy ở scratch không có `.env`.
- **Ngoài phạm vi, không sửa:** L7 (`ViewHealthProbe` không tự tắt khi `DB_USER` rỗng, trái với `DBPoller`). Đang sửa chính file này nhưng giữ ngoài diff của NOT-05.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới ngoài `<threat_model>`. T-17-11/12/14 được giảm bằng các phép kiểm và mutation ở trên; T-17-13 (im lặng sau khi tách) được giao cho 17-04.

## Cổng của plan (kết quả)

| Cổng | Kết quả |
|---|---|
| `test/view-health-probe.test.ts` | 31 test xanh |
| Cổng tĩnh Task 1 (hai chiều, không fallback, `NOT-05 reverses`, `D-07`) | OK |
| `typecheck` | exit 0 |
| `test/alert-channel-isolation.test.ts` | 9 test xanh |
| Cổng Task 2 (URL loopback/`.example`/`.invalid`, bind `127.0.0.1`, không DB production, có `sort()`) | OK |
| `npm --prefix mirror-request test` | 109 file / 1255 test xanh |
| `pm2 jlist` | `[]` |
| `.sqlite` 196608 / `-wal` 0 / `data/backups/` 23 file (`find -type f`) | không đổi; DB production không bị mở |
| egress | `blockedCount === 0` ở cả hai file |

## Next Phase Readiness

17-04 đọc `config.ALERT_WEBHOOK_URL` để thêm cảnh báo `/health` khi rỗng và sẽ đóng nốt NOT-05 (nửa vận hành). `docs/OPS-RUNBOOK.md` §10 chưa sửa (DOC-04, Phase 19) và đang lệch với mã: nó vẫn ghi alert dùng chung khoá ảnh.

## Self-Check: PASSED

- FOUND: `mirror-request/test/alert-channel-isolation.test.ts`
- FOUND: `mirror-request/src/ops/viewHealthProbe.ts` (đã sửa), `mirror-request/test/view-health-probe.test.ts` (đã sửa)
- FOUND commits: `f2f6caa`, `76f62d0`, `97ccf66` (`git rev-list --count fe1e477..97ccf66` trả 3)
