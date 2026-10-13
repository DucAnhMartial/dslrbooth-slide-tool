---
phase: 15-photo-pipeline-integrity
plan: 02
subsystem: photo-pipeline
tags: [ssrf, photo-asset-store, redirect-manual, streamed-size-cap, magic-bytes-sniff, serveUploadedAsset, gitignore, mutation-evidence]

requires:
  - phase: 15-photo-pipeline-integrity
    provides: "15-01: parseAllowedPhotoUrl (allow-list host, equal-or-subdomain) va khoa PHOTO_URL_ALLOWED_HOSTS"
  - phase: 08-cms-event-display
    provides: "serveUploadedAsset(dir), sniffImageKind, EXTENSION_FOR_KIND, cong IP DISPLAY u CMS cua /uploads"
provides:
  - "mirror-request/src/photos/photoAssetStore.ts: createPhotoAssetStore, PhotoAssetError(reason), PHOTO_ROUTE_PREFIX, PhotoAssetStore"
  - "QueueService.bindPhotoAssetStore(); resolvePhotoImageUrl copy bytes ve dia trong try/catch long rieng, image_url -> /photos/<jobId>.<ext>"
  - "GET /photos/:filename qua serveUploadedAsset(PHOTO_STORE_DIR) sau cong IP DISPLAY u CMS"
  - "Bon khoa .env: PHOTO_STORE_DIR, PHOTO_FETCH_MAX_BYTES, PHOTO_FETCH_TIMEOUT_MS, PHOTO_FETCH_MAX_REDIRECTS"
affects: [15-03, 15-04, deploy-production-env, deployment-checklist-ops-03]

actuals:
  tokens: 16607
  tasks: 3
  commits: 8
plan_head_before: 19851ec86e5148f795c06752ab829db936239bfd
plan_head_after: e29784fc3c6cf5113ffa5818d08a1cca4cbb2397

tech-stack:
  added: []
  patterns:
    - "Tai bytes tu URL do ben thu ba chon: allow-list TRUOC khi gui, redirect manual kiem lai moi hop, tran dung luong do theo luong va cancel, sniff TRUOC khi ghi, ghi tam roi rename"
    - "Stub fetch mo phong dung hop dong redirect (theo follow ngay trong loi goi) de redirect: follow phat hien duoc bang so loi goi"
    - "Loi la du lieu: PhotoAssetError.reason la ma, thong diep khong chua URL"

key-files:
  created:
    - mirror-request/src/photos/photoAssetStore.ts
    - mirror-request/test/photo-asset-store.test.ts
    - mirror-request/test/photo-asset-route.test.ts
    - .planning/phases/15-photo-pipeline-integrity/15-02-MEASUREMENTS.md
  modified:
    - mirror-request/src/queue/queueService.ts
    - mirror-request/src/app.ts
    - mirror-request/src/cms/uploadHandler.ts
    - mirror-request/src/config.ts
    - mirror-request/src/types.ts
    - mirror-request/.gitignore
    - mirror-request/.env.example
    - mirror-request/vitest.config.ts
    - mirror-request/test/global-teardown.ts
    - mirror-request/test/queue-photo-image-resolution.test.ts
    - mirror-request/src/display/imageUrlResolver.ts
    - mirror-request/src/state/localStore.ts

key-decisions:
  - "Dao nguoc co chu y D-10 (Phase 8): bytes anh khach nay nam tren dia cua minh; D-11 giu nguyen luat (khong xoa tu dong) nhung mat ly le cu 'chi luu URL nen bang khong phinh'"
  - "Them ly do 'fetch_failed' vao PhotoAssetRejection (plan liet ke 7 gia tri): loi mang va het han khong duoc doc nhu mot ket luan ve noi dung (http_status)"
  - "Mot deadline cho CA thao tac (AbortSignal.timeout tao mot lan), khong phai moi loi goi fetch mot deadline rieng"
  - "Log cua queue chi mang jobId va ma ly do; loi khong phai PhotoAssetError bao cao 'unexpected' thay vi lap lai thong diep co the chua URL (D-13)"
  - "Cong tinh app.ts hep lai: express.static da co san cho font; chi do khi express.static tro vao duong anh"
  - "Cong imageUrlResolver.ts hep lai thanh 'diff khong co dong nao ngoai comment' de sua header (theo dan cua orchestrator) ma khong cham hai ham duoc ROADMAP bao ve"

patterns-established:
  - "Cau noi fetch cua test dung chung voi egress gate: stub fetchImpl + installLoopbackOnlyFetch lam lop thu hai (blockedCount va allowedCount deu phai la 0)"
  - "Khang dinh SO LOI GOI fetch truoc khang dinh ly do ne: no moi la thu phan biet 'chan truoc khi gui' voi 'gui roi moi chan'"

requirements-completed: [PHO-03]

coverage:
  - id: D1
    description: "Sau moi luot chup bytes anh nam tren dia o PHOTO_STORE_DIR, duoi file lay tu sniffImageKind chu khong tu URL, va event_photo.image_url tro vao /photos/<jobId>.<ext>"
    requirement: PHO-03
    verification:
      - kind: integration
        ref: "mirror-request/test/photo-asset-store.test.ts#Test 1, Test 2, Test 3 (LocalStore va QueueService that)"
        status: pass
    human_judgment: false
  - id: D2
    description: "GET /photos/:filename dung lai nguyen khuon serveUploadedAsset: 200 voi Content-Type tu bytes + nosniff, moi loi la mot 404 dong dang, cong IP DISPLAY u CMS cho 403, khong express.static"
    requirement: PHO-03
    verification:
      - kind: integration
        ref: "mirror-request/test/photo-asset-route.test.ts#Test 4, Test 5, Test 6, route edge cases (a) (b)"
        status: pass
      - kind: other
        ref: "cong tinh app.ts (PHO-03 ROUTE OK) + dot bien serveUploadedAsset sniff ?? 'jpeg' lam Test 5 va ca (a) do"
        status: pass
    human_judgment: false
  - id: D3
    description: "Sau kiem soat SSRF (allow-list truoc khi gui, redirect manual kiem lai moi hop, tran theo luong + cancel, sniff truoc ghi, kiem ky tu jobId, deadline, tam+rename), moi cai co mot test lam no do khi bi go"
    requirement: PHO-03
    verification:
      - kind: unit
        ref: "mirror-request/test/photo-asset-store.test.ts#Test 7 .. Test 13b, Test 16 + MUT-P03-i..iv"
        status: pass
    human_judgment: false
  - id: D4
    description: "History fails alone: loi mang va loi dia khong chan event_photo, khong chan sendPhotoLink, image_url giu URL CDN, dung mot dong warn khong chua URL"
    requirement: PHO-03
    verification:
      - kind: integration
        ref: "mirror-request/test/photo-asset-store.test.ts#Test 14, Test 15 + MUT-P03-v"
        status: pass
    human_judgment: false
  - id: D5
    description: "data/photos/ nam trong .gitignore trong CUNG commit dau tien tao duong ghi; suite khong de lai file nao trong data/ cua may chay"
    requirement: PHO-03
    verification:
      - kind: other
        ref: "git check-ignore -v mirror-request/data/photos/x.jpg ; git status --porcelain -- mirror-request/data/photos (rong) ; commit cafbcd7"
        status: pass
    human_judgment: false
  - id: D6
    description: "Quyen thuc te cua thu muc anh khach tren production (umask, bay gio la 0o750/0o640 theo plan so voi 700/600 cua OPS-03) va viec chay/khong chay buoc chmod OPS-03 len data/photos"
    requirement: PHO-03
    verification: []
    human_judgment: true
    rationale: "Quyen phu thuoc umask cua tien trinh PM2 tren may that va buoc deploy; khong test tu dong nao chung minh duoc. Ghi o MEASUREMENTS 'Phan du da biet' muc 3."

duration: 25min
completed: 2026-10-13
status: complete
---

# Phase 15 Plan 02: Local photo asset store (PHO-03) Summary

**Bytes ảnh của khách được tải về `PHOTO_STORE_DIR` qua một đường fetch có sáu kiểm soát SSRF (allow-list trước khi gửi, `redirect: 'manual'` kiểm lại mỗi hop, trần dung lượng đo theo luồng rồi `cancel()`, sniff magic bytes trước khi ghi, deadline, ghi tạm rồi `rename`), `event_photo.image_url` trỏ `/photos/<jobId>.<ext>`, và route phục vụ là chính `serveUploadedAsset()` sau cổng IP `DISPLAY ∪ CMS`; lỗi tải hay lỗi đĩa chỉ để lại một dòng `warn` mang mã lý do và `image_url` giữ URL CDN như cũ.**

## Performance

- **Duration:** khoảng 25 phút (ước lượng: mốc bắt đầu không được ghi; mốc đầu tiên đo được là 07:38:01Z, kết thúc 07:59Z)
- **Tasks:** 3 (Task 1 là `tracer`, Task 2 là `auto tdd`, Task 3 là `auto`)
- **Files:** 16 (4 tạo mới, 12 sửa)
- **Suite đầy đủ:** 119 file / 1417 test xanh (baseline ở BASE: 117 / 1388; cộng hai file mới, +29 test); `tsc --noEmit` exit 0

## Accomplishments

- `photoAssetStore.ts`: `fetchAndStore(jobId, imageUrl)` theo đúng thứ tự hợp đồng: kiểm `jobId` (`^[A-Za-z0-9_-]{1,64}$`) → `parseAllowedPhotoUrl` **và** `isFetchableShareUrl` trước lời gọi `fetch` đầu tiên → vòng `redirect: 'manual'` chạy lại cả hai cổng trên mỗi hop → đọc `getReader()` theo chunk, `cancel()` ngay khi vượt trần → `sniffImageKind` trên 12 byte đầu → ghi `<jobId>.<ext>.<uuid>.part` với `flag: 'wx'` rồi `renameSync`, `.part` được dọn trong `finally`. Không SQL, không đọc `config.ts`, không log URL.
- Tái dùng `parseAllowedPhotoUrl` của 15-01 nguyên trạng (không có bản khớp host thứ hai); tái dùng `serveUploadedAsset(dir)` nguyên trạng (chỉ thêm `export` cho `EXTENSION_FOR_KIND` và `AllowedKind` ở `uploadHandler.ts`).
- Điểm chen trong `resolvePhotoImageUrl`: sau `recordEventPhoto` và sau `resolveImageUrl`, một `try/catch` **lồng riêng** bao đúng một lời gọi `fetchAndStore`; `setEventPhotoImageUrl` chạy ở cả hai nhánh. `void this.resolvePhotoImageUrl(...)` giữ nguyên, không `await`.
- Route `/photos/:filename` copy khối `/uploads` (cùng cổng `DISPLAY ∪ CMS`), `.gitignore` có `data/photos/` trong **cùng commit** `cafbcd7` với đường ghi đầu tiên.
- Bằng chứng mutation: bốn mutation của plan (`MUT-P03-i..iv`) cộng một mutation thứ năm cho "history fails alone", tất cả đỏ ở **assertion**, khôi phục `git checkout --`, `cmp` sạch; thông điệp đỏ nguyên văn trong `15-02-MEASUREMENTS.md`. Ghi cả đảo ngược D-10 và ba phần dư đã biết.

## Task Commits

1. **Task 1 (tracer): slice dọc PHO-03** - `84c16fd` (test, RED) → `cafbcd7` (feat, GREEN)
2. **Task 2: sáu kiểm soát SSRF đo từng cái, history fails alone** - `3a0a53e` (test) → `14783c5`, `005174f` (test: stub trung thực với hợp đồng redirect; khẳng định số lời gọi trước) → `5f8655e` (docs: bằng chứng mutation)
3. **Task 3: `.env.example`, pin test, route edge cases, phần dư** - `58d2287` (chore) → `e29784f` (docs)

**Plan metadata:** commit `docs(15-02)` ngay sau SUMMARY này.

## Decisions Made

- **Đảo ngược D-10 có chủ ý và được ghi.** `08-CONTEXT.md` D-10 nói *"Photos are stored as a URL row in SQLite, not downloaded … no second copy of real guests' photographs to secure"*. PHO-03 phủ định đúng vế đó (thẩm quyền: audit H7, `PROJECT.md` target feature, ROADMAP SC2). Từ nay có một bản sao thứ hai: `.gitignore`, quyền file/cổng IP, và vòng đời xoá (15-03) là ba nửa của việc bảo vệ nó. **D-11 giữ nguyên luật** (không thêm bất kỳ cơ chế tự hết hạn nào) nhưng mất lý lẽ cũ "chỉ lưu URL nên bảng không phình". Hai comment còn nói ngược (header `imageUrlResolver.ts`, DDL `event_photo` trong `localStore.ts`) đã được sửa, chỉ là comment.
- **Thêm `fetch_failed` vào `PhotoAssetRejection`** (plan liệt kê bảy giá trị): một lỗi mạng hay hết hạn không nên bị đọc như `http_status`, một kết luận về nội dung.
- **Một deadline cho cả thao tác** (`AbortSignal.timeout(timeoutMs)` tạo một lần), mạnh hơn "mỗi lời gọi `fetch` một deadline" của plan: một chuỗi 3 redirect không nhân đôi thời gian chờ.
- **Log của queue chỉ mang `jobId` + mã lý do.** Lỗi không phải `PhotoAssetError` được báo là `reason=unexpected` chứ không lặp `err.message` (Test 14 ném một lỗi có URL trong thông điệp và khẳng định dòng log không chứa nó). `mask()` không nhận ra URL (D-13).
- **Hai cổng tĩnh được hẹp lại, không uốn mã cho vừa** (xem Deviations 2 và 3).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Stub `fetch` của test bỏ qua tuỳ chọn `redirect`, nên `MUT-P03-i` không thể đỏ**
- **Found during:** Task 2 (chạy mutation lần đầu; `MUT-P03-i` treo, exit 124)
- **Issue:** stub ban đầu luôn trả nguyên phản hồi 3xx bất kể `redirect: 'manual'` hay `'follow'`. Đổi mã sang `follow` không thay đổi gì với test, tức Test 8/10 sẽ xanh kể cả khi lỗ hổng SSRF bị đưa vào. Sau khi cho stub tự theo redirect, một vòng lặp redirect không giới hạn làm treo bộ test.
- **Fix:** stub mô phỏng đúng hợp đồng `fetch` (theo `follow` ngay trong lời gọi và ghi mỗi hop vào `calls`; ném `TypeError` sau 20 hop như undici). Test 8/10 khẳng định số lời gọi **trước** lý do.
- **Files modified:** `mirror-request/test/photo-asset-store.test.ts`
- **Verification:** `MUT-P03-i` đỏ ở `expected [ …(2) ] to have a length of 1 but got 2`; `MUT-P03-ii` đỏ ở assertion cùng dạng.
- **Commit:** `14783c5`, `005174f`

**2. [Rule 3 - Blocking] Cổng tĩnh `express.static` của Task 1 quá rộng**
- **Found during:** Task 1 (chạy `<verify>`)
- **Issue:** cổng cấm `express.static` trên **toàn** `app.ts`, nhưng file đã có sẵn `express.static(path.join(__dirname, '..', 'assets', 'fonts'), …)` từ trước (dòng 206 ở BASE) phục vụ font, không liên quan ảnh.
- **Fix:** thu hẹp cổng thành `/express\.static\s*\([^)]*photo/i` (đỏ khi `express.static` trỏ vào đường ảnh), chạy thử ngược bằng cách thêm tạm `app.use('/photos', express.static(config.PHOTO_STORE_DIR))` thì cổng đỏ, khôi phục `cmp` sạch. Không đổi mã.
- **Files modified:** không (cổng chỉ nằm ở lệnh chạy, ghi trong `15-02-MEASUREMENTS.md`)
- **Commit:** `5f8655e` (bản ghi)

**3. [Rule 3 - Blocking] Mâu thuẫn giữa cổng "diff `imageUrlResolver.ts` rỗng" và dặn sửa header của file đó**
- **Found during:** Task 3
- **Issue:** `<verify>` của Task 1 đòi `git diff --stat -- imageUrlResolver.ts` rỗng, còn phần dặn của orchestrator (đã duyệt ở cấp milestone) đòi sửa header vì nó còn nói ngược D-10. Ý định của ROADMAP là bảo vệ `isFetchableShareUrl()`/`extractDirectImageUrl()`, không phải cấm sửa comment.
- **Fix:** hẹp cổng thành "diff không có dòng nào ngoài comment" (lệnh `grep` ghi trong MEASUREMENTS, kết quả rỗng). Ở cổng gốc, diff rỗng đúng cho tới Task 3.
- **Files modified:** `mirror-request/src/display/imageUrlResolver.ts` (chỉ comment, +16/−5)
- **Commit:** `58d2287`

**4. [Rule 2 - Missing critical] Test hồi quy hiện có sẽ đi mạng thật sau khi thêm bước tải bytes**
- **Found during:** Task 1 (đọc `queue-photo-image-resolution.test.ts`)
- **Issue:** file này bind một resolver trả `DIRECT` (một host nhà cung cấp thật); `QueueService` mặc định giờ gọi `fetchAndStore`, tức `fetch` thật tới `cdn-bz-op.fotoshare.co` từ trong suite.
- **Fix:** `harness()` của file đó bind một store từ chối ngay (`bindPhotoAssetStore({ fetchAndStore: async () => { throw … } })`) kèm comment. Mọi assertion cũ giữ nguyên.
- **Files modified:** `mirror-request/test/queue-photo-image-resolution.test.ts`
- **Commit:** `cafbcd7`

**5. [Rule 3 - Blocking] `supertest` chuẩn hoá `/photos/.` thành `/photos/`**
- **Found during:** Task 3 (ca route (b))
- **Issue:** URL client chuẩn hoá đoạn `.`/`..` trước khi gửi nên tên chỉ-dấu-chấm không bao giờ tới handler qua `supertest`.
- **Fix:** ca (b) đi qua `http.get` trên socket thô tới `app.listen(0)`. Ca `GET /photos/` (không có `:filename`) là 404 mặc định của Express, giống `/uploads/` hôm nay; test khẳng định nó là 404 sạch (không stack trace, không đường dẫn), không khẳng định cùng hình dạng JSON. Đây là cách đọc của tôi về "404 cùng hình dạng, không 500 và không stack trace" trong plan.
- **Files modified:** `mirror-request/test/photo-asset-route.test.ts`
- **Commit:** `58d2287`

**6. [Rule 3 - Blocking] `global-teardown.ts` chỉ dọn `test-*.sqlite*`, không phủ thư mục ảnh**
- **Found during:** Task 3 (plan dặn "mở rộng mẫu nếu không phủ")
- **Fix:** thêm nhánh `^test-photos?(-|$)` với `rmSync(..., { recursive })`; cùng quy tắc tiền tố `test-` nên `data/photos` thật không thể khớp. Sau full suite, `ls mirror-request/data` không còn thư mục test nào.
- **Files modified:** `mirror-request/test/global-teardown.ts`, `mirror-request/vitest.config.ts`
- **Commit:** `58d2287`

---

**Total deviations:** 6 (1 Rule 1, 1 Rule 2, 4 Rule 3). **Impact on plan:** không đổi phạm vi và không nới luật. Hai cổng tĩnh được hẹp lại có chạy thử ngược để chứng minh cổng hẹp vẫn đỏ đúng chỗ; deviation 1 là chỗ duy nhất test thật sự yếu hơn mức nó tự nhận và đã được sửa trước khi lấy bằng chứng mutation.

## TDD Gate Compliance

- **Task 1 (tracer, `tdd="true"`):** RED commit `84c16fd` (`test(15-02)`) chỉ chứa `photo-asset-route.test.ts`, import `createApp` đã có nên thất bại trên **assertion**: `serves a stored JPEG … : expected 404 to be 200`-dạng (`- 200 / + 404`) và `Test 6 … expected 404 to be 403`. Test 5 xanh một cách tầm thường khi route chưa mount (mọi đường đều là cùng một 404 mặc định), đúng như dự kiến. `gsd_run check tdd-red-evidence` trả `RED_EVIDENCE_OK` / `target_test_failed` (target là test `serves a stored JPEG to a whitelisted peer …`; bản ghi dựng từ báo cáo JSON của vitest qua bộ chuyển TAP của 15-01, và lần đầu tôi đặt `targetTest` sai tên nên bị `INVALID_RED` / `no_target_test_failure`, đã sửa rồi chạy lại). GREEN commit `cafbcd7`.
  Phần `photo-asset-store.test.ts` (Test 1-3) **không** có commit RED riêng: nó import `createPhotoAssetStore` từ một module chưa tồn tại, mà lỗi import là `INVALID_RED` theo `tdd.md`. Tôi đã viết test trước, thấy nó thất bại vì import, rồi mới viết module, và commit test cùng GREEN. Đây là một sai khác có chủ ý so với chu trình, ghi ở đây thay vì giấu.
- **Task 2 (`tdd="true"`):** RED/GREEN **bị gộp**. Task 1 đã cài đủ sáu kiểm soát nên Test 7-16 xanh ngay khi viết ("unexpected GREEN"). Điều tra: đúng như mong đợi, không phải test sai, vì các kiểm soát được cài theo đúng thứ tự hợp đồng ở Task 1. Bằng chứng RED thay bằng **mutation**: `MUT-P03-i..v` làm đúng các test đó đỏ trên assertion (xem MEASUREMENTS). Không có commit `feat(15-02)` riêng cho Task 2 vì không có mã nguồn thay đổi.
- **Task 3** là `type="auto"` không `tdd`.

## Tracer Feedback Gate

`HUMAN_VERIFY_MODE=end-of-phase`, auto mode tắt, `<verify>` của tracer chỉ có `<automated>` và không có `gate="blocking-human"`. Chạy lại toàn bộ `<verify>` của Task 1 từ đầu tới cuối trước khi mở rộng (test, hồi quy bảy file, `tsc`, bốn cổng tĩnh, diff `imageUrlResolver.ts`): xanh. `⚡ Tracer verified end-to-end — expanding`.

## Issues Encountered

- **Bằng chứng redirect/stream là trên Node v24.15.0, không phải 20.x.** `package.json` `engines.node` ghi `20.x`; không có Node 20 trên máy này. Hơn nữa test dùng `fetchImpl` được tiêm nên chúng chứng minh **logic của module** (thứ tự kiểm soát, số lời gọi) chứ không chứng minh hành vi `Response`/`ReadableStream` của undici trên Node 20. `15-RESEARCH.md` A6/A9 vẫn "chưa kiểm trên 20.x". Việc cần làm trước khi bật trên production: chạy `test/photo-asset-store.test.ts` một lần trên đúng phiên bản Node của máy production, và (khuyến nghị) một lần fetch thật có redirect tới một host kiểm soát được.
- **Quyền thư mục ảnh lệch với OPS-03 nếu chỉ dựa vào mã.** Module ghi `0o750`/`0o640` (theo plan, T-15-11) rồi chịu `umask`; OPS-03 đặt `700`/`600`. Thư mục ảnh khách chỉ đạt tư thế OPS-03 khi bước `chmod` của `DEPLOYMENT.md` §12 được chạy lên nó. Không sửa `DEPLOYMENT.md` (ngoài `files_modified`); ghi ở MEASUREMENTS "Phần dư đã biết" mục 3.
- Không có test phụ thuộc thời gian nào đỏ trong lần chạy đầy đủ cuối (119/119).

## User Setup Required

Không bắt buộc đặt khoá nào: cả bốn khoá `PHOTO_*` có mặc định đúng, không có fail-fast production. **Cần làm ở lần deploy kế tiếp:** (1) chạy bước `chmod` của OPS-03 lên `data/photos` sau lần ghi đầu tiên (thư mục chỉ được tạo khi có ảnh đầu tiên), (2) vẫn còn yêu cầu từ 15-01: `PHOTO_URL_ALLOWED_HOSTS` bắt buộc ở production, và một mục (ví dụ `fotoshare.co`) phủ cả host trang lẫn host CDN nhờ luật tên miền con. Plan này không chạy `pm2 restart` và không chạm `mirror-request/data/`.

## Next Phase Readiness

- 15-03 gắn vòng đời xoá vào `PHOTO_ROUTE_PREFIX` và `PhotoAssetStore` mà không phải sửa gì ở đây; route phục vụ theo tên file chứ không theo hàng DB nên file mồ côi vẫn truy cập được, tức xoá hàng mà để file là sai sự thật với người vận hành (`15-RESEARCH.md`, quyết định H7).
- 15-04 mở rộng predicate sweep thành "`image_url` NULL **hoặc** không bắt đầu bằng `PHOTO_ROUTE_PREFIX`" bằng cùng hằng số; `fetchAndStore` ghi đè bản cũ cùng `jobId` nhờ `rename`. Lưu ý: nếu một lần gọi lại sniff ra kiểu khác (`.png` thay `.jpg`) thì file cũ khác đuôi không bị thay; việc dọn đó thuộc 15-03.
- Hai điều chờ người dùng, không phải blocker cho code: backfill 23 ảnh cũ (Open Question 4) và sao lưu `data/photos` ra host khác (Deferred Ideas).

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới ngoài threat model của plan (T-15-05..T-15-11 đều có mitigation và bằng chứng: Test 7/7b; Test 8 + `MUT-P03-i/ii`; Test 11 + `MUT-P03-iii`; Test 13; Test 12 + route (a) + `MUT-P03-iv`; commit `cafbcd7` + `git check-ignore`; Test 5/6 + `mkdirSync` mode). T-15-05 vẫn mang rủi ro dư đã ghi: SSRF theo DNS không được đóng. T-15-SC: không cài gói nào.

## Self-Check: PASSED

- File tạo mới tồn tại: `photoAssetStore.ts`, `photo-asset-store.test.ts`, `photo-asset-route.test.ts`, `15-02-MEASUREMENTS.md`.
- Commit tồn tại: `84c16fd`, `cafbcd7`, `3a0a53e`, `14783c5`, `005174f`, `5f8655e`, `58d2287`, `e29784f`; `git rev-list --count 19851ec..HEAD` = 8 (trước commit SUMMARY).
- `git diff --diff-filter=D --name-only 19851ec..HEAD` rỗng (không xoá file nào); `git diff --check` sạch; `git diff --stat -- dslrbooth-agent/` rỗng; diff `imageUrlResolver.ts` chỉ có dòng comment; `git status --porcelain -- mirror-request/data/photos` rỗng.
- `npm --prefix mirror-request test`: 119 file / 1417 test xanh; `tsc --noEmit` exit 0; mọi cổng `<automated>` kiểu `node -e` của Task 1-3 exit 0 (hai cổng đã hẹp như ghi ở Deviations 2-3).

---
*Phase: 15-photo-pipeline-integrity*
*Completed: 2026-10-13*
