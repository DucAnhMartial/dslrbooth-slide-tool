---
phase: 14-durability-integrity
plan: 04
subsystem: database
tags: [sqlite, better-sqlite3, wal, synchronous, fsync, durability, sto-02, h1]

requires:
  - phase: 14-durability-integrity
    provides: "14-03: cổng đọc countExpiredAwaitingPendingPrints trong sweepPendingPrints(), nên tick() không còn write transaction 4 lần/giây để nhân với fsync (D-03)"
provides:
  - "LocalStore mở kết nối với PRAGMA synchronous = FULL (đọc 2), đặt NGAY SAU journal_mode = WAL"
  - "LocalStore.pragmaSnapshot(): đọc journal_mode và synchronous qua chính kết nối đã mở"
  - "test/local-store-durability.test.ts: 5 test, kể cả file đã ở WAL và control kết nối thô đọc 1"
  - "14-MEASUREMENTS.md § STO-02: thông lượng FULL so với NORMAL cùng host, so với ~60 khách/giờ, ranh giới bằng chứng"
affects: [14-06, 19-docs-runbook]

actuals:
  tokens: 4138    # chars/4 trên các dòng thêm vào của diff dcc2581..HEAD (16553 ký tự), ước 48000
  tasks: 2
  commits: 4      # đo: git rev-list --count dcc2581..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: dcc258165c153273877bea9ff3c8b53ce7816fc9
plan_head_after: 575c9fa3e8941036cd3b621e2dab8271848a4acd

tech-stack:
  added: []
  patterns:
    - "đọc pragma qua một phương thức công khai của store (pragmaSnapshot), không chọc store['db']"
    - "control chứng minh phép đo thấy được sự khác biệt: kết nối thô không đặt pragma phải đọc 1"
    - "đo thông lượng FULL và NORMAL xen kẽ trên cùng host, báo trung vị và khoảng, không báo một lần chạy"

key-files:
  created:
    - mirror-request/test/local-store-durability.test.ts
  modified:
    - mirror-request/src/state/localStore.ts
    - mirror-request/test/cms-photo-history.test.ts
    - mirror-request/test/queue-photo-image-resolution.test.ts
    - mirror-request/test/agent-nak-reason.test.ts
    - .planning/phases/14-durability-integrity/14-MEASUREMENTS.md

key-decisions:
  - "Comment bốn ý đặt TRÊN cặp pragma journal_mode/synchronous, không chen giữa chúng, để hai dòng liền nhau và gate khoảng cách <= 1 dòng giữ nguyên văn"
  - "FULL / NORMAL = 0,66 trên trung vị 5 vòng xen kẽ (43,6 so với 65,9 đăng ký/giây); số NORMAL của audit (141-152) không dựng lại được nên không dùng làm mẫu số"
  - "Kết luận audit § 8 giữ, trên con số mới: thừa ~2.600 lần (không dưới ~1.050 lần ở điều kiện xấu nhất đã đo), không còn ~8.400"
  - "Không thêm núm cấu hình cho synchronous để tăng tốc test: một núm hạ độ bền nằm trong mã sản xuất là sai chỗ"

requirements-completed: [STO-02]

coverage:
  - id: D1
    description: "PRAGMA synchronous đọc 2 qua chính kết nối LocalStore mở, trên file đã ở WAL; journal_mode vẫn wal"
    requirement: "STO-02"
    verification:
      - kind: unit
        ref: "mirror-request/test/local-store-durability.test.ts#a store reopened on a file ALREADY in WAL reads synchronous = 2 (FULL); #a store just opened on a NEW file reads synchronous = 2; #journal_mode stays wal on both the first open and the reopen"
        status: pass
      - kind: unit
        ref: "mirror-request/test/local-store-durability.test.ts#control: a raw better-sqlite3 connection on a WAL file that sets no synchronous reads 1 (NORMAL)"
        status: pass
      - kind: other
        ref: "gate PRAGMA ORDER OK: journal_mode dòng 315, synchronous dòng 316; RED 1db4d10 đỏ đúng hai test synchronous (1 thay vì 2)"
        status: pass
    human_judgment: false
  - id: D2
    description: "thông lượng được đo lại với FULL trên bản copy, cạnh nhóm đối chứng NORMAL cùng host, và so với ~60 khách/giờ bằng một con số"
    requirement: "STO-02"
    verification:
      - kind: other
        ref: "14-MEASUREMENTS.md § STO-02; hai gate nội dung (MEASUREMENTS STO-02 OK, BOUNDARY OK); 5 vòng xen kẽ N=2000, warm-up 200"
        status: pass
    human_judgment: false
  - id: D3
    description: "bảo đảm chống mất điện ĐẾN TẬN ĐĨA (barrier của LVM bên dưới)"
    requirement: "STO-02"
    verification: []
    human_judgment: true
    rationale: "Không kiểm được từ trong VM: /dev/mapper/ubuntu--vg-ubuntu--lv, cache ghi và hypervisor nằm ngoài tầm quan sát. Chỉ chứng minh được SQLite phát fsync (synchronous = 2)."

duration: ~35min
completed: 2026-10-04
status: complete
---

# Phase 14 Plan 04: PRAGMA synchronous = FULL (STO-02) Summary

**`LocalStore` giờ mở kết nối với `synchronous = FULL` (đọc `2` trên file đã ở WAL, có control chứng minh phép đo thấy được khác biệt), và chi phí được đo cùng host: thông lượng ba-câu-lệnh-rời còn 0,66 so với NORMAL (43,6 so với 65,9 đăng ký/giây), vẫn thừa ~2.600 lần so với ~60 khách/giờ.**

## Performance

- **Duration:** khoảng 35 phút (07:31Z-08:06Z), phần lớn là phép đo thông lượng và các lần chạy suite
- **Tasks:** 2 (Task 1 tracer + TDD, hai commit RED/GREEN cộng một commit sửa test; Task 2 đo)
- **Files modified:** 6 (1 tạo mới, 5 sửa)

## Accomplishments

- H1 đóng ở mức SQLite. Trước đó `PRAGMA synchronous` đọc `1` vì `better-sqlite3` build với `SQLITE_DEFAULT_WAL_SYNCHRONOUS=1`; nay một dòng `this.db.pragma('synchronous = FULL')` ngay sau `journal_mode = WAL` đưa nó về `2`. Bằng chứng là giá trị đọc lại qua chính kết nối, không phải `grep`.
- RED đỏ đúng chỗ: ở commit `1db4d10`, hai test `synchronous` đỏ với `expected 1 to be 2`, ba test còn lại xanh. Test control (kết nối thô trên file đã ở WAL, không đặt pragma) đọc `1`, nên build flag vẫn hiệu lực trên máy này và `2` là do dòng pragma.
- D-07 đáp bằng số đo: 5 vòng FULL/NORMAL xen kẽ, trung vị FULL 43,6 (36,1-49,5), NORMAL 65,9 (65,4-69,7), tỉ số 0,66. Kết luận § 8 của audit giữ nhưng trên con số mới (~2.600 lần), không phải ~8.400.
- Ranh giới bằng chứng được ghi, không nói quá: `14-MEASUREMENTS.md` § STO-02 nêu LVM/barrier không được kiểm, và không có câu nào tuyên bố an toàn trước mất điện end-to-end.
- Sửa một lỗi tiềm ẩn có sẵn mà FULL làm lộ (xem Deviations 2): timer thông báo của `QueueService` nổ vào DB đã đóng trong ba file test.

## Task Commits

1. **Task 1 RED:** `1db4d10` (test): `pragmaSnapshot()` + 5 test, hai test đỏ đúng lý do
2. **Task 1, sửa test bị FULL làm lộ:** `90662e1` (test): `stop()` `QueueService` trước khi đóng store ở ba file
3. **Task 1 GREEN:** `4dbd25e` (feat): `synchronous = FULL` và comment bốn ý
4. **Task 2:** `575c9fa` (docs): § STO-02 trong `14-MEASUREMENTS.md`

**Plan metadata:** commit docs ngay sau SUMMARY này.

## Files Created/Modified

- `mirror-request/src/state/localStore.ts` - `pragma('synchronous = FULL')` (dòng 316) sau `journal_mode = WAL` (dòng 315); comment bốn ý phía trên cặp; `pragmaSnapshot()`
- `mirror-request/test/local-store-durability.test.ts` - 5 test (file mới, file đã ở WAL, `journal_mode`, control, ghi thật)
- `mirror-request/test/cms-photo-history.test.ts`, `queue-photo-image-resolution.test.ts`, `agent-nak-reason.test.ts` - `openServices` + `stop()` trong `afterEach`
- `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md` - § STO-02

## Decisions Made

Xem `key-decisions` ở frontmatter. Quyết định có hệ quả nhất: không dùng số NORMAL của audit làm mẫu số. Hôm nay NORMAL chỉ đạt 65,9/giây trên cùng đường mã mà audit đo 141-152, nên số tuyệt đối của FULL không so được với số audit; phép so có nghĩa là FULL-hôm-nay với NORMAL-hôm-nay.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Gate khoảng cách và chỉ dẫn "comment ngay trên nó" mâu thuẫn nhau**
- **Found during:** Task 1, chạy gate thứ tự pragma
- **Issue:** Plan đòi comment bốn ý nằm "ngay trên" dòng `synchronous`, tức chen giữa hai pragma, nhưng gate đòi `syn.n - wal.n <= 1` trên SỐ DÒNG THẬT. Comment 28 dòng làm khoảng cách 29, gate báo `KHOANG CACH QUA XA`.
- **Fix:** Không sửa gate. Đặt comment phía TRÊN cặp pragma, để hai dòng liền nhau (315 và 316): thoả cả gate lẫn câu "đặt NGAY SAU dòng journal_mode" của must_haves, và comment vẫn nằm ngay trên cặp. Điều chỉnh hai chỗ trong comment nói "dòng này"/"dòng trên" thành "synchronous"/"dòng dưới".
- **Files modified:** `mirror-request/src/state/localStore.ts`
- **Commit:** `4dbd25e`

**2. [Rule 1 - Bug] Timer thông báo của `QueueService` nổ vào DB đã đóng (ba file test)**
- **Found during:** Task 1, chạy `npm test` sau khi bật FULL
- **Issue:** `captureThroughUpload` (`cms-photo-history`), `harness()` (`queue-photo-image-resolution`) và `makeService` (`agent-nak-reason`) tạo `QueueService` không `start()`, nhưng sự kiện `printing` vẫn gài một timer 5-10 giây (`announcementTimer` → `dispatchJob`). Comment cũ nói "no timer outlives the case". Với NORMAL file xong trước khi timer nổ; với FULL file chậm hơn, timer nổ sau `store.close()`: `TypeError: The database connection is not open`, 2-6 lỗi chưa bắt mỗi lần chạy, `npm test` thoát khác 0 dù mọi test xanh. Đã tách nguyên nhân: cùng một file test chạy 3 lần với FULL cho 9-62 s và lỗi, tắt FULL cho 4,3-4,8 s và không lỗi.
- **Fix:** mỗi file giữ danh sách `openServices`, `afterEach` gọi `stop()` (xoá `announcementTimer`) trước khi đóng store; sửa comment sai. Không đổi mã sản xuất.
- **Files modified:** ba file test nêu trên
- **Commit:** `90662e1`

### Thay đổi so với chữ của plan (không phải sửa lỗi)

**3. Điều kiện đo không phải "host rỗng".** Plan ghi điều kiện "host rỗng, service TẮT". Service TẮT là đúng, nhưng các phiên khác trên cùng host vẫn chạy (load average 2,5-4,3 trên 6 lõi, IO pressure avg10 0,25-20 %, và 78 % ngay sau lần chạy thử đầu). Tôi không chờ host rỗng; thay vào đó đo FULL và NORMAL xen kẽ 5 vòng và báo trung vị cùng khoảng, và ghi đúng điều kiện này vào `14-MEASUREMENTS.md`. Lô thử đầu (3 vòng, IO pressure cao) được giữ trong tài liệu như cận dưới thật: FULL 17,5/giây, max 1833 ms.

**4. Test 1 (file mới) không phân biệt được với Test 2 theo cách plan mô tả.** Plan cho rằng thiếu pragma thì Test 1 xanh và chỉ Test 2 đỏ ("chữ ký đặt pragma TRƯỚC journal_mode"). Đo thực tế: trên file mới, `LocalStore` đọc `1` khi thiếu pragma, vì `journal_mode = WAL` chạy trước lúc đọc nên file đã ở WAL. Cả hai test đỏ cùng nhau ở RED. Giữ cả hai (chứng minh cùng một điều ở hai trạng thái file); control (Test 4) mới là chứng cứ phân biệt.

**5. Đo thông lượng bằng `ts-node` từ một thư mục trống**, với `env -i` và `DB_HOST=127.0.0.1 DB_PORT=1`, theo hai bẫy môi trường 14-03 đã gặp (`dotenv` đọc `.env` của cwd; view probe không tự tắt khi `DB_USER` rỗng). Script đo là scratch, không commit, và đã xoá cùng thư mục tạm.

**Total deviations:** 2 tự sửa (Rule 3, Rule 1) + 3 thay đổi cần ghi nhận. **Impact:** không đổi phạm vi; ba file test được sửa ngoài `files_modified` của plan, không phải mã sản xuất.

## Issues Encountered

1. **`synchronous = FULL` làm bộ test chậm và dễ đỏ khi đĩa bị tranh.** Cùng điều kiện tải (load ~8, `rustc` đang chạy): tắt pragma, `npm test` mất 57,6 s (117 s thời gian test) và chỉ đỏ hai test mới của plan; bật FULL, năm lần chạy cho 63-185 s (173-775 s thời gian test), ba lần có test đỏ (`cms-upload-boundary`, `queue-tick-write-transaction` guard cửa sổ 10 giây, `notification-sweeper-restart` hết hạn 5000 ms) và hai lần có lỗi chưa bắt. Khi tải hạ xuống: 54-58 s, 100 file / 1169 test xanh hai lần liên tiếp (và một lần nữa ở bước kiểm cuối). Sau sửa ở Deviation 2, các lỗi chưa bắt biến mất. Phần còn lại là rủi ro thật: trên host đang tải nặng, một số test nhạy thời gian có thể đỏ lẻ tẻ. Tôi không hạ ngưỡng nào, không thêm núm cấu hình hạ độ bền cho test, và không sửa các test nhạy thời gian (ngoài phạm vi, không có bằng chứng chúng sai thay vì bị đói tài nguyên). Orchestrator nên biết nếu thấy đỏ lẻ tẻ ở các test trên khi host đang có tải.
2. **Số NORMAL của audit không tái hiện được** (65,9/giây hôm nay so với 141-152). Nguyên nhân chưa xác định (đĩa có tải nền, host khác lúc đó); xem Deviations 3.
3. **Một FULL fsync block event loop** (API `better-sqlite3` đồng bộ): p99 43-99 ms, max 120-226 ms ở lô chính; max 1833 ms ở lô thử khi IO pressure cao. NORMAL cũng chịu (max 749 ms ở một vòng) nên phần lớn là hiệu ứng đĩa bị tranh, nhưng đây là cận dưới thật đáng biết khi Agent đang nối.
4. `typecheck` không phủ `test/`; vitest biên dịch và chạy test xanh (cùng điều đã ghi ở 14-01..14-03).
5. Văn bản plan còn số cũ: baseline `96 file / 1143 test`; thực tế khi bắt đầu là 99 / 1164, sau plan là **100 file / 1169 test** (+1 file, +5 test).

## Known Stubs

None.

## Threat Flags

None. Một dòng pragma, một phương thức đọc nội bộ, test, và tài liệu; không thêm endpoint, đường auth hay truy cập file.

## Hard constraints giữ nguyên

- `pm2 jlist` là `[]`; không `pm2 start` Extension Service, không khởi động instance nào ở plan này.
- Baseline hàng chờ `136/0/98` không đổi (đọc lại qua bản copy ba file hai lần: trước đo thông lượng và sau cùng). DB production `-wal` vẫn 4120032 byte, `data/` chỉ còn ba file `extension-service.sqlite*` cộng `backups/` và `uploads/`.
- Phép đo chạy trên file mới trong thư mục tạm, không đo trên DB production; không `cp` DB; không bản copy DB nào được tạo. Thư mục tạm và script đo đã xoá.
- `data/backups/` vẫn 23 tệp; crontab không bị sửa (dòng `PATH=` vẫn là dòng đầu).
- Không `fotoshare.co/i/<8>` hay dữ liệu khách trong code, test, log hay tài liệu; dữ liệu đo là bản ghi tổng hợp (`bench-*`, `*@example.invalid`).
- Không đổi `journal_mode`; không chạm `dbPoller.ts` hay `mirrorReceiver.ts` (14-06 làm).

## User Setup Required

None.

## Next Phase Readiness

Sẵn sàng cho 14-06 (STO-03): nó gộp `upsertRegistration` → `markProcessed` → `enqueueJob` vào MỘT transaction và phải đo lại thông lượng ở hình dạng đó, so với 43,6 (FULL) và 65,9 (NORMAL) đăng ký/giây ba-câu-lệnh-rời đo ở đây, theo cùng cách xen kẽ và báo trung vị. Còn mở: kiểm barrier của tầng LVM bên dưới (không thuộc phase này) và độ nhạy của các test thời gian khi host tải nặng.

## Self-Check: PASSED

- Đã tồn tại: `mirror-request/test/local-store-durability.test.ts`, `mirror-request/src/state/localStore.ts`, `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md`.
- Commit có trong `git log`: `1db4d10`, `90662e1`, `4dbd25e`, `575c9fa`.
- Gate chạy lại sau cùng: năm test `local-store-durability` xanh; PRAGMA ORDER OK (315/316); `typecheck` rc 0; `npm test` 100 file / 1169 test xanh, không lỗi chưa bắt; MEASUREMENTS STO-02 OK và BOUNDARY OK; `data/` chỉ ba file `extension-service.sqlite*`; `-wal` 4120032 byte; `data/backups/` 23 tệp; baseline `136/0/98`; `pm2 jlist` `[]`; crontab nguyên vẹn.
