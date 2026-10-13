---
phase: 15-photo-pipeline-integrity
plan: 01
subsystem: photo-pipeline
tags: [url-allow-list, ssrf-gate, config-fail-fast, queue-service, vitest, mutation-evidence]

requires:
  - phase: 11-retake-and-print-approval
    provides: "pending_print slot, finalizePendingPrint() va duong no_photo that"
  - phase: 18-observability-and-gates
    provides: "tieu chuan bang chung la mutation (D-05), khong phai doc ma"
provides:
  - "mirror-request/src/photos/photoUrlPolicy.ts: parseAllowedPhotoUrl, isPhotoHostAllowed, PhotoUrlRejection"
  - "Khoa .env PHOTO_URL_ALLOWED_HOSTS (khong mac dinh, fail-fast o production) di qua constructor QueueService"
  - "Hai diem vao file_upload (onFileUpload, recordWalkInUpload) di qua CUNG mot ham cong"
affects: [15-02, 15-03, 15-04, 15-06, 15-07, deploy-production-env]

actuals:
  tokens: 12700
  tasks: 3
  commits: 4
plan_head_before: 2aeb330cb5a9f0556b913cde3d142c14fc06dcc4
plan_head_after: 0f547a663de09b41fb5d04ec5a4906fd1f5dae51

tech-stack:
  added: []
  patterns:
    - "Ham chinh sach thuan nhan danh sach qua tham so, khong doc config (de test khong phu thuoc .env may chay)"
    - "Khop host: bang HOAC la ten mien con, label-bounded (h === entry || h.endsWith('.' + entry))"
    - "Dong log tu choi chi noi suy subject + reason + hostname; thong diep duoc dung o mot ham, nhanh tu choi giu queueLogger.warn rieng"

key-files:
  created:
    - mirror-request/src/photos/photoUrlPolicy.ts
    - mirror-request/test/photo-url-policy.test.ts
    - .planning/phases/15-photo-pipeline-integrity/15-01-MEASUREMENTS.md
  modified:
    - mirror-request/src/queue/queueService.ts
    - mirror-request/src/config.ts
    - mirror-request/src/types.ts
    - mirror-request/.env.example
    - mirror-request/vitest.config.ts
    - mirror-request/test/config-validation.test.ts
    - mirror-request/test/queue-file-upload-print.test.ts
    - mirror-request/test/queue-event-coverage.test.ts
    - mirror-request/test/queue-ignored-branches.test.ts

key-decisions:
  - "Chi nhan https: (quyet dinh cua plan nay, khong phai cua ROADMAP); 'scheme' la ly do rieng trong log de khong lan voi host_not_allowed"
  - "Danh sach rong = cho moi host o dev/test, va la loi khoi dong o production (tien le DISPLAY_IP_WHITELIST); hai nua duoc rang buoc bang Test 7b va Test 12a/12c"
  - "Thong diep tu choi do ham photoUrlRejectionMessage() dung, con queueLogger.warn nam o chinh nhanh tu choi de thoa invariant nguon D11-09"
  - "Muc allow-list dau cham dau (.example.com) KHONG duoc bo dau cham; chi trim, ha chu thuong, bo MOT dau cham cuoi, bo muc rong"

requirements-completed: [PHO-05]

coverage:
  - id: D1
    description: "photoUrl khong parse duoc hoac co host ngoai allow-list khong duoc ben hoa va khong duoc gui; job di duong no_photo that kem mot dong log co ly do + hostname"
    requirement: PHO-05
    verification:
      - kind: integration
        ref: "mirror-request/test/photo-url-policy.test.ts#Test 1, Test 2, Test 4 (LocalStore that)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Khop host la 'bang hoac ten mien con'; evilexample.com va example.com.attacker.test bi tu choi; endsWith tran bi mot test chan"
    requirement: PHO-05
    verification:
      - kind: unit
        ref: "mirror-request/test/photo-url-policy.test.ts#Test 5, Test 6, Test 6b, Test 7"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hai diem vao file_upload (bound-job va walk-in) di qua mot ham chung; URL bi tu choi khong de lai hang event_photo hay WALKIN-*"
    requirement: PHO-05
    verification:
      - kind: integration
        ref: "mirror-request/test/photo-url-policy.test.ts#Test 10, Test 10b"
        status: pass
    human_judgment: false
  - id: D4
    description: "Dong log tu choi mang ly do + hostname, khong mang URL, path, query hay userinfo (D-13)"
    requirement: PHO-05
    verification:
      - kind: unit
        ref: "mirror-request/test/photo-url-policy.test.ts#Test 1, Test 11"
        status: pass
    human_judgment: false
  - id: D5
    description: "Allow-list rong o production lam service khong khoi dong duoc; khoa doc qua toCSV voi fallback []; ma thuc thi cua policy va config khong chua literal ten mien nha cung cap"
    requirement: PHO-05
    verification:
      - kind: unit
        ref: "mirror-request/test/photo-url-policy.test.ts#Test 12a, 12b, 12c"
        status: pass
      - kind: other
        ref: "gate tinh SC4 (Task 3, gate 2) + MUT-P05-iv"
        status: pass
    human_judgment: false
  - id: D6
    description: "isFetchableShareUrl() va extractDirectImageUrl() khong bi sua mot dong nao; dslrbooth-agent/ khong bi cham"
    requirement: PHO-05
    verification:
      - kind: other
        ref: "git diff --stat 2aeb330..HEAD -- mirror-request/src/display/imageUrlResolver.ts dslrbooth-agent/ (rong)"
        status: pass
    human_judgment: false

duration: 33min
completed: 2026-10-13
status: complete
---

# Phase 15 Plan 01: Photo URL allow-list (PHO-05) Summary

**Cổng parse + allow-list host đọc từ `.env` (`PHOTO_URL_ALLOWED_HOSTS`) đặt trước mọi lần ghi ở cả hai điểm vào `file_upload`; một URL có host lạ đi hết đường tới `no_photo` thật, không bền hoá, không gửi, và chỉ để lại một dòng log mang lý do + hostname.**

## Performance

- **Duration:** 33 min
- **Started:** 2026-10-13T06:47:48Z
- **Completed:** 2026-10-13T07:20:30Z
- **Tasks:** 3 (Task 1 là `tracer`, Task 2-3 là `auto`)
- **Files modified:** 12 (3 tạo mới, 9 sửa)

## Accomplishments

- `photoUrlPolicy.ts`: `parseAllowedPhotoUrl` kiểm theo thứ tự `empty` → `unparseable` → `scheme` → `credentials` → `host_not_allowed`; `isPhotoHostAllowed` khớp "bằng hoặc là tên miền con" có ranh giới label. Module không import `config.ts`, không log, không ném.
- `onFileUpload` và `recordWalkInUpload` đều gọi `parseAllowedPhotoUrl` trước mọi lần đọc/ghi slot. Nhánh từ chối không gọi `setPendingPrintPhotoUrl` nên slot giữ `photo_url` NULL, `finalizePendingPrint` rẽ `closeJobNoPhoto`.
- Khoá `PHOTO_URL_ALLOWED_HOSTS` đi `toCSV` (fallback `[]`) → `EnvConfig` → `Pick<EnvConfig, …>` của constructor `QueueService`. Rỗng ở production làm `loadConfig()` ném, thông điệp nêu tên khoá và dẫn PHO-05.
- Năm mutation (`MUT-P05-i` … `-v`) đều đỏ ở **assertion**, khôi phục, `cmp` sạch; ghi nguyên văn trong `15-01-MEASUREMENTS.md`.
- Suite đầy đủ: 117 file / 1388 test xanh (baseline đo ở BASE: 116 file / 1367 test), `tsc --noEmit` exit 0.

## Task Commits

1. **Task 1 (tracer): slice dọc PHO-05** - `e6eddb0` (test, RED) → `81890ca` (feat, GREEN)
2. **Task 2: điểm vào thứ hai và ca biên** - `f2e4814` (test)
3. **Task 3: fail-fast production, `.env.example`, gate tĩnh** - `0f547a6` (feat)

**Plan metadata:** commit `docs(15-01)` ngay sau SUMMARY này.

## Files Created/Modified

- `mirror-request/src/photos/photoUrlPolicy.ts` - cổng parse + allow-list (hàm thuần, nhận danh sách qua tham số)
- `mirror-request/src/queue/queueService.ts` - field `photoUrlAllowedHosts`, union `Pick<EnvConfig, …>`, hai lời gọi cổng, `photoUrlRejectionMessage()`
- `mirror-request/src/config.ts`, `types.ts`, `vitest.config.ts` - khoá mới, kiểu, pin `''` cho suite, khối fail-fast thứ năm
- `mirror-request/.env.example` - khoá + giá trị mẫu + khối comment (nơi duy nhất có tên miền nhà cung cấp)
- `mirror-request/test/photo-url-policy.test.ts` - 21 test (slice dọc, biên, riêng tư, walk-in, cấu hình)
- `mirror-request/test/config-validation.test.ts`, `queue-file-upload-print.test.ts`, `queue-event-coverage.test.ts`, `queue-ignored-branches.test.ts` - cập nhật fixture (xem Deviations)
- `.planning/phases/15-photo-pipeline-integrity/15-01-MEASUREMENTS.md` - BASE sha + bằng chứng mutation

## Decisions Made

- Chỉ nhận `https:`; `scheme` là lý do riêng trong log để một nhà cung cấp tương lai chỉ phát `http` không bị nhầm với allow-list rỗng (Pitfall 4).
- Hàm dựng thông điệp (`photoUrlRejectionMessage`) trả chuỗi thay vì tự ghi log, để mỗi nhánh từ chối tự giữ một `queueLogger.warn(...)` nhìn thấy được. Invariant nguồn D11-09 (`queue-ignored-branches`) đòi mọi `return` sớm trong `onFileUpload` đứng sau một lời gọi `queueLogger`.
- Entry allow-list chỉ được chuẩn hoá bằng trim / hạ chữ thường / bỏ MỘT dấu chấm cuối / bỏ mục rỗng, đúng plan. Một entry viết `.example.com` (chấm đầu) sẽ không bao giờ khớp. Plan không yêu cầu bỏ dấu chấm đầu nên không làm; xem Next Phase Readiness.
- `this.photoUrlAllowedHosts = config.PHOTO_URL_ALLOWED_HOSTS ?? []` để các fixture `CONFIG` cũ (không có khoá) vẫn chạy; `getConfig()` thật luôn trả mảng và production rỗng thì không khởi động.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Fixture dùng `http://` bị cổng https-only từ chối**
- **Found during:** Task 1 (chạy hồi quy `queue-file-upload-print.test.ts`)
- **Issue:** Hai test (`queue-file-upload-print`, `queue-event-coverage`) dùng URL `http://example.com/x.jpg` làm dữ liệu tuỳ ý. Quy tắc `https:` là quyết định có chủ đích của plan, và danh sách host không sửa được lỗi scheme.
- **Fix:** Đổi sang `https://example.com/x.jpg` ở hai file, kèm một câu comment nói scheme không phải thứ test đó chứng minh. Không nới luật.
- **Files modified:** `mirror-request/test/queue-file-upload-print.test.ts`, `mirror-request/test/queue-event-coverage.test.ts`
- **Verification:** hai file xanh; suite đầy đủ xanh
- **Committed in:** `81890ca`

**2. [Rule 3 - Blocking] Invariant nguồn D11-09 đòi `queueLogger` trong nhánh từ chối, và một test ghim nguyên văn dòng log "empty"**
- **Found during:** Task 1 (chạy toàn suite)
- **Issue:** `queue-ignored-branches` có hai ca: (a) mọi `return` sớm trong `onFileUpload` phải đứng sau một lời gọi `queueLogger` trong chính nhánh đó, (b) dòng `carried no URL` được `toBe(...)` bằng một chuỗi cố định. Bản cài đầu tiên gọi một method `logPhotoUrlRejection` nên trượt (a); dòng log thống nhất mới làm trượt (b).
- **Fix:** (a) đổi helper thành `photoUrlRejectionMessage()` trả chuỗi, mỗi nhánh tự gọi `queueLogger.warn(...)`. (b) cập nhật chuỗi mong đợi sang dòng thống nhất mới `…rejected, not stored and not sent: reason=empty host=(none) (carried no URL in photoUrl or param2)`, giữ cụm `carried no URL` để grep cũ vẫn thấy; điều ca đó ghim (đúng một dòng, nêu job, không có giá trị URL) không đổi.
- **Files modified:** `mirror-request/src/queue/queueService.ts`, `mirror-request/test/queue-ignored-branches.test.ts`
- **Verification:** `queue-ignored-branches.test.ts` xanh (10 test)
- **Committed in:** `81890ca`

**3. [Rule 3 - Blocking] Ba ca "production không ném" trong `config-validation.test.ts` thiếu khoá mới**
- **Found during:** Task 3
- **Issue:** Sau khi thêm khối fail-fast, ba ca production thành công ném vì `PHOTO_URL_ALLOWED_HOSTS`, không phải vì điều chúng định chứng minh.
- **Fix:** Thêm `process.env.PHOTO_URL_ALLOWED_HOSTS = 'photos.example'` kèm comment, theo đúng tiền lệ dòng `CMS_IP_WHITELIST` trong chính file đó. Ở ca thứ ba đặt trước `expect(...).toThrowError(/CMS_IP_WHITELIST/)` để ca đó chỉ đỏ vì khoá CMS.
- **Files modified:** `mirror-request/test/config-validation.test.ts`
- **Verification:** 32 test của hai file xanh
- **Committed in:** `0f547a6`

---

**Total deviations:** 3 auto-fixed (3 Rule 3 - fixture/invariant phải theo hợp đồng mới)
**Impact on plan:** Không đổi phạm vi, không nới luật, không sửa `isFetchableShareUrl`/`extractDirectImageUrl`. Cả ba chỉ là test cũ ghim hành vi mà chính plan này thay đổi có chủ đích.

## TDD Gate Compliance

- **Task 1 (tracer, `tdd="true"`):** RED commit `e6eddb0` (`test(15-01)`) chạm Test 1-4 và chỉ import `QueueService`/`LocalStore` đã có, nên thất bại trên **assertion** chứ không phải lỗi import. 3/4 đỏ (Test 1: `expected 'https://cdn.example.invalid/p/guest-p…' to be undefined`; Test 2: `expected 'completed' to be 'no_photo'`; Test 4: `expected '…/i/shared' to be undefined`), Test 3 (đường thuận) xanh như dự kiến. `gsd_run check tdd-red-evidence` trả `RED_EVIDENCE_OK` / `target_test_failed` (bản ghi dựng từ báo cáo JSON của vitest, làm phẳng sang TAP vì bộ phân loại không đọc TAP lồng nhau của vitest). GREEN commit `81890ca` (`feat(15-01)`). Không có REFACTOR.
- **Task 2 (`tdd="true"`):** RED/GREEN **bị gộp**. Task 1 đã cài đủ luật (chuẩn hoá hai vế, cổng ở cả hai điểm vào, log chỉ có reason + hostname) nên Test 5-11 xanh ngay khi viết. Đó là "unexpected GREEN" theo tdd.md; điều tra cho thấy nó đúng như mong đợi, không phải test sai. Bằng chứng RED thay bằng **mutation**: `MUT-P05-i/ii/iii` làm đúng các test đó đỏ trên assertion. Không có commit `feat(15-01)` riêng cho Task 2 vì không có mã nguồn thay đổi; commit của nó là `test(15-01)` `f2e4814`.
- **Task 3** là `type="auto"` không `tdd`.

## Tracer Feedback Gate

`HUMAN_VERIFY_MODE=end-of-phase`, auto mode tắt, `<verify>` của tracer chỉ có `<automated>` (không có `<human-check>`) và không có `gate="blocking-human"`. Chạy lại toàn bộ `<verify>` của Task 1 từ đầu tới cuối trước khi mở rộng: xanh. `⚡ Tracer verified end-to-end — expanding`.

## Issues Encountered

- **Baseline trong plan lệch.** Plan ghi baseline "111 file / 1296 test" (Phase 18). Đo ở BASE `2aeb330` cho **116 file / 1367 test**; sau plan là 117 / 1388. Đã ghi trong `15-01-MEASUREMENTS.md`.
- **Một test phụ thuộc thời gian đỏ khi máy bận.** `test/notification-sweep-limit.test.ts` (NOT-04, "hung receiver") đỏ hai lần với `expected 4 to be 5` khi load average ~23 do các tiến trình khác trên máy (jest, rustc); xanh ở lần chạy đầy đủ sau đó (117/117). Test này không dùng `QueueService` hay `photoUrlPolicy`. Không sửa vì ngoài phạm vi; ghi lại để ai gặp sau không nghi nhầm PHO-05.
- Mutation `MUT-P05-iv`/`-v` khôi phục `config.ts` bằng bản sao `cp` (không `git checkout --`) vì lúc đó `config.ts` còn thay đổi chưa commit; `cmp` sạch ở cả hai.

## User Setup Required

**Production cần thêm một khoá vào `.env` TRƯỚC lần khởi động lại tiếp theo.** `PHOTO_URL_ALLOWED_HOSTS` là khoá bắt buộc ở `NODE_ENV=production`: để trống hoặc thiếu thì service **không khởi động** (cố ý, theo tiền lệ `DISPLAY_IP_WHITELIST`). Giá trị mẫu trong `mirror-request/.env.example` là `fotoshare.co`; giá trị thật là hostname của nhà cung cấp sharing đang dùng. Plan này không chạy `pm2 restart` và không chạm `mirror-request/data/`, nên chưa có gì bị ảnh hưởng cho tới lần deploy kế tiếp. Chưa ghi khoá này vào `OPS-RUNBOOK.md` (ngoài `files_modified` của plan).

## Next Phase Readiness

- 15-02 (PHO-03) có thể gọi `parseAllowedPhotoUrl(url, allowedHosts)` cho URL ảnh CDN mà không cần sửa gì ở đây; một entry phủ cả host trang lẫn host CDN nhờ luật tên miền con.
- Nên biết: entry viết với dấu chấm đầu (`.example.com`) không khớp gì. Nếu vận hành viên quen viết kiểu đó, cân nhắc bỏ dấu chấm đầu ở `normalizeHost` (một thay đổi một dòng và một test), nhưng đó là thay đổi hành vi nên không làm trong plan này.
- `URL.toString()` chuẩn hoá chuỗi (hạ host, thêm `/` cho URL không path). URL đã lưu từ trước không bị đụng; URL mới được lưu ở dạng chuẩn hoá. Với dạng `https://host/i/abc` đang dùng thì không đổi.
- Không còn blocker cho các plan sau trong wave.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới ngoài threat model của plan (T-15-01..T-15-04 đều có mitigation và bằng chứng: Test 1/2/10, Test 5/6, Test 11 + `MUT-P05-iii`, Test 12a + `MUT-P05-iv/v`). T-15-SC: không cài gói nào.

## Self-Check: PASSED

- File tạo mới tồn tại: `photoUrlPolicy.ts`, `photo-url-policy.test.ts`, `15-01-MEASUREMENTS.md`.
- Commit tồn tại: `e6eddb0`, `81890ca`, `f2e4814`, `0f547a6`; `git rev-list --count 2aeb330..HEAD` = 4.
- `git diff --stat 2aeb330..HEAD -- mirror-request/src/display/imageUrlResolver.ts dslrbooth-agent/` rỗng; `git diff --check` sạch.
- Tất cả gate `<automated>` kiểu `node -e` của Task 1-3 exit 0; `npm --prefix mirror-request run typecheck` exit 0; `npm --prefix mirror-request test` 117 file / 1388 test xanh.

---
*Phase: 15-photo-pipeline-integrity*
*Completed: 2026-10-13*
