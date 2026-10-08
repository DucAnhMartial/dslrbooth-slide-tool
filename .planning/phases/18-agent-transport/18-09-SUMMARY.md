---
phase: 18-agent-transport
plan: 09
subsystem: agent-transport
tags: [wr-05, triage-ledger, gap-closure, test-hygiene, evidence, source-gate, user-decisions]
status: complete
gap_closure: true

requires:
  - phase: 18-agent-transport
    provides: "18-07 viết hàng A-9 ở wave 1 (phải còn sống); 18-08 sửa WR-03/WR-04; 18-03 dựng seam bindSendCommand mà lý do hoãn WR-02 trỏ tới"
provides:
  - "mirror-request/test/health-ingestion.test.ts: build() dựng new QueueService(store) trên chính store tạm của file, afterEach stop() queue trước khi đóng store; comment viết lại đúng sự thật đã đo"
  - "18-REVIEW-DISPOSITION.md: chín dòng đúng (WR-01/03/04/05 fixed, WR-02 deferred nêu bindSendCommand, WR-06 + IN-01..03 open), mục ## Đính chính WR-05, mục ## Chờ quyết định của người dùng"
  - ".planning/UAT-PENDING-v1.1.md hàng A-13: phép đo cửa sổ callback lỗi ws.send tới muộn hơn re-dispatch của WR-02 (chỉ thêm, A-9 nguyên vẹn)"
  - "18-09-MEASUREMENTS.md: phép bác bỏ WR-05, MUT-WR05-A với sha trước-Task-1 nguyên văn, sàn xanh cuối phase bằng dòng tổng kết nguyên văn"
affects: [18-VERIFICATION]

actuals:
  tokens: 5015    # chars/4 trên các dòng thêm vào của diff be929e4..4c26dcc (test, disposition, MEASUREMENTS, UAT), trước commit docs của SUMMARY này
  tasks: 2
  commits: 2      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: be929e493282f26eeefd80fecd364c9c36e63764
plan_head_after: 4c26dccf5cbe70c7549ec31174f092dc828d0cde

tech-stack:
  added: []
  patterns:
    - "cổng nguồn chặn tái phát cho một bất biến mà hôm nay chỉ đúng nhờ cấu hình (vitest.config.ts ghim LOCAL_STORE_PATH)"
    - "mutation có xuất xứ bằng sha: git show <sha>:<path>, đối chiếu cmp với một bản cp độc lập, vì sau commit thì HEAD là bản đã sửa"

key-files:
  created:
    - .planning/phases/18-agent-transport/18-09-MEASUREMENTS.md
  modified:
    - mirror-request/test/health-ingestion.test.ts
    - .planning/phases/18-agent-transport/18-REVIEW-DISPOSITION.md
    - .planning/UAT-PENDING-v1.1.md

key-decisions:
  - "WR-05 chuyển fixed KÈM tiền đề đã đính chính: factory mở DB test chứ không phải production; nhãn 'Đã xác minh bởi orchestrator' rời khỏi dòng bảng và được ghi lại như lịch sử chính xác ở mục ## Đính chính WR-05"
  - "WR-02 deferred vì thiếu thông tin (cửa sổ kích hoạt chưa đo, bản sửa đòi token theo lần dispatch qua bindSendCommand), phép đo nằm ở UAT A-13"
  - "Hai mục chờ người dùng quyết (handleStall tính retry cho khách bị huỷ; chữ sai của Success Criterion 4) chỉ được ghi, không sửa"
  - "Không sửa src/: comment trong createQueueService() cũng mang tiền đề sai 'mở DB production' nhưng nằm dưới src/ nên để lại cho người dùng"

patterns-established:
  - "Một khẳng định 'đã xác minh' trong sổ triage mà không kèm số đo là thứ D-05 tồn tại để chặn; khi bị bác thì sửa tại chỗ kèm số đo"

requirements-completed: [OBS-04]

coverage:
  - id: D1
    description: "Slice /health end-to-end của health-ingestion.test.ts chạy trên đúng một store tạm, không mở singleton getStore()"
    requirement: OBS-04
    verification:
      - kind: unit
        ref: "mirror-request/test/health-ingestion.test.ts (13 ca); Tests  13 passed (13)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Cổng nguồn GATE-WR05 đỏ trên bản trước-Task-1 với đúng một tên file và xanh trên bản đã sửa"
    requirement: OBS-04
    verification:
      - kind: command
        ref: "18-09-MEASUREMENTS.md § MUT-WR05-A (git show be929e4…:mirror-request/test/health-ingestion.test.ts)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Sổ triage nói đúng điều đã xảy ra với chín finding, WR-05 được đính chính, WR-02 có lý do và có phép đo ở A-13"
    verification:
      - kind: command
        ref: "GATE-DISP, GATE-A13, GATE-MEA09 (node -e trong 18-09-PLAN.md Task 2 verify)"
        status: pass
    human_judgment: true
    rationale: "Nội dung triage và hai mục chờ-quyết-định cần người dùng đọc và quyết; cổng chỉ kiểm sự hiện diện và các token bắt buộc"
---

# Phase 18 Plan 09: Đính chính WR-05, sổ triage chín finding và sàn xanh cuối phase Summary

**Slice `/health` của `health-ingestion.test.ts` chạy trên một store tạm duy nhất; tiền đề sai của WR-05 (nói test mở DB production) được bác bằng số đo và đính chính tại dòng đã ghi nhầm, WR-02 hoãn có lý do và có hàng A-13, và sàn xanh cuối phase đo lại là server 116 file / 1367 test, Agent 23 file / 310 test.**

## Thời gian

- Bắt đầu 2026-10-08T04:06Z, kết thúc khoảng 04:14Z (~10 phút); 2 task, 4 file (3 sửa, 1 tạo), 0 dòng dưới `src/`.

## Accomplishments

- **Task 1 (`8e2f857`).** `build()` dùng `new QueueService(store)` thay cho `createQueueService(agentServer)`; thêm biến `queue` ở phạm vi `describe`, `afterEach` gọi `queue?.stop()` trước `agentServer?.stop()` và `store?.close()`. Comment viết lại: DB mà factory mở là DB test, vấn đề thật là `store` và `queue` nói về hai DB khác nhau, mtime `-shm` là của cron `*/15` `db:backup`. `GATE-WR05` thêm vào `<verify>` thoát 0 (`3 file goi factory, tat ca deu dat LOCAL_STORE_PATH`).
- **Task 2 (`4c26dcc`).** `18-REVIEW-DISPOSITION.md`: frontmatter `open 4 / fixed 4 / deferred 1`; sáu dòng được viết lại (WR-01, 02, 03, 04, 05; WR-06 và IN-* giữ nguyên chữ); thêm `## Đính chính WR-05` và `## Chờ quyết định của người dùng`. `.planning/UAT-PENDING-v1.1.md`: một dòng thêm vào (`git diff --numstat` → `1 0`), hàng `A-13`, A-9 nguyên vẹn. `18-09-MEASUREMENTS.md`: ba mục, một heading `### MUT-WR05-A`.
- **Phép bác bỏ WR-05 đo lại ở lần chạy này** (không chép từ plan): chạy riêng bản trước-Task-1, ba file production giữ nguyên kích thước và mtime; `test-extension-service.sqlite` xuất hiện ở lần poll thứ 111; `BACKUP_OK …2026-10-08T04-00-02-883Z…` so với mtime `-shm` `04:00:02.882928529`, lệch 1 ms.
- **MUT-WR05-A**: `git show be929e493282f26eeefd80fecd364c9c36e63764:mirror-request/test/health-ingestion.test.ts` khớp `cmp` với bản `.pre` độc lập; `GATE-WR05` đỏ in đúng một tên (`health-ingestion.test.ts`); hoàn tác bằng `git checkout --`, `cmp` với `.fixed` khớp, `git status --short` rỗng. Trong lúc bản bị phá đứng, file test vẫn `13 passed (13)` — test hành vi không bắt được khuyết tật, nên cần cổng nguồn.
- **Sàn xanh** (dòng nguyên văn): `Test Files  116 passed (116)` / `Tests  1367 passed (1367)` (server); `Test Files  23 passed (23)` / `Tests  310 passed (310)` (Agent); hai `tsc --noEmit` rc 0. Bất biến production: `.sqlite` 196608 B, `-wal` 0 B, `find data/backups -type f` = 23.

## Deviations from Plan

None - plan executed exactly as written.

Không có sửa tự động Rule 1-3 và không cổng nào trong `<verify>` của PLAN.md đỏ trên đúng mã mà `<action>` quy định, nên PLAN.md không mang mẫu cổng sai nào. Có bốn chỗ **dự đoán của plan lệch khi đo** (ghi lại, không bẻ cho khớp):

1. Số dòng `queueService.ts:818 → :833` (ack `a local session started…`) nay là `:836 → :851`, và guard `onCommandWriteFailed` `:1318-1332` nay là `:1389-1401` — 18-07 và 18-08 thêm mã phía trên. Disposition và A-13 dùng số hiện hành; các dòng "Ngoài phạm vi" cũ của disposition (18-02/18-05) giữ số dòng lịch sử.
2. Thời gian `677 ms → 379 ms` của plan: đo được `tests 691ms` (trước) so với `348ms` và `425ms` (sau, hai lần chạy). Cùng chiều, cùng cỡ, không phải hằng số.
3. mtime `-shm` mới nhất theo cron là `04:00:02`, không phải `16:00:02` như plan/orchestrator đo lúc khác; cùng quan hệ lệch ≤ 16 ms.
4. Phát hiện ngoài plan: comment trong `createQueueService()` (`queueService.ts`, trên dòng `bindSendCommand`) cũng khẳng định gọi factory trong test là mở DB production — cùng tiền đề sai. Nằm dưới `src/` nên KHÔNG sửa; ghi vào mục `## Đính chính WR-05`.

## Auth Gates

Không có.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt bảo mật mới. T-18-27 (cổng chặn singleton không cô lập) và T-18-28 (nhãn `đã xác minh` sai, `deferred` không lý do) được giảm bằng `GATE-WR05` và `GATE-DISP`.

## Việc chờ người dùng

- `handleStall` tính một retry cho ack `a local session started while waiting for the start screen` (`queueService.ts:836 → :851`) — khách bị người đi ngang huỷ có đáng bị tính retry không.
- Success Criterion 4 của ROADMAP (dòng 1096 và 916) nói `/display` giữ allow-list; `grep -rniE "whitelist|allowlist|remoteAddress|req\.ip" dslrbooth-agent/src` rc 1 — Agent không có allow-list.
- A-13 (đo cửa sổ WR-02) và các hàng A-9..A-12 còn chờ truy cập booth/service sống.
- `.planning/state.json` (M) và `.planning/milestone.lock` (??) do GSD ghi, đã bẩn từ trước, KHÔNG revert.

## Self-Check: PASSED

File: `health-ingestion.test.ts`, `18-09-MEASUREMENTS.md`, `18-REVIEW-DISPOSITION.md`, `UAT-PENDING-v1.1.md` đều có; commit `8e2f857` và `4c26dcc` đều có; `git diff --name-only be929e4..HEAD` không chứa đường dẫn `src/` nào; `GATE-WR05`, `GATE-DISP`, `GATE-MEA09`, `GATE-A13`, `GATE-PROD` đều thoát 0.
