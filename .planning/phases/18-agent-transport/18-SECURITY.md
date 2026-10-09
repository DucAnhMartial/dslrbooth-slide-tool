---
phase: "18"
slug: "agent-transport"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-10-09"
---

# Phase 18 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.
> Register nguồn: khối `<threat_model>` của **cả 9** `18-NN-PLAN.md`
> (`register_authored_at_plan_time: true`) cộng `## Threat Flags` của 9 SUMMARY.
> Phân loại ở độ sâu **ASVS L1** (grep-depth) đúng theo short-circuit của
> `secure-phase.md` § 3; `gsd-security-auditor` KHÔNG được spawn vì
> `threats_open: 0` + register có từ lúc lập plan + `asvs_level == 1`.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| backend MySQL → `DBPoller` | Dữ liệu **và thông điệp lỗi** không tin cậy đi vào tiến trình; `err.message` của `mysql2` có thể chứa host, port, user | chuỗi lỗi hạ tầng (nhạy cảm) |
| `DBPoller` (RAM) → body của `GET /health` | Bề mặt HTTP đọc được từ loopback và từ `CMS_IP_WHITELIST`; header `healthRoute.ts` cấm dữ liệu nhận dạng và bí mật | enum trạng thái + số đếm (không nhận dạng) |
| `/health` → người gọi trên subnet người vận hành | Không session check, chỉ cổng IP — mọi thứ trong body là thứ một máy trong subnet đó đọc được | trạng thái vận hành |
| Agent (máy booth) → `AgentServer` qua WS | **Mọi** field của frame `event` là không tin cậy, kể cả `timestamp` — do một tiến trình trên máy booth đặt, không có gì chứng thực | event vòng đời phiên chụp |
| outbox của Agent (JSONL, giữ 24 h) → `onAgentEvent` | Một frame có thể tới MUỘN tới 24 h; `REPLAY_RETENTION_MS` 48 h ở server tồn tại vì điều đó | event đã trễ / lặp |
| `onAgentEvent` → `booth_state` | Chỗ **duy nhất** một event của khách A tác động được lên trạng thái của khách B | trạng thái buồng chụp |
| hai đồng hồ: `timestamp` (booth) ↔ `updated_at` (server) | Phép so sánh duy nhất của phase đi qua hai nguồn thời gian khác nhau, không đồng bộ, **chưa được đo** | mốc thời gian |
| `QueueService` → socket WS tới Agent | Lệnh rời tiến trình; từ đó việc nó tới hay không là sự thật của **mạng**, không của mã | lệnh `start_session` |
| callback bất đồng bộ của `ws` → trạng thái hàng chờ | Tín hiệu tới ở một tick SAU, có thể sau khi trạng thái đã đổi — nó đọc **và ghi** trạng thái nó không còn chắc là của mình | tín hiệu lỗi ghi |
| service → Agent qua frame `config` | Cấu hình chảy MỘT chiều (D-17, T-08-19); Agent áp dụng, không trả lời, không ghi `.env` | cấu hình vận hành |
| hàng `agent_config` (SQLite) → câu trả lời `config_request` | Một hàng bị làm bẩn là dữ liệu không tin cậy đi **lên** dây | cấu hình |
| CMS (`POST /cms/api/agent`) → hàng `agent_config` | Người vận hành ghi được bốn field; mọi field khác là một leo thang phạm vi | cấu hình do người đặt |
| danh sách đã áp trong RAM của Agent → quyết định ghi đĩa / gửi WS | Chỗ duy nhất một giá trị cấu hình quyết định một event của khách **có tồn tại hay không** | quyết định lọc |
| tiến trình Agent (một lifetime) → `agent_event_replay.event_id` (PRIMARY KEY) | Danh tính do bên **tạo** event cấp; server dedup theo đúng khoá nhận được — một lần trùng khoá là một lần **mất** event | khoá dedup bền |
| LAN → `:3001/dslrbooth-event` | Bề mặt **không xác thực** nhất của hệ thống: đọc query, gọi `onEvent`, trả 200. Bề mặt NGHE là phép kiểm truy cập duy nhất | event giả mạo được |
| LAN → `:3001/display-state` | Trả `guestName` và `upNext[].name` — **tên khách** — không xác thực gì | PII |
| tiến trình cục bộ trên máy booth → `127.0.0.1:3001` | Sau cả ba phương án AGT-12, bề mặt này **còn mở**; không phương án nào đóng nó | event giả mạo cục bộ |
| occupant giữ cổng (pkg `.exe` cũ / Windows service) → lần bind mới | Lỗi bind phải tới được `config.onError`, nếu không `performStart` báo thành công trên một cổng nó không có | tín hiệu `EADDRINUSE` |
| RAM tiến trình server → quyết định bỏ event | `attemptOpenedBoothAt` **không bền**; một restart xoá nó giữa hai event của cùng phiên | mốc tham chiếu |
| Agent → dslrBooth Local API | Mỗi lần gọi `startSession` là một **tác động vật lý** lên buồng chụp | lệnh thiết bị |
| tiến trình test → `mirror-request/data/` | Mọi test chạy với quyền ghi lên cùng thư mục chứa DB production; `CONFIG.LOCAL_STORE_PATH` là thứ **duy nhất** tách hai bên | DB production |
| tài liệu triage → quyết định của người sau | Một dòng `đã xác minh` sai dẫn người đọc sau tới kết luận sai mà **không có cách tự phát hiện** | bằng chứng |

---

## Threat Register

29 threat: `T-18-01`…`T-18-28` cộng `T-18-SC` (supply-chain, khai lặp ở 18-07/08/09).
Cột **Evidence (L1)** là chỗ phép grep tìm thấy mitigation, đo 2026-10-09.

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Evidence (L1) | Status |
|-----------|----------|-----------|----------|-------------|------------|---------------|--------|
| T-18-01 | Information Disclosure | `DBPoller.getStatus()` → `HealthReport.ingestion` → body `GET /health` | high | mitigate | `getStatus()` trả đúng bốn khoá (`state`, `lastSuccessAt`, `consecutiveFailures`, `intervalMs`); không `err.message`, không `host/port/database/user/password` | `dbPoller.ts:132` `getStatus()` — thân hàm đúng 4 khoá, không một field cấu hình nào | closed |
| T-18-02 | Repudiation | `buildHealthReport()` — vị trí nhánh so với khối `return` | high | mitigate | Nhánh ingestion đặt **trên** khối `return` vì `status` tính từ `warnings.length` bên trong khối đó | `healthRoute.ts:353-378` nhánh; `:380` `return {` — nhánh ở trên | closed |
| T-18-03 | Tampering | wiring `index.ts` → `createApp` → `createHealthRouter` | medium | mitigate | `ServiceDeps.poller` **bắt buộc** nên `tsc` (phủ `src/**`) từ chối build thiếu poller; lớp hai là test đi qua `createApp` thật | `app.ts:30` `poller: IngestionStatusSource;` (không `?`); `index.ts:52` truyền `poller` | closed |
| T-18-04 | Tampering | `QueueService.onAgentEvent` nhánh `session_end` | high | mitigate | Kẹp theo tuổi event với `AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS`; `warn` + `return` thay vì `sessionEnded()`; guard `attemptNo === 0` giữ cạnh nó | `queueService.ts:55` hằng; `:1115-1127` kẹp + `return`; `:457` guard | closed |
| T-18-05 | Denial of Service | cùng nhánh — kẹp quá rộng hoặc lệch đồng hồ lớn | high | mitigate | Kẹp **chỉ** `session_end`; `delta_ms` trong log làm lệch đồng hồ lớn tự lộ; UAT A-9 đo lệch thật | `:1135-1200` không nhánh nào khác có `CLOCK_SKEW` (grep rc 1) | closed |
| T-18-06 | Repudiation | biên `eventHandler` → `markAgentEventSeen` → `event_ack` (AGT-07, đóng ở `37efbab`) | high | mitigate | Áp dụng **trước**, rồi mark, rồi ack — nên Agent không tombstone một event server chưa áp; đối số `meta` chèn vào không xê dịch biên | `agentServer.ts:191` `eventHandler(...)` → `:198` `markAgentEventSeen` → `:201` `event_ack` | closed |
| T-18-07 | Information Disclosure | dòng `queueLogger.warn` của phép kẹp | medium | mitigate | `mask()` chỉ che dãy ≥ 7 chữ số, nên `payload` bị **cấm tường minh**; dòng mang đúng `jobId`, `delta_ms`, `ref` | `:1124` dòng nguyên văn — chỉ `job=`, `delta_ms=`, `ref=` | closed |
| T-18-08 | Repudiation | `AgentServer.sendCommand` | high | mitigate | Callback `ws.send(data, cb)` — cơ chế duy nhất `ws` cung cấp — nối tới đường requeue **không tiêu retry** cộng `clearBusyTimer()` | `agentServer.ts:289` `ws.send(JSON.stringify(payload), (err) => {` | closed |
| T-18-09 | Tampering | đường báo-muộn → `requeueNoRetry` + `setBoothIdle` trên job có thể đã đổi trạng thái | high | mitigate | Guard kiểm **cả hai**: job còn `dispatched` **và** booth còn gắn đúng `jobId`; lần gọi thứ hai là no-op | `queueService.ts:1392` `!job \|\| job.status !== 'dispatched' \|\| boundJobId !== jobId`; `:1398` `clearBusyTimer()` | closed |
| T-18-10 | Denial of Service | `LiveConfig.assignDerived` → bộ lọc trong `agent.ts` | high | mitigate | Chỉ áp mảng không rỗng toàn chuỗi; ngược lại `warn` + bỏ; chưa nhận = `null` = **gửi tất cả** (fail-open, ASVS V5); giá trị xấu tới sau không xoá được cái đã áp | `liveConfig.ts:256` `!Array.isArray(value) \|\| value.length === 0 \|\| !value.every(...)` → `warn` + `return false` | closed |
| T-18-11 | Tampering | hàng `agent_config` → `readAgentConfigForAgent` | medium | mitigate | Khoá dẫn xuất **không** là thành viên `SAFE_AGENT_CONFIG_FIELDS` và **không** là khoá của `DEFAULT_AGENT_CONFIG`; ghép ở đúng một điểm | `agentConfigContract.ts:104-105` khai tường minh; `:116` cổng `isSafeAgentConfigField` | closed |
| T-18-12 | Elevation of Privilege | `POST /cms/api/agent` | medium | mitigate | Phép kiểm **đầu tiên** của `validateAgentConfigSubmission` từ chối mọi khoá ngoài allow-list → `{ ok: false }` → 400; không cần dòng mới ở `cmsAgentRoutes.ts` | `cmsAgentRoutes.ts:65-68` kiểm đầu vòng lặp; `:165` trả 400. `mirror-request/src/cms/` **không đổi** suốt phase (git diff rỗng) | closed |
| T-18-13 | Repudiation | mất dòng log `Agent event <loại> …` cho bốn loại bị lọc | low | **accept** | Đó chính là REQ (tiêu chí 3 đòi không dòng nào trong outbox và `agent_event_replay`); chẩn đoán cục bộ còn nguyên | `18-04-MEASUREMENTS.md:100-104`; `triggers/server.ts:66` còn log `Trigger received:` cho **mọi** trigger | closed (accepted) |
| T-18-14 | Repudiation | sinh `event_id` ở `dslrbooth-agent/src/agent.ts` | high | mitigate | `crypto.randomUUID()` (CSPRNG, ASVS V6), mint **đúng một lần** trước `outbox.append`, object giữ qua replay; không `Math.random`, không epoch+sequence | `agent.ts:12` import; `:251` lời gọi **duy nhất**; `Math.random`/`eventSequence` vắng (grep rỗng) | closed |
| T-18-15 | Tampering | `commands.ts` — quyết định huỷ vòng retry readiness | high | mitigate | Bộ đếm thế hệ đơn điệu, chụp **trước mọi `await`**; so trước lần `startSession` đầu và sau mỗi lần booth trả busy; `setActiveJobId(undefined)` + ack `local-session` trên nhánh huỷ | `commands.ts:86` `generationAtEntry` **trước** `:96` `await deps.closeDisplay()`; `:110` `arrivedAt` nay chỉ là mốc deadline | closed |
| T-18-16 | Spoofing | `triggers/server.ts` route `/dslrbooth-event`, bind `0.0.0.0` | high | mitigate | Bind `127.0.0.1` — bề mặt nghe là phép kiểm truy cập duy nhất, nên thu nó là **toàn bộ** biện pháp. **Rủi ro dư ghi lại:** tiến trình cục bộ trên máy booth vẫn bơm được | `triggers/server.ts:101` `app.listen(config.port, '127.0.0.1', …)`; rủi ro dư ở `18-06-MEASUREMENTS.md:152-158` | closed |
| T-18-17 | Information Disclosure | route `/display-state` | high | mitigate | Nhánh A đóng nó như **tác dụng phụ** của chính một dòng bind (nhánh B và route-gate thì giữ nguyên nó) | cùng `:101`; ghi tường minh ở `18-06-MEASUREMENTS.md:159` | closed |
| T-18-18 | Denial of Service | thứ tự `app.listen` → `server.on('error', …)` | medium | mitigate | Handler đăng ký trong **cùng khối đồng bộ**; cổng nguồn từ chối mọi `await`/`setTimeout`/`setImmediate`/`nextTick` giữa hai lệnh | `:101` listen → `:105` `server.on('error')` → `:107` `config.onError?.(err)`; comment `:98` cấm chèn `await` | closed |
| T-18-19 | Tampering | `onAgentEvent` nhánh `session_end` (mốc mới) | high | mitigate | Mốc **không đọc `jobId`** và chỉ dịch khi một attempt thật sự mở; Test 13/14/16 ghim ba ngả mở lại M1 | `queueService.ts:1106` "The mark never involves jobId"; `:1117` đọc `attemptOpenedBoothAt` không qua `jobId` | closed |
| T-18-20 | Information Disclosure | dòng warn `session_end dropped as stale replay` | low | mitigate | Chỉ `jobId`, `delta_ms`, `ref`; `payload` cấm tường minh ở prohibitions (ASVS V7) | `:1124` dòng nguyên văn | closed |
| T-18-21 | Denial of Service | nhánh `session_start` của `onAgentEvent` | low | **accept** | Tiến trình cục bộ có thể bắn `session_start` để dời mốc. Hệ quả tệ nhất: job rơi về cửa `printing` hoặc busy-timer — **không mất dữ liệu**; đường trigger cục bộ đã là rủi ro dư AGT-12 ghi nhận và A-12 theo dõi | `18-07-PLAN.md:557` register; ghi lại ở Accepted Risks Log dưới | closed (accepted) |
| T-18-22 | Tampering | `attemptOpenedBoothAt` sống trong RAM | medium | mitigate | Đường lui `booth_state.updated_at` giữ nguyên hành vi trước-18-07 khi mốc vắng; token `ref=` phân biệt hai chế độ; `flagged_assumptions` ghi rõ đây là đường lui | `:1117-1121` `openedAt !== undefined ? openedAt : Date.parse(getBoothStateDetailed().updated_at)`; `:1122` `ref` | closed |
| T-18-23 | Denial of Service | callback `ws.send` trong `AgentServer.sendCommand` | high | mitigate | `try`/`catch` tại chỗ — `src/` không có handler `uncaughtException` nên đây là lưới duy nhất | `agentServer.ts:291-293` `try { onWriteFailed?.(err) } catch (handlerErr)` | closed |
| T-18-24 | Information Disclosure | dòng `logger.error` mới | low | mitigate | Chỉ `payload.jobId` và thông điệp của lỗi do handler ném; `payload` của lệnh và `err` gốc của socket cấm tường minh (ASVS V7) | `:295` `write-failure handler threw for job ${payload.jobId}: ${reason}` | closed |
| T-18-25 | Denial of Service | vòng retry readiness của `commands.ts` | medium | mitigate | Trần `readyRetryTotalMs`; mỗi lệnh huỷ **đúng một lần**; ack `ok: false` nên server thấy ngay | `commands.ts:119` trần `break`; `:126` `return abortForLocalSession()`; `:141` ack `ok: false` | closed |
| T-18-26 | Repudiation | nhánh `catch` mới | low | mitigate | `catch` **không** nuốt im lặng: phát `logger.error` mang token `write-failure handler threw` và `jobId` | `agentServer.ts:295` token có mặt nguyên văn | closed |
| T-18-27 | Tampering | `getStore()` singleton trong `mirror-request/test/` | medium | mitigate | `vitest.config.ts` ghim `LOCAL_STORE_PATH` vào file `test-…` là **trùng hợp cấu hình**, không phải bất biến; cổng nguồn `GATE-WR05` biến nó thành bất biến có người canh | `18-09-SUMMARY.md:61,88` — `GATE-WR05` trong `<verify>`, thoát 0 với `3 file goi factory, tat ca deu dat LOCAL_STORE_PATH`; `MUT-WR05-A` đỏ in **đúng một** tên file | closed |
| T-18-28 | Repudiation | `18-REVIEW-DISPOSITION.md` | medium | mitigate | Nhãn `Đã xác minh bởi orchestrator` trên một mệnh đề phép đo bác bỏ đã bị đính chính **tại chỗ kèm số đo**; `GATE-DISP` chặn nhãn sai sống sót | `18-REVIEW-DISPOSITION.md:35` hàng WR-05 nay `fixed` + trỏ sang `:41` `## Đính chính WR-05`; nhãn cũ chỉ còn trong phần kể lịch sử | closed |
| T-18-SC | Tampering | npm/pip/cargo installs | high | mitigate | Phase này **không cài gói nào** — không `npm install`, không dependency mới | `git diff <base>..HEAD -- '*/package.json' '*/package-lock.json'` **rỗng** trên cả hai repo | closed |

*Status: open · closed · open — below `high` threshold (non-blocking)*
*Severity: critical > high > medium > low — chỉ threat **open** ở mức ≥ `workflow.security_block_on` (`high`) tính vào `threats_open`*
*Disposition: mitigate (cần cài đặt) · accept (rủi ro đã ghi) · transfer (bên thứ ba)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-18-01 | T-18-13 | Mất lớp tín hiệu `Agent event <loại> …` ở server cho bốn loại bị lọc **chính là** REQ: tiêu chí 3 của AGT-11 đòi không dòng nào trong `event-outbox.jsonl` và `agent_event_replay`, nên phương án "gửi không kèm `event_id`" của audit M11 bị bác. Chẩn đoán cục bộ còn nguyên — `triggers/server.ts:66` vẫn log `Trigger received:` cho **mọi** trigger trên máy booth. Severity `low`, dưới ngưỡng `high`. | planner 18-04, ghi ở `18-04-MEASUREMENTS.md:100-104` | 2026-10-06 |
| AR-18-02 | T-18-21 | Một tiến trình **cục bộ** trên máy booth có thể bắn `session_start` để dời `attemptOpenedBoothAt` và làm một `session_end` thật bị bỏ. Chấp nhận vì (a) kẻ tấn công phải đã chạy được mã trên PC booth, (b) đường trigger cục bộ đã là rủi ro dư AGT-12 ghi nhận và UAT **A-12** theo dõi, (c) hệ quả tệ nhất là job rơi về cửa `printing` hoặc busy-timer — **không mất dữ liệu, không sai ảnh**. Severity `low`. | planner 18-07, ghi ở `18-07-PLAN.md:557` | 2026-10-07 |

---

## Residual Risks (ghi nhận, KHÔNG phải accepted — ngoài phạm vi phase 18)

Ba mục dưới là thứ phase này cố ý **không** đóng. Chúng được ghi ở đây để không ai
đọc `threats_open: 0` thành "mọi bề mặt đã kín".

| Ref | Mô tả | Vì sao không đóng ở phase 18 | Theo dõi ở |
|-----|-------|------------------------------|-----------|
| RR-18-01 | `127.0.0.1:3001/dslrbooth-event` còn mở cho **mọi tiến trình cục bộ** trên máy booth; nó không xác thực gì, nên một tiến trình cục bộ vẫn bơm được event giả và vẫn tăng được bộ đếm thế hệ AGT-08 | Không phương án nào của AGT-12 (A, B, hay route-gate) đóng ca này — thu bề mặt nghe chỉ chặn **LAN**. Đóng nó cần một cơ chế xác thực mới, ngoài phạm vi | `18-06-MEASUREMENTS.md:152-158` |
| RR-18-02 | TCP half-open: một socket chết mà kernel chưa biết **không** sinh callback lỗi `ws.send`, nên AGT-10 không phủ ca đó | Không có tín hiệu nào để bắt; vẫn do heartbeat watchdog 30 giây đảm nhận, như header `agentServer.ts` khai | header `agentServer.ts` § AGT-10; `18-03-MEASUREMENTS.md` |
| RR-18-03 | Dung sai lệch đồng hồ 5000 ms, `crypto.randomUUID` dưới target `pkg node18-win-x64`, và `localhost` → `::1` phía .NET đều còn `[ASSUMED]` | Cả ba là tính chất **môi trường**, không đo được trên host này | UAT **A-9**, **A-11**, **A-12** (`18-UAT.md`); `18-VALIDATION.md` § Manual-Only |

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-10-09 | 29 | 29 (27 mitigate + 2 accept) | 0 | orchestrator, ASVS L1 grep-depth (short-circuit `secure-phase.md` § 3 — auditor không spawn) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer) — 27 `mitigate`, 2 `accept`, 0 `transfer`
- [x] Accepted risks documented in Accepted Risks Log — AR-18-01 (T-18-13), AR-18-02 (T-18-21)
- [x] `threats_open: 0` confirmed — không threat nào `open`; cả hai `accept` đều `low`, dưới ngưỡng `high`
- [x] `status: verified` set in frontmatter
- [x] Rủi ro dư ghi tường minh (RR-18-01..03) để `threats_open: 0` không bị đọc thành "mọi bề mặt đã kín"

**Giới hạn của bản xác minh này, nói thẳng:** đây là độ sâu **L1** — mỗi mitigation
được xác nhận **có mặt** tại một dòng mã cụ thể, có địa chỉ. Nó **không** phải phép
kiểm L2 (vị trí biên) hay L3 (trace end-to-end). Bằng chứng mạnh hơn L1 đã có sẵn từ
lúc chạy phase chứ không từ bản này: 114 probe `<automated>` và các mutation
`MUT-*` trong 9 file `18-NN-MEASUREMENTS.md` đã chứng minh từng cổng **đỏ được đúng
chiều** theo giao thức D-05. Muốn L2/L3 thì đặt `workflow.security_asvs_level` ≥ 2
rồi chạy lại — khi đó `gsd-security-auditor` sẽ được spawn thay vì short-circuit.

**Approval:** verified 2026-10-09
