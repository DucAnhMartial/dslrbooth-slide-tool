---
phase: 14-durability-integrity
plan: 05
subsystem: database
tags: [sqlite, better-sqlite3, migrations, schema-version, sto-04, audit-8.7]

requires:
  - phase: 14-durability-integrity
    provides: "14-04: PRAGMA synchronous = FULL; mỗi migration giờ là một transaction riêng nên tốn một fsync, 20 lần ở lần adoption đầu"
provides:
  - "bảng schema_version (version PK, name, applied_at) tạo trong bootstrap(), trước migrate()"
  - "export const MIGRATIONS: 20 entry <bảng>.<cột>, mỗi up() giữ nguyên guard PRAGMA table_info"
  - "migrate() chạy từng migration chưa ghi trong MỘT transaction riêng (immediate) cùng dòng INSERT version"
  - "test/schema-version.test.ts: 9 test, kể cả adoption trên DB đủ cột nhưng không có schema_version"
  - "14-MEASUREMENTS.md § STO-04: ba con số đếm lại (20/22/6), đối chiếu 15 và 7, adoption trên bản copy production"
affects: [14-06, 14-07, 15-phone-hardware, 16-queue-cms]

actuals:
  tokens: 9827    # chars/4 trên các dòng thêm vào của diff 8cb848c..HEAD (39307 ký tự), ước 82000
  tasks: 3
  commits: 4      # đo: git rev-list --count 8cb848c..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 8cb848c856321d079d0bd048a7e7c16fef3f3ca1
plan_head_after: cab020268b8fbb93e7845baffcbe0dfbcb592afc

tech-stack:
  added: []
  patterns:
    - "danh sách migration có định danh đặt TRÊN các guard idempotent, không thay chúng"
    - "một transaction .immediate() cho mỗi migration: up() và INSERT version cùng commit hoặc cùng quay lui"
    - "chứng minh 'không đổi byte' bằng hash VACUUM INTO, kèm ba lần VACUUM INTO liên tiếp để chứng minh phép đo deterministic"

key-files:
  created:
    - mirror-request/test/schema-version.test.ts
  modified:
    - mirror-request/src/state/localStore.ts
    - mirror-request/test/caption-items-store.test.ts
    - mirror-request/test/local-store-event-toggles.test.ts
    - .planning/phases/14-durability-integrity/14-MEASUREMENTS.md

key-decisions:
  - "Dãy version = 20, một version cho mỗi câu ALTER TABLE ADD COLUMN thật; không dùng 15 (ROADMAP) hay 7 (D-12), và không dùng 22 hay 6 vì chúng đếm guard và bảng chứ không đếm thay đổi schema"
  - "Backfill notification_record: hai cột là hai version (2 và 3), backfill là một hàm dùng chung failNotificationsWithoutPhotoUrl() gọi từ cả hai up() khi cột CỦA NÓ vừa được thêm; không cần cờ trạng thái giữa hai up()"
  - "event.caption_items giữ ADD COLUMN và backfill trong MỘT up(), copy nguyên khối comment, thêm một câu nói guard vẫn còn dù đã có bảng version"
  - "migrate() dùng transaction(...).immediate(): khoá ghi được lấy trước khi up() đọc guard, nên một tiến trình thứ hai không chen được giữa guard và ALTER"
  - "bootstrap() KHÔNG được đưa vào danh sách version (D-09): nó là CREATE TABLE IF NOT EXISTS khai báo"

requirements-completed: [STO-04]

coverage:
  - id: D1
    description: "schema_version tồn tại; MAX(version) = COUNT(*) = MIGRATIONS.length = 20 trên file mới, dãy 1..N liên tục"
    requirement: "STO-04"
    verification:
      - kind: unit
        ref: "mirror-request/test/schema-version.test.ts#1. a NEW file ends with MAX(version) = COUNT(*) = MIGRATIONS.length and a gapless 1..N; #5. versions are 1..N, names are unique <table>.<column>, and each names a column that really exists"
        status: pass
      - kind: other
        ref: "gate chạy mã thật qua ts-node: VERSION SEQUENCE OK 1..20, COUNT=20"
        status: pass
    human_judgment: false
  - id: D2
    description: "adoption: DB đủ 20 cột nhưng không có schema_version mở không ném, không mất dòng, và mỗi up() là no-op khi cột đã có"
    requirement: "STO-04"
    verification:
      - kind: unit
        ref: "mirror-request/test/schema-version.test.ts#3. ADOPTION; #4. control; #4b. every up() is a no-op on a database that already has all its columns; #7. a legacy database MISSING columns gets them added"
        status: pass
      - kind: other
        ref: "phép thử đảo: đổi 'if (!hasReceivedAt)' thành 'if (true)' làm 9/9 test đỏ với 'duplicate column name: received_at'; đã hoàn lại"
        status: pass
    human_judgment: false
  - id: D3
    description: "backfill caption_items không re-derive danh sách mà operator đã sửa, kể cả khi schema_version bị xoá"
    requirement: "STO-04"
    verification:
      - kind: unit
        ref: "mirror-request/test/schema-version.test.ts#6. the caption_items backfill does NOT re-derive"
        status: pass
    human_judgment: false
  - id: D4
    description: "mỗi migration một transaction riêng: up() lỗi quay lui DDL của chính nó, các version trước vẫn ghi, lần mở sau tiếp đúng chỗ"
    requirement: "STO-04"
    verification:
      - kind: unit
        ref: "mirror-request/test/schema-version.test.ts#8. one transaction per migration"
        status: pass
    human_judgment: false
  - id: D5
    description: "trên bản copy production: MAX(version) = 20 và migrate() lần hai không đổi byte nào (canonA = canonB)"
    requirement: "STO-04"
    verification:
      - kind: other
        ref: "14-MEASUREMENTS.md § STO-04: sha256 040a2590…7e13 ở cả hai phía; applied_at giữ nguyên; 225/220/136 không đổi; ba lần VACUUM INTO cho cùng hash"
        status: pass
    human_judgment: false

duration: ~25min
completed: 2026-10-05
status: complete
---

# Phase 14 Plan 05: schema_version và migration có định danh (STO-04) Summary

**Bảng `schema_version` cùng 20 migration có định danh `<bảng>.<cột>` thay chuỗi guard `PRAGMA table_info` + `if` của `migrate()`, mọi guard giữ nguyên; trên bản copy production `MAX(version) = COUNT(*) = 20` và mở lần hai cho cùng sha256 (`040a2590…7e13`).**

## Performance

- **Duration:** khoảng 25 phút (01:47Z-02:08Z)
- **Tasks:** 3 (Task 1 đếm, Task 2 TDD RED/GREEN, Task 3 đo adoption)
- **Files modified:** 5 (1 tạo mới, 4 sửa)

## Accomplishments

- § 8.7 đóng: "database này đang ở version nào" trả lời được bằng một `SELECT`. 20 entry của `MIGRATIONS` có tên `<bảng>.<cột>` và thứ tự đúng như `migrate()` chạy từ trước tới nay.
- D-12 trả lời bằng số đo, không chép lại: **20** câu `ALTER TABLE ADD COLUMN` thật, **22** nhánh `if (` trong `migrate()`, **6** câu `prepare('PRAGMA table_info…')` thật. ROADMAP ("15") và 14-CONTEXT ("7", số `grep` khớp kể cả comment) đều không phải số nhánh migration; cả hai được đối chiếu trong `14-MEASUREMENTS.md` thay vì bị âm thầm thay thế.
- Adoption chứng minh trên bản copy của DB production (do `db:backup` tạo, không `cp`): trước 13 bảng và không có `schema_version`; sau lần mở đầu `MAX = COUNT = 20`, 14 bảng, 225/220/136/98 nguyên vẹn; sau lần mở thứ hai hai hash `VACUUM INTO` bằng nhau và `applied_at` không đổi.
- Phép đo hash hợp lệ vì `VACUUM INTO` byte-deterministic: ba lần liên tiếp (một lần cách 1,2 giây) trên bản copy sau adoption cho cùng `040a2590124c98b7`.
- Phép thử đảo cho guard: đổi `if (!hasReceivedAt)` thành `if (true)` làm cả 9 test đỏ với `duplicate column name: received_at`, rồi hoàn lại. Test 3, 4 và 4b thực sự bắt được một guard bị bỏ.

## Task Commits

1. **Task 1:** `60f37a4` (docs): ba con số đếm lại, đối chiếu 15 và 7, lựa chọn 20
2. **Task 2 RED:** `14c93f7` (test): 9 test, đỏ vì `MIGRATIONS` chưa tồn tại
3. **Task 2 GREEN:** `460d58f` (feat): `schema_version`, `MIGRATIONS`, `migrate()` mới, cộng sửa hai test cũ (Deviation 1)
4. **Task 3:** `cab0202` (docs): adoption trên bản copy production

**Plan metadata:** commit docs ngay sau SUMMARY này.

## Files Created/Modified

- `mirror-request/src/state/localStore.ts` - `schema_version` trong `bootstrap()`; `MIGRATIONS` (export) và `failNotificationsWithoutPhotoUrl()` trước class; `migrate()` thu còn một vòng lặp
- `mirror-request/test/schema-version.test.ts` - 9 test (file mới)
- `mirror-request/test/caption-items-store.test.ts`, `mirror-request/test/local-store-event-toggles.test.ts` - helper `rebuildAsPrePhaseEventTable` xoá thêm version row của `event.*` (5 dòng mỗi file)
- `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md` - § STO-04

## Decisions Made

Xem `key-decisions` ở frontmatter. Hai quyết định có hệ quả nhất:

- **Backfill thông báo.** Plan cho phép hai cách và đòi ghi cách đã chọn. Tôi chọn cách thứ ba, nằm trong tinh thần của cả hai: hai cột là hai version, backfill là một hàm dùng chung và mỗi `up()` gọi nó khi cột của chính nó vừa được thêm. Câu `UPDATE` chỉ chạm hàng còn non-terminal với `photoUrl IS NULL`, nên lần gọi thứ hai không còn gì để đóng; kết quả quan sát được giống hệt cờ `notifColumnAdded` cũ (cả ba trường hợp: chỉ thiếu `photoUrl`, chỉ thiếu `dueAt`, thiếu cả hai) và không cần trạng thái chia sẻ giữa hai `up()`.
- **`.immediate()`.** Plan nói "một transaction", không nói loại. Transaction mặc định của `better-sqlite3` là DEFERRED, nên giữa lúc `up()` đọc guard và lúc `ALTER` chạy, một tiến trình thứ hai có thể chen vào và gây `duplicate column name`. `immediate()` lấy khoá ghi trước câu lệnh đầu tiên.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Hai test cũ dựng bảng `event` ngoài luồng trên DB đã có `schema_version`**
- **Found during:** Task 2, chạy `npm test` đầy đủ lần đầu (4 test đỏ ở hai file)
- **Issue:** `caption-items-store.test.ts` và `local-store-event-toggles.test.ts` mở `LocalStore` một lần, rồi `DROP TABLE event` và tạo lại bảng `event` ở hình dạng từ trước nhiều migration, rồi mở lại và đòi migrate thêm cột. Giờ DB đã có version row của `event.*`, nên `migrate()` bỏ qua đúng như thiết kế và cột không được thêm. Kịch bản của test (DB cũ KHÔNG có `schema_version`) mới là DB cũ thật; mã sản xuất đúng, test đã dựng một trạng thái không tồn tại.
- **Fix:** mỗi helper thêm `DELETE FROM schema_version WHERE name LIKE 'event.%'` ngay sau `DROP TABLE event`, kèm comment. Không sửa mã sản xuất, không hạ một assertion nào, cả hai file giữ nguyên mọi `expect`.
- **Files modified:** `mirror-request/test/caption-items-store.test.ts`, `mirror-request/test/local-store-event-toggles.test.ts`
- **Commit:** `460d58f`

### Thay đổi so với chữ của plan (không phải sửa lỗi)

**2. Số bảng của DB production là 13, không phải 12.** Gate cuối của Task 3 (`tables !== 12`) và must_haves đều giả định 12. Đo hôm nay: **13** (`agent_event_replay` đã có, `schema_version` chưa). Lý do: `extension-service.sqlite` có mtime `2026-10-04 08:08:54Z`, đúng lúc lệnh kiểm của orchestrator mở `LocalStore` read-write để checkpoint WAL, và `bootstrap()` khi đó tạo `agent_event_replay`. Mtime đó không đổi qua plan này (kiểm lại ở cuối), nên không phải do 14-05. Tôi KHÔNG sửa gate: gate literal sẽ đỏ với `DB GOC DA NHAN BANG MOI: co 13 bang`, và đó là một báo động giả vì nguyên nhân có trước plan. Tôi chạy phép kiểm cùng ý nghĩa và ghi kết quả vào `14-MEASUREMENTS.md`: production 13 bảng, `schema_version` vắng, `queued=136 total_retries=98`, `.sqlite` 196608, `-wal` 0, mtime không đổi. Bản copy 13 → 14 bảng, bảng mới duy nhất là `schema_version`. **Orchestrator nên sửa gate trong `14-05-PLAN.md` hoặc ghi nhận là gate sai.**

**3. Thư mục làm việc nằm trong scratchpad của phiên, không phải `/tmp/sto04-XXXXXX`.** Theo quy ước scratchpad. Hệ quả: gate `ls -d /tmp/sto04-*` xanh một cách hiển nhiên, nên tôi kiểm riêng scratchpad: thư mục `sto04-*` và `empty-*` đã xoá, không còn bản copy, `canonA/A2/A3/B` hay script đo nào (script đo `prove.ts` là scratch, không commit). Cũng vì `getConfig()` từ chối giá trị placeholder, script chạy với `env -i` cùng các giá trị giả dùng một lần (không phải secret thật) và `DB_HOST=127.0.0.1 DB_PORT=1`, cwd là một thư mục trống.

**4. Test thêm ngoài plan.** Test 4b (mọi `up()` là no-op trên DB đủ cột), Test 7 (DB cũ THIẾU cột: cột được thêm, `caption_items` backfill đúng `['Alpha','Beta']`, đủ 20 version) và Test 8 (một `up()` ném lỗi: DDL của nó quay lui, version 1..4 vẫn ghi, lần mở sau tiếp đúng chỗ). Test 7 cần `ALTER TABLE … DROP COLUMN` trong test để dựng DB cũ; đó là mã test, D-09 chỉ ràng buộc mã sản xuất.

**5. Văn bản plan còn số cũ.** Baseline test là `96 file / 1143 test` trong Task 2 và verification; thực tế bắt đầu là 100 / 1169, sau plan là **101 file / 1178 test** (+1 file, +9 test), xanh. Câu `stat (155648 / 4120032)` ở threat T-14-26 còn số cũ (các gate đã được orchestrator sửa thành 196608/0; chỉ dòng mô tả ở bảng threat chưa sửa). Plan cũng ghi `localStore.ts` 2064 dòng; thực tế 2142 lúc bắt đầu.

**Total deviations:** 1 tự sửa (Rule 1) + 4 thay đổi cần ghi nhận. **Impact:** hai file test ngoài `files_modified`; không đổi phạm vi mã sản xuất.

## Issues Encountered

1. **Số bảng 12 vs 13** (Deviation 2): gate cuối của Task 3 sẽ đỏ nếu chạy nguyên văn. Cần quyết định của orchestrator về gate đó.
2. **`-shm` mtime đổi** (`2026-10-05 01:58:20`, kích thước 32768 không đổi) do `db:backup` mở DB gốc `{ readonly: true }`; `.sqlite` và `-wal` giữ mtime `2026-10-04 08:08:5x`. Không phải thay đổi dữ liệu.
3. **`typecheck` không phủ `test/` và `scripts/`**: `tsconfig.json` chỉ gồm `src/**`. Plan này không sửa `scripts/`; test được vitest biên dịch và chạy xanh.
4. **Chi phí fsync của lần adoption đầu:** 20 transaction ở `synchronous = FULL` tức 20 fsync, một lần duy nhất trong đời DB production. Không đo riêng; lần mở thứ hai không ghi gì.

## Known Stubs

None.

## Threat Flags

None. Một bảng mới, một hằng số, một refactor có test; không thêm endpoint, đường auth hay truy cập file. Mọi phép thử chạy trên bản copy; DB gốc không bị mở read-write.

## Hard constraints giữ nguyên

- Không `DROP`, không tạo lại bảng, không `UPDATE` nào ngoài các backfill đã có (D-09); hai gate văn bản (không `drop table`, không `_new/_old/_backup` cạnh `create table`) xanh. `bootstrap()` không nằm trong `MIGRATIONS`. `createIndexes()` không bị chạm và vẫn chạy sau `migrate()`.
- Số guard: **20** câu `prepare('PRAGMA table_info…')` trong mã thật (≥ 6), và gate hình dạng đếm **21** khớp `ALTER TABLE` (≥ 20): 20 là câu `db.exec('ALTER TABLE …')` thật trong 20 `up()`, câu thứ 21 là một dòng comment SQL `-- shipped zero ALTER TABLE on this table` (dòng 795, trong template literal của `bootstrap()`) mà bộ lọc comment `//`/`*` của gate không loại. Không có migration nào bị mất.
- `migrate()` KHÔNG chạy lên DB gốc; bản copy do `db:backup` (`VACUUM INTO`) tạo; không `cp` DB nào. `pm2 jlist` là `[]`, không khởi động service nào. Baseline `queued=136 total_retries=98` không đổi. `data/backups/` vẫn 23 tệp; crontab nguyên vẹn (dòng 1 là `PATH=/usr/local/bin:/usr/bin:/bin`). `.sqlite` 196608, `-wal` 0.
- Không có PII hay `fotoshare.co/i/<8>` trong mã, test hay tài liệu (`grep -c fotoshare` trên `14-MEASUREMENTS.md` ra 1, là dòng quy ước có sẵn từ 14-01 mô tả hình dạng được phép `https://fotoshare.co/i/<8 ký tự>`, không phải URL thật). Mọi bản copy DB đã xoá.

## User Setup Required

None.

## Next Phase Readiness

Sẵn sàng cho 14-06 (STO-03) và 14-07 (STO-05): một cột mới của Phase 15/16 chỉ cần thêm một entry vào `MIGRATIONS` với guard `PRAGMA table_info`, không thêm nhánh vào `migrate()`. Lưu ý cho người thêm entry: giữ guard, và nếu migration cần backfill thì đặt backfill TRONG cùng `up()` và cùng guard. Lần đầu service production mở DB bằng mã này nó sẽ tạo `schema_version` và ghi 20 dòng; việc đó xảy ra khi service được triển khai lại (QUE-06, Phase 16), không phải trong phase này.

## Self-Check: PASSED

- Đã tồn tại: `mirror-request/test/schema-version.test.ts`, `mirror-request/src/state/localStore.ts`, `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md`.
- Commit có trong `git log`: `60f37a4`, `14c93f7`, `460d58f`, `cab0202`.
- Gate chạy lại sau cùng: 9 test `schema-version` xanh; `typecheck` rc 0; `npm test` 101 file / 1178 test xanh; SHAPE OK; VERSION SEQUENCE OK 1..20; MEASUREMENTS STO-04 (cả hai nửa) OK; stat gate OK (196608 / 0 / 23 tệp); baseline `136/98`; không còn thư mục tạm; `pm2 jlist` `[]`. Gate `tables === 12` của plan KHÔNG chạy được nguyên văn (production là 13 bảng), xem Deviation 2.
