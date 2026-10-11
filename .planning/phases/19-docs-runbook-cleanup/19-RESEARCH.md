# Phase 19: Docs, Runbook & Cleanup - Research

**Researched:** 2026-10-09
**Domain:** Operational documentation truth-maintenance (runbook, deployment guide, evidence files) + one package.json guard. No product code.
**Confidence:** HIGH on repo/code/vendor facts (each re-read this session); MEDIUM on plan decomposition; LOW only where tagged `[ASSUMED]`.

<user_constraints>
## User Constraints (from CONTEXT.md)

There is **no `19-CONTEXT.md`** (the user chose to plan without one). The constraints below are copied from the orchestrator brief, which carries the user's decisions, and from the ROADMAP Phase 19 section (authoritative scope).

### Locked Decisions
- Plan **all five** DOC requirements (DOC-01..DOC-05). Do not reopen.
- Phase 13 has never been executed, so the **MEA-01-dependent halves of DOC-01 and DOC-03 are explicitly deferred, not guessed**: the doc carries an explicit `CHƯA ĐO (MEA-01)` marker where the running/pinned dslrBooth version belongs.
- **A guessed or inferred version number is a FAILURE**, not a convenience. Documents must say what was actually measured, "kể cả những chỗ bất lợi".
- No REQ in this phase writes product code.
- Hard environment constraints: no `jq` on the host (parse JSON with `node -e`); NEVER write to the real backend DB (read-only SELECT only, and only on a copy); NEVER call the dslrBooth Local API directly; never touch `mirror-request/data/` production files except through a read-only copy; the service stays DOWN; never run `state.sync`; `.planning/state.json` (modified) and `.planning/milestone.lock` (untracked) are GSD-written - report, do not revert; secret-read hook blocks literal env-var access strings in Bash; `npm run typecheck` covers only `src/**`.

### Claude's Discretion
- Everything not listed above: runbook section placement, plan/wave decomposition, probe design, wording of corrected success criteria.

### Deferred Ideas (OUT OF SCOPE)
- Fixing the retry-charge on the Agent's `a local session started while waiting for the start screen` ack: that is backlog **Phase 999.3** (ROADMAP.md:1301). DOC-04 documents it; it must not fix it.
- Any change to Phase 11 code; REFERENCE §7.3's "disable Retake" is a documentation item (DOC-03), not a code change and not a new decision.
- Backfilling MEA-01 values (needs a human at the booth; Phase 13).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| DOC-01 | Claim `/api/cancel` version corrected in `07-EVIDENCE` and `11-RESEARCH-OPERATOR`, resolved by MEA-01 | **Premise is false** (see Finding 2). Vendor release notes list `/api/cancel` under **v8.3.0 (2026-08-10)**, which matches the repo. Off-booth half = remove the *false conflict*, add dated annotations + `CHƯA ĐO (MEA-01)` slots. Full 21-hit classification below. |
| DOC-02 | Retention table `OPS-RUNBOOK` §2 complete | Runbook exists at `mirror-request/docs/OPS-RUNBOOK.md` §2; **four** tables (not three) are missing; one of them is bounded. Per-table real behaviour with constants and line numbers below. |
| DOC-03 | Runbook states attempt model only works with Retake ON, vendor-undocumented, pinned version | Vendor-undocumented status re-verified from vendor sources today. Pinned version = deferred slot. `RETAKE_GRACE_MS` finding means REFERENCE §7.3's "Retake OFF = 0 s" must NOT be copied. |
| DOC-04 | Runbook `/api/start` error-string table + how to read each | Official strings verified verbatim from vendor Postman collection; measured counts re-verified on a read-only DB copy; retry-charge behaviour derived from the real classifier regex. |
| DOC-05 | `web-slide` `npm start` prints a warning and exits 1 | Mechanism tested here (npm 11.12.1): exit code passes through unchanged. Red/green/mutant probe written and run. |
</phase_requirements>

## Summary

Six of the brief's "already measured" premises were re-checked, and **three need correcting before planning**. (1) `docs/OPS-RUNBOOK.md` is not missing: the runbook lives at `mirror-request/docs/OPS-RUNBOOK.md` (2398 lines, 14 sections, last touched by Phase 11); every phase that wrote "docs/OPS-RUNBOOK.md" meant that path relative to `mirror-request/`. DOC-02/03/04 **edit** it. (2) The vendor release notes do **not** list `/api/cancel` under v8.2.0. Fetched raw from `dslrbooth.com/releases/lumabooth_windows/` today, the only `/api/cancel` line on the page is inside the **v8.3.0 (August 10, 2026)** block, and the per-version pages agree (v8.3.0: 1 hit, v8.2.0: 0 hits). The repo's "≥ v8.3.0" is therefore *consistent* with the vendor; the "v8.2.0" claim is the false one, and it lives in REFERENCE §7.4(1), ROADMAP, and REQUIREMENTS. (3) The retention table is missing **four** growing tables (`notification_record` is the fourth), and `agent_event_replay` is not unbounded.

The user's decision still stands in shape (deferred `CHƯA ĐO (MEA-01)` slots, no guessed version) but DOC-01's off-booth half changes direction: the work is to **retract the invented conflict** and make every live statement of the `/api/cancel` floor cite the vendor fact, not to "replace a false v8.3.0 claim with v8.2.0". The orchestrator should surface this to the user before planning, because it contradicts the stated premise of their decision.

Two further things shape the plan. Phases 15 and 16 are not built, so the soft ordering "write after 14-17" cannot be satisfied: the docs must carry an as-of stamp and a ledger of rows Phases 15/16 will invalidate (event_photo local copies; NAK classification). And Phases 14/17/18 each *forbade themselves* from editing the runbook and handed the debt to "Phase 19 (DOC-02/DOC-04)": §8 (retry budget, hand re-arm), §10 (alert shares `NOTIFY_WEBHOOK_URL`), §3 (`NOTIFY_MAX_RETRIES` default), and the `stall_reason` vocabulary are already stale against shipped code. None of those is in the five DOC requirements. That is a scope decision for the user (Open Question 1).

**Primary recommendation:** Plan four plans in three waves (DOC-05+WR-06 / DOC-01 sweep / runbook §2 / runbook §6+§14), edit the existing runbook in place, write every deferred half as the literal token `CHƯA ĐO (MEA-01)`, and gate each doc claim with a fail-closed source-derived probe (tested drafts below), never with a heading grep.

## Architectural Responsibility Map

For a docs phase the "tier" question is *who owns the truth a sentence asserts*. A sentence must be verified against its owner, not against another document.

| Claim class | Truth owner (primary) | Secondary | Rationale |
|-------------|----------------------|-----------|-----------|
| Vendor behaviour/version (`/api/cancel` floor, error strings, "retake undocumented") | Vendor pages: `dslrbooth.com/releases/...`, Postman collection, `support.lumasoft.co` | - | Re-fetchable today; time-varying, so cite URL + retrieval date |
| Running/pinned dslrBooth version, auto-update state | **Booth PC (Phase 13 MEA-01)** | - | Cannot be known from this host. Only a human at the booth. Token: `CHƯA ĐO (MEA-01)` |
| Retention/purge behaviour | Server code constants (`agentServer.ts`, `localStore.ts`, `scripts/retention.ts`) | host crontab (`db:backup`) | Cite identifier + file; a probe resolves each cited identifier |
| Retry-charge / NAK classification | `queueService.ts` `onAgentAck` regex + `handleStall` | Agent `commands.ts` strings | Derive the doc's yes/no from the real regex, not from prose |
| `web-slide` startability | `web-slide/package.json` `scripts.start` | - | Test by running `npm start` in an isolated safe way |
| Agent bind address | `dslrbooth-agent/src/triggers/server.ts:101` | - | Docs must follow the code (WR-06) |

## Standard Stack

No libraries are added and no packages are installed this phase.

### Core (tools only)
| Tool | Version | Purpose | Why |
|------|---------|---------|-----|
| node | v24.15.0 at `/usr/local/bin/node` [VERIFIED: `node --version`] | all verify probes via `node -e` | `jq` and `sqlite3` are absent [VERIFIED: `which sqlite3 jq` printed nothing] |
| npm | 11.12.1 [VERIFIED: `npm --version`] | DOC-05 `npm start` exit-code behaviour | tested below |
| vitest | 2.1.9 (both repos, per brief) | regression floor only (server 116 files / 1367 tests, Agent 23 / 310) [CITED: brief; 18-UAT.md:115 for 116/1367] | phase touches no `src/**` |
| curl | present [VERIFIED: used] | vendor page fetch | vendor facts are re-fetchable |

**PATH trap:** `/usr/bin/node` is v25.9.0 but `better-sqlite3` is built for v24.15.0 [CITED: UAT-PENDING-v1.1.md §D]. Any probe that opens SQLite must run with `/usr/local/bin` first (it is, in this shell: `command -v node` = `/usr/local/bin/node`).

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| New vitest doc tests | node -e probes in plan `<verify>` | The repo has no doc-reading test (grep of `test/` for `readFileSync.*RUNBOOK` returned nothing). Adding vitest files for prose is new surface and would raise the green floor; house style is inline probes. |

**Installation:** none.

## Package Legitimacy Audit

No external packages are installed or recommended by this phase. **Packages removed due to SLOP:** none. **Packages flagged SUS:** none. (Skipping `package-legitimacy check`: nothing to check.)

## Architecture Patterns

### Claim-to-truth flow (documentation as assertions)

```
vendor pages ──(curl, dated)────────────┐
production DB copy (read-only SELECT)───┤
code constants / regexes (grep+read)────┼──> fail-closed probe (node -e) ──> PASS/UNOBSERVABLE
13-MEASUREMENTS.md (Phase 13, EMPTY)    │          │
        │ (CHƯA ĐO)                     │          v
        v                               │   doc sentence is allowed to exist
marker  CHƯA ĐO (MEA-01) ───────────────┘   only if its probe ran
        │
        v  (after Phase 13)  backfill task replaces marker with the measured string, copied verbatim
```

### Where each requirement lands (all paths verified to exist)

| REQ | File | Section / lines | Nature of edit |
|-----|------|-----------------|----------------|
| DOC-02 | `mirror-request/docs/OPS-RUNBOOK.md` | §2 `## 2. What happens to your data (retention)` lines 79-107 | rewrite table + the false "no retention job as of Phase 1" paragraph (lines 91-106) |
| DOC-04 | same | §6 (`### stall_reason vocabulary` line 481 is the natural neighbour) | new subsection `/api/start error vocabulary`; add `booth_busy_timeout` to the closed vocabulary |
| DOC-03 | same | §14 (`### The operational precondition everything above rests on` line 2305) | add Retake-ON precondition, undocumented-behaviour statement, version-pin slot, upgrade policy |
| DOC-01 | `DEPLOYMENT.md` 495, 605; `.planning/ROADMAP.md`; `.planning/REQUIREMENTS.md`; annotations in `07-EVIDENCE` and `11-RESEARCH-OPERATOR`; correction note in REFERENCE §7.4 | see classification table | append-only except live planning docs |
| DOC-05 | `web-slide/package.json` + new `web-slide/retired.js` | `scripts.start` | guard |
| WR-06 | `dslrbooth-agent/README.md:129`, `dslrbooth-agent/.planning/requirements.md:69` | one line each | doc follows code |

**Does a doc exist that plays the runbook role? Overlap report.** `DEPLOYMENT.md` (621 lines, Vietnamese) states of itself: "Tài liệu này là **trình tự triển khai** ... Nó không thay thế hai runbook vận hành đã có" and points to `mirror-request/docs/OPS-RUNBOOK.md` and `dslrbooth-agent/docs/OPS-RUNBOOK-AGENT.md` [VERIFIED: DEPLOYMENT.md:3-9]. Overlap is by design (it cross-references OPS-RUNBOOK §§ 3, 6, 8, 14). **Recommendation: the runbook stays the existing file; do NOT create `docs/OPS-RUNBOOK.md` at repo root and do NOT fold the runbook into DEPLOYMENT.md.** CONTRIBUTING.md:61-67 already prescribes the split (env var/port/step -> DEPLOYMENT.md; server operations -> `mirror-request/docs/OPS-RUNBOOK.md`; booth operations -> `OPS-RUNBOOK-AGENT.md`). DEPLOYMENT.md:8 is itself stale ("129 KB, 13 mục"; the file is 149454 bytes, 14 `## ` sections) - a one-token fix.

### Anti-Patterns to Avoid
- **Heading greps as evidence.** A gate that finds `## 2.` proves nothing. Probe claims, not headings.
- **`grep -c 8.3.0 == 0` as a DOC-01 gate.** Wrong in both directions (see Pitfall 1).
- **Copying REFERENCE §7.3 / §7.4 prose into the runbook.** Both contain claims this research could not reproduce.
- **`git add -A` / `git commit -a`.** `.planning/state.json` is modified and `.planning/milestone.lock` is untracked, both GSD-written. Always commit with explicit paths.

## Finding 1 - the runbook exists (correction to brief item 3)

[VERIFIED: `find . -iname '*RUNBOOK*'` outside node_modules/.git returned exactly `./mirror-request/docs/OPS-RUNBOOK.md`, `./dslrbooth-agent/docs/OPS-RUNBOOK-AGENT.md`]. `mirror-request/docs/OPS-RUNBOOK.md`: 2398 lines, 149454 bytes, sections 1-14, last commit `1fa0dd8 docs(11-05)`. Nothing from Phases 13/14/17/18 is in it. `docs/` does not exist at repo root [VERIFIED: `ls docs` -> No such file]. Phase 14/17/18 plans refer to it as `docs/OPS-RUNBOOK.md` or `OPS-RUNBOOK.md`, always meaning the `mirror-request/` one [VERIFIED: 17-03-SUMMARY.md:215 "docs/OPS-RUNBOOK.md §10 chưa sửa"; §10 of that file is the ingestion VIEW with the "Accepted risks" block at line 1593 and the NOTIFY_WEBHOOK_URL sharing risk at line 1613].

**Runbook drift already on the books (not covered by any DOC REQ)** - each verified against code today:

| Runbook location | Stale claim (verbatim) | Truth in code | Owner that deferred it |
|------------------|------------------------|---------------|------------------------|
| §2 lines 91-93 | "There is no built-in retention job, TTL, or cleanup tooling in this service as of Phase 1." | `scripts/retention.ts` (`npm run db:retention`) and `scripts/backupDatabase.ts` (`npm run db:backup`) exist; `package.json` scripts `"db:backup"`, `"db:retention"` [VERIFIED: grep] | 14-07 (DOC-02) |
| §6 `stall_reason` table lines 485-490 | closed vocabulary of **three** values | `failJob(jobId, 'booth_busy_timeout')` at `queueService.ts:839` is a fourth; the runbook has no mention (`grep booth_busy` in the runbook: empty) | Phase 12, never documented |
| §3 table (NOTIFY_MAX_RETRIES) and §8 "The retry budget" lines 1022-1037 | "shipped default of `2` ... **3 total delivery attempts**" | `NOTIFY_MAX_RETRIES: toNum('NOTIFY_MAX_RETRIES', 6)` and `NOTIFY_RETRY_BASE_DELAY_MS ... 5000` (`config.ts:250-251`) -> 7 attempts, 315 s | 17-01 (NOT-03) |
| §8 "Re-arming a failed notification by hand" lines 1001-1020 | `UPDATE notification_record SET status='pending'...` as the only way | CMS-08 resend control now exists (17-05) | 17-05 |
| §10 line 1613 | "The alert shares `NOTIFY_WEBHOOK_URL` with the guest-photo receiver." | `ALERT_WEBHOOK_URL: get('ALERT_WEBHOOK_URL') ?? ''` (`config.ts:302`), no fallback | 17-03 (NOT-05) |
| `DEPLOYMENT.md:188` | lists `BOOTH_RELEASE_TIMEOUT_MS=120000` among live defaults | runbook §3 itself says it is "Vestigial as of Phase 11" (`OPS-RUNBOOK.md:223`) | Phase 11 |

## Finding 2 - the `/api/cancel` version "conflict" does not exist (correction to brief item 2)

**Vendor fact, fetched this session** (`curl -sSL https://dslrbooth.com/releases/lumabooth_windows/`; `releases.lumabooth.com` 301-redirects there) [VERIFIED: raw HTML saved to scratchpad; `grep -c 'api/cancel' rel.html` = 1]:

```
html line 4041  v8.3.0   (heading)      html line 4042  August 10, 2026
html line 4088  <li>Booth API's <code>/api/cancel</code> command now works correctly instead of returning "Invalid command specified".</li>
html line 4104  v8.2.1   (next heading: so line 4088 is inside the v8.3.0 block)
```
Per-version pages: `.../v8.3.0/` -> 1 hit, `.../v8.2.0/` -> 0 hits [VERIFIED: curl + grep -c]. The probe `vendor-probe.js` below re-asserts this and exited 0 on 2026-10-09.

**Consequences:**
- The ROADMAP/REQUIREMENTS/brief statement "release notes list `/api/cancel` under v8.2.0 (2026-06-09)" is **not reproducible**. `REFERENCE-...md:52` itself says "Release notes v8.3.0 ... chỉ đáng tin từ 8.3.0"; REFERENCE §7.4(1) at line 553 contradicts its own line 52. The repo documents `07-EVIDENCE:228-229` and `11-RESEARCH-OPERATOR:17` quote the release note **correctly**.
- Probable origin [ASSUMED, A1]: the v8.2.0 block (html line 4153) contains "The cancel button now appears during photo review even when a custom 'Say Cheese' image is loaded, so guests can retake their photos" - a UI button, not the API. A grep for "cancel" near 2026-06-09 would hit it.
- Second misattribution, same cause: REFERENCE §7.1 and ROADMAP:91/1129/1147 and PROJECT.md:106 say the vendor changed retake behaviour at **v8.1.26**. On the live page that "cancel button" sentence is in **v8.2.0**, and the v8.1.26 block contains only the Canon M50 "cancelling a session" line [VERIFIED: per-version pages; `v8.2.0.html` matches `cancel button now appears`, `v8.1.26.html` does not]. v8.1.28 (Session Gallery replaces thumbnails on the sharing screen) and v8.3.1 ("camera could no longer be triggered after pressing Cancel or Retake on the last photo of a session") are confirmed. **DOC-03 must cite v8.2.0, v8.1.28, v8.3.1 - not v8.1.26** - and must say "as of 2026-10-09 release notes" because the page is mutable. Whether the page differed on 2026-10-02 is unknowable [ASSUMED, A2]; it does not matter: today's page is the authority and the probe re-checks it at execute time.
- "≥ v8.3.0" is the floor for `/api/cancel` *working correctly*. For earlier versions the note implies the command existed but returned "Invalid command specified" [ASSUMED inference from the note's wording, A6]. It says nothing about `/api/cancel` semantics (what it cancels); the official Postman collection has no `cancel` at all (`grep -c -i cancel postman.json` -> 0) [VERIFIED].

**DOC-01 reclassification.** Off-booth half = *retract the invented conflict* and make each live statement of the floor cite v8.3.0 with URL + retrieval date + `CHƯA ĐO (MEA-01)` for the running version. Booth half (deferred) = replace the marker with the About-screen string once Phase 13 produces it.

### DOC-01 hit classification (re-ran `grep -rn '8\.3\.0' --include='*.md' . --exclude-dir=node_modules --exclude-dir=.git`: **21 line hits in 10 files**, matching the brief's 10-file list)

Classes: **(a)** live assertion to correct/annotate in this phase; **(b)** historical record, leave byte-identical (append-only note allowed only where the criterion names the file); **(c)** owned by another phase, do not touch.

| File:lines | What it says | Class | Action |
|------------|--------------|-------|--------|
| `DEPLOYMENT.md:495` | "`/api/cancel` ... chỉ đáng tin từ v8.3.0" (end of §9 item 5) | **a** | True per vendor. Rewrite to: floor v8.3.0 (release notes, 2026-08-10, URL, retrieved date); booth version `CHƯA ĐO (MEA-01)` |
| `DEPLOYMENT.md:605` | §12 checklist: "ghi lại phiên bản dslrBooth (About) — /api/cancel chỉ đáng tin từ v8.3.0" | **a** | Keep the unchecked box; same wording fix + marker. Do not tick it |
| `.planning/REQUIREMENTS.md:148` (MEA-01) | "quyết định `/api/cancel` (v8.2.0 hay v8.3.0)" | **a** | Remove the false alternative; MEA-01 decides *whether the booth is at/above 8.3.0* |
| `.planning/REQUIREMENTS.md:231` (DOC-01) | "repo ghi v8.3.0, release notes liệt kê v8.2.0" | **a** | Correct with a dated `Đính chính 2026-10-09` (precedent: ROADMAP SC4 correction, commit `34768ac`) |
| `.planning/ROADMAP.md:911` | conditional table: "DOC-01 sửa claim v8.3.0 / v8.2.0" | **a** | same correction |
| `.planning/ROADMAP.md:1025` (Phase 16 note) | "(repo ghi v8.3.0, release notes liệt kê v8.2.0 — DOC-01 giải quyết)" | **a** | same correction (text only; Phase 16 scope unchanged) |
| `.planning/ROADMAP.md:1129, 1132` (Phase 19) | the "two claims disagree" paragraph + SC1 | **a** | rewrite using the corrected SC1 wording below |
| `.planning/REFERENCE-...-10-02.md:52, 410, 425` | v8.3.0 (consistent with vendor) | **b** | leave |
| `.planning/REFERENCE-...-10-02.md:553-557` (§7.4 item 1) | "release notes ghi `v8.2.0` (2026-06-09)" | **b** (dated record) with a wrong claim | do not rewrite; append a dated `Đính chính 2026-10-09` block under §7.4 item 1 (and a one-line pointer at §7.1's v8.1.26 row) |
| `.planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md:228-229` | "cần ≥ v8.3.0 ... (release notes v8.3.0: ...)" | **b**, named by DOC-01 | claim is correct; **append-only** dated annotation after line 231 (vendor URL, retrieval date, `CHƯA ĐO (MEA-01)`); the original sentence stays byte-identical |
| `.planning/milestones/v1.0-phases/11-retake-approval-anchor/11-RESEARCH-OPERATOR.md:17` | table cell quoting v8.3.0/8.3.1/8.1.28 release notes | **b**, named by DOC-01 | append-only annotation below the table; do not edit the cell |
| `.planning/milestones/v1.0-phases/11-retake-approval-anchor/11-CONTEXT.md:173` | Deferred: "`/api/cancel` (dslrBooth ≥ v8.3.0) ..." | **b** | leave |
| `.planning/milestones/v1.0-phases/11-retake-approval-anchor/11-RESEARCH.md:36` | "... dslrBooth ≥ v8.3.0, unconfirmed — Q1" | **b** | leave (a record of what was unconfirmed then) |
| `.planning/phases/13-operator-gate/13-CONTEXT.md:178` | "ghi claim `/api/cancel` ≥ v8.3.0 mà DOC-01 phải sửa" | **c** | do not touch; flag to Phase 13 that its "claim to fix" premise is moot |
| `.planning/phases/13-operator-gate/13-01-PLAN.md:114, 151` (+ non-hit mentions 150, 370) | same premise inside Phase 13's tasks | **c** | do not touch |

Also outside the `8.3.0` grep but part of the same disease: `.planning/phases/18-*/` and others do not repeat the claim. `.planning/codebase/STACK.md:30` ("`web-slide`: `npm start` runs `server.js`") becomes stale after DOC-05; it is a generated map - regenerate via map-codebase later, do not hand-edit (LOW priority).

**The grep gate in SC1 cannot mean "no hits".** After correct work the exact grep still returns the (b)/(c) historical hits plus the new annotations. The gate must classify each hit by file against the table above and fail on an unclassified file; draft in Code Examples (`doc01-probe.js`).

## Finding 3 - DOC-02, real behaviour per table (item 6)

`localStore.ts` has **14** `CREATE TABLE IF NOT EXISTS` statements [VERIFIED by `doc02-probe.js`: registration, queue_job, processed_id, db_poll_cursor, notification_record, booth_state, webhook_replay, agent_event_replay, pending_print, event, active_event, event_photo, agent_config, schema_version] and `MIGRATIONS` has 20 entries (`localStore.ts:332` `export const MIGRATIONS ...`; last `version: 20` at line 617). Every DELETE in `src/` and `scripts/` [VERIFIED: `grep -rn 'DELETE FROM' src scripts`]: `localStore.ts:1448` (agent_event_replay), `:1528-1534` (retention pair), `:2497` (event_photo by event), `:2549` (event_photo by job), `:2576` (event). Nothing else.

| Table | Real behaviour today | Evidence (verbatim) | In ROADMAP's "three"? |
|-------|---------------------|---------------------|-----------------------|
| `registration`, `processed_id`, `queue_job` | Grow per registration; deleted **only** by `npm run db:retention` (manual; `RETENTION_DAYS` has no default; dry-run unless `RETENTION_APPLY=yes-delete`; prod needs `RETENTION_CONFIRM_PRODUCTION=yes` + a backup newer than 24 h). **No cron installed.** | `localStore.ts:1531-1534` DELETEs; `scripts/retention.ts:11` "RETENTION_DAYS            REQUIRED, no default."; `UAT-PENDING-v1.1.md` B-2 | no (already in table) |
| `webhook_replay` | **Unbounded, no purge anywhere** (`grep webhook_replay src`: only create/select/insert/count, and a comment at `localStore.ts:1489` "deliberately NOT touched"). Writes only from `/on-register`; prod copy has 0 rows | `localStore.ts:1421-1430` | no (already in table; add the "no purge" fact) |
| **`notification_record`** | One row per guest notification; deleted only by the same retention pair (`localStore.ts:1529`). **Absent from §2.** | `localStore.ts:1529` | **NOT in the criterion's list - the fourth missing table** (14-07-SUMMARY.md:218 names it; the ROADMAP does not) |
| **`agent_event_replay`** | **BOUNDED.** Purged once at construction and then hourly in a timer started by `start()`; window 48 h, which must stay > the Agent outbox's 24 h `MAX_AGE_MS` | `agentServer.ts:17` `const REPLAY_PURGE_INTERVAL_MS = 60 * 60 * 1000;` `:27` `const REPLAY_RETENTION_MS = 48 * 60 * 60 * 1000;` `:84` `this.store?.purgeAgentEventReplay();` `:240` `this.startReplayPurgeTimer();` `localStore.ts:1447` `purgeAgentEventReplay(before = Date.now() - 48 * 60 * 60 * 1000): number {` (default duplicated; boot purge uses the store default, timer uses `replayRetentionMs`) | **Criterion wording is out of date**: it is not "unbounded" |
| **`pending_print`** | Marked `expired`/`resolved`, **never deleted by age or status**; the sole delete is the STO-05 pair. So unbounded between manual retention runs | `localStore.ts:2246` `// Expired rows are marked, never deleted — see the table declaration.`; comment block at `:735-745` documents the STO-05 exception | yes |
| **`event_photo`** | **Never touched by retention** (guest photo history cannot be recovered). Deleted only by an operator: CMS `GET /photos/clear` + `POST /api/photos/clear` (all photos of one event, typed confirmation), `GET /photos/delete` (one job), or deleting the event (`deleteEvent` transaction) | `scripts/retention.ts:44` "event_photo is never deleted"; `localStore.ts:2487` "The ONLY delete path for photo history"; `cmsPhotoRoutes.ts:137,170,221`; `localStore.ts:2575` | yes |

Bounded-by-design (state in one line, do not table-row): `db_poll_cursor` (2 rows), `booth_state` (1), `active_event` (1), `agent_config` (1, plus one-step history), `event` (operator-created), `schema_version` (<= 20 rows). Production copy counts, **for the planner only** (do not hard-code into the runbook): registration 225, processed_id 224, queue_job 220, pending_print 49, event_photo 23, notification_record 11, event 1, webhook_replay 0, agent_event_replay 0 [VERIFIED: read-only copy of `data/extension-service.sqlite*` in scratchpad, file mtime 2026-10-04]. That copy has **no `schema_version` table** (query error `no such table: schema_version`): production has never run the Phase 14 code, so the first start after deploy runs migrations - worth one sentence in §2.

Off-table growth the section should also name (all [VERIFIED]): logs `maxFiles: '14d'` (`logger.ts:68`); backups `BACKUP_KEEP_COUNT` default 48 (`config.ts:21`), live dir `/home/tsd/mirror-request-backups` holds 48 `.sqlite` + 48 `.manifest.json` (96 files) refreshed by a `*/15` crontab entry guarded by a `PATH=` line [VERIFIED: `crontab -l`, `ls`]; the old hand-copied `mirror-request/data/backups/` (23 files, locked by Phase 13 D-07) is outside rotation.

**Corrected SC2 wording (proposed):** "§2 of `mirror-request/docs/OPS-RUNBOOK.md` has a row for each of the eight tables that grow (`registration`, `webhook_replay`, `processed_id`, `queue_job`, `notification_record`, `agent_event_replay`, `pending_print`, `event_photo`), each stating the real retention behaviour with the identifier that implements it, plus one line naming the six bounded-by-design tables; `agent_event_replay` is described as purged (48 h window, hourly), not as unbounded; the sentence 'no built-in retention job ... as of Phase 1' is replaced by the real `db:retention` / `db:backup` behaviour. Rows whose behaviour Phase 15 will change (`event_photo` local copies, PHO-03) are marked `NOT SHIPPED`."

## Finding 4 - phase ordering reality

`ROADMAP.md` progress table [VERIFIED: lines ~890-899]: 13 `0/5 Planned`, 14 `7/7 Complete`, 15 `0/TBD Not started`, 16 `0/TBD Not started`, 17 `5/5 Complete (CMS-08 chờ UAT)`, 18 `9/9`, 19/20 not started. The ROADMAP's soft order ("write after Phase 14-17 so the retention table and error vocabulary match shipped behaviour") cannot be met for 15/16. **Write for what is shipped (14, 17, 18), stamp every behavioural statement `as of <commit>`, and list the rows Phases 15/16 will invalidate** so those phases' definitions of done include a runbook update:
- Phase 15: `event_photo` local asset store (`data/photos/<jobId>.jpg` does not exist in code today [VERIFIED: grep]); late-upload assignment semantics (also 14-07's B-3 hand-off).
- Phase 16: NAK classification (BTH-03), `stale_queue_expiry`, `/health` queue-depth warning, CMS queue page.

Phase 13 status [VERIFIED]: `ls 13-operator-gate` shows 5 `*-PLAN.md`, 0 `*-SUMMARY.md`; `13-MEASUREMENTS.md` fields (`Ngày đo`, `Máy booth`, `Phiên bản dslrBooth`, `Nguồn`, `Auto-update`, `Bằng chứng auto-update`) all read `CHƯA ĐO`; REQUIREMENTS.md lines 148-153 and 157-159 are `[ ]`. Side observation useful to Phase 13: the host rebooted 2026-10-08 08:19 (`uptime -s`) and no PM2 daemon was running afterwards (my `pm2 list` had to spawn one) - independent confirmation of OPS-01/C2.

## Finding 5 - DOC-03 content, and what NOT to copy

Verified today (vendor sources): the triggers article `support.lumasoft.co/en/articles/12831651-triggers-webhooks-and-api` lists exactly 10 event types and has **0** mentions of "retake" or "cancel"; the Postman collection has 0 "retake" and 0 "cancel" and 6 requests; the only documentation of Retake is a UI toggle "Turn ON/OFF the Retake button" in `.../articles/12831659` (Sharing Screen) [VERIFIED: curl + node text extraction]. So "vendor-undocumented" is a verified statement as of 2026-10-09 (for those pages).

The runbook §14 today states the auto-print precondition only (line 2305) and never that Retake must be ON, never that the behaviour is undocumented, and never a version. DOC-03 adds:
1. Precondition: Retake button **ON** (Settings -> Sharing Settings -> Sharing Screen, same UI path as the vendor article) alongside auto-print OFF.
2. Plain statement: retake = `session_end` then `session_start` is *observed* (measured 2026-08-18, gaps 3.3 s and 12.3 s per `07-EVIDENCE` §C/§D, cited in `OPS-RUNBOOK.md:2258-2260`) and *never promised* by the vendor.
3. Unfavourable parts, stated: no runtime assertion yet (OBS-05 is Phase 20); the five-scenario booth gate has never run (`11-VALIDATION.md` frontmatter `status: draft`, `nyquist_compliant: false` [VERIFIED: 11-VALIDATION.md:6-7]); auto-update state unknown until MEA-01; vendor changed retake-adjacent behaviour at v8.2.0, v8.1.28, v8.3.1 (cited from the live release notes, not v8.1.26).
4. Pinned version: `Pinned dslrBooth version: CHƯA ĐO (MEA-01)` and the upgrade policy "a dslrBooth upgrade is a change that re-runs the five gate scenarios" (REFERENCE §7.2 proposal 1; text only).
5. Retake OFF: **do not write "supported ... 0 s release"**. REFERENCE §7.3 claims turning Retake off releases the booth in "0 giây thay vì 20". The code does not do that: an unapproved `session_end` always opens grace for `retakeGraceMs`, default 20 000 (`queueService.ts:1458,1464` `setTimeout(expire, this.retakeGraceMs)`; `config.ts:210` `RETAKE_GRACE_MS: toNum('RETAKE_GRACE_MS', 20_000)`; no floor, `queueService.ts:258-260`), and the code cannot know whether Retake is off. Honest wording: "With Retake OFF the attempt model degrades to a single attempt per job; the system still waits `RETAKE_GRACE_MS` before releasing a guest who left without printing, so the operator should lower `RETAKE_GRACE_MS` explicitly; this configuration has **not** been run on a booth; whether dslrBooth then emits no `session_start` after `session_end` is unmeasured [ASSUMED, A4]." Leave the commercial decision open, keep Phase 11 code.

## Finding 6 - DOC-04 error vocabulary (items 7)

**Official `/api/start` strings, verbatim from the vendor Postman collection** (`documenter.gw.postman.com/api/collections/5516194/UVRBnmJ5`; example names in parentheses) [VERIFIED: parsed JSON examples this session]:

| ErrorMessage | Example name |
|--------------|--------------|
| `The booth is not on the start screen to start a session` | Error - Not on Start Screen |
| `Print is not an enabled booth mode. Enable in app settings.` | Error - Booth mode is not enabled |
| `The booth is locked` | Error - The booth is locked |

The collection also states "dslrBooth Professional for Windows v6.40 or later." The mode word is probably substituted (`Print` here). REFERENCE §1.3's "standard is not an enabled booth mode" is an inference, not in the collection [ASSUMED, A3]: write `<Mode> is not an enabled booth mode. Enable in app settings.` and say the collection shows only the `Print` instance.

**Measured in production** - re-run read-only on a copy: `SELECT ack_error_message, COUNT(*) ... GROUP BY 1` returned `The booth is not on the start screen to start a session` x30, `Incorrect password` x2, `Invalid JSON response: <!DOCTYPE html> ... <pre>Cannot GET /api/start</pre>` x1, `Connection failed: connect ECONNREFUSED 127.0.0.1:1500` x1 [VERIFIED]. `Incorrect password` is **not** in the Postman collection (`grep` empty) - undocumented-but-observed. Writes: `recordAckError` (`localStore.ts:1407`), so the column is durable; read it with node + `better-sqlite3 { readonly: true }` like the existing §6 "Read-only inspection" block (`sqlite3` CLI is not installed).

**Strings the table must also carry (authored by this project)** - extracted from code: `Unknown action: <action>` (`commands.ts:66`), `a local session started while waiting for the start screen` (`commands.ts:90`, AGT-08), `Request timeout (10s)`, `Connection failed: <err>`, `Invalid JSON response: <body[:200]>` (`dslrbooth/client.ts`), and the server-side fallback `no error message` (`queueService.ts` `const reason = errorMessage ?? 'no error message';`).

**How the server reads each string today** - classifier at `queueService.ts:836` `if (/not on the start screen/i.test(reason)) {`; else `:851` `this.handleStall(jobId, 'agent_nak', reason);`. Output of `doc04-probe-core.js` (regex extracted from the source file, not retyped):

| String | Branch | Retry charged? |
|--------|--------|----------------|
| `The booth is not on the start screen to start a session` | busy: `requeueNoRetry`, hold `min(10_000 * 2^(n-1), 60_000)` ms, 8th refusal -> `failJob(...,'booth_busy_timeout')` (`:837-847`) | **no** |
| `Print is not an enabled booth mode...` | `handleStall` | yes |
| `The booth is locked` | `handleStall` | yes |
| `Incorrect password` | `handleStall` | yes |
| `Invalid JSON ... Cannot GET /api/start` | `handleStall` | yes |
| `Connection failed: ... ECONNREFUSED ...` | `handleStall` | yes |
| `a local session started while waiting for the start screen` | `handleStall` (regex needs "not on the start screen"; the Agent string says "waiting for the start screen") | **yes - this is Phase 999.3** |
| `Request timeout (10s)`, `no error message` | `handleStall` | yes |

`SESSION_MAX_RETRIES` default 2 (`config.ts:197`): `handleStall` fails the job when `retries > sessionMaxRetries` (`queueService.ts:388`), i.e. the **third** charged NAK ends the guest's job. The Agent itself retries the busy string for `readyRetryTotalMs: 45_000` at `readyPollMs: 2_000` (`dslrbooth-agent/src/config.ts:23-24`) before it ever NAKs, so a busy NAK reaching the server already represents ~45 s of waiting.

Table columns to use: `ErrorMessage (verbatim)` | `Source` (vendor-documented / measured / Agent-authored) | `Seen in prod` | `Server reaction today` | `Retry charged today` (`yes`/`no`) | `How to read it / what to do`. State above the table that "Retry charged" reflects code as of this phase and **Phase 16 (BTH-03) and Phase 999.3 will change it**; the probe below is the tripwire that goes red when that happens, which is the point.

## Finding 7 - DOC-05 mechanism (item 5)

[VERIFIED: ran in scratchpad with npm 11.12.1, node 24.15.0] `npm start` with `"start": "node retired.js"` where `retired.js` is `console.error('...RETIRED...'); process.exit(1);` returns `RC=1`; inline `node -e "...process.exit(1)"` returns 1; and `"start": "echo RETIRED >&2; exit 7"` returns **7** - npm 11 passes the script's exit code through unchanged and prints no `npm ERR!` block. npm's own banner (`> t@1.0.0 start`, `> node retired.js`) goes to **stdout**; the script's `console.error` goes to **stderr**, so a test must read stderr for the warning. Older npm (<= 8) prints `npm ERR! code ELIFECYCLE` but is not in play on this host [ASSUMED for those versions, A5].

**Two traps found:**
1. `web-slide/server.js` exits 1 itself on `EADDRINUSE` (`server.js:200-202` `process.exit(1)`), so **rc 1 alone proves nothing** if port 3001 is busy. The probe must require the retirement text on stderr and the absence of the server's startup banner.
2. In the unguarded (RED) state `npm start` actually starts the app (listens, `mkdirSync('./uploads')` at `server.js:52`, appends `webhook-json.log`). A verify step that runs `npm start` before the guard exists would launch it. The probe refuses to spawn when `scripts.start` still matches `node server.js` and otherwise runs with `PORT=0`, a 15 s timeout and `SIGKILL`.

Nothing else invokes it [VERIFIED: grep across repo excluding node_modules/milestones]: `.github/workflows/ci.yml` has jobs `extension-service`, `agent`, `secrets` only; no ecosystem/systemd/compose file for web-slide is tracked (`git ls-files` for ecosystem/service/docker/yml shows only `mirror-request/ecosystem.config.js`, ci, dependabot, issue-template config); the only `npm start` mentions are `README.md:91` (Agent/server table), `DEPLOYMENT.md:228` (mirror-request), `dslrbooth-agent/README.md:135`, `OPS-RUNBOOK.md:1436` - none is web-slide. Honest limit: the guard does **not** cover `node server.js` (web-slide README's template systemd unit and its "Historical" install block use it); criterion 4 and audit L3 ask only for `npm start`. Whether to also guard `server.js` itself is Open Question 3. `git ls-files web-slide` = `.gitignore README.md index.html package-lock.json package.json server.js server.js.20260812-pre-hardening.bak` (D-08 source stays); `uploads/`, `node_modules/`, `webhook-json.log` are ignored.

## Finding 8 - WR-06 (item 8)

Both stale claims confirmed: `dslrbooth-agent/README.md:129` `- Trigger server binds to \`0.0.0.0:3001\` (firewall as needed)` and `dslrbooth-agent/.planning/requirements.md:69` `| NFR-3.3 | Trigger server binds to \`0.0.0.0\` (firewall as needed) | Configurable |`. Truth: `dslrbooth-agent/src/triggers/server.ts:101` `const server = app.listen(config.port, '127.0.0.1', () => {`, and there is no bind-host config key [VERIFIED: grep of `config.ts`/`agent.ts` for bindHost/triggerHost/listen]. So NFR-3.3's target "Configurable" is also wrong. No other stale doc claim found (searched README, both runbooks, DEPLOYMENT, SECURITY, agent `.planning/*.md`); `DEPLOYMENT.md:48` and `README.md:35` say only "trigger server 3001". The only other `0.0.0.0` doc hits are historical Phase 18 plan/research files (leave). Recorded as `18-UAT.md` "Dọn khi đóng phase" item 4 and `18-REVIEW-DISPOSITION.md:36` (`open`).

**Which requirement owns it:** none of DOC-01..05 names it, and 18-UAT's label "DOC-02/DOC-04" is wrong by REQUIREMENTS text (DOC-02 = retention table, DOC-04 = error strings). Recommendation: carry WR-06 as an unnumbered task inside the DOC-05 plan (non-runbook files, no conflicts, wave 1), cite "WR-06, handed over by 18-UAT item 4" in its commit, and add a one-line note to REQUIREMENTS Traceability rather than inventing DOC-06. When done, mark `18-REVIEW-DISPOSITION.md` WR-06 `closed` (that file is not in `18-VERIFICATION.md`'s `covered_files`).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| "Is the doc complete?" | a hand-kept list of tables/strings in the plan | derive the list from the source (`CREATE TABLE` regex over `localStore.ts`; Agent `errorMessage` literals; classifier regex from `queueService.ts`) | A hand list is the exact failure mode (the criterion's own list is already wrong) |
| Retry-charge column truth | prose reasoning | execute the regex extracted from `onAgentAck` against each string | Turns Phase 16/999.3 into an automatic doc-drift alarm |
| Vendor version facts | memory / REFERENCE | `vendor-probe.js` against the per-version pages | REFERENCE is already wrong in two places |
| Safe `npm start` test | running it in-place | `doc05-probe.js` (refuses RED, `PORT=0`, timeout, stderr assertion) | RED would start the app |
| History protection | reviewer vigilance | `git diff --numstat` deletions == 0 on append-only files; byte-identical `git diff --quiet` on (b)/(c) files | rewriting history is as bad as a live false claim |

**Key insight:** the phase's risk is not writing prose; it is writing *plausible* prose. Every sentence that states a number, a constant, a version or a count needs a command that would have failed had the sentence been wrong.

## Common Pitfalls

### Pitfall 1: Gating DOC-01 on a grep count
**What goes wrong:** `grep -rn '8\.3\.0'` returns 21 hits before and after correct work; a "== 0" gate can only be satisfied by deleting history or the vendor fact itself. **Why:** the (b)/(c) hits are legitimate. **Avoid:** per-file classification gate (below) plus a history-untouched gate. **Warning sign:** an executor "cleaning" `11-CONTEXT.md` or `13-01-PLAN.md`.

### Pitfall 2: Believing the premise and inverting the lie
**What goes wrong:** planning to "replace the false v8.3.0 claim with v8.2.0" would write a false vendor claim into the runbook and DEPLOYMENT. **Avoid:** run `vendor-probe.js` as the first task of the DOC-01 plan; if it ever returns a different result, STOP and re-read before writing any version.

### Pitfall 3: A pinned version that is actually a guess
**What goes wrong:** the only authoritative candidate lines available (`v8.4.0` latest, `v8.3.1` newest in repo docs) look like the booth's version. They are not measurements. **Avoid:** the pin line must be exactly `Pinned dslrBooth version: CHƯA ĐO (MEA-01)`; probe P5 fails on any `8.x.y` on that line other than inside the marker. Vendor release citations (`v8.3.0`, `v8.2.0`, `v8.1.28`, `v8.3.1`) are allowed only on lines that also say "release notes".

### Pitfall 4: Copying "Retake OFF = 0 s"
See Finding 5.5. The code waits 20 s regardless.

### Pitfall 5: Documenting Phase 15/16 behaviour as shipped
`data/photos/` and BTH-03 classification do not exist. Mark `NOT SHIPPED`; ledger them for those phases.

### Pitfall 6: Re-staling the Phase 18 verification
`18-VERIFICATION.md` `covered_files` (31 entries) include `queueService.ts`, `agentServer.ts`, `dslrbooth-agent/src/commands.ts`, `triggers/server.ts`, the Phase 18 PLAN/SUMMARY files and listed tests. Phase 18's verification is already `stale` (18-UAT.md:112-126) and is to be re-run **after Phase 19** so the verifier runs once. Phase 19 must not touch any `covered_files` entry; gate it (P10). The "stale comment in `queueService.ts`" style of fix is therefore forbidden here even for comments.

### Pitfall 7: Hard-coding live counts in the runbook
Counts (225 registrations, x30 NAKs) go stale. Put the read-only command in the runbook and keep dated counts only in a `Measured on <date>` line.

### Pitfall 8: `git add -A`
Would sweep `.planning/state.json` and `.planning/milestone.lock`. Use explicit paths; gate P11.

## Code Examples

All drafts below were **executed this session**. Status noted per probe. They use the house style (fail-closed, `UNOBSERVABLE:` on unreadable input, explicit failure messages). Full-length files were run from the scratchpad; the planner should inline them as `node -e '...'` blocks (single-quoted, no `'` inside, ASCII messages) exactly like 18-06 PLAN lines 303-312. The Vietnamese marker is matched with escapes so shell locale cannot break it.

### doc05-probe (DOC-05 + web-slide) - tested RED / GREEN / 3 mutants
```javascript
const {spawnSync}=require("child_process");const fs=require("fs");
const die=(m)=>{console.error(m);process.exit(1)};
const last=process.argv[process.argv.length-1];
const dir=(last&&fs.existsSync(last+"/package.json"))?last:"/opt/mirror_request_dslrobooth/web-slide";
let pkg;try{pkg=JSON.parse(fs.readFileSync(dir+"/package.json","utf8"))}catch(e){die("UNOBSERVABLE: cannot read "+dir+"/package.json: "+e.code)}
if(!pkg.scripts||typeof pkg.scripts.start!=="string")die("UNOBSERVABLE: package.json has no scripts.start");
if(/^\s*node\s+(\.\/)?server(\.js)?\s*$/.test(pkg.scripts.start))die("RED: scripts.start still runs server.js - refusing to spawn it from a verify step");
const r=spawnSync("npm",["start"],{cwd:dir,env:{...process.env,PORT:"0"},encoding:"utf8",timeout:15000,killSignal:"SIGKILL"});
if(r.error)die("UNOBSERVABLE: npm start did not run to completion: "+r.error.code);
if(r.signal)die("npm start was killed by signal "+r.signal+" (it kept running = the app started)");
if(r.status!==1)die("EXIT CODE IS "+r.status+" NOT 1");
const all=(r.stdout||"")+(r.stderr||"");
if(/Server ch[^\n]*t[^\n]*i:|http:\/\/localhost:\d+/i.test(all))die("OUTPUT LOOKS LIKE THE SERVER STARTED");
if(!/retired/i.test(r.stderr||""))die("NO RETIREMENT WARNING ON STDERR (rc 1 alone is not proof: server.js also exits 1 on EADDRINUSE)");
console.log("DOC-05 OK: npm start rc=1, warning on stderr, server not started");
```
Results: real tree -> `RED: scripts.start still runs server.js ...` rc 1; scratch copy with `"start": "node retired.js"` -> `DOC-05 OK` rc 0; mutant guard `exit(0)` -> `EXIT CODE IS 0 NOT 1`; mutant silent `exit(1)` -> `NO RETIREMENT WARNING ON STDERR`; mutant start back to `node server.js` -> `RED`. Candidate guard (tested): `web-slide/retired.js` = `console.error('web-slide is RETIRED and must not be started. Room screen: mirror-request GET /display-screen. See mirror-request/docs/OPS-RUNBOOK.md section 12.'); process.exit(1);` and `"start": "node retired.js"`. Hard rule: after the change, also assert `git diff --name-only -- web-slide` lists only `package.json` + `retired.js` (source stays, D-08).

### vendor-probe (DOC-01 fact) - tested, exit 0 on 2026-10-09
```javascript
const die=(m)=>{console.error(m);process.exit(1)};
(async()=>{
  const get=async(v)=>{ const u="https://dslrbooth.com/releases/lumabooth_windows/"+v+"/"; let r; try{ r=await fetch(u,{signal:AbortSignal.timeout(20000)}) }catch(e){ die("UNOBSERVABLE: fetch "+u+" failed: "+(e.cause&&e.cause.code||e.name)+" - fail-closed") } if(!r.ok) die("UNOBSERVABLE: "+u+" HTTP "+r.status); return r.text(); };
  const n=(t)=>(t.match(/\/api\/cancel/g)||[]).length;
  const [a,b]=[await get("v8.3.0"),await get("v8.2.0")];
  if(!/v8\.3\.0/.test(a)||!/v8\.2\.0/.test(b)) die("UNOBSERVABLE: version pages did not identify themselves");
  console.log("v8.3.0 page: /api/cancel x"+n(a)+" | v8.2.0 page: /api/cancel x"+n(b));
  if(n(a)!==1||n(b)!==0) die("VENDOR FACT CHANGED: expected v8.3.0 x1 and v8.2.0 x0 - re-read before writing any version into a doc");
  console.log("VENDOR FACT OK (retrieved "+new Date().toISOString().slice(0,10)+")");
})();
```
Network-dependent: use it as the first task of the DOC-01 plan and as an `UNOBSERVABLE`-capable (not CI) check; a network failure must read as "no observation", never as success.

### doc01-probe (live-doc sweep) - tested RED (6 premise lines + 2 unmarked floor statements)
```javascript
const fs=require("fs");const R="/opt/mirror_request_dslrobooth/";
const die=(m)=>{console.error(m);process.exit(1)};
const rd=(p)=>{try{return fs.readFileSync(R+p,"utf8")}catch(e){die("UNOBSERVABLE: cannot read "+p+": "+e.code)}};
const LIVE=["DEPLOYMENT.md",".planning/ROADMAP.md",".planning/REQUIREMENTS.md","mirror-request/docs/OPS-RUNBOOK.md"];
const bad=[];
for(const f of LIVE){ rd(f).split("\n").forEach((l,i)=>{
  if(/(api\/cancel|release notes|cancel)/i.test(l)&&/8\.2\.0/.test(l)&&!/[ĐD]ính chính|CORRECTION|corrected/i.test(l)) bad.push(f+":"+(i+1)); });}
const MARK=/CHƯA ĐO \(MEA-01\)|\b8\.\d+\.\d+ \(MEA-01\)/;
const unmarked=[];
for(const f of ["DEPLOYMENT.md","mirror-request/docs/OPS-RUNBOOK.md"]){ const L=rd(f).split("\n"); L.forEach((l,i)=>{
  if(/8\.3\.0/.test(l)&&/api\/cancel/i.test(l+(L[i-1]||"")+(L[i+1]||""))){ const win=[l,L[i+1]||"",L[i+2]||""].join("\n"); if(!MARK.test(win)) unmarked.push(f+":"+(i+1)); }});}
console.log("disputed-premise lines uncorrected:",bad.length,bad.join(" "));
console.log("floor statements lacking (MEA-01) marker:",unmarked.length,unmarked.join(" "));
if(bad.length||unmarked.length)die("DOC-01 RED");
console.log("DOC-01 OFF-BOOTH HALF OK");
```
Add alongside it (planner to write, same style): (i) **history gate**: for each (b)/(c) file not named by DOC-01 (`11-CONTEXT.md`, `11-RESEARCH.md`, `13-CONTEXT.md`, `13-01-PLAN.md`, `REFERENCE` lines 52/410/425) `git diff --quiet <phase-base> -- <file>` must exit 0; for the two named evidence files and REFERENCE `git diff --numstat` must show **0 deleted lines**; (ii) **classification gate**: re-run the exact `grep -rln '8\.3\.0' --include='*.md'` and fail on any file not in the table above.

### doc02-probe (retention coverage) - tested RED today
```javascript
const fs=require("fs");const root="/opt/mirror_request_dslrobooth/mirror-request";
const die=(m)=>{console.error(m);process.exit(1)};
const rd=(p)=>{try{return fs.readFileSync(p,"utf8")}catch(e){die("UNOBSERVABLE: cannot read "+p+": "+e.code)}};
const store=rd(root+"/src/state/localStore.ts"), doc=rd(root+"/docs/OPS-RUNBOOK.md");
const tables=[...new Set([...store.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(m=>m[1]))];
if(tables.length<12)die("UNOBSERVABLE: only "+tables.length+" CREATE TABLE statements parsed - parser drift");
const i=doc.search(/^## 2\. /m), j=doc.search(/^## 3\. /m);
if(i<0||j<0||j<i)die("UNOBSERVABLE: cannot locate runbook section 2 boundaries");
const sec=doc.slice(i,j);
const missing=tables.filter(t=>!new RegExp("`"+t+"`").test(sec));
const rows=new Set([...sec.matchAll(/^\|\s*`(\w+)`\s*\|/gm)].map(m=>m[1]));
const noRow=["registration","webhook_replay","processed_id","queue_job","notification_record","agent_event_replay","pending_print","event_photo"].filter(t=>!rows.has(t));
console.log("tables ("+tables.length+"): "+tables.join(","));
console.log("not mentioned in section 2: "+(missing.join(",")||"none"));
console.log("growing tables without a ROW: "+(noRow.join(",")||"none"));
if(noRow.length||missing.length)die("DOC-02 RED");
console.log("DOC-02 COVERAGE OK");
```
Current output: 10 tables unmentioned; growing tables without a row = `notification_record,agent_event_replay,pending_print,event_photo`. Coverage is necessary, not sufficient: add a **citation-resolves** probe - every backticked identifier in §2 matching `/[A-Z][A-Z0-9_]{5,}|\w+\(\)|npm run [\w:]+/` must exist in `mirror-request/src`, `scripts` or `package.json` (catches `REPLAY_RETENTION_MS` typos and invented constants) - and a **dry-run proof**: `RETENTION_DAYS=30 RETENTION_DB_PATH=<scratch copy> npm run db:retention` ran here and printed `RETENTION_TARGET ... mode=dry-run`, `RETENTION_CANDIDATES registrations=225 orphan_jobs=0`, `RETENTION_DRY_RUN nothing was deleted`, `RETENTION_OK` (safe: dry-run opens `{readonly:true}`; always point `RETENTION_DB_PATH` at a copy).

### doc04-probe-core (retry-charge column from the real classifier) - tested
```javascript
const fs=require("fs");const R="/opt/mirror_request_dslrobooth/";
const die=(m)=>{console.error(m);process.exit(1)};
const rd=(p)=>{try{return fs.readFileSync(R+p,"utf8")}catch(e){die("UNOBSERVABLE: cannot read "+p+": "+e.code)}};
const q=rd("mirror-request/src/queue/queueService.ts");
const i=q.indexOf("onAgentAck(jobId: string, ok: boolean");
if(i<0)die("UNOBSERVABLE: onAgentAck not found");
const m=/if \(\/([^\/]+)\/(\w*)\.test\(reason\)\)/.exec(q.slice(i,i+3000));
if(!m)die("UNOBSERVABLE: busy-classifier regex not found in onAgentAck");
const busy=new RegExp(m[1],m[2]);
// for each ErrorMessage cell in the DOC-04 table, assert: busy.test(cell) === (its 'Retry charged today' cell === 'no')
```
Run against the 9 strings above it produced exactly the table in Finding 6. The planner extends it to parse the real runbook table (cell 1 = string in backticks, "Retry charged today" cell) and also asserts: every Agent `errorMessage` literal from `commands.ts` + `dslrbooth/client.ts` appears in the table; the three official strings and the four measured strings appear; the table states `booth_busy_timeout`. **Do not** assert it by grepping "Incorrect password" exists in the doc only.

### Other gates (draft; not yet run because they need the final text)
- **P5 (DOC-03 no-guess):** in the new §14 subsection, the pin line must equal `Pinned dslrBooth version: ` + marker (or, after backfill, `^8\.\d+\.\d+$` equal to the `Phiên bản dslrBooth:` value in `13-MEASUREMENTS.md`); any other `\b8\.\d+\.\d+\b` in the subsection must sit on a line containing "release notes"; required phrases checked by meaning-bearing tokens (`Retake` + `ON`, `not documented`/`undocumented`, `RETAKE_GRACE_MS`, `NOT run on a booth`), plus *absence* of `0 giây`/`0 s` release claims.
- **P8 (WR-06):** `grep -n "0\.0\.0\.0" dslrbooth-agent/README.md dslrbooth-agent/.planning/requirements.md` empty AND both files contain `127.0.0.1`; plus `triggers/server.ts` still has `'127.0.0.1'` in the `app.listen` (read only).
- **P9 (no product change, floor):** `git diff --name-only <phase-base>..HEAD -- 'mirror-request/src' 'mirror-request/test' 'dslrbooth-agent/src' 'dslrbooth-agent/test'` empty; `npm --prefix mirror-request test` -> 116 files / 1367 tests; `npm --prefix dslrbooth-agent test` -> 23 / 310. `typecheck` is **not** evidence for any file this phase edits (docs, `web-slide/`, `retired.js`).
- **P10 (don't re-stale Phase 18):** parse `covered_files:` from `18-VERIFICATION.md` frontmatter; `git diff --name-only <phase-base>..HEAD` must not intersect it.
- **P11 (hygiene):** `git diff --cached --name-only` must not contain `.planning/state.json` or `.planning/milestone.lock`; committed file list == plan `files_modified`.
- **Deferred ledger count:** `grep -rc 'CHƯA ĐO (MEA-01)'` over the live docs recorded in the SUMMARY (expected N > 0 now, 0 after backfill).

## State of the Art

| Old claim | Current truth | Source | Impact |
|-----------|---------------|--------|--------|
| "release notes list `/api/cancel` under v8.2.0" | v8.3.0 (2026-08-10) | vendor page, this session | DOC-01 direction reverses |
| "vendor changed retake behaviour at v8.1.26" | the cited sentence is in v8.2.0; v8.1.28, v8.3.1 hold | per-version pages | DOC-03 citations |
| "three tables missing, all unbounded" | four missing; one bounded | code | DOC-02 |
| "runbook must be created" | exists (mirror-request/docs, 14 sections) | `find` | edit, don't create |
| "latest dslrBooth v8.3.1" (`11-RESEARCH-OPERATOR.md:17`) | latest v8.4.0 (2026-09-21) | JSON-LD on release page | append-only note only |

**Deprecated/outdated:** `releases.lumabooth.com` now 301s to `dslrbooth.com/releases/...`; cite the final URL.

## Runtime State Inventory

Not a rename/refactor/migration phase - omitted by the template's rule. One adjacent runtime fact: a PM2 God Daemon (pid 567682) was spawned by this research session's `pm2 list` (see Environment Availability).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | The false "v8.2.0" came from conflating the v8.2.0 "cancel button during photo review" line with `/api/cancel` | Finding 2 | Low: explanation only; the vendor fact is verified independently |
| A2 | Unknown whether the vendor page read differently on 2026-10-02 | Finding 2 | Low: today's page is authority; probe re-checks at execute time |
| A3 | `<Mode> is not an enabled booth mode` is parameterised on the mode word (collection shows only `Print`) | Finding 6 | Low: doc wording; REFERENCE §1.3's `standard ...` message is inference |
| A4 | With Retake OFF, dslrBooth emits no `session_start` after `session_end`, and the attempt model degrades cleanly | Finding 5 | **Medium**: if wrong, the "simpler behaviour" sentence is false. Mitigation: wording says "unmeasured"; never "supported" |
| A5 | npm <= 8 rewrites/adds ELIFECYCLE output on non-zero script exit | Finding 7 | Low: host runs npm 11.12.1 where behaviour was observed |
| A6 | Before v8.3.0 `/api/cancel` exists but returns "Invalid command specified" | Finding 2 | Low: implied by the note's wording; do not state as fact |
| A7 | Phase 15/16 will invalidate the `event_photo`/NAK rows (so they need ledgering) | Finding 4 | Low: ledger is cheap insurance |

## Open Questions (RESOLVED)

All four were put to the user before planning and all four are answered. Each is kept below with
the decision that closed it, rather than deleted, so a later reader can see what was open and on
whose authority it closed. **No unresolved open question remains in this document.** Resolved
2026-10-11, during `/gsd-plan-phase 19`; the decisions are restated verbatim in the planning
transcript and are binding on all five Phase 19 plans.

1. **Does the user want the runbook-drift sweep (§3/§6/§8/§10 + DEPLOYMENT.md:7,189) inside Phase 19?**
   - Known: Phases 14, 17, 18 each wrote "OPS-RUNBOOK §x not edited here - DOC-02/DOC-04, Phase 19", but REQUIREMENTS defines DOC-02/04 narrowly; the ledger in Finding 1 is verified.
   - Unclear: whether to treat it as DOC-02/04 scope-in or a new DOC-06.
   - Recommendation was: include it as one bounded task in the runbook plan, confirm with the user.
   - **RESOLVED (user decision 4): the runbook-drift sweep IS in scope.** No DOC-06 is invented.
     It is carried as `19-03-PLAN.md` Task 3, bounded to the rows of the Finding 1 table
     (§3 `NOTIFY_MAX_RETRIES`, §8 retry budget, §8 re-arming, §10 alert webhook) plus the two
     `DEPLOYMENT.md` lines, and the drift gate derives every number from `config.ts`.
2. **Reverse the premise of DOC-01 (Finding 2)?** The user's recorded decision assumed a v8.2.0-vs-v8.3.0 conflict. It does not exist.
   - **RESOLVED (user decision 3): yes, reverse it.** DOC-01's off-booth half is "retract the
     invented conflict, cite v8.3.0, carry the deferred marker for the booth's own version". The
     direction is the reverse of the ROADMAP's wording, and the ROADMAP text itself is corrected
     by `19-02-PLAN.md` Task 2. Decision 2 binds the unmeasured half: a guessed or inferred
     dslrBooth version is a FAILURE, so the unmeasured field's correct content is the marker.
     `19-02-PLAN.md` Task 1 re-measures the vendor page at execute time and halts the plan if the
     page no longer reads the way it was measured here.
3. **Also guard `node server.js` in `web-slide/server.js`?** Closes the README/systemd-template path but edits retained source (D-08 says keep, not freeze).
   - **RESOLVED (user decision 6): guard only `npm start`, not `node server.js`.** The retained
     source is not touched. The uncovered path is named in the same runbook paragraph that
     announces the guard (`19-01-PLAN.md` Task 1) and restated as residual risk T-19-02, so no
     reader infers a stronger guarantee than exists.
4. **Where to record the deferred halves?**
   - **RESOLVED (user decisions 1 and 5): three places, all of them.** (a) New UAT row `A-14`,
     the next free id after `A-13` - the ids run `A-01`..`A-06` then `A-7`..`A-13`, so `A-14` is
     next and nothing is renumbered (`19-02-PLAN.md` Task 3). (b) The ROADMAP Phase 19 progress
     status string `Complete (DOC-01, DOC-03 một nửa — chờ MEA-01)`, mirroring the Phase 14
     precedent (`19-04-PLAN.md` Task 3). (c) `19-05-PLAN.md`, written and committed now and
     deliberately unexecuted until MEA-01 is measured. Row `A-1` is left as it is: it is the
     measurement, `A-14` is the distinct write-back. No "C" row is added.
   - Consequence of decision 1, binding on every plan: the five DOC requirements are all planned,
     and the MEA-01-dependent halves of DOC-01 and DOC-03 are deferred with a literal marker,
     never guessed. The marker token is **reserved** - see `19-01-PLAN.md` `<marker_convention>`
     for the closed set of slots it may occupy and the rule that every other document names the
     deferral descriptively instead of reproducing the token.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| node | all probes | yes | v24.15.0 (`/usr/local/bin`) | - |
| npm | DOC-05 probe, suites | yes | 11.12.1 | - |
| git | history/staleness gates | yes | - | - |
| curl / Node `fetch` | vendor probe | yes (reached dslrbooth.com, support.lumasoft.co, postman) | - | if offline the probe exits `UNOBSERVABLE`; DOC-01 plan must then stop, not proceed |
| jq | - | **no** | - | `node -e` |
| sqlite3 CLI | - | **no** | - | `node` + `better-sqlite3 {readonly:true}` on a copy |
| ts-node | `db:retention` dry run | yes (ran) | via npm | - |
| booth PC / dslrBooth About screen | MEA-01 | **no (human only)** | - | `CHƯA ĐO (MEA-01)` |
| production service | - | **down, must stay down** | - | - |

**Side effect to report:** this session ran `pm2 list` once; it printed `Spawning PM2 daemon with pm2_home=/home/tsd/.pm2` and left a God Daemon (pid 567682, empty process table, no `mirror-service`) running. A follow-up `pm2 kill` was refused by the auto-mode classifier, so it was **not** killed. The service is not running and was never started. The previous daemon from the audit (pid 647718) was gone because the host rebooted 2026-10-08 08:19. The user should decide whether to `pm2 kill`; no other PM2 command was run. Do not run `pm2 list` in verify probes (it spawns a daemon); use `ps -eo pid,cmd | grep -i 'God Daemon'`.

## Validation Architecture

`workflow.nyquist_validation` is absent in `.planning/config.json` [VERIFIED: config read] -> enabled.

### Test Framework
| Property | Value |
|----------|-------|
| Framework | none for prose; probes are `node -e` blocks in plan `<verify>` (house style, 18-06 PLAN:303-312). Regression floor: vitest 2.1.9 in both repos |
| Config file | none (probes are self-contained); `mirror-request/vitest.config.*` and agent equivalents exist but are unchanged |
| Quick run command | `node <probe>` per requirement (seconds) |
| Full suite command | `npm --prefix mirror-request test` and `npm --prefix dslrbooth-agent test` (server suite is slow under disk contention - UAT-PENDING B-4) |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| DOC-01 (off-booth) | no live doc asserts v8.2.0 for `/api/cancel`; every floor statement cites v8.3.0 + marker; history untouched | probe | `vendor-probe` + `doc01-probe` + history gate | Wave 0 (drafts exist, tested RED) |
| DOC-01 (booth) | marker replaced by measured version | probe | backfill gate: `13-MEASUREMENTS.md` `Phiên bản dslrBooth` != `CHƯA ĐO` and equals runbook pin | deferred (Phase 13) |
| DOC-02 | 8 growing tables have rows; cited identifiers exist; no "no retention job" sentence | probe | `doc02-probe` + citation-resolves | Wave 0 (draft tested RED) |
| DOC-03 | Retake-ON, undocumented, RETAKE_GRACE_MS caveat, pin line = marker, no guessed version | probe | P5 | Wave 0 (to write) |
| DOC-04 | table has 3 official + 4 measured + Agent-authored strings; retry column == classifier | probe | `doc04-probe-core` extended | Wave 0 (core tested) |
| DOC-05 | `npm start` rc 1 + warning + app not started | probe | `doc05-probe` | Wave 0 (tested RED/GREEN/mutants) |
| WR-06 | no `0.0.0.0` claim left in the two files | probe | P8 | Wave 0 |
| (regression) | no product change; suites green | suite | P9 | existing |

### Sampling Rate
- **Per task commit:** the probe for that task's requirement + P11.
- **Per wave merge:** all probes + P10 + P9 diff check.
- **Phase gate:** full server and Agent suites at the floor (116/1367, 23/310), all probes green, `git status` shows only the two GSD-written files outside the committed set.

### Wave 0 Gaps
- [ ] Write P5 (DOC-03), P8 (WR-06), history/classification gates, citation-resolves, and extend `doc04-probe-core` to parse the real table.
- [ ] Mutation checks like 18-06's `MUT-*`: for each probe, one mutant of the *document* (drop `agent_event_replay` row; flip a retry cell; insert `8.3.1` on the pin line; reintroduce `0.0.0.0` in the README) must turn it red. Only DOC-05 has been mutation-tested so far.
- No framework install needed.

## Security Domain

`security_enforcement` is absent in config -> enabled.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2/V3 Authentication/Session | no | docs only |
| V4 Access Control | yes (WR-06) | the Agent's only access control is the listen address (`127.0.0.1`); the README must not tell operators the opposite (18-06 PLAN: "bề mặt nghe là phép kiểm truy cập duy nhất") |
| V5 Input Validation | no | - |
| V6 Cryptography | no | - |
| V8/V14 Data protection / config | yes | runbook examples must carry no real secret, guest PII, or `fotoshare.co/i/<code>` capability URL (`13-MEASUREMENTS.md` conventions a-d; 13-CONTEXT D-09 notes the Agent logger does not mask); use placeholders |

### Known Threat Patterns
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Retired `web-slide` accidentally started: anonymous uploads, formerly unauthenticated destructive endpoints (its own README) | Tampering/Elevation | DOC-05 guard; rc-1 + stderr warning |
| Runbook tells operators the trigger server is LAN-exposed (or not) wrongly | Information disclosure | WR-06 fix |
| Doc example leaks real job IDs/URLs/emails | Information disclosure | placeholders; P-gate: no `https://fotoshare.co/i/` and no `@` addresses in new runbook text |
| Doc recommends a destructive SQL on production | Tampering | keep "backup first" and read-only inspection style; the new DOC-04 query is a SELECT on `{readonly:true}` |

## Proposed plan decomposition (for the planner; adjust freely)

Files per plan do not overlap within a wave (the runbook is edited by exactly one plan per wave).

| Wave | Plan | Covers | Files | Notes |
|------|------|--------|-------|-------|
| 1 | 19-01 | DOC-05 + WR-06 | `web-slide/package.json`, `web-slide/retired.js`, `dslrbooth-agent/README.md`, `dslrbooth-agent/.planning/requirements.md`, optional `18-REVIEW-DISPOSITION.md` status | Tracer: smallest, fully verifiable, sets the probe style. Probe reds first, then green, then 3 mutants |
| 1 | 19-02 | DOC-01 off-booth half | `DEPLOYMENT.md`, `.planning/ROADMAP.md`, `.planning/REQUIREMENTS.md`, `07-EVIDENCE`, `11-RESEARCH-OPERATOR`, REFERENCE §7.4/§7.1 note, `UAT-PENDING-v1.1.md` | Task 1 = `vendor-probe` (stop if changed). Do **not** touch the (b)/(c) files |
| 2 | 19-03 | DOC-02 (+ drift sweep if approved) | `mirror-request/docs/OPS-RUNBOOK.md` §2 (+ §3/§6/§8/§10 rows), `DEPLOYMENT.md:8,188` only if sweep approved (DEPLOYMENT.md also owned by 19-02 -> wave 2 avoids the clash) | rewrite lines 79-107; derive row text from the Finding 3 table |
| 3 | 19-04 | DOC-03 + DOC-04 | same runbook §6 + §14 | after 19-03 (same file). Pin slot = marker |
| (deferred) | 19-05 | backfill | runbook, DEPLOYMENT, annotations | `autonomous: false`, blocked by Phase 13 MEA-01; leave unexecuted; its probe = backfill gate |

Phase status to record: "Complete (DOC-01, DOC-03 một nửa — chờ MEA-01)", mirroring Phase 14's "Complete (OPS-04 một phần)".

## Sources

### Primary (HIGH confidence)
- Vendor release notes, fetched raw: https://dslrbooth.com/releases/lumabooth_windows/ and per-version pages `.../v8.3.0/`, `.../v8.2.0/`, `.../v8.1.26/`, `.../v8.1.28/`, `.../v8.3.1/` (retrieved 2026-10-09)
- Vendor Postman collection JSON: https://documenter.gw.postman.com/api/collections/5516194/UVRBnmJ5 (6 requests, 18 response examples, v6.40 requirement)
- Vendor help articles: https://support.lumasoft.co/en/articles/12831651-triggers-webhooks-and-api (10 event types, 0 retake/cancel), https://support.lumasoft.co/en/articles/12831659 (Retake button ON/OFF)
- Repo files read this session with line numbers cited inline: ROADMAP.md, REQUIREMENTS.md, STATE.md, REFERENCE-...-10-02.md, 13-MEASUREMENTS.md, UAT-PENDING-v1.1.md, 18-UAT.md, 18-VERIFICATION.md, 18-06-PLAN.md, DEPLOYMENT.md, mirror-request/docs/OPS-RUNBOOK.md, localStore.ts, agentServer.ts, queueService.ts, config.ts, scripts/retention.ts, scripts/backupDatabase.ts, dslrbooth-agent/src/commands.ts, dslrbooth/client.ts, triggers/server.ts, web-slide/*
- Read-only copy of the production SQLite (scratchpad) for table counts and `ack_error_message` counts

### Secondary (MEDIUM confidence)
- Phase 14/17/18 SUMMARY/PLAN/CONTEXT hand-off statements (what each phase deferred to Phase 19)

### Tertiary (LOW confidence)
- none beyond the `[ASSUMED]` items

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - no packages; tool versions observed.
- Architecture (what to edit where, classification): HIGH - every path and line re-read.
- Vendor facts: HIGH as of 2026-10-09; page is mutable, so re-probe at execute time.
- Plan decomposition: MEDIUM - judgment, awaiting Open Questions 1-2.
- Pitfalls: HIGH - each was reproduced (rc 1 on EADDRINUSE, RED starting the app, 4 vs 3 tables, regex mismatch).

**Research date:** 2026-10-09
**Valid until:** 7 days for vendor facts (re-run `vendor-probe`); 30 days for repo facts, but any Phase 15/16/13 commit invalidates Findings 3, 4, 6 and the MEA-01 marker plan.

**Working-tree report:** `git status --short` at start and end: ` M .planning/state.json`, `?? .planning/milestone.lock` (GSD-written, not touched). This research added only this file (untracked) under `.planning/phases/19-docs-runbook-cleanup/`; scratch files live in the session scratchpad. Not committed.
