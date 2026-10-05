---
phase: 14-durability-integrity
plan: 07
subsystem: database
tags: [sqlite, better-sqlite3, retention, transaction, sto-05, audit-m7, orphan-jobs]

requires:
  - phase: 14-durability-integrity
    provides: "14-06: LocalStore.ingestRegistration() là chỗ định nghĩa tập bảng một lần nạp ghi (registration, processed_id, queue_job); retention giữ ba bảng này nhất quán với nhau"
  - phase: 14-durability-integrity
    provides: "14-01: scripts/backupDatabase.ts và BACKUP_DEST_DIR, dùng làm điểm hồi phục mà chế độ xoá thật đòi (NO_RECENT_BACKUP) và làm nguồn bản copy production"
provides:
  - "LocalStore.deleteRegistrationsOlderThan(cutoffMs, limit): xoá registration cùng pending_print, notification_record, queue_job, processed_id trong MỘT transaction mỗi lô; event_photo được giữ có chủ đích"
  - "LocalStore.countRetentionCandidates(cutoffMs) và src/state/retentionQueries.ts: phép đếm chỉ-đọc dùng chung cho LocalStore và cho chế độ khô của script"
  - "mirror-request/scripts/retention.ts và npm script db:retention: mặc định chế độ khô, RETENTION_DAYS không có mặc định, REFUSING_PRODUCTION, NO_RECENT_BACKUP"
  - "14-MEASUREMENTS.md § STO-05: phép SO xoá lẻ (84 job mồ côi, 74 registration not found) so với xoá theo cặp (0 và 0) trên bản copy production"
  - "UAT-PENDING-v1.1.md dòng B-2: operator chọn cửa sổ retention và quyết định có bật chạy định kỳ"
affects: [16-queue-cms, 19-docs-runbook-cleanup]

actuals:
  tokens: 11369   # chars/4 trên các dòng thêm vào của diff a63085c..HEAD (45476 ký tự, gồm MEASUREMENTS), ước 64000
  tasks: 3
  commits: 4      # đo: git rev-list --count a63085cfe22c..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: a63085cfe22cab3b8975eec66a1e8535a4af3343
plan_head_after: cf26e8012703cf0f788694ef4be275a95fa71303

tech-stack:
  added: []
  patterns:
    - "chứng minh bằng phép SO hai nửa trên cùng dữ liệu: nửa xấu được TẠO RA bằng đúng thao tác runbook, vì baseline đã là 0 nên '0 sau khi chạy' một mình không chứng minh gì"
    - "chế độ khô mở kết nối { readonly: true } và không qua LocalStore; chỉ đường xoá thật mới nạp LocalStore (require trễ, store được tiêm vào để test)"
    - "ba cửa chặn thay cho một checkpoint ở thời điểm nó thực sự quan trọng: mặc định khô, REFUSING_PRODUCTION (so cả đường dẫn lẫn inode), NO_RECENT_BACKUP"

key-files:
  created:
    - mirror-request/scripts/retention.ts
    - mirror-request/src/state/retentionQueries.ts
    - mirror-request/test/retention-paired-delete.test.ts
    - mirror-request/test/retention-script.test.ts
  modified:
    - mirror-request/src/state/localStore.ts
    - mirror-request/package.json
    - .planning/phases/14-durability-integrity/14-MEASUREMENTS.md
    - .planning/UAT-PENDING-v1.1.md

key-decisions:
  - "Chế độ khô KHÔNG đi qua new LocalStore(): constructor mở read-write rồi chạy bootstrap/migrate/createIndexes, một mutation thật trên production. Phép đếm tách ra retentionQueries.ts để chế độ khô dùng kết nối chỉ-đọc và không cần .env hợp lệ của service"
  - "Mỗi lô SELECT id và các DELETE nằm trong cùng một transaction, mở bằng .immediate(): một dòng nạp lại giữa lúc chọn và lúc xoá (INSERT OR REPLACE đặt lại received_at) không bị xoá theo một quyết định cũ"
  - "Các bảng con khoá theo hợp của registration id và job id tìm được, không chỉ theo registration id; queue_job khớp cả id lẫn registration_id"
  - "RETENTION_DAYS phải là số nguyên từ 1 đến 36500: 0 sẽ lấy cả khách đang xếp hàng, phân số không phải một cửa sổ ai đã chọn"
  - "Cutoff theo received_at (INTEGER, lúc service này nhận), không registered_at (TEXT của nguồn)"

requirements-completed: [STO-05]

coverage:
  - id: D1
    description: "xoá theo cặp để lại 0 queue_job mồ côi và 0 notification_record registration not found, trong khi xoá lẻ sinh ra N mồ côi (phép SO)"
    requirement: "STO-05"
    verification:
      - kind: unit
        ref: "mirror-request/test/retention-paired-delete.test.ts#1 (xoá lẻ -> 5 mồ côi), #2 (xoá theo cặp -> 0), #4 (sweep thật: 5 registration not found rồi 0)"
        status: pass
      - kind: other
        ref: "14-MEASUREMENTS.md § STO-05: bản copy production, cutoff 40 ngày, xoá lẻ 84 mồ côi và 74 registration not found, xoá theo cặp 0 và 0"
        status: pass
    human_judgment: false
  - id: D2
    description: "event_photo không bao giờ bị xoá"
    requirement: "STO-05"
    verification:
      - kind: unit
        ref: "mirror-request/test/retention-paired-delete.test.ts#3 (dòng ảnh sống sót, guest_name còn đọc được)"
        status: pass
      - kind: other
        ref: "14-MEASUREMENTS.md § STO-05: event_photo 23 trước, 23 sau trên bản copy production"
        status: pass
    human_judgment: false
  - id: D3
    description: "mỗi lô nguyên tử: lỗi ở lô hai để lô một commit sạch và các khách còn lại nguyên đủ năm bảng"
    requirement: "STO-05"
    verification:
      - kind: unit
        ref: "mirror-request/test/retention-paired-delete.test.ts#7"
        status: pass
      - kind: other
        ref: "phép thử đảo: thay this.db.transaction bằng hàm gọi thẳng làm test 7 đỏ với 'unprocessed queue_job: expected +0 to be 2'; đã hoàn lại, file khớp byte"
        status: pass
    human_judgment: false
  - id: D4
    description: "script mặc định khô, từ chối khi thiếu RETENTION_DAYS, từ chối production khi chưa xác nhận, từ chối khi không có backup mới"
    requirement: "STO-05"
    verification:
      - kind: unit
        ref: "mirror-request/test/retention-script.test.ts (6 test, gồm dry run giữ file byte-bằng-byte)"
        status: pass
      - kind: other
        ref: "chạy npm run db:retention thật: RETENTION_DAYS_MISSING, RETENTION_DRY_RUN, REFUSING_PRODUCTION (cả qua symlink), NO_RECENT_BACKUP, RETENTION_DAYS_INVALID, đều trên bản copy"
        status: pass
    human_judgment: false
  - id: D5
    description: "cửa sổ retention là quyết định nghiệp vụ chưa ai chọn; không có cron; có một dòng chờ operator"
    requirement: "STO-05"
    verification:
      - kind: other
        ref: "UAT-PENDING-v1.1.md dòng B-2; crontab không có db:retention, entry db:backup còn"
        status: pass
    human_judgment: true

duration: ~45min
completed: 2026-10-05
status: complete
---

# Phase 14 Plan 07: Retention xoá theo cặp (STO-05) Summary

**`LocalStore.deleteRegistrationsOlderThan()` xoá `registration` cùng `queue_job` và ba bảng khoá theo cùng id trong một transaction mỗi lô, và `npm run db:retention` bọc nó sau ba cửa chặn (mặc định khô, từ chối production, đòi backup mới). Trên bản copy production, cùng 89 `registration` và cùng cutoff: xoá lẻ để lại 84 job mồ côi và 74 `registration not found`, xoá theo cặp để lại 0 và 0; `event_photo` giữ nguyên 23. Việc chọn cửa sổ retention và việc bật chạy định kỳ chưa ai quyết, nên là dòng `B-2`, không phải một giá trị đoán.**

## Performance

- **Duration:** khoảng 45 phút (02:31Z-02:44Z đo đồng hồ), phần lớn là phép đo trên bản copy
- **Tasks:** 3 (Task 1 tracer TDD, Task 2 script, Task 3 đo và ghi sổ)
- **Files modified:** 8 (4 tạo mới, 4 sửa)

## Accomplishments

- M7 đóng bằng đúng lời giải audit gọi là đúng: một script và tài liệu, không một ràng buộc schema. `grep` không thấy `REFERENCES` hay `FOREIGN KEY` nào trong mã SQL của `localStore.ts`.
- Phép chứng minh là một phép SO ở cả hai mức. Test 1 và 2 trên fixture (5 khách: xoá lẻ cho đúng 5 mồ côi, xoá theo cặp cho 0). Trên bản copy production: xoá lẻ 89 `registration` cho **84** job mồ côi, và sau khi giả lập ảnh về cho từng job rồi chạy `NotificationService.sweep()` thật, **74** `notification_record` mang `registration not found`; xoá theo cặp cho **0** và **0**. Con số 74 chứ không phải 84 vì 10 job đã có sẵn một `notification_record` ở trạng thái cuối mà `enqueueNotification()` không kéo lại; tôi ghi nó thay vì làm tròn.
- `RETENTION_DELETED batches=2 pending_print=49 notification_record=11 queue_job=84 processed_id=88 registration=89`, `RETENTION_AFTER registrations=0 orphan_jobs=0`. 136 khách còn lại giữ đủ `registration`, `queue_job`, `processed_id`; `integrity_check = ok`; 136 job `queued` đều thuộc nhóm còn lại.
- `event_photo`: 23 trước, 23 sau, trên dữ liệu thật.
- Chế độ khô không chạm gì: mở kết nối `{ readonly: true }`, và test giữ file byte-bằng-byte.
- Phép thử đảo cho thấy test 7 bắt được lô không nguyên tử: thay `this.db.transaction` bằng hàm gọi thẳng thì test 7 đỏ (`unprocessed queue_job: expected +0 to be 2`); đã hoàn lại.

## Task Commits

1. **Task 1 RED:** `5a707a9` (test): 7 test, đỏ vì hai phương thức chưa tồn tại
2. **Task 1 GREEN:** `5e15fdf` (feat): `countRetentionCandidates` và `deleteRegistrationsOlderThan`
3. **Task 2:** `f96dba7` (feat): `scripts/retention.ts`, `retentionQueries.ts`, npm script, `test/retention-script.test.ts`
4. **Task 3:** `cf26e8f` (docs): § STO-05 trong `14-MEASUREMENTS.md` và dòng `B-2`

**Plan metadata:** commit docs ngay sau SUMMARY này.

## Files Created/Modified

- `mirror-request/src/state/localStore.ts` - hai phương thức, comment header nêu vì sao là script chứ không phải FK (D-09), vì sao `event_photo`/`webhook_replay`/`agent_event_replay` không bị xoá, vì sao `received_at`
- `mirror-request/src/state/retentionQueries.ts` - phép đếm chỉ-đọc, không import config hay logger
- `mirror-request/scripts/retention.ts` - script, các bước từ chối đặt tên bằng tiền tố định danh
- `mirror-request/package.json` - `db:retention`
- `mirror-request/test/retention-paired-delete.test.ts` - 7 test; `mirror-request/test/retention-script.test.ts` - 6 test
- `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md` - § STO-05
- `.planning/UAT-PENDING-v1.1.md` - dòng `B-2` (không xoá, không sửa dòng nào khác)

## Decisions Made

Xem `key-decisions` ở frontmatter. Hệ quả đáng biết nhất: `B-2` phải được operator đọc kỹ trước khi bật trên production, vì một lần xoá thật ở đó đổi baseline của `UAT-PENDING-v1.1.md` § A (xem "Cần người dùng quyết định").

## Deviations from Plan

### Auto-fixed Issues

None. Không có lỗi nào của mã đã có cần sửa.

### Thay đổi so với chữ của plan (không phải sửa lỗi)

**1. [Rule 3 - gate sai] Gate hình dạng của Task 1 đỏ oan vì một comment có từ trước.** Gate lọc dòng comment bằng `^\s*(\/\/|\*|\/\*)` rồi tìm `/FOREIGN KEY/i`. Nó trả `CO FOREIGN KEY` vì `localStore.ts` dòng 820 có `-- event_id is deliberately NOT a foreign key: ...`: một comment SQL (`--`) nằm trong một template string của `bootstrap()`, có từ Phase 8, nói chính điều ngược lại (KHÔNG phải FK). Các điều kiện còn lại của gate (hai phương thức, `this.db.transaction(`, năm `DELETE FROM`, không `DELETE FROM event_photo`, có `registration_id`) đã qua trước khi nó đỏ. Plan ghi baseline "`grep -c 'FOREIGN KEY'` trả 0", đo phân biệt hoa thường, nhưng gate dùng cờ `/i`. Tôi KHÔNG nới gate và KHÔNG sửa comment của Phase 8 để nó qua; tôi chạy kiểm tra tương đương đúng ý định của gate: `FOREIGN KEY` phân biệt hoa thường: 0; số mệnh đề `REFERENCES`: 0; hit không phân biệt hoa thường duy nhất là dòng comment 820 có từ trước. Hai gate khác trong Task 1 xanh (typecheck, và toàn bộ test).

**2. [Rule 3 - quyết định thiết kế] Chế độ khô không mở `LocalStore`.** Plan nêu "Mở DB bằng `new LocalStore(path)`" cho mọi chế độ. Constructor đó mở read-write và chạy `bootstrap()`, `migrate()`, `createIndexes()`; trên production đó là một mutation thật (và checkpoint WAL), trái với lời hứa của chế độ khô và với ràng buộc "không ghi vào DB production". Phép đếm được tách ra `src/state/retentionQueries.ts` (một file mới ngoài `files_modified`), `LocalStore.countRetentionCandidates` gọi nó nên hai bên không lệch nhau, và chế độ khô mở kết nối `{ readonly: true }`. Chế độ khô cũng không còn đòi một `.env` hợp lệ của service. Chỉ đường xoá thật nạp `LocalStore` (`require` trễ, và store được tiêm vào để test chạy dưới vitest, nơi `require` một file `.ts` trần thất bại).

**3. [Rule 2] `RETENTION_DAYS` phải là số nguyên từ 1 đến 36500.** Plan chỉ nói thiếu là từ chối. `0` sẽ làm "cũ hơn bây giờ" lấy cả khách đang xếp hàng, phân số không phải một cửa sổ ai đã chọn; cả hai là `RETENTION_DAYS_INVALID`. Cùng loại kiểm cho `RETENTION_BATCH_LIMIT` (1..10000) và `RETENTION_BACKUP_MAX_AGE_HOURS`.

**4. SELECT id nằm trong transaction của lô, mở bằng `.immediate()`; bảng con khoá theo hợp id.** Plan viết SELECT rồi một transaction cho các DELETE. Tôi đặt SELECT vào chính transaction đó để một dòng nạp lại giữa hai bước không bị xoá theo quyết định cũ, và khoá `pending_print`/`notification_record` theo hợp của registration id và job id tìm được (hôm nay hai id bằng nhau; điều kiện một cột sẽ là giả định không ai ghi ra). Gate hình dạng vẫn qua.

**5. Thêm `test/retention-script.test.ts` (6 test).** Plan chỉ đòi bảy test cho phương thức. Script là chỗ có ba cửa chặn và một chế độ mặc định, nên đáng có test riêng chạy trong `npm test`; không gate nào bị đổi.

**6. [Gate chạy khác chữ] Cửa chặn production được thử trên bản copy, không trỏ vào file production thật.** Gate `RETENTION_DAYS=1 RETENTION_APPLY=yes-delete npm --prefix mirror-request run db:retention` (không `RETENTION_DB_PATH`, tức nhắm vào `LOCAL_STORE_PATH` thật) bị trình phân loại quyền của phiên chặn, và nó cũng đúng với ràng buộc của lần chạy này ("không chạy xoá thật vào DB production"). Nếu một lỗi làm cửa chặn thủng thì lệnh đó xoá 225 khách. Tôi chạy cùng đường mã bằng cách đặt `LOCAL_STORE_PATH` về một bản copy: `REFUSING_PRODUCTION` (qua đường dẫn và qua symlink, so inode) và `NO_RECENT_BACKUP` (có xác nhận, thư mục backup rỗng). Gate đúng chữ của plan nhắm vào file production thật CHƯA được chạy; nó cần một người quyết định chạy.

**7. Con số trong văn bản plan đã cũ.** Test baseline plan ghi `96 file / 1143 test`; thực tế bắt đầu từ **102 / 1191** (xanh) và kết thúc ở **104 / 1204** (+2 file, +13 test: 7 + 6). `.sqlite` 196608 byte và `-wal` 0 như lời dặn.

**Total deviations:** 0 tự sửa lỗi mã + 7 thay đổi cần ghi nhận (một gate sai, một gate chạy khác chữ). **Impact:** một file mới ngoài `files_modified` (`retentionQueries.ts`) và một file test mới.

## Cần người dùng quyết định

1. **`pending_print` bị xoá, và comment ở `CREATE TABLE pending_print` (`localStore.ts`) viết "An expired row is MARKED, NEVER DELETED, and no cleanup or DELETE path may be added anywhere."** Plan này yêu cầu xoá `pending_print` (gate đòi `DELETE FROM pending_print` trong thân phương thức), và tôi làm theo plan; hai điều đó mâu thuẫn chữ-với-chữ và tôi không tự phân xử. Lập luận cho plan: bằng chứng mà comment bảo vệ (phân biệt ảnh đến muộn hợp lệ, D-11, với ảnh ngoài phiên, D-04) chỉ có nghĩa khi khách còn có thể sinh ảnh, mà cutoff tối thiểu 1 ngày xa `expires_at` hàng bậc. Lập luận cho comment: nó viết tuyệt đối. Trên bản copy, cả 49 dòng `pending_print` thuộc nhóm khách cũ và đều bị xoá. Nếu quyết định là giữ, đổi một dòng: bỏ `DELETE FROM pending_print` khỏi `deleteRegistrationsOlderThan` (và sửa gate cùng test).
2. **Chọn cửa sổ retention và bật hay không (`B-2`).** Script không có mặc định có chủ đích. Trước khi bật trên production: một lần xoá thật ở đó đổi baseline § A (`total_retries=98` về 0, `registration` và `queue_job` giảm), nên làm SAU QUE-06 (Phase 16).
3. **Gate nhắm vào file production thật (mục 6 ở trên):** chạy nó hay chấp nhận bằng chứng trên bản copy.

## Issues Encountered

1. **Bản copy production có 5 `registration` không có `queue_job` và 1 không có `processed_id`** từ trước STO-03. Đó là trạng thái H2 mô tả; `ingestRegistration()` ngăn nó từ giờ, retention xoá chúng cùng khách cũ nếu quá cutoff nhưng không sửa chúng. Vì vậy 89 `registration` bị xoá lẻ cho 84 job mồ côi, không phải 89.
2. **Giới hạn của "script thay vì ràng buộc" (D-09):** một ảnh về MUỘN cho một job đã bị xoá vẫn có thể `enqueueNotification()` (`notification_record` không có khoá ngoại) và rồi `failed` với `registration not found`. Cutoff tính bằng ngày còn ảnh về tính bằng phút nên không xảy ra trong thực tế; ghi lại như một giới hạn, không phải một lỗi của script.
3. **`NO_RECENT_BACKUP` chỉ kiểm mtime của file `extension-service.*.sqlite` trong `BACKUP_DEST_DIR`, không kiểm backup đó là của đúng DB đang bị xoá** (manifest có `source`, nhưng plan không đòi so). Đúng theo plan; ghi lại vì bản backup cron mỗi 15 phút của production sẽ thoả cửa này ngay cả khi `RETENTION_DB_PATH` trỏ vào một DB khác.
4. **Phép đo nửa tốt không có kích thích tương đương nửa xấu:** sau retention không còn job mồ côi nào để giả lập ảnh về, nên "0" của nửa tốt là "không có gì để lỗi", còn sức mạnh của phép so nằm ở nửa xấu (84 và 74 so với 0 và 0, cùng dữ liệu, cùng cutoff). § STO-05 nói rõ điều này.
5. **Hai lần lệnh bị chặn bởi hệ thống phân quyền** (gate nhắm production, mục 6 ở trên; và một `rm -rf` dùng `$(...)`, chạy lại với đường dẫn literal sau khi in nó ra). Một lần chạm `.env` bị hook bảo vệ bí mật chặn nên tôi chạy lại không nhắc tới nó; không giá trị bí mật nào được đọc.

## Known Stubs

None.

## Threat Flags

None. Không endpoint, đường auth hay truy cập file mới ngoài các đường đã có trong threat model. Script chỉ in `COUNT(*)` và đường dẫn DB; gate `grep` chặn URL chia sẻ, email và số điện thoại trong output trả sạch (`PII_CLEAN`). Hai bản copy production trong `/tmp/sto05-*` đã bị xoá.

## Hard constraints giữ nguyên

- DB production không bị ghi: `.sqlite` 196608 byte mtime `2026-10-04 08:08:54` không đổi, `-wal` 0; chỉ `-shm` có mtime mới do các lần mở chỉ-đọc của backup (cron và lệnh `db:backup` của Task 3). Bảy con số `registration=225 queue_job=220 event_photo=23 pending_print=49 processed_id=224 queued=136 total_retries=98` đọc lại trên một bản copy ba file ở cuối. Lệnh xoá thật chưa bao giờ chạy trên file production.
- Mọi bản copy làm bằng `db:backup` (`VACUUM INTO`), không `cp` riêng `.sqlite` của DB đang mở; hai bản con `cp` từ file backup một-file (không WAL).
- `mirror-service` không được khởi động: `pm2 jlist` là `[]`. Crontab không đổi: dòng 1 là `PATH=/usr/local/bin:/usr/bin:/bin`, entry `db:backup` còn, KHÔNG có entry retention. `data/backups/` còn 23 file.
- Không `INSERT`/`UPDATE`/`DELETE` nào chạm `ets_web`; script chỉ làm việc trên SQLite cục bộ.
- Không PII và không URL `fotoshare.co/i/<8>` trong mã, test hay tài liệu (`grep -c fotoshare` trên `14-MEASUREMENTS.md` ra 1, là dòng quy ước có sẵn). Test dùng email `.invalid`. Mọi DB tạm đã xoá.
- `OPS-RUNBOOK.md` § 2 không bị sửa (DOC-02 → Phase 19). Không thêm FK. `event_photo` không bị xoá.
- `npm run typecheck` KHÔNG phủ `scripts/` (`tsconfig.json` chỉ gồm `src/**`): `scripts/retention.ts` được typecheck riêng bằng một tsconfig tạm trong scratchpad kế thừa tsconfig của repo và liệt kê file đó (`--listFiles` thấy `scripts/retention.ts` và `retentionQueries.ts`), exit 0. `npm run typecheck` exit 0 chỉ phủ `retentionQueries.ts` và `localStore.ts`.

## User Setup Required

None cho plan này. `B-2` là việc của operator sau này.

## Next Phase Readiness

Phase 14 xong về mặt plan (7/7). Phase 16 (QUE-06) dọn hàng chờ; sau đó mới nên chạy retention thật trên production, vì nó đổi baseline § A. Phase 19 (DOC-02) cập nhật `OPS-RUNBOOK.md` § 2: bảng retention cần thêm `agent_event_replay`, `pending_print`, `notification_record`, nêu ngoại lệ `event_photo` và thay lời hướng dẫn xoá-lẻ bằng `npm run db:retention`.

## Self-Check: PASSED

- Đã tồn tại: `mirror-request/scripts/retention.ts`, `mirror-request/src/state/retentionQueries.ts`, `mirror-request/test/retention-paired-delete.test.ts`, `mirror-request/test/retention-script.test.ts`, `mirror-request/src/state/localStore.ts`, `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md`.
- Commit có trong `git log`: `5a707a9`, `5e15fdf`, `f96dba7`, `cf26e8f`.
- Gate chạy lại: 13 test retention xanh; `typecheck` rc 0; `npm test` 104 file / 1204 test xanh; hình dạng Task 1 qua trừ điều kiện FOREIGN KEY không phân biệt hoa thường (deviation 1; bản phân biệt hoa thường và `REFERENCES` đều 0); npm scripts OK; `RETENTION_DAYS_MISSING`; chế độ khô giữ 225; `REFUSING_PRODUCTION` và `NO_RECENT_BACKUP` trên bản copy (deviation 6); PII sạch; MEASUREMENTS STO-05 OK; UAT-PENDING OK (`B-1`, `B-2`, 8 dòng `A-n`, đủ ba mục, dòng baseline, câu "Không xoá dòng nào"); CLEANUP OK (không còn `/tmp/sto05-*`, không cron retention); cron `db:backup` còn; DB production nguyên vẹn ở cả bảy con số; baseline `136/225/220/98`.
