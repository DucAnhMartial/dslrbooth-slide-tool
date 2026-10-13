---
phase: 15-photo-pipeline-integrity
plan: 04
subsystem: photo-pipeline
tags: [photo-sweeper, image-url-retry, bounded-window, fail-closed, limit-in-sql, inflight, unref, mutation-evidence]

requires:
  - phase: 15-photo-pipeline-integrity
    provides: "15-02: PhotoAssetStore.fetchAndStore, PHOTO_ROUTE_PREFIX, image_url = URL CDN khi tai bytes loi"
  - phase: 15-photo-pipeline-integrity
    provides: "15-03: PhotoAssetStore.deleteFor (go moi duoi cua mot jobId khi xoa hang)"
provides:
  - "LocalStore.getEventPhotosNeedingImageUrl(eventId, fromMs, toMs, limit, localPrefix): hai can captured_at va LIMIT ? deu TRONG chuoi SQL, safeLimit ep ve >=1, predicate 'image_url NULL hoac NOT LIKE tien to local', event_id = ? de dung chi muc"
  - "QueueService.resolveAndStorePhotoImage(jobId, shareUrl, opts?): ham chung DUY NHAT cua chuoi resolve -> tai -> ghi file -> dat image_url, public, nhan opts.timeoutMs qua seam"
  - "createPhotoImageSweeper(deps), resolveSweepWindow(now, minAge, lookback), PHOTO_SWEEP_RESOLVE_TIMEOUT_MS (10 s), photoSweepLogger"
  - "Bon khoa .env PHOTO_SWEEP_INTERVAL_MS / _LIMIT / _MIN_AGE_MS / _LOOKBACK_MS (30000 / 5 / 10000 / 7200000), duoc ghim trong vitest.config.ts"
affects: [15-05, 15-07, deploy-production-env, operator-runbook]

actuals:
  tokens: 11357
  tasks: 3
  commits: 6
plan_head_before: 3a057fef137852411fda4739b9a42a6ae64a1a53
plan_head_after: 69d4e03d6bd6eaab670a6437a3ee73dc0bb5af63

tech-stack:
  added: []
  patterns:
    - "Sweeper theo khuon NotificationService: timer unref() + clearInterval trong stop(), co sweeping, try/catch RIENG cho tung hang, nhung ham doc cua so la mot ham thuan resolveSweepWindow tra null khi cua so khong quan sat duoc"
    - "Cua so hai can bat buoc nam TRONG WHERE, ca hai can bao gom (>= va <=); LIMIT ? vo dieu kien trong chuoi, gia tri vo nghia bi ep ve 1 chu khong bi bo"
    - "Tien to route di qua THAM SO (LIKE ... ESCAPE) tu index.ts, khong import vao LocalStore"

key-files:
  created:
    - mirror-request/src/photos/photoImageSweeper.ts
    - mirror-request/test/photo-image-sweeper.test.ts
    - .planning/phases/15-photo-pipeline-integrity/15-04-MEASUREMENTS.md
    - .planning/phases/15-photo-pipeline-integrity/deferred-items.md
  modified:
    - mirror-request/src/state/localStore.ts
    - mirror-request/src/queue/queueService.ts
    - mirror-request/src/index.ts
    - mirror-request/src/config.ts
    - mirror-request/src/types.ts
    - mirror-request/.env.example
    - mirror-request/vitest.config.ts

key-decisions:
  - "Sweep goi QueueService.resolveAndStorePhotoImage, cung ham ma duong chup goi (hai cho goi trong queueService.ts, ca hai doi sang ten moi, van khong await). Sweeper khong chua SQL, khong import config, khong goi setEventPhotoImageUrl"
  - "Predicate la 'NULL hoac khong bat dau bang tien to local', khong chi NULL: 15-02 dat image_url = URL CDN khi tai bytes loi, nen predicate chi-NULL khong bao gio thu lai dung dong can thu lai nhat"
  - "Ham tinh cua so la resolveSweepWindow (thuan, xuat khau), ba dieu kien rieng (!isFinite(from), !isFinite(to), to <= from); sweep() return truoc moi lan doc, ghi MOT dong warn o chu ky khong hop le dau tien roi ha xuong debug cho toi khi cua so hop le tro lai"
  - "Timeout cua duong sweep la hang so PHOTO_SWEEP_RESOLVE_TIMEOUT_MS = 10 s (khong them khoa .env thu nam: plan chot dung bon khoa)"
  - "Bon mac dinh PHOTO_SWEEP_* la SUY LUAN (audit 30 s, NOTIFY_SWEEP_LIMIT, RESOLVE_TIMEOUT_MS + bien, lookback 2 gio), khong phai phep do: image_url IS NULL la 0/23 hom nay"
  - "Khong sua PhotoAssetStore de don file khac duoi khi ghi de: ngoai files_modified cua plan, va sweep chi chon hang chua co local image_url nen can mot bat thuong moi xay ra (ghi o deferred-items.md)"

patterns-established:
  - "Ca ben trong cua so can ca hai phia 'bang' (>= / <=) va 'lech 1 ms', cung mot bai, voi now tiem duoc co dinh va le (…123) de mot buoc lam tron lo ra"
  - "Mot mutation chi lam ca NaN do (khong lam ca cua so rong do) moi chung minh nhanh isFinite; mot mutant tuong duong phai duoc GHI la tuong duong chu khong duoc bo di"

requirements-completed: [PHO-04]

coverage:
  - id: D1
    description: "Mot event_photo co image_url NULL (hoac URL CDN do tai bytes loi) nam trong cua so duoc dien lai trong MOT chu ky sweep, qua chinh ham ma duong chup dung"
    requirement: PHO-04
    verification:
      - kind: integration
        ref: "mirror-request/test/photo-image-sweeper.test.ts#Test 1, Test 3, Test 4, Test 5 (LocalStore va QueueService that)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Cua so [windowFrom, windowTo] dung toi mot mili-giay o ca hai can, mot dong 3 ngay tuoi khong bao gio duoc quet, phep tinh la so nguyen ms (=== tren hai so quan sat duoc)"
    requirement: PHO-04
    verification:
      - kind: unit
        ref: "mirror-request/test/photo-image-sweeper.test.ts#Test 6, Test 7, Test 8, Test 14 + MUT-P04-i, MUT-P04-v"
        status: pass
    human_judgment: false
  - id: D3
    description: "LIMIT ? nam trong chuoi SQL va thuc su cat; gia tri vo nghia (0, -3, NaN) bi ep ve 1 chu khong bi bo"
    requirement: PHO-04
    verification:
      - kind: unit
        ref: "mirror-request/test/photo-image-sweeper.test.ts#Test 9, Test 10 + MUT-P04-ii"
        status: pass
    human_judgment: false
  - id: D4
    description: "Cua so rong, dao hoac NaN lam sweep TAT (khong doc, mot dong warn nen ten hai khoa), khong bao cao 'khong co gi'; nhanh isFinite la nhanh rieng"
    requirement: PHO-04
    verification:
      - kind: unit
        ref: "mirror-request/test/photo-image-sweeper.test.ts#Test 11 (rong, dao, ba ca NaN, warn mot lan) + MUT-P04-iii (do o ba ca NaN, ca rong van xanh)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Vong doi: sweeper thuc su duoc start() trong khoi khoi dong va stop() trong shutdown cua index.ts; timer unref (quan sat truc tiep hasRef), start() hai lan mot timer, stop() that su dung lai"
    requirement: PHO-04
    verification:
      - kind: integration
        ref: "mirror-request/test/photo-image-sweeper.test.ts#Test 2 va ba ca 'lifecycle' + MUT-P04-vi, vii, viii; cong tinh LIFECYCLE OK"
        status: pass
    human_judgment: false
  - id: D6
    description: "Hai chu ky chong nhau khong resolve trung mot job (inFlight) va mot hang hong khong dung chu ky"
    requirement: PHO-04
    verification:
      - kind: unit
        ref: "mirror-request/test/photo-image-sweeper.test.ts#Test 12, Test 13 + MUT-P04-iv(a)"
        status: pass
    human_judgment: false
  - id: D7
    description: "SC3 tren DU LIEU THAT: image_url IS NULL la 0/23 hom nay, nen sweep khong co viec nao tren DB hien tai va SC3 chi duoc chung minh bang du lieu dung. Bon mac dinh PHOTO_SWEEP_* la suy luan chua duoc do tren booth that"
    requirement: PHO-04
    verification: []
    human_judgment: true
    rationale: "Khong test tu dong nao tao ra duoc quan sat tren du lieu san xuat; 15-VERIFICATION.md phai chep dung dieu nay. Cach kiem chung sau trien khai nam trong 15-04-MEASUREMENTS.md."

duration: 21min
completed: 2026-10-13
status: complete
---

# Phase 15 Plan 04: Image-URL re-resolve sweep (PHO-04, H8) Summary

**Một sweeper theo khuôn `NotificationService` (chu kỳ 30 s, `LIMIT` 5, cửa sổ `captured_at` hai cận bắt buộc nằm trong `WHERE`, `inFlight` theo `jobId`, timer `unref()`) nay điền lại `image_url` cho những ảnh mà lần resolve đầu bỏ lỡ — chọn cả hàng `NULL` lẫn hàng mang URL CDN do tải bytes lỗi — bằng đúng hàm `QueueService.resolveAndStorePhotoImage` mà đường chụp dùng, và tự TẮT kèm một dòng cảnh báo khi cửa sổ rỗng hay là `NaN`.**

## Performance

- **Duration:** 21 phút (09:32:51Z bắt đầu, 09:53:57Z kết thúc phần mã)
- **Tasks:** 3 (Task 1 là `tracer tdd`, Task 2 là `auto tdd`, Task 3 là `auto`)
- **Files:** 11 (4 tạo mới, 7 sửa; không tính SUMMARY này và STATE/ROADMAP)
- **Suite đầy đủ:** 121 file / 1460 test xanh và tiến trình thoát (baseline ở BASE: 120 / 1433; cộng một file mới, +27 test); `tsc --noEmit` exit 0

## Accomplishments

- `LocalStore.getEventPhotosNeedingImageUrl`: `captured_at >= ?` và `captured_at <= ?` (bao gồm cả hai đầu), `event_id = ?` (chỉ mục `idx_event_photo_event_captured` mở đầu bằng cột đó), `(image_url IS NULL OR image_url NOT LIKE ? ESCAPE '\')`, `ORDER BY captured_at DESC`, `LIMIT ?` vô điều kiện trong chuỗi với `safeLimit` kẹp theo đúng công thức `getDueNotifications`. Tiền tố route đi **qua tham số** (không import vào `LocalStore`) và được thoát cho `LIKE`.
- `QueueService.resolveAndStorePhotoImage(jobId, shareUrl, opts?)`: đổi `private resolvePhotoImageUrl` thành method public giữ nguyên thân hàm 15-02, chỉ thêm `opts?.timeoutMs` xuống seam `resolveImageUrl` (kiểu seam và `bindImageUrlResolver` nhận cùng chữ ký mới). Hai chỗ gọi trong đường chụp (ảnh của khách đã đăng ký, ảnh walk-in) đổi tên và vẫn `void`, không `await`.
- `photoImageSweeper.ts`: không SQL, không import `config.ts`, không gọi `setEventPhotoImageUrl`. `resolveSweepWindow` (hàm thuần, xuất khẩu) trả `null` khi cửa sổ không quan sát được; `sweep()` return **trước** mọi lần đọc. Một `try/catch` riêng cho từng hàng; `inFlight.delete` trong `finally` của từng hàng; log của hàng hỏng chỉ mang `jobId` (thông điệp lỗi có thể chứa URL). Đường sweep truyền `timeoutMs: 10_000` thay cho 4 s của đường chụp.
- `index.ts`: dựng sweeper sau `queue`, `photoSweeper.start()` cạnh `notifier.start()`, `photoSweeper.stop()` cạnh `notifier.stop()`; `resolveAndStore` là `queue.resolveAndStorePhotoImage`, `localPrefix` là `PHOTO_ROUTE_PREFIX`.
- Bốn khoá `PHOTO_SWEEP_*` ở `config.ts` / `types.ts` / `.env.example` (với hai ràng buộc `MIN_AGE > 4 s` và `LOOKBACK > MIN_AGE` viết ra) và được ghim trong `vitest.config.ts`.
- Bằng chứng mutation: tám mutation (bốn của plan, bốn thêm), mỗi cái đỏ ở một **assertion**, khôi phục `git checkout --`, `cmp` sạch. `MUT-P04-iii` đỏ **chỉ ở ba ca NaN**, hai ca cửa sổ rỗng/đảo vẫn xanh (đúng điều plan dặn). Một mutation (`MUT-P04-iv` biến thể b) **không đỏ** và được ghi là mutant tương đương (xem Deviations).

## Task Commits

1. **Task 1 (tracer): slice dọc PHO-04** - `0c10c0f` (test, RED) → `90b2442` (feat, GREEN)
2. **Task 2: biên cửa sổ, `LIMIT`, fail-closed, `inFlight`** - `8bbb9ac` (test, RED: chỉ ca "warn một lần") → `585b4e8` (feat, GREEN) → `36a2adc` (docs: bằng chứng mutation, hai phần dư, `deferred-items.md`)
3. **Task 3: `.env.example`, pin test, vòng đời sạch** - `69d4e03` (chore)

**Plan metadata:** commit `docs(15-04)` ngay sau SUMMARY này, rồi commit STATE/ROADMAP/REQUIREMENTS.

## Decisions Made

- **Predicate mở rộng, không chỉ `IS NULL`.** Đây là quyết định đã nằm trong `15-CONTEXT.md` § Claude's Discretion 2 và được Test 4 khẳng định: hàng URL CDN được chọn, hàng đã trỏ `/photos/...` thì không.
- **Hàm cửa sổ thuần, đứng đầu file.** `resolveSweepWindow` chứa cả ba điều kiện và là nơi duy nhất `Number.isFinite` xuất hiện; vì nó đứng trước mọi lần nhắc `getEventPhotosNeedingImageUrl` trong văn bản nên cổng thứ tự văn bản của plan đúng với thứ tự chạy thật chứ không bị uốn cho vừa.
- **Timeout 10 s của đường sweep là hằng số** (`PHOTO_SWEEP_RESOLVE_TIMEOUT_MS`), không phải khoá thứ năm: plan chốt đúng bốn khoá. Một chu kỳ tuần tự có thể kéo dài tới `LIMIT x (10 s + 15 s)`; cờ `sweeping` chặn chu kỳ chồng nên chu kỳ 30 s không nhân đôi lời gọi, nhưng nghĩa là trong tình huống mạng xấu thật, hiệu quả cadence dài hơn 30 s.
- **Một dòng `warn`, sau đó `debug`.** Nhánh fail-closed chạy mỗi chu kỳ; cờ boolean trong closure reset khi cửa sổ hợp lệ trở lại, nên một cấu hình sửa rồi hỏng lại sẽ cảnh báo lại.
- **Ghi đè khác đuôi không được xử lý ở đây** (hand-off của 15-03). Sweep chỉ chọn hàng chưa có `image_url` local, tức hàng thường chưa có file local; ghi đè cần một bất thường. Sửa nó nằm ở `fetchAndStore` của 15-02, ngoài `files_modified` của plan này; ghi ở `deferred-items.md`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Một lời gọi `sweep()` từ timer có thể thành unhandled rejection**
- **Found during:** Task 1 (đối chiếu với `NotificationService`, nơi `void this.sweep()` không có `.catch`)
- **Issue:** nếu `getActiveEventId()` hoặc cửa sổ ném trước `await` đầu tiên, `sweep()` từ chối và `void sweep()` trong timer biến nó thành unhandled rejection của cả tiến trình; kho SQLite đóng giữa `shutdown()` là một đường thật tới đó.
- **Fix:** timer gọi `sweep().catch(...)` với một dòng `warn`; riêng lần đọc ứng viên có `try/catch` trả về im lặng một chu kỳ (Test 13b).
- **Files modified:** `mirror-request/src/photos/photoImageSweeper.ts`
- **Commit:** `90b2442`

**2. [Rule 3 - Blocking] Cổng thứ tự văn bản "nhánh fail-closed trước lần đọc" không thể thoả nếu interface `PhotoSweepStore` đứng đầu file**
- **Found during:** Task 1-2 (đọc cổng `PHO-04 GUARD`)
- **Issue:** cổng so vị trí xuất hiện đầu tiên của `Number.isFinite(` với vị trí đầu tiên của `getEventPhotosNeedingImageUrl` trong mã đã lọc comment; interface khai báo tên hàm ở đầu file làm cổng đỏ dù thứ tự chạy đúng.
- **Fix:** đưa ba điều kiện vào hàm thuần `resolveSweepWindow` đứng trước, và để interface `PhotoSweepStore` ở cuối file (khai báo interface được hoist). Không uốn mã sai thứ tự cho vừa cổng: thứ tự chạy thật là thứ tự văn bản.
- **Files modified:** `mirror-request/src/photos/photoImageSweeper.ts`
- **Commit:** `90b2442`

**3. [Rule 1 - Bug, trong mô tả mutation của plan] `MUT-P04-iv` "dời việc xoá `inFlight` ra cuối chu kỳ" không làm Test 12 đỏ**
- **Found during:** Task 2 (chạy mutation)
- **Issue:** sweeper `await` từng hàng tuần tự và cờ `sweeping` đã chặn chu kỳ chồng nhau, nên xoá ở `finally` từng hàng hay ở cuối chu kỳ cho cùng một hành vi quan sát được. 24/24 test xanh dưới mutation đó.
- **Fix:** không đổi mã. Chạy thêm biến thể (a) "không bao giờ xoá", đỏ ở assertion (Test 12: `expected "spy" to be called 2 times, but got 1 times`), và ghi biến thể (b) là mutant tương đương ở `15-04-MEASUREMENTS.md`, kèm hệ quả: hôm nay `inFlight` và `sweeping` trùng nhau về tác dụng và test không phân biệt được chúng. Không bịa test giả vờ đo sự khác biệt đó.
- **Commit:** `36a2adc`

### Other deviations

- **Task 3 thêm hai ca ngoài danh sách:** quan sát trực tiếp `hasRef()` của timer thật (thay cho "gate nguồn + ghi lý do" mà plan cho phép, vì đo trực tiếp được) và ca "start lại sau stop". Thêm `MUT-P04-v` (cận trên `<`) và `MUT-P04-vi..viii` ngoài bốn mutation của plan, để cận trên và vòng đời không chỉ được bảo vệ gián tiếp.
- **Hai test timing có sẵn đỏ trong một lần chạy đầy đủ** (không liên quan, không sửa): `notification-sweep-limit.test.ts` "test 3" và `queue-length-count.test.ts` "does not get slower as the queue gets longer". Cả hai xanh khi chạy riêng và ở lần chạy đầy đủ liền sau; ghi ở `deferred-items.md` theo SCOPE BOUNDARY.

**Total deviations:** 3 (1 Rule 2, 1 Rule 3, 1 Rule 1 về mô tả mutation của plan) + 2 test timing có sẵn đã ghi. **Impact on plan:** không đổi phạm vi và không nới luật; deviation 3 là chỗ duy nhất plan khẳng định một mutation đỏ mà đo thực tế cho thấy không.

## TDD Gate Compliance

- **Task 1 (tracer, `tdd="true"`):** RED commit `0c10c0f` (`test(15-04)`) chứa Test 1-5 **và một bản stub của `photoImageSweeper.ts` mà `sweep()` không làm gì**, để test mục tiêu thất bại trên **assertion** (`expected null to be '/photos/x.jpg'`) chứ không phải lỗi import. `gsd_run check tdd-red-evidence` trả `RED_EVIDENCE_OK` / `target_test_failed` (6/7 test đỏ, bản ghi dựng từ báo cáo JSON của vitest sang TAP). Test 3 (hàm chung) đỏ vì `resolveAndStorePhotoImage does not exist` (một `Error`, không phải assertion) nên không dùng làm target. GREEN commit `90b2442` (`feat(15-04)`).
- **Task 2 (`tdd="true"`): RED chỉ có một test, phần còn lại "unexpected GREEN".** Commit `8bbb9ac` thêm Test 6-14; chỉ ca "warn một lần, rồi warn lại sau khi cửa sổ hợp lệ" đỏ (`expected "spy" to be called 1 times, but got 3 times`) vì Task 1 cài nhánh fail-closed theo chữ của Bước 3 (warn mỗi chu kỳ). `RED_EVIDENCE_OK` / `target_test_failed`. GREEN `585b4e8`. Test 6-10, 12-14 xanh ngay khi viết vì hành vi đã có từ Task 1; bằng chứng RED thay bằng **mutation** (`MUT-P04-i..v`) làm đúng các test đó đỏ trên assertion. Không có `refactor(15-04)`.
- **Task 3** là `type="auto"` không `tdd`.

## Tracer Feedback Gate

`HUMAN_VERIFY_MODE=end-of-phase` (mặc định), auto mode tắt, `<verify>` của tracer chỉ có `<automated>`, không `gate="blocking-human"`. Chạy lại toàn bộ `<verify>` của Task 1 từ đầu tới cuối trước khi mở rộng (test mới, bảy file hồi quy, `tsc`, ba cổng tĩnh): xanh. `⚡ Tracer verified end-to-end — expanding`.

## Issues Encountered

- **Bằng chứng trên Node v24.15.0, không phải 20.x** (`engines.node` ghi `20.x`; máy này không có Node 20). Các test ở đây dùng `LocalStore` thật, `better-sqlite3`, timer; rủi ro nhỏ hơn 15-02 nhưng vẫn là runtime khác production.
- **SC3 chưa được quan sát trên dữ liệu thật.** `image_url IS NULL` là 0/23 hôm nay. `15-VERIFICATION.md` phải ghi: SC3 chứng minh bằng dữ liệu dựng, không bằng quan sát sản xuất.
- **Chỉ quét sự kiện active.** Một hàng NULL của sự kiện vừa bị chuyển khỏi active trong cửa sổ lookback không được thử lại; có câu SQL phát hiện bằng tay ở MEASUREMENTS.
- **Cadence thực tế có thể dài hơn 30 s** khi mạng xấu thật: các hàng chạy tuần tự, mỗi hàng tối đa ~10 s (resolve) + 15 s (tải), `LIMIT` 5; `sweeping` chặn chu kỳ chồng.
- **Bốn mặc định là suy luận.** Chưa đo tần suất NULL trên booth đông khách.

## User Setup Required

Không bắt buộc đặt khoá nào: cả bốn khoá `PHOTO_SWEEP_*` có mặc định đúng và không có fail-fast. Plan này không chạy `pm2 restart` và không chạm `mirror-request/data/`. Để sweep chạy ở production cần một lần triển khai lại bình thường (`index.ts` mới đăng ký sweeper). Hai việc còn lại từ 15-02/15-03 vẫn nguyên: bước `chmod` OPS-03 lên `data/photos`, `PHOTO_URL_ALLOWED_HOSTS` bắt buộc ở production.

## Next Phase Readiness

- **15-05 (PHO-06):** sweep điền `image_url`, **không** điền `photo_url`; không làm đổi tín hiệu streak dựng trên `pending_print.photo_url` (ghi trong `15-04-MEASUREMENTS.md` § Quan hệ với PHO-06). Không chạm `/health` ở plan này.
- Việc chờ người dùng, không phải blocker cho mã: backfill 23 ảnh cũ (cố ý ngoài mọi cửa sổ; Open Question 4), sao lưu `data/photos` ra host khác.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới ngoài threat model của plan (không route, không bảng, không gói npm). T-15-15 → Test 8, 9, 10 + `MUT-P04-i/ii/v`; T-15-16 → Test 3 + cổng "sweeper không gọi `setEventPhotoImageUrl`" (sweep đi qua đúng hàm có kiểm soát SSRF của 15-02); T-15-17 → Test 11 (ca NaN tách riêng) + `MUT-P04-iii`. T-15-SC: không cài gói nào.

## Self-Check: PASSED

- File tạo mới tồn tại: `mirror-request/src/photos/photoImageSweeper.ts`, `mirror-request/test/photo-image-sweeper.test.ts`, `15-04-MEASUREMENTS.md`, `deferred-items.md`.
- Commit tồn tại: `0c10c0f`, `90b2442`, `8bbb9ac`, `585b4e8`, `36a2adc`, `69d4e03`; `git rev-list --count 3a057fe..HEAD` = 6 (trước commit SUMMARY).
- `git diff --diff-filter=D --name-only 3a057fe..HEAD` rỗng; `git diff --check` sạch; `git diff --stat -- dslrbooth-agent/ mirror-request/src/display/imageUrlResolver.ts` rỗng; `git status --short` chỉ còn `.planning/STATE.md`, `.planning/state.json` (công cụ GSD ghi) và `.planning/milestone.lock` (có sẵn từ đầu).
- `npm --prefix mirror-request test`: 121 file / 1460 test xanh và thoát; `tsc --noEmit` exit 0; cả tám lệnh `<automated>` kiểu `node -e` của Task 1-3 exit 0.

---
*Phase: 15-photo-pipeline-integrity*
*Completed: 2026-10-13*
