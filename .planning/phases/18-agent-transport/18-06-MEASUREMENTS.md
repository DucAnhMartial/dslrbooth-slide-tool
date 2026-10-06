# 18-06 — Measurements (AGT-12, trigger server của Agent)

18-06 BASE: e414d2315906168ddee3bfeb2a7dea317c97b00c

Baseline đo trước khi sửa bất kỳ dòng mã nào (2026-10-06, HEAD = e414d23): Agent `22 files / 305 tests`, đều xanh.
Đây là sàn để so, không phải con số 19/280 của plan (18-03, 18-04 và 18-05 đã thêm file).

## AGT-12 — nhánh đã chọn và bằng chứng (18-06)

18-06 BASE: e414d2315906168ddee3bfeb2a7dea317c97b00c
18-06 BRANCH: branch-a-loopback

### Nhánh do một CON NGƯỜI chọn, và MEA-06 chưa có kết quả

Task 1 của plan là một `checkpoint:decision` với `gate="blocking-human"` và không `auto_select`. Agent trước dừng ở đó; người dùng trả lời
`branch-a-loopback`.

**MEA-06 chưa có kết quả, và người dùng vẫn chọn.** MEA-06 là *Operator xác nhận có hay không máy nào khác đang mở
`http://<booth-ip>:3001/display`*; Phase 13 vẫn treo ở checkpoint truy cập booth (`.planning/UAT-PENDING-v1.1.md` § A, dòng A-3).
Nên lựa chọn này được đưa ra **mà không biết liệu hiện có máy nào khác trong LAN đang mở `/display` hay không.** Ghi như vậy, không ghi
khác đi: ROADMAP § Phase 18 nói tường minh "nếu MEA-06 chưa có thì đó là thứ duy nhất phase còn chờ", và quyết định này đã đi trước nó.

**Chi phí của nhánh A, đã ghi nhận như một rủi ro được chấp nhận kèm lựa chọn của người dùng:** nhánh A bỏ khả năng mở `/display` từ MỘT MÁY
KHÁC trong LAN. Đó chính là điều MEA-06 sẽ cho biết có đang được dùng hay không. Nếu có một máy đang dùng, nhánh A làm hỏng một thứ đang chạy
(nó chỉ lộ ra ở booth, sau khi cài). Dòng UAT A-12 đòi người vận hành xác nhận không ai cần `/display` từ xa TRƯỚC KHI coi việc cài là chung cuộc.

### Đính chính tiêu chí 4 của ROADMAP (không sửa ROADMAP.md — việc đó là của người dùng)

Tiêu chí 4 viết "trigger chỉ loopback, `/display` giữ allow-list". **Vế sau không đúng với mã hôm nay.** Lệnh và kết quả nguyên văn, chạy ở
gốc repo trước khi sửa mã:

```
$ grep -rniE "whitelist|allowlist|remoteAddress|req.ip" dslrbooth-agent/src
(không có dòng nào; exit 1)
```

Zero dòng, **không phải hai**. Plan và ROADMAP/RESEARCH đều nói "hai dòng comment trong `liveConfig.ts`"; hôm nay lệnh đúng chữ đó không
trả dòng nào (có thể do 18-04 đã viết lại các comment đó). Kết luận không đổi mà còn mạnh hơn: Agent không có allow-list IP nào, không có
comment nào nhắc tới một cái. Tìm rộng hơn bằng `grep -rniE "allow-?list" dslrbooth-agent/src` chỉ ra bốn dòng comment ở `liveConfig.ts`
(10, 32, 51, 52) và tất cả nói về **allow-list khoá cấu hình** (`READ_ONLY_AGENT_CONFIG_FIELDS`), không phải IP. `DISPLAY_IP_WHITELIST` là của
**service** (`/display-screen`). Ở nhánh A điều này không phát sinh việc phải làm (không có allow-list nào để "giữ" hay để mất), nhưng người đọc
tiêu chí 4 không được suy ra rằng `/display` của Agent đã từng được bảo vệ bằng IP: trước 18-06 nó mở cho cả LAN không xác thực.

