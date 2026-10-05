---
phase: "18"
slug: "agent-transport"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-10-05"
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

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| *(chưa có task — `/gsd-validate-phase 18` điền sau khi plan xong)* | — | — | — | — | — | — | — | — | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

### Req → test map (từ RESEARCH.md, planner chốt tên file mới)

| Req ID | Loại | Lệnh tự động | File có sẵn? |
|--------|------|--------------|--------------|
| AGT-06 | unit/integration | `cd dslrbooth-agent && npx vitest run test/agent-event-id.test.ts` | ❌ Wave 0 (nửa Agent) |
| AGT-07 | integration (WS thật) | `cd mirror-request && npx vitest run test/agent-event-replay.test.ts` | ✅ 4 test xanh — verify-only (D-02) |
| AGT-08 | unit | `cd dslrbooth-agent && npx vitest run test/command-retry-until-ready.test.ts test/command-active-job-id.test.ts` | ⚠️ file có, ca mới ❌ Wave 0 (nửa Agent) |
| AGT-09 | unit + integration | `cd mirror-request && npx vitest run test/queue-stale-session-end.test.ts test/queue-orphan-session-end.test.ts test/queue-ignored-branches.test.ts` | ❌ Wave 0 cho file mới |
| AGT-10 | integration (`ws` thật) + unit | `cd mirror-request && npx vitest run test/agent-send-command-failure.test.ts test/queue-dispatch-connectivity.test.ts` | ❌ Wave 0 cho file mới |
| AGT-11 | unit + integration, hai repo | server: `npx vitest run test/agent-config-message.test.ts test/agent-config-corruption.test.ts test/phase8-cutover-readiness.test.ts test/cms-agent-config.test.ts test/agent-event-types-contract.test.ts` · Agent: `npx vitest run test/config-reload.test.ts test/agent-event-filter.test.ts` | ⚠️ sửa file có + ❌ Wave 0 |
| AGT-12 | integration (socket thật) | `cd dslrbooth-agent && npx vitest run test/trigger-bind.test.ts test/agent-lifecycle.test.ts` | ❌ Wave 0 (nửa Agent, chờ MEA-06) |
| OBS-04 | unit + integration | `cd mirror-request && npx vitest run test/db-poller.test.ts test/db-poller-status.test.ts test/health-endpoint.test.ts test/health-ingestion.test.ts` | ⚠️ `db-poller`, `health-endpoint` ✅; file mới ❌ Wave 0 |

---

## Wave 0 Requirements

- [ ] `mirror-request/test/queue-stale-session-end.test.ts` — AGT-09 (kèm ca `LocalStore` thật ghim ngữ nghĩa `updated_at`)
- [ ] `mirror-request/test/agent-send-command-failure.test.ts` — AGT-10 (`ws` thật + `_socket.destroy()`)
- [ ] `mirror-request/test/agent-event-types-contract.test.ts` — AGT-11 cổng chống lệch (assert size = 6 **trước**, tránh gate rỗng)
- [ ] `mirror-request/test/db-poller-status.test.ts`, `mirror-request/test/health-ingestion.test.ts` — OBS-04
- [ ] `dslrbooth-agent/test/agent-event-id.test.ts` — AGT-06
- [ ] `dslrbooth-agent/test/agent-event-filter.test.ts` — AGT-11 nửa Agent
- [ ] `dslrbooth-agent/test/trigger-bind.test.ts` — AGT-12
- [ ] Ca mới trong `command-retry-until-ready.test.ts`; cập nhật ba fixture thiếu dep trong `command-active-job-id.test.ts`; sửa có chủ đích các assertion "bốn field" (`agent-config-message.test.ts:311`, snapshot `toEqual` hai repo)
- [ ] Không có framework nào cần cài

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| `curl 'http://<booth-ip>:3001/dslrbooth-event?…'` từ một máy **khác** trong LAN bị từ chối, dslrBooth cục bộ vẫn gọi được | AGT-12 | Cần máy thứ hai trong LAN và máy booth thật; test tự động chỉ chứng minh được bind, không chứng minh được topology | UAT A-3, chuyến booth cùng Phase 13 |
| Một lượt chụp thật: `countdown`, `countdown_start`, `file_download`, `sharing_screen` không sinh dòng nào trong `event-outbox.jsonl` và `agent_event_replay`; sáu loại server xử lý vẫn tới đủ | AGT-11 | Cần dslrBooth thật bắn trigger; Agent không được nối production trước QUE-06 nên cần instance server rời hoặc stub | Chuyến booth; ROADMAP tiêu chí 3 |
| So đồng hồ booth với host (đọc `timestamp` của heartbeat Agent) | AGT-09 | Dung sai lệch đồng hồ là `[ASSUMED]`, chưa đo; `timestamp` là đồng hồ Agent còn `updated_at` là đồng hồ server | Khi service sống, đọc `delta_ms` đã log |
| `/display` vẫn mở được từ máy khác sau khi tách cổng | AGT-12 nhánh B | Chỉ áp dụng nếu MEA-06 chọn nhánh B | Chuyến booth |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 90s
- [ ] Giao thức phá-đỏ-khôi phục-`cmp` đã chạy và ghi lại cho **mỗi** gate dùng làm bằng chứng
- [ ] Không gate nào dựa vào `npm run typecheck` để chứng minh một file ngoài `src/**`
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
