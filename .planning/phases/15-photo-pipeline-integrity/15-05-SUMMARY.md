---
phase: 15-photo-pipeline-integrity
plan: 05
subsystem: photo-pipeline
tags: [health-warning, upload-streak, pho-06, measurement-trap, fail-closed, stateless, no-pii, mutation-evidence]

requires:
  - phase: 15-photo-pipeline-integrity
    provides: "15-04: sweep dien image_url, khong dien photo_url, nen khong doi tin hieu streak dung tren pending_print.photo_url"
provides:
  - "LocalStore.getRecentResolvedPrintPhotoFlags(fromMs, toMs, limit): boolean[] - co 'thieu anh' cua cac dong resolved gan nhat, moi nhat truoc; composite_path IS NOT NULL, hai can va LIMIT ? deu trong chuoi SQL, khong tra jobId"
  - "PHOTO_STREAK_WARNING_PREFIX (export tu healthRoute.ts): mau nhan dang on dinh cua canh bao PHO-06; moi assertion cua suite bam vao no"
  - "Mot canh bao /health moi trong khoi else cua cua so fail-closed, dung cung windowFrom/windowTo, push truoc cau tinh status"
  - "Khoa .env PHOTO_STREAK_THRESHOLD (mac dinh 3), duoc ghim trong vitest.config.ts"
affects: [15-06, 15-07, operator-runbook, deploy-production-env]

actuals:
  tokens: 6284
  tasks: 3
  commits: 6
plan_head_before: 6c1d3ca8ffcddef954ac2a5c55be72e475e159a4
plan_head_after: f6640706181896fa45c05209ad8f09faca116243

tech-stack:
  added: []
  patterns:
    - "Tin hieu /health tinh lai tu mot lan doc SQL moi lan goi, khong co bien nao song ngoai than ham: hai lan poll dong thoi cho cung ket qua"
    - "Interface cua store khai bao CUOI file (PhotoStreakStore, hoisted) de lan nhac ten dau tien cua phep doc nam sau nhanh fail-closed, dung thu tu chay that"
    - "Mot canh bao tu nhan la suy luan: chi noi suy so nguong N, tro toi mot man hinh de xac nhan, khong mo ta man hinh do"

key-files:
  created:
    - mirror-request/test/health-photo-streak.test.ts
    - .planning/phases/15-photo-pipeline-integrity/15-05-MEASUREMENTS.md
  modified:
    - mirror-request/src/state/localStore.ts
    - mirror-request/src/ops/healthRoute.ts
    - mirror-request/src/config.ts
    - mirror-request/src/types.ts
    - mirror-request/.env.example
    - mirror-request/vitest.config.ts
    - mirror-request/test/health-endpoint.test.ts
    - mirror-request/test/health-ingestion.test.ts
    - mirror-request/test/health-reconciliation.test.ts
    - mirror-request/test/db-poller-status.test.ts

key-decisions:
  - "Moi assertion ve PHO-06 bam vao PHOTO_STREAK_WARNING_PREFIX, khong vao warnings.length hay status: OBS-02 da canh bao tren cung du lieu tu job dau tien. Chi Test 6 nhin status, theo chieu nguoc voi cam bay"
  - "Giu rieng OBS-02 va PHO-06 (Open Question 5 chua duoc nguoi dung quyet): gop se pha chinh tinh chat SC5 doi. Test 3 ghi quyet dinh thanh hanh vi co test"
  - "Dong composite_path IS NULL khong duoc dem va cung khong ngat chuoi (Test 4a/4b): no la 'chua tung co slot', khong phai 'chup xong, upload chua ve'"
  - "Nguong khong phai so nguyen >= 1 lam phep kiem TAT kem canh bao rieng, thay vi tra loi im: nguong 0 lam [].every(...) dung va canh bao vang tren bang rong"
  - "PHO-06 khong cho MEA-03: tin hieu chay duoc ma khong co baseline do; cai MEA-03 se them la kha nang MO TA man hinh booth, khong phai kha nang phat hien"
  - "Cau chu OBS-02 khong doi o plan nay; ban giao tuong minh cho 15-06 (Nhanh A sua) va 15-07 (Nhanh B giu nguyen kem ly do)"

patterns-established:
  - "Mot mutation 'go toan bo tin hieu' (MUT-P06-v) chay song song voi mot test viet SAI cach de do xem suite co do dung thu hay khong: test sai van xanh, test dung do"

requirements-completed: [PHO-06]

coverage:
  - id: D1
    description: "Ba dong resolved lien tiep co composite va photo_url NULL sinh dung MOT canh bao PHO-06; hai dong thi khong - ca hai khang dinh theo chuoi rieng, khong theo warnings.length hay status"
    requirement: PHO-06
    verification:
      - kind: integration
        ref: "mirror-request/test/health-photo-streak.test.ts#Test 1, Test 2, Test 3 (LocalStore that) + MUT-P06-i, MUT-P06-v"
        status: pass
    human_judgment: false
  - id: D2
    description: "Dong khong co composite khong duoc dem va khong ngat chuoi; mot dong co photo_url ngat chuoi; canh bao lam status thanh degraded (push truoc cau tinh status)"
    requirement: PHO-06
    verification:
      - kind: integration
        ref: "mirror-request/test/health-photo-streak.test.ts#Test 4a, Test 4b, Test 5, Test 6 + MUT-P06-ii"
        status: pass
    human_judgment: false
  - id: D3
    description: "Khong co trang thai giua hai lan poll: hai lan lien tiep va hai lan dong thoi qua router that cho cung ket qua; tin hieu di theo du lieu"
    requirement: PHO-06
    verification:
      - kind: integration
        ref: "mirror-request/test/health-photo-streak.test.ts#Test 7, Test 8, Test 9 (supertest) + MUT-P06-iii"
        status: pass
    human_judgment: false
  - id: D4
    description: "Cua so rong hoac NaN, va nguong khong hop le, TAT phep kiem kem canh bao noi ro; lan doc khong duoc goi (spy dem 0)"
    requirement: PHO-06
    verification:
      - kind: unit
        ref: "mirror-request/test/health-photo-streak.test.ts#Test 10, Test 11 (lookback NaN, grace NaN), Test 12b + MUT-P06-iv"
        status: pass
    human_judgment: false
  - id: D5
    description: "Van ban canh bao tu nhan la suy luan, tro toi Settings > Sharing Status > Uploads, nen kha nang vo hai, khong mo ta man hinh, khong jobId/URL/chuoi >= 7 chu so; so duy nhat la nguong dang dung"
    requirement: PHO-06
    verification:
      - kind: unit
        ref: "mirror-request/test/health-photo-streak.test.ts#Test 12, Test 13, Test 14 + MUT-P06-vi"
        status: pass
    human_judgment: false
  - id: D6
    description: "Nguong N=3 va gia dinh auto-print TAT la suy luan, khong do tren booth that; chuoi NULL lien tiep dai nhat tren du lieu hien co la 1 nen N=3 khong kich hoat tren lich su. Cau chu 'tro toi Settings > Sharing Status > Uploads' lay tu tai lieu hang va MEA-03 CHUA DO"
    requirement: PHO-06
    verification: []
    human_judgment: true
    rationale: "Khong test tu dong nao tao ra quan sat ty le bao dong gia tren booth dong khach hay xac nhan duong dan menu. Can theo doi /health trong mot su kien that va do MEA-03 cung chuyen booth."

duration: 12min
completed: 2026-10-14
status: complete
---

# Phase 15 Plan 05: Cảnh báo "chụp được, upload không ra" (PHO-06, H10) Summary

**`/health` nay cảnh báo đúng một lần, bằng chuỗi riêng `PHOTO_STREAK_WARNING_PREFIX`, khi N (mặc định 3) dòng `pending_print` gần nhất có composite đều chốt với `photo_url` NULL; cảnh báo nằm trong khối fail-closed, tính lại từ một lần đọc SQL mỗi lần poll, chỉ mang số N, tự nhận là suy luận và chỉ operator tới `Settings → Sharing Status → Uploads`. Và bản ghi chứng minh bằng hai kết quả nguyên văn rằng một test SC5 viết theo `warnings.length` vẫn xanh sau khi gỡ toàn bộ tín hiệu.**

## Performance

- **Duration:** 12 phút (04:36:38Z bắt đầu, 04:48:41Z lúc đo cuối)
- **Tasks:** 3 (Task 1 là `tracer tdd`, Task 2 là `auto tdd`, Task 3 là `auto`)
- **Files:** 12 (2 tạo mới, 10 sửa; không tính SUMMARY này và STATE/ROADMAP)
- **Suite đầy đủ:** 122 file / 1480 test xanh và tiến trình thoát (baseline ở BASE: 121 / 1460; cộng một file mới, +20 test); `tsc --noEmit` exit 0. Hai test timing có sẵn ở `deferred-items.md` không đỏ lần này.

## Accomplishments

- `LocalStore.getRecentResolvedPrintPhotoFlags`: `status = 'resolved' AND composite_path IS NOT NULL AND resolved_at >= ? AND resolved_at <= ? ORDER BY resolved_at DESC LIMIT ?`, `safeLimit` kẹp theo công thức `getDueNotifications`, map `missing` về `boolean`, **không** trả `jobId`. Comment đầu hàm nói ba điều: vì sao có bộ lọc composite (số đo 5/12 dòng `grace` không có composite), vì sao trả dãy chứ không `COUNT`, vì sao không trả id.
- `healthRoute.ts`: `PHOTO_STREAK_WARNING_PREFIX` (export), `photoStreakWarning(threshold)` (chỉ nội suy N), và lần đọc nằm **trong** khối `else` của cửa sổ fail-closed, dùng lại `windowFrom`/`windowTo` đã tính một lần, điều kiện `flags.length === threshold && flags.every(Boolean)`, `push` trước câu tính `status`. Văn bản nêu sự kiện, tự nhận là suy luận (không có API nào hỏi được dslrBooth), nêu khả năng vô hại (khách bỏ đi liên tiếp), chỉ đường `Settings → Sharing Status → Uploads`, và ghi giả định auto-print TẮT. Không mô tả màn hình booth.
- `PHOTO_STREAK_THRESHOLD`: `config.ts` / `types.ts` / `.env.example` (khối comment ba ý, có câu "không phải một số đo") và được ghim trong `vitest.config.ts`; có mặt trong `interface` `deps.config` của `healthRoute`.
- `test/health-photo-streak.test.ts`: 20 test. Mọi khẳng định về PHO-06 dùng `streakWarnings(report)` (lọc theo tiền tố). Test 7-8 đi qua `createHealthRouter` thật bằng supertest, kể cả hai lần gọi đồng thời.
- `15-05-MEASUREMENTS.md`: `15-05 BASE`, sáu mutation `MUT-P06-i..vi`, ba quyết định (N=3 là suy luận, giữ riêng OBS-02 và PHO-06, PHO-06 không chờ MEA-03), và mục bàn giao cho 15-06/15-07 với chuỗi OBS-02 nguyên văn.
- **Cạm bẫy SC5 được đo, không chỉ được nêu.** `MUT-P06-v` gỡ toàn bộ tín hiệu: một test theo `warnings.length`/`status` vẫn `Tests  2 passed (2)`, trong khi Test 1 đỏ (`expected [] to have a length of 1 but got +0`). Ca "hai job" của test sai đúng với cả hai lẫn ba job, tức không phân biệt được hai với ba.

## Task Commits

1. **Task 1 (tracer): slice dọc PHO-06** - `6ec3a93` (test, RED) → `1da2ebd` (feat, GREEN)
2. **Task 2: không trạng thái, fail-closed, văn bản tự nhận** - `6661833` (test) → `07fe7ad` (docs: mutation `MUT-P06-i..v` và ba quyết định)
3. **Task 3: `.env.example`, pin, Test 14, bàn giao** - `8ebc30f` (chore) → `f664070` (docs: bàn giao OBS-02, `MUT-P06-vi`)

**Plan metadata:** commit `docs(15-05)` ngay sau SUMMARY này, rồi commit STATE/ROADMAP/REQUIREMENTS.

## Decisions Made

- **Bám vào tiền tố, không vào `warnings.length`/`status`.** Đây là toàn bộ lý do tồn tại của plan; Test 2 mang một comment một câu nói vì sao nó không nhìn hai thứ đó, và Test 6 là ca duy nhất nhìn `status`, theo chiều ngược lại.
- **Giữ riêng hai cảnh báo (Open Question 5, chưa được người dùng quyết).** Gộp phá chính tính chất SC5 đòi. Với ba job operator thấy hai cảnh báo về cùng dữ liệu: phần dư có ý thức, ghi ở MEASUREMENTS.
- **Dòng không composite "không phải một dòng"**: không đếm và không ngắt chuỗi (Test 4a/4b).
- **Ngưỡng không hợp lệ thì tắt kèm cảnh báo** (xem Deviations, Rule 2).
- **Interface `PhotoStreakStore` khai báo cuối file** để cổng thứ tự văn bản của plan đúng với thứ tự chạy thật (xem Deviations, Rule 3).
- **Không đẩy qua `ALERT_WEBHOOK_URL`, không chạm `dslrbooth-agent/`, không sửa câu chữ OBS-02**: `git diff 6c1d3ca..HEAD` không có dòng nào chạm chuỗi `attributed to the wrong customer`, và diff của `dslrbooth-agent/` rỗng.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug, trong mô tả Test 4 của plan] Test 4 không thể đúng như văn bản của plan**
- **Found during:** Task 1 (viết test)
- **Issue:** Plan viết "bốn dòng `resolved` + `photo_url` NULL, một trong ba dòng gần nhất có `composite_path` NULL → không cảnh báo vì chỉ còn hai dòng đủ điều kiện". Bốn dòng trừ một dòng composite-NULL còn **ba** dòng đủ điều kiện, nên cảnh báo **phải** vang lên. Hai khẳng định của plan mâu thuẫn nhau.
- **Fix:** tách thành hai ca đúng với ý định của plan. Test 4a: ba dòng, một dòng composite-NULL ở giữa → chỉ hai đủ điều kiện → **không** cảnh báo (đây là ca `MUT-P06-ii` làm đỏ). Test 4b: bốn dòng, composite-NULL ở giữa → ba đủ điều kiện → **một** cảnh báo (chứng minh nó "không phải một lần ngắt chuỗi").
- **Files modified:** `mirror-request/test/health-photo-streak.test.ts`
- **Commit:** `6ec3a93`

**2. [Rule 2 - Missing critical] Ngưỡng 0, âm, thập phân hoặc `NaN` làm tín hiệu sai mà trông đúng**
- **Found during:** Task 1 (viết điều kiện cảnh báo)
- **Issue:** `PHOTO_STREAK_THRESHOLD=0` làm `safeLimit` = 1, `flags.length === 0` đúng trên bảng rỗng và `[].every(Boolean)` đúng, nên cảnh báo vang lên mỗi lần poll không có dữ liệu nào; `NaN` thì không bao giờ vang. Cả hai đều là một phép kiểm trả lời mà không quan sát được gì (đúng loại T-15-19 mà plan muốn tránh), và `toNum` không chặn chúng.
- **Fix:** nếu `!Number.isInteger(threshold) || threshold < 1` thì `push` một cảnh báo riêng ("The upload-streak check is disabled: PHOTO_STREAK_THRESHOLD must be a whole number of at least 1 ...") và không gọi lần đọc. Test 12b (bốn ca: `0`, `-2`, `2.5`, `NaN`) khẳng định spy đếm 0, không cảnh báo PHO-06, có cảnh báo "disabled". Cảnh báo này **không** bắt đầu bằng tiền tố PHO-06.
- **Files modified:** `mirror-request/src/ops/healthRoute.ts`, `mirror-request/test/health-photo-streak.test.ts`
- **Commit:** `1da2ebd`, `6661833`

**3. [Rule 3 - Blocking] Cổng thứ tự văn bản "lần đọc sau nhánh fail-closed" không thể thoả nếu `HealthDeps.store` khai báo tên hàm ở đầu file**
- **Found during:** Task 1 (đọc cổng `LAN DOC PHO-06 NAM NGOAI KHOI FAIL-CLOSED`)
- **Issue:** cổng so vị trí xuất hiện đầu tiên của `getRecentResolvedPrintPhotoFlags` (trong mã đã lọc comment) với `Number.isFinite(windowFrom)`; khai báo tên hàm trong `interface HealthDeps.store` ở đầu file làm cổng đỏ dù thứ tự chạy đúng. Cùng loại với deviation 2 của 15-04.
- **Fix:** `store: {...} & PhotoStreakStore`, với `interface PhotoStreakStore` khai báo ở cuối file (interface được hoist, không có chi phí lúc chạy). Không uốn mã sai thứ tự cho vừa cổng.
- **Files modified:** `mirror-request/src/ops/healthRoute.ts`
- **Commit:** `1da2ebd`

**4. [Rule 3 - Blocking] Bốn file test hiện có dựng `store`/`config` giả không có phương thức và khoá mới**
- **Found during:** Task 1 (chạy năm file hồi quy; 38 test đỏ với `getRecentResolvedPrintPhotoFlags is not a function`)
- **Fix:** thêm `getRecentResolvedPrintPhotoFlags: () => []` và `PHOTO_STREAK_THRESHOLD: 3` vào fixture của `health-endpoint.test.ts`, `health-ingestion.test.ts`, `db-poller-status.test.ts`; thêm khoá vào `health-reconciliation.test.ts` (store thật, nên chỉ thiếu khoá; thiếu khoá khiến `flags.length === undefined` luôn sai và test xanh vì lý do sai). `db-poller-status.test.ts` ngoài danh sách `files_modified` của plan nhưng cùng một fixture `HealthDeps`. Không gỡ cảnh báo mới và không đổi khẳng định nào.
- **Commit:** `1da2ebd`

### Other deviations

- **Test 1 và Task 1 `tdd="true"`: RED có một bản stub.** RED commit `6ec3a93` chứa hằng tiền tố, khoá cấu hình và một `LocalStore.getRecentResolvedPrintPhotoFlags` trả `[]` (không có dây dẫn trong `healthRoute`) để test mục tiêu thất bại trên **assertion** (`expected [] to have a length of 1 but got +0`) chứ không phải lỗi import. `gsd_run check tdd-red-evidence` trả `RED_EVIDENCE_OK` / `target_test_failed` (4/7 test đỏ). Test 2, 4a, 5 xanh ngay trong RED vì stub trả `[]`, đúng như dự kiến: chúng chỉ có nghĩa sau khi có tín hiệu thật, và `MUT-P06-i/ii` là bằng chứng cho chúng.
- **`MUT-P06-iii` làm đỏ nhiều test hơn Test 7** (8/19) vì cờ module-level sống qua các test. Đúng yêu cầu của plan (Test 7 đỏ) nhưng không cô lập; một cờ trong closure của `createHealthRouter` chưa được chạy làm mutation. Ghi ở MEASUREMENTS.
- **Thêm `MUT-P06-vi`** (Task 3, hằng số 3 thay cho ngưỡng đang dùng → Test 14 đỏ) ngoài năm mutation của plan, và Test 12b ngoài danh sách Test.

**Total deviations:** 4 auto-fixed (1 Rule 1, 1 Rule 2, 2 Rule 3) + 3 ghi chú. **Impact on plan:** không đổi phạm vi, không nới luật; deviation 1 là chỗ duy nhất plan tự mâu thuẫn.

## TDD Gate Compliance

- **Task 1 (tracer, `tdd="true"`):** RED `6ec3a93` (`test(15-05)`), GREEN `1da2ebd` (`feat(15-05)`). Bằng chứng RED ở trên. Không có `refactor(15-05)`.
- **Task 2 (`tdd="true"`): "unexpected GREEN".** Test 7-13 xanh ngay khi viết vì hành vi đã có từ Task 1 (tín hiệu vốn không giữ trạng thái và nằm trong khối fail-closed). Điều tra: đúng như mong đợi, không phải test sai. Bằng chứng RED thay bằng **mutation** (`MUT-P06-iii` cho Test 7, `MUT-P06-iv` cho Test 10/11, `MUT-P06-v` cho Test 12/13), mỗi cái đỏ ở một assertion hoặc `expect(spy)`. Commit là `test(15-05)` không có `feat` kèm.
- **Task 3** là `type="auto"` không `tdd`; Test 14 xanh ngay, bảo vệ bởi `MUT-P06-vi`.

## Tracer Feedback Gate

`HUMAN_VERIFY_MODE=end-of-phase` (mặc định), auto mode tắt, `<verify>` của tracer chỉ có `<automated>`, không `gate="blocking-human"`. Chạy lại toàn bộ `<verify>` của Task 1 từ đầu tới cuối trước khi mở rộng (test mới, năm file hồi quy, `tsc`, hai cổng tĩnh): xanh. `⚡ Tracer verified end-to-end — expanding`.

## Issues Encountered

- **Bằng chứng trên Node v24.15.0, không phải 20.x** (`engines.node` ghi `20.x`; máy này không có Node 20), như 15-04. Rủi ro nhỏ: `better-sqlite3` thật nhưng không có timer hay mạng.
- **Chưa quan sát trên booth thật.** N=3 không kích hoạt trên lịch sử hiện có (chuỗi NULL dài nhất là 1, con số lấy từ `15-RESEARCH.md`, không đo lại); không có bằng chứng về tỉ lệ báo động giả. Giả định auto-print TẮT (A7) là điều kiện vận hành chưa được xác nhận; cửa sổ lắng 300 s chỉ giảm nhẹ.
- **Hai cảnh báo cùng dữ liệu**: ba job liên tiếp cho operator thấy cả OBS-02 lẫn PHO-06 (Open Question 5, chưa được người dùng quyết).
- **Đường dẫn menu `Settings → Sharing Status → Uploads`** lấy từ tài liệu hãng (REFERENCE §3, `[CITED]`); MEA-03 vẫn `CHƯA ĐO` (kiểm bằng mắt).

## User Setup Required

Không bắt buộc đặt khoá nào: `PHOTO_STREAK_THRESHOLD` có mặc định đúng và không có fail-fast. Plan này không chạy `pm2 restart` và không chạm `mirror-request/data/`. Để cảnh báo xuất hiện ở production cần một lần triển khai lại bình thường. Nên: theo dõi `/health` trong sự kiện thật đầu tiên sau triển khai để thấy tỉ lệ báo động giả, và đo MEA-03 cùng chuyến booth.

## Next Phase Readiness

- **15-06 / 15-07:** mục `## Bàn giao: câu chữ OBS-02 chờ cổng MEA-02` của `15-05-MEASUREMENTS.md` ghi chuỗi OBS-02 nguyên văn và kết luận: Nhánh A (15-06) sửa, Nhánh B (15-07) giữ nguyên và ghi lý do. Test 3 của plan này khớp OBS-02 bằng phần đầu câu (`print slot(s) were resolved with no photo link`), không bằng mệnh đề sẽ bị sửa.
- Việc chờ người dùng, không phải blocker cho mã: quyết Open Question 5 (gộp hay giữ riêng), xác nhận auto-print TẮT tại booth.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới ngoài threat model của plan (không route, không bảng, không gói npm). T-15-18 → Test 13 (không id, không URL, không dãy ≥ 7 chữ số, số duy nhất là N) + `getRecentResolvedPrintPhotoFlags` trả `boolean[]`; T-15-19 → Test 10/11/12b + `MUT-P06-iv` (fail-closed) và `PHOTO_STREAK_WARNING_PREFIX` + `MUT-P06-v` (phép đo đúng thứ). T-15-SC: không cài gói nào.

## Self-Check: PASSED

- File tạo mới tồn tại: `mirror-request/test/health-photo-streak.test.ts`, `15-05-MEASUREMENTS.md`.
- Commit tồn tại: `6ec3a93`, `1da2ebd`, `6661833`, `07fe7ad`, `8ebc30f`, `f664070`; `git rev-list --count 6c1d3ca..HEAD` = 6 (trước commit SUMMARY).
- `git diff --diff-filter=D --name-only 6c1d3ca..HEAD` rỗng; `git diff --check` sạch; `git diff --stat -- dslrbooth-agent/` rỗng; không có dòng nào của diff chạm `attributed to the wrong customer`; `git status --short` chỉ còn `.planning/STATE.md`, `.planning/state.json` (công cụ GSD ghi) và `.planning/milestone.lock` (có sẵn từ đầu).
- `npm --prefix mirror-request test`: 122 file / 1480 test xanh và thoát; `tsc --noEmit` exit 0; cả sáu lệnh `<automated>` kiểu `node -e` của Task 1-3 exit 0.

---
*Phase: 15-photo-pipeline-integrity*
*Completed: 2026-10-14*
