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

(điền ở Task 2)

## D-11 giữ luật, mất lý lẽ

(điền ở Task 3)

## Không có quét dọn file mồ côi

(điền ở Task 3)
