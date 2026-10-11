---
phase: 19-docs-runbook-cleanup
verified: 2026-10-11T12:55:00Z
status: gaps_found
score: 7/8 must-haves verified
covered_files:
  - .planning/phases/19-docs-runbook-cleanup/19-01-PLAN.md
  - .planning/phases/19-docs-runbook-cleanup/19-01-SUMMARY.md
  - .planning/phases/19-docs-runbook-cleanup/19-02-PLAN.md
  - .planning/phases/19-docs-runbook-cleanup/19-02-SUMMARY.md
  - .planning/phases/19-docs-runbook-cleanup/19-03-PLAN.md
  - .planning/phases/19-docs-runbook-cleanup/19-03-SUMMARY.md
  - .planning/phases/19-docs-runbook-cleanup/19-04-PLAN.md
  - .planning/phases/19-docs-runbook-cleanup/19-04-SUMMARY.md
  - .planning/phases/19-docs-runbook-cleanup/19-05-PLAN.md
  - DEPLOYMENT.md
  - dslrbooth-agent/.planning/requirements.md
  - dslrbooth-agent/README.md
  - mirror-request/docs/OPS-RUNBOOK.md
  - web-slide/package.json
  - web-slide/retired.js
covered_digest: "v2:sha256:061c630ddfba67bc9610621cd0bcd88c68c89b7dfd2bb592f8ca9cbeccaff755"
behavior_unverified: 0
overrides_applied: 0
gaps:
  - truth: "Các tài liệu vận hành sống mà phase này đã sửa nói đúng điều hệ thống làm, không mâu thuẫn với runbook mà chính phase viết (mục tiêu phase: 'tài liệu nói đúng điều đã đo')"
    status: failed
    reason: "CR-01 (19-REVIEW.md, disposition open): DEPLOYMENT.md dòng 24 và dòng 201 vẫn bảo vận hành đặt NOTIFY_WEBHOOK_URL rỗng. Đã xác nhận trong mã: NOTIFY_WEBHOOK_URL rỗng => notificationService bỏ qua mọi thông báo (notificationService.ts:63) và /health báo 'no photo is being delivered to anyone' (healthRoute.ts:206-210). Runbook §12 do plan 19-01 viết nói đúng ngược lại. Hai dòng sai có từ commit 43f532b (2026-08-20), tức có trước phase, nhưng Phase 19 đã sửa DEPLOYMENT.md ở sáu chỗ khác (header, §3 BOOTH_RELEASE_TIMEOUT_MS, §9, §12) và để lại hai dòng này."
    artifacts:
      - path: "DEPLOYMENT.md"
        issue: "dòng 24 ('NOTIFY_WEBHOOK_URL đã để trống') và dòng 201 ('Đặt NOTIFY_WEBHOOK_URL= (trống)') dẫn tới hệ thống chụp được ảnh nhưng không khách nào nhận ảnh"
    missing:
      - "Sửa DEPLOYMENT.md:24 và :201 theo đề xuất trong 19-REVIEW.md CR-01 (NOTIFY_WEBHOOK_URL là kênh giao ảnh cho khách, không để trống; ALERT_WEBHOOK_URL là khoá riêng, không fallback)"
      - "Thêm NOTIFY_WEBHOOK_URL / ALERT_WEBHOOK_URL vào bảng 'không có fail-fast' (§3) và checklist §12 của DEPLOYMENT.md"
      - "Cập nhật 19-REVIEW-DISPOSITION.md: CR-01 từ open sang fixed"
deferred:
  - truth: "DOC-01 nửa trên booth: phiên bản dslrBooth chạy thật được ghi vào tài liệu thay cho marker hoãn MEA-01 ở bốn chỗ S1-S4"
    addressed_in: "19-05-PLAN.md (cùng Phase 19, hoãn có chủ ý; bị chặn bởi Phase 13 MEA-01)"
    evidence: "13-MEASUREMENTS.md dòng 20 vẫn là 'Phiên bản dslrBooth: CHƯA ĐO'; 19-05-PLAN.md autonomous:false, Task 1 blocking-human; ROADMAP hàng tiến độ '4/5 | Complete (DOC-01, DOC-03 một nửa - chờ MEA-01)'; hàng UAT A-14"
  - truth: "DOC-03 dòng pin phiên bản dslrBooth trong runbook §14 mang số đo thật"
    addressed_in: "19-05-PLAN.md (như trên)"
    evidence: "OPS-RUNBOOK.md:2593 'Pinned dslrBooth version: CHƯA ĐO (MEA-01)'"
human_verification:
  - test: "Đọc OPS-RUNBOOK §2 như một người vận hành đang dọn đĩa (coverage D6 của 19-03)"
    expected: "Biết ngay bảng nào chiếm chỗ, chạy lệnh nào (lệnh kiểm tra chỉ đọc), đoạn retention không đọc như lời hứa mã đang giữ (không gì lên lịch chạy db:retention), và mục 'What Phases 15 and 16 will invalidate here' đọc như một bàn giao chứ không phải một khẳng định về hành vi hiện tại"
    why_human: "Độ dễ đọc và giọng điệu của một lời dự báo; không probe nào khẳng định được. Plan gán rõ cho người (human_judgment: true)"
  - test: "Đọc đoạn 'With Retake OFF, the behaviour is unmeasured' ở OPS-RUNBOOK §14 (coverage D4 của 19-04)"
    expected: "Đọc như một bản tường trình trung thực về cấu hình chưa ai thử, không phải khuyến nghị đội lốt câu rào đón; bốn sự thật bất lợi đọc như sự thật chứ không như chú thích cuối trang"
    why_human: "Giọng điệu (giả định A4, rủi ro trung bình). Probe giới hạn theo đoạn chỉ chứng minh câu thừa nhận có mặt, không chứng minh nó được đọc ra sao"
  - test: "Đọc các khối 'Đính chính 2026-10-11' ở 07-EVIDENCE, 11-RESEARCH-OPERATOR, REFERENCE §7.4 và hàng UAT A-14 (coverage D5 của 19-02)"
    expected: "Khối đính chính đọc như sự sửa lại niềm tin cũ của chính dự án, không khẳng định hành vi /api/cancel trước v8.3.0 như sự thật, và A-14 đủ rõ để một người lạ đứng ở booth làm theo"
    why_human: "Giọng điệu và độ rõ của một dòng sổ; plan 19-02 đánh dấu human_judgment: true (mục bổ sung, không nằm trong hai mục orchestrator giao)"
  - test: "Đọc đoạn 'npm start in web-slide is guarded; node server.js is not' ở OPS-RUNBOOK §12 (coverage D2 của 19-01)"
    expected: "Người vận hành hiểu giới hạn của guard (đường node server.js và unit systemd mẫu vẫn khởi động được app đã ngưng), và cân nhắc IN-02 của review (supervisor Restart=always sẽ restart-loop và in lại cảnh báo)"
    why_human: "Cách người đọc hiểu; plan 19-01 đánh dấu human_judgment: true (mục bổ sung)"
---

# Phase 19: Docs, Runbook & Cleanup — Báo cáo xác minh

**Mục tiêu phase:** Runbook và các tài liệu bằng chứng nói đúng điều đã đo, kể cả những chỗ bất lợi, và `web-slide` không thể bị `npm start` bằng tay. Không REQ nào viết mã sản phẩm.
**Xác minh lúc:** 2026-10-11T12:55:00Z
**Trạng thái:** gaps_found (một khoảng trống nhỏ về tài liệu, sửa được bằng vài dòng; cộng bốn mục chờ người đọc; cộng nửa trên booth của DOC-01/DOC-03 hoãn có chủ ý)
**Xác minh lại:** Không, đây là lần xác minh đầu tiên

## Kết luận ngắn

Bốn plan đã chạy (19-01 đến 19-04) đạt các tiêu chí thành công của ROADMAP trong phạm vi nửa ngoài-booth. Tôi tự kiểm lại từng tiêu chí trên mã và tài liệu thật, không dựa vào SUMMARY. Tất cả khớp. Trạng thái yêu cầu cuối cùng là trạng thái trung thực chứ không phải trạng thái tiện lợi.

Nhưng tôi không ghi `passed`, vì mục tiêu phase nói tài liệu phải nói đúng, và hai dòng trong `DEPLOYMENT.md` (CR-01 của review) vẫn bảo vận hành làm điều khiến không khách nào nhận ảnh. Hai dòng đó sai từ trước phase, nhưng phase này đã sửa sáu chỗ khác của cùng file và chính runbook §12 do phase viết nói ngược lại. Đây là BLOCKER theo nghĩa mục tiêu phase, nhưng không phải thất bại của bất kỳ tiêu chí ROADMAP nào trong bốn tiêu chí.

## Goal Achievement

### Observable Truths

| # | Truth | Trạng thái | Bằng chứng |
|---|-------|-----------|-----------|
| 1 | SC1 (DOC-01, nửa ngoài-booth): không tài liệu sống nào còn khẳng định release notes liệt kê `/api/cancel` ở v8.2.0; mỗi nơi mang chú thích có ngày, trích URL vendor, và ghi phiên bản chạy thật trên booth bằng marker hoãn | ✓ VERIFIED | Tôi tự gọi `curl` tới trang vendor hôm nay: `v8.3.0` chứa "Booth API's /api/cancel command now works correctly", `v8.2.0` không chứa; câu "cancel button now appears during photo review" nằm ở v8.2.0. `DEPLOYMENT.md:503-509` và `:618-620` trích URL, ngày 2026-10-11 và marker. `11-RESEARCH-OPERATOR.md:22-23` và `07-EVIDENCE:244` mang chú thích có ngày. `git diff --numstat c424cc1 HEAD`: 07-EVIDENCE 17/0, 11-RESEARCH-OPERATOR 6/0, REFERENCE 34/0 (không xoá dòng nào của bản ghi lịch sử). Các lần xuất hiện còn lại của "v8.2.0 + cancel" trong ROADMAP:911/1025/1129/1132 và REQUIREMENTS:148/231 đều giữ nguyên mệnh đề gốc kèm "Đính chính 2026-10-11" cùng đoạn. Marker xuất hiện đúng 4 lần ngoài thư mục Phase 13/19, đúng slot S1-S4 |
| 2 | SC2 (DOC-02): bảng retention §2 có một hàng cho mỗi bảng trong tám bảng tăng trưởng; `agent_event_replay` mô tả là bị purge, không vô hạn | ✓ VERIFIED | `OPS-RUNBOOK.md:79-` có đủ tám hàng năm cột, cột cuối là định danh trong mã. Đối chiếu độc lập: `localStore.ts` có 14 câu `CREATE TABLE IF NOT EXISTS` đặt tên; 8 bảng tăng trưởng đều có hàng, 6 bảng còn lại nằm trong dòng "bounded by design". `agentServer.ts:17,27` là `60*60*1000` và `48*60*60*1000`, khớp "48 hours, purged hourly". `grep "DELETE FROM" localStore.ts` ra 9 câu trên 8 bảng, khớp câu "nine delete paths over eight tables"; script retention chạm 5 bảng (`pending_print`, `notification_record`, `queue_job`, `processed_id`, `registration`), khớp "reaches five of them". Dấu `As of 7c674fb` phân giải được. Phase 15/16 chưa xây, runbook đánh dấu `NOT SHIPPED` và có mục bàn giao thay vì giả vờ |
| 3 | SC3 (DOC-04): bảng chuỗi lỗi `/api/start` có ba chuỗi vendor cộng bốn chuỗi đo ở production, kèm cách đọc | ✓ VERIFIED | `OPS-RUNBOOK.md` §6 có 12 hàng. REFERENCE §1.2:61-63 liệt kê đúng ba chuỗi vendor. Cột "charges retry" tôi kiểm lại bằng mã: `queueService.ts:836` dùng `/not on the start screen/i`, khớp thì `requeueNoRetry`, không khớp thì `handleStall('agent_nak')`; ngưỡng 8, hold 10 s nhân đôi tới 60 s (`:837-848`) khớp. `SESSION_MAX_RETRIES` mặc định 2 (`config.ts:197`), `retries > sessionMaxRetries` (`queueService.ts:388`). Chuỗi do Agent viết `a local session started while waiting for the start screen` có thật ở `dslrbooth-agent/src/commands.ts:90`. `booth_busy_timeout` có trong bảng `stall_reason` là giá trị thứ tư |
| 4 | SC3 (DOC-03), phần đã làm: runbook nói thẳng mô hình attempt chỉ chạy khi Retake BẬT, vendor không tài liệu hoá, và kể các sự thật bất lợi | ✓ VERIFIED (phần này) | `OPS-RUNBOOK.md:2568-2597`: "The Retake button must be ON, on every booth", "The vendor does not promise any of it", bốn sự thật bất lợi (không có assertion runtime, cổng năm kịch bản chưa chạy, phiên bản booth chưa biết, vendor đổi hành vi liên quan retake ở ba bản). Bảng v8.1.28/v8.2.0/v8.3.1 tôi đối chiếu với trang vendor hôm nay: câu trích khớp. Runbook không lặp lại sự gán nhầm v8.1.26. Phần pin phiên bản: xem mục Deferred |
| 5 | SC4 (DOC-05): `cd web-slide && npm start` in cảnh báo và thoát mã 1; source vẫn nằm trong git | ✓ VERIFIED | Tôi tự chạy: `npm start` in banner của npm rồi một dòng stderr "web-slide is retired and was NOT started…", `rc=1`. Không có listener trên :3000, `git status web-slide` sạch. `package.json` chỉ đổi `scripts.start` (`node server.js` thành `node retired.js`). `retired.js` không `require` gì, không `listen`. `server.js` còn nguyên (D-08). Giới hạn (đường `node server.js` không bị chặn) được nói trong runbook §12 |
| 6 | Trạng thái yêu cầu cuối cùng là trạng thái trung thực: DOC-02, DOC-04, DOC-05 đã tick; DOC-01 và DOC-03 chưa tick, mỗi cái gọi tên hàng UAT `A-14` và `19-05` | ✓ VERIFIED | `REQUIREMENTS.md:231` `[ ] DOC-01`, `:232` `[x] DOC-02`, `:233` `[ ] DOC-03`, `:234` `[x] DOC-04`, `:235` `[x] DOC-05`. Dòng DOC-01 và DOC-03 đều ghi `A-14` và `19-05-PLAN.md`. ROADMAP hàng tiến độ `4/5 | Complete (DOC-01, DOC-03 một nửa - chờ MEA-01)`, plan `19-05` còn `[ ]`. Marker không bị thay bằng số bịa: `13-MEASUREMENTS.md:20` vẫn là "CHƯA ĐO". Hàng UAT `A-14` có thật. Việc không tick là trung thực; việc tick DOC-02 cũng đúng với câu chữ đã đính chính của nó |
| 7 | Phase không đụng mã sản phẩm | ✓ VERIFIED | `git diff --stat c424cc1 HEAD -- mirror-request/src mirror-request/test dslrbooth-agent/src dslrbooth-agent/test` rỗng. Tập file đổi từ `c424cc1` ngoài `.planning/phases/19-*` gồm đúng tài liệu và `web-slide/{package.json,retired.js}`. Không có `TBD/FIXME/XXX/TODO/HACK` trong các dòng thêm. `alert-channel-isolation.test.ts` chạy riêng: 9/9 xanh trong 3,2 s (xác nhận lỗi timeout khi chạy cả bộ là do tải); `mirror-request` và `dslrbooth-agent` typecheck exit 0 |
| 8 | Mục tiêu phase: các tài liệu vận hành sống mà phase đã sửa không mâu thuẫn với runbook và không hướng dẫn cấu hình làm hỏng chức năng | ✗ FAILED | Xem Gaps. `DEPLOYMENT.md:24` và `:201` còn bảo để `NOTIFY_WEBHOOK_URL` trống |

**Điểm:** 7/8 truth đạt. Không truth nào là hành vi phụ thuộc trạng thái (state transition) mà thiếu bài kiểm; cột retry của §6 là một khẳng định về mã và tôi đã đối chiếu thẳng với regex và `handleStall`.

### Deferred Items (hoãn có chủ ý, không phải thất bại)

| # | Mục | Nơi xử lý | Bằng chứng |
|---|-----|-----------|------------|
| 1 | DOC-01 nửa trên booth: ghi phiên bản dslrBooth thật thay marker ở S1-S4 | `19-05-PLAN.md` (hàng UAT A-14) | `13-MEASUREMENTS.md:20` còn "CHƯA ĐO"; Phase 13 chưa chạy; 19-05 là `autonomous: false` với Task 1 chặn người |
| 2 | DOC-03 dòng pin trong runbook §14 | `19-05-PLAN.md` | `OPS-RUNBOOK.md:2593` còn marker; lời giải thích ngay dưới nói "placeholder for a measurement and not a measurement" |

Hai mục này nằm trong cùng phase (Step 9b áp dụng lỏng), nhưng orchestrator đã chỉ rõ chúng hoãn theo thiết kế và tôi xác nhận bằng bằng chứng ở trên. Chúng không làm hạ trạng thái. Hai ô DOC-01/DOC-03 phải giữ `[ ]` cho tới khi 19-05 chạy; điều đó đang đúng.

### Required Artifacts

| Artifact | Kỳ vọng | Trạng thái | Chi tiết |
|----------|---------|-----------|----------|
| `web-slide/retired.js` | Guard in cảnh báo, exit 1 | ✓ VERIFIED | Tự chạy, rc=1 |
| `web-slide/package.json` | `scripts.start` trỏ `retired.js` | ✓ VERIFIED | Diff chỉ một dòng |
| `mirror-request/docs/OPS-RUNBOOK.md` §2, §6, §12, §14 | Viết lại theo mã | ✓ VERIFIED | 14 mục `## ` còn nguyên; đối chiếu mã ở trên |
| `DEPLOYMENT.md` | Sàn phiên bản có URL, ngày, marker | ⚠️ một phần | Các sửa của phase đúng; còn hai dòng sai cũ (CR-01) |
| `07-EVIDENCE`, `11-RESEARCH-OPERATOR`, REFERENCE §7.4 | Chú thích chỉ thêm | ✓ VERIFIED | numstat n/0 |
| `UAT-PENDING-v1.1.md` hàng `A-14` | Sổ điền lại | ✓ VERIFIED | Dòng 28 |
| `19-01..04-MEASUREMENTS.md` | Sổ bằng chứng, mutation | ✓ VERIFIED (tồn tại, nội dung nhất quán với kiểm tra độc lập của tôi) | Tôi không chạy lại các mutation |

### Key Link Verification

| Từ | Đến | Cách | Trạng thái |
|----|-----|------|-----------|
| `retired.js` | runbook §12 "The cutover: retiring `web-slide`" | tham chiếu trong thông báo | ✓ WIRED (tiêu đề có ở dòng 2010 khu vực §12) |
| Cột retry §6 | `onAgentAck` regex | gate suy từ mã | ✓ WIRED (tôi đối chiếu tay) |
| REQUIREMENTS DOC-01/03 | hàng `A-14` và `19-05-PLAN.md` | tên trong câu | ✓ WIRED |
| Marker S1-S4 | 19-05 backfill | tìm trên cây git đã track | ✓ 4 chỗ khớp danh sách |

### Data-Flow Trace (Level 4)

Không áp dụng: phase tài liệu, không có giá trị render động.

### Behavioral Spot-Checks

| Hành vi | Lệnh | Kết quả | Trạng thái |
|---------|------|---------|-----------|
| `npm start` web-slide | `cd web-slide && npm start; echo $?` | stderr "…retired and was NOT started…", rc=1 | ✓ PASS |
| Không bind cổng | `ss -ltn \| grep :3000` | 0 | ✓ PASS |
| Vendor `/api/cancel` ở v8.3.0, không ở v8.2.0 | `curl` hai trang | v8.3.0 có, v8.2.0 không | ✓ PASS |
| Bộ test cô lập | `vitest run test/alert-channel-isolation.test.ts` | 9/9 | ✓ PASS |
| Typecheck | `npm run typecheck` (cả hai dự án) | exit 0 | ✓ PASS |
| Không đổi mã sản phẩm | `git diff c424cc1 HEAD -- <src,test của cả hai>` | rỗng | ✓ PASS |

### Probe Execution

Phase không khai báo `scripts/*/tests/probe-*.sh`; các probe của phase là các đoạn `node -e` nhúng trong PLAN (khai báo, đã chạy bởi executor và ghi vào sổ). Tôi thay bằng kiểm tra độc lập ở trên thay vì chạy lại chúng. Bước 7c: SKIPPED (không có file probe `.sh` được khai báo).

### Requirements Coverage

| Requirement | Plan | Mô tả | Trạng thái | Bằng chứng |
|-------------|------|-------|-----------|-----------|
| DOC-01 | 19-02 (nửa ngoài), 19-05 (nửa booth) | Claim `/api/cancel` | ◐ nửa ngoài ✓ SATISFIED; nửa booth DEFERRED | Truth 1; ô `[ ]` đúng |
| DOC-02 | 19-02 (câu chữ), 19-03 (bảng) | Bảng retention tám bảng | ✓ SATISFIED | Truth 2; ô `[x]` đúng |
| DOC-03 | 19-04 (nửa), 19-05 (pin) | Retake BẬT, không vendor, pin | ◐ hai phần ba ✓; pin DEFERRED | Truth 4; ô `[ ]` đúng |
| DOC-04 | 19-04 | Chuỗi lỗi `/api/start` | ✓ SATISFIED | Truth 3; ô `[x]` đúng |
| DOC-05 | 19-01 | `npm start` web-slide | ✓ SATISFIED | Truth 5; ô `[x]` đúng |

Cả năm ID đều có trong frontmatter PLAN và trong REQUIREMENTS.md. Không có ID mồ côi: REQUIREMENTS ánh xạ DOC-01..05 vào Phase 19 và không REQ nào khác trỏ vào phase này. Hàng gộp `DOC-01..05 | 19 | Pending` trong bảng truy vết vẫn đúng với hai nửa chưa xong; đây là hàng gộp mà công cụ không tách được.

### Anti-Patterns Found

| File | Dòng | Mẫu | Mức | Tác động |
|------|------|-----|-----|---------|
| `DEPLOYMENT.md` | 24, 201 | Hướng dẫn mâu thuẫn runbook §12 (CR-01) | 🛑 Blocker (mục tiêu phase) | Hệ thống giao ảnh bị tắt nếu làm theo |
| `DEPLOYMENT.md` | 150-156 (hàng CMS) | WR-02: `CMS_USERNAME`/`CMS_PASSWORD_HASH` xếp vào nhóm "không có fail-fast", mà `config.ts:110-111` gọi `required()` | ⚠️ Warning | Service crash-loop thay vì lên |
| `DEPLOYMENT.md` | 220-221, 463, 576, 585 | WR-01: 82/967, 87/1041, 12 cảnh báo lint; thực tế 116/1367 | ⚠️ Warning | Số cũ tự mâu thuẫn |
| `dslrbooth-agent/.planning/requirements.md` | 70, 77, 141 | WR-03 (NFR-3.4 "Only /health public"), WR-04 (NFR-4.3/AC-5 Windows Service `node-windows`) | ⚠️ Warning | Cùng bảng với NFR-3.3 vừa sửa mà mâu thuẫn |
| `.planning/PROJECT.md:106`, `.planning/ROADMAP.md:91` | — | Vẫn viết "vendor đã đổi hành vi retake ở v8.1.26" không chú thích; chính phase này (19-02, REFERENCE:466) xác định câu đó thuộc v8.2.0 | ⚠️ Warning (phát hiện mới của tôi, review không nêu) | Sự gán nhầm còn sống trong hai tài liệu kế hoạch; runbook thì đã tránh lặp lại |
| `web-slide/retired.js` | 19-24 | IN-01: `process.exit(1)` ngay sau `console.error` | ℹ️ Info | Rủi ro thực rất thấp |
| runbook §12 | — | IN-02: supervisor `Restart=always` sẽ restart-loop | ℹ️ Info | Chưa nói trong runbook |
| `19-05-PLAN.md` | 2 chỗ | Mẫu `/Phiên bản dslrBooth[^\n]*/` khớp tiêu đề dòng 14 của `13-MEASUREMENTS.md` thay vì trường dòng 20 (`deferred-items.md`) | ⚠️ Warning (nợ cho plan hoãn) | Cổng backfill của 19-05 sẽ đọc sai dòng nếu không sửa trước khi chạy. Tôi xác nhận bằng `grep`: dòng 14 là tiêu đề, dòng 20 là trường |

Cả bảy phát hiện của review đều còn `open` trong `19-REVIEW-DISPOSITION.md` (7/7). Không có `TBD/FIXME/XXX` mới.

### Human Verification Required

#### 1. Runbook §2 đọc được khi đang dọn đĩa (19-03 D6)

**Test:** Mở `mirror-request/docs/OPS-RUNBOOK.md` mục 2 như một người vận hành không biết mã; đi từ "đĩa đầy" tới "bảng nào, lệnh nào".
**Expected:** Tìm được lệnh kiểm tra chỉ đọc, hiểu rằng không gì lên lịch `db:retention`, và đọc mục "What Phases 15 and 16 will invalidate here" như một bàn giao.
**Why human:** Độ dễ đọc và giọng điệu của lời dự báo.

#### 2. Đoạn "With Retake OFF" ở §14 (19-04 D4)

**Test:** Đọc `OPS-RUNBOOK.md:2597` và bốn sự thật bất lợi phía trên.
**Expected:** Trung thực về một cấu hình chưa ai thử; không phải khuyến nghị đội lốt câu rào. Đánh giá của tôi sau khi tự đọc: đoạn nói rõ "Nobody has run that configuration", nêu cái mã làm (grace vẫn mở 20 s) và cái chưa biết, và kết bằng "neither recommends the configuration nor vouches for it". Tôi thấy nó đọc trung thực, nhưng phán quyết thuộc về người, theo yêu cầu.
**Why human:** Giọng điệu.

#### 3. Khối đính chính và hàng A-14 (19-02 D5, bổ sung)

**Test:** Đọc ba khối "Đính chính 2026-10-11" và hàng `A-14`.
**Expected:** Đọc như sửa lại niềm tin cũ của dự án; A-14 làm theo được mà không cần ngữ cảnh.
**Why human:** Giọng điệu và độ rõ.

#### 4. Đoạn guard `web-slide` ở §12 (19-01 D2, bổ sung)

**Test:** Đọc `OPS-RUNBOOK.md:2311-2325`.
**Expected:** Hiểu giới hạn của guard; cân nhắc có thêm câu về supervisor restart-loop (IN-02) hay không.
**Why human:** Cách người đọc hiểu.

### Gaps Summary

Một khoảng trống, một nguyên nhân gốc: `DEPLOYMENT.md` còn hai dòng cũ (24, 201) bảo đặt `NOTIFY_WEBHOOK_URL` rỗng. Tôi đã xác nhận trong mã rằng rỗng nghĩa là không thông báo nào được tạo và `/health` báo ảnh không được giao cho ai. Runbook §12 (do plan 19-01 viết) nói đúng; `DEPLOYMENT.md` mâu thuẫn với nó. Sửa chỉ là vài dòng tài liệu, không đụng mã. Cùng file còn WR-01 và WR-02 (số cũ; CMS không phải "không có fail-fast"), nên đóng cả ba trong một lượt cho gọn.

Phải nói rõ: khoảng trống này không làm hỏng tiêu chí nào trong bốn tiêu chí thành công của ROADMAP, và tôi không nghĩ nó che giấu một thất bại của bốn plan. Tôi ghi `gaps_found` vì mục tiêu phase được viết là "tài liệu nói đúng", và một hướng dẫn triển khai tắt giao ảnh là điều ngược lại, trong một file mà phase đã chạm vào. Nếu người quyết định coi `DEPLOYMENT.md` ngoài phạm vi vì lỗi có trước phase, thì chỉ việc chuyển CR-01 sang `deferred` có lý do trong `19-REVIEW-DISPOSITION.md`; trạng thái lúc đó là `human_needed` (còn bốn mục đọc ở trên) cho tới khi 19-05 chạy.

Điều tôi không chọn làm: không nới khoảng trống thành `passed` chỉ vì 4/4 plan đã chạy xanh. Cũng không hạ DOC-01/DOC-03 thành thất bại: nửa chưa xong của chúng bị chặn bởi một phép đo trên booth mà chưa ai thực hiện, và tài liệu nói thẳng điều đó thay vì điền một số.

Ghi chú còn lại, không chặn:
- `19-05-PLAN.md` nên được sửa mẫu `/Phiên bản dslrBooth[^\n]*/` thành `/Phiên bản dslrBooth:[^\n]*/` trước khi chạy (deferred-items.md mục 1).
- `PROJECT.md:106` và `ROADMAP.md:91` còn mang sự gán nhầm v8.1.26.
- Phase 15/16 chưa xây; mọi dòng §2/§6 gắn vào các phase đó được đóng dấu `As of 7c674fb` / `0b7c22c` và sẽ cần cập nhật; `18-VERIFICATION.md` còn cũ và cần chạy lại một lần sau Phase 19 (đã được ghi nhận, phase này không làm xấu thêm).
- `.planning/codebase/STACK.md:30` ("`npm start` chạy `server.js`") đã cũ; là bản đồ sinh tự động, làm mới bằng `/gsd-map-codebase`.

---

_Xác minh: 2026-10-11T12:55:00Z_
_Người xác minh: Claude (gsd-verifier)_
