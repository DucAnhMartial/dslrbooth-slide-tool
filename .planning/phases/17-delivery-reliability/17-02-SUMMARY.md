---
phase: 17-delivery-reliability
plan: 02
subsystem: notifications
tags: [sqlite, sweep-limit, operator-requeue, reconciliation, index, egress-gate, not-04, cms-08, obs-01, obs-02]

requires:
  - phase: 17-delivery-reliability
    provides: "NOTIFY_SWEEP_LIMIT (config.ts/types.ts/.env.example) và test/helpers/loopbackOnlyFetch.ts từ 17-01"
  - phase: 14-durability-integrity
    provides: "npm run db:backup (VACUUM INTO, readonly) làm cách duy nhất tạo bản copy production; MIGRATIONS 20 entry"
provides:
  - "LocalStore.getDueNotifications(now, limit): ORDER BY attempts ASC, dueAt ASC LIMIT ? vô điều kiện, limit vô nghĩa kẹp về 1 (NOT-04)"
  - "NotificationService.sweepLimit đọc opts.sweepLimit ?? config.NOTIFY_SWEEP_LIMIT và truyền vào store; localStore.ts không bao giờ chứa NOTIFY_SWEEP_LIMIT"
  - "LocalStore.requeueFailedNotification(jobId): boolean — đường duy nhất failed -> retrying, WHERE jobId = ? AND status = 'failed' AND photoUrl IS NOT NULL, không gửi gì (CMS-08 nửa store, cho 17-05)"
  - "LocalStore.listFailedNotifications(limit): cờ hasPhotoUrl, không bao giờ trả photoUrl (CMS-08, cho 17-05)"
  - "LocalStore.countCompletedWithoutNotification / countCompletedWithoutEventPhoto / countResolvedPendingPrintsWithoutPhotoUrl (fromMs, toMs bắt buộc, cửa sổ nằm trong WHERE) và countCompletedWithUnknownCompletionTime() (cổng fail-closed) (OBS-01/OBS-02 nửa store, cho 17-04)"
  - "idx_queue_job_status_completed_at (PARTIAL, WHERE status = 'completed') trong createIndexes()"
  - "17-MEASUREMENTS.md mục NOT-04: 50 s thay 200 s, 33/20/12/0 trên cửa sổ 2026-08 và 0/0/0/0 trên cửa sổ mặc định, đo trên bản copy db:backup"
affects: [17-03, 17-04, 17-05]

actuals:
  tokens: 13925   # chars/4 trên các dòng thêm vào của diff 5e4c487..HEAD trong mirror-request/ và .planning/phases/ (55701 ký tự, gồm MEASUREMENTS)
  tasks: 3
  commits: 5      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 5e4c487a9729047203a8485a0a44764d75bcc260
plan_head_after: 5c7d5da8895fc49a6503b5d3a9de3c9cdf27346a

tech-stack:
  added: []
  patterns:
    - "limit đi vào store qua tham số, kẹp trong store: không NaN/Infinity/<1 nào biến thành 'không giới hạn'"
    - "store giả phải tôn trọng tham số mới: TypeScript cho hàm ít tham số hơn assignable nên một fake cũ im lặng bỏ qua limit"
    - "cửa terminal-row writer có predicate hẹp nhất có thể, và test so TỪNG CỘT (SELECT *, gồm updatedAt) trước/sau trên mọi status bị cấm"
    - "index thêm cho truy vấn chậm phải partial nếu nó có thể bị planner chọn cho một truy vấn nóng khác cùng cột dẫn"
    - "mutation thủ công trên mã thật cho mỗi khẳng định test; ghi test nào đỏ"

key-files:
  created:
    - mirror-request/test/notification-sweep-limit.test.ts
    - mirror-request/test/notification-operator-requeue.test.ts
    - mirror-request/test/health-reconciliation-queries.test.ts
  modified:
    - mirror-request/src/state/localStore.ts
    - mirror-request/src/notifications/notificationService.ts
    - mirror-request/test/notification-sweeper-claim.test.ts
    - mirror-request/test/local-store-persistence.test.ts
    - .planning/phases/17-delivery-reliability/17-MEASUREMENTS.md

key-decisions:
  - "Index idx_queue_job_status_completed_at là PARTIAL (WHERE status = 'completed'), không phải (status, completed_at) thuần như plan viết: bản thuần làm planner chuyển getQueueLength() của nhịp 4 Hz sang nó và test/queue-length-count.test.ts đỏ"
  - "Cận thời gian của test 3 (NOT-04) là 12 x fetchTimeoutMs, không phải 6 x như plan: 6 x đo được là flaky (361 ms so với 360 ms); phép khẳng định chính xác là số request = 5"
  - "local-store-persistence.test.ts truyền limit 1000 tường minh ở 8 lời gọi: limit nay bắt buộc và undefined bị kẹp về 1, nên không thể bỏ trống"
  - "Test cross-claim hai instance của CMS-08 (test 6b) kéo dueAt của dòng đã delivered về quá khứ giữa hai sweep, theo bài học của 17-01, và đã mutation-check"
  - "Cửa sổ đối chiếu mặc định 24 giờ lùi / 5 phút grace được ghi vào MEASUREMENTS để 17-04 tiêu thụ; nhưng cấu hình thật vẫn là của 17-04 (HEALTH_RECONCILE_*)"

patterns-established:
  - "Mọi test của phase đều cài installLoopbackOnlyFetch() ở beforeAll và có một test cuối khẳng định blockedCount === 0"

requirements-completed: [NOT-04]

coverage:
  - id: D1
    description: "getDueNotifications() có LIMIT ? vô điều kiện, ORDER BY attempts ASC, dueAt ASC; một vòng sweep với receiver treo sinh đúng sweepLimit request; khách attempts=0 đứng đầu; không starvation"
    requirement: "NOT-04"
    verification:
      - kind: integration
        ref: "mirror-request/test/notification-sweep-limit.test.ts#test 1, 2, 3, 4, 5"
        status: pass
    human_judgment: false
  - id: D2
    description: "requeueFailedNotification chỉ chạm dòng failed có photoUrl; dòng delivered/pending/retrying/sending và failed không photoUrl không đổi MỘT CỘT NÀO; jobId lạ không tạo dòng; sweep chồng nhau của hai instance sau requeue cho đúng 1 request mỗi dòng"
    requirement: "CMS-08"
    verification:
      - kind: integration
        ref: "mirror-request/test/notification-operator-requeue.test.ts#test 1..6b"
        status: pass
    human_judgment: false
  - id: D3
    description: "listFailedNotifications trả hasPhotoUrl, không trả photoUrl, tôn trọng và kẹp limit"
    requirement: "CMS-08"
    verification:
      - kind: unit
        ref: "mirror-request/test/notification-operator-requeue.test.ts#test 7"
        status: pass
    human_judgment: false
  - id: D4
    description: "Bốn phép đọc đối chiếu có cửa sổ bắt buộc ở cả hai cận, cổng fail-closed cho completed_at NULL, index được planner dùng, không cột mới"
    requirement: "OBS-01"
    verification:
      - kind: unit
        ref: "mirror-request/test/health-reconciliation-queries.test.ts#test 1..8"
        status: pass
      - kind: other
        ref: "17-MEASUREMENTS.md: 33/20/12/0 và 0/0/0/0 trên bản copy db:backup"
        status: pass
    human_judgment: false
  - id: D5
    description: "OBS-02 nửa store: đếm pending_print resolved + photo_url IS NULL trong cửa sổ resolved_at"
    requirement: "OBS-02"
    verification:
      - kind: unit
        ref: "mirror-request/test/health-reconciliation-queries.test.ts#test 5"
        status: pass
    human_judgment: false

duration: 25min
completed: 2026-10-05
status: complete
---

# Phase 17 Plan 02: NOT-04 + store half của CMS-08, OBS-01, OBS-02 Summary

**`getDueNotifications()` có `LIMIT ?` vô điều kiện và đưa khách chưa thử lần nào lên trước hàng retry (200 s thành 50 s), `requeueFailedNotification()` là cửa duy nhất từ `failed` về `retrying` và không thể chạm một dòng `delivered`, và bốn phép đọc đối chiếu có cửa sổ bắt buộc cho 33/20/12/0 trên bản copy production tháng Tám và 0/0/0/0 trên cửa sổ hôm nay.**

## Performance

- **Duration:** khoảng 25 phút
- **Tasks:** 3 (Task 2 và Task 3 theo TDD: mỗi task một commit RED rồi một commit GREEN; Task 1 một commit, xem Deviations)
- **Files:** 9 (3 tạo, 6 sửa; gồm `17-MEASUREMENTS.md`)

## Accomplishments

- **NOT-04.** Ba mệnh đề `WHERE` không đổi một ký tự; `ORDER BY attempts ASC, dueAt ASC LIMIT ?` nằm bên ngoài chúng. `Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : 1` kẹp trong store, nên `0`, `-3`, `NaN`, `Infinity` và `undefined` đều ra đúng 1 dòng. Một sweep với 20 dòng đến hạn và một `http.Server` thật không bao giờ trả lời sinh đúng 5 request.
- **CMS-08 nửa store.** `UPDATE ... WHERE jobId = ? AND status = 'failed' AND photoUrl IS NOT NULL`, ghi `status`, `attempts = 0`, `dueAt`, `updatedAt`; không chạm `lastError`/`photoUrl`; không có `fetch`. `listFailedNotifications()` trả `hasPhotoUrl` thay vì URL.
- **OBS-01/OBS-02 nửa store.** Bốn phép đọc, cửa sổ trong `WHERE`, hai tham số bắt buộc, không overload không-cửa-sổ. `createIndexes()` có index thứ năm và header đổi "four" thành "five".
- **Đo trên bản copy.** Hai lần chạy `db:backup` (lần hai sau khi đổi index sang partial): `[33,20,12,0]` ở cửa sổ phủ 2026-08, `[0,0,0,0]` ở cửa sổ mặc định; `/tmp/p17-obs-*` đã xoá cả hai lần.
- **Suite:** 108 file / 1240 test xanh (baseline sau 17-01: 105 / 1215, tức +3 file, +25 test). `typecheck` exit 0.

## Mutation check (bắt buộc theo ghi chú của người giao việc)

Mỗi lần: sửa mã thật, chạy file test, phải đỏ, rồi khôi phục (so `cmp` với bản sao). Cuối cùng cả suite xanh trên mã đã khôi phục.

| Mutation | Test đỏ |
|---|---|
| `ORDER BY` về `dueAt ASC` thuần | test 3, 4, 5 của `notification-sweep-limit` |
| bỏ phép kẹp limit | test 2 |
| `NotificationService` bỏ qua `sweepLimit` (truyền 20) | test 3 (thời gian 1757 ms, 20 request) |
| `requeueFailedNotification` nới sang `'delivered'` | test 2 và 6a của `notification-operator-requeue` |
| bỏ `photoUrl IS NOT NULL` khỏi cửa requeue | test 4 |
| **`claimNotification()` nới `status IN (...)` thêm `'delivered'`** | **test 6b** (đúng câu hỏi người giao việc nêu: test cross-claim có thật sự đỏ không — có, vì nó kéo `dueAt` của `r2` về quá khứ giữa hai sweep; xem dưới) |
| bỏ cận trên của `countCompletedWithoutNotification` | test 2 |
| bỏ cận dưới | test 1 và 3 |
| mở `status` sang `failed/no_photo/queued` | test 4 |
| bỏ `photo_url IS NULL` | test 5 |
| bỏ index | test 8 |

Một mutation không sạch: `LIMIT ?` đổi thành `LIMIT 1000` làm 6 test đỏ nhưng vì lỗi bind (còn một tham số thừa), không phải vì hành vi; mutation hai (kẹp) và ba (service) là bằng chứng thật cho limit.

Về test cross-claim: tôi áp dụng đúng bài học của 17-01 từ đầu. Test 6b của `notification-operator-requeue.test.ts` có hai dòng, hai instance, và gọi `store.saveNotification({ jobId: r2, status: 'delivered', attempts: 1, dueAt: 1 })` giữa sweep B và sweep A. Không có bước đó mệnh đề `dueAt <= ?` một mình đã chặn A và `status IN` không bao giờ là thứ nói "không". Tôi chưa chạy riêng biến thể "không kéo dueAt" cho test này, vì 17-01 đã đo đúng hiện tượng đó trên cùng cơ chế; bằng chứng của tôi là biến thể CÓ kéo dueAt đỏ khi nới predicate.

## Task Commits

| Task | Commit | Nội dung |
|---|---|---|
| 1 | `fc3a970` | feat: `LIMIT ?` + `ORDER BY attempts ASC, dueAt ASC`, `sweepLimit`, fake store tôn trọng limit, `notification-sweep-limit.test.ts` |
| 2 RED | `38b8f65` | test: `notification-operator-requeue.test.ts` (8 đỏ, test 8 xanh) |
| 2 GREEN | `6814047` | feat: `requeueFailedNotification()`, `listFailedNotifications()` |
| 3 RED | `01dc8d5` | test: `health-reconciliation-queries.test.ts` (8 đỏ, test 9 xanh) |
| 3 GREEN | `5c7d5da` | feat: bốn phép đọc, index partial, mục đo trong `17-MEASUREMENTS.md` |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Index `(status, completed_at)` thuần làm đỏ `test/queue-length-count.test.ts` và đổi kế hoạch của truy vấn nóng nhất**
- **Found during:** Task 3, chạy cả suite (không phải lúc chạy file test của task)
- **Issue:** `SELECT COUNT(*) FROM queue_job WHERE status = 'queued'` (`getQueueLength()`, nhịp 4 Hz) chuyển từ `idx_queue_job_status_queued_at` sang `idx_queue_job_status_completed_at`, vì nó là một index covering thứ hai cùng cột dẫn. Chi phí tương đương (vẫn `SEARCH`) nhưng test ghim tên index và truy vấn nóng nhất của service đổi kế hoạch vì một index thêm cho truy vấn mỗi phút.
- **Fix:** index thành PARTIAL, `ON queue_job (status, completed_at) WHERE status = 'completed'`. Đo lại 4 kế hoạch (`count queued`, `next queued`, `queued list`, `position`): cả bốn dùng lại `idx_queue_job_status_queued_at`; hai phép đọc mới vẫn dùng index mới (đo trên bản copy). Test không sửa; không cần nới một khẳng định nào.
- **Đây là lệch khỏi chữ DDL của plan** (plan viết `queue_job (status, completed_at)` thuần). Nếu người dùng muốn index thuần thì phải nới `test/queue-length-count.test.ts` thành chấp nhận hai tên index; tôi không làm điều đó vì sửa một khẳng định cho test xanh là việc của người dùng.
- **Files modified:** `mirror-request/src/state/localStore.ts`, `17-MEASUREMENTS.md`
- **Commit:** `5c7d5da`

**2. [Rule 1 - Bug] Cận thời gian của test 3 (NOT-04) trong plan là flaky**
- **Found during:** Task 1, lặp 6 lần test sau khi xanh
- **Issue:** plan đòi `elapsed <= 6 x fetchTimeoutMs` = 360 ms. Đo 2/6 lần đỏ với `expected 361 to be less than or equal to 360`; mỗi dòng tốn thêm ~12 ms cho ghi SQLite nên 5 x 60 = 300 ms cộng overhead đã sát trần.
- **Fix:** trần thành `12 x fetchTimeoutMs` (720 ms), là điểm giữa của "có chặn" (~5 x) và "không chặn" (20 x = 1200 ms). Khẳng định chính xác vẫn là `received === 5`. Sau sửa: 8 lần liên tiếp xanh; mutation "service truyền 20" vẫn làm nó đỏ.
- **Files modified:** `mirror-request/test/notification-sweep-limit.test.ts`
- **Commit:** `fc3a970`

**3. [Rule 3 - Blocking] 8 lời gọi `store.getDueNotifications(now)` trong `test/local-store-persistence.test.ts`**
- **Found during:** Task 1 (tìm mọi chỗ gọi sau khi đổi chữ ký)
- **Issue:** file này không nằm trong `files_modified`. `typecheck` không phủ `test/` nên không báo; nhưng `limit` bị bỏ trống sẽ bị kẹp về 1 lúc chạy, và các test đó chạy trên một DB chia sẻ nhiều dòng.
- **Fix:** truyền `1000` tường minh ở cả 8 chỗ. Không dùng tham số mặc định (một mặc định là một đường để chạy với limit không ai chọn).
- **Files modified:** `mirror-request/test/local-store-persistence.test.ts`
- **Commit:** `fc3a970`

### Chênh lệch nhỏ so với plan (không phải sửa lỗi)

- **Task 1 không có commit RED riêng.** Tôi viết mã SQL rồi mới viết test, nên "RED" của Task 1 được chứng minh bằng mutation (bảng trên), không bằng một commit đỏ. Task 2 và Task 3 làm đúng RED -> GREEN.
- Plan dự đoán fake store sẽ "đỏ" vì tham số `limit` mới. Đã nói trong đề bài là sẽ không, và đúng vậy; `MultiRowFakeStore` được sửa để tôn trọng cả `limit`, phép kẹp và `ORDER BY`. `FakeStore` trong `test/notification-retry-count.test.ts` vẫn có chữ ký một tham số (nó chỉ có một dòng nên bỏ qua `limit` không làm nó nói dối); các fake `getDueNotifications: () => [...]` trong `notification-service.test.ts` và `notification-fetch-timeout.test.ts` cũng để nguyên.
- Test 5 trong `<behavior>` của plan viết "vòng kế tiếp chọn 5 dòng `attempts = 2`". Điều đó chỉ đúng khi nhóm `attempts = 1` còn đang backoff (dueAt tương lai), đúng với cách `attemptDelivery()` thực sự ghi; test mô hình hoá đúng như thế. Nếu nhóm đó đã đến hạn lại, `attempts ASC` sẽ chọn nó trước, và đó là hành vi mong muốn chứ không phải starvation.
- Số baseline trong plan (`104/1204`, `96/1143`) cũ; baseline thật sau 17-01 là 105 / 1215.
- Số dòng `getConfig`/`CONFIG.` của `localStore.ts` đo lại: 2 và 22, không tăng. `NOTIFY_SWEEP_LIMIT` không xuất hiện trong file.
- Test 8 của `health-reconciliation-queries.test.ts` (không có trong plan) kiểm index có mặt, được planner chọn cho truy vấn cửa sổ, idempotent sau mở lại, `schema_version` còn đúng 20 dòng/max 20, và `pending_print` không có index thứ hai.
- Lúc đo, `getConfig()` của `LocalStore` đòi bốn khoá không-placeholder; script đo ở scratchpad (không commit) truyền giá trị giả chạy trên máy (`env -i`), từ một cwd là `<workdir>` rỗng. Không dùng giá trị thật nào.

**Total deviations:** 3 sửa tự động (1 Rule 1 quan trọng: index partial; 1 Rule 1 test flaky; 1 Rule 3). **Impact:** deviation 1 là quyết định thiết kế cần người dùng biết.

## Issues Encountered

- **Không có sự cố egress.** `blockedCount === 0` ở cả ba file; `fotoshare.co` và receiver production không bị chạm. Không `pm2`, không crontab, không `data/backups/` (23 file trước và sau), không `cp` DB.
- `db:backup` in `BACKUP_SAME_DEVICE` vì `/tmp` cùng đĩa với DB — đúng cảnh báo cố hữu của OPS-04, không liên quan phép đo.
- Production DB sau cả hai lần backup: `.sqlite` 196608, `-wal` 0. `-shm` đổi mtime/32768 byte do một kết nối readonly mở nó (đã thế từ trước plan này, 17-01 cũng vậy).
- Lần đầu chạy script đo, ts-node không bắt được `getConfig()` vì thiếu bốn khoá; không phải lỗi mã.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới ngoài `<threat_model>` của plan. T-17-05 đến T-17-10 đều có test và mutation tương ứng (bảng trên). `listFailedNotifications()` không trả `photoUrl`.

## Cổng của plan (kết quả)

| Cổng | Kết quả |
|---|---|
| `notification-sweep-limit.test.ts` | 7 test xanh, 8 lần liên tiếp |
| Cổng NOT-04 (LIMIT ?, ORDER BY, WHERE nguyên văn, `getConfig`=2/2 `CONFIG.`=22/22, 0 env, service truyền limit) | OK |
| `notification-operator-requeue.test.ts` | 9 test xanh |
| Cổng CMS-08 store (predicate, không đường gửi riêng, list không trả `photoUrl`) | OK |
| Cổng D-04 (20 entry, version max 20, 20 `ALTER TABLE`) | OK |
| `health-reconciliation-queries.test.ts` | 9 test xanh |
| Cổng OBS-01/02 store (4 phép, cửa sổ trong WHERE, index trong thân `createIndexes()`, header "five") | OK |
| Cổng MEASUREMENTS 17-02 | OK |
| Cổng `/tmp/p17-obs-*` | OK, không còn |
| Cổng baseline file (`.sqlite` 196608, `-wal` 0, `data/backups/` 23) | OK |
| Cổng egress (helper còn dạng cổng; ba file cài ở `beforeAll`, có `blockedCount`, không mở DB production) | OK |
| `npm --prefix mirror-request run typecheck` | exit 0 |
| `npm --prefix mirror-request test` | 108 file / 1240 test, xanh |
| `pm2 jlist` | `[]` |
| Hàng chờ `queued=136 queued_retries=0 total_retries=98`, `notification_record` 6 failed / 5 delivered | không đụng tới (DB production không mở read-write) |

## Next Phase Readiness

17-04 có thể khai bốn phương thức vào interface `HealthDeps.store` và tiêu thụ cửa sổ mặc định 24 giờ / 5 phút (từ `HEALTH_RECONCILE_LOOKBACK_MS`/`HEALTH_RECONCILE_GRACE_MS` của 17-01). 17-05 có thể gọi `requeueFailedNotification()`/`listFailedNotifications()` và route không được có `fetch`. Lưu ý cho 17-04: một cửa sổ `fromMs > toMs` trả 0 (test 7 chốt hành vi của store) — việc đọc nó như cấu hình sai là của 17-04, không phải của store. Lưu ý cho người dùng: index là partial, xem Deviation 1.

## Self-Check: PASSED

- FOUND: `mirror-request/test/notification-sweep-limit.test.ts`, `mirror-request/test/notification-operator-requeue.test.ts`, `mirror-request/test/health-reconciliation-queries.test.ts`
- FOUND commits: `fc3a970`, `38b8f65`, `6814047`, `01dc8d5`, `5c7d5da` (`git rev-list --count 5e4c487..5c7d5da` trả 5)
