# 15-03 — Bằng chứng đo (PHO-03, vòng đời xoá)

15-03 BASE: 9e15d66b4a68fd17c156431f7fa65cbfd2b699b7

Baseline suite ở BASE (kết quả cuối của 15-02): 119 file / 1417 test xanh, `tsc --noEmit` exit 0.

## Quyết định H7

Xoá file đi cùng hàng. Điều kiện, đủ bốn:

1. **Chỉ do thao tác tay đã xác nhận.** Ba điểm gọi đều đứng sau một xác nhận của operator
   (gõ lại tên sự kiện cho xoá sự kiện và xoá cả lịch sử; trang xác nhận riêng cho xoá một ảnh).
   Không có timer, row cap, TTL hay xoá khi đổi sự kiện — D-11 giữ nguyên luật.
2. **Sau khi transaction DB đã commit.** `deleteFor` chạy sau khi hàm `LocalStore` trả về, và với
   `deleteEvent` (một transaction) thì sau khi cả transaction đã trả. Một `unlink` không có rollback:
   chạy trước hoặc trong transaction, một lần rollback để lại hàng DB trỏ vào bytes đã mất.
3. **Best-effort.** Mỗi `jobId` có `try/catch` riêng (`removeAssetFiles`); một file không gỡ được không
   dừng vòng lặp và không biến một lần xoá đã commit thành lỗi 500.
4. **Kèm log.** Dòng log hiện có của từng đường được mở rộng thêm `files removed: N, not removed: M`;
   khi `M > 0` có thêm một dòng `warn`. Chỉ có event id, job id và số đếm — không tên khách, không URL (T-08-25, D-13).

Lý do: câu xác nhận ở `mirror-request/src/state/localStore.ts` (comment của `deleteEvent`, trích *"Toàn bộ cấu
hình và lịch sử ảnh sẽ mất."*) hứa với operator rằng lịch sử ảnh sẽ mất, và route `GET /photos/:filename`
phục vụ theo **tên file** chứ không theo hàng DB — một file mồ côi là ảnh của người thật vẫn tải được bằng một
URL đoán ra từ `jobId`.

Ba điểm gọi đã được phủ (số dòng ở `HEAD` của commit `docs(15-03)` kế tiếp):

| Đường xoá | Điểm gọi | Đọc id trước | Xoá file sau commit |
|-----------|----------|--------------|---------------------|
| một ảnh — `POST /api/photos/delete` | `mirror-request/src/cms/cmsPhotoRoutes.ts:316` | không cần (đã có `jobId`) | `:316`, chỉ khi `deleteEventPhoto` trả `true` |
| xoá cả lịch sử — `POST /api/photos/clear` | `mirror-request/src/cms/cmsPhotoRoutes.ts:235` (đọc), `:239` (xoá file) | `:235` | `:239`, sau `deleteEventPhotos` |
| xoá sự kiện — `POST /api/events/:id/delete` | `mirror-request/src/cms/cmsEventRoutes.ts:538` (đọc), `:546` (xoá file) | `:538` | `:546`, sau khi `deleteEvent` (một transaction, `localStore.ts`) đã trả về |

`LocalStore.listEventPhotoJobIds` ở `mirror-request/src/state/localStore.ts:2518` là SQL thuần. Xoá file nằm trong
`mirror-request/src/photos/photoAssetStore.ts` (`deleteFor`, `removeAssetFiles`); `localStore.ts` không thêm dòng fs nào.
Điều kiện xoá ở đường xoá sự kiện là `photosDeleted > 0` (hàng ảnh thực sự đã mất trong transaction), không phải
`result.deleted`: các hàng ảnh bị xoá trước hàng sự kiện bên trong cùng transaction, nên một lần xoá sự kiện mà hàng sự kiện đã
biến mất giữa chừng vẫn để lại các file mà hàng của chúng đã mất.

## PHO-03 xoá — bằng chứng mutation (15-03)

Chạy trên mã đã commit (`4fea9a5` tracer, `7ed1f01` hai đường hàng loạt), mỗi mutation: sửa một chỗ → chạy
`npx vitest run test/photo-asset-delete.test.ts` → ghi thông điệp đỏ → `git checkout -- <file>` → `cmp` với bản sao
trước khi sửa (đều sạch). Runtime: Node v24.15.0 (xem 15-02-MEASUREMENTS về lệch với `engines.node` 20.x).

| ID | Sửa gì | Test đỏ (ở assertion) | Thông điệp đỏ nguyên văn |
|----|--------|-----------------------|--------------------------|
| `MUT-H7-i` | `POST /api/photos/clear`: đọc `listEventPhotoJobIds` **sau** `deleteEventPhotos` | Test 7, Test 9, Test 11 | Test 7: `a-1.jpg must be gone: expected true to be false // Object.is equality`; Test 9: `expected 5 to be less than 4`; Test 11: `expected [ 'a-1.jpg', 'a-2.jpg', 'a-3.jpg' ] to deeply equal [ 'a-2.jpg' ]` |
| `MUT-H7-ii` | `removeAssetFiles`: bỏ `try/catch` per-id | Test 5, Test 11, Test 11b | cả ba: `expected 500 to be 200 // Object.is equality` (một `unlink` hỏng đã thành 500 cho một việc đã xong) |
| `MUT-H7-iii` | `POST /api/photos/delete`: gọi `deleteFor` cả khi `deleteEventPhoto` trả `false` | Test 5b (ca "hàng không tồn tại nhưng file tồn tại") | `expected "deleteFor" to not be called at all, but actually been called 1 times` |
| `MUT-H7-iv` (thêm) | `deleteFor`: `isAssetOf` luôn `true` (xoá cả thư mục thay vì theo id) | Test 3, Test 7 (chiều thứ hai), Test 8, Test 11, Test 11b | Test 3: `expected 4 to be 1 // Object.is equality`; Test 7: `b-1.jpg must remain: expected false to be true // Object.is equality` |
| `MUT-H7-v` (thêm) | `POST /api/events/:id/delete`: đọc id **sau** `deleteEvent` | Test 8, Test 11b | Test 8: `expected true to be false // Object.is equality` |
| `MUT-H7-vi` (thêm) | `POST /api/events/:id/delete`: gọi `removeAssetFiles` **trước** `deleteEvent` | Test 10, Test 11b | Test 10: `expected "deleteFor" to not be called at all, but actually been called 3 times` |

`MUT-H7-i` chỉ phủ đường clear-all; `MUT-H7-v` và `MUT-H7-vi` được thêm để đường xoá sự kiện cũng có một mutation riêng
cho hai tính chất sống còn của nó (đọc id trước; không xoá file trước transaction). `MUT-H7-iv` chứng minh Test 7 khẳng định
**cả hai chiều**: một bản cài xoá sạch thư mục qua được chiều "file của A mất" nhưng đỏ ở chiều "file của B còn".

## Cổng tĩnh `localStore.ts` — hẹp lại (Rule 3)

Cổng `<automated>` thứ ba của Task 1 cấm mọi khớp `from .fs.` trong phần mã (không phải comment) của `localStore.ts`. Nó đỏ
ngay ở `HEAD` trước thay đổi của plan này: `localStore.ts:2` đã có `import fs from 'fs'` (dùng ở `:633` để `mkdirSync` thư mục
file SQLite — không liên quan `event_photo`). Ý định của plan là *"KHÔNG **viết** fs vào `localStore.ts`"*, tức không thêm. Cổng
được hẹp thành: các dòng `+` của `git diff -U0 9e15d66 -- mirror-request/src/state/localStore.ts` không được chứa
`unlink|rmSync|readdirSync|writeFileSync|\bfs\b` ngoài comment. Kết quả: dòng `+` duy nhất khớp là một dòng comment nhắc từ
`unlink`; sau khi bỏ comment là rỗng. Phần kiểm `listEventPhotoJobIds\s*\(` của cổng gốc giữ nguyên và xanh.

## D-11 giữ luật, mất lý lẽ

Nguyên văn `08-CONTEXT.md` (`.planning/milestones/v1.0-phases/08-cms-event-display/08-CONTEXT.md`):

> **D-10:** Photos are stored as a **URL row in SQLite**, not downloaded. [...] No disk quota, no garbage collection, no
> second copy of real guests' photographs to secure.

> **D-11:** Photo history is **kept per event, deleted only by hand** via an explicit CMS action with confirmation.
> **No automatic expiry or row cap** — silently deleting real guests' photos on a timer is not acceptable, and since only
> URLs are stored the table does not grow expensively.

| Phần | Số phận | Vì sao |
|------|---------|--------|
| D-10 "not downloaded", "no second copy ... to secure" | **Bị đảo có chủ ý** | PHO-03 (audit H7, `PROJECT.md` target feature, ROADMAP SC2). Có một bản sao thứ hai; `.gitignore`, cổng IP của route và vòng đời xoá (plan này) là ba nửa của việc bảo vệ nó. Đã ghi ở `15-02-MEASUREMENTS.md`. |
| D-11 "kept per event, deleted only by hand", "no automatic expiry or row cap" | **Giữ nguyên luật** | Không timer, không row cap, không TTL, không xoá khi đổi sự kiện, không quét dọn theo lịch. Plan này chỉ gắn việc xoá file vào ba thao tác tay ĐÃ có. |
| D-11 "silently deleting real guests' photos on a timer is not acceptable" | **Giữ nguyên** | Nặng hơn trước: giờ nó cũng đúng cho bytes. |
| D-11 "since only URLs are stored the table does not grow expensively" | **Mất hiệu lực** | Mỗi hàng nay kèm theo ~300 KB bytes trên đĩa (khoảng 150 MB cho 500 khách). Lý lẽ mới: *xoá là việc của người, không của đồng hồ*, chứ không phải *xoá rẻ vì không có gì để xoá*. |

Hai comment đã nói ngược được sửa trong 15-02 (một phần) và hoàn tất ở plan này, **chỉ comment**:

- `mirror-request/src/display/imageUrlResolver.ts` — khối đầu file: thêm đoạn nói file này vẫn chỉ fetch *trang* share (trần
  `MAX_BODY_BYTES`), việc tải bytes là của `photos/photoAssetStore.ts`, và hai hàm được ROADMAP bảo vệ cố ý không có
  allow-list host (allow-list ở `photos/photoUrlPolicy.ts`). Không một dòng mã nào đổi.
- `mirror-request/src/state/localStore.ts` — khối comment DDL của bảng `event_photo`: tách thành hai mệnh đề, **luật** D-11 giữ
  nguyên, **lý lẽ** cũ hết đúng, kèm con số 300 KB / 150 MB và ba điểm gọi tay. Comment của `deleteEventPhotos` (câu *"it is
  reversing a locked decision, not tidying up"*) **không bị chạm**.

## Không có quét dọn file mồ côi

**Quyết định: không có bộ quét dọn file mồ côi.** Đây là một quyết định, không phải một bỏ sót. D-11 cấm mọi dọn dẹp theo lịch,
và một bộ quét "xoá file không có hàng" chính là một đường xoá tự động mà một phase sau sẽ dễ mở rộng thành "xoá cả hàng cũ".

Ca duy nhất sinh ra file mồ côi:

1. **Tiến trình chết giữa hai bước** của `fetchAndStore`: hàng `event_photo` đã ghi (`recordEventPhoto`) rồi mới tải; nếu tiến
   trình chết **sau** khi file được `rename` vào chỗ nhưng **trước** `setEventPhotoImageUrl`, file có và hàng không trỏ tới nó
   (hàng vẫn tồn tại, nên đây chưa phải mồ côi thật cho tới khi hàng bị xoá bằng một trong ba đường trên — lúc đó `deleteFor`
   gỡ nó vì tên file theo `jobId`). Ca mồ côi thật: một lần tải đang bay đúng lúc operator xoá hàng đó; `deleteFor` chạy xong
   trước khi `rename` hoàn tất, và file xuất hiện sau. Cửa sổ nhỏ, chưa đo được tần suất.
2. **Một hàng bị xoá bằng SQL tay** (như lần trước đã phải làm trên DB production trước khi CMS-05 có) không đi qua `deleteFor`.
3. Một file `.part` sót khi tiến trình chết giữa lúc ghi tạm; `deleteFor` có gỡ nó, nhưng chỉ khi `jobId` của nó còn được xoá bằng tay.

**Cách phát hiện bằng tay** (chạy ngoài giờ sự kiện, chỉ đọc):

```bash
cd mirror-request
# số file ảnh thật trên đĩa (không tính .part)
ls data/photos | grep -vc '\.part$'
# số hàng ảnh của MỌI sự kiện — tổng countEventPhotos
sqlite3 data/extension-service.sqlite "SELECT COUNT(*) FROM event_photo WHERE image_url LIKE '/photos/%';"
# file có trên đĩa mà không có hàng nào trỏ tới
ls data/photos | sed 's/\..*$//' | sort -u > /tmp/on-disk.txt
sqlite3 data/extension-service.sqlite "SELECT jobId FROM event_photo;" | sort -u > /tmp/in-db.txt
comm -23 /tmp/on-disk.txt /tmp/in-db.txt
```

Hai con số đầu lệch nhau (đĩa nhiều hơn) hoặc `comm` ra id nào thì có mồ côi. Cái này **chỉ phát hiện**; gỡ chúng là một việc tay
của operator (một `rm` có chủ đích theo id), không phải một bộ quét. `countEventPhotos(eventId)` trong `LocalStore` là cùng con số
đó cho từng sự kiện, nên một CMS sau này có thể hiển thị lệch này mà không thêm đường xoá.

**Giảm thiểu khả dĩ, KHÔNG cài ở đây:** một lần `deleteFor` lặp lại sau khi tải xong nếu hàng đã biến mất. Nó thêm đường xoá
thứ tư vào `fetchAndStore`, nên cần một quyết định riêng.
