<!-- Bản sao nguyên văn của 18-REVIEW-DISPOSITION.md và 18-REVIEW.md trước lượt code review lại ngày 2026-10-12 (commit gốc: 2e055db). Lượt review lại được giới hạn vào mirror-request/src/queue/queueService.ts. Giữ file này vì reviewer đánh số finding theo từng báo cáo, nên các ID WR-xx/IN-xx của bản mới KHÔNG trỏ cùng finding với bản này. -->
---
phase: 18-agent-transport
source: 18-REVIEW.md
review_status: issues_found
recorded: 2026-10-06
findings:
  critical: 0
  warning: 6
  info: 3
  total: 9
dispositions:
  open: 4
  fixed: 4
  deferred: 1
  rejected: 0
---

# Phase 18 — Code Review Disposition

Một dòng cho mỗi finding của `18-REVIEW.md`. Mặc định là `open` — tức đã được nhìn
thấy và ghi nhận, **chưa** được xử lý. Mục đích của sổ này là để một finding đã
triage phân biệt được với một finding bị quên, vì bản thân các con số đếm trong
REVIEW.md chỉ nói có bao nhiêu finding, không nói điều gì đã xảy ra với từng cái.

Code review là advisory — nó không chặn Phase 18. Không finding nào là Critical.

## Dispositions

| ID | Severity | Tóm tắt | Disposition | Ghi chú |
|----|----------|---------|-------------|---------|
| WR-01 | Warning | Clamp AGT-09 bỏ nhầm `session_end` của chính khách hiện tại khi outbox gửi lại | `fixed` | **Sửa ở `18-07-PLAN.md`.** Mốc tham chiếu của phép kẹp đổi sang đồng hồ BOOTH của `session_start` đã mở attempt đang mở (`attemptOpenedBoothAt`), với `booth_state.updated_at` làm đường lui khi mốc rỗng (restart xoá RAM). Nguyên nhân gốc đã xác minh: `sessionAcked` gọi `store.setBoothCurrentJob(jobId)` đẩy `updated_at` lên hiện tại, nên `session_end` replay đi liền sau mang timestamp gốc cũ hơn dung sai 5000 ms bị bỏ nhầm → attempt không đóng, busy timer hết hạn, khách bị tính một retry. Phủ bằng sáu ca mới (Test 12-17) trong `queue-stale-session-end.test.ts` và bốn mutation `MUT-WR01-A..D` (`18-07-MEASUREMENTS.md`). Dung sai 5000 ms vẫn `[ASSUMED]`, đo ở UAT A-9. |
| WR-02 | Warning | Guard của `onCommandWriteFailed` nhận diện job, không nhận diện lần dispatch | `deferred` | **Hoãn ở `18-09-PLAN.md` do THIẾU THÔNG TIN, không phải do thấy khó.** Lỗi ghi socket tới trễ có thể requeue nhầm một lần dispatch mới của cùng jobId (guard hôm nay ở `onCommandWriteFailed`, `queueService.ts:1389-1401`, nhận diện *job* chứ không nhận diện *lần dispatch*). Bản sửa đòi luồn một token theo lần dispatch qua seam `bindSendCommand` mà 18-03 vừa dựng và verifier vừa xác minh; còn cửa sổ kích hoạt — một callback lỗi của `ws.send` tới MUỘN hơn một lần re-dispatch của cùng jobId — chưa bao giờ được đo, và `agentServer.ts` tự khai ca TCP nửa mở là ngoài phạm vi, giao cho watchdog heartbeat. Cần một phép đo TRƯỚC khi được plan lại: ghi ở `.planning/UAT-PENDING-v1.1.md` hàng `A-13`. |
| WR-03 | Warning | `onCommandWriteFailed` chạy trong callback `ws.send` không `try/catch`, `src/` không có handler `uncaughtException` | `fixed` | **Sửa ở `18-08-PLAN.md`.** `try`/`catch` quanh `onWriteFailed?.(err)` trong callback `ws.send` cộng một dòng `logger.error` khi nó ném (`9df0dcc`). `src/` vẫn KHÔNG có handler `uncaughtException` — có chủ ý, là một quyết định vận hành riêng, không thuộc phạm vi finding này. |
| WR-04 | Warning | Không kiểm generation giữa `await sleep` và `startSession` kế tiếp | `fixed` | **Sửa ở `18-08-PLAN.md`.** `commands.ts` kiểm lại generation của phiên cục bộ sau `await sleep` và trước `startSession` kế tiếp (`bed3416`). Một assertion cũ đổi CÓ CHỦ Ý: ca `aborts when a walk-up guest starts locally during the wait` của `command-retry-until-ready.test.ts` (nay ở dòng 84) từ hai lần gọi `startSession` xuống một — assertion cũ chính là hành vi lỗ hổng. Thêm một khẳng định mới về `deps.sleep`. |
| WR-05 | Warning | Test mới `health-ingestion.test.ts:144` gọi `createQueueService(agentServer)` không cô lập store | `fixed` | **Sửa ở `18-09-PLAN.md`, kèm tiền đề đã ĐÍNH CHÍNH — xem `## Đính chính WR-05` bên dưới.** Finding gốc nói file này mở DB production và làm `-shm` mtime dịch; cả hai mệnh đề đã bị đo bác bỏ (`vitest.config.ts` ghim `LOCAL_STORE_PATH` vào file `test-…`; mtime `-shm` là của cron `db:backup`). Khuyết tật THẬT nhỏ hơn: `build()` dựng `QueueService` trên singleton `getStore()` trong khi `createApp` nhận một `store` tạm khác. Nay `build()` dùng `new QueueService(store)` (`8e2f857`), và cổng nguồn `GATE-WR05` giữ cho nó không tái phát. File này là file thứ ba gọi factory; 18-01 là plan đã thêm nó. |
| WR-06 | Warning | `dslrbooth-agent/README.md:129` vẫn ghi `0.0.0.0:3001` | `closed` | **Đã xác minh.** Trái với AGT-12 sau `branch-a-loopback`. `NFR-3.3` trong `dslrbooth-agent/.planning/requirements.md` cũng cũ như vậy. Thuộc loại tài liệu — Phase 19 sở hữu DOC-02/DOC-04. **Đã đóng ở `19-01-PLAN.md`:** README và hàng `NFR-3.3` nay ghi `127.0.0.1`, và mục tiêu `Configurable` của `NFR-3.3` đã bỏ vì Agent không có khoá bind-host nào. **Đính chính nhãn:** nhãn "DOC-02/DOC-04" ở trên (giữ nguyên làm lịch sử) là sai theo `.planning/REQUIREMENTS.md` — DOC-02 là bảng retention, DOC-04 là bảng chuỗi lỗi. WR-06 là một việc bàn giao không đánh số từ `18-UAT.md` mục 4, không phải một yêu cầu DOC. |
| IN-01 | Info | `lastEventAt` ghi cả với event bị lọc, trái mô tả của chính field | `open` | — |
| IN-02 | Info | Drift gate chỉ nhận dạng `eventType === '<literal>'` | `open` | Một nhánh viết bằng cú pháp khác có thể lọt qua cổng chống lệch của AGT-11. |
| IN-03 | Info | Danh sách `['']` qua được validate nhưng không khớp event thật nào | `open` | Fail-open vẫn an toàn (không mất event), chỉ là validate chưa chặt. |

## Đính chính WR-05

Dòng WR-05 của bản disposition đầu tiên mang nhãn `Đã xác minh bởi orchestrator` cho hai
mệnh đề: (1) `health-ingestion.test.ts:144` mở DB **production**; (2) đó là nguyên nhân
`-shm` mtime dịch sau mỗi lần chạy suite. **Cả hai đều sai**, và nhãn `Đã xác minh bởi
orchestrator` là một khẳng định sai — nó trông như bằng chứng mà không phải. Đây đúng là
kiểu hỏng mà CONTEXT.md D-05 tồn tại để chặn: đọc mã rồi kết luận, thay vì đo. Cổng
`GATE-DISP-5/-6` của 18-09 chỉ soi DÒNG BẢNG, nên đoạn này được phép trích lại nguyên văn
nhãn đó như lịch sử chính xác; nhãn phải rời khỏi dòng bảng, không phải rời khỏi tài liệu.

Phép đo bác bỏ (18-09, 2026-10-08; số liệu đầy đủ ở `18-09-MEASUREMENTS.md`):

1. **Khoá env ghim DB test.** `mirror-request/vitest.config.ts:16` đặt
   `LOCAL_STORE_PATH: './data/test-extension-service.sqlite'` cho MỌI test, và
   `src/config.ts:316` (`get('LOCAL_STORE_PATH') ?? './data/extension-service.sqlite'`)
   chỉ rơi về đường production khi khoá đó vắng. Nên `createQueueService(agentServer)`
   mở DB TEST.
2. **Ba file production không đổi.** Chạy riêng bản `health-ingestion.test.ts` trước-Task-1
   (sha `be929e493282f26eeefd80fecd364c9c36e63764`): `data/extension-service.sqlite`
   (196608 byte), `-shm` (32768 byte) và `-wal` (0 byte) giữ NGUYÊN kích thước và NGUYÊN
   mtime trước/sau. Trong lúc chạy, `data/test-extension-service.sqlite` (cùng `-shm`,
   `-wal`) XUẤT HIỆN — đó là file factory thật sự mở; `test/global-teardown.ts` xoá nó
   sau đó vì kiểm tiền tố `test-` bằng `startsWith` trên basename.
3. **mtime `-shm` là của cron, không phải của suite.** crontab có
   `*/15 * * * * … npm --prefix mirror-request run db:backup` (OPS-04). Lần đo này:
   `logs/db-backup.log` ghi `BACKUP_OK …extension-service.2026-10-08T04-00-02-883Z.sqlite 196608`
   và mtime của `-shm` là `04:00:02.882928529` — lệch 1 ms. (Lúc lập plan, cùng quan hệ đo
   được ở `2026-10-06T16-00-02-868Z` so với `16:00:02.867`; orchestrator đo lại ở
   `16-30-03-765Z` so với `16:30:03.781`, lệch 16 ms.) Suite không liên quan.
4. **Hai file kia, và `phase8-cutover-readiness`, đã cô lập.** `cms-upload-boundary.test.ts:36`,
   `cms-upload-ip-order.test.ts:35` và `phase8-cutover-readiness.test.ts:31` đều gán
   `process.env.LOCAL_STORE_PATH` trong một khối `vi.hoisted` chạy TRƯỚC import.

Khuyết tật THẬT còn lại, nhỏ hơn: `build()` dựng một `LocalStore` tạm rồi gọi
`createQueueService(agentServer)`, nên `createApp` nhận một `store` và một `queue` nói về
hai cơ sở dữ liệu khác nhau, và singleton `getStore()` không bao giờ được đóng. Sửa bằng
`new QueueService(store)` (commit `8e2f857`). Cổng nguồn `GATE-WR05` (mọi file test gọi
`createQueueService(` phải đặt `process.env.LOCAL_STORE_PATH`) biến sự trùng hợp cấu hình
của `vitest.config.ts` thành một bất biến có người canh; đỏ trên bản trước-Task-1 với đúng
một tên file (`MUT-WR05-A`).

Một điều đáng ghi thêm: comment trong `createQueueService()` (`queueService.ts`, trên dòng
`bindSendCommand`) cũng nói rằng gọi factory trong test là mở DB production. Nó chung một
tiền đề sai, nằm dưới `src/`, và 18-09 không được phép sửa `src/` — để lại cho người dùng.

## Chờ quyết định của người dùng

Hai mục không ai được tự quyết trong một plan; chúng được ghi tên ở đây để không bị gộp
lặng vào finding nào.

**(a) `handleStall` tính một retry cho khách bị người đi ngang huỷ.** `onAgentAck` chỉ
định tuyến ack theo `/not on the start screen/i` (`queueService.ts:836`). Ack
`a local session started while waiting for the start screen` KHÔNG khớp, nên rơi xuống
nhánh `else` và gọi `handleStall(jobId, 'agent_nak', reason)` (`queueService.ts:851`) —
tức một khách bị người đi ngang huỷ phiên bị tính một retry. AGT-08 và WR-04 đều làm ack
này xảy ra thường hơn. (Số dòng ở đây đã dịch từ `818`/`833` của 18-02 và 18-05 vì 18-07
thêm mã phía trên.) KHÔNG sửa ở vòng này: câu hỏi cần trả lời là một khách bị huỷ như vậy
có đáng bị tính retry không.

**(b) Success Criterion 4 của ROADMAP nói sai sự thật.** Mệnh đề `/display` giữ allow-list
(ROADMAP.md, Phase 18, tiêu chí 4) sai về thực tế:
`grep -rniE "whitelist|allowlist|remoteAddress|req\.ip" dslrbooth-agent/src` trả **rc 1**,
không một dòng — Agent không có allow-list IP nào; `DISPLAY_IP_WHITELIST` là của service,
không phải của Agent. Sửa chữ của ROADMAP là quyết định của người dùng, không phải một
task của plan nào.

## Ngoài phạm vi, đã loại trước khi review

Sáu mục sau được nêu cho reviewer là out-of-scope vì đã biết và đã ghi ở nơi khác;
chúng **không** phải finding của lượt này và không có dòng ở bảng trên:

- `viewHealthProbe.ts` thiếu guard `DB_USER` rỗng — audit L7, ROADMAP Backlog
- `OPS-RUNBOOK.md` cũ — Phase 19 sở hữu DOC-02/DOC-04
- Ack `a local session started while waiting for the start screen` không khớp
  `/not on the start screen/i` ở `queueService.ts:818` → `handleStall` ở 833 tính một
  retry cho khách bị người đi ngang huỷ. Đã ghi ở 18-02 và 18-05 cho người dùng quyết.
- Test có sẵn mở DB production (nay WR-05 cho thấy có cả một test **mới**)
- `crypto.randomUUID` dưới target `pkg` node18 chưa kiểm — `build:exe` cố ý không chạy
- ~15,3% UUID mất chữ số qua `mask()` trong log server — thay đổi legibility đã chấp nhận

## Bảy chỗ reviewer soi kỹ và xác nhận ĐÚNG

Ghi lại để lần sau không phải soi lại:

- `dbPoller.ts` — hai điểm stamp đều trong `doPoll()`, nhánh `records.length === 0` vẫn stamp, không chỗ nào suy sức khoẻ từ `db_poll_cursor.updated_at`
- `healthRoute.ts` — `warnings.push` nằm **trên** khối `return`, nên `status` đổi đúng
- `liveConfig.ts` — `assignDerived` từ chối mảng rỗng, `null`, không phải mảng, phần tử không phải chuỗi; frame xấu sau frame tốt vẫn giữ danh sách tốt; nhánh `default` kiểu `never` có hiệu lực với `tsc`
- `agent.ts` — thứ tự trong `onEvent` đúng: reset display `session_end` → bump generation → bộ lọc AGT-11 → outbox
- `commands.ts` — snapshot generation lấy trước `await closeDisplay()`, và lấy riêng cho từng command
- `triggers/server.ts` — `server.on('error')` đăng ký cùng khối đồng bộ với `listen`
- Clamp AGT-09 — chỉ đọc store khi `timestamp` là số hữu hạn, và chỉ trong nhánh `session_end`

Ba Hard rule của `mirror-request/CLAUDE.md` không bị vi phạm.
