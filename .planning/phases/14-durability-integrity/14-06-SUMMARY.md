---
phase: 14-durability-integrity
plan: 06
subsystem: database
tags: [sqlite, better-sqlite3, transaction, atomic-ingest, sto-03, audit-h2, fault-injection]

requires:
  - phase: 14-durability-integrity
    provides: "14-05: schema_version và MIGRATIONS, nên plan này không thêm nhánh PRAGMA table_info nào và không thêm cột nào"
  - phase: 14-durability-integrity
    provides: "14-04: synchronous = FULL; mốc thông lượng ba-câu-lệnh-rời 43,6 đăng ký/giây (36,1-49,5) để đo lại"
provides:
  - "LocalStore.ingestRegistration(): upsert (kèm raw_payload) + markProcessed + INSERT queue_job trong MỘT this.db.transaction; log vị trí hàng chờ chạy SAU khi transaction trả về"
  - "enqueueJobRow (INSERT thuần, trả số dòng) và logEnqueued (phần log cũ) tách khỏi enqueueJob(); enqueueJob() công khai giữ nguyên chữ ký và hành vi"
  - "dbPoller.ts và mirrorReceiver.ts /on-register cùng gọi ingestRegistration(); không còn gọi markProcessed/upsertRegistration trực tiếp"
  - "test/ingest-registration-atomic.test.ts: 13 test, lỗi chèn vào đường thật ở mức store, poller và /on-register, mỗi cái có control"
  - "14-MEASUREMENTS.md § STO-03: thông lượng một-transaction đo cùng phiên với hình dạng cũ"
affects: [14-07, 16-queue-cms]

actuals:
  tokens: 7730    # chars/4 trên các dòng thêm vào của diff 44f7056..HEAD (30918 ký tự, gồm cả MEASUREMENTS), ước 68000
  tasks: 3
  commits: 5      # đo: git rev-list --count 44f705698f8c..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 44f705698f8c2e62f7e58087af6d6a8e82f4bb1d
plan_head_after: e7518e9867d726889411016306f00952ce97ca2c

tech-stack:
  added: []
  patterns:
    - "chứng minh tính nguyên tử bằng lỗi chèn vào đường thật (vi.spyOn trên thuộc tính instance của phương thức private), rồi đọc lại hàng, không bằng việc có hay không một wrapper"
    - "phép thử đảo: bỏ db.transaction thì test phải đỏ với chữ ký của lỗi cũ (isProcessed = true)"
    - "log và query đọc phụ chạy sau khi transaction trả về, không giữ write-lock qua I/O không liên quan"

key-files:
  created:
    - mirror-request/test/ingest-registration-atomic.test.ts
  modified:
    - mirror-request/src/state/localStore.ts
    - mirror-request/src/ingestion/dbPoller.ts
    - mirror-request/src/ingestion/mirrorReceiver.ts
    - .planning/phases/14-durability-integrity/14-MEASUREMENTS.md

key-decisions:
  - "saveRawPayload nằm TRONG transaction: raw_payload đi vào cùng câu INSERT OR REPLACE của upsertRegistration; debugRawPayload() là một dòng log nên nằm NGOÀI"
  - "Transaction mặc định (không .immediate()): câu đầu tiên của nó là một INSERT nên khoá ghi được lấy ngay, khác migrate() của 14-05 vốn đọc guard trước khi ghi"
  - "setCursor giữ nguyên SAU vòng lặp; không 'cải thiện' thành tiến sớm, vì con trỏ không tiến qua batch lỗi là nửa thứ hai của 'đúng một lần'"
  - "Đo thêm hình dạng rời trong CÙNG phiên và một cặp chỉ-ghi bổ sung, vì số của 14-04 nằm ở phiên khác và không so thẳng được"

requirements-completed: [STO-03]

coverage:
  - id: D1
    description: "một lỗi chèn ngay sau markProcessed không để lại processed_id nào thiếu queue_job: store có đủ registration + processed id + job, hoặc không có gì"
    requirement: "STO-03"
    verification:
      - kind: unit
        ref: "mirror-request/test/ingest-registration-atomic.test.ts#1. a fault injected right after markProcessed leaves NOTHING; #2. control; #4. raw_payload is part of the same transaction"
        status: pass
      - kind: other
        ref: "phép thử đảo: thay this.db.transaction bằng một hàm gọi thẳng làm test 1 và 4 đỏ với 'expected true to be false' (isProcessed) và 'expected {...} to be undefined' (getRegistration); đã hoàn lại"
        status: pass
    human_judgment: false
  - id: D2
    description: "poll kế tiếp nạp khách đó đúng một lần, con trỏ tiến tới registered_at của dòng đó, và không tiến qua batch lỗi"
    requirement: "STO-03"
    verification:
      - kind: unit
        ref: "mirror-request/test/ingest-registration-atomic.test.ts#7. a fault mid-ingest leaves nothing and the cursor still; the NEXT poll ingests the guest exactly once; #8 control"
        status: pass
      - kind: other
        ref: "test 7 chạy đỏ trên call site cũ (commit dfeb4e3) với getRegistration còn dòng sau vòng lỗi, rồi xanh sau 0e9fc75"
        status: pass
    human_judgment: false
  - id: D3
    description: "/on-register dùng chung một đường; sau lỗi một POST lại không bị cửa isProcessed chặn; hai cửa trả về sớm không đổi"
    requirement: "STO-03"
    verification:
      - kind: unit
        ref: "mirror-request/test/ingest-registration-atomic.test.ts#9, #10, #11; test/on-register-dedup.test.ts và test/db-poller.test.ts xanh KHÔNG sửa"
        status: pass
    human_judgment: false
  - id: D4
    description: "log nằm ngoài transaction mà giữ nguyên ngữ nghĩa; enqueueJob() công khai không đổi"
    requirement: "STO-03"
    verification:
      - kind: unit
        ref: "mirror-request/test/ingest-registration-atomic.test.ts#5, #5b, #6; gate số dòng gọi .enqueueJob( trong test/ = 76 >= 72"
        status: pass
    human_judgment: false
  - id: D5
    description: "thông lượng của hình dạng một-transaction được ĐO, cùng phiên với hình dạng cũ, và so với ~60 khách/giờ"
    requirement: "STO-03"
    verification:
      - kind: other
        ref: "14-MEASUREMENTS.md § STO-03: FULL 59,1 (58,6-60,0) so với 49,7 (44,8-50,6) cùng phiên, tỉ số 1,19; thừa ~3.500 lần so với ~60 khách/giờ"
        status: pass
    human_judgment: false

duration: ~30min
completed: 2026-10-05
status: complete
---

# Phase 14 Plan 06: Nạp một đăng ký là một transaction (STO-03) Summary

**`LocalStore.ingestRegistration()` bọc upsert, `markProcessed` và INSERT `queue_job` trong một transaction và cả poller lẫn `/on-register` dùng nó; một lỗi chèn ngay sau `markProcessed` giờ để store trống và vòng poll kế tiếp nạp khách đó đúng một lần. Đo cùng phiên, hình dạng một-transaction ở FULL đạt 59,1 đăng ký/giây so với 49,7 của ba câu lệnh rời (tỉ số 1,19, không gần 3).**

## Performance

- **Duration:** khoảng 30 phút (02:03Z-02:30Z), trong đó khoảng 12 phút là chính phép đo thông lượng
- **Tasks:** 3 (Task 1 tracer TDD, Task 2 TDD, Task 3 đo)
- **Files modified:** 5 (1 tạo mới, 4 sửa)

## Accomplishments

- H2 đóng ở mức SQLite, bằng một lỗi chèn vào đường thật chứ không bằng sự có mặt của một wrapper. Test 1 làm `enqueueJobRow` ném ngay sau `markProcessed`, rồi đọc lại: `isProcessed` false, `getRegistration` undefined, `getJob` undefined. Test 2 là control cùng harness không lỗi và cả ba có mặt.
- Phép thử đảo chứng minh test 1 thấy được lỗi cũ: thay `this.db.transaction(` bằng một hàm gọi thẳng làm test 1 đỏ với `isProcessed = true` (chính chữ ký của H2) và test 4 đỏ với một dòng registration còn sống sót. Đã hoàn lại, file khớp byte với bản xanh.
- Ở mức poller, test 7 đỏ thật trên call site cũ (commit RED `dfeb4e3`: registration và `processed_id` còn lại sau vòng lỗi, nên vòng sau bỏ qua khách) rồi xanh sau khi gộp. Vòng lỗi để store trống và con trỏ chưa tiến; vòng hai cho đúng một `queue_job`, `isProcessed` true, con trỏ bằng `registered_at` của hàng đó; vòng ba vẫn một job. Câu "con trỏ chưa advance cũng không cứu được" của audit § H2 đã thành sai.
- Ở mức `/on-register`, test 10 đỏ thật trên call site cũ (`isProcessed` true sau lỗi nên POST lại bị cửa dòng 85 chặn vĩnh viễn) rồi xanh: sau lỗi HTTP 500, POST lại trả `{ accepted: true }` và có đúng một job.
- Thông lượng đo lại (§ STO-03): FULL một-transaction **59,1** (58,6-60,0) so với **49,7** (44,8-50,6) cho ba câu lệnh rời, cùng phiên, 5 vòng xen kẽ, N = 2000, bỏ 200. Atomic ingestion làm thông lượng tốt hơn 1,19 lần, không tệ hơn. Thừa ~3.500 lần so với ~60 khách/giờ.
- Tỉ số 1,19 KHÔNG gần 3 và tôi nói ra thay vì làm tròn: ở hình dạng service chạy, phần log vị trí (hai query đọc trên hàng chờ lớn dần tới 2000 dòng) chiếm ~12 ms của ~13 ms ở NORMAL. Một cặp bổ sung chỉ-ghi cho thấy gộp ba commit thành một đúng là chia số fsync: tỉ số 2,19 (FULL 232,9 lên 458,9).

## Task Commits

1. **Task 1 RED:** `a477a6f` (test): 8 test trên LocalStore thật, 7 đỏ vì `ingestRegistration`/`enqueueJobRow` chưa tồn tại
2. **Task 1 GREEN:** `330053c` (feat): `ingestRegistration`, `enqueueJobRow`, `logEnqueued`
3. **Task 2 RED:** `dfeb4e3` (test): test 7 và 10 đỏ trên call site cũ, tái hiện H2 ở mức poller và `/on-register`
4. **Task 2 GREEN:** `0e9fc75` (feat): hai call site gộp
5. **Task 3:** `e7518e9` (docs): § STO-03 trong `14-MEASUREMENTS.md`

**Plan metadata:** commit docs ngay sau SUMMARY này.

## Files Created/Modified

- `mirror-request/src/state/localStore.ts` - `ingestRegistration()` (kèm comment header nêu chế độ lỗi, bán kính `LIMIT 50`, và vì sao `raw_payload` trong còn `debugRawPayload` ngoài); `enqueueJobRow` private; `logEnqueued` private; `enqueueJob()` thu còn hai dòng gọi hai phần đó
- `mirror-request/src/ingestion/dbPoller.ts` - ba lời gọi thành một; comment nói vì sao `setCursor` nằm sau vòng lặp
- `mirror-request/src/ingestion/mirrorReceiver.ts` - bốn lời gọi thành một; `JSON.stringify(req.body)` còn một lần
- `mirror-request/test/ingest-registration-atomic.test.ts` - 13 test (file mới)
- `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md` - § STO-03

## Decisions Made

Xem `key-decisions` ở frontmatter. Hệ quả đáng biết nhất: phép đo cho thấy lý do plan nêu cho việc đo lại ("ba fsync thành một") đúng về cơ chế nhưng gần như vô hình ở hình dạng thật. Nếu ai sau này muốn tăng thông lượng ingest, chỗ đáng nhìn là `getQueuePosition()` (đọc toàn bộ `queued` mỗi lần), không phải fsync.

## Deviations from Plan

### Auto-fixed Issues

None. Không có lỗi nào của mã đã có cần sửa trong lúc làm.

### Thay đổi so với chữ của plan (không phải sửa lỗi)

**1. 13 test chứ không phải 11.** Thêm test 4b (control cho test 4: không lỗi thì `raw_payload` có trên hàng) và 5b (một lỗi KHÔNG sinh dòng `Queued job`: log chỉ theo sau một transaction đã commit). Test 4 và 5 đứng một mình có thể xanh trên harness không chạy gì.

**2. Con số baseline trong văn bản plan đã cũ.** Plan ghi `96 file / 1143 test`; thực tế bắt đầu từ **101 / 1178** (xanh, 64,5 s) và kết thúc ở **102 / 1191** (+1 file, +13 test), xanh. Gate "số dòng gọi `.enqueueJob(` trong `test/`" ghi 72 trên 21 file; hôm nay đếm được **76 trên 24 file** vì chính file test mới có bốn dòng gọi (test 6 và các hàm hỗ trợ), nên gate `>= 72` vẫn xanh nhưng con số 72 không còn là "đúng 72". Không test cũ nào bị sửa.

**3. Phép đo rộng hơn plan đòi.** Plan chỉ đòi đo hình dạng một-transaction và đặt cạnh số của 14-04. Tôi đo thêm hình dạng rời trong CÙNG phiên, vì số của 14-04 nằm ở một phiên khác với tải nền khác (hôm nay chính hình dạng cũ đo được 49,7 chứ không phải 43,6, nên so chéo phiên cho 1,36 chứ không phải 1,19 và sẽ phóng đại lợi ích). Cặp chỉ-ghi bổ sung là để thấy riêng hiệu ứng fsync. Script đo dựng lại thân của `ingestRegistration` cho cặp đó thay vì gọi phương thức, và § STO-03 nói rõ điều này.

**4. Test 7 điều khiển vòng hai qua `doPoll()` trực tiếp.** `doPoll()` là private; ép bằng timer sẽ làm test chậm và phụ thuộc đồng hồ, trong khi interval không phải thứ đang được kiểm. Vòng một vẫn đi qua `start()`.

**5. Không gate nào của plan này bị sửa hay nới.** Tất cả chạy nguyên văn và xanh (xem Self-Check); chỉ các con số baseline trong văn bản plan là cũ (mục 2).

**Total deviations:** 0 tự sửa + 5 thay đổi cần ghi nhận. **Impact:** không có file ngoài `files_modified`; không đổi phạm vi mã sản xuất.

## Issues Encountered

1. **Lỗi trong handler `/on-register` bật ra bằng HTTP 500 mặc định của Express.** Hành vi này có từ trước (handler vốn ném đồng bộ), nhưng giờ nó có ý nghĩa mới và tốt hơn: bên gửi webhook thấy 500 và có thể gửi lại, và lần gửi lại giờ được nạp (test 10) thay vì bị trả `{ duplicate: true }` và mất khách. Tôi không thêm try/catch hay đổi mã trạng thái; đó là quyết định về hợp đồng webhook, nằm ngoài plan.
2. **`qr_token` được dựng trong `/on-register` nhưng không được ghi ở đâu.** `upsertRegistration` không có cột `qr_token` và không file nào trong `src/` đọc nó ngoài kiểu `Registration` (đã có từ trước, `grep qr_token`). `ingestRegistration` nhận nó theo `{ ...registration }` rồi bỏ qua đúng như `upsertRegistration` vẫn làm. Không đổi gì; ghi lại như một trường chết có từ trước.
3. **Phép đo chạy trên host đang có tải nền** (load average 2,30, IO pressure avg10 1,05 lúc bắt đầu), nên mọi số là trung vị 5 vòng kèm khoảng. Hàng chờ trong benchmark lớn dần tới 2000 dòng `queued` còn production có 136, nên số tuyệt đối của hình dạng thật ở production có thể cao hơn; điều đó suy ra từ cơ chế và KHÔNG được đo.
4. **Cận dưới dưới tranh chấp đĩa chưa đo lại cho hình dạng mới.** 14-04 có một lô FULL 17,5/giây lúc IO pressure cao; lô này không gặp điều kiện đó, và SUMMARY không tuyên bố "không dưới ~1.000 lần" cho hình dạng mới.
5. **Hai thao tác ngoài phạm vi code đã dọn:** thư mục làm việc và thư mục cwd rỗng của phép đo đã xoá, bản sao `localStore.ts` dùng cho phép thử đảo đã xoá. Script đo `sto03-measure.ts` và log của nó còn trong scratchpad của phiên (không commit, không chứa PII; chỉ có số).

## Known Stubs

None.

## Threat Flags

None. Không endpoint, đường auth hay truy cập file mới; `raw_payload` đi vào transaction như dữ liệu và vào log chỉ qua `debugRawPayload()` đã bị cổng `NODE_ENV`/`DEBUG` như trước (T-14-34: `JSON.stringify(req.body)` còn một lần).

## Hard constraints giữ nguyên

- Không `INSERT`/`UPDATE`/`DELETE` nào chạm `ets_web`; plan này không mở kết nối MySQL (test dùng pool giả qua `vi.spyOn(mysql2Promise, 'createPool')`).
- DB production không bị mở read-write: `.sqlite` 196608 byte mtime `2026-10-04 08:08:54` không đổi, `-wal` 0, `data/` còn đúng ba file `extension-service.sqlite*` cùng `backups/` và `uploads/`, `data/backups/` 23 file, baseline `queued=136 registration=225 total_retries=98` đọc lại trên một bản copy readonly (ba file chép, không `cp` riêng `.sqlite`). Crontab dòng 1 vẫn là `PATH=/usr/local/bin:/usr/bin:/bin`; `pm2 jlist` là `[]`; không khởi động service nào.
- `verifyRegistrationsView.ts`: 0 `markProcessed`, không dùng `ingestRegistration`. `enqueueJob()` không đổi chữ ký; không đảo thứ tự `enqueueJob`/`markProcessed`; không thêm cột, FOREIGN KEY hay entry `MIGRATIONS`.
- Không PII và không URL `fotoshare.co/i/<8>` trong mã, test hay tài liệu (`grep -c fotoshare` trên `14-MEASUREMENTS.md` ra 1, là dòng quy ước có sẵn từ 14-01). Test dùng id và email tổng hợp trên `@example.com`/`.invalid`. Mọi DB tạm đã xoá.
- Phép đo chạy với `env -i`, giá trị giả dùng một lần, `DB_HOST=127.0.0.1 DB_PORT=1`, cwd là thư mục trống (không đọc `.env` thật). `typecheck` không phủ `scripts/` và plan này không sửa `scripts/`.

## User Setup Required

None.

## Next Phase Readiness

Sẵn sàng cho 14-07 (STO-05, xoá theo cặp): `ingestRegistration()` là chỗ duy nhất định nghĩa tập bảng một lần nạp ghi vào (`registration`, `processed_id`, `queue_job`); script xoá theo cặp cần giữ ba bảng này nhất quán với nhau. Lưu ý cho người sau: nếu thêm một bảng nữa vào đường nạp thì thêm nó vào thân transaction của `ingestRegistration`, không thêm một câu lệnh rời ở call site.

## Self-Check: PASSED

- Đã tồn tại: `mirror-request/test/ingest-registration-atomic.test.ts`, `mirror-request/src/state/localStore.ts`, `mirror-request/src/ingestion/dbPoller.ts`, `mirror-request/src/ingestion/mirrorReceiver.ts`, `.planning/phases/14-durability-integrity/14-MEASUREMENTS.md`.
- Commit có trong `git log`: `a477a6f`, `330053c`, `dfeb4e3`, `0e9fc75`, `e7518e9`.
- Gate chạy lại: 13 test `ingest-registration-atomic` xanh; `typecheck` rc 0; `npm test` 102 file / 1191 test xanh; SHAPE OK (`ingestRegistration` bọc `this.db.transaction(`, gọi `this.enqueueJobRow(`, log không trước transaction); CALL SITE OK (cả hai file gọi `ingestRegistration(`, không còn `markProcessed(`/`upsertRegistration(`, còn đủ `isProcessed(`, `setCursor(`, `findDuplicateRegistration(`, `debugRawPayload(`); `JSON.stringify(req.body)` 1 lần; `.enqueueJob(` 76 dòng >= 72; `verifyRegistrationsView.ts` 0 và 0; MEASUREMENTS STO-03 OK và `## STO-02` còn nguyên; DATA DIR OK; stat gate OK (`-wal` 0, `backups/` 23 tệp); BASELINE OK `136/225/98`.
