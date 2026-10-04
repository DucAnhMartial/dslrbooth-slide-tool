# Phase 13 — Số đo trên booth thật

## Quy ước ghi số đo

Bốn ràng buộc này áp cho mọi mục bên dưới (13-CONTEXT.md D-11..D-14). Vi phạm một điều là lỗi của artifact, không phải chi tiết trình bày.

- (a) **Không commit file ảnh nào vào repo.** MEA-03 ghi bằng chữ: số pending, nhãn các cột, trạng thái hiển thị. Ảnh `Sharing Status` có thể chứa tên sự kiện của khách và thumbnail ảnh khách; nếu muốn giữ ảnh thì lưu ngoài repo và chỉ ghi một dòng nói ảnh nằm ở đâu ngoài repo (D-12).
- (b) **Mọi URL fotoshare dán vào đây phải bỏ mã thật** và chỉ giữ hình dạng `https://fotoshare.co/i/<8 ký tự>`. Mã thật là capability URL, tức một bearer credential: đã vào git history thì không thu hồi được (D-13).
- (c) **`param1` giữ nguyên văn.** Đường dẫn cục bộ trên máy booth là booth-local và chính là thứ đang được đo (D-13).
- (d) **Log thô thu từ booth không commit** (log Agent và output của listener thô), và bị xoá sau khi trích số đo (D-14).

Mỗi mục có `Ngày đo` và `Máy booth`: số đo chỉ nói về đúng máy và đúng thời điểm đó. Một mục chưa đo ghi `CHƯA ĐO`, không được suy ra từ bằng chứng 2026-08 hay từ tài liệu vendor. Mỗi mục kết thúc bằng một dòng quyết định gọi tên REQ mà nó mở hoặc đóng (riêng MEA-03 dùng dòng ghi chú vì nó không mở hay đóng REQ nào).

## MEA-01 — Phiên bản dslrBooth và trạng thái auto-update

Trạng thái: CHƯA ĐO. Cần một người đứng tại máy booth (13-01 Task 1, bước đo). Các trường dưới đây là chỗ để số đo rơi vào; chưa trường nào có giá trị.

- Ngày đo: CHƯA ĐO
- Máy booth: CHƯA ĐO
- Phiên bản dslrBooth: CHƯA ĐO
- Nguồn: CHƯA ĐO
- Auto-update: CHƯA ĐO
- Bằng chứng auto-update: CHƯA ĐO

## MEA-02 — Dump trọn payload của cả 10 loại trigger

CHƯA ĐO — sẽ đo ở 13-03.

## MEA-03 — Sharing Status → Uploads ở trạng thái bình thường

CHƯA ĐO — sẽ đo ở 13-01 Task 2.

## MEA-04 — /api/lockscreen/show và chuỗi lỗi của /api/start

CHƯA ĐO — sẽ đo ở 13-04.

## MEA-05 — /api/share/email ngay sau một phiên

CHƯA ĐO — sẽ đo ở 13-04.

## MEA-06 — Ai mở http://<booth-ip>:3001/display từ máy khác

CHƯA ĐO — sẽ đo ở 13-01 Task 3.
