# Nhiều sự kiện song song trên một máy chủ: thiết kế

Ngày: 2026-11-30 · Trạng thái: chờ Anh duyệt

## 1. Mục đích và lý do

Hệ thống hiện phục vụ **đúng một booth và một "sự kiện đang phát"** cho toàn máy chủ. Nguồn khách
(VIEW `photobooth.registrations`) lấy mọi vé `valid` đã check-in của **toàn bộ** `ets_web`, không có
cột sự kiện. Hệ quả đã thấy trong production: khách của các sự kiện khác vào chung một hàng chờ
(162 job `queued` bị reject ngày 2026-11-30), và hai booth không thể chạy cùng lúc (Agent thứ hai đá
Agent thứ nhất).

Mục tiêu: **một máy chủ phục vụ nhiều sự kiện chạy song song, mỗi sự kiện một booth**. Khách, hàng chờ,
booth, màn hình và ảnh của sự kiện nào thuộc sự kiện đó; không có đường nào để khách của sự kiện A được
gọi ở booth của sự kiện B. Ưu tiên của Anh là **không mất và không trộn dữ liệu khách**.

## 2. Mục tiêu / không làm / thất bại nếu

**Mục tiêu**
- Mỗi vé nạp vào mang sự kiện `ets_web` của nó (`ticketing_ticket.event_id`).
- Một sự kiện trong CMS gắn với đúng một sự kiện `ets_web` (qua `event_code`) và đúng một booth.
- Mỗi booth có mã kết nối riêng. Nhiều Agent kết nối cùng lúc, mỗi Agent chỉ nhận lệnh của booth mình.
- Hàng chờ, trạng thái booth (IDLE/ANNOUNCING/BUSY), lượt gọi, timer, lỗi booth (boothFault), ảnh,
  thông báo và màn hình TV độc lập theo từng booth/sự kiện.
- Tạo sự kiện mới và booth mới hoàn toàn trên CMS, không cần deploy.

**Không làm (lần này)**
- Nhiều booth cho một sự kiện (chung một hàng chờ). Ràng buộc 1 sự kiện : 1 booth; cấu trúc dữ liệu
  không cấm mở rộng sau.
- Tính năng booth của `ets_web` (`event_manager_booth`, `event_manager_boothvisit`): là nghiệp vụ khác,
  không dùng.
- Thay đổi Agent (TS hoặc Rust). Agent đã có ô "mã kết nối"; máy chủ phân biệt booth bằng mã đó.
- Phân quyền CMS theo sự kiện (một tài khoản CMS quản lý tất cả, như hiện nay).

**Thất bại nếu (dù chạy được)**
- Một khách bị gọi, chụp, gửi ảnh hay hiện tên ở sự kiện/booth không phải của mình.
- Một vé có sự kiện không gắn với booth nào lại được dispatch ở đâu đó.
- Nâng cấp làm mất hoặc đổi trạng thái dữ liệu cũ (job, ảnh, thông báo) ngoài những gì mục 6 nói.
- Lỗi/rớt mạng của booth A làm dừng hay đổi hành vi booth B.

## 3. Ràng buộc

- Ba ranh giới không phá: không ghi `ets_web`; máy chủ không gọi dslrBooth trực tiếp; logic ở máy chủ.
- Sửa VIEW là DDL trong schema `photobooth` (definer `ets_web`), do chủ DB chạy; không ghi bảng nào của
  `ets_web`. Tài khoản máy chủ vẫn chỉ `SELECT ON photobooth.*`.
- Agent đã cài trên booth không phải cài lại.
- SQLite một file như hiện nay; migration chạy tự động khi khởi động, có backup trước (`db:backup`).
- Mọi bản sửa audit 2026-11-29 (K1–K16, D1–D11, N1–N6) giữ nguyên ngữ nghĩa, nay áp **theo từng booth**.
- TDD, commit theo feature (CLAUDE.md).

## 4. Phương án đã cân nhắc

| | Cách | Được | Mất |
|---|---|---|---|
| 1 | Mỗi sự kiện một instance máy chủ (PM2 app, cổng, SQLite, `.env` có `ETS_EVENT_CODE`) | Ít code, cách ly tuyệt đối | Mỗi sự kiện phải dựng instance, CMS riêng từng cái |
| **2** | **Một máy chủ, mọi thứ gắn theo sự kiện/booth** | Vận hành hoàn toàn trên CMS | Viết lại các "singleton", dự án lớn |

**Anh chọn Cách 2** (2026-11-30).

## 5. Thiết kế

### 5.1 Nguồn dữ liệu

VIEW `photobooth.registrations` thêm hai cột (file migration mới `docs/migrations/07-registrations-event.sql`):
- `ets_event_id` = `t.event_id`
- `ets_event_code` = `e.event_code` (`LEFT JOIN ets_web.event_manager_event e ON e.id = t.event_id`)

**Đã đo 2026-11-30** (chủ DB chạy): 53/53 lượt check-in có `ticketing_ticket.event_id` trùng
`event_manager_session.event_id` của phiên check-in (lệch 0, không lượt nào thiếu phiên), nên khoá sự
kiện là `t.event_id`.

Giữ nguyên nguồn check-in (`event_manager_attendance`) và mọi điều kiện lọc hiện có. `registrations_name_audit`
không đổi. Poller đọc thêm hai cột; `registration` thêm cột `ets_event_code` (và `ets_event_id`).

Poller **vẫn nạp mọi vé** (dữ liệu đối soát, không đổi thói quen D-series), nhưng **chỉ tạo `queue_job` khi
`ets_event_code` của vé khớp một sự kiện CMS đang mở và vé đến sau mốc cắt** (mục 5.2), và job đó mang `event_id` của sự kiện CMS.
Vé của sự kiện không gắn: lưu `registration`, không có job, không bao giờ dispatch.

Webhook `mirrorReceiver` (đường nạp thứ hai): log từ trước tới 2026-11-30 không có lần gọi nào, production
chỉ dùng poller. Payload phải có `event_code`; thiếu hoặc không khớp sự kiện đã gắn → lưu registration, không
tạo job, trả 202 **không có `jobId`** (để bên gửi không tưởng có job) và log warn. *(Em chọn.)*

### 5.2 Sự kiện và booth trong CMS

- Bảng `event` thêm `ets_event_code TEXT UNIQUE` (rỗng = chưa gắn), `opened_at INTEGER` (mốc cắt, đặt ở lần
  Mở **đầu tiên**, không đổi khi mở lại) và `is_open INTEGER NOT NULL DEFAULT 0`.
- **Anh chọn (2026-11-30): chỉ nhận khách check-in khi sự kiện đang mở.** Job chỉ được tạo khi vé được nạp
  trong lúc `is_open = 1` **và** `received_at >= opened_at`. Vé nạp lúc sự kiện đóng hoặc trước lần mở đầu:
  lưu `registration`, không có job, không được tạo bù về sau (mỗi vé chỉ được xử lý một lần, `processed_id`).
  Đây là ngữ nghĩa K4/N2 hiện nay, nay theo từng sự kiện.
- **Đóng** = ngưng nhận khách mới **và** ngưng gọi; job đang `queued` vẫn giữ nguyên, **Mở lại** thì gọi tiếp
  (mốc cắt không dời, giữ ngữ nghĩa `b1a3395`). Muốn bỏ khách đang chờ: reject trên CMS (đánh `failed`,
  giữ dữ liệu). *(Phần Đóng/Mở lại: em chọn.)*
- CMS cảnh báo khi Mở: "chỉ khách check-in từ bây giờ mới vào hàng".
- Bảng mới `booth`: `id`, `name`, `token_hash` (scrypt/sha256, không lưu mã gốc), `event_id UNIQUE NULL`
  (một sự kiện tối đa một booth), `created_at`, `last_seen_at`.
- CMS: trang "Booth" — tạo booth (hiện mã kết nối **một lần**), đổi mã, gắn/gỡ sự kiện, xem online/offline,
  hàng chờ, lỗi booth. Trang sự kiện thêm ô `ets_event_code` và nút Mở/Đóng.
- Bỏ `active_event` khỏi luồng nghiệp vụ (giữ bảng để migration; không đọc nữa).

### 5.3 Kết nối Agent

- `AgentServer` giữ **một kết nối cho mỗi booth** (`Map<boothId, conn>`). Xác thực: so mã Agent gửi với
  `booth.token_hash` (so sánh thời gian hằng). Mã không khớp booth nào → từ chối như hiện nay.
- Chống tranh chấp hiện có (kết nối mới thay kết nối cũ, heartbeat tươi thì từ chối) giữ nguyên, **trong
  phạm vi một booth**.
- `AGENT_WS_TOKEN` cũ: khi migration, tạo booth "Booth mặc định" với hash của mã này và gắn với sự kiện đang
  phát cũ (nếu có), để Agent đang cài vẫn kết nối được mà không sửa gì. Sau đó khoá env thành tuỳ chọn.
- Cấu hình đẩy xuống Agent (`agent_config`, lịch sử một bước) thành **theo booth**.
- `event_ack`/outbox: idempotent theo `event_id` như cũ; sự kiện Agent gửi lên chỉ được áp vào job của
  **booth đó** (một `jobId` của booth khác → bỏ, log warn).

### 5.4 Hàng chờ và máy trạng thái

- **Một `QueueService` cho mỗi booth** đang gắn sự kiện. Mọi trạng thái trong RAM hiện có (announcing, timer,
  `boothFault`, `dispatchHoldUntil`, `busyNakCounts`, `captureCounts`…) vì thế tự tách theo booth, máy trạng
  thái và các bản sửa audit giữ nguyên logic.
- Mỗi instance đọc/ghi store qua `boothId`/`eventId`: `getNextQueuedJob(eventId)`, `booth_state` theo
  `booth_id`, `pending_print` theo job (job đã mang `event_id`).
- `booth_state`: đổi khoá từ `id = 1` sang `booth_id`.
- `queue_job` thêm `event_id` (NOT NULL cho job mới). Job cũ không có `event_id` → không booth nào lấy.
- Một registry (`BoothRuntime`) tạo/huỷ `QueueService` khi booth được gắn/gỡ sự kiện hoặc sự kiện mở/đóng,
  và nối nó với kết nối Agent tương ứng.
- Sự kiện mở mà chưa gắn booth: job vẫn được tạo và chờ; trang khách hiện "đang chờ"; CMS và `/health`
  cảnh báo "sự kiện đang mở nhưng chưa có booth". `BoothRuntime` tạo `QueueService` khi booth được gắn vào
  một sự kiện, huỷ khi gỡ. *(Em chọn.)*
- Gỡ booth hay đóng sự kiện khi booth đang BUSY: giữ phiên đang chạy tới khi xong (hoặc grace), không
  dispatch thêm. *(Em chọn.)*

### 5.5 Màn hình, ảnh, trang khách, thông báo

- TV: `/display?event=<eventId>` (và slides). Không có tham số → trang chọn sự kiện đang mở (không dữ liệu khách).
  Whitelist IP giữ nguyên. Snapshot chỉ chứa dữ liệu của sự kiện đó.
- `event_photo` đã có `event_id`; sweeper ảnh và CMS ảnh lọc theo sự kiện của job, không theo "sự kiện đang phát".
- `/status/:jobId` không đổi (đã theo job).
- Thông báo: không đổi kênh; nội dung có thể dùng tên sự kiện của job.

### 5.6 /health và vận hành

- `/health` báo theo booth: online/offline, lỗi booth, số job bị giữ, cùng các cảnh báo toàn hệ thống hiện có.
- Cảnh báo mới: vé của sự kiện `ets_web` đang check-in nhiều mà không gắn sự kiện CMS nào (để người vận hành
  biết mình quên gắn). *(Em chọn, mức warn, không degraded.)*
- `DEPLOYMENT.md`, `OPS-RUNBOOK.md`, `OPS-RUNBOOK-AGENT.md` cập nhật: chạy migration VIEW, tạo booth, gắn sự kiện.

## 6. Dữ liệu cũ và nâng cấp

- Trước migration: `db:backup` bắt buộc (đã có lệnh).
- Registration cũ: `ets_event_code` rỗng (VIEW cũ không có). Poller không nạp lại được vé cũ, nên không có
  cách gán tự động; giữ nguyên, không job mới.
- Job cũ (`completed/failed/no_photo`): giữ nguyên, `event_id` rỗng; báo cáo vẫn đọc được.
- Job còn mở (`queued/dispatched/in_progress`) lúc migration: đánh `failed`, `stall_reason =
  'pre_multi_event'`, không xoá dòng nào. Runbook: chỉ deploy khi không có sự kiện nào đang chạy; migration
  ghi log số dòng đã đổi. (2026-11-30 hàng chờ đang rỗng sau khi reject 162 job.) *(Em chọn.)*
- Thứ tự triển khai: (1) chủ DB chạy VIEW mới — VIEW mới tương thích ngược (thêm cột), máy chủ cũ vẫn chạy;
  (2) deploy máy chủ mới; (3) tạo/gắn booth và sự kiện trong CMS.
- Máy chủ mới gặp VIEW cũ (thiếu cột) → không khởi động poller, `/health` báo lỗi rõ ràng, không nạp gì.

## 7. Những gì để lại cho người làm

- Cách băm mã booth (scrypt như CMS hay sha256 của mã ngẫu nhiên 32 byte) — chọn cái đã có trong code.
- Tên route/trang CMS, bố cục trang Booth (dùng `ui-ux-pro-max`, theo phong cách CMS hiện có).
- Cách chia nhỏ `localStore.ts` nếu cần khi thêm tham số booth/sự kiện.
- Mã trạng thái HTTP của webhook khi thiếu `event_code` (đề xuất 202 + log ở 5.1).
