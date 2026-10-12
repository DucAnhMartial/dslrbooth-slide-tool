---
phase: 19-docs-runbook-cleanup
verified: 2026-10-12T02:50:00Z
status: human_needed
score: 7/8 must-haves verified (1 chờ phép đo MEA-01 trên booth)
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
  - .planning/phases/19-docs-runbook-cleanup/19-06-PLAN.md
  - .planning/phases/19-docs-runbook-cleanup/19-06-SUMMARY.md
  - .planning/phases/19-docs-runbook-cleanup/19-07-PLAN.md
  - .planning/phases/19-docs-runbook-cleanup/19-07-SUMMARY.md
  - DEPLOYMENT.md
  - dslrbooth-agent/.planning/requirements.md
  - dslrbooth-agent/README.md
  - mirror-request/docs/OPS-RUNBOOK.md
  - web-slide/package.json
  - web-slide/retired.js
covered_digest: "v2:sha256:2033ded741297dd3e1d6760d2dc8a4ee158dc7c0db11ae1323cb42efbdb3d37a"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: gaps_found
  previous_score: 7/8
  gaps_closed:
    - "CR-01: DEPLOYMENT.md không còn bảo vận hành để trống NOTIFY_WEBHOOK_URL (đóng bởi 19-06)"
    - "Cũ WR-01 (số test/lint tự mâu thuẫn) và cũ WR-02 (CMS bị xếp nhầm vào nhóm không fail-fast) trong DEPLOYMENT.md (đóng bởi 19-06)"
    - "Cũ WR-03 / WR-04 trong dslrbooth-agent/.planning/requirements.md (NFR-3.4, NFR-4.3, AC-5; đóng bởi 19-07)"
    - "PROJECT.md:106 và ROADMAP.md:91 mang sự gán nhầm v8.1.26 không chú thích (nay có khối Đính chính 2026-10-12; 19-07)"
    - "Mẫu /Phiên bản dslrBooth[^\\n]*/ ở 19-05-PLAN.md khớp nhầm tiêu đề (nay là dạng có dấu hai chấm; 19-07)"
  gaps_remaining: []
  regressions: []
gaps: []
deferred:
  - truth: "DOC-01 nửa trên booth: phiên bản dslrBooth chạy thật thay marker hoãn MEA-01 ở bốn chỗ (07-EVIDENCE:244, DEPLOYMENT.md:533, DEPLOYMENT.md:649, OPS-RUNBOOK.md:2602) và 11-RESEARCH-OPERATOR:22"
    addressed_in: "19-05-PLAN.md (cùng Phase 19, hoãn có chủ ý; autonomous:false, chặn bởi Phase 13 MEA-01)"
    evidence: "13-MEASUREMENTS.md:20 vẫn là '- Phiên bản dslrBooth: CHƯA ĐO'; 19-05 không có SUMMARY; UAT-PENDING-v1.1.md hàng A-14"
  - truth: "DOC-03 dòng pin phiên bản dslrBooth (OPS-RUNBOOK.md:2602) mang số đo thật"
    addressed_in: "19-05-PLAN.md"
    evidence: "OPS-RUNBOOK.md:2602 'Pinned dslrBooth version: CHƯA ĐO (MEA-01)', kèm lời tự nhận 'a placeholder for a measurement and not a measurement'"
human_verification:
  - test: "MEA-01 (chặn 19-05): một người đứng tại máy booth đọc phiên bản dslrBooth ở màn hình About và trạng thái auto-update, ghi vào .planning/phases/13-operator-gate/13-MEASUREMENTS.md dòng 20, rồi chạy 19-05"
    expected: "Năm chỗ giữ chỗ marker được điền nguyên văn số đo; DOC-01 và DOC-03 mới được tick"
    why_human: "Không có cách đọc phiên bản của một ứng dụng trên máy booth từ repo. Agent không được suy ra từ bản mới nhất hay từ tài liệu"
  - test: "Đọc OPS-RUNBOOK §2 như người đang dọn đĩa (19-03 D6)"
    expected: "Biết bảng nào chiếm chỗ, chạy lệnh chỉ đọc nào; hiểu rằng không gì lên lịch db:retention; mục 'What Phases 15 and 16 will invalidate here' đọc như một bàn giao"
    why_human: "Độ dễ đọc và giọng điệu của một lời dự báo; plan gán human_judgment: true"
  - test: "Đọc đoạn 'With Retake OFF, the behaviour is unmeasured' và bốn sự thật bất lợi ở OPS-RUNBOOK §14 (19-04 D4)"
    expected: "Đọc như bản tường trình trung thực về cấu hình chưa ai thử, không phải khuyến nghị đội lốt câu rào đón"
    why_human: "Giọng điệu; probe chỉ chứng minh câu thừa nhận có mặt, không chứng minh nó được đọc ra sao"
  - test: "Đọc ba khối 'Đính chính 2026-10-11' (07-EVIDENCE, 11-RESEARCH-OPERATOR, REFERENCE §7.4), khối 'Đính chính 2026-10-12 (v8.1.26)' ở PROJECT.md:106 / ROADMAP.md:91, và hàng UAT A-14 (19-02 D5; 19-07)"
    expected: "Đọc như sửa lại niềm tin cũ của chính dự án, không khẳng định hành vi /api/cancel trước v8.3.0 như sự thật; A-14 đủ rõ để một người lạ ở booth làm theo"
    why_human: "Giọng điệu và độ rõ của một dòng sổ"
  - test: "Đọc đoạn 'npm start in web-slide is guarded; node server.js is not' ở OPS-RUNBOOK §12 (19-01 D2; 19-07 human-check)"
    expected: "Hiểu giới hạn của guard (node server.js và unit systemd mẫu vẫn khởi động được app đã ngưng) và hiểu việc cần làm khi thấy cảnh báo lặp là gỡ entry supervisor"
    why_human: "Cách người đọc hiểu. Lưu ý IN-01 của review: câu 'restart loop mỗi vài giây' có thể quá lời với systemd mặc định (xem Anti-Patterns)"
  - test: "Đọc mục con mới của DEPLOYMENT.md §3 (ba nhóm khoá: bắt buộc mọi môi trường / chỉ production / không fail-fast) như người dựng .env lần đầu (19-06 human-check)"
    expected: "Phân biệt được ba nhóm và hiểu hai khoá webhook là hai kênh không fallback"
    why_human: "Tính đọc hiểu; không cổng nào trả lời"
---

# Phase 19: Docs, Runbook & Cleanup — Báo cáo xác minh (xác minh lại sau đóng khoảng trống)

**Mục tiêu phase:** Runbook và các tài liệu bằng chứng nói đúng điều đã đo, kể cả những chỗ bất lợi, và `web-slide` không thể bị `npm start` bằng tay. Không REQ nào viết mã sản phẩm.
**Xác minh lúc:** 2026-10-12T02:50:00Z
**Trạng thái:** `human_needed`
**Xác minh lại:** Có, sau hai plan đóng khoảng trống `19-06` và `19-07`

## Kết luận ngắn

Khoảng trống duy nhất của lần trước (CR-01: `DEPLOYMENT.md` bảo để trống `NOTIFY_WEBHOOK_URL`) đã được đóng, và tôi đã tự kiểm lại trên cây hiện tại chứ không dựa vào SUMMARY. Không còn khoảng trống chặn nào. Cả bốn tiêu chí thành công của ROADMAP đều đạt theo đúng câu chữ đã đính chính, trong phạm vi những gì có thể làm mà không có người ở booth.

Trạng thái là `human_needed`, không phải `passed`, vì hai lý do trung thực:

1. **Một nửa của DOC-01 và DOC-03 chưa thể đạt và chưa được đạt.** Phiên bản dslrBooth chạy thật trên booth chưa ai đo (`13-MEASUREMENTS.md:20` vẫn là `CHƯA ĐO`). `19-05` không chạy là đúng. Các marker `CHƯA ĐO (MEA-01)` là nội dung đúng cho một trường chưa đo.
2. **Sáu mục đọc-hiểu vẫn chưa ai thực hiện.** Không mục nào tôi đánh dấu là đã thoả chỉ vì tôi đã đọc văn bản.

Tôi không soften phán quyết vì plan đóng khoảng trống đã chạy, và không bịa khoảng trống mới. Hai cảnh báo mới của review (email/SMS trong `DEPLOYMENT.md`; "process exits" ở AC-6) tôi đã kiểm trong mã và là thật, nhưng nằm ngoài năm REQ và ngoài bốn tiêu chí (xem mục Anti-Patterns). Chúng là việc nên phân loại, không phải khoảng trống của phase.

## Tiêu chí nào chưa thể đạt đầy đủ

| Tiêu chí / REQ | Trạng thái | Phần còn thiếu | Vì sao |
|---|---|---|---|
| SC1 (DOC-01) | Đạt theo câu chữ ROADMAP; REQ `DOC-01` còn `[ ]` | Điền phiên bản booth thật thay marker | Tiêu chí viết rõ phiên bản chạy thật là "marker hoãn MEA-01", nên nó đạt. Nhưng REQ DOC-01 nói thẳng nửa trên booth còn hoãn, và ô để `[ ]` là đúng |
| SC3 (DOC-03) | Đạt hai phần ba; REQ `DOC-03` còn `[ ]` | Mệnh đề "phiên bản dslrBooth đã pin là bao nhiêu" | Con số không tồn tại cho tới khi MEA-01 đo. Marker không trả lời "bao nhiêu"; runbook nói thẳng như vậy. Đây là phần duy nhất của bốn tiêu chí không thể đạt đầy đủ hôm nay |
| SC2 (DOC-02), SC3 (DOC-04), SC4 (DOC-05) | Đạt đầy đủ | — | — |

Trạng thái `[ ] DOC-01`, `[ ] DOC-03`, `[x] DOC-02`, `[x] DOC-04`, `[x] DOC-05` ở `REQUIREMENTS.md:231-235` là trạng thái trung thực. Tick hai ô còn lại bây giờ sẽ là khẳng định điều chưa đo.

## Goal Achievement

### Observable Truths

| # | Truth | Trạng thái | Bằng chứng (tự kiểm lần này) |
|---|-------|-----------|-----------|
| 1 | SC1 (DOC-01): không tài liệu sống nào còn khẳng định release notes liệt kê `/api/cancel` ở v8.2.0; `07-EVIDENCE`, `11-RESEARCH-OPERATOR`, checklist `DEPLOYMENT.md` §12 mỗi nơi có chú thích có ngày, trích URL, và ghi phiên bản booth bằng marker MEA-01 | ✓ VERIFIED | Tôi `curl` trang vendor hôm nay (283 KB): `api/cancel` nằm dưới v8.3.0, câu "cancel button now appears during photo review" nằm dưới v8.2.0. `git grep -i "8\.2\.0"` lọc theo "cancel" chỉ còn ba nhóm hit: các khối đính chính, chính câu ROADMAP/REQUIREMENTS tự mô tả sai lầm kèm "Đính chính", và REFERENCE §7.4 (bản ghi lịch sử kèm con trỏ). Không hit nào khẳng định điều sai như sự thật. `07-EVIDENCE:236-247`, `11-RESEARCH-OPERATOR:22-23`, `DEPLOYMENT.md:528-536` (§9) và `:648-651` (checklist §12) đều trích URL, ngày 2026-10-11 và marker. `git diff --numstat c424cc1 HEAD` cho các bản ghi lịch sử là thuần thêm (n/0) |
| 2 | SC2 (DOC-02): bảng retention §2 có một hàng cho mỗi bảng trong **tám** bảng tăng trưởng; `agent_event_replay` mô tả là bị purge | ✓ VERIFIED | `OPS-RUNBOOK.md:79-` có tám hàng: `registration`, `webhook_replay`, `processed_id`, `queue_job`, `notification_record`, `agent_event_replay`, `pending_print`, `event_photo`. `localStore.ts` có 14 câu `CREATE TABLE IF NOT EXISTS`; sáu bảng còn lại (`db_poll_cursor`, `booth_state`, `agent_config`, `active_event`, `event`, `schema_version`) nằm trong đoạn "bounded by design". `agentServer.ts:17,27` là `60*60*1000` và `48*60*60*1000`. `grep -c "DELETE FROM" localStore.ts` = 9 câu trên đúng 8 bảng (agent_event_replay, event, event_photo ×2, notification_record, pending_print, processed_id, queue_job, registration), khớp câu "nine delete paths over eight tables". `webhook_replay` không có đường xoá nào, khớp "Never deleted" |
| 3 | SC3 (DOC-04): bảng chuỗi lỗi `/api/start` có ba chuỗi vendor cộng bốn chuỗi đo ở production, kèm cách đọc | ✓ VERIFIED | `OPS-RUNBOOK.md:677-700`: 12 hàng. Ba chuỗi vendor khớp REFERENCE §1.2 (dòng 55-66). Bốn chuỗi đo (×30, ×2, ×1, ×1) có mặt kèm cột "How to read it". Cột "Charges one of the guest's retries" tôi đối chiếu mã: `queueService.ts:836` dùng `/not on the start screen/i`; khớp thì `requeueNoRetry`, đếm tới 8 thì `failJob('booth_busy_timeout')`, hold `min(10000·2^(n-1), 60000)`; không khớp rơi xuống `handleStall`; `retries > sessionMaxRetries` ở `:388`. Chuỗi do Agent viết `a local session started while waiting for the start screen` có thật ở `dslrbooth-agent/src/commands.ts:90` |
| 4 | SC3 (DOC-03), phần đã làm: nói thẳng mô hình attempt chỉ chạy khi Retake BẬT, vendor không tài liệu hoá, và kể sự thật bất lợi | ✓ VERIFIED | `OPS-RUNBOOK.md:2572-2606`: "The Retake button must be ON, on every booth", "The vendor does not promise any of it", bốn sự thật bất lợi (không có assertion runtime, cổng năm kịch bản chưa chạy, phiên bản booth chưa biết, vendor đổi hành vi liên quan retake ở ba bản), đoạn "With Retake OFF, the behaviour is unmeasured". Ba câu trích vendor ở bảng v8.1.28 / v8.2.0 / v8.3.1 tôi đối chiếu với trang vendor hôm nay: cả ba có mặt. Runbook không lặp sự gán nhầm v8.1.26 |
| 5 | SC3 (DOC-03), phần còn lại: runbook ghi phiên bản dslrBooth đã pin | ⏸ DEFERRED (không đếm vào điểm) | `OPS-RUNBOOK.md:2602` là `Pinned dslrBooth version: CHƯA ĐO (MEA-01)` kèm lời tự nhận không phải số đo. Không phải FAILED: không có số để ghi, và bịa ra số mới là lỗi. Chặn bởi một phép đo của người |
| 6 | SC4 (DOC-05): `cd web-slide && npm start` in cảnh báo và thoát mã 1; source còn trong git | ✓ VERIFIED | Tôi tự chạy: stderr "web-slide is retired and was NOT started. …", `rc=1`. `package.json` `scripts.start` = `node retired.js`, `main` vẫn `server.js`. `retired.js` không `require`, không `listen`, dùng `process.exitCode = 1` (thay `process.exit(1)` ở 19-07, giải IN-01). `git ls-files web-slide` còn `server.js`, `index.html`, `README.md` |
| 7 | Trạng thái REQ trung thực | ✓ VERIFIED | `REQUIREMENTS.md:231-235` như bảng trên. Hàng UAT `A-14` có thật (`UAT-PENDING-v1.1.md:28`). Cả hai ô `[ ]` gọi tên `A-14` và `19-05-PLAN.md` |
| 8 | Phase không đụng mã sản phẩm, và khoảng trống CR-01 đã đóng thật | ✓ VERIFIED | `git diff --stat c424cc1 HEAD -- mirror-request/{src,test} dslrbooth-agent/{src,test}` rỗng. File đổi ngoài `.planning/phases/19-*` toàn là tài liệu cộng `web-slide/{package.json,retired.js}`. `DEPLOYMENT.md:24`, `:180-181`, `:222-227`, `:632` nay nói NOTIFY_WEBHOOK_URL để trống thì không khách nào nhận ảnh và `/health` đọc `degraded`, ALERT_WEBHOOK_URL là kênh riêng không fallback. Khớp mã: `config.ts` có đúng bốn `required()` (`:102,103,110,111`), trùng bốn hàng ở `DEPLOYMENT.md:159-162`; CMS không còn nằm trong bảng "không có fail-fast". Không có `TBD/FIXME/XXX/TODO/HACK` trong các dòng thêm |

**Điểm:** 7/8. Truth 5 là phần duy nhất không đạt được hôm nay và nó được báo riêng chứ không giấu trong điểm.

Không truth nào là hành vi phụ thuộc trạng thái thiếu bài kiểm: đây là phase tài liệu; cột retry của §6 là khẳng định về mã và tôi đã đối chiếu thẳng với regex và `handleStall`.

### Deferred Items

| # | Mục | Nơi xử lý | Bằng chứng |
|---|-----|-----------|------------|
| 1 | Phiên bản booth thật thay marker ở `07-EVIDENCE:244`, `DEPLOYMENT.md:533`, `:649`, `OPS-RUNBOOK.md:2602` (và chú thích ở `11-RESEARCH-OPERATOR:22`) | `19-05-PLAN.md`, hàng UAT `A-14` | `13-MEASUREMENTS.md:20` còn `CHƯA ĐO`; `19-05` `autonomous: false`, không có SUMMARY |
| 2 | Dòng pin phiên bản ở runbook | `19-05-PLAN.md` | `OPS-RUNBOOK.md:2602` |

`19-05` nằm trong cùng phase, nên đây không phải "hoãn sang phase sau" theo nghĩa Step 9b; đây là một plan có chủ ý chưa chạy. Tôi ghi ở đây để không ai đọc nhầm là đã xong. Mẫu `/Phiên bản dslrBooth:[^\n]*/` ở `19-05-PLAN.md` nay đã đúng (hai lần, đều có dấu hai chấm; tôi `grep` xác nhận), nên khi MEA-01 có số, cổng của nó đọc dòng 20 chứ không phải tiêu đề dòng 14. Sửa này không làm `19-05` chạy được.

### Required Artifacts

| Artifact | Trạng thái | Chi tiết |
|----------|-----------|---------|
| `web-slide/retired.js`, `web-slide/package.json` | ✓ VERIFIED | Chạy thật, rc=1 |
| `mirror-request/docs/OPS-RUNBOOK.md` §2, §6, §12, §14 | ✓ VERIFIED | Đối chiếu mã ở trên |
| `DEPLOYMENT.md` | ✓ VERIFIED cho các mục phase đã sửa | Xem Anti-Patterns về hai khoảng sai cũ ngoài phạm vi |
| `dslrbooth-agent/.planning/requirements.md` NFR-3.4, NFR-4.3, AC-5 | ✓ VERIFIED | NFR-3.4 nêu bốn route khớp `src/triggers/server.ts`; NFR-4.3 mô tả Electron tray, ghi `node-windows` còn là leftover |
| `07-EVIDENCE`, `11-RESEARCH-OPERATOR`, REFERENCE §7.4 | ✓ VERIFIED | Chỉ thêm |
| `UAT-PENDING-v1.1.md` hàng `A-14` | ✓ VERIFIED | |
| `19-0{1,2,3,4,6,7}-MEASUREMENTS.md` | ✓ tồn tại; không chạy lại mutation | Số `116/1367` và `0 lỗi / 21 cảnh báo` trong ledger khớp phép đo của tôi |

### Key Link Verification

| Từ | Đến | Trạng thái |
|----|-----|-----------|
| `retired.js` thông báo | OPS-RUNBOOK §12 "The cutover: retiring `web-slide`" | ✓ WIRED (tiêu đề tồn tại) |
| Cột retry §6 | `onAgentAck` regex và `handleStall` | ✓ WIRED (đối chiếu tay) |
| REQUIREMENTS DOC-01/03 | hàng `A-14`, `19-05-PLAN.md` | ✓ WIRED |
| Bảng khoá `DEPLOYMENT.md` §3 | `config.ts` `required()` | ✓ WIRED (bốn khoá và bốn chuỗi chỗ dành khớp từng ký tự) |
| Marker MEA-01 | `19-05` backfill | ✓ bốn chỗ khớp danh sách |

### Data-Flow Trace (Level 4)

Không áp dụng: phase tài liệu.

### Behavioral Spot-Checks

| Hành vi | Lệnh | Kết quả | Trạng thái |
|---------|------|---------|-----------|
| `npm start` web-slide | `cd web-slide && npm start; echo $?` | stderr cảnh báo, `rc=1` | ✓ PASS |
| Vendor: `/api/cancel` ở v8.3.0, câu Cancel ở v8.2.0 | `curl` rồi đối chiếu tiêu đề phiên bản gần nhất | `api/cancel -> v8.3.0`, `cancel button -> v8.2.0` | ✓ PASS |
| Bộ test `mirror-request` | `npx vitest run` | 116 file, 1367 test xanh | ✓ PASS |
| Bộ test `dslrbooth-agent` | `npx vitest run` | 23 file, 310 test xanh | ✓ PASS |
| Lint `mirror-request` | `npm run lint` | 0 lỗi, 21 cảnh báo, khớp `DEPLOYMENT.md:250` | ✓ PASS |
| Typecheck cả hai dự án | `npm run typecheck` | exit 0 | ✓ PASS |
| Không đổi mã sản phẩm | `git diff c424cc1 HEAD -- <src,test>` | rỗng | ✓ PASS |

### Probe Execution

Phase không khai báo `scripts/*/tests/probe-*.sh`; các cổng của phase là các đoạn `node -e` nhúng trong PLAN và đã được ghi vào sổ MEASUREMENTS. Bước 7c: SKIPPED (không có file probe `.sh`). Tôi thay bằng kiểm tra độc lập ở trên và không chạy lại các mutation.

### Requirements Coverage

| Requirement | Plan | Trạng thái | Bằng chứng |
|-------------|------|-----------|-----------|
| DOC-01 | 19-02, 19-05 (chưa chạy) | ◐ nửa ngoài-booth ✓; nửa booth DEFERRED | Truth 1; ô `[ ]` đúng |
| DOC-02 | 19-02, 19-03 | ✓ SATISFIED | Truth 2; ô `[x]` đúng |
| DOC-03 | 19-04, 19-05 (chưa chạy) | ◐ Retake BẬT + không tài liệu hoá ✓; pin DEFERRED | Truth 4, 5; ô `[ ]` đúng |
| DOC-04 | 19-04 | ✓ SATISFIED | Truth 3; ô `[x]` đúng |
| DOC-05 | 19-01 | ✓ SATISFIED | Truth 6; ô `[x]` đúng |

Cả năm ID đều có trong frontmatter PLAN và trong `REQUIREMENTS.md`. Không có ID mồ côi. Hàng gộp `DOC-01..05 | 19 | Pending` trong bảng truy vết vẫn đúng với hai nửa chưa xong. `19-06` và `19-07` là plan đóng khoảng trống nên chúng sửa tài liệu mà các REQ đã ánh xạ, không khai REQ mới.

### Anti-Patterns Found

Không có `TBD/FIXME/XXX` mới. Các mục dưới đây lấy từ `19-REVIEW.md` (0 critical, 2 warning, 2 info, đều `open` trong disposition). Tôi đã tự kiểm hai warning trong mã.

| File | Dòng | Mẫu | Mức | Có chạm tiêu chí thành công không |
|------|------|-----|-----|-----------------------------------|
| `DEPLOYMENT.md` | 45, 176-177, 488, 659 | WR-01: nói luồng giao ảnh kết thúc ở "email/SMS", liệt kê khoá SMTP/Twilio là "cần đặt", checklist đòi "khách nhận email/SMS". `config.ts:112-113` tự ghi SMTP/Twilio "not needed"; hai hàng Email/SMS ở bảng §3 vẫn còn (nay ở `:176-177`). Lỗi **có trước phase** (`c424cc1:DEPLOYMENT.md:45,157,158,452,613`) | ⚠️ WARNING | Không. Không chạm DOC-01..05 hay bốn tiêu chí. Khác CR-01 ở chỗ làm theo không tắt chức năng nào; hậu quả là công sức thừa và một mục checklist không bao giờ tick được. Nhưng nó cùng loại "tài liệu nói điều hệ thống không làm" mà mục tiêu phase nhắm tới, trong file phase đã sửa nhiều chỗ |
| `dslrbooth-agent/.planning/requirements.md` | 144 (AC-6), 43, 188 | WR-02: AC-6 "process exits". `src/index.ts:55-60` chỉ `logger.error` trong `uncaughtException`/`unhandledRejection`, nên Node không thoát; đường Electron không có handler. Vế "process exits" **có trước** (`c424cc1:142`) và 19-07 giữ nguyên nó trong khi viết lại phần còn lại của dòng | ⚠️ WARNING | Không. Ngoài năm REQ. 19-07 sửa dòng này để bỏ "service restarts" nhưng không kiểm vế "exits" |
| `mirror-request/docs/OPS-RUNBOOK.md` | 2324-2326 | IN-01: "restart loop that reprints the warning every few seconds". Với systemd mặc định (`StartLimitBurst=5`/10 s) và pm2 (`max_restarts`), nó dừng ở `failed`/`errored` thay vì lặp mãi. Lời khuyên hành động (gỡ entry) vẫn đúng. Câu này do 19-07 thêm, nên là mới của phase | ℹ️ Info | Không |
| `dslrbooth-agent/.planning/requirements.md` | 125-132 | IN-02: bảng cấu hình thiếu `EXTENSION_SERVICE_WS_TOKEN` | ℹ️ Info | Không |
| `.planning/phases/19-*/deferred-items.md` | — | Sáu mục `open`, đều là điểm yếu của cổng nội bộ, không phải của tài liệu; có lý do ghi rõ | ℹ️ Info | Không |

**Phán đoán của tôi về hai warning:** tôi không nâng chúng thành khoảng trống. Bốn tiêu chí và năm REQ đều đạt mà không cần chúng, và cả hai có trước phase. Nhưng tôi cũng không gọi chúng là vô hại: WR-01 đặc biệt nằm đúng loại lỗi mà mục tiêu phase muốn xoá. Nên có quyết định rõ của người: sửa (vài dòng tài liệu), hoặc chuyển sang `deferred` có lý do trong `19-REVIEW-DISPOSITION.md`. Hiện cả hai vẫn `open`, tức chưa được phân loại. Nếu người quyết định coi chúng thuộc phase này, trạng thái quay về `gaps_found`.

### Human Verification Required

Xem frontmatter `human_verification` cho sáu mục. Mục 1 (MEA-01) là mục duy nhất chặn việc tick DOC-01/DOC-03; năm mục còn lại là phán đoán đọc hiểu mà plan gán cho người (`human_judgment: true` hoặc `<human-check>`). Chưa mục nào được thực hiện, và tôi không thay người đọc.

### Gaps Summary

Không còn khoảng trống chặn. Khoảng trống của lần trước đã đóng: CR-01 đóng bởi `19-06` (tôi xác nhận cả văn bản lẫn việc nó khớp `config.ts`/`notificationService.ts`), cùng các lỗi cũ về số đếm test, phân loại khoá CMS, `requirements.md` NFR-3.4/4.3, và hai chỗ gán nhầm v8.1.26 ở `PROJECT.md`/`ROADMAP.md`.

Cái còn lại là:
- **Một phép đo của người** (MEA-01) chặn nửa cuối của DOC-01 và DOC-03, và vì thế hai ô vẫn `[ ]`. Đây là trạng thái đúng.
- **Sáu mục đọc-hiểu** chờ người.
- **Hai warning ngoài phạm vi** cần một quyết định phân loại (sửa hoặc defer có lý do).
- **Việc hậu phase đã được ghi nhận từ trước:** dấu `As of <sha>` ở §2/§6 sẽ cũ khi Phase 15/16 ship; `18-VERIFICATION.md` cần chạy lại một lần sau Phase 19; `.planning/codebase/STACK.md:30` (sinh tự động) đã cũ.

---

_Xác minh: 2026-10-12T02:50:00Z_
_Người xác minh: Claude (gsd-verifier)_
