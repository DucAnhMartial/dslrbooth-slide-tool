---
phase: 15-photo-pipeline-integrity
plan: 03
subsystem: photo-pipeline
tags: [photo-asset-store, delete-lifecycle, h7, after-commit, best-effort, d-10-reversal, d-11-kept, mutation-evidence]

requires:
  - phase: 15-photo-pipeline-integrity
    provides: "15-02: PhotoAssetStore (fetchAndStore), PHOTO_ROUTE_PREFIX, PHOTO_STORE_DIR, route GET /photos/:filename qua serveUploadedAsset"
  - phase: 08-cms-event-display
    provides: "deleteEventPhotos / deleteEventPhoto / deleteEvent (ba dau xoa tay), EXTENSION_FOR_KIND, serveUploadedAsset"
provides:
  - "PhotoAssetStore.deleteFor(jobId): number — go ca bon duoi va moi file .part cua mot jobId, kiem ^[A-Za-z0-9_-]{1,64}$ truoc khi ghep duong dan"
  - "removeAssetFiles(jobIds, remove): { removed, failed } — mot try/catch cho TUNG id, dung chung ba diem goi"
  - "LocalStore.listEventPhotoJobIds(eventId): string[] — SQL thuan, doc truoc khi xoa"
  - "createCmsPhotoRoutes(store, { photoAssets }) va CmsEventRouteOptions.photoAssets; photoAssetsFromConfig() dung chung"
affects: [15-04, deploy-production-env, operator-runbook]

actuals:
  tokens: 14215
  tasks: 3
  commits: 5
plan_head_before: 9e15d66b4a68fd17c156431f7fa65cbfd2b699b7
plan_head_after: 3acc5b8d5ce1da5524c3de7d3d650a715c64e628

tech-stack:
  added: []
  patterns:
    - "Xoa byte SAU commit DB, best-effort kem log: doc id truoc, xoa hang, roi moi go file; mot unlink hong khong bien mot lan xoa da xong thanh 500"
    - "Mot ham dem chung nhan callback (removeAssetFiles) de moi diem goi giu nguyen chu 'photoAssets.deleteFor(' o cho doc duoc thu tu"
    - "Mutation song doi: mot mutation cho moi tinh chat song con, o moi duong (clear-all, delete-event), khong chi mot duong"

key-files:
  created:
    - mirror-request/test/photo-asset-delete.test.ts
    - .planning/phases/15-photo-pipeline-integrity/15-03-MEASUREMENTS.md
  modified:
    - mirror-request/src/photos/photoAssetStore.ts
    - mirror-request/src/state/localStore.ts
    - mirror-request/src/cms/cmsPhotoRoutes.ts
    - mirror-request/src/cms/cmsEventRoutes.ts
    - mirror-request/src/display/imageUrlResolver.ts

key-decisions:
  - "Quyet dinh H7 chot la CO: xoa file di cung hang, chi do thao tac tay da xac nhan, SAU commit DB, best-effort kem log. Ly do: cau xac nhan hua 'Toan bo cau hinh va lich su anh se mat' va route phuc vu theo TEN FILE"
  - "D-11 giu nguyen LUAT (khong xoa tu dong, khong quet don mo coi) va mat LY LE 'chi luu URL nen bang khong phinh'; ly le moi: xoa la viec cua nguoi, khong cua dong ho. D-10 bi dao co chu y (PHO-03)"
  - "Khong co bo quet don file mo coi: la mot quyet dinh co ghi, kem cach phat hien bang tay (dem file tren dia so voi hang event_photo)"
  - "Duong xoa su kien xoa file khi photosDeleted > 0, khong khi result.deleted: hang anh mat truoc hang su kien ben trong cung transaction"
  - "deleteFor nem PhotoAssetError('delete_failed') SAU KHI thu het moi ung vien, kem so file da go; chi jobId xau moi tra 0 im lang"

patterns-established:
  - "Gate tinh cua plan phai doc 'khong them fs' thanh diff, khong thanh 'khong co fs': localStore.ts da import fs tu truoc cho viec khac"
  - "Dong log xoa mo rong (khong them dong thu hai) de cac test 'dung mot dong info' cu van dung; them mot dong warn rieng chi khi co file khong go duoc"

requirements-completed: [PHO-03]

coverage:
  - id: D1
    description: "Ca ba duong xoa hang event_photo (POST /api/photos/delete, POST /api/photos/clear, POST /api/events/:id/delete) deu go bytes tren dia; URL cu tra 404"
    requirement: PHO-03
    verification:
      - kind: integration
        ref: "mirror-request/test/photo-asset-delete.test.ts#Test 1, Test 7, Test 8 (Test 1 va 7 khang dinh GET /photos/<file> tra 404)"
        status: pass
      - kind: other
        ref: "MUT-H7-i, MUT-H7-iv, MUT-H7-v do dung cac test do (15-03-MEASUREMENTS.md)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Danh sach jobId duoc doc TRUOC khi xoa va byte chi bi go SAU commit DB; mot transaction rollback khong mat byte nao"
    requirement: PHO-03
    verification:
      - kind: integration
        ref: "mirror-request/test/photo-asset-delete.test.ts#Test 9, Test 10 (Test 10 gay loi that trong transaction cua deleteEvent va khang dinh hang con nguyen)"
        status: pass
      - kind: other
        ref: "MUT-H7-i, MUT-H7-v, MUT-H7-vi; cong tinh thu tu doc-id-truoc/go-file-sau o hai file route; cong thân deleteEvent khong co thao tac file"
        status: pass
    human_judgment: false
  - id: D3
    description: "Mot unlink hong khong thanh 500 va khong dung vong lap: moi id mot try/catch, route tra ket qua cua DB, log ghi so go duoc / khong go duoc, khong ten khach, khong URL, khong thong diep loi cua he dieu hanh"
    requirement: PHO-03
    verification:
      - kind: integration
        ref: "mirror-request/test/photo-asset-delete.test.ts#Test 5, Test 11, Test 11b"
        status: pass
      - kind: other
        ref: "MUT-H7-ii (bo try/catch per-id) do Test 5, 11, 11b o assertion 'expected 500 to be 200'"
        status: pass
    human_judgment: false
  - id: D4
    description: "deleteFor khong the thanh duong dan (jobId xau tra 0), khong cham file cua job khac (ke ca jobId co cung tien to), gỡ du bon duoi va .part"
    requirement: PHO-03
    verification:
      - kind: unit
        ref: "mirror-request/test/photo-asset-delete.test.ts#Test 2, 2b, 3, 4, 4b"
        status: pass
    human_judgment: false
  - id: D5
    description: "Hai comment da noi nguoc (header imageUrlResolver.ts, DDL event_photo trong localStore.ts) nay mo ta dung he thong; luat D-11 giu nguyen suc nang, ly le cu duoc thay bang ly le dung; comment cua deleteEventPhotos khong bi cham"
    requirement: PHO-03
    verification:
      - kind: other
        ref: "cong 'COMMENT-ONLY OK' (diff imageUrlResolver.ts chi co dong comment) va cong 'COMMENT event_photo OK' (khong con 'does not grow expensively', co PHO-03 va D-11)"
        status: pass
    human_judgment: true
    rationale: "Cac cong chung minh comment da doi va khong co dong ma nao doi; viec cau chu co noi DUNG nguyen y D-11 hay khong la doc hieu, khong phai test."
  - id: D6
    description: "File mo coi (tien trinh chet giua chung, hang bi xoa bang SQL tay, mot lan tai dang bay dung luc xoa) khong bi quet don; chi co cach phat hien bang tay"
    requirement: PHO-03
    verification: []
    human_judgment: true
    rationale: "La mot quyet dinh co chu y theo D-11, khong co tinh chat de test. Cach phat hien bang tay va ba nguon mo coi nam trong 15-03-MEASUREMENTS.md; tan suat chua do duoc."

duration: 14min
completed: 2026-10-13
status: complete
---

# Phase 15 Plan 03: Photo bytes leave with their row (PHO-03, H7) Summary

**Ba đường xoá tay của `event_photo` (một ảnh, xoá cả lịch sử, xoá sự kiện) nay đều gỡ bytes trên đĩa: id được đọc trước bằng `listEventPhotoJobIds`, hàng bị xoá, rồi `PhotoAssetStore.deleteFor` chạy sau commit — mỗi id một `try/catch`, một file không gỡ được chỉ để lại một dòng log chứ không thành lỗi 500 — còn luật D-11 (không xoá tự động, không quét mồ côi) giữ nguyên và hai comment từng hứa "không có bản sao thứ hai" đã được sửa.**

## Performance

- **Duration:** 14 phút (08:21:17Z bắt đầu, khoảng 08:35Z kết thúc)
- **Tasks:** 3 (Task 1 là `tracer tdd`, Task 2 là `auto tdd`, Task 3 là `auto`)
- **Files:** 7 (2 tạo mới, 5 sửa)
- **Suite đầy đủ:** 120 file / 1433 test xanh (baseline ở BASE: 119 / 1417; cộng một file mới, +16 test); `tsc --noEmit` exit 0

## Accomplishments

- `PhotoAssetStore.deleteFor(jobId)`: kiểm `^[A-Za-z0-9_-]{1,64}$` **trước** mọi phép ghép đường dẫn (sai thì trả `0`, không ném); quét thư mục một lần và gỡ đúng `<jobId>.{jpg,png,gif,webp}` cùng mọi `<jobId>.<ext>.<uuid>.part`. So khớp theo tên đầy đủ nên `job-1` không bao giờ chạm `job-10.jpg` hay `job-1-b.jpg` (Test 3). Thư mục chưa tồn tại là "0 file gỡ", không phải lỗi.
- `LocalStore.listEventPhotoJobIds(eventId)`: SQL thuần, không một dòng fs nào được thêm vào `localStore.ts`. Comment đầu hàm nói thẳng vì sao nó phải được đọc **trước**: `deleteEventPhotos` chỉ trả số dòng.
- Ba điểm gọi, cùng một hàm đếm `removeAssetFiles(jobIds, remove)`: `cmsPhotoRoutes.ts:316` (một ảnh, chỉ khi DB trả `true`), `cmsPhotoRoutes.ts:235/239` (clear-all: đọc id, `deleteEventPhotos`, rồi gỡ file), `cmsEventRoutes.ts:538/546` (xoá sự kiện: đọc id, `deleteEvent` — một transaction — trả về, rồi mới gỡ file). Mỗi dòng log hiện có được **mở rộng** thêm `files removed: N, not removed: M` (không thêm dòng `info` thứ hai nên các test "đúng một dòng" cũ giữ nguyên); khi `M > 0` có thêm một dòng `warn` chỉ mang id và số đếm.
- Bằng chứng mutation: sáu mutation (ba của plan, ba thêm) đều đỏ ở **assertion**, khôi phục `git checkout --`, `cmp` sạch. `MUT-H7-iv` (xoá cả thư mục) chứng minh Test 7 khẳng định cả hai chiều; `MUT-H7-v` và `MUT-H7-vi` cho đường xoá sự kiện một cặp mutation riêng (đọc id trước; không gỡ file trước transaction).
- Hai comment sửa xong, chỉ comment: `imageUrlResolver.ts` (header — 10 dòng `+`, không một dòng mã) và DDL `event_photo` (luật D-11 tách khỏi lý lẽ). `15-03-MEASUREMENTS.md` ghi nguyên văn D-10/D-11, phần nào giữ phần nào mất, ba điểm gọi `file:dòng`, và cách phát hiện file mồ côi bằng tay.

## Task Commits

1. **Task 1 (tracer): slice dọc, operator xoá một ảnh và URL của nó thành 404** - `8760165` (test, RED) → `4fea9a5` (feat, GREEN)
2. **Task 2: hai đường xoá hàng loạt, đọc id trước, xoá bytes sau commit** - `7ed1f01` (feat, kèm Test 7-12) → `4da1135` (docs: bằng chứng mutation)
3. **Task 3: sửa hai comment, ghi D-11 giữ luật mất lý lẽ** - `3acc5b8` (docs)

**Plan metadata:** commit `docs(15-03)` ngay sau SUMMARY này.

## Decisions Made

- **Quyết định H7 chốt là CÓ**, đủ bốn điều kiện: thao tác tay đã xác nhận, sau commit DB, best-effort, kèm log. Căn cứ: câu xác nhận hứa *"Toàn bộ cấu hình và lịch sử ảnh sẽ mất"* và route phục vụ theo **tên file** chứ không theo hàng DB, nên một file mồ côi là ảnh của người thật vẫn tải được.
- **D-11 giữ luật, mất một lý lẽ.** Nguyên văn D-11 có hai lý do: *"silently deleting real guests' photos on a timer is not acceptable"* (giữ nguyên, nặng hơn khi nay có bytes) và *"since only URLs are stored the table does not grow expensively"* (hết đúng: ~300 KB mỗi hàng, ~150 MB cho 500 khách). Đây là một mệnh đề được tách rõ ở comment DDL, không phải "luật đã đổi".
- **Không có bộ quét dọn mồ côi.** Quyết định có chủ ý (D-11 cấm dọn theo lịch); ba nguồn mồ côi và cách phát hiện bằng tay nằm ở MEASUREMENTS.
- **Đường xoá sự kiện xoá file khi `photosDeleted > 0`**, không khi `result.deleted`: các hàng ảnh bị xoá trước hàng sự kiện, bên trong cùng transaction; bytes mà hàng của chúng đã mất thì là mồ côi, còn bytes mà hàng còn sống thì phải ở lại.
- **`deleteFor` ném `PhotoAssetError('delete_failed')` sau khi thử hết mọi ứng viên**, mang theo `removed`. Chỉ `jobId` sai hình dạng mới trả `0` im lặng. Nếu không, một `unlink` hỏng thật (EACCES) sẽ bị nuốt và không bao giờ hiện trong log đếm.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Cổng tĩnh `localStore.ts` của Task 1 đỏ ở chính `HEAD` trước thay đổi**
- **Found during:** Task 1 (chạy `<verify>`)
- **Issue:** cổng cấm mọi khớp `from .fs.` trong mã của `localStore.ts`, nhưng file đã có `import fs from 'fs'` ở `:2` (dùng ở `:633` để `mkdirSync` thư mục SQLite, không liên quan `event_photo`). Ý định của plan là "không **thêm** fs vào `localStore.ts`".
- **Fix:** hẹp cổng thành "dòng `+` của `git diff -U0 9e15d66 -- localStore.ts` không chứa `unlink|rmSync|readdirSync|writeFileSync|\bfs\b` ngoài comment". Kết quả sạch (dòng `+` khớp duy nhất là một comment nhắc từ `unlink`). Phần kiểm `listEventPhotoJobIds` giữ nguyên và xanh.
- **Files modified:** không (cổng chỉ là lệnh chạy; ghi ở `15-03-MEASUREMENTS.md`)
- **Commit:** `4da1135` (bản ghi)

**2. [Rule 2 - Missing critical] `deleteFor` không thể báo một `unlink` hỏng thật nếu chỉ "nuốt và đếm riêng"**
- **Found during:** Task 1 (thiết kế `deleteFor` so với yêu cầu log "số file không gỡ được")
- **Issue:** chữ ký `deleteFor(jobId): number` của plan chỉ trả số file đã gỡ; nuốt mọi lỗi fs thì EACCES/EBUSY thật không bao giờ hiện trong log, đúng cái mà T-15-14 muốn operator thấy.
- **Fix:** thêm giá trị `'delete_failed'` vào `PhotoAssetRejection` và trường `removed` vào `PhotoAssetError`; `deleteFor` thử hết ứng viên rồi ném `delete_failed` kèm `removed` nếu có file từ chối; `removeAssetFiles` bắt mỗi id, cộng `removed` của lỗi vào tổng. Chữ ký giữ `number`.
- **Files modified:** `mirror-request/src/photos/photoAssetStore.ts`
- **Verification:** Test 5, 11, 11b; `tsc` không có `switch` nào bị vỡ vì giá trị mới.
- **Commit:** `4fea9a5`

**3. [Rule 2 - Missing critical] Một dòng `warn` khi có file không gỡ được, và điều kiện `photosDeleted > 0`**
- **Found during:** Task 1-2
- **Issue:** chỉ một số `not removed: M` trong dòng `info` là dễ lướt qua, và điều kiện `result.deleted` ở đường xoá sự kiện bỏ sót ca hàng sự kiện đã mất nhưng hàng ảnh vừa bị xoá trong transaction.
- **Fix:** thêm một dòng `warn` (chỉ id + số đếm) khi `failed > 0`; đổi điều kiện thành `photosDeleted > 0`.
- **Files modified:** `cmsPhotoRoutes.ts`, `cmsEventRoutes.ts`
- **Commit:** `4fea9a5`, `7ed1f01`

**4. [Rule 3 - Blocking] Cổng tĩnh buộc `deleteFor(` xuất hiện nguyên văn ở cả hai file route, và `listEventPhotoJobIds` phải đứng trước `deleteEvent`/`deleteEventPhotos` trong interface**
- **Found during:** Task 1-2 (đọc cổng thứ tự văn bản)
- **Issue:** cổng so vị trí xuất hiện **đầu tiên** của chuỗi trong mã đã lọc comment; một helper dùng chung giấu `deleteFor(` trong module khác sẽ khiến cổng đỏ, và khai báo `listEventPhotoJobIds` sau `deleteEvent` trong interface cũng đỏ.
- **Fix:** `removeAssetFiles` nhận callback nên mỗi điểm gọi giữ `photoAssets.deleteFor(` tại chỗ; `listEventPhotoJobIds` khai báo ngay trước `deleteEventPhotos` / `deleteEvent` trong hai interface. Không uốn mã sai thứ tự cho vừa cổng: thứ tự thật đúng là thứ tự văn bản.
- **Files modified:** `cmsPhotoRoutes.ts`, `cmsEventRoutes.ts`, `photoAssetStore.ts`
- **Commit:** `4fea9a5`, `7ed1f01`

### Other deviations

- **Task 3 phần lớn đã được 15-02 làm:** 15-02 đã sửa header `imageUrlResolver.ts` và DDL `event_photo` (Deviation 3 của nó). Task này không viết từ đầu mà **hoàn tất**: thêm đoạn "file này vẫn không tải ảnh, allow-list ở `photoUrlPolicy.ts`" vào header; tách mệnh đề luật/lý lẽ D-11, thêm con số 300 KB / 150 MB và ba điểm gọi tay vào DDL. Cổng "KHÔNG CÓ THAY ĐỔI NÀO" vẫn xanh vì có 10 dòng `+` so với `HEAD` của task.
- **Thêm ba mutation ngoài ba của plan** (`MUT-H7-iv/v/vi`) và hai test ngoài danh sách (Test 2b, 4b, 5b, 11b): để đường xoá sự kiện và chiều thứ hai của Test 7 không chỉ được bảo vệ bởi `MUT-H7-i`.

**Total deviations:** 4 auto-fixed (2 Rule 2, 2 Rule 3). **Impact on plan:** không đổi phạm vi và không nới luật; hai thay đổi Rule 2 làm log của T-15-14 trung thực hơn.

## TDD Gate Compliance

- **Task 1 (tracer, `tdd="true"`):** RED commit `8760165` (`test(15-03)`) chỉ chứa Test 1, import các module đã có nên thất bại trên **assertion**: `expected true to be false` ở `fs.existsSync(...)` (file còn trên đĩa sau khi hàng đã mất); khẳng định tiền điều kiện (`GET` trả 200 trước khi xoá) xanh. `gsd_run check tdd-red-evidence` trả `RED_EVIDENCE_OK` / `target_test_failed` (bản ghi dựng từ báo cáo JSON của vitest sang TAP). GREEN commit `4fea9a5` (`feat(15-03)`). Test 2-6 **không** có commit RED riêng: chúng gọi `deleteFor` / `listEventPhotoJobIds` chưa tồn tại nên lỗi là `TypeError`, tức `INVALID_RED` theo `tdd.md`; chúng vào cùng GREEN.
- **Task 2 (`tdd="true"`): vi phạm thứ tự, ghi thẳng.** Tôi cài mã (`cmsPhotoRoutes.ts` clear handler, `cmsEventRoutes.ts`) **trước** khi viết Test 7-12, nên các test xanh ngay khi viết ("unexpected GREEN") và không có commit `test(15-03)` đỏ cho Task 2. Điều tra: không phải test sai, vì mã đã đúng khi test được viết. Bằng chứng RED được thay bằng **mutation** (`MUT-H7-i..vi`) làm đúng các test đó đỏ trên assertion. Không có `refactor(15-03)`.
- **Task 3** là `type="auto"` không `tdd`.

## Tracer Feedback Gate

`HUMAN_VERIFY_MODE=end-of-phase`, auto mode tắt, `<verify>` của tracer chỉ có `<automated>` và không có `gate="blocking-human"`. Chạy lại toàn bộ `<verify>` của Task 1 (test mới, bốn file hồi quy, `tsc`, các cổng tĩnh với cổng `localStore.ts` đã hẹp) trước khi mở rộng: xanh. `⚡ Tracer verified end-to-end — expanding`.

## Issues Encountered

- **Bằng chứng trên Node v24.15.0, không phải 20.x** (`engines.node` ghi `20.x`; máy này không có Node 20). Các test ở đây chỉ dùng `fs`, `better-sqlite3` và `supertest`, nên rủi ro nhỏ hơn 15-02, nhưng vẫn là runtime khác production.
- **Cửa sổ mồ côi còn đó:** một lần tải đang bay đúng lúc operator xoá hàng đó vẫn có thể để lại file sau khi `deleteFor` đã chạy. Chưa đo được tần suất; giảm thiểu (một `deleteFor` lặp lại sau khi tải xong) không cài vì nó thêm đường xoá thứ tư. Ghi ở MEASUREMENTS.
- **Cờ điều kiện đua trong đường hàng loạt:** một ảnh được ghi giữa lúc `listEventPhotoJobIds` và lúc xoá hàng sẽ được đếm trong `photosDeleted` nhưng không có trong danh sách id, tức một file mồ côi. Cùng lớp với mục trên, cùng không được đóng ở đây.
- Không có test phụ thuộc thời gian nào đỏ trong lần chạy đầy đủ cuối (120/120).

## User Setup Required

Không có gì mới. Không khoá `.env` mới, không migration, không lệnh `pm2 restart` (plan này không chạy). Hai việc còn lại từ 15-02 vẫn nguyên: bước `chmod` OPS-03 lên `data/photos`, và `PHOTO_URL_ALLOWED_HOSTS` bắt buộc ở production.

## Next Phase Readiness

- 15-04 mở rộng predicate sweep theo `PHOTO_ROUTE_PREFIX`; khi nó ghi đè bản cũ cùng `jobId` mà sniff ra kiểu khác (`.png` thay `.jpg`), file cũ khác đuôi không bị thay. `deleteFor` gỡ **mọi** đuôi của một `jobId` nên việc xoá hàng sau đó sẽ dọn cả hai, nhưng một lần ghi đè (không xoá) vẫn để lại file đuôi cũ: cần xử lý ở 15-04 nếu muốn tránh hai bản của một ảnh.
- Hai điều chờ người dùng, không phải blocker cho code: backfill 23 ảnh cũ và sao lưu `data/photos` ra host khác (như đã ghi ở 15-02).

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới ngoài threat model của plan (không route, không khoá, không bảng, không gói npm mới). T-15-12 → Test 1, 7, 8 + `MUT-H7-i/iv/v`; T-15-13 → Test 4, 4b; T-15-14 → Test 5, 10, 11, 11b + `MUT-H7-ii/iii/vi`. T-15-SC: không cài gói nào.

## Self-Check: PASSED

- File tạo mới tồn tại: `mirror-request/test/photo-asset-delete.test.ts`, `.planning/phases/15-photo-pipeline-integrity/15-03-MEASUREMENTS.md`.
- Commit tồn tại: `8760165`, `4fea9a5`, `7ed1f01`, `4da1135`, `3acc5b8`; `git rev-list --count 9e15d66..HEAD` = 5 (trước commit SUMMARY).
- `git diff --diff-filter=D --name-only 9e15d66..HEAD` rỗng; `git diff --check` sạch; `git diff --stat -- dslrbooth-agent/` rỗng; `git status --porcelain -- mirror-request/data/photos` rỗng.
- `npm --prefix mirror-request test`: 120 file / 1433 test xanh; `tsc --noEmit` exit 0; mọi cổng `<automated>` kiểu `node -e` của Task 1-3 exit 0 (cổng `localStore.ts` của Task 1 đã hẹp như Deviation 1).

---
*Phase: 15-photo-pipeline-integrity*
*Completed: 2026-10-13*
