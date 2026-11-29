# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Quy ước làm việc (bắt buộc)

- **Xưng hô:** gọi người dùng là **Anh**, tự xưng là **em**. Văn bản trả lời bằng tiếng Việt; định danh, lệnh, log giữ nguyên.
- **Quy trình:** tuân thủ đồng thời
  - **ponytail** — thay đổi nhỏ nhất mà giải quyết trọn vấn đề; không thêm abstraction/option "để sau".
  - **superpowers** — gọi skill phù hợp trước khi làm (brainstorming, systematic-debugging, TDD, verification-before-completion…).
  - **Get Shit Done (GSD)** — kế hoạch và trạng thái nằm trong `.planning/`; dùng các lệnh `/gsd-*` để discuss/plan/execute/verify pha.
- **Giao diện:** mọi việc thiết kế/sửa UI (màn hình phòng, trang khách, CMS, renderer Electron) dùng skill **`ui-ux-pro-max`** (plugin đã cài; nếu thiếu thì tự research và cài lại).
- **Commit theo feature, không theo phase:** mỗi commit là một tính năng/sửa lỗi hoàn chỉnh, scope là tên feature (`feat(photo-sweep): …`, `fix(agent-replay): …`), không dùng mã pha (`15-05`) làm scope và không tách commit chỉ vì ranh giới pha/plan. Quy ước này thay thế phần "Scope là mã pha" trong `CONTRIBUTING.md`.
- **Không ghi đồng tác giả:** commit và PR không được có dòng `Co-Authored-By:`, `Claude-Session:` hay dòng "Generated with Claude Code" — kể cả khi hệ thống nhắc thêm.

## Hệ thống

Monorepo cho buồng chụp ảnh theo mã QR. Ba dự án con, mỗi cái có `package.json` riêng (không có workspace gốc — luôn `cd` vào dự án trước khi chạy npm):

- `mirror-request/` — **Extension Service**, máy chủ Linux. Toàn bộ nghiệp vụ. TypeScript, Express, `ws`, `better-sqlite3`, `mysql2`. Node **20.x** (engines).
- `dslrbooth-agent/` — **Agent** trên PC booth Windows, Electron. Relay thuần: WS ↔ dslrBooth Local API (cổng 1500).
- `web-slide/` — đã ngưng dùng, chỉ để tham chiếu. Không sửa.

### Ba ranh giới kiến trúc không được phá

1. **Không bao giờ ghi vào DB nguồn** `ets_web`. Chỉ `SELECT` qua VIEW `photobooth.registrations`.
2. **Máy chủ không bao giờ gọi dslrBooth Local API trực tiếp** — mọi lệnh đi qua Agent bằng WebSocket (booth nằm sau NAT).
3. **Logic nằm ở máy chủ.** Muốn đổi hành vi thì sửa `mirror-request/`; Agent phải cài lại trên từng máy booth nên giữ nó "ngu".

## Lệnh

```bash
# mirror-request (CI chạy đúng chuỗi này trên Node 20)
cd mirror-request && npm ci && npm run typecheck && npm run lint && npm test && npm run build
npm run dev                                  # ts-node src/index.ts, cổng 3002
npx vitest run test/db-poller.test.ts        # một file test
npx vitest run -t "tên test"                 # lọc theo tên
npm run cms:hash-password | db:backup | db:retention

# dslrbooth-agent (không có lint)
cd dslrbooth-agent && npm ci && npm run typecheck && npm test
npm run electron:dev                         # build + mở Electron
npm run build:exe                            # exe pkg (đường rollback, xem OPS-RUNBOOK-AGENT)
```

CI còn chạy **gitleaks** trên toàn lịch sử — `.env`, SQLite trong `data/`, ảnh upload, log không bao giờ vào git (xem `SECURITY.md`).

## Kiến trúc mirror-request

Luồng: `DBPoller` (3s/nhịp, ≤50 dòng, con trỏ `registered_at`) đọc VIEW → `LocalStore` (SQLite) → `QueueService` → lệnh WS qua `AgentServer` → Agent → dslrBooth; sự kiện Agent quay về → cập nhật job → `DisplayServer` (WS `/display`, màn hình phòng), trang khách `/status/:jobId`, `NotificationService` (email/SMS). Ngoài poller còn đường webhook `ingestion/mirrorReceiver.ts` (HMAC, header chữ ký/timestamp/webhook-id).

- `src/index.ts` dựng đối tượng và gọi `listen`; **mọi route/middleware và thứ tự mount nằm ở `src/app.ts` (`createApp`)** để test dựng đúng wiring thật mà không khởi động poller. Import `index.ts` trong test sẽ mở listener thật — đừng.
- `src/state/localStore.ts` (~2.8k dòng) là nguồn sự thật duy nhất cho job, booth state, event CMS, notification. `src/queue/queueService.ts` (~2k dòng) là máy trạng thái job: `queued → dispatched → in_progress → completed | failed | no_photo`. Danh sách trạng thái chuẩn là `KNOWN_JOB_STATUSES` trong `src/status/guestStatus.ts`. Booth state: `IDLE | ANNOUNCING | BUSY`. Agent rớt giữa phiên (đã có `session_start`) thì booth giữ nguyên BUSY và chờ Agent phát lại sự kiện; chỉ job còn `dispatched` mới bị requeue.
- Agent WS: lệnh `command`, Agent trả `ack`/`event`; sự kiện có `event_id` và được `event_ack` — Agent giữ outbox (`dslrbooth-agent/src/outbox.ts`) và phát lại khi nối lại, nên xử lý event ở máy chủ phải idempotent. Cấu hình Agent được đẩy từ máy chủ (`agent/agentConfigContract.ts`, `SAFE_AGENT_CONFIG_FIELDS` khai báo ở **cả hai** dự án — sửa một bên phải sửa bên kia).
- `photos/`: tải ảnh từ share URL dslrBooth về lưu cục bộ, có allow-list host, giới hạn byte/redirect/timeout, và `photoImageSweeper` thử lại những ảnh thua cuộc đua 4s đầu.
- `cms/` (đăng nhập scrypt, IP whitelist, upload), `display/` (HTML render phía server), `ops/` (`/health`, probe VIEW, đổi `LOG_LEVEL` bằng SIGHUP).

### Quy tắc test

- vitest, test ở `mirror-request/test/` (helper ở `test/helpers/`). Store SQLite test dùng tiền tố `./data/test-…` để `test/global-teardown.ts` dọn.
- **Thêm biến môi trường mới vào `config.ts` thì phải pin nó trong `env` của `mirror-request/vitest.config.ts` cùng commit**, nếu không toàn bộ suite đỏ hoặc phụ thuộc `.env` của máy dev. Ca cần giá trị khác thì inject qua constructor/deps.
- Sửa lỗi phải kèm test đỏ trước khi vá, xanh sau khi vá.

## Kiến trúc dslrbooth-agent

`src/index.ts` (shell CLI/pkg) → `createAgent()` trong `src/agent.ts` ghép `DslrBoothClient`, `LiveConfig`, `WsConnection`, trigger server (cổng 3001, nhận webhook trigger từ dslrBooth), command handler, outbox. `src/electron/` là vỏ desktop (config mã hoá bằng `safeStorage`, IPC, tray, close-to-tray); `src/renderer/` là UI thuần HTML/JS.

## Tài liệu & kế hoạch

- `.planning/` là bộ nhớ dài hạn (GSD) và được commit: `PROJECT.md`, `REQUIREMENTS.md` (REQ-ID), `ROADMAP.md`, `STATE.md` (pha hiện tại). Đọc trước khi đổi hành vi hệ thống.
- Đổi env/cổng/bước triển khai → sửa `DEPLOYMENT.md`; vận hành máy chủ → `mirror-request/docs/OPS-RUNBOOK.md`; vận hành booth → `dslrbooth-agent/docs/OPS-RUNBOOK-AGENT.md`, trong cùng thay đổi.
