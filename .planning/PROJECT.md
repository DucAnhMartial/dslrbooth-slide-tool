_id: project-ext
name: Extension Service
short: extension-service
tagline: Bộ não trung tâm — kết nối Agent ↔ Mirror Request cho photobooth QR

## What This Is

Extension Service là thành phần "bộ não" trung tâm của hệ thống photobooth kích hoạt qua QR code. Là một service độc lập chạy trên server/cloud, quản lý toàn bộ logic nghiệp vụ: nhận đăng ký từ mirror request hoặc DB polling, duy trì queue khách chờ, điều phối trạng thái IDLE/BUSY của booth, gửi lệnh chụp xuống Agent qua WebSocket, nhận event từ dslrBooth, và gửi ảnh kết quả cho khách qua webhook.

## Core Value

Đảm bảo mỗi khách đăng ký đều được phục vụ đúng thứ tự, không bỏ lỡ đăng ký nào, và nhận được ảnh kết quả tự động — tất cả tự động hóa hoàn toàn, không can thiệp thủ công.

## Scope

### MVP (1 booth)
- Nhận đăng ký real-time qua mirror (POST /on-register) + DB polling dự phòng
- Queue FIFO toàn cục — đúng thứ tự đăng ký
- State machine IDLE/BUSY với timeout an toàn
- Gửi lệnh start_session xuống Agent qua WebSocket (xác thực token)
- Nhận ack + event từ Agent, đồng bộ trạng thái booth
- Nhận file_upload → gửi ảnh cho khách qua webhook (email/SMS)
- GET /status/:jobId — vị trí trong queue cho khách
- WS /display — feed realtime cho màn hình booth (tên khách + trạng thái Agent)
- Idempotency — không xử lý trùng
- Local state store (SQLite) — persist qua restart

### Out of Scope
- Không ghi INSERT/UPDATE/DELETE vào DB thật (chỉ SELECT read-only)
- Không multi-booth — chỉ 1 booth
- Queue phân tán — in-memory là đủ

## Stack
- Runtime: Node.js 20 LTS
- Language: TypeScript
- Packages: express, ws, better-sqlite3, winston, dotenv, pg (read-only)
- Deployment: PM2 / Docker

## Related Projects
- `mirror-request/` — extension service source + planning chi tiết
- `dslrbooth-agent/` — relay Agent trên máy booth (dumb relay, xử lý WS inbound/outbound)

## Current Milestone: v1.1 Production Hardening & Audit Closure

**Goal:** Đóng toàn bộ phát hiện của audit kiến trúc 2026-10-02 và các gate còn treo của v1.0, để hệ thống đủ điều kiện chạy một sự kiện thật — **không** thay đổi kiến trúc nền tảng.

**Target features:**
- Vận hành: service tự khởi động lại, backup tự động, quyền file kín, quan sát được khi ingestion/upload chết
- Độ bền dữ liệu: commit có fsync, ingestion nguyên tử, bytes ảnh có bản sao local
- Toàn vẹn ảnh khách: gán upload theo composite thay vì jobId Agent đóng dấu
- An toàn hàng chờ: TTL cho job cũ, phạm vi sự kiện cho ingestion, cửa huỷ hàng chờ cho operator
- Đối chiếu: không còn job `completed` nào mà không ai kiểm chứng khách đã nhận ảnh
- Đóng gate v1.0: 3 gap của Phase 12 và 5 kịch bản booth thật của Phase 11

**Nguồn:** `.planning/AUDIT-2026-10-02-architecture.md` và `.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md`

## Requirements

### Validated

<!-- Shipped và đã xác nhận có giá trị. Suy ra từ v1.0 (Phase 1-12). -->

- ✓ Nạp đăng ký qua VIEW `photobooth.registrations` (SELECT-only) — Phase 6
- ✓ Queue FIFO toàn cục, giữ chỗ khi requeue — Phase 2
- ✓ Link Agent qua WS có token, heartbeat watchdog, outbox replay — Phase 3, 12
- ✓ Mô hình attempt + ba cửa duyệt (`printing`/`grace`/`operator`) — Phase 11
- ✓ Màn hình phòng + trang tra cứu khách + CMS sự kiện — Phase 5, 8, 9
- ✓ Agent desktop app trên máy booth — Phase 10
- ✓ Idempotency bằng predicate SQL, không bằng cờ ở tầng ứng dụng — xuyên các phase

### Active

<!-- Phạm vi v1.1. Chi tiết và REQ-ID ở REQUIREMENTS.md. -->

- [ ] Phase 13 — Operator Gate: đo booth thật + pin phiên bản + khởi động lại tự động + quyền file
- [ ] Phase 14 — Durability & Integrity
- [ ] Phase 15 — Photo Pipeline Integrity
- [ ] Phase 16 — Queue Safety & Scope
- [ ] Phase 17 — Delivery Reliability
- [ ] Phase 18 — Agent Transport & Observability
- [ ] Phase 19 — Docs, Runbook & Cleanup
- [ ] Phase 20 — Live-Booth Validation Gate

### Out of Scope

<!-- Ranh giới tường minh, kèm lý do để không bị thêm lại. -->

- **Redesign kiến trúc nền tảng** — audit §8 chứng minh kiến trúc một-writer còn phù hợp: điểm nghẽn là máy ảnh (~60 khách/giờ), phần mềm đo được 59,1 đăng ký/giây ở `synchronous=FULL` với ingestion nguyên tử (đo 2026-10-05; audit gốc ghi 141-152 ở NORMAL, không tái hiện được), thừa ~3.500 lần. Toàn bộ Critical và High đều sửa được mà không đổi kiến trúc.
- **Multi-booth dùng chung một hàng chờ** — ngưỡng duy nhất phá kiến trúc hiện tại. Target Architecture đã viết sẵn ở audit §8.9; chỉ thực hiện khi có yêu cầu thật.
- **High Availability active-active** — một sự kiện kéo dài vài giờ và luôn có người vận hành tại chỗ; RTO ~2 phút với 0 mất mát là đủ. Làm HA phải externalize state + timer + link Agent cùng lúc, tức phá mô hình một-writer đang làm hệ thống này đúng.
- **SQLite → Postgres** — 180 KB hôm nay, +20 MB/năm. Chỉ cần khi vượt ngưỡng multi-booth/HA.
- **Xoá mã Phase 11 (retake)** — quyết định tắt nút Retake là quyết định thương mại chưa chốt; mã đã có 1041 test và sẽ cần lại nếu câu trả lời là "giữ".
- **Chuyển rời fotoshare.co ngay** — vendor đã gọi nó là "legacy" (v8.1.10), nhưng v1.1 chỉ giảm phụ thuộc bằng cách lưu bản sao bytes local, không đổi nhà cung cấp.

## Key Decisions

<!-- Quyết định ràng buộc công việc tương lai. -->

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Giữ kiến trúc một process / một SQLite / một booth | Điểm nghẽn là máy ảnh, không phải kiến trúc — thừa ~3.500 lần năng lực (đo 2026-10-05 sau 14-06; xấu nhất đã đo ~1.050 lần ở hình dạng cũ lúc đĩa bị tranh). Mọi Critical/High sửa được mà không đổi kiến trúc (audit §8) | ✓ Good |
| Ngưỡng redesign = booth thứ hai **chung một hàng chờ** | `agentConn` là field đơn và kết nối mới *đẩy* kết nối cũ; `booth_state CHECK(id=1)`; timer là scalar trong RAM. Hai booth hai sự kiện độc lập thì chạy hai stack — miễn phí hôm nay | — Pending |
| Mọi SQL nằm trong một class `LocalStore` | Thuộc tính làm việc đổi DB sau này khả thi: một file phải viết lại, không phải một codebase phải truy | ✓ Good |
| Idempotency sống trong predicate SQL, không trong `if` | Một lần refactor có thể xoá một `if`; không xoá được một `WHERE` mà query vẫn chạy | ✓ Good |
| Gán upload ảnh theo `compositeStem(param1)`, không theo jobId Agent đóng dấu | Agent đóng dấu `activeJobId` tại thời điểm event và không bao giờ xoá; upload fotoshare về muộn (hàng đợi bền của dslrBooth) nên bị gán cho khách kế tiếp | — Pending |
| Mô hình attempt (Phase 11) phụ thuộc hành vi retake **không được vendor tài liệu hoá** | Retake không có trong 10 trigger lẫn 7 endpoint API; vendor đã đổi hành vi retake ở v8.1.26, v8.1.28, v8.3.1. Phải pin phiên bản và có assertion runtime | ⚠️ Revisit. **Đính chính 2026-10-12 (v8.1.26):** vế gán thay đổi hành vi retake cho v8.1.26 là sai về phiên bản. Trên trang release notes của hãng, câu về nút Cancel ("cancel button now appears during photo review") nằm ở **v8.2.0** (2026-06-09), không nằm ở v8.1.26; các mốc retake đọc lại được là **v8.2.0, v8.1.28, v8.3.1**, và thay đổi `/api/cancel` thuộc **v8.3.0**. Nguồn: `REFERENCE-dslrbooth-lumabooth-2026-10-02.md` §7.4 mục 1. |
| Tắt auto-print là tiền đề bắt buộc; tắt Retake là lựa chọn mở | Auto-print bật thì `printing` không phân biệt được tấm lấy/tấm bỏ. Tắt Retake sẽ xoá cả hệ thống con nhưng là quyết định thương mại | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-10-02 after starting milestone v1.1 (audit kiến trúc 2026-10-02)*
