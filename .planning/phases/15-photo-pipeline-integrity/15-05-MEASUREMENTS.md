# 15-05 — Bằng chứng đo (PHO-06, cảnh báo "chụp được, upload không ra")

15-05 BASE: 6c1d3ca8ffcddef954ac2a5c55be72e475e159a4

Baseline suite ở BASE (kết quả cuối của 15-04): 121 file / 1460 test xanh, `tsc --noEmit` exit 0.

## PHO-06 — bằng chứng mutation (15-05)

Quy trình mỗi mutation: sửa đúng một chỗ, chạy `npx vitest run test/health-photo-streak.test.ts` (19 test xanh trước mọi mutation),
`git checkout -- <file>`, rồi `cmp` với bản sao trước khi sửa (`cmp_clean=True` ở mọi dòng). Mọi dòng đỏ là một **assertion** hoặc
một `expect(spy)`, không phải timeout hay lỗi import.

| Mutation | Sửa gì | Test đỏ | Thông điệp đỏ nguyên văn |
|----------|--------|---------|--------------------------|
| `MUT-P06-i` | `healthRoute.ts`: `photoFlags.length === streakThreshold &&` thành `photoFlags.length >= 1 &&` | Test 2 và Test 4a (2/19 đỏ) | `AssertionError: expected [ Array(1) ] to deeply equal []` |
| `MUT-P06-ii` | `localStore.ts`: gỡ `AND composite_path IS NOT NULL` khỏi SQL | Test 4a (1/19 đỏ) | `AssertionError: expected [ Array(1) ] to deeply equal []` |
| `MUT-P06-iii` | `healthRoute.ts`: thêm `let warnedOnce = false;` ở module level, điều kiện thêm `!warnedOnce &&` và đặt cờ sau lần cảnh báo đầu | Test 7 đỏ, cùng Test 3, 4b, 6, 8, 9, 12, 13 (8/19 đỏ; cờ module-level sống qua các test nên test đầu tiên dùng hết nó) | `AssertionError: expected [] to have a length of 1 but got +0`; `AssertionError: expected undefined to be defined` |
| `MUT-P06-iv` | `healthRoute.ts`: gọi `getRecentResolvedPrintPhotoFlags(...)` **trước** nhánh fail-closed (ngoài khối) | Test 10, hai ca Test 11 (lookback NaN, grace NaN) và bốn ca Test 12b (7/19 đỏ) | `AssertionError: expected "getRecentResolvedPrintPhotoFlags" to be called +0 times, but got 1 times` |
| `MUT-P06-v` | `healthRoute.ts`: `if (false && photoFlags.length === ...)` — **gỡ toàn bộ tín hiệu PHO-06**, OBS-02 còn nguyên | xem dưới | xem dưới |
| `MUT-P06-vi` (Task 3) | `healthRoute.ts`: `the last ${threshold} finished jobs` thành `the last 3 finished jobs` (hằng số thay cho ngưỡng đang dùng) | Test 14 (1/20 đỏ) | `AssertionError: expected [ '3' ] to deeply equal [ '2' ]` |

**`MUT-P06-v` — bằng chứng duy nhất cho thấy suite đo đúng thứ, và là lý do tồn tại của cả plan.** Hai kết quả, cùng một mutation:

1. Một test SC5 viết theo `warnings.length` / `status` (file scratch tạm `test/zz-p15-05-trap.tmp.test.ts`, đã xoá, không commit; hai ca: "ba job → `warnings.length > 0` và `status === 'degraded'`", "hai job → cùng hai khẳng định đó"):
   - **không đột biến:** `Tests  2 passed (2)`.
   - **sau `MUT-P06-v`:** `Test Files  1 passed (1)`, `Tests  2 passed (2)`. **VẪN XANH** sau khi gỡ toàn bộ PHO-06, vì OBS-02 đã làm `warnings.length > 0` và `status = 'degraded'` từ job đầu tiên. Ca "hai job" cho thấy rõ hơn: nó đúng với **cả hai và ba job**, tức là nó không phân biệt được hai với ba.
2. `test/health-photo-streak.test.ts` dưới cùng mutation: `Tests  9 failed | 10 passed (19)`, trong đó **Test 1 ĐỎ**: `AssertionError: expected [] to have a length of 1 but got +0` (cũng đỏ: Test 3, 4b, 6, 7, 8, 9, 12, 13 — mọi test cần chính cảnh báo PHO-06).

Hệ quả: một khẳng định "hai job thì chưa" ở mức `warnings.length` hay `status` không thể viết được ở repo này; chỉ chuỗi riêng (`PHOTO_STREAK_WARNING_PREFIX`) phân biệt được hai với ba.

**Lưu ý về `MUT-P06-iii`** (không có mutation nào ngoài năm cái của plan): vì cờ ở module level, nó làm đỏ nhiều test hơn một cờ theo-từng-lần-gọi; điều plan đòi (Test 7 đỏ) đúng, nhưng Test 7 không phải test **duy nhất** đỏ, và nó đỏ cả vì cờ bị test trước dùng hết chứ không chỉ vì lần poll thứ hai. Nếu cần một mutation cô lập hơn thì phải đặt cờ trong một closure của `createHealthRouter`; Test 7 dùng đúng router thật nên sẽ bắt được nó, nhưng mutation đó chưa được chạy.

## Cạm bẫy SC5 và cách test né nó

`mirror-request/src/ops/healthRoute.ts` (OBS-02, Phase 17) **đã** cảnh báo trên cùng dữ liệu khi
`countResolvedPendingPrintsWithoutPhotoUrl > 0`, tức **ngay từ job đầu tiên** có `status = 'resolved'` và `photo_url IS NULL`.
Chuỗi OBS-02 nguyên văn (dòng 296-299 ở BASE; mã gốc là một template literal):

> `${printNoPhoto} print slot(s) were resolved with no photo link: the signature of an upload that arrived late and was attributed to the wrong customer.`

Hệ quả: với **hai** job, `warnings.length` đã > 0 và `status` đã là `degraded`, vì OBS-02, không vì PHO-06. Câu SC5 "ba job sinh
đúng một cảnh báo, hai job thì chưa" vì vậy **không thể** khẳng định ở mức `warnings.length` hay `status`. Suite của plan này bám vào
`PHOTO_STREAK_WARNING_PREFIX` (một tiền tố hằng được export từ `healthRoute.ts`) và chỉ nhìn
`warnings.filter(w => w.startsWith(PHOTO_STREAK_WARNING_PREFIX))`. Ca duy nhất được nhìn `status` là Test 6, theo chiều ngược lại với
cạm bẫy (có cảnh báo PHO-06 thì `status` phải `degraded`, chứng minh `push` nằm trước câu tính `status`).

Kết quả đo của cạm bẫy này (nguyên văn, từ `MUT-P06-v` ở mục trên): một test viết theo `warnings.length`/`status` **vẫn xanh** (`Tests  2 passed (2)`)
sau khi gỡ toàn bộ tín hiệu PHO-06, trong khi Test 1 của `health-photo-streak.test.ts` **đỏ** (`expected [] to have a length of 1 but got +0`).

## N=3 là suy luận

Ngưỡng N=3 là **suy luận, không phải số đo** (`15-RESEARCH.md` giả định A4, dòng 420). Hai nguồn: đề nghị của REFERENCE H10 ("nếu N job liên tiếp chốt với
`photo_url IS NULL` trong khi `processing_start` vẫn tới bình thường", không nói N bằng bao nhiêu) và chính câu SC5 của ROADMAP ("ba job ... đúng một cảnh báo").
Số đo duy nhất liên quan là của `15-RESEARCH.md` (dòng 256, mục iii): chuỗi NULL liên tiếp dài nhất của các dòng Phase 11+ (có `approved_by`) là **1**. Vậy
N=3 **không kích hoạt trên lịch sử này** và **không có bằng chứng nào về tỉ lệ báo động giả** trên một booth đông khách. Con số 1 này lấy từ `15-RESEARCH.md`; plan này
không đo lại nó.

Giảm thiểu: N là khoá `.env` `PHOTO_STREAK_THRESHOLD` (mặc định 3), chỉnh được không cần release, và văn bản cảnh báo nội suy đúng N đang dùng (Test 14, Task 3).
Một N không phải số nguyên >= 1 làm phép kiểm **tắt kèm cảnh báo** riêng (Test 12b): N=0 sẽ khiến `[].every(...)` đúng và cảnh báo vang lên trên một bảng rỗng.

**Giả định auto-print TẮT (A7, dòng 423)** cũng là suy luận. Auto-print BẬT làm mọi job đi qua `printing` với `photo_url` NULL tạm thời; cửa sổ lắng 300 s
(`HEALTH_RECONCILE_GRACE_MS`) chỉ là giảm nhẹ. Rủi ro nếu sai: báo động giả hàng loạt. Điều này được nói trong **câu cuối của văn bản cảnh báo**, không nằm im trong comment.

## Giữ riêng OBS-02 và PHO-06 (Open Question 5)

Hai cảnh báo (OBS-02 ở `healthRoute.ts`, PHO-06 mới) đọc **cùng bảng, cùng cột** (`pending_print.photo_url`), và plan này **giữ riêng** chúng. Lý do: OBS-02 kích hoạt từ job
**đầu tiên** (`> 0`), PHO-06 chỉ từ job thứ N. Gộp chúng thì SC5 ("ba job thì có, hai job thì chưa") sẽ không còn mệnh đề nào để đúng, vì cảnh báo gộp đã có mặt
từ job đầu tiên. Test 3 ghi quyết định này thành hành vi có test: với ba dòng, `warnings` chứa **cả** chuỗi OBS-02 **và** chuỗi PHO-06, hai phần tử riêng biệt.

Phần dư có ý thức: với ba job liên tiếp, operator thấy **hai** cảnh báo về cùng dữ liệu, và câu của OBS-02 ("the signature of an upload that arrived late and was attributed
to the wrong customer") nói về nguyên nhân khác với PHO-06 ("chụp được, upload không ra"). Có phải gộp hay giữ riêng là **Open Question 5** của `15-RESEARCH.md`, **chưa được
người dùng quyết**; plan này chọn giữ riêng vì lý do trên, không phải vì người dùng đã chọn.

## PHO-06 không chờ MEA-03

ROADMAP viết "PHO-06 dùng baseline của MEA-03". Baseline đó ở `13-MEASUREMENTS.md` mục `## MEA-03` vẫn ghi **`CHƯA ĐO`** (kiểm bằng mắt ở thời điểm 15-05).
Tín hiệu **chạy được mà không có nó**: phát hiện dựa trên `pending_print` (cờ thiếu ảnh của N dòng gần nhất có composite), không dựa trên màn hình booth.
Cái MEA-03 sẽ thêm là khả năng **mô tả** màn hình `Settings → Sharing Status → Uploads` trong văn bản cảnh báo ("0 pending" trông thế nào), không phải khả năng **phát hiện**.
Cho tới lúc đó cảnh báo chỉ **trỏ tới** màn hình đó và không mô tả nó (Test 12 khẳng định văn bản không chứa mệnh đề mô tả). Đường dẫn menu lấy từ tài liệu hãng qua
REFERENCE §3 (`[CITED]`, không `[VERIFIED]`).

## Bàn giao: câu chữ OBS-02 chờ cổng MEA-02

Plan này **không** sửa câu chữ của OBS-02. `git diff` của `healthRoute.ts` từ BASE không có dòng nào chạm chuỗi bên dưới. Chuỗi nguyên văn (một template literal ở `healthRoute.ts`, khối `else` của cửa sổ fail-closed):

> `${printNoPhoto} print slot(s) were resolved with no photo link: the signature of an upload that arrived late and was attributed to the wrong customer.`

Mệnh đề *"attributed to the wrong customer"* chỉ đúng như **một nguyên nhân khả dĩ** khi upload đến muộn và bị gán nhầm cho khách khác. **Sau khi PHO-01 Nhánh A chạy**
(upload được gán theo nhãn `param1` / stem của slot, `15-01`), nguyên nhân đó **không còn khả dĩ**, và mệnh đề sẽ nói sai. **Nếu Nhánh B chạy** (không có `param1` đến Agent,
phần dư gán sai còn nguyên theo `15-VALIDATION.md`), mệnh đề **vẫn đúng** và phải giữ nguyên.

Nhánh nào thực sự chạy do cổng **MEA-02** quyết (`13-MEASUREMENTS.md` mục MEA-02: `param1` có tới Agent và trỏ vào `\Prints\` khi `param3='print'` không). Vì vậy việc sửa câu chữ thuộc về
**plan của nhánh thực sự thực thi**, không thuộc plan này và không thuộc một plan không biết nhánh nào thắng:

- **15-06 (Nhánh A)** sửa câu chữ OBS-02 để bỏ mệnh đề "attributed to the wrong customer" như một nguyên nhân khả dĩ, và cập nhật mọi test khớp chuỗi đó.
- **15-07 (Nhánh B)** giữ nguyên câu chữ và ghi lý do (mệnh đề vẫn đúng ở Nhánh B), để plan sau không phải suy lại.

Mục này tồn tại để 15-06 không phải suy lại kết luận đó. PHO-06 không phụ thuộc vào kết quả: nó đọc cùng bảng nhưng có chuỗi riêng (`PHOTO_STREAK_WARNING_PREFIX`) và test của nó không khớp chuỗi OBS-02
ngoài Test 3 (khớp bằng regex `/print slot\(s\) were resolved with no photo link/`, phần đầu câu, **không** phần mệnh đề bị sửa).
