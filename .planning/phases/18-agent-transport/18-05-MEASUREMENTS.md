# 18-05 — Measurements (AGT-06 và AGT-08, nửa Agent)

18-05 BASE: 047fc9472a42cbc662784044f032063fefa0a633

Baseline đo trước khi sửa mã (2026-10-06): Agent `20 files / 290 tests`, `npm --prefix dslrbooth-agent run typecheck` rc 0.
Đây là sàn để so, không phải con số 19/280 của D-03 (18-03 và 18-04 đã thêm file).

## Đính chính D-01 (18-05)

Bảng của D-01 trong `18-CONTEXT.md` xếp AGT-08 vào `mirror-request/src/queue/queueService.ts`, tức nửa server. **Sai.**

Lệnh và kết quả nguyên văn, chạy ở gốc repo trước khi sửa bất kỳ dòng mã nào (HEAD = 047fc94):

```
$ grep -rn localStartAt --include=*.ts mirror-request/src dslrbooth-agent/src
dslrbooth-agent/src/commands.ts:83:      const localStartAt = deps.getLastLocalSessionStartAt()
dslrbooth-agent/src/commands.ts:84:      if (localStartAt !== null && localStartAt > arrivedAt) {
```

Đúng hai dòng, cả hai ở `dslrbooth-agent/src/commands.ts` (83 và 84). Không có dòng nào dưới `mirror-request/src`,
nên `queueService.ts` không có biến hay phép so sánh nào tương ứng.

Hai nguồn độc lập tới cùng kết luận:

- `.planning/milestones/v1.0-phases/12-event-resilience/12-VERIFICATION.md` — § Independent Review Findings mục 3 và
  § Structured Gaps `P12-LOCAL-START-EQUALITY` (dòng 105-107: *Replace timestamp ordering with an explicit
  local-session generation/counter ...*). Đó cũng là nguồn của khuyến nghị bộ đếm thế hệ.
- `18-RESEARCH.md` Phát hiện 1.

D-01 nói rõ một D-xx tìm ra là sai thì đổi nó. Bản ghi này đổi nó: **AGT-08 là nửa AGENT.** Nửa server thật sự của phase
là AGT-09, AGT-10, OBS-04 và nửa server của AGT-11 (D-01, D-06). `18-CONTEXT.md` giữ nguyên chữ cũ; đính chính nằm ở đây
và ở truth đầu tiên của `18-05-PLAN.md`.

## AGT-06/AGT-08 — bằng chứng mutation (18-05)

18-05 BASE: 047fc9472a42cbc662784044f032063fefa0a633

### Vì sao `mockReturnValueOnce` là sai cho Date.now trong test AGT-06 (D-05, ca 17-04)

Hai lần chạy, cả hai trên MÃ LỖI (agent.ts ở HEAD 047fc94, `eventSequence` còn nguyên), chỉ khác cách cố định đồng hồ.

**(a) `mockReturnValue(FIXED)` (test được giữ).** Trên mã lỗi, Test 1 đỏ ở assertion, đúng lý do:

```
AssertionError: expected '1780000000000-0' not to be '1780000000000-0' // Object.is equality
 ❯ test/agent-event-id.test.ts:259:34
     expect(a.frame.event_id).not.toBe(b.frame.event_id)
```

Test 2 và Test 6 cũng đỏ cùng lý do (`expected '1780000000000-0' to match /^[0-9a-f]{8}-...`). Test 3, 4, 5 XANH trên mã lỗi
(chúng không đo tính duy nhất mà đo "id trong outbox = id trên dây", "replay không sinh id mới" và "timestamp còn nguyên",
những thứ mã cũ cũng thoả).

**(b) `mockReturnValueOnce(FIXED)`, cùng Test 1, cũng trên mã lỗi.** Bỏ hai assertion `timestamp === FIXED`, test XANH:

```
IDS 1791258957312-0 1791258957370-0
 ✓ Tests  1 passed
IDS 1791258960860-0 1791258960940-0
 ✓ Tests  1 passed
```

Hai id khác nhau vì đồng hồ THẬT đã tiến 58-80 ms giữa hai lifetime; giá trị cố định "một lần" bị một lệnh gọi `Date.now()`
khác (không phải dòng 203/209 của `onEvent`) nuốt trước khi event tới. Tức một test dùng `Once` xanh trên đúng cái lỗi mà nó
sinh ra để bắt. Giữ nguyên hai assertion `timestamp === FIXED` thì nó đỏ nhưng ở một lý do khác
(`expected 1791258941937 to be 1780000000000`) — cũng không phải tính chất cần đo. Chỉ `mockReturnValue` cố định đồng hồ cho cả hai lifetime.

Ghi chú về gate nguồn của plan: gate "TEST SHAPE" đếm số lần xuất hiện CHỮ `mkdtempSync` trong file test (yêu cầu >= 2).
Test này gọi `mkdtempSync` ở một chỗ duy nhất trong helper `startLifetime()`, được gọi hai lần, nên gate đo số call site chứ không
số lần gọi và báo 1. Đây là một gate sai (đo văn bản, không đo hành vi); `PLAN.md` vẫn mang phép đếm đó. Bằng chứng thật cho "hai
lifetime có logDir riêng" là assertion chạy lúc test (`expect(a.lifetime.logDir).not.toBe(b.lifetime.logDir)` trong Test 1).

### MUT-A06-i — khôi phục `${timestamp}-${eventSequence++}` cùng `let eventSequence = 0`

Cơ sở: `agent.ts` ở commit Task 1 (`1abbbe7`), bản lưu vào scratchpad trước khi phá. Phá: đúng hai chỗ trên.

Kết quả: `Tests  3 failed | 3 passed (6)`. Đỏ ở ASSERTION, vì đúng lý do (cùng một khoá bền ở hai lifetime):

```
× Test 1 (tracer) ... → expected '1780000000000-0' not to be '1780000000000-0' // Object.is equality
× Test 2          ... → expected '1780000000000-0' to match /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-…/
× Test 6 (control)... → expected '1780000000000-0' to match /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-…/
```

Vẫn XANH: Test 3, Test 4, Test 5. Đúng dự kiến: mã cũ cũng giữ "id trong outbox = id trên dây", "replay gửi lại object đã lưu" và
`timestamp`; chỉ tính DUY NHẤT liên lifetime là thứ bị phá. Không timeout, không `TypeError`.
Khôi phục: `git checkout -- dslrbooth-agent/src/agent.ts`; `cmp` với bản lưu: `RESTORED_CMP_OK`; `git status --short` chỉ còn
`.planning/state.json` (GSD ghi) và `.planning/milestone.lock`.

### MUT-A06-ii — mint `randomUUID()` lần thứ hai lúc gửi: `ws.send({ ...message, event_id: randomUUID() })`

Cùng cơ sở. `outbox.append(message)` vẫn ghi id đầu; frame trên dây mang một id khác.

Kết quả: `Tests  2 failed | 4 passed (6)`. Đỏ ở ASSERTION:

```
× Test 3 ... → expected 'fb440564-1536-4238-a05d-175f5e5dc1d3' to be '707fdd8b-2fc7-445a-bf39-59aba4088b5c' // Object.is equality
               (lines[0].event_id  vs  frame.event_id)
× Test 4 ... → expected '95a2639a-480e-4174-a0d0-c7802b167bc8' to be '71fb62b6-c56b-414e-bd3a-f7fe537add72' // Object.is equality
               (replayed[1].event_id vs frame.event_id)
```

Vẫn XANH: **Test 1**, Test 2, Test 5, Test 6 — Test 1 xanh vì hai lifetime vẫn nhận UUID khác nhau; một test chỉ phủ "id khác nhau
giữa các lifetime" không bắt được lỗi mint-hai-lần. Đó là lý do Test 3 tồn tại. Plan chỉ dự đoán Test 3 đỏ; đo được Test 4 CŨNG
đỏ (replay gửi id đã lưu, khác id của frame đầu), nên mutation này bị hai ca bắt chứ không một. Khôi phục `RESTORED_CMP_OK`,
`git status --short` sạch ngoài hai file GSD.

### Ba fixture của `command-active-job-id.test.ts` — `TypeError` mà `tsc` không thấy

Sau khi sửa `commands.ts` và `agent.ts` nhưng TRƯỚC khi cập nhật fixture, `npm --prefix dslrbooth-agent run typecheck` in `tsc --noEmit`
rồi trả rc 0 (không lỗi), trong khi chạy hai file test:

```
× createCommandHandler ... > setActiveJobId(jobId) has already run by the time dslrBooth.startSession() is called ...
  → deps.getLocalSessionGeneration is not a function
× ... > a failed dslrBooth API call clears activeJobId ...   → deps.getLocalSessionGeneration is not a function
× ... > a successful call leaves activeJobId stamped ...     → deps.getLocalSessionGeneration is not a function
Test Files  2 failed (2)    Tests  6 failed (6)      (3 ở command-active-job-id, 3 ở command-retry-until-ready: harness còn getter cũ)
```

Ba ca đầu là ba fixture dòng 59, 91, 120. `tsc` không báo vì `tsconfig.json` không include `test/` (D-04). Đã cập nhật cả ba (getter
thế hệ ổn định `() => 0`, `readyPollMs: 2_000`, `readyRetryTotalMs: 4_000`); các assertion `stamp-before-first-attempt` giữ nguyên.

### Gate nguồn AGT-08 của plan sai ở hai chỗ — sửa GATE (trong scratchpad), không sửa mã

Gate `node -e` đầu tiên của Task 2 báo đỏ trên đúng mã plan yêu cầu:
`BAN CHUP THE HE KHONG NAM GIUA NHANH VALIDATE VA closeDisplay()`. Đo bằng cách in các chỉ số: `iBranch=1021`, `iClose=406`.
`iClose = sC.indexOf("closeDisplay()")` rơi vào dòng khai báo `closeDisplay(): Promise<void>` của `interface CommandDeps`, NẰM TRƯỚC
nhánh validate, nên khoảng `[0, iClose)` không chứa bản chụp. Sửa neo thành `await deps.closeDisplay()` vẫn đỏ, vì lỗi thứ hai:
phép tìm `generation` đầu tiên trong khoảng đó bắt trúng `getLocalSessionGeneration(): number` của chính interface (trước nhánh)
nên `iSnap < iBranch`. Sửa cả hai, rồi sửa tiếp vì chữ `generation` còn xuất hiện trong hai closure `localSessionStartedSince` và
`abortForLocalSession` đặt TRƯỚC `await`: một gate chỉ tìm chữ "generation" xanh cả khi bản chụp bị chuyển xuống sau `await`.
Phiên bản cuối chỉ chấp nhận một lệnh GÁN `const <tên> = deps.getLocalSessionGeneration()` nằm giữa nhánh validate và
`await deps.closeDisplay()`. Kiểm theo D-05, bằng cách chạy gate trên ba biến thể:

| Mã được đưa vào gate | Kết quả |
|---|---|
| mã mới (commit `a228eee`) | rc 0 `AGT-08 OK` |
| bản chụp chuyển xuống sau `await` (hình dạng MUT-A08-ii) | rc 1 `BAN CHUP THE HE KHONG NAM GIUA NHANH VALIDATE VA closeDisplay()` |
| `commands.ts` ở HEAD cũ (`047fc94`) | rc 1 `getLastLocalSessionStartAt VAN CON TRONG MA THAT` |
| `agent.ts` có phép tăng đặt SAU bộ lọc AGT-11 | rc 1 `PHEP TANG THE HE NAM SAU BO LOC AGT-11` |

`18-05-PLAN.md` vẫn mang hai phép tìm sai đó (neo `indexOf("closeDisplay()")` và `search(/Generation|generation/)` trên `slice(0, iClose)`).
Chạy nguyên văn gate trong PLAN.md sẽ đỏ trên mã đúng; gate đã sửa nằm trong mô tả này, không trong PLAN.md.

### MUT-A08-i — trả `commands.ts` về phép so `localStartAt > arrivedAt` cùng getter cũ

Cơ sở: `commands.ts` và `agent.ts` ở commit Task 2 (`a228eee`), bản lưu vào scratchpad. Phá: chép `commands.ts` ở `047fc94` (bản chưa sửa)
vào chỗ của nó. Mã cũ đòi `deps.getLastLocalSessionStartAt()` nên một bản sao tạm của `command-retry-until-ready.test.ts` được thêm
đúng một getter cũ (`legacyStartAt`, đặt bằng `now` ở thời điểm session_start, tức mô hình đúng của hành vi production cũ); file test
thật không đổi. Chạy bản sao tạm, rồi xoá nó.

`Tests  3 failed | 6 passed (9)`, cả file chạy trong 60 ms, không treo. Đỏ ở ASSERTION, không ở timeout:

```
× Test 7 (equal millisecond)  → expected "spy" to be called 1 times, but got 3 times
× Test 8 (closeDisplay)       → expected "spy" to be called +0 times, but got 3 times
× Test 9b (idempotency)       → expected "spy" to be called +0 times, but got 1 times
```

`MUT-A08-i` đỏ ở assertion chứ không ở timeout: số lần gọi `startSession` (3 thay vì 1 và 0), nhờ `sleep` giả tiến `now` nên vòng
retry của mã cũ chạy hết `readyRetryTotalMs` rồi dừng chứ không lặp vô hạn. Vẫn XANH: Test 9, Test 9c, Test 10 và ba ca có từ trước.
Khôi phục: xoá bản sao tạm, `git checkout -- dslrbooth-agent/src/commands.ts`, `cmp` với bản lưu: `RESTORED_CMP_OK`; `git status --short` sạch ngoài hai file GSD
và `18-05-MEASUREMENTS.md` đang sửa.

### MUT-A08-ii — chuyển bản chụp thế hệ xuống SAU `await deps.closeDisplay()`

Cùng cơ sở. Chỉ dòng `const generationAtEntry = deps.getLocalSessionGeneration()` được dời xuống ngay sau `await deps.closeDisplay()`.
`npm --prefix dslrbooth-agent run typecheck` vẫn rc 0 (hai closure chỉ đọc biến lúc gọi), tức đây là lỗi mà chỉ test mới thấy.

`Tests  2 failed | 10 passed (12)`:

```
× Test 8 (the discriminating case) → expected "spy" to be called +0 times, but got 3 times
× Test 9b (idempotency)            → expected "spy" to be called +0 times, but got 1 times
```

**Test 7 vẫn XANH.** Đó là bằng chứng duy nhất, trong cùng một lần chạy, rằng Test 8 tồn tại để phân biệt bộ đếm thế hệ chụp ở đầu nhánh với
một bản chụp muộn, và rằng một tiêu chí chỉ phủ ca bằng-millisecond không chốt được lựa chọn nào. (Plan chỉ dự đoán Test 8 đỏ; đo được Test 9b
cũng đỏ, vì nó dùng cùng cơ chế `closeDisplay` làm lệnh đầu.) Khôi phục `RESTORED_CMP_OK`.

### MUT-A08-iii (thêm, ngoài plan) — `>=` thay cho `>` trên mã cũ

Plan khẳng định ba điều về `>=` mà chưa ai đo. Chạy mã cũ với đúng một ký tự đổi (`localStartAt >= arrivedAt`) cùng bản sao tạm có getter cũ:

`Tests  3 failed | 6 passed (9)`:

```
× Test 8  → expected "spy" to be called +0 times, but got 3 times     (lỗ closeDisplay: localStartAt = 1000 < arrivedAt = 1050, cả > lẫn >= bỏ lọt)
× Test 9  → expected "spy" to be called 2 times, but got 1 times      (cancel nhầm: session_start CÙNG ms nhưng TRƯỚC lệnh bị >= tính là sau)
× Test 9b → expected "spy" to be called +0 times, but got 1 times
```

**Test 7 XANH dưới `>=`.** Cả ba điều của plan đo được: (1) `>=` đóng ca bằng-ms (Test 7 xanh) nhưng không phân biệt "trước" với "sau" nên mở một lỗ
chặn nhầm (Test 9 đỏ — một khách bị huỷ oan); (2) `>=` không đóng ca `closeDisplay` (Test 8 đỏ); (3) ca bằng-ms một mình không bác được `>=`.
Khôi phục `RESTORED_CMP_OK`.

### MUT-A08-iv (thêm) — phép tăng thế hệ đặt SAU bộ lọc AGT-11

Cơ sở `agent.ts` ở `a228eee`; dời đúng dòng `if (eventType === 'session_start') localSessionGeneration += 1` xuống sau khối lọc.
`test/agent-local-session.test.ts` (ca dựng thêm để chứng minh phần nối dây, xem Deviations) + `agent-event-filter.test.ts`:
`Tests  1 failed | 12 passed (13)`. Đỏ ở ASSERTION, sau khoảng 1,5 giây (hạn retry), không ở timeout của vitest:

```
× Test E2 (counter bumped BEFORE the AGT-11 filter)
  - "errorMessage": "a local session started while waiting for the start screen",
  + "errorMessage": "The booth is not on the start screen",
```

Test E1 (không có bộ lọc) và Test E3 (control) vẫn XANH, 10 ca của `agent-event-filter.test.ts` vẫn XANH. Khôi phục `RESTORED_CMP_OK`.

### MUT-A08-v (thêm) — getter nối dây trả hằng số: `getLocalSessionGeneration: () => 0`

`Tests  2 failed | 1 passed (3)`: Test E1 và Test E2 đỏ cùng thông điệp lệch như trên (sau ~1,5 giây, ở assertion); Test E3 xanh. Tức một lỗi nối dây
trong `agent.ts` mà mọi test đơn vị của handler đều bỏ lọt thì có test bắt. Khôi phục `RESTORED_CMP_OK`.

### Tổng hợp bảy lần chạy mutation

Mỗi lần: bản lưu `git show HEAD:<path>` (hoặc `cp` từ cây đã commit) vào scratchpad TRƯỚC khi phá; khôi phục bằng `git checkout -- <path>`
(không `git stash`); rồi `cmp`. Sau mỗi lần `git status --short` chỉ còn `.planning/state.json` (GSD ghi, không revert) và
`.planning/milestone.lock` (chưa theo dõi) cùng file MEASUREMENTS đang viết.

| Mutation | File bị phá | Đỏ ở | Vẫn xanh | Khôi phục |
|---|---|---|---|---|
| MUT-A06-i | `agent.ts` | assertion: Test 1, 2, 6 | Test 3, 4, 5 | RESTORED_CMP_OK |
| MUT-A06-ii | `agent.ts` | assertion: Test 3, 4 | Test 1, 2, 5, 6 | RESTORED_CMP_OK |
| MUT-A08-i | `commands.ts` (về `>`) | assertion: Test 7, 8, 9b | Test 9, 9c, 10, ba ca cũ | RESTORED_CMP_OK |
| MUT-A08-ii | `commands.ts` (chụp sau await) | assertion: Test 8, 9b | **Test 7**, 9, 9c, 10, ba ca cũ | RESTORED_CMP_OK |
| MUT-A08-iii | `commands.ts` (`>=`) | assertion: Test 8, 9, 9b | **Test 7**, 9c, 10, ba ca cũ | RESTORED_CMP_OK |
| MUT-A08-iv | `agent.ts` (tăng sau bộ lọc) | assertion: Test E2 | E1, E3, 10 ca của agent-event-filter | RESTORED_CMP_OK |
| MUT-A08-v | `agent.ts` (getter hằng 0) | assertion: Test E1, E2 | E3 | RESTORED_CMP_OK |

Không lần nào đỏ vì timeout, bind error hay `TypeError`.

## Hệ quả cần người dùng quyết (18-05)

**Plan này làm một ca của nửa server xảy ra thường hơn, và không sửa nó.**

Bản sửa AGT-08 đúng làm việc PHÁT HIỆN local session xảy ra thường hơn: trước đây hai lỗ (cùng millisecond, và `session_start` bắn trong lúc
`closeDisplay()` đang chờ) khiến vòng retry bỏ lọt và tiếp tục gán job của khách trong hàng chờ cho người đi ngang bấm start; giờ cả hai đều
huỷ. Mỗi lần huỷ gửi một ack `ok: false` mang chuỗi `a local session started while waiting for the start screen` (nay nằm trong
`abortForLocalSession` của `dslrbooth-agent/src/commands.ts`).

Nửa server xử lý ack đó ở `QueueService.onAgentAck` (`mirror-request/src/queue/queueService.ts:818`): chỉ chuỗi khớp `/not on the start screen/i` mới vào nhánh
"booth bận" (`requeueNoRetry` + backoff, không tính retry). Chuỗi trên chứa `waiting for the start screen`, KHÔNG chứa `not on the start screen`,
nên rơi vào `else` -> `this.handleStall(jobId, 'agent_nak', reason)`. Hệ quả: **khách bị huỷ vì người khác bấm start trên booth BỊ TÍNH một retry**,
trong khi đó cũng là một dạng "booth bận" mà nhánh không-tính-retry sinh ra để bảo vệ. Đã đối chiếu lại với mã hôm nay: regex ở dòng 818, `handleStall` ở dòng 833.

- Không thuộc AGT-08 (AGT-08 chỉ lo việc PHÁT HIỆN local session, nửa Agent), không thuộc AGT-06, và không thuộc 18-01..18-04.
- 18-02 đã ghi nó vào `18-02-MEASUREMENTS.md` § `Quan sát ngoài phạm vi (18-02)`. (Dòng cuối của mục đó viết AGT-08 là "`>` thay vì `>=`"; thiết kế cuối cùng là bộ đếm
  thế hệ, MUT-A08-iii ở trên cho thấy `>=` sai theo cả hai chiều.)
- 18-05 KHÔNG sửa nó: sửa là đổi hành vi hàng chờ (ai bị tính retry), một quyết định của người dùng.
- Quyết định cần có: nhận vào một plan (ví dụ mở rộng regex ở dòng 818, hoặc đổi chuỗi ack của Agent để khớp nó — hai hướng đổi hợp đồng khác nhau) hay đưa vào Backlog.

## Còn chờ chuyến booth (18-05)

Mã và test của AGT-06 và AGT-08 chạy đầy đủ dưới vitest trên host này. Phần KHÔNG làm được ở đây là CÀI nửa Agent: ROADMAP § ràng buộc thứ tự yêu cầu build lại installer và cài lại
trên từng máy booth, và service phải DOWN tới QUE-06 nên Agent chưa được nối production. Dòng việc nằm ở `.planning/UAT-PENDING-v1.1.md` § A, mục **A-11**: `npm --prefix dslrbooth-agent run build:exe`,
cài lại từng máy, xác nhận tiêu chí 1 và 2.

`crypto.randomUUID` trong target `node18-win-x64` của `pkg` là `[ASSUMED]` (18-RESEARCH Assumption A3; có từ Node 14.17 nên đáng lẽ có). `npm --prefix dslrbooth-agent run build`
(`tsc` cộng copy assets, KHÔNG `pkg`) chạy và xanh trong plan này; nó không chứng minh `build:exe` xanh. Nơi giả định đó bị kiểm là bước (a) của A-11.

<!-- gsd:mutations-continue -->
