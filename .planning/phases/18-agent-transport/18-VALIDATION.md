---
phase: "18"
slug: "agent-transport"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: validated
nyquist_compliant: false
wave_0_complete: true
created: "2026-10-05"
validated: "2026-10-09"
---

# Phase 18 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Nguồn: `18-RESEARCH.md` § Validation Architecture (dòng 608+). Bảng Per-Task
> còn trống vì plan-phase chạy trước khi task tồn tại — `/gsd-validate-phase`
> điền sau.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 2.1.9 (cả `mirror-request` và `dslrbooth-agent`) |
| **Config file** | `mirror-request/vitest.config.ts`; `dslrbooth-agent/vitest.config.ts` |
| **Quick run command** | `cd mirror-request && npx vitest run test/<file>.test.ts` (Agent: `cd dslrbooth-agent && npx vitest run test/<file>.test.ts`) |
| **Full suite command** | `npx vitest run` ở mỗi repo |
| **Typecheck** | `npm run typecheck` (server); `npx tsc --noEmit` (Agent) — **chỉ phủ `src/**`**, không phủ `test/` hay `scripts/` (D-04) |
| **Baseline** | server **111 file / 1296 test** (D-03); Agent **19 file / 280 test** (đo 2026-10-05) |
| **Sàn cuối phase** | server **116 file / 1367 test**; Agent **23 file / 310 test**; cả hai `tsc --noEmit` rc 0 (đo lại 2026-10-09 trong lúc validate) |
| **Estimated runtime** | ~90 giây mỗi suite trên host này |

---

## Sampling Rate

- **After every task commit:** file test của REQ vừa sửa + `npx vitest run test/queue-ignored-branches.test.ts` (nếu chạm `queueService.ts`) + `npm run typecheck`
- **After every plan wave:** `npx vitest run` đầy đủ ở repo bị chạm; so với baseline 111/1296 (server) và 19/280 (Agent) cộng số test mới
- **Before `/gsd-verify-work`:** hai suite xanh + hai typecheck rc 0 + `git status --short` không có file lạ
- **Max feedback latency:** ~90 giây (một suite đầy đủ)

**Nhiễu đã biết:** test chậm đỏ lẻ tẻ do `synchronous=FULL` (`cms-upload-boundary`,
`queue-tick-write-transaction`, `notification-sweeper-restart` — UAT B-4) khi host tải.
Không tính là hồi quy nếu chạy lại xanh.

---

## Evidence Protocol (D-05 — điều kiện cho mọi gate của phase này)

Phase 17 sinh năm ca một gate *trông như* bằng chứng mà không phải. Nên mỗi gate
hoặc test dùng làm bằng chứng phải qua đúng chuỗi này:

1. Lưu bản `HEAD` **trước** khi phá: `git show HEAD:<path> > $SCRATCH/<tên>.head`
2. Phá đúng thứ nó canh (một mutation một lần)
3. Xác nhận đỏ **vì hành vi** — đọc thông điệp lỗi, không chỉ thấy "failed".
   Đỏ vì lỗi bind, `TypeError`, hay **timeout** là gate chưa đúng (ca 17-02)
4. Khôi phục bằng `git checkout -- <file>` (không `git stash` — D-04/#3542)
5. `cmp <file> $SCRATCH/<tên>.head` và `git status --short` rỗng

Chiều ngược lại cũng là lỗi: gate quá rộng thì **thu hẹp gate**, đừng uốn mã (ca 17-05).
Một test không thể fail, hoặc một test `it.skip` không có thông báo, không phải bằng chứng.

---

## Per-Task Verification Map

26 block `<task>` trên 9 plan: 25 task thực thi (đều có `<automated>`) + 1
`<task type="checkpoint:decision" gate="blocking-human">` (18-06 T1) mà việc **không** có
`<automated>` là đúng thiết kế — nó là chỗ người chọn nhánh AGT-12.

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| T1 | 18-01 | 1 | OBS-04 | — | Poll có đóng dấu thời gian, `getStatus()` phơi ra, cảnh báo nằm trên khối return | tracer (int) | `npm --prefix mirror-request test -- --run test/health-ingestion.test.ts` | ✅ | ✅ green |
| T2 | 18-01 | 1 | OBS-04 | — | Hai đường tắt của poller đếm thất bại; con trỏ đứng yên KHÔNG báo động | unit | `npm --prefix mirror-request test -- --run test/db-poller-status.test.ts test/db-poller.test.ts` | ✅ | ✅ green |
| T3 | 18-01 | 1 | OBS-04 | T-18-01, T-18-02, T-18-03 | Biên ngưỡng + ân hạn khởi động; cổng phạm vi file | unit + int | `npm --prefix mirror-request test -- --run test/health-ingestion.test.ts test/health-endpoint.test.ts` | ✅ | ✅ green |
| T1 | 18-02 | 1 | AGT-07, AGT-09 | — | AGT-07 xác minh TRƯỚC khi chạm file (D-02); `timestamp` đi từ dây WS tới phép kẹp | tracer (WS thật) | `npm --prefix mirror-request test -- --run test/agent-event-replay.test.ts` | ✅ | ✅ green |
| T2 | 18-02 | 1 | AGT-09 | — | Cổng chống kẹp quá rộng; biên dung sai; ngữ nghĩa `updated_at` ghim trên `LocalStore` thật | unit + int | `npm --prefix mirror-request test -- --run test/queue-stale-session-end.test.ts` | ✅ | ✅ green |
| T3 | 18-02 | 1 | AGT-07, AGT-09 | T-18-04, T-18-05, T-18-06, T-18-07, T-18-16 | Cổng phạm vi file + suite đầy đủ | gate | `npm --prefix mirror-request test` | ✅ | ✅ green |
| T1 | 18-03 | 2 | AGT-10 | — | Socket thật bị phá → callback thật → đường requeue KHÔNG tiêu một retry | tracer (`ws` thật) | `npm --prefix mirror-request test -- --run test/agent-send-command-failure.test.ts` | ✅ | ✅ green |
| T2 | 18-03 | 2 | AGT-10 | — | Guard theo ba hướng; đường gửi thành công không bao giờ báo lỗi | unit | `npm --prefix mirror-request test -- --run test/agent-send-command-failure.test.ts test/queue-dispatch-connectivity.test.ts` | ✅ | ✅ green |
| T3 | 18-03 | 2 | AGT-10 | T-18-08, T-18-09 | Cổng phạm vi file + trần thiệt hại trên bản ghi | gate | `npm --prefix mirror-request test` | ✅ | ✅ green |
| T1 | 18-04 | 1 | AGT-11 | — | Một nguồn chân lý sáu loại; một điểm ghép; LiveConfig nhận; bộ lọc chặn một loại | tracer (xuyên 2 repo) | `npm --prefix dslrbooth-agent test -- --run test/agent-event-filter.test.ts` | ✅ | ✅ green |
| T2 | 18-04 | 1 | AGT-11 | — | Ma trận fail-open; ba đường trả lời; CMS từ chối; 5 assertion đổi CÓ CHỦ Ý | unit + int | `npm --prefix dslrbooth-agent test -- --run test/agent-event-filter.test.ts test/config-reload.test.ts` | ✅ | ✅ green |
| T3 | 18-04 | 1 | AGT-11 | T-18-10, T-18-11, T-18-12, T-18-13 | Cổng chống lệch: assert size = 6 **trước**, nên gate không thể rỗng | gate | `npm --prefix mirror-request test -- --run test/agent-event-types-contract.test.ts` | ✅ | ✅ green |
| T1 | 18-05 | 2 | AGT-06 | — | Một UUID mint đúng một lần, đi hết trigger HTTP → outbox trên đĩa → frame WS | tracer | `npm --prefix dslrbooth-agent test -- --run test/agent-event-id.test.ts test/outbox.test.ts` | ✅ | ✅ green |
| T2 | 18-05 | 2 | AGT-08 | — | Bộ đếm thế hệ; ca `closeDisplay` là ca phân biệt được hai phương án | unit | `npm --prefix dslrbooth-agent test -- --run test/command-retry-until-ready.test.ts test/command-active-job-id.test.ts` | ✅ | ✅ green |
| T3 | 18-05 | 2 | AGT-06, AGT-08 | T-18-14, T-18-15, T-18-16 | Suite Agent đầy đủ + cổng phạm vi file | gate | `npm --prefix dslrbooth-agent test` | ✅ | ✅ green |
| T1 | 18-06 | 3 | AGT-12 | — | **Checkpoint quyết định của người**: chọn nhánh AGT-12 → `branch-a-loopback` | checkpoint:decision | — (không `<automated>`, đúng thiết kế) | n/a | ✅ đã quyết |
| T2 | 18-06 | 3 | AGT-12 | — | Bind `127.0.0.1`; probe hỏi OS qua `os.networkInterfaces()`, assert `ECONNREFUSED`, có đối chứng `0.0.0.0`, có nhánh `it.skip` | tracer (socket thật) | `npm --prefix dslrbooth-agent test -- --run test/trigger-bind.test.ts` | ✅ | ✅ green |
| T3 | 18-06 | 3 | AGT-12 | T-18-04, T-18-16, T-18-17, T-18-18 | MUT-A12-i/ii + suite Agent + mục rủi ro dư (`/display-state` còn phát tên khách ra LAN) | gate | `npm --prefix dslrbooth-agent test` | ✅ | ✅ green |
| T1 | 18-07 | 1 | AGT-09 | — | Mốc kẹp = đồng hồ **booth** của `session_start` đã mở attempt đang mở; đỏ theo HÀNH VI, không theo token | tracer | `npm --prefix mirror-request test -- --run test/queue-stale-session-end.test.ts test/queue-ignored-branches.test.ts` | ✅ | ✅ green |
| T2 | 18-07 | 1 | AGT-09 | — | Bốn ca biên của mốc; A-9 **chỉ** đếm dòng `ref=booth_updated_at` | unit | `npm --prefix mirror-request test -- --run test/queue-stale-session-end.test.ts` | ✅ | ✅ green |
| T3 | 18-07 | 1 | AGT-09 | T-18-19, T-18-20, T-18-21, T-18-22 | MUT-WR01-A..D theo giao thức D-05 (đỏ hành vi ≠ đỏ token) | gate | `npm --prefix mirror-request test` | ✅ | ✅ green |
| T1 | 18-08 | 1 | AGT-10 | — | Lỗi ném ra từ `onWriteFailed` bị chặn **ngay trong** callback của `ws.send` | tracer | `npm --prefix mirror-request test -- --run test/agent-send-command-failure.test.ts` | ✅ | ✅ green |
| T2 | 18-08 | 1 | AGT-08 | — | Kiểm thế hệ giữa `sleep` và lần gọi booth kế tiếp | unit | `npm --prefix dslrbooth-agent test -- --run test/command-retry-until-ready.test.ts` | ✅ | ✅ green |
| T3 | 18-08 | 1 | AGT-08, AGT-10 | T-18-23, T-18-24, T-18-25, T-18-26 | MUT-WR03-A / MUT-WR04-A | gate | `npm --prefix dslrbooth-agent test` | ✅ | ✅ green |
| T1 | 18-09 | 2 | OBS-04 | — | Một store duy nhất cho slice `/health` end-to-end + cổng chặn tái phát | tracer | `npm --prefix mirror-request test -- --run test/health-ingestion.test.ts` | ✅ | ✅ green |
| T2 | 18-09 | 2 | OBS-04 | T-18-27, T-18-28 | Đính chính sổ triage WR-05; ghi mục chờ-quyết-định; đo sàn xanh cuối phase | gate | `npm --prefix mirror-request test` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

### Req → test map (đo lại 2026-10-09 — mọi file đều tồn tại và xanh)

| Req ID | Loại | Lệnh tự động | File | Số test | Verdict |
|--------|------|--------------|------|---------|---------|
| AGT-06 | unit/integration | `cd dslrbooth-agent && npx vitest run test/agent-event-id.test.ts` | ✅ | 6 | COVERED |
| AGT-07 | integration (WS thật) | `cd mirror-request && npx vitest run test/agent-event-replay.test.ts` | ✅ | 4 | COVERED (verify-only, D-02) |
| AGT-08 | unit | `cd dslrbooth-agent && npx vitest run test/command-retry-until-ready.test.ts test/command-active-job-id.test.ts test/agent-local-session.test.ts` | ✅ | 9 + 3 + 3 | COVERED |
| AGT-09 | unit + integration | `cd mirror-request && npx vitest run test/queue-stale-session-end.test.ts test/queue-orphan-session-end.test.ts test/queue-ignored-branches.test.ts` | ✅ | 18 + 1 + 10 | COVERED |
| AGT-10 | integration (`ws` thật) + unit | `cd mirror-request && npx vitest run test/agent-send-command-failure.test.ts test/queue-dispatch-connectivity.test.ts` | ✅ | 12 + 7 | COVERED |
| AGT-11 | unit + integration, hai repo | server: `npx vitest run test/agent-config-message.test.ts test/agent-config-corruption.test.ts test/phase8-cutover-readiness.test.ts test/cms-agent-config.test.ts test/agent-event-types-contract.test.ts` · Agent: `npx vitest run test/config-reload.test.ts test/agent-event-filter.test.ts` | ✅ | 19+5+8+13+5 · 24+6 | COVERED |
| AGT-12 | integration (socket thật) | `cd dslrbooth-agent && npx vitest run test/trigger-bind.test.ts test/agent-lifecycle.test.ts` | ✅ | 3 + 10 | COVERED |
| OBS-04 | unit + integration | `cd mirror-request && npx vitest run test/db-poller.test.ts test/db-poller-status.test.ts test/health-endpoint.test.ts test/health-ingestion.test.ts` | ✅ | 13+9+31+13 | COVERED |

**Gap analysis: 8 COVERED · 0 PARTIAL · 0 MISSING.** Không có gap tự động nào để lấp, nên
`gsd-nyquist-auditor` KHÔNG được spawn (spec § 3: "No gaps → skip to Step 6").

---

## Wave 0 Requirements

- [x] `mirror-request/test/queue-stale-session-end.test.ts` — AGT-09 (18 test; có ca `LocalStore` thật ghim ngữ nghĩa `updated_at`)
- [x] `mirror-request/test/agent-send-command-failure.test.ts` — AGT-10 (12 test; `ws` thật + `_socket.destroy()`)
- [x] `mirror-request/test/agent-event-types-contract.test.ts` — AGT-11 cổng chống lệch (5 test; assert size = 6 **trước**)
- [x] `mirror-request/test/db-poller-status.test.ts` (9), `mirror-request/test/health-ingestion.test.ts` (13) — OBS-04
- [x] `dslrbooth-agent/test/agent-event-id.test.ts` — AGT-06 (6 test)
- [x] `dslrbooth-agent/test/agent-event-filter.test.ts` — AGT-11 nửa Agent (6 test)
- [x] `dslrbooth-agent/test/trigger-bind.test.ts` — AGT-12 (3 test)
- [x] Ca mới trong `command-retry-until-ready.test.ts` (9); ba fixture của `command-active-job-id.test.ts` đã cập nhật (3); các assertion "bốn field" đã sửa có chủ đích
- [x] Không framework nào cần cài
- [x] Thêm ngoài kế hoạch: `dslrbooth-agent/test/agent-local-session.test.ts` (3 test, AGT-08/WR-04) và `mirror-request/test/queue-dispatch-connectivity.test.ts` (7 test, AGT-10)

---

## Manual-Only Verifications

Bốn hàng gốc nay đã được gắn số UAT. Chúng **không** phải gap: mỗi hàng là một tính chất
**môi trường** mà không một test nào trên host này chứng minh được, và cả bốn đều đã có
test tự động phủ nửa mã của nó (xem bảng Req → test ở trên).

| Behavior | Requirement | UAT | Trạng thái | Why Manual |
|----------|-------------|-----|-----------|------------|
| `curl 'http://<booth-ip>:3001/dslrbooth-event?…'` từ một máy **khác** trong LAN bị từ chối, dslrBooth cục bộ vẫn gọi được | AGT-12 | **A-12** | blocked (`physical-device`) | Cần máy thứ hai trong LAN và máy booth thật. `trigger-bind.test.ts` chứng minh **bind**, không chứng minh **topology**; rủi ro `localhost` → `::1` phía .NET còn `[ASSUMED]` |
| Một lượt chụp thật: `countdown`, `countdown_start`, `file_download`, `sharing_screen` không sinh dòng nào trong `event-outbox.jsonl` và `agent_event_replay`; sáu loại server xử lý vẫn tới đủ | AGT-11 | **A-10** | blocked (`physical-device`) | Cần dslrBooth thật bắn trigger; Agent không được nối production trước QUE-06 nên cần instance server rời hoặc stub |
| So đồng hồ booth với host (đọc `timestamp` của heartbeat Agent) | AGT-09 | **A-9** | blocked (`server`) | Dung sai 5000 ms còn `[ASSUMED]`. **Chỉ** đếm dòng `ref=booth_updated_at` — `ref=attempt_start` là tuổi event trên cùng một đồng hồ |
| `/display` vẫn mở được từ máy khác sau khi tách cổng | AGT-12 nhánh B | — | **không áp dụng** | Checkpoint 18-06 T1 chọn `branch-a-loopback`, nên nhánh B không được làm |
| `build:exe` chạy được và `crypto.randomUUID` có mặt dưới target `pkg node18-win-x64`; hai lifetime Agent sinh hai `event_id` khác nhau | AGT-06 | **A-11** | blocked (`release-build`) | `npm run build` cố ý không gọi `pkg` trên host này; target `pkg node18` còn `[ASSUMED]` từ 18-05 |
| Cửa sổ kích hoạt của WR-02: một callback lỗi `ws.send` có thể tới **sau** một lần re-dispatch của cùng `jobId` hay không | AGT-10 | **A-13** | blocked (`other`) | WR-02 hoãn vì **thiếu thông tin**, không vì khó; cửa sổ chưa bao giờ được đo |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies — 25/25 task thực thi; 18-06 T1 là `checkpoint:decision`, không áp dụng
- [x] Sampling continuity: no 3 consecutive tasks without automated verify — chuỗi liên tiếp dài nhất = **1**
- [x] Wave 0 covers all MISSING references — 23/23 file test tồn tại, 0 MISSING
- [x] No watch-mode flags — `grep -nE '\-\-watch|vitest watch'` trên 9 PLAN trả rc 1
- [x] Feedback latency < 90s — server 67.65 s, Agent 7.43 s (đo 2026-10-09)
- [x] Giao thức phá-đỏ-khôi phục-`cmp` đã chạy và ghi lại cho **mỗi** gate dùng làm bằng chứng — 9 file `18-NN-MEASUREMENTS.md`
- [x] Không gate nào dựa vào `npm run typecheck` để chứng minh một file ngoài `src/**` — 84 lần xuất hiện `typecheck` đều là **văn xuôi** giải thích rằng `test/` KHÔNG được typecheck; 18-01 còn có một gate *bắt buộc* MUT-OBS-vi ghi rõ `src/index.ts` thuộc `src/**`
- [ ] `nyquist_compliant: true` — **giữ `false` có chủ ý**, xem dưới

**Vì sao `nyquist_compliant` vẫn là `false` dù 0 gap:** cả 8 REQ đều có phủ tự động xanh,
nhưng **sáu** tính chất trong bảng Manual-Only đứng trên giả định `[ASSUMED]` chưa ai đo —
dung sai lệch đồng hồ 5000 ms, `crypto.randomUUID` dưới `pkg node18-win-x64`,
`localhost` → `::1` phía .NET, và cửa sổ kích hoạt WR-02. Theo audit-milestone §5.5,
`validated` + `nyquist_compliant: false` đọc là **PARTIAL**, và đó là mô tả đúng:
mã đã được lấy mẫu đủ dày, **môi trường** thì chưa. Đặt `true` ở đây sẽ đúng là thứ
D-05 được viết ra để chống — một cổng *trông như* bằng chứng mà không phải.
Lật sang `true` khi A-9..A-13 đạt ở chuyến booth.

**Approval:** validated (PARTIAL) — 2026-10-09

---

## Validation Audit 2026-10-09

| Metric | Count |
|--------|-------|
| Requirements audited | 8 |
| COVERED | 8 |
| PARTIAL | 0 |
| MISSING | 0 |
| Gaps found | 0 |
| Resolved | 0 |
| Escalated to manual-only | 0 (6 hàng manual-only đã có từ khi lập plan, nay gắn số UAT A-9..A-13) |
| Tests generated | 0 (không spawn `gsd-nyquist-auditor` — không có gap) |
| Task blocks mapped | 26 (25 thực thi + 1 `checkpoint:decision`) |
| `<automated>` probes across plans | 114 |
| Test files verified on disk | 23/23 |

Số đo tại thời điểm audit: server **116 file / 1367 test** xanh, Agent **23 file / 310 test**
xanh, `npm --prefix mirror-request run typecheck` rc 0, `npx tsc --noEmit` (Agent) rc 0.
