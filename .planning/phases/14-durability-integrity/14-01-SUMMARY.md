---
phase: 14-durability-integrity
plan: 01
subsystem: infra
tags: [sqlite, better-sqlite3, backup, vacuum-into, wal, cron, ops-04]

requires:
  - phase: 13-operator-gate
    provides: "gate đếm đúng 23 file ở mirror-request/data/backups/ (T-13-13) — plan này không được làm nó vỡ"
provides:
  - "npm run db:backup: VACUUM INTO qua kết nối readonly, file 600 trong thư mục 700, đích ngoài repo"
  - "rotation giữ BACKUP_KEEP_COUNT bản, khôi phục thử có so số dòng ở mỗi chu kỳ"
  - "scripts/backupDatabase.ts export runBackup(opts) để 14-03 dùng tạo bản copy cho instance tách biệt (STO-07)"
  - "cron */15 trên host; 14-MEASUREMENTS.md § OPS-04; UAT-PENDING-v1.1.md B-1"
affects: [14-03, 14-04, 14-05, 14-06, 14-07, 19-docs-runbook]

actuals:
  tokens: 17517   # chars/4 trên toàn bộ nội dung 8 file đã đổi (không phải diff); ước 62000
  tasks: 3
  commits: 4      # đo: git rev-list --count 96e6e26..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 96e6e26c22aafeda003d910352a7eaf2486ac7e3
plan_head_after: 36b8dabb14e133e84d067587dc140bdec094e2ac

tech-stack:
  added: []
  patterns:
    - "ghi .partial, xác minh, ghi manifest rồi mới đổi tên: một file .sqlite tồn tại nghĩa là nó đã qua xác minh và có manifest"
    - "process.umask(0o077) đặt trước khi SQLite tạo file: mode 600 ngay lúc tạo, không chmod sau"
    - "đọc config qua loadBackupConfig() để job vận hành không đỏ vì secret không liên quan"

key-files:
  created:
    - mirror-request/scripts/backupDatabase.ts
    - mirror-request/test/db-backup.test.ts
    - .planning/phases/14-durability-integrity/14-MEASUREMENTS.md
  modified:
    - mirror-request/src/config.ts
    - mirror-request/src/types.ts
    - mirror-request/.env.example
    - mirror-request/package.json
    - .planning/UAT-PENDING-v1.1.md

key-decisions:
  - "Manifest được ghi TRƯỚC bước đổi tên .partial thành .sqlite, nên rotation và drill không bao giờ gặp một .sqlite chưa xác minh"
  - "Rotation còn quét manifest mồ côi, nhưng chỉ khi không có cả .sqlite lẫn .sqlite.partial cùng tên gốc, nên an toàn với một lần chạy song song"
  - "Crontab mang dòng PATH=/usr/local/bin:/usr/bin:/bin vì /usr/bin/node (v25.9.0) khác ABI với better-sqlite3 đã build cho /usr/local/bin/node (v24.15.0)"
  - "OPS-04 KHÔNG được đánh dấu hoàn thành ở REQUIREMENTS.md: nửa 'đĩa hoặc host khác' của tiêu chí 3 chưa đạt (B-1 còn chờ)"

patterns-established:
  - "Backup không đi qua LocalStore: kết nối readonly + VACUUM INTO, lý do ghi thành comment đầu script"
  - "So số dòng với nguồn là bước bắt buộc; Test 5 khoá bằng chứng rằng integrity_check một mình không bắt được mất WAL"

requirements-completed: []   # OPS-04 phần cơ chế xong, phần 'đĩa/host khác' chưa — xem Deviations mục 5
requirements-partial: [OPS-04]

coverage:
  - id: D1
    description: "db:backup tạo bản VACUUM INTO nhất quán (gồm WAL) từ kết nối readonly, 600 trong 700, đích ngoài repo; integrity_check ok và sáu bảng khớp nguồn"
    requirement: "OPS-04"
    verification:
      - kind: integration
        ref: "npm --prefix mirror-request run db:backup trên DB production (225/220, journal_mode=delete, mode 600/700)"
        status: pass
      - kind: unit
        ref: "mirror-request/test/db-backup.test.ts#writes the backup 600 inside a 700 directory"
        status: pass
    human_judgment: false
  - id: D2
    description: "rotation giữ đúng N bản + manifest, khôi phục thử mỗi chu kỳ, .partial không bị đếm hay xoá"
    requirement: "OPS-04"
    verification:
      - kind: unit
        ref: "mirror-request/test/db-backup.test.ts (rotation, manifest, restore drill, control, .partial)"
        status: pass
      - kind: integration
        ref: "5 lần db:backup với BACKUP_KEEP_COUNT=3 cho đúng 3 .sqlite + 3 manifest, BACKUP_ROTATED 1 3, RESTORE_DRILL_OK"
        status: pass
    human_judgment: false
  - id: D3
    description: "cron */15 chạy db:backup trên host, output vào logs/db-backup.log"
    requirement: "OPS-04"
    verification:
      - kind: other
        ref: "crontab -l có đúng một entry db:backup, kèm 2>&1; lệnh chạy được trong env giống cron"
        status: pass
    human_judgment: true
    rationale: "cron chưa được quan sát tự kích hoạt: chỉ kiểm tra entry và chạy tay đúng lệnh đó. Lần */15 đầu tiên cần được xem ở logs/db-backup.log"
  - id: D4
    description: "nửa 'ra đĩa hoặc host khác' của OPS-04 tiêu chí 3"
    requirement: "OPS-04"
    verification: []
    human_judgment: true
    rationale: "KHÔNG ĐẠT trên host này: st_dev đích = st_dev nguồn = 64768, host chỉ có / và /boot. Cần operator cấp đích trên filesystem hoặc host khác (UAT-PENDING-v1.1.md B-1)"

duration: ~15min (thời điểm bắt đầu không được ghi bằng PLAN_START_TIME; ước từ giờ lần chạy backup đầu 06:47Z)
completed: 2026-10-04
status: complete
---

# Phase 14 Plan 01: Backup DB tự động Summary

**`db:backup` dùng `VACUUM INTO` trên kết nối readonly để tạo bản backup một file, mode 600 ngay lúc tạo, ghi ra ngoài repo; mỗi chu kỳ 15 phút tự xoay vòng 48 bản và khôi phục thử bản mới nhất, so sáu số dòng với manifest. Nửa "đĩa hoặc host khác" của OPS-04 chưa đạt vì host chỉ có một filesystem dữ liệu.**

## Performance

- **Duration:** khoảng 15 phút (không ghi `PLAN_START_TIME` chính xác)
- **Completed:** 2026-10-04
- **Tasks:** 3 (Task 2 là TDD, hai commit)
- **Files modified:** 8 (3 tạo mới, 5 sửa)

## Accomplishments

- Điểm hồi phục gần nhất không còn là bản chép tay 2026-08-21: có bản `2026-10-04T06:52:45Z` ở `/home/tsd/mirror-request-backups` (184320 byte, `600` trong `700`), gồm cả nội dung WAL: `registration=225 queue_job=220`, `journal_mode=delete`, không sidecar.
- Mỗi lần chạy tự khôi phục bản mới nhất vào thư mục tạm, so sáu số dòng với manifest của chính nó rồi xoá thư mục (`RESTORE_DRILL_OK`). Không còn thư mục `restore-drill-*` nào trong `/tmp` sau khi chạy.
- Test 5 khoá lại tiền đề của cả thiết kế: một bản copy mất WAL vẫn qua `integrity_check` nhưng đọc ra ít dòng hơn, nên so số dòng không được bỏ.
- Nguồn không bị chạm: DB `155648` và WAL `4120032` byte trước và sau, baseline `queued=136 queued_retries=0 total_retries=98`, 23 tệp ở `data/backups/`, `pm2 jlist` vẫn `[]`.

## Task Commits

1. **Task 1 (tracer): config, VACUUM INTO readonly, file 600 ở đích ngoài repo** - `3162841` (feat)
2. **Task 2: rotation và khôi phục thử** - `5c7c4f2` (test, RED: 3 test rotation đỏ) rồi `ce7398f` (feat, GREEN: 9/9)
3. **Task 3: cron, số đo, dòng B-1** - `36b8dab` (docs)

**Plan metadata:** commit docs ngay sau SUMMARY này.

## Files Created/Modified

- `mirror-request/scripts/backupDatabase.ts` - `runBackup(opts)` + vỏ CLI; 13 bước, mỗi bước lỗi thoát non-zero với một dòng mở đầu bằng tên bước
- `mirror-request/test/db-backup.test.ts` - 9 test trên nguồn tự dựng trong thư mục tạm, không đụng DB production
- `mirror-request/src/config.ts`, `src/types.ts` - `BACKUP_DEST_DIR`, `BACKUP_KEEP_COUNT`, `BACKUP_SOURCE_PATH`; `loadBackupConfig()`
- `mirror-request/.env.example`, `package.json` - ba khoá có chú thích; npm script `db:backup`
- `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md` - § OPS-04 với số đo thật
- `.planning/UAT-PENDING-v1.1.md` - dòng `B-1` thay placeholder; § A, § C nguyên vẹn (8 dòng `A-n`)

## Decisions Made

Xem `key-decisions` ở frontmatter. Quyết định chính là không đánh dấu OPS-04 xong trong `REQUIREMENTS.md`, vì làm vậy sẽ là tuyên bố nửa chưa đạt đã đạt.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Config tách `loadBackupConfig()`, chuỗi rỗng coi như chưa đặt, `BACKUP_KEEP_COUNT >= 1`**
- **Found during:** Task 1
- **Issue:** `loadConfig()` bắt `AGENT_WS_TOKEN`, hash CMS và mật khẩu DB; nếu script gọi nó, một cron backup sẽ chết vì một secret không liên quan, tức mất điểm hồi phục trong im lặng. Ngoài ra `.env.example` để khoá trống và `??` không coi `''` là chưa đặt, và `BACKUP_KEEP_COUNT=0` sẽ khiến rotation xoá chính bản vừa ghi.
- **Fix:** `readBackupSettings()` dùng chung cho `loadConfig()` (ba khoá vẫn nằm trong `EnvConfig`, không `required()`) và `loadBackupConfig()` cho script.
- **Files modified:** `mirror-request/src/config.ts`
- **Commit:** `3162841`

**2. [Rule 3 - Blocking] Gate `typecheck` của plan không phủ `scripts/`**
- **Found during:** Task 1
- **Issue:** `tsconfig.json` chỉ `include: ["src/**/*"]` với `rootDir: src`, nên `npm run typecheck` xanh dù script không được kiểm kiểu. `fails_when` của plan ("script không typecheck được") không thể kích hoạt.
- **Fix:** không đổi `tsconfig.json` (ngoài phạm vi, `rootDir` sẽ vỡ). Tôi chạy thêm `npx tsc --noEmit --strict --esModuleInterop --skipLibCheck --target ES2022 --module node20 --types node scripts/backupDatabase.ts` (rc 0) sau mỗi lần sửa script. Gate trong plan vẫn chạy nguyên văn và xanh.
- **Verification:** cả hai lệnh rc 0.

**3. [Rule 1 - Bug, thực thi trên host] Cron thiếu PATH sẽ không bao giờ chạy được**
- **Found during:** Task 3
- **Issue:** trong môi trường giống cron (`PATH=/usr/bin:/bin`), `/usr/bin/node` là v25.9.0 (`NODE_MODULE_VERSION 141`) còn `better-sqlite3` được build cho `/usr/local/bin/node` v24.15.0 (`137`); script chết ngay ở `require`.
- **Fix:** thêm `PATH=/usr/local/bin:/usr/bin:/bin` làm dòng crontab đầu tiên; entry giữ nguyên hình dạng plan đòi và vẫn là đúng một dòng chứa `db:backup`. Ghi vào `14-MEASUREMENTS.md` để 13-05 không xoá dòng đó.
- **Verification:** chạy đúng lệnh cron trong `env -i` với PATH mới, rc 0, `RESTORE_DRILL_OK`.

### Thay đổi so với chữ của plan (không phải sửa lỗi)

**4. Thứ tự manifest/đổi tên, và tách commit RED.** Plan không nói rõ bước đổi tên nằm trước hay sau xác minh; tôi chọn xác minh `.partial`, ghi manifest, rồi mới đổi tên. Task 2 `tdd="true"` nên có commit `test` riêng (RED, 3 test rotation đỏ, 6 test còn lại xanh để chứng minh harness chạy) trước commit `feat`. Thêm 3 test ngoài sáu test của plan: mode 600/700 và không sidecar, nguồn không đổi byte (sha256 của `.sqlite` và `-wal`), từ chối đích trong repo. Thêm quét manifest mồ côi trong rotation.

**5. [Quyết định cần orchestrator xác nhận] `requirements mark-complete OPS-04` KHÔNG được chạy.** Workflow bảo đánh dấu REQ hoàn thành khi plan xong, nhưng tiêu chí 3 của OPS-04 gồm "ra đĩa hoặc host khác" và nửa đó chưa đạt (`B-1` chờ). Frontmatter ghi `requirements-completed: []` và `requirements-partial: [OPS-04]`. Nếu muốn đánh dấu theo workflow thì đó là quyết định của người dùng, không phải của executor.

**6. Gate chạy với đường dẫn scratchpad thay vì `/tmp/ops04-*`.** Cùng lệnh, cùng điều kiện, chỉ đổi thư mục để bản sao chứa PII không nằm trong `/tmp` dùng chung; đã xoá hết sau khi xong. Gate quét `restore-drill-*` vẫn quét `/tmp` thật.

**Total deviations:** 3 tự sửa (1 Rule 1, 1 Rule 2, 1 Rule 3) + 3 thay đổi cần ghi nhận. **Impact:** không đổi phạm vi; mục 5 làm số REQ hoàn thành thấp hơn workflow mặc định.

## Issues Encountered

- Hook `Secret read guard` chặn một lệnh Bash có nhắc `.env`. Tôi không thử lại và không đọc `.env` lần nào; script không cần nó (dùng `loadBackupConfig()`), và tên biến lấy từ `.env.example`.
- `/` còn **7.3G (93% đầy)**, ít hơn 8.2G lúc lập plan. 48 bản ~8.6 MB nên chưa đáng lo, nhưng đây cũng là đĩa duy nhất giữ cả DB lẫn backup.
- Test rotation báo 6.5 giây ở lần chạy đầu; đo riêng `runBackup` chỉ 17-87 ms, nên phần lớn là chi phí khởi tạo hook `beforeEach` lần đầu, cùng mẫu với `db-poller.test.ts`. Suite đầy đủ chạy 41 giây.

## Known Stubs

None.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: pii-at-rest | `/home/tsd/mirror-request-backups` (ngoài repo) | Thư mục này nay giữ tới 48 bản sao đầy đủ DB (225 `registration`, 23 `event_photo`) và được cron làm mới mỗi 15 phút. Mode 600/700 và nằm ngoài repo (T-14-01/04), nhưng cùng đĩa `/` với DB nên mất đĩa là mất cả hai (T-14-08, `B-1`). |
| threat_flag: host-state | crontab của `tsd` | Entry `*/15` và dòng `PATH=` là state của host, không nằm trong git. 13-05 phải thêm vào crontab này, không ghi đè. |

## User Setup Required

`BACKUP_DEST_DIR` trên filesystem hoặc host khác `/` (UAT-PENDING-v1.1.md `B-1`). Không có biến nào phải đặt để cơ chế chạy; default đã hoạt động.

## Next Phase Readiness

Sẵn sàng cho 14-02 và 14-03: có điểm hồi phục đã được chứng minh trước khi phase đổi `synchronous`, đường ghi, schema và xoá dữ liệu. 14-03 dùng được `runBackup()` hoặc `BACKUP_SOURCE_PATH` để tạo bản copy cho instance tách biệt. Còn mở: `B-1`, và lần `*/15` đầu tiên của cron chưa được quan sát tự kích hoạt (xem `logs/db-backup.log`).

## Self-Check: PASSED

- Đã tồn tại: `mirror-request/scripts/backupDatabase.ts`, `mirror-request/test/db-backup.test.ts`, `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md`.
- Commit đã có trong `git log`: `3162841`, `5c7c4f2`, `ce7398f`, `36b8dab`.
- Chạy lại sau cùng: baseline `136/0/98`, 23 tệp ở `data/backups/`, DB 155648 và WAL 4120032 byte, `pm2 jlist` là `[]`, không còn bản sao DB nào trong `/tmp` hay scratchpad, suite 97 file / 1152 test xanh.
