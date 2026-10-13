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

(điền ở Task 3)

## Không có quét dọn file mồ côi

(điền ở Task 3)
