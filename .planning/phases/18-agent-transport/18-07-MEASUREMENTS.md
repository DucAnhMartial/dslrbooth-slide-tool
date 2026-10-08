# 18-07 MEASUREMENTS — bốn mutation MUT-WR01-* và số đo suite

Đo ngày 2026-10-08 trên nhánh `main`, sau commit `921e771` (mã) và `e8851df` (ca test 14..17).
Mọi mutation theo giao thức D-05: lưu bản HEAD (`git show HEAD:… > scratch`), phá ĐÚNG một chỗ,
chạy `npm --prefix mirror-request test -- --run test/queue-stale-session-end.test.ts --reporter=verbose`,
ghi thông điệp đỏ nguyên văn, khôi phục bằng `git checkout --` (không `git stash`), rồi `cmp` với bản đã lưu.
Cả bốn lần `cmp` báo identical to HEAD và `git status --short` cho `mirror-request/` sạch.

Quy ước: "đỏ ở HÀNH VI" là khẳng định `getBoothAttempt()` (attempt có đóng hay không); "đỏ ở TOKEN" là
khẳng định `ref=…` trên dòng `warn`. Bảng dưới KHÔNG thay cho bốn mục `###` bên dưới.

| Mutation | Đỏ ở HÀNH VI | Đỏ ở TOKEN | Giữ XANH |
|---|---|---|---|
| MUT-WR01-A (bỏ mốc) | Test 12, Test 14; Test 17 ở bước dựng (xem mục) | Test 13 | Test 1, 7, 15, 16 và 14 ca còn lại |
| MUT-WR01-B (dời mốc vô điều kiện) | Test 16 | — | 21 ca còn lại, gồm Test 12, 13, 14, 17 |
| MUT-WR01-C (không xoá mốc) | Test 17 | — | 21 ca còn lại, gồm Test 12, 13, 14, 16 |
| MUT-WR01-D (có mốc thì thôi kẹp) | Test 13, Test 14, Test 16 | — | Test 12, 1, 7, 15, 17 và 14 ca còn lại |

## Probe tái hiện gap trên HEAD (trước khi sửa mã)

Test 12 được viết TRƯỚC khi sửa `queueService.ts` và chạy trên mã của `d48a846`. Thông điệp đỏ quan sát được:

```
× Test 12 (WR-01, the gap): the SAME guest's replayed session_start + session_end, both 2 minutes old, still closes the attempt
  → expected { attemptOpen: true, attemptNo: 1 } to deeply equal { attemptOpen: false, attemptNo: 1 }
```

Trùng chữ với thông điệp planner đã đo bằng probe tạm khi lập plan. Test 13 trên cùng mã HEAD: plan dự đoán XANH;
quan sát được ĐỎ, nhưng chỉ ở khẳng định TOKEN (`StringContaining "ref=attempt_start"` so với
`"session_end dropped as stale replay: job=PREVIOUS-GUEST delta_ms=120004"`), vì HEAD chưa có token `ref`.
Khẳng định HÀNH VI của Test 13 (`attemptOpen` còn `true`) đã XANH trên HEAD, đúng như dự đoán về hành vi: trên mã cũ
M1 vốn đã đóng, thứ hỏng là chiều ngược lại (Test 12).

### MUT-WR01-A — bỏ mốc mới, quay về hành vi hôm nay

Đột biến (`queueService.ts`, nhánh `session_end`): `boothAt` luôn là
`Date.parse(this.store.getBoothStateDetailed().updated_at)` và `ref` luôn là `'booth_updated_at'`
(2 dòng thêm, 4 dòng xoá). Lệnh: như đầu file. Kết quả: `Tests  4 failed | 18 passed (22)`.

Đỏ ở khẳng định HÀNH VI:
- `Test 12` — `expected { attemptOpen: true, attemptNo: 1 } to deeply equal { attemptOpen: false, attemptNo: 1 }` (dòng 175). Đây là gap WR-01 mở lại, cùng thông điệp với probe trên HEAD: A chứng minh phía "gap đã đóng" bác bỏ được.
- `Test 14` — `expected { attemptOpen: false, attemptNo: 2 } to deeply equal { attemptOpen: true, attemptNo: 2 }` (dòng 352). **Khác dự đoán của plan** (plan nói Test 14 chỉ đỏ ở token). Lý do quan sát được: nhánh retake của `sessionAckedFromEvent` KHÔNG gọi `setBoothCurrentJob`, nên `updated_at` đứng yên ở thời điểm `session_start` đầu; bản sao `session_end` của attempt 1 (t0+30s) mới hơn mốc đó và được áp dụng, đóng nhầm attempt 2. Nghĩa là trong ca retake mốc `attempt_start` không chỉ đổi nhãn mà thật sự gánh hành vi.
- `Test 17` — `expected { attemptOpen: true, attemptNo: 1 } to deeply equal { attemptOpen: false, attemptNo: 1 }` (dòng 402). **Khác dự đoán của plan** (plan nói Test 17 giữ xanh). Đây là khẳng định DỰNG của ca, không phải khẳng định về việc xoá mốc: `session_start` cũ 10 phút rồi `session_end` ở t0+30s chỉ được áp dụng khi mốc `t0` tồn tại; dưới A nó bị so với `updated_at` = bây giờ nên bị bỏ ngay ở bước dựng. Đỏ vì hành vi thật của mã, không phải bind/TypeError/treo, nhưng nó đỏ SỚM hơn chỗ ca này canh. Tôi giữ nguyên ca theo đúng `<behavior>` của plan và ghi lại thay vì sửa ca cho khớp dự đoán.

Đỏ ở khẳng định TOKEN (hành vi vẫn ĐÚNG):
- `Test 13` — `expected "spy" to be called with arguments: [ Array(1) ]`, `-   StringContaining "ref=attempt_start"`, `+   "session_end dropped as stale replay: job=PREVIOUS-GUEST delta_ms=120005 ref=booth_updated_at"` (dòng 197). Khẳng định hành vi ngay phía trên (`attemptOpen` còn `true`, dòng 194) đã XANH: dưới A, `boothAt` là `updated_at` vừa bị chính `session_start` tươi đẩy lên bây giờ nên `session_end` cũ 120 giây vẫn bị bỏ. Chỉ nhãn mốc đổi. Vì vậy A KHÔNG thay được D.

GIỮ XANH: `Test 1`, `Test 7` (đường lui, `ref=booth_updated_at` sẵn), `Test 15`, `Test 16` (hành vi đúng dưới cả hai mốc; không ghim token `ref`), cùng `Test 2, 3, 4, 4b, 5 (x4), 6, 8, 8b, 9, 10, 11`.

`cmp`: identical to HEAD; `git status --short` sạch cho `mirror-request/`.

### MUT-WR01-B — dời mốc vô điều kiện

Đột biến (nhánh `session_start`): bỏ phép so `attempt_no` trước/sau, gán
`this.attemptOpenedBoothAt = startAt` ngay sau `sessionAckedFromEvent` kể cả khi không attempt nào mở
(1 dòng thêm, 4 dòng xoá). Kết quả: `Tests  1 failed | 21 passed (22)`.

Đỏ ở HÀNH VI: chỉ `Test 16` — `expected { attemptOpen: false, attemptNo: 1 } to deeply equal { attemptOpen: true, attemptNo: 1 }` (dòng 390). `session_start` của khách khác bị bỏ qua (`booth is bound to`) kéo mốc lùi về `now - 10 phút`, nên `session_end` cũ 5 phút trở nên "mới hơn mốc" và đóng nhầm khách đang chụp: M1 mở lại qua ngả này.

GIỮ XANH: 21 ca, gồm `Test 12`, `Test 13`, `Test 14`, `Test 15`, `Test 17`. B không chạm chính phép kẹp nên KHÔNG thay được D.

`cmp`: identical to HEAD; `git status --short` sạch.

### MUT-WR01-C — không xoá mốc trên đường không có đồng hồ

Đột biến: bỏ lệnh `this.attemptOpenedBoothAt = undefined;` trong nhánh `startAt === undefined` (1 dòng xoá).
Kết quả: `Tests  1 failed | 21 passed (22)`.

Đỏ ở HÀNH VI: chỉ `Test 17` — `expected { attemptOpen: false, attemptNo: 1 } to deeply equal { attemptOpen: true, attemptNo: 1 }` (dòng 415, khẳng định chính của ca). Mốc `t0` của khách trước sống sót, `session_end` của khách sau nhìn như mới hơn nó và đóng nhầm attempt.

GIỮ XANH: 21 ca, gồm `Test 12`, `Test 13`, `Test 14`, `Test 15`, `Test 16`.

`cmp`: identical to HEAD; `git status --short` sạch.

### MUT-WR01-D — ảnh gương của bản sửa: có mốc thì thôi kẹp

Đột biến (nhánh `session_end`): nối `&& openedAt === undefined` vào điều kiện bỏ, nên khi
`attemptOpenedBoothAt` tồn tại thì `session_end` luôn được áp dụng (1 dòng thêm, 1 dòng xoá). Đây là bản sửa SAI
mà một người chỉ nhìn Test 12 rất dễ viết. Kết quả: `Tests  3 failed | 19 passed (22)`.

Đỏ ở khẳng định HÀNH VI (không có ca nào đỏ ở TOKEN vì dòng `warn` không còn được in trên đường có mốc):
- `Test 13` — `expected { attemptOpen: false, attemptNo: 1 } to deeply equal { attemptOpen: true, attemptNo: 1 }` (dòng 194). `session_end` cũ của khách KHÁC đóng nhầm attempt đang mở: đúng ca M1 gốc. Đây là khẳng định HÀNH VI của Test 13, và D là mutation DUY NHẤT trong bốn cái làm nó đỏ.
- `Test 14` — `expected { attemptOpen: false, attemptNo: 2 } to deeply equal { attemptOpen: true, attemptNo: 2 }` (dòng 352): bản sao cũ đóng nhầm attempt 2.
- `Test 16` — `expected { attemptOpen: false, attemptNo: 1 } to deeply equal { attemptOpen: true, attemptNo: 1 }` (dòng 390).

GIỮ XANH: `Test 12` (ca gap: mốc tồn tại nhưng event vốn đã không bị bỏ), `Test 1`, `Test 7`, `Test 15`, `Test 17` (đều đi đường lui `booth_updated_at`, `openedAt` là `undefined` nên D không chạm), cùng `Test 2, 3, 4, 4b, 5 (x4), 6, 8, 8b, 9, 10, 11`.

Ý nghĩa của cặp đỏ/xanh này: `Test 12` XANH dưới D trong khi `Test 13` ĐỎ ở khẳng định HÀNH VI dưới D chứng minh hai tính chất (gap đã đóng; M1 vẫn đóng) được đo ĐỘC LẬP bởi hai ca khác nhau. Nếu Test 12 cũng đỏ ở đây thì hai ca đang đo cùng một thứ; quan sát được là KHÔNG. Một bản sửa "có mốc thì thôi kẹp" làm Test 12 xanh và mở lại M1 trong im lặng, và chỉ Test 13/14/16 bắt được nó.
A cũng làm Test 13 đỏ nhưng ở khẳng định TOKEN trong khi hành vi đúng (xem mục A); hai kiểu đỏ này khác nhau, nên A không làm D thừa.

`cmp`: identical to HEAD; `git status --short` sạch.

## Hai tính chất, hai mutation

- Gap đã đóng (đồng hồ của CÙNG khách): `Test 12`. Bác bỏ được bằng `MUT-WR01-A` (đỏ ở hành vi, đúng thông điệp của probe trên HEAD).
- M1 vẫn đóng (khách KHÁC, tới sau khi attempt đã mở): `Test 13` (hành vi), `Test 14` (retake), `Test 16` (session_start bị bỏ qua). Bác bỏ được bằng `MUT-WR01-D` (Test 13/14/16 đỏ ở hành vi, Test 12 xanh) và `MUT-WR01-B` (Test 16).
- Bất biến của mốc: `MUT-WR01-B` (chỉ dời khi attempt thật sự mở), `MUT-WR01-C` (xoá mốc khi không có đồng hồ).

## Số đo suite

| | Trước (orchestrator đo sau 18-06) | Sau 18-07 |
|---|---|---|
| `mirror-request` vitest | 116 file / 1360 test | 116 file / 1366 test, rc 0 |
| `dslrbooth-agent` vitest | 23 file / 310 test | 23 file / 310 test, rc 0 |
| `tsc --noEmit` cả hai repo | rc 0 | rc 0 |
| `queue-stale-session-end.test.ts` | 16 ca | 22 ca |
| `queue-ignored-branches.test.ts` | 10 ca | 10 ca, hai chữ ký bị ghim còn nguyên |

Bất biến production sau khi chạy suite: `.sqlite` 196608 B, `-wal` 0 B, `data/backups/` 23 file (`find -type f`).
Mtime của `-shm` dịch do cron OPS-04, không phải do suite.

## Còn [ASSUMED]

`AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS` vẫn 5000 ms và vẫn `[ASSUMED]`. 18-07 làm giả định này bớt load-bearing (đường
`ref=attempt_start` so hai số đọc cùng một đồng hồ) nhưng không đo nó. Chỉ UAT A-9 đo được lệch đồng hồ thật, và chỉ trên
các dòng `warn` mang `ref=booth_updated_at`.
