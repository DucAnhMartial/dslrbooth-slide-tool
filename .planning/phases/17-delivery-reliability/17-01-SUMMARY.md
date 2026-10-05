---
phase: 17-delivery-reliability
plan: 01
subsystem: notifications
tags: [health, observability, retry, sqlite, test-harness, egress-gate, obs-03, not-03]

requires:
  - phase: 14-durability-integrity
    provides: "LocalStore.ingestRegistration() và khuôn test trên LocalStore thật ở file tạm; db:backup làm điểm hồi phục"
provides:
  - "GET /health: NOTIFY_WEBHOOK_URL rỗng -> status 'degraded' + đúng một cảnh báo hằng nói không ảnh nào được gửi cho ai (OBS-03); photoDelivery vẫn còn"
  - "healthRoute.ts: khối comment mở bằng 'OBS-03 reverses' trích nguyên văn lập luận bị đảo, gắn D-05 và audit H9"
  - "config.ts: NOTIFY_MAX_RETRIES 2->6, NOTIFY_RETRY_BASE_DELAY_MS 1000->5000 (5/10/20/40/80/160 s = 315 s, 7 attempt) (NOT-03)"
  - "mirror-request/test/helpers/loopbackOnlyFetch.ts: cổng egress D-01 ở tầng mã cho cả phase, bọc globalThis.fetch, ném lỗi cho host ngoài tập đóng, so khớp bằng Set.has"
  - "mirror-request/test/notification-retry-window.test.ts: 8 test trên LocalStore thật + http.Server thật ở 127.0.0.1, hai instance chia một store, control cấu hình cũ, số học cửa sổ, D-03 hành vi, claim chéo hai dòng"
  - "Bốn khoá knob của phase khai báo ở config.ts + types.ts + .env.example: NOTIFY_SWEEP_LIMIT (17-02), ALERT_WEBHOOK_URL (17-03), HEALTH_RECONCILE_GRACE_MS và HEALTH_RECONCILE_LOOKBACK_MS (17-04)"
  - "17-MEASUREMENTS.md: hai mục đầu đã điền, ba mục còn lại là placeholder ghi plan nào điền"
affects: [17-02, 17-03, 17-04, 17-05]

actuals:
  tokens: 11673   # chars/4 trên các dòng thêm vào của diff 6ca8713..HEAD (46692 ký tự, gồm MEASUREMENTS)
  tasks: 3
  commits: 4      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 6ca8713d5289fb14d5bc18ca1ef82d23864970e8
plan_head_after: ec9caecba8d59ff77e3937d251e7d14562050762

tech-stack:
  added: []
  patterns:
    - "cổng egress bọc globalThis.fetch, không phải opts.fetchImpl, vì attemptDelivery() chỉ truyền { timeoutMs } nên không có đường inject; bọc ở đó phủ cả hai đường ra mạng"
    - "so khớp allow-list bằng thuộc tập đóng (Set.has), không startsWith/includes: 127.0.0.1.evil.com thoả cả hai phép lỏng"
    - "đảo một lập luận có chủ đích bằng một comment tại chỗ trích nguyên văn câu bị đảo, nêu vì sao ca này là ngoại lệ, gắn định danh quyết định"
    - "test chống PASS giả: mutation thủ công trên mã thật (nới predicate, bỏ WHERE, đổi phép khớp) và xác nhận test đỏ"

key-files:
  created:
    - mirror-request/test/helpers/loopbackOnlyFetch.ts
    - mirror-request/test/notification-retry-window.test.ts
    - .planning/phases/17-delivery-reliability/17-MEASUREMENTS.md
  modified:
    - mirror-request/src/ops/healthRoute.ts
    - mirror-request/test/health-endpoint.test.ts
    - mirror-request/src/config.ts
    - mirror-request/src/types.ts
    - mirror-request/.env.example

key-decisions:
  - "Cảnh báo OBS-03 là chuỗi hằng không nội suy, và tránh các từ name/email/phone/guest/jobId/photoUrl: test 'carries no guest-identifying field' kiểm chuỗi con trên body đã serialise nên một chữ 'guest' trong cảnh báo sẽ làm nó đỏ"
  - "Test 'carries no guest-identifying field' nay chạy cho CẢ HAI trạng thái URL: cảnh báo OBS-03 chỉ tồn tại khi URL rỗng nên chỉ kiểm trạng thái đã cấu hình thì không bao giờ đọc nó"
  - "Test 6 kéo dueAt của dòng đã delivered về quá khứ giữa hai sweep, vì đo được rằng mệnh đề dueAt <= ? một mình đã chặn claim của A, nên không có bước này nới status IN (...) vẫn để test xanh"
  - "Mỗi test dựng NotificationService bằng 'new NotificationService(' trực tiếp với loopbackUrl(...) làm tham số thứ ba, không qua một factory: cổng của plan đếm theo khối it( và việc dựng nào nhận store/URL nào cần thấy ngay trong test phụ thuộc vào nó"
  - "Chú thích config.ts về NOTIFY_CLAIM_LEASE_MS nói lease chỉ cần vượt MỘT attempt (hai fetch tuần tự, tối đa 20 s), không phải vượt các khoảng retry như plan viết"

patterns-established:
  - "Test overlap hai-sweep phải có HAI dòng mà snapshot giao nhau; một dòng không bao giờ làm claimNotification() được gọi lần hai"
  - "Mọi URL webhook trong test đi qua loopbackUrl() và là tham số thứ ba tường minh; không bao giờ qua getConfig()"

requirements-completed: [OBS-03, NOT-03]

coverage:
  - id: D1
    description: "/health nói ra rằng không ảnh nào được gửi khi NOTIFY_WEBHOOK_URL rỗng: status degraded, đúng một cảnh báo hằng, vẫn HTTP 200, phát cả khi notifications.failed là 0, biến mất khi URL có"
    requirement: "OBS-03"
    verification:
      - kind: unit
        ref: "mirror-request/test/health-endpoint.test.ts#warns that no photo is delivered to anyone when NOTIFY_WEBHOOK_URL is empty"
        status: pass
      - kind: unit
        ref: "mirror-request/test/health-endpoint.test.ts#drops the OBS-03 warning and reads \"configured\" once NOTIFY_WEBHOOK_URL is set"
        status: pass
      - kind: integration
        ref: "mirror-request/test/health-endpoint.test.ts#serves the OBS-03 warning through the real express route, still with HTTP 200"
        status: pass
    human_judgment: false
  - id: D2
    description: "Comment đảo lập luận tường minh ở healthRoute.ts (mở bằng 'OBS-03 reverses', trích nguyên văn, gắn D-05)"
    requirement: "OBS-03"
    verification:
      - kind: other
        ref: "node gate Task 1 trên healthRoute.ts: indexOf('OBS-03 reverses'), cụm trích đúng một lần, D-05, nhánh if trước 'return {', photoDelivery còn"
        status: pass
    human_judgment: false
  - id: D3
    description: "Cửa sổ retry mặc định 6 x 5000 ms = 315 s trên 7 attempt; dòng sống sót qua receiver chết-rồi-sống, được gửi đúng một lần với hai sweep chồng nhau, trên LocalStore thật"
    requirement: "NOT-03"
    verification:
      - kind: integration
        ref: "mirror-request/test/notification-retry-window.test.ts#test 1 (tracer)"
        status: pass
      - kind: integration
        ref: "mirror-request/test/notification-retry-window.test.ts#test 3: the default schedule is 5/10/20/40/80/160 s"
        status: pass
      - kind: integration
        ref: "mirror-request/test/notification-retry-window.test.ts#test 6"
        status: pass
    human_judgment: true
    rationale: "Production không có receiver nên cửa sổ không quan sát được ở đó, và test không chạy outage trong thời gian thật (receiver chết 3 request, baseDelayMs 5 ms ở test 1). Còn một câu hỏi vận hành test không trả lời được: .env của production có pin NOTIFY_MAX_RETRIES/NOTIFY_RETRY_BASE_DELAY_MS hay không (không đọc được)."
  - id: D4
    description: "Cổng egress loopbackOnlyFetch: chặn cả hai đường egress, khớp bằng tập đóng, header nêu hai giới hạn"
    verification:
      - kind: integration
        ref: "mirror-request/test/notification-retry-window.test.ts#test 0 và test 7"
        status: pass
    human_judgment: false
  - id: D5
    description: "Bốn khoá knob của phase khai báo ở config.ts, types.ts, .env.example kèm tên plan tiêu thụ; 17-MEASUREMENTS.md hai mục đầu"
    verification:
      - kind: other
        ref: "node gate Task 3 (KNOB OK, MEASUREMENTS OK)"
        status: pass
    human_judgment: false

duration: 8min
completed: 2026-10-05
status: complete
---

# Phase 17 Plan 01: OBS-03 + NOT-03 Summary

**`/health` lần đầu nói ra rằng không khách nào nhận được ảnh khi `NOTIFY_WEBHOOK_URL` rỗng (trạng thái production đang ở), cửa sổ retry đi từ 3 s lên 315 s trên 7 attempt mà không đổi một ký tự SQL, và một cổng egress `loopbackOnlyFetch` bọc `globalThis.fetch` chặn cả hai đường ra mạng của `attemptDelivery()` cho mọi test của phase.**

## Performance

- **Duration:** 8 phút
- **Started:** 2026-10-05T05:18:19Z
- **Completed:** 2026-10-05T05:27Z
- **Tasks:** 3 (Task 1 theo TDD: một commit RED rồi một commit GREEN)
- **Files:** 8 (3 tạo, 5 sửa; gồm cả `17-MEASUREMENTS.md`)

## Accomplishments

- **OBS-03 (tracer).** Nhánh `if (!deps.config.NOTIFY_WEBHOOK_URL)` đứng trước khối `return` của `buildHealthReport()`, đẩy một chuỗi hằng vào `warnings`; `status` chuyển `degraded`, HTTP vẫn 200, `photoDelivery` vẫn là `disabled`. Cảnh báo phát cả khi `notifications.failed` là 0 — đó chính là lỗ H9. Comment mở bằng `OBS-03 reverses`, trích nguyên văn câu bị đảo (đúng một lần trong file), gắn D-05. Test cũ `does not treat a deliberately disabled photo delivery as a fault` đã bị **xoá**, không skip.
- **NOT-03.** `NOTIFY_MAX_RETRIES` 2 -> 6, `NOTIFY_RETRY_BASE_DELAY_MS` 1000 -> 5000. Ba mệnh đề `WHERE` và `notificationService.ts` không đổi (`git diff` rỗng trên hai thứ đó). Tám test trên `LocalStore` thật + `http.Server` thật ở `127.0.0.1`.
- **Cổng egress.** `loopbackOnlyFetch.ts` ném lỗi cho mọi host ngoài `Set(['127.0.0.1','localhost','[::1]'])`, chặn cả đích không parse được, đếm `allowedCount`/`blockedCount`, chỉ ghi host (không ghi đường dẫn) vào `blockedHosts`. Test 0 chứng minh hai chiều; test 7 chứng minh suốt file chỉ có bốn lần từ chối cố ý.
- **Hợp đồng knob.** Bốn khoá khai ở `config.ts` + `types.ts` + `.env.example`, mỗi comment nêu plan tiêu thụ.
- **Suite:** 105 file / 1215 test xanh (baseline 104 / 1204: +1 file, +11 test). `typecheck` exit 0.

## Task Commits

| Task | Commit | Nội dung |
|---|---|---|
| 1 RED | `317fb60` | test: xoá test cũ, mặc định `makeDeps()` thành URL loopback, thêm 4 test OBS-03 (3 đỏ như kỳ vọng) |
| 1 GREEN | `366e9d6` | feat: nhánh cảnh báo + comment đảo lập luận |
| 2 | `0ba7d02` | feat: cửa sổ retry, helper egress, `notification-retry-window.test.ts` |
| 3 | `ec9caec` | feat: bốn khoá knob, `.env.example`, `17-MEASUREMENTS.md` |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Test 6 của plan không bắt được "predicate claim bị nới" như plan khẳng định**
- **Found during:** Task 2, mutation check (nới `status IN (...)` của `claimNotification()` thêm `'delivered'` rồi chạy test)
- **Issue:** Test xanh với predicate đã bị nới. Nguyên nhân đo được: `saveNotification()` không đụng `dueAt` khi không được đưa giá trị, nên dòng `delivered` giữ mốc lease mà claim của B đã ghi (`now_B + 60 s`); `now` của sweep A chốt trước claim của B nên `dueAt <= ?` **một mình** làm claim của A trên `r2` trả `false`. Mệnh đề `status` không bao giờ là thứ nói "không".
- **Fix:** thêm bước (3b) kéo `dueAt` của `r2` về `1` (trạng thái mọi dòng `delivered` đạt tới khi lease hết hạn) giữa bước B và bước A, kèm comment giải thích. Xác nhận sau sửa: nới `status IN` làm test đỏ (`expected [ …(3) ] to deep equally contain { jobId: 'job-t6b', result: false }`); bỏ `WHERE` của `enqueueNotification()` làm test 4 đỏ (`expected 'pending' to be 'delivered'`).
- **Files modified:** `mirror-request/test/notification-retry-window.test.ts`
- **Commit:** `0ba7d02`

**2. [Rule 2 - Missing critical] Test "no guest-identifying field" chỉ kiểm trạng thái URL đã cấu hình**
- **Found during:** Task 1 (sau khi mặc định `makeDeps()` đổi sang URL loopback, cảnh báo OBS-03 không còn nằm trong body mà test serialise, nên test xanh một cách rỗng với đúng thứ nó phải canh)
- **Fix:** chạy cho cả hai trạng thái URL, và thêm `@` và `fotoshare` vào danh sách chuỗi cấm (Test 4 trong `<behavior>` đòi hai thứ này).
- **Files modified:** `mirror-request/test/health-endpoint.test.ts`
- **Commit:** `317fb60`

**3. [Rule 1 - Stale plan text] Plan viết "NOTIFY_CLAIM_LEASE_MS 60 s vẫn lớn hơn mọi khoảng"**
- **Found during:** Task 2, khi viết comment ở `config.ts`
- **Issue:** sai: khoảng retry cuối là 160 s > 60 s. Lease chỉ cần vượt MỘT attempt (hai fetch tuần tự, mỗi cái bị chặn bởi `NOTIFY_FETCH_TIMEOUT_MS` = 10 s, tối đa 20 s); retry ghi `dueAt` riêng khi được lưu. Hành vi không sai, chỉ lập luận trong plan sai.
- **Fix:** comment trong `config.ts` ghi lập luận đúng. `NOTIFY_CLAIM_LEASE_MS` không đổi.
- **Commit:** `0ba7d02`

### Chênh lệch nhỏ so với plan (không phải sửa lỗi)

- Test 4 tự dựng dòng riêng thay vì dùng lại dòng của Test 1 (độc lập thứ tự chạy).
- Ở Test 6, test `await` một promise `r1InFlight` (receiver báo đã nhận request của `r1`) **trước** khi chạy B, thay vì sau; vẫn không dùng timer, và `expect` ở bước (3) vẫn còn. Làm vậy để A chắc chắn đang đỗ trong fetch thật khi B bắt đầu.
- Thêm test 7 (suốt file chỉ có bốn lần từ chối cố ý) và một khẳng định ở test 3 rằng lần fail thứ bảy là terminal (đủ 7 attempt).
- Plan nói "hai file test"; thực tế chỉ có **một** file test mới (`notification-retry-window.test.ts`), helper không phải test. Suite thành 105 file / 1215 test.
- `tsc` của dự án (`npm run typecheck`) chỉ bao `src/**`, nên không kiểm test và helper. Tôi chạy một `tsc --noEmit` riêng (tsconfig tạm ở scratchpad, không commit) trên ba file test: không lỗi.

**Total deviations:** 3 sửa tự động (1 Rule 1 test sai tiền đề, 1 Rule 2, 1 plan text cũ). **Impact:** deviation 1 là quan trọng: nếu không có nó, test "chốt thật của tiêu chí 1" sẽ xanh với predicate đã nới.

## Sự cố trong quá trình làm: một mutation check đã gửi request thật ra ngoài

Khi kiểm helper có thật sự chặn không, tôi tạm đổi phép khớp thành `host.startsWith('127.') || host === 'localhost'`. Với phép khớp lỏng đó, Test 0 gọi `fetch('http://127.0.0.1.evil.com/x')` và request **đã đi qua** helper tới DNS/mạng thật. Không có dữ liệu khách nào trong đó (đó là URL thăm dò cố định, không phải `photoUrl` hay webhook của khách) nên D-01 không bị vi phạm, nhưng đó là một request thật tới một host ngoài do chính tôi gây ra. Helper đã được khôi phục nguyên trạng ngay sau đó (so với bản sao: `HELPER_RESTORED`); không lặp lại phép thử này. Bài học cho mutation check kế tiếp: đừng làm yếu cổng egress rồi chạy test thăm dò có host thật; chặn bằng cách khác (ví dụ mutation trên bản sao với `127.0.0.1.evil.com` thay bằng host `.invalid`).

## Issues Encountered

- **Không đọc được `.env` của production** (hook chặn secret; không lách). Hệ quả: không biết `NOTIFY_MAX_RETRIES`/`NOTIFY_RETRY_BASE_DELAY_MS` có bị pin ở đó hay không. Chặn trên: cả hai khoá không có trong `.env.example` cũ nên khả năng thấp, và vì `NOTIFY_WEBHOOK_URL` rỗng nên cửa sổ retry hiện không chạy. `.env.example` nay liệt kê hai khoá để operator thấy khi đặt receiver.
- **`NOTIFY_WEBHOOK_URL` rỗng là lời người dùng xác nhận (2026-10-05), không phải số đo của tôi.** `17-MEASUREMENTS.md` ghi đúng nguồn.
- Cổng Task 2 đếm `new NotificationService(` theo từng khối `it(` nên tôi viết literal tại mỗi chỗ dùng thay vì một hàm dựng chung.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới ngoài `<threat_model>` của plan. Cảnh báo OBS-03 là chuỗi hằng (T-17-04). Helper chỉ thay `globalThis.fetch` trong tiến trình test và tự khôi phục ở `afterAll`.

## Cổng của plan (kết quả)

| Cổng | Kết quả |
|---|---|
| `health-endpoint.test.ts` | 19 test xanh |
| Cổng tĩnh test cũ đã xoá / không URL `https:` trong `deps` | OK |
| Cổng `healthRoute.ts`: `OBS-03 reverses`, câu trích đúng 1 lần, `D-05`, nhánh `if` trước `return {`, `photoDelivery:` còn | OK |
| `pm2 jlist` không có `mirror-service` | `[]` |
| `notification-retry-window.test.ts` | 8 test xanh |
| Cổng helper + hai instance + `store.claimNotification` | OK (`pair=2`, 9 lần `new NotificationService(`) |
| Cổng config: `retries=6 base=5000 tong=315000` | OK |
| Cổng D-03: ba mệnh đề `WHERE` nguyên văn trên mã đã lọc comment | OK; `git diff` trên `src/state` và `src/notifications` rỗng |
| Cổng knob (bốn khoá x ba file + plan tiêu thụ) | OK |
| Cổng `17-MEASUREMENTS.md` | OK |
| `.sqlite` 196608 / `-wal` 0 / `data/backups/` 23 | OK (đo lại sau khi chạy cả suite) |
| `queued=136 queued_retries=0 total_retries=98 failed=6` | OK |
| `npm --prefix mirror-request run typecheck` | exit 0 |
| `npm --prefix mirror-request test` | 105 file / 1215 test, xanh |

## Next Phase Readiness

17-02 đọc `NOTIFY_SWEEP_LIMIT`; 17-03 đọc `ALERT_WEBHOOK_URL`; 17-04 đọc hai khoá `HEALTH_RECONCILE_*`; cả ba test của 17-02 và script đo của 17-05 có thể `import { installLoopbackOnlyFetch }` từ `test/helpers/loopbackOnlyFetch.ts`. Lưu ý cho người dùng khi deploy: `/health` sẽ `degraded` cho tới khi đặt `NOTIFY_WEBHOOK_URL` (ghi trong `17-MEASUREMENTS.md`).

## Self-Check: PASSED

- FOUND: `mirror-request/test/helpers/loopbackOnlyFetch.ts`
- FOUND: `mirror-request/test/notification-retry-window.test.ts`
- FOUND: `.planning/phases/17-delivery-reliability/17-MEASUREMENTS.md`
- FOUND commits: `317fb60`, `366e9d6`, `0ba7d02`, `ec9caec` (`git rev-list --count 6ca8713..ec9caec` trả 4, đúng bốn commit mã của plan)
