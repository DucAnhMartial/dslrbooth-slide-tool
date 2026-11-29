# Bảo mật

Kho này phục vụ một hệ thống đang chạy thật, xử lý **tên, số điện thoại và ảnh
của khách tại sự kiện**. Phần lớn rủi ro ở đây không phải lỗ hổng mã nguồn mà
là dữ liệu vô tình lọt vào git history.

## Không bao giờ commit

| Thứ | Vì sao |
|---|---|
| `.env` và mọi bản `.env.bak-*` | Chứa `DB_PASSWORD`, `WEBHOOK_HMAC_SECRET`, `AGENT_WS_TOKEN`, `TWILIO_AUTH_TOKEN`, `CMS_PASSWORD_HASH`, `DSLRBOOTH_PASSWORD`. Một bản sao mang nguyên độ nhạy cảm của bản gốc. |
| `mirror-request/data/*.sqlite` và `data/backups/` | Hàng chờ thật, có PII của khách. |
| `mirror-request/data/uploads/`, `web-slide/uploads/` | Ảnh và logo do khách/khách hàng tải lên. |
| `logs/`, `*.log`, `web-slide/webhook-json.log` | Log chạy thật có tên và số điện thoại ở dạng rõ. |
| Khoá, chứng chỉ (`*.pem`, `*.key`, `*.p12`) | Kể cả khi chỉ đặt tạm để copy sang máy khác. |

Cả `.gitignore` gốc lẫn `.gitignore` của từng dự án con đều chặn những mục
trên. Đừng dùng `git add -f` để lách.

## Trước mỗi lần commit

```bash
git status --short                    # có gì lạ ngoài dự kiến không?
git diff --cached --name-only         # đúng những file mình định thêm chứ?
git diff --cached -S'PASSWORD' -S'SECRET' -S'TOKEN'   # có giá trị thật nào lọt vào không?
```

Chỉ tên biến (`DB_PASSWORD=`) thì được. Giá trị thật thì không.

## Lỡ commit secret rồi thì làm gì

Coi như khoá đó **đã lộ**, kể cả khi chưa push. Thứ tự đúng:

1. **Xoay khoá trước.** Đổi mật khẩu DB, sinh lại `WEBHOOK_HMAC_SECRET`
   (`openssl rand -hex 32`), sinh lại `AGENT_WS_TOKEN`, xoay token Twilio.
   Xem `mirror-request/docs/OPS-RUNBOOK.md` §3.
2. **Rồi mới dọn history** (`git filter-repo` hoặc BFG), và force-push.
3. Báo cho những ai đã clone để họ clone lại — bản cũ vẫn còn khoá cũ.

Làm ngược thứ tự là vô nghĩa: dọn history không thu hồi được khoá đã lộ.

## Ranh giới bảo mật của hệ thống

- **DB nguồn chỉ đọc.** Tài khoản MySQL của service phải là tài khoản chỉ có
  quyền `SELECT` trên VIEW `photobooth.registrations`. Đây là hàng rào ở tầng
  quyền, không chỉ là quy ước trong mã.
- **Agent xác thực bằng Bearer token**, so sánh bằng `timingSafeEqual` để không
  rò rỉ qua thời gian so sánh.
- **Webhook ký bằng HMAC** với `WEBHOOK_HMAC_SECRET`.
- **Mật khẩu CMS lưu dạng băm**, sinh bằng `npm run cms:hash-password` để mật
  khẩu rõ không đi qua shell history.
- **Webhook giao ảnh đi ra ký HMAC** khi đặt `NOTIFY_WEBHOOK_SECRET` (cùng sơ đồ
  header với `/on-register`, xem `DEPLOYMENT.md` §3).

## Giả định vận chuyển: HTTP/WS thuần, chỉ trong LAN (audit 2026-11-29, K16)

Service nghe HTTP thuần trên `:3002` (bind `0.0.0.0`). Agent nối bằng
`ws://<ip-máy-chủ>:3002/agent`, CMS và `/health` cũng đi HTTP thuần; cookie CMS cố
ý không có `Secure` (`src/cms/cmsAuth.ts`). Điều đó **chỉ chấp nhận được khi booth,
máy CMS và máy chủ cùng một LAN tin cậy** (mạng riêng của địa điểm, không Wi-Fi
khách). Trên mạng đó, ai nghe được dây sẽ đọc được:

- `AGENT_WS_TOKEN` (header `Authorization` lúc nối) — có token là giả được một
  Agent: nhận lệnh `start_session`, tiêm event (URL ảnh vẫn qua allow-list host);
- cookie phiên CMS và mật khẩu CMS lúc đăng nhập;
- tên khách và URL ảnh trên `/display*`, `/status/:jobId`.

**Nếu booth và máy chủ không chung LAN** (máy chủ trên cloud, đi qua Internet,
hay qua Wi-Fi dùng chung) thì phải có TLS trước khi chạy sự kiện:

1. Đặt reverse proxy có TLS (nginx/Caddy) trước `:3002`, cho proxy nghe `:443`,
   và chặn `:3002` khỏi mạng ngoài bằng firewall (hoặc đổi `HOST=127.0.0.1`).
   Proxy phải chuyển tiếp nâng cấp WebSocket cho `/agent` (`Upgrade`/`Connection`
   header; Caddy tự làm, nginx cần `proxy_http_version 1.1` + hai header đó).
2. Trên mỗi booth đổi `EXTENSION_SERVICE_WS_URL` từ `ws://<ip>:3002/agent` sang
   `wss://<tên-miền>/agent` (Agent chấp nhận cả hai tiền tố). Cert phải hợp lệ
   với máy booth — Agent không có tuỳ chọn bỏ qua kiểm cert.
3. Khi CMS chỉ còn đi qua HTTPS, thêm `Secure` vào cookie trong
   `src/cms/cmsAuth.ts` (comment tại đó nói đúng chỗ này).

**Bẫy khi đặt proxy:** service không bật `trust proxy`, nên sau proxy **mọi
request đều có IP nguồn là proxy** (thường `127.0.0.1`). Các allow-list
(`CMS_IP_WHITELIST`, `DISPLAY_IP_WHITELIST`) và cổng loopback của `/health` sẽ
thấy mọi người là loopback — tức là **mở cho cả Internet**. Trước khi đưa proxy
ra ngoài, hoặc chỉ cho proxy chuyển tiếp `/agent` (CMS/display giữ trong LAN),
hoặc chặn `/cms`, `/health`, `/display*` ở chính proxy theo IP thật. Bật
`trust proxy` là thay đổi mã, cần review riêng (`src/security/ipAllowlist.ts`
ghi lý do hiện chưa bật).

## Báo lỗi bảo mật

Đây là kho riêng. Báo trực tiếp cho chủ sở hữu kho — đừng mở issue công khai
mô tả lỗ hổng chưa vá.
