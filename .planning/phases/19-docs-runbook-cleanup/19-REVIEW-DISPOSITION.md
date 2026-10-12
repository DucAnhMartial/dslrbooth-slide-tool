---
phase: 19
review: 19-REVIEW.md
titles: json
findings:
  - id: CR-01
    severity: critical
    disposition: fixed
    title: "DEPLOYMENT.md bảo vận hành đặt `NOTIFY_WEBHOOK_URL=` rỗng, trong khi rỗng nghĩa là không khách nào nhận được ảnh"
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "DEPLOYMENT.md giữ các số kiểm thử và lint đã cũ, tự mâu thuẫn trong cùng file"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "DEPLOYMENT.md xếp `CMS_USERNAME` và `CMS_PASSWORD_HASH` vào nhóm \"không có fail-fast\""
  - id: WR-03
    severity: warning
    disposition: fixed
    title: "`requirements.md` NFR-3.4 mâu thuẫn với README và mã của trigger server"
  - id: WR-04
    severity: warning
    disposition: fixed
    title: "`requirements.md` NFR-4.3 vẫn mô tả Agent là Windows Service dùng `node-windows`"
  - id: IN-01
    severity: info
    disposition: fixed
    title: "`retired.js` gọi `process.exit(1)` ngay sau `console.error`"
  - id: IN-02
    severity: info
    disposition: fixed
    title: "Dưới một supervisor có `Restart=always`, `npm start` thoát mã 1 sẽ thành vòng lặp khởi động lại liên tục"
open: 0
total: 7
recorded: 2026-10-11T12:45:41.352Z
---

# Phase 19: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| CR-01 | critical | fixed | 19-06-PLAN.md Task 1 — DEPLOYMENT.md §0, §3, §12 now state NOTIFY_WEBHOOK_URL and ALERT_WEBHOOK_URL are two channels with no fallback and carry the consequence of an empty value |
| WR-01 | warning | fixed | 19-06-PLAN.md Task 3 — one dated measurement line in §4 (re-measured by the gate), Phase 11 lines labelled tại lúc đóng Phase 11, fixed counts removed from the §4 command block |
| WR-02 | warning | fixed | 19-06-PLAN.md Task 2 — wider than the original finding: four keys, not two (AGENT_WS_TOKEN, DB_PASSWORD, CMS_USERNAME, CMS_PASSWORD_HASH are all required() in config.ts); moved to a new §3 subsection with their placeholder strings |
| WR-03 | warning | fixed | 19-07-PLAN.md Task 1 — NFR-3.4 now names all four routes the trigger server registers (/dslrbooth-event, /health, /display, /display-state), says none authenticates and that the loopback bind of NFR-3.3 is the only access control; the route list is derived from src/triggers/server.ts at gate time |
| WR-04 | warning | fixed | 19-07-PLAN.md Task 1 — wider than the original finding: four places, not one (Project Vision opening sentence, NFR-4.3, AC-5 and the NFR-4.3 traceability row; the review named NFR-4.3 only), plus two more found while editing (AC-6 "service restarts" and the node-windows line under Dependencies). Describes the Electron tray app and records that node-windows and service/install-service.js are still present and that electron-builder.json excludes the library. The dependency itself is NOT removed (source-code work for a later phase) |
| IN-01 | info | fixed | 19-07-PLAN.md Task 2 — web-slide/retired.js now sets process.exitCode = 1 instead of ending the process by hand; it still loads nothing, so the process ends on its own after the stderr write. npm --prefix web-slide start was re-run on the real file: one line containing retired, exit 1 |
| IN-02 | info | fixed | 19-07-PLAN.md Task 2 — OPS-RUNBOOK.md section 12 guard paragraph now says a supervisor entry running npm start under Restart=always loops and reprints the warning, that the loop is the signal to remove the entry, and that the README template unit runs node server.js (unguarded) so it would keep the app alive instead |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
