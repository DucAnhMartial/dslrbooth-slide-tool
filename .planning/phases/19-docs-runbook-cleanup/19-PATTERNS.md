# Phase 19: Docs, Runbook & Cleanup - Pattern Map

**Mapped:** 2026-10-11
**Files analyzed:** 13 (12 modified, 1 created) + 2 fenced groups
**Analogs found:** 13 / 13 (docs phase: "analog" = the file's own house style or a prior-phase annotation)

## File Classification

| File | Role | Nature | House-style anchor | Match |
|---|---|---|---|---|
| `mirror-request/docs/OPS-RUNBOOK.md` | runbook (EN) | in-place rewrite | its own §2/§6/§14 | exact |
| `DEPLOYMENT.md` | deploy guide (VI) | in-place edit | own §9 item 5 (l.495), §12 (l.605), header l.8 | exact |
| `.planning/ROADMAP.md` | planning (VI) | live edit + dated `Đính chính` | commit `34768ac` SC4 correction (l.1096, l.1119) | exact |
| `.planning/REQUIREMENTS.md` | planning (VI) | live edit | l.148 (MEA-01), l.231 (DOC-01) | exact |
| `.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md` | dated record (VI) | append-only | 18-REVIEW-DISPOSITION `## Đính chính WR-05` | exact |
| `.planning/UAT-PENDING-v1.1.md` | ledger (VI) | append row | table in §A | exact |
| `07-EVIDENCE-dslrbooth-triggers.md` (v1.0 milestone) | historical (VI) | append-only after l.231 | WR-05 pattern | exact |
| `11-RESEARCH-OPERATOR.md` (v1.0 milestone) | historical (VI) | append-only under table (not in cell) | WR-05 pattern | exact |
| `dslrbooth-agent/README.md` l.129 | README (EN) | one-line | own bullet list | exact |
| `dslrbooth-agent/.planning/requirements.md` l.69 | requirements (EN) | one table row | NFR table | exact |
| `web-slide/package.json` | config | one key | own `scripts` | exact |
| `web-slide/retired.js` (NEW) | guard script | one-shot, stderr + exit 1 | `dslrbooth-agent/scripts/copy-assets.js` | role-match |
| `18-REVIEW-DISPOSITION.md` WR-06 row (optional) | disposition | status flip | row format l.36 | exact |

## 1. House style per modified file

### `mirror-request/docs/OPS-RUNBOOK.md` - ENGLISH (2398 lines, `## N. Title`, `### Sub`)
Whole file is English prose, backticked identifiers, plain `| A | B |` / `|---|---|` tables (no alignment colons). Claims cite an identifier (`mask()` in `src/logging/logger.ts`, `LOCAL_STORE_PATH`), not usually `file:line`. Bold lead-in sentences. Do not write Vietnamese here; the `CHƯA ĐO (MEA-01)` marker is the single allowed VI token (match it in probes by escapes). Section numbers 1-14 are fixed: other docs cite "OPS-RUNBOOK §14"; add `###` subsections, never renumber.

Existing §2 shape to replace (l.79-92):
```
## 2. What happens to your data (retention)
This service does **not** delete data automatically. ...
| Table | Contains | Grows on |
|---|---|---|
| `registration` | Guest `id`, ... | Every new (non-duplicate) registration |
```
Keep first column as `` `table` `` (doc02-probe matches `^\|\s*`(\w+)`\s*\|`). Add columns for real behaviour + implementing identifier. §6 neighbour: `### stall_reason vocabulary` (l.481) with a 2-col table `| \`stall_reason\` | What actually happens |`; add `booth_busy_timeout` as 4th row, and the DOC-04 subsection `### /api/start error vocabulary` after it, followed by a "Read-only inspection" style SELECT via node + `better-sqlite3 {readonly:true}` (no sqlite3 CLI). §14 anchor: `### The operational precondition everything above rests on` (l.2305) begins "**Auto-print must be OFF on every booth** (`DEPLOYMENT.md` §7d). ..." - add the Retake-ON precondition in the same bold-lead style as a sibling paragraph/subsection.

### `DEPLOYMENT.md` - VIETNAMESE
Header l.8: `- \`mirror-request/docs/OPS-RUNBOOK.md\` — vận hành Extension Service (129 KB, 13 mục)` (stale: 14 mục, ~146 KB; one-token fix). l.495: "... `/api/cancel` (Deferred, xem OPS-RUNBOOK §14) chỉ đáng tin từ v8.3.0." l.605: `  [ ] ghi lại phiên bản dslrBooth (About) — /api/cancel chỉ đáng tin từ v8.3.0` - checkbox list, keep `[ ]` unticked. Em-dash separators, 2-space indented checklist. Vendor claims stay true; append URL + retrieval date + `CHƯA ĐO (MEA-01)` within 2 lines (doc01-probe window).

### `.planning/ROADMAP.md` and `REQUIREMENTS.md` - VIETNAMESE, correction inline
Precedent (`34768ac`, ROADMAP l.1096): original clause kept visible in prose, then `**Đính chính 2026-10-09:** <what was wrong, what is true, evidence>` appended on the same list item. Also l.1119: `**Đính chính bảng D-01 (ghi tại 18-05):** ...`. REQUIREMENTS rows are `- [ ] **DOC-01**: <text> — <source>`; edit the row text (live doc), do not tick `[ ]` for MEA-01-dependent halves. Phase status string to use: `Complete (DOC-01, DOC-03 một nửa — chờ MEA-01)`. Targets: REQUIREMENTS l.148 (MEA-01 "v8.2.0 hay v8.3.0"), l.231 (DOC-01), l.232 (DOC-02 "ba bảng" -> the real set incl. `notification_record`; `agent_event_replay` not unbounded); ROADMAP l.911, 1025, 1129, 1132.

### `.planning/UAT-PENDING-v1.1.md` - VIETNAMESE table
Rule at top: "Không xoá dòng nào — ... đổi trạng thái thành `✓ đã xác minh` kèm ngày và bằng chứng." Table `| # | Việc | Cần gì trên booth | REQ chặn theo |`. **A-1..A-11 already exist (A-3 is AGT-12/MEA-06).** Append the next free id (A-12+), never renumber. A-1 already carries "DOC-01" as blocked-by: keep.

### `07-EVIDENCE` / `11-RESEARCH-OPERATOR` / REFERENCE - historical, VIETNAMESE
Original lines must stay byte-identical (probe: `git diff --numstat` deletions == 0). Add a block after the cited location, in the WR-05 shape (section 4). REFERENCE: under §7.4 item 1 (l.553-557) and a one-line pointer at the §7.1 v8.1.26 row; leave l.52/410/425.

### `dslrbooth-agent/README.md` / `.planning/requirements.md` - ENGLISH
README l.129: `- Trigger server binds to \`0.0.0.0:3001\` (firewall as needed)` -> `127.0.0.1:3001` (truth: `src/triggers/server.ts:101` `app.listen(config.port, '127.0.0.1', ...)`). requirements l.69: `| NFR-3.3 | Trigger server binds to \`0.0.0.0\` (firewall as needed) | Configurable |` - last column "Configurable" is also false (no bind-host key); change to a non-configurable statement.

## 2. New file: `web-slide/retired.js`

**Analog:** `dslrbooth-agent/scripts/copy-assets.js` (tracked; tiny one-shot, `'use strict'`, CommonJS `require`, header comment explaining WHY). Second reference: `mirror-request/scripts/retention.ts` l.261-265 (`console.error(...)` then `process.exit(1)`). Neither repo has a bare guard script; copy these two conventions.

**Module system:** none of `web-slide/package.json`, `mirror-request/package.json`, `dslrbooth-agent/package.json` has `"type"` -> **CommonJS**. `web-slide/server.js` is CommonJS too. Use `require`-free file (needs no imports).

```js
#!/usr/bin/env node
// header comment: why retired (D-08: source stays, only `npm start` is guarded)
'use strict'
console.error('web-slide is RETIRED and must not be started. Room screen: mirror-request GET /display-screen. See mirror-request/docs/OPS-RUNBOOK.md section 12.')
process.exit(1)
```
The word `retired` (case-insens.) must be on stderr (doc05-probe). `web-slide/package.json`: change only `"start": "node server.js"` -> `"start": "node retired.js"`; keep `main`, deps. `git diff --name-only -- web-slide` must list only `package.json` + `retired.js`. Note `web-slide/README.md` and `server.js` still say `node server.js`; guard does not cover that (research Open Q3).

## 3. Probe/gate conventions for `<verify>` (from 18-06-PLAN l.303-312, 395-397)

Shape: `<automated>` command, followed by `<fails_when>` listing every literal failure message; `<human-check>` for non-automatable points; `<acceptance_criteria>` bullets. 18-06 messages are ASCII Vietnamese-without-diacritics; Phase 19 research drafts use ASCII English - either is fine, but pick one per plan.

Checklist:
1. Absolute paths (`/opt/mirror_request_dslrobooth/...`); read with `fs.readFileSync` inside try/catch.
2. Unreadable or unparseable input -> `console.error("UNOBSERVABLE: cannot read "+p+": "+e.code+" - fail-closed"); process.exit(1)`. Network failure = UNOBSERVABLE, never pass. "Parser found too few items" (e.g. <12 CREATE TABLE) is also UNOBSERVABLE.
3. Strip comment lines before source matching: `t.split("\n").filter(l=>!/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n")`. For docs, restrict to the section slice (`doc.search(/^## 2\. /m)`..`^## 3\. `).
4. One-liner shape `node -e '...'` in single quotes; no `'` inside; double-quoted JS strings; ASCII-only messages; Vietnamese marker matched as `CHƯA ...` escapes or via regex escapes, never typed in the shell.
5. No `jq`, no `sqlite3` CLI: JSON via `node -e`; SQLite via better-sqlite3 `{readonly:true}` on a COPY only, run with `/usr/local/bin/node` first on PATH.
6. Never write a literal environment-variable access string (secret-read hook); build by concatenation if truly needed. Pass config via `env:{...}` objects, not `process.env.X` text where avoidable.
7. Each message names the failure precisely and says what NOT to conclude (e.g. "rc 1 alone is not proof"). Use a control/mutant: RED first, GREEN, then mutants (doc05: exit 0, silent exit 1, start restored).
8. Gate claims, not headings. Derive lists from source (CREATE TABLE regex, classifier regex from `queueService.ts`), not from a hand list.
9. Scope gate: `git -C /opt/mirror_request_dslrobooth diff --name-only <base> -- <files>` plus `git status --porcelain <files>`; any hit = "FILE NGOAI PHAM VI" style failure. Record `<plan> BASE: <sha>` line like 18-06.
10. Commit with explicit paths only (`state.json` modified and `milestone.lock` untracked are GSD-written).
11. Nothing that spawns `pm2`, starts the service, calls the dslrBooth API, or opens `mirror-request/data/` production files.

## 4. Dated append-only correction (WR-05 shape)

Source: `.planning/phases/18-agent-transport/18-REVIEW-DISPOSITION.md`.

(a) The table row is rewritten in place with status `fixed` and a pointer: `**Sửa ở \`18-09-PLAN.md\`, kèm tiền đề đã ĐÍNH CHÍNH — xem \`## Đính chính WR-05\` bên dưới.** Finding gốc nói ...; cả hai mệnh đề đã bị đo bác bỏ (...)`. The false verification label leaves the row.

(b) A separate section at the end: `## Đính chính WR-05`. Structure: quote the original claim verbatim as accurate history ("Dòng WR-05 của bản disposition đầu tiên mang nhãn `Đã xác minh bởi orchestrator` cho hai mệnh đề: ... **Cả hai đều sai**"), then state why the label was wrong, then `Phép đo bác bỏ (18-09, 2026-10-08; số liệu đầy đủ ở <MEASUREMENTS file>):` followed by a numbered list `1. **<finding>.** <file:line> ...`.

Imitate for Phase 19: wording `**Đính chính 2026-10-09:**` (live docs, same line/paragraph as ROADMAP `34768ac`) or a `#### Đính chính 2026-10-09` block placed immediately after the quoted original (historical files). Content: original claim stays byte-identical; state "Release notes ghi `/api/cancel` ở v8.3.0 (2026-08-10), không phải v8.2.0"; cite URL `https://dslrbooth.com/releases/lumabooth_windows/` + `retrieved 2026-10-09`; add `Phiên bản đang chạy trên booth: CHƯA ĐO (MEA-01)`. The v8.1.26 -> v8.2.0 retake-adjacent correction (cancel button, release notes) goes in the same block for REFERENCE §7.1.

Live-vs-historical rule (research table): class a (edit live): DEPLOYMENT 495/605, REQUIREMENTS 148/231, ROADMAP 911/1025/1129/1132. Class b named by DOC-01 (append only): 07-EVIDENCE after l.231, 11-RESEARCH-OPERATOR below the table, REFERENCE §7.4(1). Class b leave untouched: REFERENCE l.52/410/425, `11-CONTEXT.md`, `11-RESEARCH.md`.

## 5. FENCED - must NOT be touched

Phase 13 (owned by Phase 13; flag that its "claim to fix" premise is moot, but do not edit):
`/opt/mirror_request_dslrobooth/.planning/phases/13-operator-gate/*` (incl. `13-CONTEXT.md:178`, `13-01-PLAN.md:114,151`, `13-MEASUREMENTS.md`).

Also leave byte-identical: `11-CONTEXT.md`, `11-RESEARCH.md` (v1.0 milestone).

Phase 18 `covered_files` (touching re-stales `18-VERIFICATION.md`, 31 entries; digest `v2:sha256:499e4eb9...`):
- `.planning/phases/18-agent-transport/18-0{1..9}-PLAN.md` and `18-0{1..9}-SUMMARY.md` (18 files)
- `dslrbooth-agent/src/agent.ts`, `dslrbooth-agent/src/commands.ts`, `dslrbooth-agent/src/liveConfig.ts`, `dslrbooth-agent/src/triggers/server.ts`
- `dslrbooth-agent/test/command-retry-until-ready.test.ts`
- `mirror-request/src/agent/agentConfigContract.ts`, `mirror-request/src/agent/agentServer.ts`, `mirror-request/src/app.ts`, `mirror-request/src/index.ts`, `mirror-request/src/ingestion/dbPoller.ts`, `mirror-request/src/ops/healthRoute.ts`, `mirror-request/src/queue/queueService.ts`
- `mirror-request/test/agent-send-command-failure.test.ts`, `mirror-request/test/health-ingestion.test.ts`, `mirror-request/test/queue-stale-session-end.test.ts`

NOT covered (safe): `18-REVIEW-DISPOSITION.md`, `18-UAT.md`, `18-06-MEASUREMENTS.md`, `18-VERIFICATION.md` itself. WR-06 row (l.36, status `open`) may be flipped to `closed`. Also no GSD-written `.planning/state.json` / `.planning/milestone.lock`, no `git add -A`, no `.planning/codebase/STACK.md` hand edit.

## Shared patterns

- Language per file: runbook EN; DEPLOYMENT, ROADMAP, REQUIREMENTS, REFERENCE, UAT, v1.0 evidence VI; Agent README/requirements EN.
- Marker literal: `CHƯA ĐO (MEA-01)`; pin line exactly `Pinned dslrBooth version: CHƯA ĐO (MEA-01)`; vendor versions (`v8.3.0`, `v8.2.0`, `v8.1.28`, `v8.3.1`) only on lines that also say "release notes".
- Placeholders only in runbook examples (no `https://fotoshare.co/i/`, no `@` addresses, no real job ids).
- Runbook rows must cite an identifier that exists in `mirror-request/src`, `scripts` or `package.json` (citation-resolves probe).

## No Analog Found

| File | Reason |
|---|---|
| bare guard script | No existing stderr-and-exit-1 entry script; compose from `copy-assets.js` + `retention.ts` error tail |
| Doc-reading tests | Repo has none; use inline `node -e` probes (research decision) |

## Metadata

**Scope searched:** `mirror-request/docs`, `DEPLOYMENT.md`, `.planning/*.md`, Phase 18 plan/disposition/verification, `mirror-request/scripts`, `dslrbooth-agent/scripts`, three `package.json`.
**Date:** 2026-10-11
