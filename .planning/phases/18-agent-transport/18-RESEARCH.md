# Phase 18: Agent Transport & Observability - Research

**Researched:** 2026-10-05
**Domain:** truyền tải Agent → server (WebSocket, outbox, replay), state machine của booth, quan sát `/health` (Node 24 / TypeScript / `ws` 8 / `better-sqlite3` / Express)
**Confidence:** HIGH cho mọi khẳng định về mã (đều đọc nguồn trong phiên này); MEDIUM cho các hằng số (`X`, dung sai lệch đồng hồ) vì chưa có số đo nào

<user_constraints>
## User Constraints (from CONTEXT.md)

`18-CONTEXT.md` **không có** mục `## Decisions` / `## Claude's Discretion` / `## Deferred Ideas` theo khuôn thường. Dòng 6-8 của nó ghi: *"Người dùng không thảo luận phase này — họ nói 'cứ làm các phase khác đi rồi tổng hợp lại để tôi UAT sau'. Mọi D-xx là quyết định của Claude. Nếu một quyết định sai thì đổi nó."* Vì vậy: **D-01..D-07 dưới đây vừa là "Locked" (planner phải theo) vừa là discretion của Claude (được đổi nếu chứng minh được là sai)**. Mục "Phát hiện làm đổi kế hoạch" ngay sau Summary nêu **hai** chỗ D-01/D-06 đã bị chứng minh là sai hoặc thiếu — đó là các chỗ planner được phép (và nên) đổi.

### Locked Decisions (chép nguyên văn từ CONTEXT.md)

**D-01 — Phase này CHIA HAI NỬA. Chỉ nửa server làm được bây giờ.**

ROADMAP § ràng buộc thứ tự: *"Thay đổi phía Agent (AGT-06, AGT-08, AGT-11, AGT-12, và PHO-02 nếu kích hoạt) cần build lại installer và cài lại trên từng máy booth; nửa phía server tương thích ngược và deploy trước."*

Người dùng **chưa truy cập được máy booth** (Phase 13 treo ở checkpoint đó — `.planning/UAT-PENDING-v1.1.md` § A). Nên phase này plan theo hai nửa, và nửa Agent xếp cùng chuyến booth với Phase 13 thay vì chặn cả phase.

Đường chia, đã xác minh từng dòng 2026-10-05:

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

Phạm vi nửa server: AGT-08, AGT-09, AGT-10, OBS-04, và nửa server của AGT-11.

> **ĐÃ BỊ BÁC (xem "Phát hiện 1"):** dòng AGT-08 của bảng trên sai. Mã của AGT-08 nằm hoàn toàn ở `dslrbooth-agent/src/commands.ts:84` và `dslrbooth-agent/src/agent.ts:204`; `queueService.ts` không có phép so sánh nào tương ứng.

**D-02 — AGT-07 đã xong, chỉ XÁC MINH, không làm lại.** Commit `37efbab` (2026-10-05). Nội dung: `markAgentEventSeen(eventId)` trước đây tiêu thụ event id **trước** khi gọi `eventHandler`; nếu áp dụng ném lỗi thì id đã bị đánh dấu đã thấy nên lần replay từ outbox bị coi là trùng và bị bỏ. Bản sửa: kiểm `hasSeenAgentEvent()` trước, áp dụng trong try/catch, rồi mới mark + gửi `event_ack`. Tiêu chí 1 của ROADMAP đòi `git status` sạch cho ba file và hai test có mặt trong suite đã commit. Cả hai điều kiện **đã đúng** — xác minh, đừng sửa lại.

**D-03 — Sự thật đã đo, dùng thay cho mọi con số trong tài liệu cũ.** Test baseline **111 file / 1296 test xanh**, `tsc --noEmit` rc 0 (2026-10-05). DB production **13 bảng**, `.sqlite` **196608** byte, `-wal` **0**, `synchronous = 2` qua kết nối `LocalStore`; `schema_version` **chưa** có trên production. Baseline hàng chờ `queued=136 queued_retries=0 total_retries=98` — **không được đổi**; `notification_record` 11 dòng (5 `delivered`, 6 `failed`). `pm2 jlist` là `[]`; service **phải** DOWN tới QUE-06 (Phase 16). `data/backups/` 23 file. Crontab dòng 1 `PATH=/usr/local/bin:/usr/bin:/bin` **load-bearing** (`/usr/bin/node` v25.9.0 vs `better-sqlite3` build cho v24.15.0). `MIGRATIONS` có **20** entry; một cột mới là **một entry**. Audit §8 headroom hiệu chỉnh ~3.500 lần; `8.400` của audit gốc **sai và không được dùng lại**.

**D-04 — Bẫy môi trường ba phase đã trả giá để tìm ra.** `ViewHealthProbe` không tự tắt khi `DB_USER` rỗng (audit L7, Backlog, **không sửa** ở phase này); đặt `DB_HOST=127.0.0.1 DB_PORT=1` cho mọi instance. `dotenv.config()` đọc `.env` của cwd — chạy instance từ thư mục trống. `getConfig()` từ chối giá trị placeholder — script đo cần `env -i` với giá trị dùng một lần. `npm run typecheck` KHÔNG phủ `scripts/` hay `test/`. Hook secret-read chặn mọi lệnh Bash chứa chuỗi truy cập biến môi trường nguyên văn — dựng bằng nối chuỗi, đừng "dọn". `.planning/state.json` do công cụ GSD ghi, sẽ lại bẩn — báo, đừng revert. Đừng gọi `state.sync` (verb GHI, từng ghi đè `current_phase_name`). `§ Current Position` của `STATE.md` phải đúng dạng `Current Plan: N` + `Total Plans in Phase: M`, dòng `Phase:` không có hậu tố sau dấu ngoặc.

**D-05 — Chuẩn bằng chứng của v1.1: mutation, không phải đọc.** Phase 17 sinh **năm** ca gate/test *trông như* bằng chứng mà không phải (17-01: Test 6 không bắt predicate claim bị nới, hai lượt checker đều duyệt; 17-02: 1/10 mutation đỏ vì lỗi bind chứ không vì hành vi; 17-03: gate tĩnh cho qua probe không đọc khoá nào; 17-04: gate chỉ đỏ khi có hơn một `Date.now()`; 17-05: gate quá rộng khiến mã bị uốn cho khớp chữ của nó). Nên: với mỗi gate/test dùng làm bằng chứng — **phá đúng thứ nó canh, xác nhận đỏ, khôi phục, `cmp`**. Một test không thể fail thì không phải bằng chứng. Chiều ngược lại cũng là lỗi: gate quá rộng thì **thu hẹp gate**, đừng uốn mã.

**D-06 — Ghi chú riêng từng REQ của nửa server.** AGT-09 kẹp theo TUỔI EVENT (`timestamp` vs `booth_state.updated_at`), không theo jobId (`session_end` của dslrBooth có payload `{}`, Agent đóng dấu jobId cũ). AGT-10: hôm nay `agentServer.ts:252-253` là `ws.send(JSON.stringify(payload))` rồi `return true` ngay; phiên bản tối thiểu là log warn khi `bufferedAmount > 0`, đầy đủ dùng callback `ws.send(payload, (err) => …)` và coi lỗi như `sent === false`; đường callback đã có từ `6e63c5e`. AGT-11 nửa server: đường đẩy config **đã tồn tại** (`agentServer.ts:193` xử lý `config_request`, service trả lời từ `agent_config`); chỉ cần thêm một field vào allow-list D-16; không hardcode trong Agent; Agent cũ vẫn gửi như hôm nay. OBS-04: đừng suy sức khoẻ ingestion từ `db_poll_cursor.updated_at`; phải là trường "lần poll thành công gần nhất" riêng; ngoài giờ sự kiện, cursor đứng yên nhưng poll vẫn thành công thì `/health` **không** báo. AGT-08: gap `P12-LOCAL-START-EQUALITY` là một so sánh `>` nơi cần `>=`; đọc `12-VERIFICATION.md` để lấy đúng mô tả gap.

**D-07 — Ranh giới.** `OPS-RUNBOOK.md` **không sửa ở phase này** (DOC-02/DOC-04 thuộc Phase 19; §10 đã lệch sau 17-03). Không chạm `localStore.ts` quá mức cần cho AGT-09/OBS-04 (Phase 14 vừa viết lại `migrate()`). `/health` được 17-04 thêm bốn phép đọc đối chiếu và 17-01 thêm nhánh OBS-03 **trên** khối `return` (vì `status` tính từ `warnings.length` bên trong khối đó — một push đặt sau sẽ thêm warning mà không bao giờ đổi `status`); cảnh báo mới của OBS-04 phải tôn trọng cùng thứ tự đó.

### Claude's Discretion
Toàn bộ D-01..D-07 (xem trên). Ngoài ra các hằng số mà tài liệu để mở: giá trị `X` của OBS-04 ("quá X lần `DB_POLL_INTERVAL_MS`"), dung sai lệch đồng hồ của AGT-09, tên field của danh sách trigger, và việc AGT-10 làm bản tối thiểu hay bản đầy đủ.

### Deferred Ideas (OUT OF SCOPE)
CONTEXT.md không có mục này. Từ D-04/D-07 và ROADMAP: audit **L7** (`ViewHealthProbe` thiếu guard `DB_USER` rỗng, Backlog — chỉ làm nếu plan nêu tên tường minh); mọi sửa `OPS-RUNBOOK.md` (Phase 19); mọi thay đổi `migrate()` trong `localStore.ts`; audit M13 (logger của Agent không mask) không thuộc 8 REQ của phase.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Mô tả (từ REQUIREMENTS.md) | Nửa | Research hỗ trợ |
|----|------------|-----|------------------|
| AGT-06 | `event_id` của Agent duy nhất qua các lần restart (H5, `P12-EVENT-ID-RESTART`) | Agent | `crypto.randomUUID()`; test hai lifetime đồng hồ cố định; cạm bẫy `Date.now()` bị gọi **hai** lần |
| AGT-07 | Event chỉ được `event_ack` sau khi áp dụng thành công (`P12-EVENT-APPLY-ACK`) | — (đã xong `37efbab`) | Giao thức xác minh rẻ, không phá huỷ; **đã chạy mutation trong phiên này**, đỏ vì hành vi, `cmp` sạch |
| AGT-08 | `session_start` cục bộ cùng ms với lúc nhận lệnh vẫn huỷ vòng retry readiness (`P12-LOCAL-START-EQUALITY`) | **Agent** (sửa D-01) | Bộ đếm thế hệ thay vì `>=`; bẫy test treo vì `sleep` giả không tiến đồng hồ |
| AGT-09 | Event replay cũ hơn `booth_state.updated_at` không tác động khách đang chụp (M1) | server | Kẹp **chỉ `session_end`**, theo tuổi event, qua `getBoothStateDetailed()`; lệch đồng hồ Agent-server chưa đo |
| AGT-10 | `sendCommand()` báo thất bại khi socket không thực sự nhận lệnh (M5) | server | Callback của `ws` luôn **bất đồng bộ** (đã đo) nên cần đường báo-muộn, không phải `boolean` đồng bộ |
| AGT-11 | Agent chỉ gửi loại trigger server xử lý; danh sách do server đẩy xuống (M11) | cả hai | Field thứ 5 vào allow-list D-16 kéo theo cả Agent (`liveConfig.ts`) và 6+ test pin "bốn field" |
| AGT-12 | Trigger server của Agent chỉ nghe loopback, hoặc tách hai cổng (M12) | Agent + chờ MEA-06 | Hai nhánh được nghiên cứu, không chọn; "giữ allow-list" không tồn tại ở Agent |
| OBS-04 | `/health` biết lần poll DB thành công gần nhất và cảnh báo khi ingestion chết (H6) | server | Trường riêng trong `DBPoller`, đóng dấu cả khi 0 dòng; `.catch` của `start()` là mã chết |
</phase_requirements>

## Summary

Phase này vá bảy chỗ của đường Agent → server và một chỗ im lặng của `/health`. Toàn bộ **tám** REQ đều không cần gói ngoài, không cần migration, không cần cột mới (AGT-09 đọc `booth_state.updated_at` đã có; OBS-04 giữ trạng thái trong RAM của `DBPoller`). Chuẩn bằng chứng của v1.1 (D-05) quyết định hình dạng của phần lớn nghiên cứu: với mỗi REQ, mục *Validation Architecture* ghi rõ **phá cái gì, thấy đỏ ở đâu, khôi phục thế nào**.

Phiên này đã xác minh trực tiếp ba điều mà tài liệu cũ chỉ khẳng định: (1) AGT-07 thật sự đã đóng — `git status` sạch, hai test có mặt, và khi **đảo lại thứ tự cũ** (mark + ack trước handler) cả hai test đều đỏ vì hành vi (`unexpected message: {"type":"event_ack","event_id":"evt-retry"}` và `expected "spy" to be called once, but got 0 times`), `cmp` với `HEAD` sạch; (2) callback của `ws.send` **không bao giờ** chạy đồng bộ — kể cả khi lỗi — nên `sendCommand(): boolean` đồng bộ không thể mang kết quả của nó; (3) `bufferedAmount` ngay sau một lần gửi bình thường là `0`, nên bản "tối thiểu" của AGT-10 (warn khi `bufferedAmount > 0`) gần như không bao giờ nổ.

**Primary recommendation:** Làm nửa server theo bốn plan độc lập về file — OBS-04 (`dbPoller.ts`/`healthRoute.ts`/`app.ts`/`index.ts`), AGT-11-server (`agentConfigContract.ts`/`cmsAgentRoutes.ts` **kèm** hằng số allow-list của Agent), AGT-09 rồi AGT-10 (cùng chạm `agentServer.ts`+`queueService.ts` nên xếp tuần tự). **Chuyển AGT-08 sang nửa Agent** và dùng bộ đếm thế hệ của `12-04` Task 3 chứ không dùng `>=`. Mọi gate phải qua giao thức phá-đỏ-khôi phục-`cmp`.

## Phát hiện làm đổi kế hoạch (đọc trước khi plan)

Sáu điều dưới đây mâu thuẫn hoặc làm rõ CONTEXT.md/ROADMAP. Mỗi điều có bằng chứng; planner cần phản ánh vào plan hoặc nêu lý do bác.

### Phát hiện 1 — AGT-08 KHÔNG phải nửa server

D-01 xếp AGT-08 vào `queueService.ts`/server. Sai. [VERIFIED: `grep -n "localStartAt\|arrivedAt\|lastLocalSessionStartAt"` trên cả hai `src/`; chỉ có kết quả trong `dslrbooth-agent`]:

```
dslrbooth-agent/src/agent.ts:110:  let lastLocalSessionStartAt: number | null = null
dslrbooth-agent/src/agent.ts:204:          if (eventType === 'session_start') lastLocalSessionStartAt = lastEventAt
dslrbooth-agent/src/commands.ts:78:    const arrivedAt = (deps.now ?? Date.now)()
dslrbooth-agent/src/commands.ts:84:      if (localStartAt !== null && localStartAt > arrivedAt) {
```

`mirror-request/src/queue/queueService.ts` không có biến hay phép so sánh nào như vậy. **Nửa server thật sự = AGT-09, AGT-10, OBS-04 và nửa server của AGT-11.** AGT-08 đi cùng AGT-06/AGT-12 trong chuyến booth. `12-VERIFICATION.md` (dòng 58-60, 105-107) cũng nói gap nằm ở `dslrbooth-agent/src/commands.ts`.

### Phát hiện 2 — AGT-11 nửa server không thể commit một mình với suite xanh

D-06 nói "chỉ cần thêm một field vào allow-list D-16" và D-01 coi nửa server là độc lập với Agent. Nhưng allow-list được **ghim chéo repo**: [VERIFIED: `mirror-request/test/agent-config-message.test.ts:311`]

```
    expect([...AGENT_SAFE_FIELDS].sort()).toEqual([...SAFE_AGENT_CONFIG_FIELDS].sort());
```

(`AGENT_SAFE_FIELDS` import từ `../../dslrbooth-agent/src/liveConfig`). Thêm field vào `agentConfigContract.ts` mà không thêm vào `dslrbooth-agent/src/liveConfig.ts:13-18` thì test này **đỏ**. Thêm field thứ năm còn làm đỏ các assertion "đúng bốn": `agent-config-message.test.ts:299` (`toHaveLength(4)`), `dslrbooth-agent/test/config-reload.test.ts:311` (`toHaveLength(4)`) và `config-reload.test.ts:123` (`live.snapshot()` `toEqual` bốn khoá), cùng `LiveConfig.assign()` có `switch` không `default` (thêm thành viên mới vào `SafeAgentConfigField` làm hàm thiếu `return` — lỗi typecheck của Agent).

→ Plan AGT-11-server phải **gồm một thay đổi nhỏ ở repo Agent** (hằng số + một nhánh `assign` + test), dù *deploy* Agent vẫn chờ chuyến booth. Hoặc planner chọn kênh khác không đụng allow-list (một khoá top-level riêng trong message `config`) — nhưng đó là bác D-06 và cần nêu lý do. Khuyến nghị: theo D-06, chấp nhận thay đổi hằng số phía Agent.

### Phát hiện 3 — AGT-08: dùng bộ đếm thế hệ, không dùng `>=`

`>=` không phân biệt được "cùng ms **trước** lúc nhận lệnh" với "cùng ms **sau**" — nó đổi một lỗ lọt (false negative) lấy một lỗ chặn nhầm (false positive). `12-VERIFICATION.md:105-107` chính nó khuyến nghị: *"Replace timestamp ordering with an explicit local-session generation/counter"*. Còn một lỗ nữa mà `>=` không đóng: `arrivedAt` được lấy **sau** `await deps.closeDisplay()` (`commands.ts:66` rồi `:78`), nên một `session_start` cục bộ xảy ra **trong lúc đóng cửa sổ display** có `localStartAt < arrivedAt` và bị bỏ qua. `12-04-PLAN.md` Task 3 đã thiết kế đúng: chụp thế hệ **ngay khi vào nhánh `start_session`, trước `closeDisplay()`**. Dùng lại nó.

### Phát hiện 4 — AGT-09 chỉ được kẹp `session_end`, và có rủi ro lệch đồng hồ chưa đo

ROADMAP viết "một event replay cũ hơn `booth_state.updated_at`". **Không** được hiểu là mọi loại event:
- Kẹp `file_upload`/`printing`/`processing_start` theo `updated_at` sẽ **giết đường ảnh về muộn hợp lệ** (Phase 12 SC2: "Late print after `no_photo` promotes the job to completed"): ảnh của khách A về sau khi booth đã sang khách B có `timestamp < updated_at` một cách hợp lệ.
- Kẹp `session_start` thì nếu đồng hồ booth chậm hơn server, **mọi** `session_start` đầu tiên bị bỏ → attempt không bao giờ mở → phiên hỏng hàng loạt.
- `session_end` là loại duy nhất mà một lần bỏ nhầm do lệch đồng hồ suy giảm êm (job rơi về cửa `printing` hoặc busy-timer) thay vì sập.

`timestamp` là đồng hồ **Agent** (`Date.now()` trên máy booth), `updated_at` là đồng hồ **server** (`new Date().toISOString()`); không có số đo lệch đồng hồ nào trong repo (Open Question 3). Chi tiết ở mục AGT-09.

### Phát hiện 5 — AGT-10: callback của `ws` luôn bất đồng bộ

Đã đo trong phiên (probe với `ws` 8.21.1 thật): callback chạy `sync=false` cả khi lỗi; sau `socket.destroy()` thì `readyState` vẫn là `1` (OPEN) lúc gọi `send`, callback nhận `ERR_STREAM_DESTROYED` ở tick sau. `dispatchJob()` đồng bộ nên `sent` không thể dựa vào callback. Cần đường **báo lỗi muộn** (xem mục AGT-10). Và `bufferedAmount` ngay sau gửi bình thường = `0`, nên "warn khi `bufferedAmount > 0`" chỉ là trang trí. Cả hai phiên bản đều **không** đóng được ca TCP half-open (kernel nhận byte vào buffer, không có callback lỗi) — trần thiệt hại vẫn là heartbeat watchdog 30 giây như audit M5 đã nói.

### Phát hiện 6 — AGT-12: "`/display` giữ allow-list" không tồn tại ở Agent

Tiêu chí 4 viết "trigger chỉ loopback, `/display` giữ allow-list". [VERIFIED: `grep -rni "whitelist\|allowlist\|remoteAddress\|req.ip" dslrbooth-agent/src`] chỉ trả về hai dòng *comment* trong `liveConfig.ts`; Agent không có allow-list IP nào. Allow-list `DISPLAY_IP_WHITELIST` là của **service** (`/display-screen`). Nhánh "tách cổng" vì vậy là code mới (cổng mới + cấu hình + launcher + firewall), không phải "giữ".

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Sinh `event_id` bền (AGT-06) | Agent (producer) | — | Danh tính do bên tạo event cấp; server chỉ dedup theo khoá nhận được |
| Ack sau áp dụng (AGT-07) | API/Backend (`AgentServer`) | Database (`agent_event_replay`) | Đã đóng; ranh giới "áp dụng → mark → ack" nằm ở server |
| Huỷ retry readiness khi có khách cục bộ (AGT-08) | Agent (`commands.ts`) | — | Chỉ Agent thấy trigger cục bộ và vòng retry; server không có thông tin này |
| Bỏ `session_end` replay cũ (AGT-09) | API/Backend (`QueueService`) | Database (`booth_state`) | "Booth thuộc ai" là sự thật của server (D-06); Agent là relay ngu |
| Báo lỗi gửi lệnh (AGT-10) | API/Backend (`AgentServer` → `QueueService`) | — | `dispatchJob()` quyết định requeue; transport chỉ báo |
| Quyết định loại trigger nào đáng gửi (AGT-11) | API/Backend (nguồn danh sách) | Agent (áp dụng bộ lọc) | Danh sách là kiến thức của server (nó biết nhánh nào có handler); Agent chỉ thực thi một `Set` — CLAUDE.md: "All business logic lives HERE. Agent is a dumb relay only." |
| Giới hạn ai gọi trigger (AGT-12) | Agent (HTTP listener) | OS firewall (không do phase quản) | Cổng nghe nằm ở tiến trình Agent |
| Sức khoẻ ingestion (OBS-04) | API/Backend (`DBPoller` giữ trạng thái, `/health` báo) | — | Trạng thái poll chỉ poller biết; `/health` chỉ đọc |

## Standard Stack

Không thêm gói nào. Mọi thứ dưới đây đã có trong repo.

### Core
| Library | Version | Purpose | Ghi chú |
|---------|---------|---------|---------|
| `ws` | 8.21.1 [VERIFIED: `node -e "require('ws/package.json').version"` trong `mirror-request`] | WebSocket Agent link | `package.json` khai `^8.18.0`; `send(data, cb)` đã đọc ở `lib/websocket.js:455-485` |
| `vitest` | 2.1.9 [VERIFIED: `node_modules/vitest/package.json`] | Test runner cả hai repo | Không có typecheck cho `test/` |
| Node `crypto.randomUUID()` | built-in, Node v24.15.0 trên host [VERIFIED: `node --version` trong `dslrbooth-agent`] | AGT-06 | Agent build `pkg` target `node18-win-x64` [VERIFIED: `dslrbooth-agent/package.json` script `build:exe`] — `randomUUID` có từ Node 14.17 [ASSUMED] |
| `better-sqlite3` | `^11.0.0` (đã dùng) | `LocalStore` | AGT-09/OBS-04 không thêm bảng/cột |
| `express` | `^4.21.1` (server), `^4.19.2` (Agent) | `/health`, trigger server | — |

### Alternatives Considered
| Thay vì | Có thể dùng | Đánh đổi |
|---------|-------------|----------|
| UUID | epoch + sequence bền | Phải persist; `12-VERIFICATION` chấp nhận cả hai, audit H5 chọn UUID vì "không cần persist gì" |
| Danh sách trigger lưu trong `agent_config` (sửa được ở CMS) | Hằng số của server, ghép vào câu trả lời lúc trả lời | Hàng đã có trên production sẽ **không có khoá mới** → AGT-11 không có hiệu lực cho tới khi operator lưu; và operator không có lý do gì được sửa tập loại event mà **mã** server xử lý. Khuyến nghị: dẫn xuất từ hằng số, không lưu |

**Installation:** không có. **Version verification:** không có gói mới; `ws` và `vitest` đo ở trên.

## Package Legitimacy Audit

Phase này **không cài gói ngoài nào** (`crypto` là module built-in của Node). Không có gói nào để chạy `package-legitimacy check`.

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Architecture Patterns

### System Architecture Diagram

```
   dslrBooth (cùng máy)                  máy booth                                         server
   ───────────────────                  ──────────                                         ──────
   GET :3001/dslrbooth-event ──► [trigger server]──(AGT-12: nghe 127.0.0.1?)
                                     │ onEvent(eventType, params)
                                     ├─ lastEventAt, thế hệ session_start++      ◄─ (AGT-08: thế hệ thay vì ms)
                                     ├─ session_end → display idle
                                     ├─ [bộ lọc forwardedEventTypes]  ◄─ (AGT-11)  ─ drop ─► (không outbox, không WS)
                                     ├─ event_id = randomUUID()       ◄─ (AGT-06)
                                     ├─ outbox.append  (JSONL, trước khi gửi)
                                     └─ ws.send(event) ───────────────────────────────►  AgentServer 'message'
                                                                                              │ hasSeenAgentEvent? ─ có ─► event_ack
                                                                                              │ eventHandler(event, jobId, payload, {timestamp})  ◄─ (AGT-09: truyền timestamp)
                                                                                              │      └► QueueService.onAgentEvent
                                                                                              │           └ session_end: [kẹp theo tuổi event] ─ cũ ─► warn + return
                                                                                              │ markAgentEventSeen → event_ack  (AGT-07, đã xong)
   outbox.markAcked ◄──────────────────────────── event_ack ◄─────────────────────────────────┘

   service ◄── config_request ── Agent (khi connect / reload_config)
   readAgentConfigForAgent(store) ─► { logLevel, autoOpenDisplay, dslrBoothApiPort, [dslrBoothPassword], forwardedEventTypes }  ◄─ (AGT-11 server)
                                          └► LiveConfig.apply (Agent): chỉ nhận khoá trong allow-list, kiểm kiểu, "chưa nhận" = gửi hết

   QueueService.dispatchJob ─► sendCommandCb(cmd, onWriteFailed) ─► AgentServer.sendCommand ─► ws.send(payload, cb)   ◄─ (AGT-10)
          ▲                                                                                       │ cb(err) (bất đồng bộ)
          └──────── onCommandWriteFailed(jobId): requeueNoRetry + booth IDLE + clearBusyTimer ◄─────┘

   DBPoller.doPoll ─ thành công (kể cả 0 dòng) ─► lastSuccessAt = now        ◄─ (OBS-04)
        │ throw / pool null
        └► consecutiveFailures++ ; getStatus() ─► HealthDeps.ingestion ─► buildHealthReport ─► warnings (TRÊN khối return) ─► status
```

### Recommended Project Structure
Không thêm thư mục. File chạm theo REQ:
```
mirror-request/src/
├── agent/agentServer.ts          # AGT-09 (truyền timestamp), AGT-10 (callback)
├── agent/agentConfigContract.ts  # AGT-11 (field + hằng số loại event + ghép vào câu trả lời)
├── cms/cmsAgentRoutes.ts         # AGT-11 (nhánh refuse bắt buộc vì `never` ở dòng 116)
├── queue/queueService.ts         # AGT-09 (kẹp trong onAgentEvent), AGT-10 (onCommandWriteFailed)
├── ingestion/dbPoller.ts         # OBS-04 (trạng thái poll)
├── ops/healthRoute.ts            # OBS-04 (deps.ingestion + warning TRÊN return)
├── app.ts, index.ts              # OBS-04 (nối poller vào createApp; dựng poller TRƯỚC createApp)
dslrbooth-agent/src/
├── liveConfig.ts                 # AGT-11 (hằng số allow-list + assign) — ép bởi test chéo repo
├── agent.ts                      # AGT-06, AGT-08 (thế hệ), AGT-11 (bộ lọc)
├── commands.ts                   # AGT-08
└── triggers/server.ts            # AGT-12
```

### Pattern 1: Phân định nửa server / nửa Agent (đã sửa)

| REQ | Nửa | File chính | Tương thích ngược khi deploy server trước? |
|---|---|---|---|
| AGT-09 | server | `agentServer.ts`, `queueService.ts` | Có — Agent cũ vẫn gửi `timestamp` (đã có ở `agent.ts:216`); event không có `timestamp` giữ hành vi cũ |
| AGT-10 | server | `agentServer.ts`, `queueService.ts` | Có — thuần phía server |
| OBS-04 | server | `dbPoller.ts`, `healthRoute.ts`, `app.ts`, `index.ts` | Có |
| AGT-11 (server) | server **+ hằng số Agent** | `agentConfigContract.ts`, `cmsAgentRoutes.ts`, **`liveConfig.ts`** | Có về hành vi: Agent cũ gặp khoá lạ → `Ignored config field … not a known configuration field` (warn, bỏ) — [VERIFIED: `liveConfig.ts:131-137`] |
| AGT-06, AGT-08, AGT-11 (lọc), AGT-12 | Agent | `agent.ts`, `commands.ts`, `triggers/server.ts` | Cần installer mới + cài từng máy |
| AGT-07 | — | — | Đã xong |

### Pattern 2: Thứ tự phụ thuộc file giữa các plan server

`AGT-09` đổi chữ ký `AgentEventHandler` (`agentServer.ts:30`) và `onAgentEvent` (`queueService.ts:1018`); `AGT-10` đổi `sendCommand` (`agentServer.ts:247`), `bindSendCommand` (`queueService.ts:359`) và `dispatchJob` (`:1236`). Cùng hai file → **tuần tự** (AGT-09 rồi AGT-10), không song song. OBS-04 và AGT-11 không chia file với hai cái trên.

### Anti-Patterns to Avoid
- **Đổi chữ ký `sessionEnded(): void`:** `mirror-request/test/queue-ignored-branches.test.ts:352` ghim chính xác `/\bsessionEnded\(\): void \{/` và bắt buộc **mọi `return` sớm** trong `sessionEnded`, `sessionAckedFromEvent`, `onPrintComposite`, `onFileUpload` phải có `queueLogger.` trong nhánh bao quanh. Đặt phép kẹp AGT-09 **trong `onAgentEvent`** (nơi có `timestamp`), không thêm tham số cho `sessionEnded()`; và vẫn ghi `queueLogger.warn` trước `return` (giữ kỷ luật "không return im lặng" của D11-09).
- **Đóng dấu `lastSuccessAt` trong `.then()` của `doPoll()` hoặc ở cuối `try`:** xem Pitfall OBS-1, OBS-2.
- **Hardcode danh sách trigger trong Agent:** vi phạm D-06 và CLAUDE.md ("Agent is a dumb relay only"); mất khả năng đổi mà không cài lại máy.
- **Thêm kiểm tra `getBoothStateDetailed` vô điều kiện vào `onAgentEvent`:** [VERIFIED: vòng lặp `grep -l onAgentEvent test/*.ts` rồi `grep -q getBoothStateDetailed`] 19 file test gọi `onAgentEvent`, trong đó 8 file **không** định nghĩa `getBoothStateDetailed` (nhiều file dựng `LocalStore` giả bằng object thuần; số ít có, ví dụ `queue-countdown`, `queue-file-upload-print`, `queue-config-injection`, `queue-print-registry-expiry`, `queue-recovery`). Gọi nó khi **không có** `timestamp` sẽ ném `TypeError` ở các file không có (trừ file nào dùng `LocalStore` thật). Chỉ đọc store **sau khi** xác nhận `typeof timestamp === 'number'`.

## Don't Hand-Roll

| Vấn đề | Đừng tự xây | Dùng cái này | Vì sao |
|---|---|---|---|
| Danh tính event duy nhất | epoch tự quản + sequence persist | `crypto.randomUUID()` | Không trạng thái, không race giữa hai tiến trình |
| Phát hiện lỗi ghi socket | đoán từ `bufferedAmount` | callback `ws.send(data, cb)` | `bufferedAmount` = 0 sau gửi bình thường (đã đo); callback là cơ chế duy nhất `ws` cung cấp |
| Đẩy cấu hình xuống Agent | message type mới / kênh mới | `config_request` → `config` + `LiveConfig.apply` + allow-list D-16 | Đã có, đã có hai lớp kiểm (server project, Agent apply), đã có test chéo repo |
| Bỏ qua trùng lặp event | bảng/khoá mới | `hasSeenAgentEvent` / `markAgentEventSeen` (đã có) | AGT-07 đã chốt ranh giới |
| Đo "lần poll thành công" | suy từ `db_poll_cursor.updated_at` | trường riêng trong `DBPoller` | Cursor chỉ advance khi có dòng mới (D-06) |
| Chốt "local session đến sau lệnh" | so sánh timestamp | bộ đếm thế hệ đơn điệu | `12-VERIFICATION.md:105-107` |

**Key insight:** mọi chỗ "tự suy ra" trong phase này (sức khoẻ từ cursor, thứ tự từ ms, thành công từ `bufferedAmount`) đều đã được audit/`12-VERIFICATION` gọi tên là sai. Hãy dùng tín hiệu **trực tiếp**.

## Chi tiết theo REQ

### AGT-07 — chỉ xác minh (D-02)

[VERIFIED: `git show 37efbab --stat`; đọc `agentServer.ts:170-192`]. Trạng thái hiện tại trong HEAD:

```
          const eventId = typeof msg.event_id === 'string' ? msg.event_id : undefined;
          if (eventId && this.store?.hasSeenAgentEvent(eventId)) {
            ws.send(JSON.stringify({ type: 'event_ack', event_id: eventId }));
            ...
            return;
          }
          try {
            this.eventHandler(
              ...
            );
            if (eventId) {
              if (this.store && !this.store.markAgentEventSeen(eventId)) {
```

Giao thức xác minh rẻ, không phá huỷ (đã chạy trong phiên này, kết quả ở mục Validation Architecture): `git status --short` (rỗng) → `git show --stat 37efbab` → `grep` hai tên test → `npx vitest run test/agent-event-replay.test.ts` (4 test xanh, 2.5 s) → mutation đảo thứ tự, thấy hai test đỏ, `git checkout --` rồi `cmp` với `git show HEAD:…`.

**Lưu ý chữ:** tiêu chí 1 ghi tên test `does not ack when replay marker persistence fails`; tên thật trong file là `does not ack when replay marker persistence fails after application`. `grep` bằng chuỗi của ROADMAP vẫn khớp (là tiền tố); so khớp **toàn tên** thì không.

### AGT-09 — kẹp theo tuổi event (server)

**Điều đã xác minh về `updated_at`** [VERIFIED: `localStore.ts:1572,1576,1587,1638` đọc trong phiên]:
- `setBoothState`, `setBoothBusy`, `setBoothIdle`, `setBoothTimeout` đều `INSERT OR REPLACE … updated_at …` với `new Date().toISOString()`.
- `setBoothCurrentJob`: `UPDATE booth_state SET current_job_id = ?, updated_at = ? WHERE id = 1` — được gọi ở `sessionAcked()` (cả đường ack ok lẫn đường `session_start`).
- `openBoothAttempt()`: `UPDATE booth_state SET attempt_open = 1, attempt_no = attempt_no + 1 WHERE id = 1` và `closeBoothAttempt()`: `UPDATE booth_state SET attempt_open = 0 WHERE id = 1` — **không đụng `updated_at`**.

Hệ quả: lúc khách mới (B) đã mở attempt 1 hay attempt 2 (retake), `updated_at` vẫn là mốc dispatch/ack của B. Một `session_end` của khách A có `timestamp` trước mốc đó → "cũ hơn `updated_at`" → đúng kịch bản M1. Một `session_end` thật của B có `timestamp` sau mốc đó.

**Thiết kế đề xuất (tên do planner chốt):**
1. `agentServer.ts`: mở rộng `AgentEventHandler` thêm đối số thứ tư tuỳ chọn, ví dụ `meta?: { timestamp?: number }`, lấy từ `typeof msg.timestamp === 'number' ? msg.timestamp : undefined`. Đối số thêm ở **cuối** nên các `registerEventHandler` hiện có (đều bỏ qua đối số thừa — [VERIFIED: `grep registerEventHandler test/*.ts`, không test nào assert đối số gọi]) không đổi.
2. `queueService.ts`: `onAgentEvent(eventType, jobId?, payload?, meta?)`; trong nhánh `eventType === 'session_end'` (dòng 1026-1027 hiện là `if (eventType === 'session_end') { this.sessionEnded();`), **trước** `this.sessionEnded()`: nếu `meta?.timestamp` là số hữu hạn **và** `Date.parse(getBoothStateDetailed().updated_at)` hữu hạn **và** `timestamp + SKEW_TOLERANCE_MS < updatedAtMs` → `queueLogger.warn(...)` rồi `return`. `logAgentEvent` vẫn là câu lệnh đầu tiên (D-12 "đúng một dòng info cho mọi event").
3. Giữ nguyên guard `attemptNo === 0` (có sẵn, chặn replay tới **trước** khi B bắt đầu).
4. Không đọc store khi thiếu `timestamp` (bảo vệ các test dùng store giả).

**Dung sai:** hằng số tên như `AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS`. Giá trị gợi ý 5 000 ms [ASSUMED — không có số đo lệch đồng hồ]. Lý do chọn dung sai nhỏ mà không bằng 0: khoảng cách thật giữa `session_end` của A và mốc `updated_at` của B ≥ cửa sổ ân hạn + đếm ngược (hàng chục giây theo cấu hình `RETAKE_GRACE_MS`, `NEXT_GUEST_COUNTDOWN_MS`), nên dung sai vài giây không làm mất bảo vệ nhưng hấp thụ lệch đồng hồ nhỏ.

**Log phải mang độ lệch:** dòng `warn` khi bỏ phải ghi `delta_ms = updatedAtMs - timestamp` để lệch đồng hồ lớn tự lộ ra trong log (không cần đo riêng).

**Đo lệch đồng hồ:** heartbeat của Agent mang `timestamp` [VERIFIED: `dslrbooth-agent/src/websocket/connection.ts:158` — `this.send({ type: 'heartbeat', timestamp: Date.now() })`], 15 giây một lần. Nghĩa là khi service sống và Agent nối, độ lệch (+ trễ một chiều) có thể đọc từ chính heartbeat. Hiện service DOWN và Agent không được nối vào production trước QUE-06, nên **chưa đo được** → đưa vào Open Questions + dòng UAT chuyến booth ("so đồng hồ máy booth với đồng hồ host, chênh bao nhiêu giây").

**Không** kẹp các loại khác (Phát hiện 4). Test "kẹp quá rộng" phải có (xem Validation).

### AGT-10 — lỗi gửi lệnh (server)

Hiện tại [VERIFIED: `agentServer.ts:247-254`]:
```
  sendCommand(payload: { type: string; action: string; jobId: string; mode?: string }): boolean {
    if (!this.agentConn || this.agentConn.ws.readyState !== WebSocket.OPEN) {
      ...
      return false;
    }
    this.agentConn.ws.send(JSON.stringify(payload));
    return true;
  }
```
và `dispatchJob` [VERIFIED: `queueService.ts:1246-1254`]:
```
    const sent = this.sendCommandCb?.({ type: 'command', action: 'start_session', jobId: job.id, mode: registration?.mode });
    if (sent === false) {
      queueLogger.warn(`Dispatch for job ${job.id} failed: Agent command was not sent; requeued with no retry charged`);
      this.store.requeueNoRetry(job.id);
      this.store.setBoothIdle();
      this.tick();
      return;
    }
```
Đường `sent === false` đã có từ `6e63c5e` — **là phía `dispatchJob`**, không phải callback của `ws`. [CITED: github.com/websockets/ws `doc/ws.md`] — callback "is invoked when `data` is written out. If an error occurs, the callback is called with the error as its first argument"; `bufferedAmount` là "number of bytes … queued … but not yet transmitted to the network", với ghi chú "immediate transmission results in `0`".

**Đo trong phiên** (probe `ws` 8.21.1, server-side socket): gửi bình thường → `bufferedAmount` ngay sau = `0`, callback `sync=false`, `err=null`; `socket.destroy()` rồi `send` cùng tick → `send` trả `undefined`, `readyState` ngay sau vẫn `1`, callback tới ở tick sau với `ERR_STREAM_DESTROYED`; `send` sau khi đã đóng → callback `WebSocket is not open: readyState 3 (CLOSED)` qua `process.nextTick`.

**Hệ quả thiết kế** — hai lựa chọn, planner chọn (Open Question 2):
- **A. Báo-muộn, giữ chữ ký đồng bộ (khuyến nghị).** `sendCommand(payload, onWriteFailed?)` gắn callback; khi lỗi gọi `onWriteFailed(err)`. `bindSendCommand` truyền thêm đối số thứ hai tuỳ chọn; `createQueueService` nối tới một phương thức mới kiểu `onCommandWriteFailed(jobId)` của `QueueService`. Phương thức này **phải có guard**: chỉ hành động khi job còn `dispatched` (chưa được ack) **và** booth còn gắn đúng `jobId`; rồi làm đúng chuỗi của nhánh `sent === false` **cộng thêm `clearBusyTimer()`** (khác nhánh gốc: ở thời điểm callback chạy, `startBusyTimer` đã được gọi, nếu không clear thì sau `SESSION_TIMEOUT_MS` `handleStall` sẽ **tiêu retry** — đúng thứ AGT-10 nhằm tránh).
- **B. Làm `dispatchJob` bất đồng bộ.** Chờ callback trước khi `setBoothBusy`. Không khuyến nghị: [VERIFIED: `grep -ln bindSendCommand test/*.ts`] 21 file test dựng stub `sendCommand` đồng bộ và nhiều file `vi.advanceTimersByTime` rồi assert ngay; đổi sang async phá một phần lớn suite vì lý do không liên quan.

Phiên bản "tối thiểu" của ROADMAP (warn khi `bufferedAmount > 0`) không đóng được REQ (không bắt được lỗi nào đã đo). Nếu planner vẫn muốn, đó là phụ chứ không thay thế A.

**Cách đọc tiêu chí 2 (AGT-10):** "`sendCommand()` với `ws.send` trả lỗi báo thất bại và `dispatchJob()` đi đúng đường requeue không tiêu retry". Với `ws` thật, "báo" chỉ có thể là báo-muộn. Một test dùng đối tượng giả gọi callback **đồng bộ** sẽ xanh mà không chứng minh gì về `ws` thật (D-05). Test bằng chứng phải dùng `ws` thật + socket bị `destroy()` (xem Validation).

### AGT-11 — danh sách trigger do server đẩy xuống

**Sáu loại server thực sự xử lý** [VERIFIED: `queueService.ts:1026-1062` đọc trong phiên — các nhánh `eventType === …`]:
`session_end`, `session_start`, `file_upload` (cần `payload`), `processing_start` (cần `payload`), `printing` (cần `payload`), `capture_start`. Khớp ROADMAP tiêu chí 3. Bốn loại còn lại của AGT-04 (`countdown_start`, `countdown`, `file_download`, `sharing_screen`) rơi vào nhánh `else` "Deliberately empty".

**Thiết kế đề xuất:**
- Hằng số của server, ví dụ `SERVER_HANDLED_EVENT_TYPES` (đặt ở `agentConfigContract.ts` hoặc cạnh `queueService`), **không** lưu vào bảng `agent_config`. `readAgentConfigForAgent` ghép nó vào **mọi** đường trả lời (có hàng / hàng hỏng → defaults / chưa có hàng → seed) — ba điểm `return` ở `agentConfigContract.ts:141,145,151`; cách ít sót nhất là đổi tên hàm hiện tại thành nội bộ và bọc một hàm ngoài ghép khoá.
- Thêm tên field vào `SAFE_AGENT_CONFIG_FIELDS` **cả hai repo**.
- `cmsAgentRoutes.ts:116` — `const unhandled: never = key;` sẽ **không biên dịch** khi thêm field thứ năm (đúng thiết kế, comment dòng 104-115 báo trước). Thêm nhánh **từ chối** (field do server sở hữu, không sửa qua CMS) → `return { ok: false }`. Đây là gate typecheck có thật vì `src/**` được `tsc` phủ.
- Agent (`LiveConfig`): thêm getter đọc **lúc gọi** (08-RESEARCH Pitfall 4, đã được comment ở `liveConfig.ts:72-80`), kiểu `readonly string[] | null`; `null` = "chưa nhận" = **gửi tất cả** (hành vi hôm nay). `assign` phải kiểm: mảng **không rỗng** gồm toàn `string`; sai → `warn` + bỏ (**fail-open**). Một mảng rỗng được áp dụng sẽ làm Agent bỏ **mọi** event và mất ảnh khách trong im lặng — tệ hơn bất kỳ lỗi nào AGT-11 vá.
- Bộ lọc đặt trong `onEvent` của `agent.ts` **sau** `lastEventAt`, theo dõi `session_start` và reset display của `session_end` (dòng 203-207), **trước** `outbox.append` (dòng 218). Đặt lên đầu sẽ làm mất bookkeeping cục bộ.

**Test hiện có sẽ đỏ khi đổi (phải sửa có chủ đích, không "uốn" để xanh):**

| File | Dòng | Assertion | Cách sửa |
|---|---|---|---|
| `mirror-request/test/agent-config-message.test.ts` | 187, 299, 311 | tập khoá bằng đúng ba khoá; `toHaveLength(4)`; bằng nhau chéo repo | cập nhật khoá/độ dài; 311 tự đúng khi hai hằng số cùng đổi |
| `mirror-request/test/agent-config-message.test.ts` | 175-176 | `answered` `toEqual(DEFAULT_AGENT_CONFIG)` **và** `store.getAgentConfig()` `toEqual(DEFAULT_AGENT_CONFIG)` | giữ vế `store…` (đó là bằng chứng "khoá dẫn xuất không bao giờ bị lưu"); đổi vế `answered` |
| `mirror-request/test/agent-config-corruption.test.ts` | 94, 138 (dòng 139 là vế `store.getAgentConfig()`, giữ) | `answered` `toEqual(DEFAULT_AGENT_CONFIG)` | như trên |
| `mirror-request/test/phase8-cutover-readiness.test.ts` | 535 | `['autoOpenDisplay','dslrBoothApiPort','logLevel']` | thêm khoá mới; 551 tự đúng |
| `mirror-request/test/agent-config-message.test.ts` | 250 | `pickSafeAgentConfig(polluted)` → chỉ khoá hợp lệ | **không đổi** (gọi thẳng `pickSafeAgentConfig`, khoá dẫn xuất ghép ở bước trả lời nên không đi qua đây) |
| `mirror-request/test/agent-config-message.test.ts` | 291 | câu trả lời `readAgentConfigForAgent` từ hàng bị làm bẩn = đúng hai khoá | **đổi** — câu trả lời giờ mang thêm khoá danh sách; giữ nguyên các assert `not.toHaveProperty(forbidden)` và `not.toContain('leaked-token')` |
| `dslrbooth-agent/test/config-reload.test.ts` | 123, 132, 311 | `snapshot()` `toEqual` bốn khoá; allow-list; `toHaveLength(4)` | cập nhật |

**Cổng chống lệch (drift)** giữa hằng số và mã: một test tĩnh trích tập `eventType === '<x>'` từ thân `onAgentEvent` và so với hằng số. Phải **không rỗng** (assert kích thước = 6 trước) — D-05 17-03 "gate tĩnh cho qua probe không đọc khoá nào". Phá để thử: thêm tạm `else if (eventType === 'countdown')` → đỏ.

**Tác động quan sát được:** Agent mới không còn gửi bốn loại → server **không còn dòng log** `Agent event countdown …` (D-12 hôm nay in một dòng `info` cho mọi event, [VERIFIED: `queue-event-coverage.test.ts` header]). Đó là hệ quả được chấp nhận của REQ nhưng thay đổi khả năng chẩn đoán; server **không** được tự bỏ bốn loại này ở phía nhận (Agent cũ vẫn gửi; `queue-event-coverage.test.ts` đưa cả mười loại thẳng vào `onAgentEvent`).

**Ghi chú nhỏ:** `PROJECT.md` M2-P2.3 dùng `curl …?event_type=test` làm smoke test trigger; sau AGT-11 loại này không còn sinh dòng outbox — kịch bản UAT phải dùng một trong sáu loại.

### OBS-04 — `/health` biết ingestion chết

**Điều đã xác minh về `DBPoller`** [VERIFIED: `dbPoller.ts` đọc trong phiên]:
- Dòng 38-41: `if (!this.dbConfig.user) { logger.warn('DB poller skipped: DB_USER not configured'); return; }` — `running` đã `true`, `pool` là `null`.
- Dòng 43-63: một `try` bọc **cả** `require('mysql2/promise')` **và** `mysql.createPool(...)`; `catch` đặt `this.running = false` và `return` — poller tắt vĩnh viễn.
- Dòng 65-77: `this.doPoll().then(...).catch(...)` — **`doPoll()` tự bắt mọi lỗi** (khối `try/catch/finally` dòng 94-153), nên promise của nó **không bao giờ reject**: nhánh `.catch` ở dòng 70-77 là **mã chết**, và `.then` (log "DB poller connected") chạy cả khi chu kỳ đầu **thất bại**. → Đóng dấu "thành công" trong `.then` sẽ đóng dấu cả khi MySQL chết.
- Dòng 106: `if (records.length === 0) return;` — `return` nằm **trong** `try`, trước `setCursor`. Đây là đường **bình thường ngoài giờ sự kiện**. Đóng dấu ở cuối `try` sẽ bỏ sót nó và `/health` sẽ báo `degraded` suốt đêm — chính là tiêu chí 5 phần "không báo".
- Dòng 142: `this.store.setCursor('registrations', lastRow.registered_at);` — chỉ khi có dòng; đó là lý do cursor không dùng được làm tín hiệu sống.

**Thiết kế đề xuất:**
- `DBPoller` giữ `lastSuccessAt: number | null`, `consecutiveFailures: number`, trạng thái cấu hình, và `getStatus()` trả một snapshot thuần (số và enum, **không** chuỗi lỗi — header của `healthRoute.ts` cấm dữ liệu nhận dạng/bí mật; thông điệp lỗi MySQL có thể chứa host/user).
- Đóng dấu thành công bằng một phương thức nhỏ gọi ở **hai** chỗ: ngay trước `return` ở nhánh 0 dòng, và ở cuối thân `try` sau `setCursor`. Lỗi (kể cả `ingestRegistration` ném) → `consecutiveFailures++`, không đóng dấu.
- Trạng thái: `disabled` (DB_USER rỗng — cấu hình có chủ đích), `unavailable` (pool không tạo được — mysql2 thiếu hoặc `createPool` ném), `running`.
- Quy tắc cảnh báo **một**, không nhánh đặc biệt: tuổi = `now − (lastSuccessAt ?? (now − uptime))`; cảnh báo khi `tuổi > X × DB_POLL_INTERVAL_MS` ở trạng thái `running`, và **cảnh báo ngay** ở `unavailable`. "Chưa từng thành công" tự được xử lý bằng uptime (ân hạn khởi động) mà không cần `startedAt`.
- `X` gợi ý 10 (→ 30 s với mặc định `DB_POLL_INTERVAL_MS` = 3000, [VERIFIED: `config.ts:184` `DB_POLL_INTERVAL_MS: toNum('DB_POLL_INTERVAL_MS', 3000),`]) [ASSUMED — chưa có số liệu về độ trễ poll thật].
- Nối vào `/health`: `HealthDeps.ingestion?: { getStatus(): … }` (tuỳ chọn ở kiểu của deps để các fixture `makeDeps` hiện có không đổi; **vắng = không cảnh báo**, vì `expect(report.warnings).toEqual([])` ở `health-endpoint.test.ts:97,253,283,371` dựa vào đó). Nhưng `ServiceDeps` (`app.ts:22-27`) phải nhận `poller` như trường **bắt buộc** để `npm run typecheck` ép `index.ts` truyền nó — gate này có thật vì `src/index.ts` thuộc `src/**`. Hệ quả cần nhớ: các test gọi `createApp({ config, store, queue, agentServer })` (`cms-upload-boundary`, `cms-upload-ip-order`, `phase8-cutover-readiness` ×2) không typecheck nên vẫn chạy với `poller` là `undefined` → `createApp` phải chấp nhận `undefined` lúc chạy.
- `index.ts:35-37`: hiện `createApp(...)` đứng **trước** `new DBPoller(...)`. Phải dựng poller trước `createApp` (constructor không có tác dụng phụ — [VERIFIED: `dbPoller.ts:21-32`]).
- Cảnh báo phải đứng **trên** `return` của `buildHealthReport` (`healthRoute.ts:285-289`): `status: warnings.length === 0 ? 'ok' : 'degraded',`. Test phải assert `report.status === 'degraded'`, không chỉ `warnings`.
- Thêm khoá `ingestion` (additive) vào `HealthReport` cũng được; không test nào `toEqual` toàn bộ body ngoài `{ error: 'Forbidden' }` ([VERIFIED: `grep toEqual test/health-endpoint.test.ts`]).
- Đồng hồ: dùng `deps.now` đã có (`healthRoute.ts:184`) so với mốc `lastSuccessAt` — đúng nguyên tắc "một đồng hồ" của 17-04.

**Trạng thái `disabled` có nên cảnh báo không?** Open Question 6. `DB_USER` mặc định là `extension_service_ro` (`config.ts:182`) nên production luôn có. Lập luận OBS-03 ("một lựa chọn có chủ đích nhưng có hậu quả im lặng đối với khách") áp cho trường hợp production mà `DB_USER` bị bỏ trống. Khuyến nghị: báo `disabled` trong trường `ingestion` của report nhưng **chỉ** thành warning khi `mode === 'production'`.

### AGT-06 — `event_id` (Agent)

[VERIFIED: `agent.ts:72` `let eventSequence = 0`; `agent.ts:212` `event_id: \`${timestamp}-${eventSequence++}\`,`]. Thay bằng `randomUUID()` mint **một lần** trước `outbox.append(message)` (dòng 218) và gửi đúng object đó; không sinh lại khi reconnect (outbox replay gửi lại object đã lưu — [VERIFIED: `agent.ts:183` `for (const event of outbox.pending()) ws.send(event)`]). Xoá `eventSequence`.

**Cạnh liên quan:** `Date.now()` bị gọi **hai** lần trong `onEvent`: dòng 203 (`lastEventAt = Date.now()`) và dòng 209 (`const timestamp = Date.now()`). Test "đồng hồ cố định" phải dùng `vi.spyOn(Date, 'now').mockReturnValue(FIXED)` (giá trị **không đổi**), **không** `mockReturnValueOnce` — nếu chỉ cố định một lần gọi thì lần còn lại vẫn là đồng hồ thật; test có thể đỏ/xanh vì lý do sai (đúng kiểu 17-04 "chỉ đỏ khi có hơn một `Date.now()`").

**Hai lifetime phải có `logDir` riêng** (outbox ở `path.join(config.logDir, 'event-outbox.jsonl')`, `agent.ts:71`), nếu không hai Agent chia một file outbox.

**Log phía server:** `mask()` thay mọi dãy ≥7 chữ số liền nhau bằng `*` (`logger.ts:8` `const PHONE_RE = /\+?\d{7,}/g;`). id cũ `${timestamp}-${seq}` chứa 13 chữ số liền → **luôn** bị che một phần trong log; UUID: đo 200 000 mẫu `randomUUID()` → 15,3% có dãy ≥7 chữ số. Tức là cải thiện chứ không xấu đi; chỉ là việc đối chiếu `event_id` giữa outbox Agent và log server vẫn có thể bị che ở ~1/7 trường hợp. DB (`agent_event_replay.event_id`) lưu giá trị gốc.

### AGT-08 — thế hệ `session_start` cục bộ (Agent)

Thiết kế đầy đủ nằm ở `12-04-PLAN.md` Task 3 (dùng lại). Điểm cần nhớ khi tái sử dụng:
- Chụp thế hệ **ở đầu nhánh `start_session`**, trước `await deps.closeDisplay()` (`commands.ts:66`).
- `agent.ts:204`: tăng bộ đếm đồng bộ cho mỗi `session_start` **trước** khi forward.
- **Fixture bẫy:** [VERIFIED: `grep getLastLocalSessionStartAt dslrbooth-agent/test`] chỉ `command-retry-until-ready.test.ts:20` cung cấp dep này; ba fixture trong `command-active-job-id.test.ts` (dòng 59, 91, 120) **không** cung cấp `getLastLocalSessionStartAt`, `readyPollMs` hay `readyRetryTotalMs` — chúng chỉ chạy được vì nhánh thành công không bao giờ gọi dep đó. Nếu chụp thế hệ **ở đầu nhánh**, cả ba test ném `TypeError` ngay ở đó. `tsc` không báo (test/ không được typecheck). `12-04` đã dặn "Update all three CommandDeps fixtures"; giữ dặn đó.
- **Bẫy test treo:** test hiện có dùng `h.deps.sleep = vi.fn(async () => { h.startLocalSession() })` — `sleep` giả **không tiến `now`**. Test "bằng ms" mới (`startLocalSession` đặt `localStartAt = now`) chạy trên mã **lỗi** sẽ lặp vô hạn vì `now` đứng yên và `readyRetryTotalMs` không bao giờ hết → test **treo** (timeout) thay vì đỏ bằng assertion. `sleep` giả của test mới phải `now += ms` để mã lỗi kết thúc bằng hết cửa sổ retry và test đỏ ở assertion (số lần `startSession`, nội dung ack).

### AGT-12 — trigger server loopback (Agent, chặn mềm bởi MEA-06)

[VERIFIED: `triggers/server.ts:86` `const server = app.listen(config.port, '0.0.0.0', () => {`]. Hai nhánh (không chọn — MEA-06):

**Nhánh A — bind loopback** (`'127.0.0.1'`): một dòng. Kiểm tra đã đo trong phiên: (1) occupant `0.0.0.0:P` rồi bind `127.0.0.1:P` → `EADDRINUSE` — nên hai test `agent-lifecycle.test.ts:276,309` (chiếm cổng bằng `'0.0.0.0'` để thử `EADDRINUSE`) **vẫn có nghĩa** sau đổi; (2) host này có IPv4 không-loopback `192.168.12.100`; kết nối tới nó khi server bind `127.0.0.1` → `ECONNREFUSED`. [VERIFIED: probe `bindprobe.cjs` chạy trong phiên]. Dùng được làm bằng chứng tự động (kèm đối chứng: cùng probe với server bind `0.0.0.0` phải **kết nối được**, nếu không probe không chứng minh gì). Host không có iface không-loopback → test phải **báo bỏ qua rõ ràng**, và một test bỏ qua không phải bằng chứng.
- `display/launcher.ts:14` mở `http://127.0.0.1:${port}/display` [VERIFIED] → cùng máy, an toàn. README `dslrbooth-agent` dòng 61 ghi URL trigger là `http://127.0.0.1:3001/dslrbooth-event` [VERIFIED]. Nếu operator đã gõ `localhost` trong dslrBooth thì trên Windows `localhost` có thể phân giải `::1` trước; Node bind `127.0.0.1` không nghe IPv6 [ASSUMED — hành vi phân giải của dslrBooth/.NET chưa kiểm]. → thêm vào chuyến booth: đọc nguyên văn URL ở `Settings → General → Triggers`.
- Mất khả năng mở `/display` từ máy khác (đúng cái MEA-06 hỏi).

**Nhánh B — tách hai cổng**: trigger loopback, display giữ `0.0.0.0`. Chi phí thật: (1) một cổng mới → trường `Config` mới, `parseConfigValues`, `loadConfig`, UI cài đặt Electron (nhiều test `electron-*`), `AgentStatus.triggerPort`; (2) nếu trường mới là read-only qua `READ_ONLY_AGENT_CONFIG_FIELDS` thì lại chạm cặp allow-list chéo repo + test `toHaveLength(4)`; (3) `openDisplayWindow(config.triggerServerPort, …)` phải trỏ cổng display; (4) quy tắc firewall Windows cho cổng display (repo không có script firewall nào — [VERIFIED: grep `firewall|netsh` chỉ ra tài liệu]); (5) "giữ allow-list" = **viết mới** (Phát hiện 6). Lưu ý riêng: `/display-state` trả `guestName` và `upNext[].name` (tên khách) — hôm nay đã mở cho cả LAN không xác thực; AGT-12 không nhằm vá điều này nhưng nhánh B giữ nguyên nó.

**Phương án ngoài hai nhánh (ghi lại, không chọn):** chặn theo route trên một cổng (`/dslrbooth-event` chỉ nhận `req.socket.remoteAddress` loopback, `/display*` mở như cũ) — không cần cổng mới, không firewall, nhưng trả HTTP 403 thay vì "từ chối kết nối", lệch chữ của tiêu chí 4.

## Common Pitfalls

### Pitfall A09-1: Kẹp quá rộng giết đường ảnh về muộn
**What goes wrong:** áp phép kẹp `timestamp < updated_at` cho mọi loại event làm `file_upload` hợp lệ của khách A (về sau khi booth sang B) bị bỏ — mất ảnh.
**Why it happens:** đọc "event replay cũ" như mọi event.
**How to avoid:** chỉ `session_end`. Có test "late `file_upload` cũ hơn `updated_at` vẫn tới `onFileUpload`".
**Warning signs:** `queue-walkin-photo`, `queue-event-photo` hoặc test late-print của Phase 12 đỏ.

### Pitfall A09-2: Lệch đồng hồ Agent–server
**What goes wrong:** Agent chậm hơn server hơn cả thời lượng phiên → mọi `session_end` hợp lệ bị bỏ → job chỉ chốt qua `printing` hoặc busy-timer (retry bị tính).
**How to avoid:** dung sai; log `delta_ms`; chỉ `session_end`; đo lệch ở chuyến booth.
**Warning signs:** dòng warn "bỏ `session_end`" xuất hiện ở phiên có thật.

### Pitfall A10-1: Test dùng đối tượng giả gọi callback đồng bộ
**What goes wrong:** xanh nhưng `ws` thật không bao giờ gọi đồng bộ → không chứng minh gì.
**How to avoid:** `ws` thật + `socket.destroy()` (xem Validation).

### Pitfall A10-2: Quên `clearBusyTimer()` ở đường báo-muộn
**What goes wrong:** sau `SESSION_TIMEOUT_MS` `handleStall` chạy trên job đã requeue → tiêu retry — chính điều AGT-10 cấm.
**How to avoid:** test: sau `onWriteFailed`, `vi.advanceTimersByTime(SESSION_TIMEOUT_MS + 1)` → `requeueWithRetry` **không** được gọi.

### Pitfall A10-3: Báo-muộn chạy sau khi Agent đã ack
**What goes wrong:** callback lỗi tới sau một ack thành công (hiếm) → requeue một job đang chụp.
**How to avoid:** guard `status === 'dispatched'` + booth còn gắn `jobId`; test riêng.

### Pitfall A11-1: Danh sách rỗng/sai làm Agent bỏ mọi event
**How to avoid:** Agent chỉ áp dụng mảng không rỗng toàn `string`; "chưa nhận" = gửi hết; test cho `[]`, `null`, `'x'`, `[1]`.

### Pitfall A11-2: Cổng chống lệch rỗng
Gate tĩnh không đọc được khoá nào vẫn xanh (17-03). **How to avoid:** assert kích thước tập = 6 trước, rồi so; phá bằng cách thêm/bớt một nhánh.

### Pitfall A11-3: Khoá dẫn xuất bị lưu vào `agent_config`
Nếu ghép trước khi lưu, hàng DB lưu danh sách cũ và ghi đè mã. **How to avoid:** ghép chỉ ở bước trả lời; test `store.getAgentConfig()` `toEqual(DEFAULT_AGENT_CONFIG)` sau seed.

### Pitfall A12-1: Test cổng bind giả xanh
Test "bị từ chối" mà thiếu đối chứng "bind `0.0.0.0` thì kết nối được" có thể đỏ/xanh vì lý do mạng. **How to avoid:** luôn có cặp đối chứng.

### Pitfall OBS-1: Đóng dấu trong `.then()` của `start()`
`doPoll()` không bao giờ reject → `.then` chạy cả khi thất bại → `/health` `ok` khi MySQL chết. Đóng dấu **bên trong** `doPoll()` tại điểm thành công.

### Pitfall OBS-2: Bỏ sót nhánh 0 dòng
`if (records.length === 0) return;` (dòng 106) → đóng dấu ở cuối `try` bỏ sót đường phổ biến nhất → `degraded` suốt đêm.

### Pitfall OBS-3: Suy từ `db_poll_cursor.updated_at`
Đã bị D-06 cấm. Có test tích hợp: cursor đứng yên N chu kỳ 0 dòng → `/health` vẫn `ok`.

### Pitfall OBS-4: Push đặt sau `return`
Thêm warning mà `status` không đổi (D-07). Test assert `status`.

### Pitfall OBS-5: Wiring chỉ có trong test
`createApp` nhận `poller` tuỳ chọn mà `index.ts` quên truyền → mọi unit test xanh, production im lặng. Hai lớp gate: `poller` **bắt buộc** trong `ServiceDeps` (typecheck `src/**`), cộng một test đi qua `createApp` thật.

### Pitfall AGT-8-1: Test treo thay vì đỏ
Xem mục AGT-08 (`sleep` giả không tiến `now`).

### Pitfall AGT-8-2: Fixture thiếu dep
Ba fixture `command-active-job-id.test.ts` sẽ ném `TypeError` khi chụp thế hệ ở đầu nhánh; `tsc` không thấy.

### Pitfall AGT-6-1: `Date.now()` hai lần
Xem mục AGT-06.

### Pitfall X-1: Môi trường
Mọi instance server dùng trong đo/gate: chạy từ thư mục trống, `env -i`, `DB_HOST=127.0.0.1 DB_PORT=1`, giá trị dùng một lần (D-04). Không lệnh nào của phase này được chạm `data/` production hay `pm2` (service phải DOWN tới QUE-06). Agent **không** được nối vào service production trước QUE-06 — kể cả khi kiểm AGT-11 ở chuyến booth: dùng một instance server rời (bản copy) hoặc stub, không phải production.

## Code Examples

Chỉ những mảnh có giá trị lấy từ nguồn đã đọc; tên mới là **đề xuất**.

### AGT-06 — mint một lần, gửi đúng object đó
```typescript
// dslrbooth-agent/src/agent.ts — thay dòng 212; xoá `let eventSequence = 0` (dòng 72)
import { randomUUID } from 'crypto'
const message: OutboxEvent = {
  type: 'event',
  event_id: randomUUID(),
  event: eventType,
  jobId: activeJobId,
  payload: { ...params, ...(photoUrl ? { photoUrl } : {}) },
  timestamp,
}
outbox.append(message)   // dòng 218 hiện có
ws.send(message)         // dòng 219 hiện có
```

### AGT-09 — kẹp trong `onAgentEvent`, tránh store giả
```typescript
// mirror-request/src/queue/queueService.ts — nhánh session_end của onAgentEvent
if (eventType === 'session_end') {
  const eventAt = meta?.timestamp;
  if (typeof eventAt === 'number' && Number.isFinite(eventAt)) {
    const boothAt = Date.parse(this.store.getBoothStateDetailed().updated_at);
    if (Number.isFinite(boothAt) && eventAt + AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS < boothAt) {
      queueLogger.warn(`session_end ignored: event is ${boothAt - eventAt}ms older than the booth state — stale replay`);
      return;
    }
  }
  this.sessionEnded();
}
```

### AGT-10 — callback bất đồng bộ của `ws` (đã đo)
```typescript
// mirror-request/src/agent/agentServer.ts — sendCommand giữ chữ ký boolean đồng bộ
this.agentConn.ws.send(JSON.stringify(payload), (err) => {
  if (err) onWriteFailed?.(err);   // chạy ở tick sau; KHÔNG thể đổi giá trị trả về bên dưới
});
return true;
```

### OBS-04 — hai điểm đóng dấu
```typescript
// mirror-request/src/ingestion/dbPoller.ts — trong doPoll()
if (records.length === 0) { this.recordPollOk(); return; }   // nhánh 0 dòng: đường bình thường ngoài giờ sự kiện
/* ... vòng ingest + setCursor ... */
this.recordPollOk();                                          // cuối thân try
// catch: this.consecutiveFailures++  (không đóng dấu)
```

## State of the Art

| Cách cũ | Cách hiện tại | Khi nào đổi | Tác động |
|---|---|---|---|
| mark-seen + ack trước handler | handler → mark → ack | `37efbab` (2026-10-05) | AGT-07 đóng; at-least-once, handler phải idempotent |
| `event_id = ${ts}-${seq}` | `randomUUID()` | Phase 18 (AGT-06) | mất thứ tự theo id; thứ tự giữ bởi `timestamp` + file outbox |
| mọi trigger đi hết đường ống bền | allow-list do server đẩy | Phase 18 (AGT-11) | giảm ghi đĩa trên đường chụp; mất dòng log của bốn loại không dùng |

**Deprecated/outdated:** con số `8.400` của audit §8 (D-03); mô tả "AGT-07 đang nằm trong working tree chưa commit" ở ROADMAP/REQUIREMENTS (đã commit `37efbab`); dòng AGT-08 của bảng D-01 (Phát hiện 1).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS` ≈ 5 000 ms là hợp lý | AGT-09 | Quá nhỏ → bỏ nhầm `session_end` thật khi lệch vài giây; quá lớn → để lọt một ít replay cũ |
| A2 | `X` = 10 chu kỳ poll (≈30 s mặc định) cho OBS-04 | OBS-04 | Quá nhỏ → cảnh báo giả khi MySQL chậm; quá lớn → phát hiện chậm |
| A3 | `crypto.randomUUID` có trong Node 18 của build `pkg` Agent | Standard Stack | Build `.exe` hỏng — kiểm khi build installer |
| A4 | dslrBooth/.NET xử lý `localhost` → `127.0.0.1` khi server chỉ nghe IPv4 | AGT-12 nhánh A | Trigger mất nếu operator đã cấu hình `localhost`; đọc URL nguyên văn ở chuyến booth |
| A5 | Lệch đồng hồ máy booth–server nhỏ hơn thời lượng phiên | AGT-09 | Xem Pitfall A09-2 — chưa có số đo |
| A6 | Khuyến nghị "báo `disabled` thành warning chỉ khi production" | OBS-04 | Operator dùng webhook-only sẽ thấy `degraded` vĩnh viễn nếu quy tắc rộng hơn |

## Open Questions

1. **Cập nhật bảng D-01 (AGT-08 là Agent) và hệ quả lên "nửa server".**
   - Biết: Phát hiện 1 + 2; AGT-11-server kéo theo một thay đổi hằng số ở `liveConfig.ts`.
   - Chưa rõ: người dùng có chấp nhận "nửa server" chạm một file Agent (chỉ hằng số + một nhánh `assign`) hay muốn dùng kênh khác không đụng allow-list.
   - Khuyến nghị: theo D-06, chạm `liveConfig.ts`; ghi rõ trong plan rằng deploy Agent vẫn chờ chuyến booth.

2. **AGT-10: cách đọc tiêu chí 2.**
   - Biết: callback `ws` luôn bất đồng bộ; B (async dispatch) phá ~21 file test.
   - Chưa rõ: "báo thất bại" chấp nhận báo-muộn không.
   - Khuyến nghị: phương án A (báo-muộn + guard + `clearBusyTimer`); ghi rõ trong SUMMARY rằng ca half-open vẫn do watchdog 30 s đảm nhận.

3. **AGT-09: lệch đồng hồ Agent–server và hằng số dung sai.**
   - Biết: `timestamp` là đồng hồ Agent, `updated_at` là đồng hồ server; heartbeat mang `timestamp`; không có số đo.
   - Khuyến nghị: dung sai + log `delta_ms`; thêm một dòng vào `UAT-PENDING-v1.1.md` § A: "so đồng hồ máy booth với host".

4. **AGT-11: bỏ hẳn hay gửi không kèm `event_id`.**
   - Biết: audit M11 đề xuất phương án thứ hai để giữ chẩn đoán; REQUIREMENTS/tiêu chí 3 đòi không có dòng nào trong outbox và `agent_event_replay`.
   - Khuyến nghị: bỏ hẳn (khớp tiêu chí 3).

5. **AGT-12: nhánh nào, và có chấp nhận phương án route-gate không.**
   - Chờ MEA-06 (UAT A-3). Hai nhánh đã có chi phí ở trên; phương án route-gate lệch chữ "từ chối kết nối".

6. **OBS-04: `disabled` (DB_USER rỗng) có thành warning không.** Khuyến nghị: chỉ khi production.

7. **Agent-half có thể viết và kiểm bằng vitest ngay hôm nay** (không cần booth): `12-04` Task 2/3, bộ lọc AGT-11, bind AGT-12 nhánh A đều chạy trên host này. Chỉ **cài đặt** cần chuyến booth. D-01 xếp chúng chờ; planner/người dùng quyết có viết sớm không. Lợi: giảm việc trong chuyến booth; rủi ro: mã Agent chưa deploy nằm sẵn trong repo.

8. **Quan sát ngoài phạm vi:** `onAgentAck` xử lý ack `ok:false` có thông điệp `a local session started while waiting for the start screen` bằng `handleStall(jobId, 'agent_nak', reason)` — vì regex `/not on the start screen/i` **không khớp** chuỗi này — nên một khách bị huỷ do người đi ngang bấm start **bị tính một retry**. Không thuộc AGT-08; ghi lại để người dùng quyết.

9. **Bằng chứng tiêu chí 3 ở chuyến booth** cần một instance server rời hoặc stub (Agent không được nối production trước QUE-06). Cần kế hoạch đo: đếm dòng `event-outbox.jsonl` và `SELECT COUNT(*) FROM agent_event_replay` trên instance rời trước/sau một lượt chụp.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | mọi test | ✓ | v24.15.0 (khớp build `better-sqlite3`) | — |
| vitest | mọi test | ✓ | 2.1.9 | — |
| `tsc` | `npm run typecheck` (cả hai repo) | ✓ | Agent `tsc --noEmit` rc 0 đo trong phiên | — |
| `ws` | AGT-09/10 test | ✓ | 8.21.1 | — |
| IPv4 không-loopback trên host | AGT-12 nhánh A (test tự động) | ✓ | `192.168.12.100` | test báo bỏ qua; dựa vào UAT A-3 |
| Máy booth / dslrBooth | AGT-06/08/11/12 cài đặt + UAT | ✗ | — | chuyến booth (UAT-PENDING A-8) |
| Service production | — | DOWN có chủ đích (QUE-06) | — | không dùng |

**Missing dependencies with no fallback:** truy cập máy booth — chặn *cài đặt và UAT* nửa Agent, không chặn *viết mã + kiểm vitest*.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 2.1.9 (cả `mirror-request` và `dslrbooth-agent`) |
| Config file | `mirror-request/vitest.config.ts`; `dslrbooth-agent/vitest.config.ts` |
| Quick run (server) | `cd /opt/mirror_request_dslrobooth/mirror-request && npx vitest run test/<file>.test.ts` |
| Quick run (Agent) | `cd /opt/mirror_request_dslrobooth/dslrbooth-agent && npx vitest run test/<file>.test.ts` |
| Full suite | `npx vitest run` ở mỗi repo; baseline server **111 file / 1296 test** (D-03); baseline Agent **19 file / 280 test** [VERIFIED: đo trong phiên 2026-10-05] |
| Typecheck | `npm run typecheck` (server); `npx tsc --noEmit` (Agent, rc 0 đo trong phiên). **Chỉ phủ `src/**`** (D-04) |

**Quy tắc chung cho mọi gate (D-05):** phá đúng thứ nó canh → xác nhận đỏ **vì hành vi** (đọc thông điệp lỗi, không chỉ thấy "failed") → khôi phục bằng `git checkout -- <file>` → `cmp <file> <bản HEAD lưu ở scratchpad>` → `git status --short` rỗng. Lưu bản HEAD **trước** khi phá: `git show HEAD:<path> > $SCRATCH/<tên>.head`. Không `git stash`. Không chạy gì lên `data/` production. Gate cần chuỗi truy cập biến môi trường nguyên văn phải dựng bằng nối chuỗi (hook secret-read, D-04). Đừng gọi `state.sync`.

### Phase Requirements → Test Map

| Req ID | Hành vi cần chứng minh | Loại | Lệnh tự động | File có sẵn? |
|--------|------------------------|------|--------------|--------------|
| AGT-06 | Hai lifetime Agent, `Date.now()` cố định, sinh `event_id` khác nhau và đúng dạng UUID | unit/integration (`createAgent` thật + service stub) | `cd dslrbooth-agent && npx vitest run test/agent-event-id.test.ts` | ❌ Wave 0 (nửa Agent) |
| AGT-07 | Handler ném lỗi → không ack, không mark, replay được; mark ném lỗi → không ack | integration (WS thật) | `cd mirror-request && npx vitest run test/agent-event-replay.test.ts` | ✅ (4 test xanh) |
| AGT-08 | `session_start` cục bộ cùng ms (và trong lúc `closeDisplay`) huỷ retry | unit | `cd dslrbooth-agent && npx vitest run test/command-retry-until-ready.test.ts test/command-active-job-id.test.ts` | ⚠️ file có, ca mới ❌ Wave 0 (nửa Agent) |
| AGT-09 | `session_end` cũ hơn `updated_at` khi attempt đã mở → không grace, `attempt_open` nguyên; loại khác không bị kẹp | unit (store giả) + integration (`LocalStore` thật) | `cd mirror-request && npx vitest run test/queue-stale-session-end.test.ts test/queue-orphan-session-end.test.ts test/queue-ignored-branches.test.ts` | ❌ Wave 0 cho file mới; hai file kia ✅ |
| AGT-10 | `ws.send` lỗi thật → đường requeue không tiêu retry, không để busy-timer chạy, guard sau ack | integration (`ws` thật) + unit (`QueueService`) | `cd mirror-request && npx vitest run test/agent-send-command-failure.test.ts test/queue-dispatch-connectivity.test.ts` | ❌ Wave 0 cho file mới |
| AGT-11 | Server: câu trả lời chứa danh sách ở cả ba đường, hàng DB không chứa nó, CMS từ chối, không lệch với `onAgentEvent`. Agent: lọc đúng, fail-open | unit + integration | server `npx vitest run test/agent-config-message.test.ts test/agent-config-corruption.test.ts test/phase8-cutover-readiness.test.ts test/cms-agent-config.test.ts test/agent-event-types-contract.test.ts`; Agent `npx vitest run test/config-reload.test.ts test/agent-event-filter.test.ts` | ⚠️ sửa file có + ❌ Wave 0 file mới |
| AGT-12 | Nhánh A: kết nối tới IP LAN → `ECONNREFUSED` (có đối chứng `0.0.0.0` kết nối được); loopback vẫn gọi được; EADDRINUSE vẫn có nghĩa | integration (socket thật) | `cd dslrbooth-agent && npx vitest run test/trigger-bind.test.ts test/agent-lifecycle.test.ts` | ❌ Wave 0 (nửa Agent, chờ MEA-06) |
| OBS-04 | Poll thành công (kể cả 0 dòng) đóng dấu; MySQL chết/`createPool` ném → `degraded` + warning; cursor đứng yên ≠ báo; wiring qua `createApp` | unit + integration | `cd mirror-request && npx vitest run test/db-poller.test.ts test/db-poller-status.test.ts test/health-endpoint.test.ts test/health-ingestion.test.ts` | ⚠️ `db-poller`, `health-endpoint` ✅; file mới ❌ Wave 0 |

(Tên file mới là **đề xuất**; planner chốt.)

### Lấy mẫu và chứng minh gate có thể sai — theo từng REQ

**AGT-06** — *Mẫu:* mỗi lần chạy test, hai lifetime, **một** khoảnh khắc cố định; kiểm cả hai `event_id` + regex UUID v4 + (tuỳ chọn) tập `event_id` của N=2 lifetime có kích thước 2. *Phá:* khôi phục `event_id: \`${timestamp}-${eventSequence++}\`` + `let eventSequence = 0` trong `agent.ts` (hai lifetime cùng `${FIXED}-0`). *Đỏ kỳ vọng:* assert khác-nhau/regex đỏ. *Kiểm gate có phải gate giả không:* chạy cùng test với `mockReturnValueOnce` (sai có chủ đích) để thấy nó dễ đỏ/xanh sai — rồi dùng `mockReturnValue`. *Khôi phục:* `git checkout -- dslrbooth-agent/src/agent.ts` + `cmp`.

**AGT-07** — *Mẫu:* kiểm tĩnh (`git status`, `git show --stat`, `grep` hai tên) **cộng** chạy test. *Phá (đã làm trong phiên):* đảo nhánh thành `markAgentEventSeen` + `event_ack` **trước** `eventHandler`. *Đã quan sát:* test 1 đỏ với `unexpected message: {"type":"event_ack","event_id":"evt-retry"}`; test 2 đỏ với `expected "spy" to be called once, but got 0 times` (đỏ vì hành vi, không vì lỗi bind/cú pháp). *Khôi phục:* `git checkout --` + `cmp` với bản `HEAD` lưu ở scratchpad → `RESTORED_CMP_OK`, `git status --short` = 0 dòng. Lặp lại khi cần: không phá huỷ, ~10 giây.

**AGT-08** — *Mẫu:* ba ca: (a) `localStartAt` **bằng** `arrivedAt` (thế hệ tăng sau lúc nhận lệnh) → huỷ; (b) `session_start` bắn **trong** `closeDisplay` → 0 lần `startSession`, `activeJobId` bị xoá, ack `local-session`; (c) thế hệ có **trước** lệnh → không huỷ nhầm. `sleep` giả **phải tiến `now`** (Pitfall AGT-8-1). *Phá:* trả `commands.ts` về `localStartAt > arrivedAt` (và `getLastLocalSessionStartAt`). *Đỏ kỳ vọng:* ca (a),(b) đỏ ở assertion số lần `startSession`/nội dung ack — **không** timeout. Nếu thấy timeout là test chưa đúng. *Khôi phục:* `git checkout --` hai file `src` + `cmp`.

**AGT-09** — *Mẫu:* cùng một kịch bản chạy với **ba** giá trị `timestamp` quanh mốc: `updatedAtMs − 60 000` (cũ → bị bỏ), `updatedAtMs + 1 000` (mới → mở grace, **đối chứng** chứng minh probe nhìn được tác dụng), vắng `timestamp` (hành vi cũ). Thêm: `NaN`/không phải số; `file_upload` cũ hơn `updated_at` **vẫn** tới `onFileUpload` (gate chống kẹp quá rộng); và một test dùng `LocalStore` thật xác nhận `updated_at` **không đổi** qua `openBoothAttempt()` và **đổi** qua `setBoothCurrentJob()` (ghim giả thiết làm nên tiêu chí). Kiểm `attempt_open` qua `getBoothAttempt()` và grace qua `vi.advanceTimersByTime(RETAKE_GRACE_MS + 1)` + trạng thái job (khuôn của `queue-orphan-session-end.test.ts`). *Phá (ba mutation riêng):* (i) bỏ phép kẹp → ca "cũ" đỏ; (ii) nới kẹp ra mọi loại → ca `file_upload` đỏ; (iii) đảo `<` thành `>` → ca đối chứng "mới" đỏ. *Khôi phục:* `git checkout --` `queueService.ts` + `cmp`. Chạy lại `queue-ignored-branches.test.ts` để chắc chữ ký `sessionEnded(): void {` còn nguyên.

**AGT-10** — *Mẫu:* hai tầng. Tầng transport: `AgentServer` + client `ws` thật; lấy `ws` phía server, `_socket.destroy()` (truy cập private trong test), gọi `sendCommand(payload, spy)` → `spy` được gọi đúng một lần với `err.code === 'ERR_STREAM_DESTROYED'` (đã quan sát ở probe). Tầng queue: stub `bindSendCommand` giữ lại đối số thứ hai; sau dispatch gọi nó → `requeueNoRetry` gọi, booth IDLE, `vi.advanceTimersByTime(SESSION_TIMEOUT_MS + 1)` → `requeueWithRetry` **không** gọi; ca guard: gọi sau `onAgentAck(jobId, true)` → không làm gì. *Phá (ba):* bỏ `if (err)` (spy gọi cả khi thành công → ca "gửi tốt không báo lỗi" đỏ); bỏ `clearBusyTimer()` (ca timeout đỏ); bỏ guard (ca ack-trước đỏ). *Khôi phục:* `git checkout --` hai file + `cmp`. **Không** chấp nhận bằng chứng chỉ từ đối tượng giả gọi callback đồng bộ.

**AGT-11** — *Mẫu server:* (a) câu trả lời ở **cả ba** đường (hàng tốt / hàng hỏng / chưa có hàng) chứa danh sách bằng hằng số; (b) sau seed `store.getAgentConfig()` `toEqual(DEFAULT_AGENT_CONFIG)`; (c) `POST /cms/api/agent` mang khoá mới → 400; (d) cổng chống lệch: trích tập `eventType === '…'` từ thân `onAgentEvent` (assert **size = 6** trước, tránh gate rỗng) rồi so với hằng số. *Mẫu Agent:* service stub gửi `config` với danh sách → fetch bốn loại bị lọc → 0 frame `event` **và** 0 dòng mới trong `event-outbox.jsonl`; fetch sáu loại → đủ 6 frame; trước khi nhận config → gửi tất cả (tương thích Agent↔server cũ — các test hiện có dùng `capture_started`/`capture_finished` chạy trong chế độ này); danh sách `[]`/`[1]`/`'x'` → bỏ qua + gửi tất cả; `session_end` vẫn reset display kể cả khi bị lọc (bookkeeping đứng trước bộ lọc). *Phá:* (1) bỏ ghép khoá ở `readAgentConfigForAgent` → (a) đỏ; (2) thêm tạm `else if (eventType === 'countdown')` → (d) đỏ; (3) bỏ nhánh refuse ở `cmsAgentRoutes.ts` → `npm run typecheck` đỏ ở dòng `const unhandled: never = key;` (gate typecheck có thật vì `src/**`); (4) chuyển bộ lọc lên đầu `onEvent` → ca bookkeeping đỏ; (5) bỏ kiểm "không rỗng" ở `LiveConfig.assign` → ca `[]` đỏ. *Khôi phục:* `git checkout --` + `cmp` từng file.

**AGT-12** — *Mẫu (nhánh A):* hai ca có đối chứng: server bind theo cấu hình mới → kết nối tới `os.networkInterfaces()` IPv4 không-loopback → `ECONNREFUSED`; cùng probe trên server cố ý bind `0.0.0.0` → kết nối được (đối chứng); loopback gọi `/dslrbooth-event` → 200. Host không có iface → test `it.skip` **có thông báo** và ghi nhận "chưa có bằng chứng tự động" (một test bỏ qua không phải bằng chứng). *Phá:* trả `'127.0.0.1'` về `'0.0.0.0'` → ca `ECONNREFUSED` đỏ vì **kết nối được**. *Khôi phục:* `git checkout -- dslrbooth-agent/src/triggers/server.ts` + `cmp`. *Bằng chứng cuối (không thay thế được bằng test):* UAT A-3 — `curl` từ một máy **khác** trong LAN bị từ chối, dslrBooth cục bộ vẫn gọi được. Nhánh B: thêm ca "display vẫn mở từ máy khác" và ca "cổng trigger không còn trả `/display`".

**OBS-04** — *Mẫu:* `DBPoller` với `createPool` đã spy (khuôn `db-poller.test.ts`). (1) 0 dòng nhiều chu kỳ (fake timers) → `lastSuccessAt` tiến; (2) `query` reject → không tiến, `consecutiveFailures` tăng; thành công sau đó → về 0; (3) `createPool` ném (mô phỏng `require('mysql2')` lỗi — [VERIFIED: `dbPoller.ts:43-63` một `try` bọc cả hai]) → `unavailable`; (4) `buildHealthReport` với `ingestion` giả: tươi → `ok`; già quá `X × interval` → **`status === 'degraded'`** và có warning; `unavailable` → degraded ngay; chưa từng thành công + uptime nhỏ → `ok` (ân hạn); (5) tích hợp: `LocalStore` thật, cursor đứng yên (đã `setCursor` một giá trị cũ) suốt N chu kỳ 0 dòng, poll vẫn thành công → `/health` **không** báo; (6) wiring: `createApp` thật với poller giả quá hạn → `GET /health` `degraded`. *Phá:* (i) đưa lệnh đóng dấu về **sau** `return` của nhánh 0 dòng → (1) và (5) đỏ; (ii) đóng dấu trong `.then()` của `start()` thay vì trong `doPoll` → (2) đỏ (MySQL chết mà vẫn "thành công"); (iii) suy từ `db_poll_cursor.updated_at` thay vì trường riêng → (5) đỏ; (iv) đặt warning **sau** khối `return` (hoặc tính `status` trước khi push) → (4) đỏ ở assert `status`; (v) xoá dòng truyền `ingestion` trong `app.ts` → (6) đỏ; (vi) xoá `poller` khỏi lời gọi `createApp` ở `index.ts` → `npm run typecheck` đỏ (gate `src/**`). *Khôi phục:* `git checkout --` từng file + `cmp`.

### Sampling Rate
- **Mỗi commit task:** file test của REQ vừa sửa + `npx vitest run test/queue-ignored-branches.test.ts` (nếu chạm `queueService.ts`) + `npm run typecheck`.
- **Mỗi wave merge:** `npx vitest run` đầy đủ ở repo bị chạm; so với baseline 111/1296 (server) và 19/280 (Agent) cộng số test mới.
- **Phase gate:** hai suite xanh + hai typecheck rc 0 + toàn bộ giao thức phá-đỏ-khôi phục-`cmp` đã chạy và ghi lại + `git status --short` không có file lạ. Test chậm đỏ lẻ tẻ do `synchronous=FULL` (UAT B-4: `cms-upload-boundary`, `queue-tick-write-transaction`, `notification-sweeper-restart`) là nguyên nhân đã biết khi host tải.

### Wave 0 Gaps
- [ ] `mirror-request/test/queue-stale-session-end.test.ts` — AGT-09 (kể cả ca `LocalStore` thật ghim ngữ nghĩa `updated_at`)
- [ ] `mirror-request/test/agent-send-command-failure.test.ts` — AGT-10 (`ws` thật + `_socket.destroy()`)
- [ ] `mirror-request/test/agent-event-types-contract.test.ts` — AGT-11 cổng chống lệch (size = 6)
- [ ] `mirror-request/test/db-poller-status.test.ts`, `health-ingestion.test.ts` — OBS-04
- [ ] `dslrbooth-agent/test/agent-event-id.test.ts` — AGT-06
- [ ] `dslrbooth-agent/test/agent-event-filter.test.ts` — AGT-11 Agent
- [ ] `dslrbooth-agent/test/trigger-bind.test.ts` — AGT-12
- [ ] Ca mới trong `command-retry-until-ready.test.ts`; cập nhật ba fixture `command-active-job-id.test.ts`; sửa các assertion "bốn field" đã liệt kê ở mục AGT-11
- [ ] Không có framework cần cài.

*Ghi chú:* `npm run typecheck` **không** phủ `test/` hay `scripts/` (D-04). Không gate nào của phase này được dựa vào typecheck để chứng minh một script/test; chỉ các gate chạm `src/**` (ba chỗ đã nêu: nhánh `never` của CMS, tham số `poller` của `createApp`, và `assign` của `LiveConfig`) mới được phép nói "typecheck đỏ".

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | không đổi | Token WS `AGENT_WS_TOKEN` + `timingSafeEqual` đã có (`agentServer.ts:93-104`); phase không chạm |
| V4 Access Control | **có** (AGT-12) | Giảm bề mặt nghe: bind loopback / tách cổng. Không có xác thực trên `/dslrbooth-event` hôm nay |
| V5 Input Validation | **có** (AGT-11, AGT-09) | Agent `assign` kiểm kiểu + không rỗng cho danh sách; server kiểm `timestamp` là số hữu hạn; CMS từ chối field do server sở hữu |
| V6 Cryptography | **có** (AGT-06) | `crypto.randomUUID()` (CSPRNG của Node) — không tự sinh |
| V7 Error Handling & Logging | **có** (OBS-04, AGT-06) | `/health` không chứa thông điệp lỗi/thông tin host DB; log AGT-09 không in payload |
| V13 Config | **có** (AGT-11) | Allow-list D-16 giữ hai lớp (server project + Agent apply) |

### Known Threat Patterns

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Bất kỳ ai cùng LAN bơm `file_upload` giả qua `:3001` (M12) | Spoofing / Tampering | AGT-12: nghe loopback (A) hoặc tách cổng (B); rủi ro dư: tiến trình cục bộ trên máy booth vẫn bơm được — ngoài phạm vi |
| Danh sách trigger bị làm giả/rỗng khiến Agent nuốt event | Tampering / DoS | Server sở hữu hằng số; Agent chỉ áp dụng mảng không rỗng toàn chuỗi; fail-open |
| `session_end` replay cũ chốt nhầm khách | Tampering (do lỗi) | AGT-09 kẹp theo tuổi event, chỉ `session_end` |
| Lộ chi tiết lỗi DB qua `/health` | Information Disclosure | Chỉ số đếm + enum; không chuỗi lỗi (header `healthRoute.ts`) |
| Va chạm `event_id` làm event hợp lệ bị tombstone | Tampering / Repudiation | AGT-06 UUID ngẫu nhiên |
| Config ghi ngược từ Agent | Tampering | Đã có: `registerConfigRequestHandler` không nhận đối số (T-08-19); phase không phá |

## Project Constraints (from CLAUDE.md)

Không có `./CLAUDE.md` ở gốc repo. Có `mirror-request/CLAUDE.md` [VERIFIED: đọc trong phiên] với ba "Hard rules":
- *NEVER write (INSERT/UPDATE/DELETE) to the real backend DB. Read-only SELECT only.* — OBS-04 chỉ thêm trạng thái trong RAM; truy vấn của `DBPoller` giữ nguyên là `SELECT` (test `db-poller.test.ts:123-140` ghim điều này).
- *NEVER call dslrBooth Local API directly — all commands go through Agent via WS.* — không phase này vi phạm.
- *All business logic lives HERE. Agent is a dumb relay only.* — ràng buộc trực tiếp lên AGT-11 (Agent chỉ giữ một `Set` do server đẩy xuống, không hardcode) và AGT-08 (bộ đếm thế hệ là bookkeeping của relay, không phải quyết định nghiệp vụ). Cũng là lý do AGT-09 nằm ở server.

Từ bộ nhớ người dùng: trả lời bằng tiếng Việt; định danh và dòng log giữ nguyên. Từ D-04/D-07: không chạm `OPS-RUNBOOK.md`, `localStore.ts` tối thiểu, không `state.sync`.

## Sources

### Primary (HIGH confidence) — đọc trực tiếp trong phiên này
- `/opt/mirror_request_dslrobooth/mirror-request/src/agent/agentServer.ts` (toàn bộ), `agentConfigContract.ts` (toàn bộ), `queueService.ts` (dòng 285-600, 780-960, 1010-1300, 1640-1668), `ingestion/dbPoller.ts` (toàn bộ), `ops/healthRoute.ts` (toàn bộ), `app.ts` (15-70, 195-271), `index.ts` (toàn bộ), `cms/cmsAgentRoutes.ts` (toàn bộ), `state/localStore.ts` (1566-1645), `config.ts` (160-200), `logging/logger.ts` (1-30), `CLAUDE.md`
- `/opt/mirror_request_dslrobooth/dslrbooth-agent/src/agent.ts`, `commands.ts`, `liveConfig.ts`, `config.ts`, `outbox.ts`, `agentMessages.ts` (1-80), `triggers/server.ts`, `display/launcher.ts`, `websocket/connection.ts` (dòng 150-160), `README.md`
- Test đã đọc: `agent-event-replay.test.ts`, `agent-config-message.test.ts`, `queue-orphan-session-end.test.ts`, `queue-ignored-branches.test.ts`, `queue-dispatch-connectivity.test.ts`, `queue-event-coverage.test.ts` (header), `db-poller.test.ts`, `health-endpoint.test.ts`, `phase8-cutover-readiness.test.ts` (500-556), `agent-config-corruption.test.ts`; Agent: `command-retry-until-ready.test.ts`, `command-active-job-id.test.ts`, `agent-lifecycle.test.ts`
- `.planning/phases/18-agent-transport/18-CONTEXT.md`, `.planning/milestones/v1.0-phases/12-event-resilience/12-VERIFICATION.md`, `12-04-PLAN.md`, `.planning/REQUIREMENTS.md`, `ROADMAP.md` § Phase 18, `UAT-PENDING-v1.1.md`, `AUDIT-2026-10-02-architecture.md` (H5, H6, M1, M5), `REFERENCE-dslrbooth-lumabooth-2026-10-02.md` (M11, M12, §6)
- Đo/chạy trong phiên: `npx vitest run test/agent-event-replay.test.ts` (4 xanh); mutation AGT-07 (hai test đỏ, `cmp` sạch); probe `ws` 8.21.1 (`wsprobe.cjs`); probe bind (`bindprobe.cjs`); Monte Carlo 200 000 `randomUUID()` × `/\d{7,}/`; Agent `npx vitest run` (19/280) và `npx tsc --noEmit` (rc 0)

### Secondary (MEDIUM confidence)
- [CITED: github.com/websockets/ws/blob/master/doc/ws.md] — ngữ nghĩa callback của `websocket.send` và `bufferedAmount` (WebFetch; khớp với mã `lib/websocket.js:455-485` đã đọc)

### Tertiary (LOW confidence)
- Hành vi phân giải `localhost` của dslrBooth/.NET trên Windows — [ASSUMED], chưa kiểm.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — không gói mới; phiên bản đo.
- Architecture / vị trí mã: HIGH — mọi dòng trích đều đã đọc; Phát hiện 1, 2, 5, 6 có bằng chứng grep/probe.
- Hằng số (`X`, dung sai): MEDIUM/LOW — chưa có số đo; đánh dấu `[ASSUMED]`.
- Pitfalls: HIGH cho OBS-1/OBS-2/AGT-8-1/A10-1 (đọc hoặc đo trực tiếp); MEDIUM cho A09-2 (rủi ro lệch đồng hồ chưa đo).

**Research date:** 2026-10-05
**Valid until:** 2026-11-04 (30 ngày; mã ổn định, nhưng kết quả MEA-06 và số đo lệch đồng hồ có thể đổi nhánh AGT-12/hằng AGT-09)
