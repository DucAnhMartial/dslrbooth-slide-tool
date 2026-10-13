# 15-04 — Bằng chứng đo (PHO-04, sweep re-resolve `image_url`)

15-04 BASE: 3a057fef137852411fda4739b9a42a6ae64a1a53

Baseline suite ở BASE (kết quả cuối của 15-03): 120 file / 1433 test xanh, `tsc --noEmit` exit 0.

## PHO-04 — bằng chứng mutation (15-04)

Quy trình mỗi mutation: sửa đúng một chỗ, chạy `npm --prefix mirror-request test -- --run test/photo-image-sweeper.test.ts`,
`git checkout -- <file>`, rồi `cmp` file với bản sao trước khi sửa (`cmp_clean=True` ở mọi dòng). Baseline trước mọi mutation:
24 test xanh (27 sau Task 3, các mutation vi-viii chạy trên 27). Mọi dòng đỏ dưới đây là một **assertion**, không phải timeout hay lỗi import.

| Mutation | Sửa gì | Test đỏ | Thông điệp đỏ nguyên văn |
|----------|--------|---------|--------------------------|
| `MUT-P04-i` | `localStore.ts`: `captured_at >= ?` thành `captured_at > ?` (cận dưới) | Test 6 (1/24 đỏ) | `AssertionError: expected [] to deeply equal [ 'ON_EDGE' ]` |
| `MUT-P04-ii` | `localStore.ts`: bỏ `LIMIT ?` khỏi chuỗi SQL và bỏ `safeLimit` khỏi `.all(...)` | Test 9 và ba ca Test 10 (4/24 đỏ) | Test 9: `expected "spy" to be called 5 times, but got 7 times`; Test 10 (`0`, `-3`, `NaN`): `expected "spy" to be called 1 times, but got 3 times` |
| `MUT-P04-iii` | `photoImageSweeper.ts`: `if (!Number.isFinite(fromMs) \|\| !Number.isFinite(toMs) \|\| toMs <= fromMs) return null;` thành `if (toMs <= fromMs) return null;` | Test 11, **chỉ ba ca NaN** và ca "warn một lần" (4/24 đỏ); hai ca cửa sổ rỗng/đảo **vẫn xanh** | `expected "getEventPhotosNeedingImageUrl" to not be called at all, but actually been called 1 times` (NaN lookback, NaN minimum age, NaN clock); `expected "spy" to be called 1 times, but got 0 times` |
| `MUT-P04-iv` (a) | `photoImageSweeper.ts`: bỏ hẳn `inFlight.delete(row.jobId)` | Test 12 và Test 8 (2/24 đỏ) | Test 12: `expected "spy" to be called 2 times, but got 1 times`; Test 8: `expected [ 'FRESH' ] to deeply equal [ 'FRESH', 'FRESH', 'FRESH' ]` |
| `MUT-P04-iv` (b) | `photoImageSweeper.ts`: dời việc xoá `inFlight` ra cuối chu kỳ (`inFlight.clear()` sau vòng lặp, bỏ khỏi `finally` từng hàng) | **không test nào đỏ** (24/24 xanh) | — |
| `MUT-P04-v` (thêm) | `localStore.ts`: `captured_at <= ?` thành `captured_at < ?` (cận trên) | Test 7 (1/24 đỏ) | `AssertionError: expected [] to deeply equal [ 'ON_EDGE' ]` |
| `MUT-P04-vi` (Task 3) | `photoImageSweeper.ts`: bỏ `timer.unref()` | Test 2 `start() twice makes one timer…` (1/27 đỏ), vì `hasRef()` của timer thật được quan sát trực tiếp | `AssertionError: expected true to be false // Object.is equality` |
| `MUT-P04-vii` (Task 3) | `photoImageSweeper.ts`: `stop()` không gọi `clearInterval` | Test 2 và hai ca vòng đời (3/27 đỏ) | `expected "clearInterval" to be called 1 times, but got 0 times`; `expected "getEventPhotosNeedingImageUrl" to be called 1 times, but got 11 times`; `... but got 2 times` |
| `MUT-P04-viii` (Task 3) | `photoImageSweeper.ts`: bỏ `if (timer) return;` trong `start()` | Test 2 và ca `start() twice runs one sweep per interval` (2/27 đỏ) | `expected "setInterval" to be called 1 times, but got 2 times`; `expected "getEventPhotosNeedingImageUrl" to be called 1 times, but got 2 times` |

**`MUT-P04-iii` đúng như plan dặn:** ca cửa sổ rỗng (`lookbackMs = minAgeMs`) và ca đảo (`minAgeMs - 1`) vẫn xanh vì `toMs <= fromMs`
đã bắt chúng; chỉ ba ca NaN đỏ. Một mutation chỉ làm ca rỗng đỏ sẽ chứng minh sai thứ.

**`MUT-P04-iv` (b) là một mutant tương đương trên thiết kế hiện tại, và đây là một điều đo được chứ không phải suy đoán.** Plan viết
"dời việc xoá `inFlight` ra cuối chu kỳ → Test 12 phải đỏ", nhưng sweeper `await` từng hàng tuần tự và cờ `sweeping` đã chặn mọi chu kỳ
chồng nhau, nên xoá ở `finally` từng hàng hay ở cuối chu kỳ cho cùng một hành vi quan sát được (cả hai đều xoá sau khi lời gọi treo xong).
Đỏ chỉ khi việc xoá **không bao giờ** xảy ra, tức biến thể (a). Hệ quả cần biết: hôm nay `inFlight` và `sweeping` trùng nhau về tác dụng
và Test 12 không phân biệt được chúng. `inFlight` chỉ tách khỏi `sweeping` nếu một sửa đổi sau này cho các hàng chạy đồng thời hoặc
bỏ cờ; khi đó biến thể (b) mới có nghĩa. Tôi giữ cả hai cơ chế đúng như plan yêu cầu và không bịa một test giả vờ đo sự khác biệt đó.

**Cổng tĩnh** (cả năm lệnh `node -e` của Task 1 và Task 2 về mã nguồn) exit 0 ở `HEAD`.

**Một test flaky có sẵn, không liên quan:** `test/notification-sweep-limit.test.ts` "test 3" (`expect(received).toBe(5)` sau `sleep(30)`)
đỏ một lần (`expected 4 to be 5`) khi chạy song song cùng ba file khác, rồi xanh ở hai lần chạy riêng và ở lần chạy lại cả bộ bốn file.
Nó đếm yêu cầu phía server sau một khoảng ngủ cố định 30 ms. Không sửa (ngoài phạm vi), ghi ở `deferred-items`.

## Bốn giá trị mặc định là suy luận

Bốn khoá `PHOTO_SWEEP_*` có mặc định sau, và **không cái nào là một phép đo**:

| Khoá | Mặc định | Từ đâu |
|------|----------|--------|
| `PHOTO_SWEEP_INTERVAL_MS` | `30000` | khuyến nghị 30 s của audit H8 |
| `PHOTO_SWEEP_LIMIT` | `5` | khuôn `NOTIFY_SWEEP_LIMIT` (`mirror-request/src/config.ts`) |
| `PHOTO_SWEEP_MIN_AGE_MS` | `10000` | lập luận: cận trên cửa sổ phải ≥ `RESOLVE_TIMEOUT_MS` (4 000 ms, `imageUrlResolver.ts:37`) cộng biên |
| `PHOTO_SWEEP_LOOKBACK_MS` | `7200000` | lập luận: lookback 1-2 giờ để dòng NULL cũ không bị quét lại mãi |

Không có số đo nào về tần suất `image_url` NULL trên booth thật, vì mẫu hiện có là `image_url IS NULL` = **0/23**
(`15-RESEARCH.md` § Số đo). Cả bốn là khoá `.env` chỉnh được không cần release.

## Phần dư: sweep chỉ quét sự kiện active

Predicate có `event_id = ?` để dùng chỉ mục `idx_event_photo_event_captured (event_id, captured_at DESC)` (`localStore.ts`, mở đầu bằng
`event_id`). Bảng `event_photo` chỉ dài ra (D-11 cấm hết hạn tự động), nên một lần quét không dùng chỉ mục sẽ chậm dần mãi mãi. Cái giá
là có chủ ý: sweeper đọc `getActiveEventId()` rồi chỉ quét sự kiện **đang active** ở thời điểm chu kỳ chạy.

**Hệ quả:** một dòng `image_url` NULL (hoặc CDN) thuộc một sự kiện vừa bị chuyển khỏi active **trong cửa sổ lookback** sẽ không được thử lại.
Nếu operator đổi sự kiện active rồi đổi lại trong cửa sổ, dòng đó lại vào phạm vi. Nếu không đổi lại, nó ở lại NULL cho tới khi có backfill riêng.

**Cách phát hiện bằng tay** (SQL chỉ đọc trên `data/extension-service.sqlite`, thay `<now_ms>` bằng epoch mili-giây hiện tại):
`SELECT event_id, COUNT(*) FROM event_photo WHERE (image_url IS NULL OR image_url NOT LIKE '/photos/%') AND captured_at >= <now_ms> - 7200000 GROUP BY event_id;`
Mọi `event_id` khác sự kiện active trong kết quả là một nhóm mà sweep sẽ không chạm tới. Chưa đo được tần suất đổi sự kiện giữa chừng một đêm.

## SC3 không chứng minh được trên dữ liệu thật

Hôm nay `image_url IS NULL` là **0/23** hàng `event_photo` (`15-RESEARCH.md` § Số đo). Sweep không có việc nào trên DB hiện tại, nên ROADMAP SC3
("một `event_photo` có `image_url` NULL vì timeout lần đầu được tự điền lại trong một chu kỳ") **chỉ chứng minh được bằng dữ liệu dựng**: hàng
`event_photo` thật trong một `LocalStore` thật, `captured_at` do test đặt, đồng hồ `now()` tiêm được (Test 1, 4, 6-10 của
`mirror-request/test/photo-image-sweeper.test.ts`). **Chưa có quan sát nào trên dữ liệu sản xuất**, và `15-VERIFICATION.md` phải ghi đúng như vậy
thay vì để người đọc tưởng sweep đã chạy trên booth thật.

Hai điều cũng chưa được đo: (1) tần suất `image_url` NULL hay CDN thật sự trên một booth đông khách; (2) bốn mặc định `PHOTO_SWEEP_*` là suy luận (mục
trên). Cách kiểm chứng sau khi triển khai: đếm dòng log `Resolved display image for <jobId>` xuất hiện **không** ngay sau một lần chụp, và dòng
`Photo bytes for <jobId> not stored locally` lặp lại cho cùng một `jobId` giữa các chu kỳ (tức một ảnh tải lỗi liên tục trong cửa sổ).

## Quan hệ với PHO-06

Sweep này điền `image_url` (đường hiển thị, cột mà màn hình phòng đọc), **không** điền `photo_url` (đường gửi cho khách, cột mà thông báo gửi đi), nên nó **không** làm thay đổi tín hiệu streak mà 15-05 sẽ dựng trên `pending_print.photo_url`; 15-05 không phải đoán.
