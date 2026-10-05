# Phase 18 — Agent Transport & Observability: context

**Nguồn:** `.planning/ROADMAP.md` § Phase 18; audit H5, H6, M1, M5, M11, M12;
`12-VERIFICATION.md` (P12-EVENT-ID-RESTART, P12-EVENT-APPLY-ACK, P12-LOCAL-START-EQUALITY).
**REQ:** AGT-06..12, OBS-04 (8).
**Người dùng không thảo luận phase này** — họ nói "cứ làm các phase khác đi rồi
tổng hợp lại để tôi UAT sau". Mọi D-xx là **quyết định của Claude**. Nếu một
quyết định sai thì đổi nó.

<decisions>

Chỉ mục để gate `check.decision-coverage-plan` đọc được. Nội dung đầy đủ của
từng quyết định nằm ở section cùng tên bên dưới — chỉ mục này không thay thế gì.

- **D-01 — Phase này chia hai nửa** chỉ nửa server làm được bây giờ; nửa Agent xếp cùng chuyến booth với Phase 13. (Hàng AGT-08 của bảng trong D-01 **đã được đính chính**: AGT-08 nằm ở nửa Agent, không phải server — xem `18-05-PLAN.md`.)
- **D-02 — AGT-07 đã xong, chỉ xác minh** commit `37efbab`; không làm lại.
- **D-03 — Sự thật đã đo** dùng thay cho mọi con số trong tài liệu cũ: 111 file/1296 test, 13 bảng, `queued=136`, `pm2 jlist` rỗng, `MIGRATIONS` 20 entry.
- **D-04 — Bẫy môi trường ba phase đã trả giá để tìm ra** `ViewHealthProbe` thiếu guard `DB_USER`, `dotenv` đọc cwd, `typecheck` không phủ `scripts/`/`test/`, hook secret-read, cấm gọi `state.sync`.
- **D-05 — Chuẩn bằng chứng của v1.1 là mutation, không phải đọc** mỗi gate phải qua phá-đỏ-khôi phục-`cmp`; gate quá rộng thì thu hẹp gate, đừng uốn mã.
- **D-06 — Ghi chú riêng từng REQ của nửa server** AGT-09 kẹp theo tuổi event; AGT-10 dùng callback `ws.send`; AGT-11 đẩy allow-list từ server; OBS-04 cần trường "poll thành công gần nhất" riêng; AGT-08 đọc `12-VERIFICATION.md` lấy đúng mô tả gap.
- **D-07 — Ranh giới** không sửa `OPS-RUNBOOK.md` (Phase 19); không chạm `localStore.ts` quá mức (Phase 14); cảnh báo OBS-04 phải đặt trên khối `return` của `/health`.

</decisions>

## D-01 — Phase này CHIA HAI NỬA. Chỉ nửa server làm được bây giờ.

ROADMAP § ràng buộc thứ tự: *"Thay đổi phía Agent (AGT-06, AGT-08, AGT-11,
AGT-12, và PHO-02 nếu kích hoạt) cần build lại installer và cài lại trên từng
máy booth; nửa phía server tương thích ngược và deploy trước."*

Người dùng **chưa truy cập được máy booth** (Phase 13 treo ở checkpoint đó —
`.planning/UAT-PENDING-v1.1.md` § A). Nên phase này plan theo hai nửa, và nửa
Agent xếp cùng chuyến booth với Phase 13 thay vì chặn cả phase.

**Đường chia, đã xác minh từng dòng 2026-10-05:**

| REQ | Mã ở đâu | Nửa nào |
|---|---|---|
| AGT-08 | `mirror-request/src/queue/queueService.ts` | **server** |
| AGT-09 | `mirror-request/src/queue/queueService.ts` | **server** |
| AGT-10 | `mirror-request/src/agent/agentServer.ts:252-253` | **server** |
| AGT-11 | nửa server: đẩy allow-list qua `agent_config`; nửa Agent: bộ lọc | **cả hai** |
| OBS-04 | `mirror-request/src/ingestion/dbPoller.ts` + `healthRoute.ts` | **server** |
| AGT-07 | — | **ĐÃ XONG** `37efbab` |
| AGT-06 | `dslrbooth-agent/src/agent.ts:212` | Agent |
| AGT-12 | `dslrbooth-agent/src/triggers/server.ts:86` | Agent + chặn MEA-06 |

**Phạm vi nửa server: AGT-08, AGT-09, AGT-10, OBS-04, và nửa server của AGT-11.**

## D-02 — AGT-07 đã xong, chỉ XÁC MINH, không làm lại

Commit `37efbab` (2026-10-05). Tôi đưa nó lên sớm vì năm trong bảy plan của
Phase 14 sửa `localStore.ts`, và để diff của phase khác nằm chưa commit ở đó là
rủi ro execute lớn nhất của Phase 14.

Nội dung: `markAgentEventSeen(eventId)` trước đây tiêu thụ event id **trước** khi
gọi `eventHandler`; nếu áp dụng ném lỗi thì id đã bị đánh dấu đã thấy nên lần
replay từ outbox bị coi là trùng và bị bỏ — event mất hẳn trong khi cả hai phía
tưởng đã xong. Bản sửa: kiểm `hasSeenAgentEvent()` trước, áp dụng trong
try/catch, rồi mới mark + gửi `event_ack`.

Tiêu chí 1 của ROADMAP đòi `git status` sạch cho ba file và hai test có mặt
trong suite đã commit. Cả hai điều kiện **đã đúng** — xác minh, đừng sửa lại.

## D-03 — Sự thật đã đo, dùng thay cho mọi con số trong tài liệu cũ

- Test baseline: **111 file / 1296 test xanh**, `tsc --noEmit` rc 0 (2026-10-05).
- DB production: **13 bảng**, `.sqlite` **196608** byte, `-wal` **0**,
  `synchronous = 2` qua kết nối `LocalStore`. `schema_version` **chưa** có trên
  production — nó xuất hiện lần đầu khi service được deploy lại với mã 14-05.
- Baseline hàng chờ: `queued=136 queued_retries=0 total_retries=98`. **Không
  được đổi.** `notification_record`: 11 dòng (5 `delivered`, 6 `failed`).
- `pm2 jlist` là `[]`. Service **phải** DOWN tới QUE-06 (Phase 16).
- `data/backups/` 23 file, khoá bởi D-07 của Phase 13 kèm gate đếm.
- Crontab: dòng 1 là `PATH=/usr/local/bin:/usr/bin:/bin` **load-bearing**
  (`/usr/bin/node` là v25.9.0 còn `better-sqlite3` build cho v24.15.0,
  `NODE_MODULE_VERSION` 141 vs 137) cộng entry `*/15` của OPS-04. Đừng chạm.
- `MIGRATIONS` có **20** entry; một cột mới là **một entry**, không phải một
  nhánh `PRAGMA table_info` mới. `createIndexes()` header giờ ghi "Each of the five".
- Audit §8 headroom đã hiệu chỉnh: **~3.500 lần** (59,1 đăng ký/giây ở FULL với
  ingestion nguyên tử). Con số `8.400` của audit gốc **sai và không được dùng lại**.

## D-04 — Bẫy môi trường ba phase đã trả giá để tìm ra

- **`ViewHealthProbe` không tự tắt khi `DB_USER` rỗng**, khác `DBPoller`
  (`dbPoller.ts:38-41` có guard, `viewHealthProbe.ts:88-97` không). Đây là audit
  **L7**, ở Backlog của ROADMAP. **Không sửa trong phase này** trừ khi plan nêu
  tên nó tường minh. Đặt `DB_HOST=127.0.0.1 DB_PORT=1` cho mọi instance.
- **`dotenv.config()` đọc `.env` của cwd** — chạy instance từ thư mục trống,
  không từ `mirror-request/`.
- **`getConfig()` từ chối giá trị placeholder** — script đo cần `env -i` với giá
  trị dùng một lần.
- **`npm run typecheck` KHÔNG phủ `scripts/` hay `test/`** — `tsconfig.json` chỉ
  include `src/**`. Một gate typecheck một script là xanh nhưng vô nghĩa.
- **Hook secret-read chặn mọi lệnh Bash chứa chuỗi truy cập biến môi trường
  nguyên văn.** Gate nào cần chuỗi đó phải dựng bằng nối chuỗi. Đừng "dọn".
- **`.planning/state.json` do công cụ GSD ghi** và sẽ lại bẩn. Nó từng làm gate
  phạm vi file của 17-04 đỏ vì lý do không liên quan. Báo, đừng revert.
- **Đừng gọi `state.sync`** để đi xem nội dung — đó là verb GHI và nó đã ghi đè
  `current_phase_name` cùng `Total Plans in Phase` bằng giá trị sai.
- `§ Current Position` của `STATE.md` phải có đúng dạng `Current Plan: N` +
  `Total Plans in Phase: M`, và dòng `Phase:` **không** được có hậu tố sau dấu
  ngoặc (tool parse nó thành tên phase).

## D-05 — Chuẩn bằng chứng của v1.1: mutation, không phải đọc

Phase 17 sinh **năm** ca một gate hoặc test *trông như* bằng chứng mà không phải,
mỗi ca do tầng sau tìm ra:

| Ai tìm | Gate/test nói dối ở đâu |
|---|---|
| 17-01 | Test 6 không bắt được predicate claim bị nới — **hai** lượt checker đều duyệt |
| 17-02 | 1/10 mutation **không sạch** — đỏ vì lỗi bind, không vì hành vi |
| 17-03 | Gate tĩnh cho qua probe **không đọc khoá nào** — tên khoá nằm trong dòng log |
| 17-04 | Gate chỉ đỏ khi có **hơn một** `Date.now()` |
| 17-05 | Gate quá rộng khiến **mã bị uốn** cho khớp chữ của nó |

Nên: với mỗi gate hoặc test dùng làm bằng chứng — phá đúng thứ nó canh, xác nhận
đỏ, khôi phục, `cmp`. Một test không thể fail thì không phải bằng chứng.

Và chiều ngược lại cũng là lỗi: nếu một gate quá rộng, **thu hẹp gate**, đừng uốn
mã. Ca 17-05 là ca đó, và tôi đã sửa ở `1b50c99`.

## D-06 — Ghi chú riêng từng REQ của nửa server

- **AGT-09 kẹp theo TUỔI EVENT** (`timestamp` so với `booth_state.updated_at`),
  **không** theo jobId. Lý do: `session_end` của dslrBooth có payload `{}` và
  Agent đóng dấu jobId **cũ** — chính là lý do D-06 của Phase 11 không tin jobId.
  Đây là cùng một bài học với C4′ của Phase 15.
- **AGT-10**: hôm nay `agentServer.ts:252-253` là `ws.send(JSON.stringify(payload))`
  rồi `return true` ngay. Phiên bản tối thiểu là log warn khi `bufferedAmount > 0`;
  phiên bản đầy đủ dùng callback `ws.send(payload, (err) => …)` và coi lỗi như
  `sent === false`. Đường callback đã có từ commit `6e63c5e`.
- **AGT-11 nửa server**: đường đẩy config **đã tồn tại** —
  `agentServer.ts:193` xử lý `config_request`, và service trả lời từ bảng
  `agent_config`. Chỉ cần thêm một field vào allow-list D-16. **Không hardcode
  trong Agent.** Agent cũ không có danh sách này vẫn gửi như hôm nay, nên nửa
  server tương thích ngược — đó là lý do nó deploy trước được.
- **OBS-04**: **đừng** suy sức khoẻ ingestion từ `db_poll_cursor.updated_at` —
  cursor chỉ advance khi có dòng mới, nên "cũ" là trạng thái bình thường ngoài
  giờ sự kiện. Phải là một trường "lần poll thành công gần nhất" **riêng**. Grep
  2026-10-05: `dbPoller.ts` hiện **không có** trường nào như vậy.
  Tiêu chí còn đòi: ngoài giờ sự kiện, cursor đứng yên nhưng poll vẫn thành công
  thì `/health` **không** báo.
- **AGT-08**: gap `P12-LOCAL-START-EQUALITY` là một so sánh dùng `>` nơi cần `>=`
  (một `session_start` cục bộ cùng **millisecond** với lúc nhận lệnh). Đọc
  `12-VERIFICATION.md` để lấy đúng mô tả gap thay vì suy từ tên.

## D-07 — Ranh giới

- `OPS-RUNBOOK.md` **không sửa ở phase này** — DOC-02/DOC-04 thuộc Phase 19.
  §10 hiện đã lệch với mã sau 17-03 (vẫn ghi alert dùng chung khoá).
- Không chạm `localStore.ts` quá mức cần cho AGT-09/OBS-04; Phase 14 vừa viết
  lại `migrate()` ở đó.
- `/health` vừa được 17-04 thêm bốn phép đọc đối chiếu và 17-01 thêm nhánh
  OBS-03 **trên** khối `return` (vì `status` tính từ `warnings.length` bên trong
  khối đó — một push đặt sau sẽ thêm warning mà không bao giờ đổi `status`).
  Cảnh báo mới của OBS-04 phải tôn trọng cùng thứ tự đó.

---
*Viết 2026-10-05. Mọi D-xx là Claude's discretion — người dùng chưa duyệt từng cái.*
