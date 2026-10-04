---
phase: 14-durability-integrity
plan: 03
subsystem: database
tags: [sqlite, better-sqlite3, wal, queue, tick, sto-07, m6b]

requires:
  - phase: 14-durability-integrity
    provides: "scripts/backupDatabase.ts (14-01) tạo bản copy VACUUM INTO cho instance tách biệt"
provides:
  - "LocalStore.countExpiredAwaitingPendingPrints(now): SELECT COUNT cùng predicate với expirePendingPrints"
  - "index idx_pending_print_status_expires (status, expires_at), covering, trong createIndexes()"
  - "cổng đọc bên trong sweepPendingPrints(): tick() không mở write transaction khi không có dòng awaiting quá hạn"
  - "test/queue-tick-write-transaction.test.ts: timer thật 10 giây kèm bằng chứng cửa sổ còn sống"
  - "14-MEASUREMENTS.md § STO-07: số đo trước/sau, hiệu chuẩn fcntl, đếm trực tiếp khoá ghi WAL"
affects: [14-04, 19-docs-runbook]

actuals:
  tokens: 5181    # chars/4 trên các dòng thêm vào của diff ca46f5b..HEAD (20723 ký tự), ước 72000
  tasks: 3
  commits: 4      # đo: git rev-list --count ca46f5b..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: ca46f5b9a363dab78c8c37f42483ff5c2bfa8a32
plan_head_after: dbf1bb4988665be3a50848ed249bc5d6361f0a96

tech-stack:
  added: []
  patterns:
    - "cổng đọc rẻ đặt BÊN TRONG hàm được gọi, để vị trí lời gọi load-bearing không dịch (D-11)"
    - "bằng chứng 0 luôn đi kèm bằng chứng cửa sổ quan sát còn sống (≥35 nhịp, ≥35 lần đọc cổng)"
    - "đếm write transaction trực tiếp qua strace: F_WRLCK l_start=120 l_len=1 trên -shm, hiệu chuẩn 40 write → 41 lần cấp, 40 read → 1"

key-files:
  created:
    - mirror-request/test/queue-tick-write-transaction.test.ts
  modified:
    - mirror-request/src/state/localStore.ts
    - mirror-request/src/queue/queueService.ts
    - mirror-request/test/helpers/pendingPrintRegistry.ts
    - mirror-request/test/queue-print-registry-expiry.test.ts
    - .planning/phases/14-durability-integrity/14-MEASUREMENTS.md

key-decisions:
  - "Cổng là SELECT COUNT có index chứ không phải cờ in-memory (trade-off của audit M6b), và nằm trong sweepPendingPrints() chứ không trong tick()"
  - "fcntl tổng KHÔNG phải số write transaction: một lần đọc thuần cũng tốn 2 fcntl. Số write transaction được đếm trực tiếp bằng lần cấp khoá ghi WAL, không suy từ (B-A)/4"
  - "Cửa sổ 10 giây dùng chung cho ba assertion (0 ghi, ≥35 nhịp, ≥35 lần đọc cổng) thay vì ba cửa sổ riêng"

patterns-established:
  - "Mutation check cho test timer thật: bỏ dòng cổng, cửa sổ 10 giây cho 39 lần expirePendingPrints, test đỏ đúng chỗ"

requirements-completed: [STO-07]

coverage:
  - id: D1
    description: "khi không có dòng pending_print awaiting quá hạn, tick() không mở write transaction trong 10 giây quan sát, và cửa sổ đó có nhịp sống"
    requirement: "STO-07"
    verification:
      - kind: unit
        ref: "mirror-request/test/queue-tick-write-transaction.test.ts#expirePendingPrints is never called (0 of ~40 ticks); #the window was alive (>=35 beats); #the gate was actually read on each beat (>=35)"
        status: pass
      - kind: integration
        ref: "strace -f -tt -e trace=fcntl trên instance tách biệt, cửa sổ 10,01 s: lần cấp khoá ghi WAL 40 (ca46f5b) -> 0 (8e592d8)"
        status: pass
      - kind: integration
        ref: "strace -f -c -e trace=fcntl, B-A: 488 -> 408 = -4*40 + 2*40 (mô hình đã hiệu chuẩn)"
        status: pass
    human_judgment: false
  - id: D2
    description: "tính năng expiry không bị xoá để đạt số 0: dòng quá hạn vẫn bị đánh expired; dòng chưa quá hạn không mở transaction"
    requirement: "STO-07"
    verification:
      - kind: unit
        ref: "mirror-request/test/queue-tick-write-transaction.test.ts#control: an awaiting row already past expires_at is still swept; #control: an awaiting row NOT yet due opens no transaction"
        status: pass
      - kind: unit
        ref: "mirror-request/test/queue-print-registry-expiry.test.ts (6 test, kể cả 'a sweep that finds nothing' đã đảo)"
        status: pass
    human_judgment: false
  - id: D3
    description: "sweepPendingPrints() vẫn là câu lệnh đầu tiên của tick(); setInterval(..., 250) nguyên văn; index được dùng bởi query cổng"
    requirement: "STO-07"
    verification:
      - kind: unit
        ref: "mirror-request/test/queue-tick-write-transaction.test.ts#the first non-comment statement of tick() is this.sweepPendingPrints();"
        status: pass
      - kind: other
        ref: "gate node D-11 OK; GATE SHAPE OK (3 predicate trùng); EXPLAIN QUERY PLAN: SEARCH pending_print USING COVERING INDEX idx_pending_print_status_expires (status=? AND expires_at<?)"
        status: pass
    human_judgment: false

duration: ~70min (PLAN_START_TIME không được ghi; ước từ giờ commit 07:05Z-07:25Z cộng thời gian đo)
completed: 2026-10-04
status: complete
---

# Phase 14 Plan 03: tick() không mở write transaction khi không có gì để sweep Summary

**`sweepPendingPrints()` đọc một `SELECT COUNT` có index trước khi gọi `expirePendingPrints()`; trên một instance thật tách biệt, số lần cấp khoá ghi WAL trong cửa sổ 10 giây giảm từ 40 xuống 0, và lời gọi ở đầu `tick()` không dịch một ký tự.**

## Performance

- **Duration:** khoảng 70 phút (không ghi `PLAN_START_TIME` chính xác)
- **Completed:** 2026-10-04
- **Tasks:** 3 (Task 2 là TDD, hai commit)
- **Files modified:** 6 (1 tạo mới, 5 sửa)

## Accomplishments

- M6b đóng. Trước đó tiến trình mở 40 write transaction mỗi 10 giây suốt đời dù `pending_print` không có dòng `awaiting`; nay mở 0. `getBoothState` đếm được 39 nhịp `tick()` và 39 lần đọc cổng trong 10001 ms, `expirePendingPrints` 0 lần.
- Ba bằng chứng độc lập cho cùng một kết luận: (1) proxy trong tiến trình quanh `expirePendingPrints`; (2) đếm trực tiếp lần cấp khoá ghi WAL (`F_WRLCK`, byte 120 của `-shm`) trong cửa sổ strace, 40 → 0; (3) tổng `fcntl` 488 → 408, đúng bằng `−4·W + 2·G` với W = 40, G = 40.
- Phép thử đảo: tạm bỏ dòng cổng, cùng cửa sổ cho 39 lần `expirePendingPrints`, test đỏ ở đúng ba chỗ cần đỏ; khôi phục bằng bản sao lưu của chính file đó, `git diff` xác nhận chỉ còn diff có chủ ý.
- Truy vấn cổng dùng index: `SEARCH pending_print USING COVERING INDEX idx_pending_print_status_expires (status=? AND expires_at<?)`.
- Không dời `sweepPendingPrints()` (D-11): diff không-comment của `queueService.ts` chỉ có ba dòng, `const now = Date.now()`, dòng cổng và `expirePendingPrints(now)`.
- DB production không bị chạm: `.sqlite` 155648 byte, `-wal` 4120032 byte, `data/backups/` 23 tệp, baseline `queued=136 queued_retries=0 total_retries=98`, `pm2 jlist` là `[]`, crontab nguyên vẹn. Instance, bản copy và log đã xoá.

## Task Commits

1. **Task 1: số đo fcntl TRƯỚC khi sửa trên instance tách biệt** - `c4ca55e` (docs)
2. **Task 2 RED: test timer thật 10 giây** - `c32cc43` (test)
3. **Task 2 GREEN: cổng đọc + index + mock helper** - `8e592d8` (feat)
4. **Task 3: đo lại SAU khi sửa, dọn instance** - `dbf1bb4` (docs)

**Plan metadata:** commit docs ngay sau SUMMARY này.

## Files Created/Modified

- `mirror-request/src/state/localStore.ts` - `countExpiredAwaitingPendingPrints()` (comment nêu vì sao là phép đọc và vì sao predicate phải trùng từng chữ), `idx_pending_print_status_expires` trong `createIndexes()`
- `mirror-request/src/queue/queueService.ts` - cổng ở đầu `sweepPendingPrints()`, một `now` dùng cho cả cổng và sweep
- `mirror-request/test/queue-tick-write-transaction.test.ts` - 6 test: cửa sổ rỗng (3 assertion), hai control, D-11
- `mirror-request/test/helpers/pendingPrintRegistry.ts` - mock thêm `countExpiredAwaitingPendingPrints` cùng predicate
- `mirror-request/test/queue-print-registry-expiry.test.ts` - đảo một assertion (xem Deviations 3)
- `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md` - § STO-07

## Decisions Made

Xem `key-decisions` ở frontmatter. Quyết định có hệ quả nhất: coi `(B−A)/4` là chặn trên lỏng và đếm write transaction trực tiếp, thay vì báo `102` như một số write transaction hay ép nó về 0.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Mock store thiếu phương thức đếm mới, và một assertion mã hoá hành vi bị gỡ**
- **Found during:** Task 2 (chạy suite đầy đủ)
- **Issue:** `test/queue-print-registry-expiry.test.ts` ('a sweep that finds nothing writes nothing and logs nothing') assert `expireSpy` ĐÃ được gọi; lời gọi đó chính là write transaction mà STO-07 gỡ. Plan đã báo trước mock có thể đỏ ("helper phải được bổ sung cùng lúc").
- **Fix:** `createPendingPrintRegistry()` thêm `countExpiredAwaitingPendingPrints` cùng predicate. Test đảo: `gateSpy` được gọi và luôn trả 0, `expireSpy` KHÔNG được gọi. Assertion mới mạnh hơn cũ, không yếu hơn; nó vẫn chứng minh sweep còn sống nhờ lần đọc cổng.
- **Files modified:** `test/helpers/pendingPrintRegistry.ts`, `test/queue-print-registry-expiry.test.ts`
- **Commit:** `8e592d8`

### Thay đổi so với chữ của plan (không phải sửa lỗi)

**2. Cửa sổ 10 giây dùng chung cho ba test.** Plan để mỗi test tự dựng store và chờ 10 giây riêng (30 giây). Tôi dùng một `beforeAll` quan sát một lần 10 giây rồi ba `it` assert trên kết quả của chính cửa sổ đó. Bằng chứng giống hệt (cùng một cửa sổ cho "0 ghi", "≥35 nhịp", "≥35 lần đọc cổng"), suite nhanh hơn 20 giây. Hai control vẫn mỗi cái một store riêng. Thêm thông điệp chẩn đoán vào `expect` (số đếm và `elapsedMs`) để một lần đỏ sau này tự giải thích.

**3. Chứng minh RED.** Commit RED (`c32cc43`) đỏ vì `spyOn` một phương thức chưa tồn tại (3 test bị bỏ qua) và vì control "chưa quá hạn" thấy 3 lần `expirePendingPrints` trong 1 giây. Nó KHÔNG chứng minh test 1 đo đúng thứ cần đo; phép thử đảo sau GREEN (39 lần `expirePendingPrints`) mới làm việc đó.

**4. [Quan sát thêm, ngoài plan] Đếm trực tiếp khoá ghi WAL.** Sau khi hiệu chuẩn thấy `(B−A)/4` quá lỏng (xem Issues 1), tôi dựng lại bản trước (`git archive ca46f5b`) và chạy cả hai bản dưới `strace -f -tt -e trace=fcntl`, đếm `F_WRLCK l_start=120 l_len=1 = 0` trong cửa sổ: 40 và 0. Đây là số quyết định cho phần "đối chiếu từ bên ngoài".

**5. Cách chạy instance khác chữ của plan, vì ba lý do đo được.**
- `env $(cat env | xargs)` thay bằng `set -a; . env` và cwd là một thư mục trống: `dotenv.config()` trong `config.ts` đọc `.env` của cwd, nên chạy ở `mirror-request/` sẽ nạp secret và `NOTIFY_WEBHOOK_URL` thật.
- Chờ `/health` thay vì dòng log `Extension Service ready`, vì `LOG_LEVEL=warn` (do plan đặt) giấu dòng `info` đó. Lần thử đầu của tôi vì thế báo `NOT READY` oan.
- Thư mục làm việc đặt ở scratchpad của phiên (mode 700) thay vì `/tmp/sto07-*`, theo chỉ dẫn môi trường. Gate dọn dẹp quét `/tmp/sto07-*` nên pass rỗng; tôi kiểm riêng rằng thư mục thật đã mất.

**Total deviations:** 1 tự sửa (Rule 3) + 4 thay đổi cần ghi nhận. **Impact:** không đổi phạm vi; một assertion cũ bị đảo có chủ ý.

## Issues Encountered

1. **Chữ của plan sai về `fcntl`.** Plan nói `(B−A)/4` là chặn trên và nguồn dư là notification sweep. Chặn trên thì đúng, nhưng một `SELECT` thuần cũng tốn **2 `fcntl`** (đo: 49 ở N=0, 849 ở N=400), và mỗi `tick()` còn 4 lần đọc, nên 164 trong 488 `fcntl` là đọc, notification sweep chỉ ~8. Hệ quả: `(B'−A')/4 = 102` sau khi sửa, không bao giờ về 0, và plan không thể kiểm bằng "về 0". Tôi đã ghi đúng thứ đo được vào `14-MEASUREMENTS.md` thay vì làm tròn.
2. **View probe KHÔNG tự tắt khi `DB_USER` rỗng**, trái với plan (chỉ `DBPoller` tự tắt). Lần chạy khởi động nóng đầu tiên đã mở một kết nối MySQL tới host thật với user rỗng và nhận `ER_ACCESS_DENIED_ERROR` (không có thông tin xác thực nào rời máy, không có ghi). Tôi thêm `DB_HOST=127.0.0.1 DB_PORT=1` vào env của instance; các lần sau chỉ `ECONNREFUSED` cục bộ. Plan 14-03 và mọi plan sau dùng cùng công thức env nên cần sửa dòng này.
3. **Test bị đỏ một lần dưới tải trong suite đầy đủ.** Ở lần chạy đầu của `npm test`, hai test "cửa sổ còn sống ≥35 nhịp" và "≥35 lần đọc cổng" đỏ (cùng `cms-login-hardening` ở `WR-01`, cũng nhạy thời gian). Lúc đó `load average` là 13 trên 6 lõi vì một phiên khác trên cùng host đang chạy `vitest` cho dự án khác. Tôi chưa có số đếm của lần đỏ đó (thông điệp chẩn đoán được thêm sau). Chạy lại: suite đầy đủ xanh hai lần liên tiếp (99 file / 1164 test), và test riêng xanh hai lần dưới 14 vòng lặp bận. **Ngưỡng 35/40 không bị hạ.** Rủi ro còn lại là có thật: trên host đang tải nặng, guard chống-xanh-rỗng có thể đỏ oan. Đó là hành vi đúng của guard (cửa sổ thiếu nhịp là THẤT BẠI), nhưng orchestrator nên biết nếu thấy nó đỏ lẻ tẻ.
4. `typecheck` không phủ `test/`; vitest biên dịch và chạy test xanh (cùng điều đã ghi ở 14-01, 14-02).
5. Văn bản plan còn số cũ: baseline `96 file / 1143 test`; thực tế khi bắt đầu là 98 / 1158, sau plan là **99 file / 1164 test** (+1 file, +6 test).

## Known Stubs

None.

## Threat Flags

None. Index mới là additive (`CREATE INDEX IF NOT EXISTS`), không thêm endpoint, đường auth hay truy cập file. Instance quan sát chỉ nghe `127.0.0.1:3099`, đã kill.

## Hard constraints giữ nguyên

- `pm2 jlist` là `[]`; không `pm2 start` Extension Service. Instance tách biệt là service duy nhất tôi khởi động, trên bản copy, cổng 3099, token dùng một lần, không Agent nào nối.
- Baseline hàng chờ `136/0/98` không đổi (đọc lại qua bản copy ba file sau khi dọn).
- Bản copy tạo bằng `db:backup` (VACUUM INTO), không `cp` DB production; mọi bản copy, log và script quan sát đã xoá, kể cả bản copy của bản copy dùng để hiệu chuẩn.
- `data/backups/` vẫn 23 tệp; crontab không bị sửa (dòng `PATH=` vẫn dòng đầu).
- Không `fotoshare.co/i/<8>` hay dữ liệu khách trong code, test, log hay tài liệu: chỉ ghi số đếm.
- `PRAGMA synchronous` không bị đổi (vẫn `1`); đó là 14-04.

## User Setup Required

None.

## Next Phase Readiness

Sẵn sàng cho 14-04 (STO-02): ràng buộc wave của D-03 đã thoả, 4 write transaction/giây đã được gỡ trước khi `synchronous = FULL` nhân fsync lên đường ghi. Lưu ý cho 14-04 khi đo lại thông lượng: tick vẫn đọc 5 lần mỗi nhịp, nhưng đọc không fsync nên FULL không nhân lên chúng.

## Self-Check: PASSED

- Đã tồn tại: `mirror-request/test/queue-tick-write-transaction.test.ts`, `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md`, `mirror-request/src/state/localStore.ts`, `mirror-request/src/queue/queueService.ts`.
- Commit có trong `git log`: `c4ca55e`, `c32cc43`, `8e592d8`, `dbf1bb4`.
- Gate chạy lại sau cùng: `typecheck` rc 0, D-11 OK, GATE SHAPE OK (3 predicate), suite 99 file / 1164 test xanh, `pm2 jlist` `[]`, DB gốc 155648/4120032 byte, `data/backups/` 23 tệp, baseline `136/0/98`, không còn tiến trình instance hay thư mục `sto07-*`.
