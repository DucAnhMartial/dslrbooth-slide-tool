---
phase: 19-docs-runbook-cleanup
plan: 06
subsystem: docs
tags: [deployment, webhook, config-fail-fast, measurement, gap-closure, review-disposition]

requires:
  - phase: 19-docs-runbook-cleanup
    provides: "PHASE 19 BASE: c424cc1 (19-01), marker_convention slots S1 and S2 in DEPLOYMENT.md (19-02), mutation_protocol (19-01), the gaps_found verdict in 19-VERIFICATION.md"
provides:
  - "DEPLOYMENT.md no longer tells an operator to blank NOTIFY_WEBHOOK_URL: section 0, section 3 and the section 12 checklist state the two webhook keys are two channels with no fallback and carry the consequence of an empty value (no guest receives a photo, /health reads degraded)"
  - "Section 3 key classification derived from config.ts: a new MỌI môi trường subsection names the four required() keys with their placeholder strings; the no-fail-fast table lost those four keys and gained a row per webhook key"
  - "One dated measurement line in section 4 (116 test files, 1367 tests, 0 lint errors, 21 lint warnings, re-measured by the gate); the Phase 11 lines are labelled tại lúc đóng Phase 11; the command block carries no count"
  - "19-REVIEW-DISPOSITION.md: CR-01, WR-01, WR-02 are fixed, open counter 4"
  - "19-06-MEASUREMENTS.md: verbatim red and green gate output, key classification, four restored mutations, and the KHÔNG CHỨNG MINH paragraph"
affects: [19-07, verify-work, phase-19-reverification]

actuals:
  tokens: 6100
  tasks: 3
  commits: 6
plan_head_before: 793d6b4d2b71a4b8f51f38dae7fd1dabc2e075cf
plan_head_after: d60e8d9f65e309e044263e77c97e5209c3998314

tech-stack:
  added: []
  patterns:
    - "A documentation table that is a claim about live code is derived by the gate from that code (required() calls and isProduction branches in config.ts) and goes red when the document and the code disagree"
    - "A figure in a deployment guide is either one dated line that a gate re-measures, or carries an at-the-time label; never a bare count"
    - "A mention-consequence gate with a forward-only window needs a layout in which the consequence sentence is the only thing satisfying the window, otherwise its mutation cannot red"

key-files:
  created:
    - .planning/phases/19-docs-runbook-cleanup/19-06-MEASUREMENTS.md
  modified:
    - DEPLOYMENT.md
    - .planning/phases/19-docs-runbook-cleanup/19-REVIEW-DISPOSITION.md
    - .planning/phases/19-docs-runbook-cleanup/deferred-items.md

key-decisions:
  - "Section 3 webhook paragraph is ordered topic line, consequence sentence, action sentence, and the action sentence names no key, so deleting the consequence sentence leaves the topic-line mention without a consequence and the gate reds"
  - "The classification gate's four required() keys moved out of the no-fail-fast table, not just the two the review named"
  - "The section 12 checklist line '.env đủ 4 khoá bắt buộc' was split in two, because after the reclassification eight keys can stop startup, not four"
  - "The number of test files and tests is written from the one green full run; red runs of a load-sensitive test are recorded, not averaged away"

patterns-established:
  - "Restore proof per mutation: git checkout -- <path>, cmp against git show HEAD:<path>, one RESTORED_CMP_OK line"

requirements-completed: [DOC-05]

coverage:
  - id: D1
    description: "DEPLOYMENT.md gives no instruction that leaves NOTIFY_WEBHOOK_URL empty; every mention of the key carries its consequence in a three-line window; section 3 and OPS-RUNBOOK section 3 agree the two webhook keys are separate channels with no fallback; the section 12 checklist names both keys"
    requirement: "DOC-05"
    verification:
      - kind: other
        ref: "node probe in 19-06-PLAN.md Task 1 (CR-01 GATE OK); MUT-CR01-i red and restored"
        status: pass
    human_judgment: false
  - id: D2
    description: "Section 3 key classification equals the required() set and the isProduction set read from config.ts at gate time: four keys with placeholder strings in the MỌI môi trường subsection, none of them left in the no-fail-fast table, both webhook keys in it, the four production keys still tabled"
    verification:
      - kind: other
        ref: "node probe in 19-06-PLAN.md Task 2 (CLASSIFICATION GATE OK); MUT-WR02-i red and restored"
        status: pass
    human_judgment: false
  - id: D3
    description: "The test and lint figures in DEPLOYMENT.md are one dated line whose lint count equals a fresh eslint run, plus time-labelled Phase 11 lines, and no count in the section 4 command block"
    verification:
      - kind: other
        ref: "node probe in 19-06-PLAN.md Task 3 (WR-01 GATE OK, re-runs npm --prefix mirror-request run lint); MUT-WR01-i and MUT-WR01-ii red and restored"
        status: pass
      - kind: unit
        ref: "npm --prefix mirror-request test, 116 files and 1367 tests passed on the fifth full attempt (three earlier attempts red on one load-sensitive test)"
        status: pass
    human_judgment: false
  - id: D4
    description: "The new section 3 webhook paragraph and the MỌI môi trường subsection read as an operating instruction, consequence before action, and a first-time .env builder can tell the three key groups apart"
    verification: []
    human_judgment: true
    rationale: "Tone and legibility for a human operator are not asserted by any probe; the plan itself marks this as a human-check (Task 2) and a backstop truth"

duration: 18min
completed: 2026-10-12
status: complete
---

# Phase 19 Plan 06: Gap closure for DEPLOYMENT.md (CR-01, WR-01, WR-02) Summary

**DEPLOYMENT.md stops telling operators to blank the photo-delivery webhook, classifies its section 3 keys from config.ts instead of by hand (four required() keys, not two), and carries one dated, re-measured test/lint line instead of three conflicting ones.**

## Performance

- **Duration:** 18 min
- **Started:** 2026-10-12T01:53:41Z
- **Completed:** 2026-10-12T02:12Z
- **Tasks:** 3
- **Files modified:** 4 (`DEPLOYMENT.md`, `19-REVIEW-DISPOSITION.md`, `deferred-items.md`, plus the new `19-06-MEASUREMENTS.md`)

## Accomplishments

- **CR-01.** Hai dòng cũ bảo người triển khai để `NOTIFY_WEBHOOK_URL` trống (hàng `web-slide` ở §0 và dòng chỉ thị cuối §3) đã được thay. Cổng chạy trên file chưa sửa đỏ với `DEPLOYMENT STILL INSTRUCTS AN EMPTY DELIVERY WEBHOOK` nêu đúng dòng 201, xanh sau khi sửa, và đỏ lại bằng mutation `MUT-CR01-i`. Mệnh đề hệ quả được suy từ mã lúc cổng chạy: nhánh `if (!this.webhookUrl)` của `notificationService.ts` trả về trước `enqueueNotification`, và `healthRoute.ts` tính `status: warnings.length === 0 ? 'ok' : 'degraded'` sau hai nhánh khoá rỗng.
- **WR-02.** Bảng "không có fail-fast" của §3 từng liệt kê bốn khoá mà `config.ts` gọi `required()` cho (`AGENT_WS_TOKEN`, `DB_PASSWORD`, `CMS_USERNAME`, `CMS_PASSWORD_HASH`), rộng hơn hai khoá mà review nêu. Mục con mới `### Các khoá bắt buộc ở MỌI môi trường` gọi tên bốn khoá cùng chuỗi giá trị chỗ dành đọc từ mã, và nói thẳng một khoá còn giữ chuỗi chỗ dành hỏng đúng như một khoá thiếu. Bảng không-fail-fast có thêm hàng cho hai khoá webhook.
- **WR-01.** Ba bộ số mâu thuẫn trong cùng file được thay bằng một dòng `Đo ngày 2026-10-12:` (116 file test, 1367 test, 0 lỗi lint, 21 cảnh báo lint) mà cổng tự re-đo bằng `npm --prefix mirror-request run lint`; ba dòng còn lại mang nhãn `tại lúc đóng Phase 11` hoặc trỏ về dòng đo; khối lệnh §4 không còn con số.
- Ba hàng `CR-01`, `WR-01`, `WR-02` của `19-REVIEW-DISPOSITION.md` đã `fixed` ở cả front-matter và bảng, `open: 4`.

## Task Commits

1. **Task 1: CR-01, webhook giao ảnh** - `ace8b03` (docs; sau đó `0fdca32` ghi sổ mutation)
2. **Task 2: WR-02, phân loại khoá từ config.ts** - `7725870` (docs; sau đó `6716649` ghi sổ mutation)
3. **Task 3: WR-01, số đo test và lint** - `4305613` (docs; sau đó `d60e8d9` ghi sổ đo và đoạn KHÔNG CHỨNG MINH)

**Plan metadata:** commit `docs(19-06): complete ...` theo sau file này.

## Files Created/Modified

- `DEPLOYMENT.md` - §0 hàng `web-slide`; §3 đoạn webhook, mục con `MỌI môi trường`, bảng không-fail-fast; §4 khối lệnh và dòng `Đo ngày`; §9 mục 5, §11 mục 6 và dòng baseline lint; §12 checklist
- `.planning/phases/19-docs-runbook-cleanup/19-REVIEW-DISPOSITION.md` - ba hàng lật sang `fixed`, bộ đếm `open: 4`
- `.planning/phases/19-docs-runbook-cleanup/19-06-MEASUREMENTS.md` - sổ bằng chứng (mới)
- `.planning/phases/19-docs-runbook-cleanup/deferred-items.md` - hai mục về độ hẹp của cổng trong chính plan này

## Decisions Made

- Đoạn §3 về hai khoá webhook được sắp theo thứ tự dòng chủ đề, câu hệ quả, câu thao tác, và câu thao tác không gọi tên khoá nào. Lý do: cửa sổ ba dòng của cổng chỉ nhìn về phía trước và coi cụm `kênh giao ảnh` là một token hệ quả; một bản nháp đầu đặt cụm đó trong câu thao tác nên xoá câu hệ quả vẫn xanh và `MUT-CR01-i` không thể đỏ.
- Phạm vi WR-02 là bốn khoá, theo mã, không phải hai khoá theo review.
- Con số test ghi vào tài liệu chỉ lấy từ lần chạy xanh, các lần đỏ được ghi nhận riêng trong sổ.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Bản nháp đoạn §3 làm cho MUT-CR01-i không thể đỏ**
- **Found during:** Task 1 (chuẩn bị mutation)
- **Issue:** Câu thao tác `đặt NOTIFY_WEBHOOK_URL thành receiver của kênh giao ảnh thật` tự mang token `kênh giao ảnh` mà cổng chấp nhận, nên xoá câu hệ quả để lại cổng xanh, trái với tiêu chí nghiệm thu "mang thông điệp đỏ nguyên văn".
- **Fix:** Viết lại đoạn thành dòng chủ đề (gọi tên hai khoá, `không fallback`), câu hệ quả, rồi câu thao tác không gọi tên khoá. Commit được amend trước khi mutate.
- **Files modified:** `DEPLOYMENT.md`
- **Verification:** cổng xanh sau khi viết lại; `MUT-CR01-i` đỏ với `A MENTION OF THE DELIVERY WEBHOOK CARRIES NO CONSEQUENCE IN ITS THREE-LINE WINDOW` nêu dòng 203; `RESTORED_CMP_OK`
- **Committed in:** `ace8b03`

**2. [Rule 2 - Missing critical] Checklist §12 nói "đủ 4 khoá bắt buộc" sau khi phân loại lại**
- **Found during:** Task 2
- **Issue:** Sau khi chuyển bốn khoá `required()` sang nhóm bắt buộc, có tám khoá có thể chặn khởi động; dòng checklist cũ chỉ kể bốn khoá production và sẽ để người vận hành bỏ sót nhóm kia.
- **Fix:** Tách thành hai dòng checklist, một cho bốn khoá production, một cho bốn khoá mọi môi trường và nhắc không khoá nào còn `replace-with-...`.
- **Files modified:** `DEPLOYMENT.md`
- **Verification:** cổng phân loại và cổng CR-01 vẫn xanh; khe S2 không bị đụng
- **Committed in:** `7725870`

**3. [Quan sát về cổng] Nhánh thông điệp `THE DOCUMENTED LINT WARNING COUNT IS` không thể đạt tới**
- **Found during:** Task 3 (`MUT-WR01-i`)
- **Issue:** Hai kiểm tra đứng trước (ledger = eslint, dòng tài liệu mang số ledger) khiến số của tài liệu không thể khác số eslint khi tới nhánh đó. Mutation vẫn đỏ, theo `THE DATED MEASUREMENT LINE DOES NOT CARRY THE NUMBER 21`.
- **Fix:** Không sửa plan; ghi vào sổ và `deferred-items.md`.
- **Committed in:** `d60e8d9` (sổ)

---

**Total deviations:** 3 (1 Rule 1, 1 Rule 2, 1 ghi nhận về cổng)
**Impact on plan:** Không mở rộng phạm vi ngoài `DEPLOYMENT.md` và ba file bằng chứng. Mọi tiêu chí nghiệm thu đạt; không file nào dưới `mirror-request/src`, `mirror-request/test`, `dslrbooth-agent/src`, `dslrbooth-agent/test` bị đụng.

## Issues Encountered

- Bộ test server đỏ ba lần liên tiếp ở đúng một test, `test/notification-sweep-limit.test.ts` "test 3", với `expected 4 to be 5`, khi host chịu tải (load average 12 đến 16 do các dự án khác trên cùng máy). Test chạy lẻ lúc đạt lúc không. `19-VALIDATION.md` đã ghi nhiễu này (UAT-PENDING B-4). Lần chạy thứ năm, khi load xuống khoảng 8, xanh toàn bộ; con số trong tài liệu chỉ lấy từ lần đó. Không sửa test (ngoài phạm vi và bị cấm).
- Một lần gọi với cờ `--maxWorkers=2` bị vitest 2.1.9 từ chối (`options.minThreads and options.maxThreads must not conflict`), không chạy test nào, không tính.

## Known Stubs

None - không có stub nào trong các file của plan này.

## Threat Flags

None - plan chỉ sửa tài liệu và file bằng chứng; không thêm endpoint, đường xác thực hay truy cập file mới.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `19-07-PLAN.md` (wave 6) giữ bốn finding còn `open` là `WR-03`, `WR-04`, `IN-01`, `IN-02`, và cổng phạm vi P9 của cả hai plan.
- `19-05-PLAN.md` vẫn hoãn, chờ MEA-01 trên booth; `DOC-01` và `DOC-03` vẫn `[ ]` trong `.planning/REQUIREMENTS.md`, plan này không tick ô nào.
- Hai việc con người còn lại: `<human-check>` của Task 2 (đọc mục con mới như người dựng `.env` lần đầu) và phép thử thật của giao ảnh (UAT bước 8). Plan này không chứng minh receiver giao ảnh tồn tại hay nhận được.

---
*Phase: 19-docs-runbook-cleanup*
*Completed: 2026-10-12*

## Self-Check: PASSED

Đã kiểm: `19-06-MEASUREMENTS.md`, `DEPLOYMENT.md`, `19-REVIEW-DISPOSITION.md`, `deferred-items.md` tồn tại; sáu commit task (`ace8b03`, `0fdca32`, `7725870`, `6716649`, `4305613`, `d60e8d9`) có trong `git log`; bốn cổng (CR-01, disposition, phân loại, WR-01) xanh trên HEAD; token hoãn xuất hiện đúng hai lần; bốn cây `src`/`test` không khác `PHASE 19 BASE`.
