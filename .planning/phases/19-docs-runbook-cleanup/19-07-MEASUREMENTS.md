# 19-07 Measurements ledger

Evidence file for plan 19-07 (gap closure: WR-03, WR-04, IN-01, IN-02, the retake version misattribution, the two regex literals of 19-05, and the gap-run close-out).
It is the evidence, not the subject: no mutation is ever applied to this file.

PHASE 19 BASE: c424cc1

Copied from `19-01-MEASUREMENTS.md` line 6. Every product-code scope gate measures against it.

GAP RUN BASE: 793d6b4

This is the `HEAD` recorded in `19-06-MEASUREMENTS.md` ("Plan started ... `HEAD` = `793d6b4`"), i.e. the commit that precedes the first commit of the whole gap-closure run (`19-06` then `19-07`). The fenced-file and `covered_files` gate in Task 3 measures against it, so it covers the work of `19-06` as well as this plan. Plan `19-07` itself started at `HEAD` = `d91dc47` (2026-10-12).

Note on provenance: the orchestrator's dispatch text says `19-06` wrote a `GAP RUN BASE` line. It did not (`grep` finds the token only in `19-07-PLAN.md`). The value above is therefore read from the `HEAD` that `19-06` recorded, and it is the earlier and stricter of the two candidate bases.

SOURCE: `.planning/phases/19-docs-runbook-cleanup/19-VERIFICATION.md` (status `gaps_found`) and `.planning/phases/19-docs-runbook-cleanup/19-REVIEW.md` (WR-03, WR-04, IN-01, IN-02).

## Task 1 - WR-03 / WR-04 (`dslrbooth-agent/.planning/requirements.md`)

PRE-FIX RED (WR-03): the Task 1 gate run on the unmodified file, exit 1, stderr verbatim:

```
THE NFR-3.4 ROW DOES NOT NAME THESE ROUTES THE TRIGGER SERVER ACTUALLY REGISTERS: /dslrbooth-event /display /display-state
the row reads "| NFR-3.4 | No unauthenticated admin endpoints | Only `/health` public |"
every one of them answers without authenticating, so a row that names a subset tells a reader the rest are protected
```

This is the red direction measured without any mutation, so it stands in for a mutation rather than adding to the count.

POST-FIX GREEN (WR-03/WR-04): same gate after the fix, exit 0, stdout verbatim:

```
AGENT REQUIREMENTS GATE OK: NFR-3.4 names all 4 unauthenticated routes and the loopback control, NFR-4.3 and AC-5 and the traceability row describe the Electron tray application, the vision paragraph no longer says Windows Service, and the leftover installer path is recorded (dep=true, installer=true, excluded=true)
```

Source grounding (read from the code, not copied from `19-REVIEW.md`):

- Routes: `dslrbooth-agent/src/triggers/server.ts` registers `app.get('/dslrbooth-event')`, `/health`, `/display`, `/display-state`; no middleware between `express.json()` and the routes touches a credential.
- Loopback: `app.listen(config.port, '127.0.0.1', ...)` at the end of `createTriggerServer`.
- Operability model: `package.json` `main` = `dist/electron/main.js`; `src/electron/tray.ts` exists; `electron-builder.json` lists `!node_modules/node-windows/**/*` in `files`; `test/packaging-config.test.ts` line 129-130 asserts the exclusion; `grep -rn node-windows dslrbooth-agent/src` finds nothing; `git ls-files dslrbooth-agent/service/install-service.js` still lists it; `package.json` still has `node-windows` and the `service:install` script.
- Preferences: `src/electron/configStore.ts` `PREFERENCE_FIELDS = ['startWithWindows', 'startRelayOnLaunch']`, both default `true`. They live in the settings window, not in the tray menu (the tray menu is `Show` / `Quit` only), so the document names the two preferences and does not say "tray checkboxes".
- Restart on crash: nothing under `src/electron/` relaunches the app (`grep -n "relaunch\|render-process-gone\|child-process-gone"` finds nothing). The old requirement promised restart-on-crash; the Electron model does not deliver it, so NFR-4.3 and AC-6 now say that plainly instead of re-describing a promise nobody keeps.

MUT-WR03-i: content committed first (`cc4cf4b`), reference copy from `git show HEAD:dslrbooth-agent/.planning/requirements.md`. Two mutants, one file, one at a time:

- Mutant A, as the plan literally words it (drop `/display-state` from the `Target` column only): gate exit **0**, still green. The `Requirement` column of the same row also names all four routes, and the gate reads the whole row. Recorded as a gate weakness, not hidden: the gate cannot tell which column names a route. Restored, `RESTORED_CMP_OK`.
- Mutant B (rename `/display-state` to `/display-stat` everywhere in the NFR-3.4 row): gate exit 1, stderr verbatim:

```
THE NFR-3.4 ROW DOES NOT NAME THESE ROUTES THE TRIGGER SERVER ACTUALLY REGISTERS: /display-state
the row reads "| NFR-3.4 | None of the trigger server's four routes authenticates: `/dslrbooth-event`, `/health`, `/display` and `/display-stat` all answer any caller that can reach them. The only access control is the loopback bind of NFR-3.3 | `/dslrbooth-event`, `/health`, `/display`, `/display-stat` — reachable only from the booth machine itself (`127.0.0.1`), registered in `src/triggers/server.ts` |"
every one of them answers without authenticating, so a row that names a subset tells a reader the rest are protected
```

RESTORED_CMP_OK (after A)
RESTORED_CMP_OK (after B)

Scope of the edit versus the plan: the plan named four places. Two more copies of the same wrong model were found while editing and fixed in the same file: AC-6 ("process exits, service restarts") and the `node-windows` line under `### Internal (npm)` ("Service wrapper"). Both are listed in the `Source` cell of WR-04.

## Task 2 - retake version misattribution, IN-01, IN-02

SCAN: a scan of the two live planning documents for the superseded version string `8.1.26`, run BEFORE any edit (the list is derived, not copied from `19-VERIFICATION.md`):

```
.planning/PROJECT.md:106 — live claim, needs a correction (decision-table row: "vendor đã đổi hành vi retake ở v8.1.26, v8.1.28, v8.3.1")
.planning/ROADMAP.md:91 — live claim, needs a correction (risk-table row, same clause)
.planning/ROADMAP.md:1129 — live claim, needs a correction; the line already carries a "Đính chính 2026-10-11" but it retracts the /api/cancel claim, not this one
.planning/ROADMAP.md:1176 — live claim, needs a correction (OBS-05 rationale, same clause)
```

Count: the scan found **4** locations; `19-VERIFICATION.md` names 2. The difference is the two the verifier did not list (`ROADMAP.md:91` and `:1176`). Pre-fix gate, exit 1, all four reported with their own reason:

```
A LIVE PLANNING DOCUMENT STILL ASSERTS THE RETAKE MISATTRIBUTION WITHOUT A DATED CORRECTION:
.planning/PROJECT.md:106 - no version-tagged correction marker in the four-line window; the window never names the version the claim actually belongs to; the window cites no evidence file - ...
.planning/ROADMAP.md:91 - no version-tagged correction marker in the four-line window; the window never names the version the claim actually belongs to - ...
.planning/ROADMAP.md:1129 - no version-tagged correction marker in the four-line window - ...
.planning/ROADMAP.md:1176 - no version-tagged correction marker in the four-line window; the window never names the version the claim actually belongs to; the window cites no evidence file - ...
```

Note `ROADMAP.md:1129` failed ONLY on the missing version-tagged label: its window already named `8.2.0` and `REFERENCE` by coincidence (the `/api/cancel` correction). That is the case the version-tagged label exists for; a gate that looked only for the word "Đính chính" would have passed it.

Broader classification, to classify and not to edit (`git grep -c 8.1.26` over the tracked tree):

```
.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md — 7 hits — already annotated by 19-02 (pointer at line 466, correction block in section 7.4 item 1); leave alone, it is the source the new blocks cite
.planning/milestones/v1.0-phases/11-retake-approval-anchor/11-RESEARCH-OPERATOR.md — 1 hit — history (v1.0 milestone archive); leave alone
.planning/phases/13-operator-gate/13-01-PLAN.md — 1 hit — fenced, Phase 13 owns its directory; leave alone
.planning/phases/13-operator-gate/13-CONTEXT.md — 1 hit — fenced, Phase 13 owns its directory; leave alone
.planning/phases/19-docs-runbook-cleanup/ (19-02-PLAN, 19-02-SUMMARY, 19-04-PLAN, 19-04-SUMMARY, 19-07-PLAN, 19-PATTERNS, 19-RESEARCH, 19-VERIFICATION) — records of this phase, not live claims; leave alone
.planning/PROJECT.md, .planning/ROADMAP.md — the 4 live claims above, now corrected
```

Lesson restated: the result of the scan is a per-file classification, not a goal of "zero hits". The original clause `v8.1.26, v8.1.28, v8.3.1` is still in both files (the gate checks that too).

Correction shape: each location carries exactly one block `**Đính chính 2026-10-12 (v8.1.26):**` placed in the last cell of the row for the two table rows and straight after the sentence carrying the claim for the two prose paragraphs. `grep -c "(v8.1.26):"` = 1 in `PROJECT.md`, 3 in `ROADMAP.md`. The two table rows keep their column count (5 and 6 pipes-separated fields, unchanged).

POST-FIX GREEN (misattribution), exit 0:

```
MISATTRIBUTION GATE OK: all 4 live mentions of the superseded version carry a version-tagged dated correction naming v8.2.0 and citing REFERENCE, and the original clause is still present in every file
```

The misattribution is NOT a finding of `19-REVIEW.md`: it is the verifier's own discovery, so it has no disposition row and is traced by this plan's `must_haves` instead of a table row.

IN-01 / IN-02 (guard): pre-fix, the guard gate reds on the unmodified `retired.js`:

```
THE GUARD DOES NOT SET process.exitCode: it is still ending the process by hand, which cuts off any stdio write that has not flushed - the whole purpose of this file is to print exactly one line and leave
```

POST-FIX GREEN (guard), exit 0, which includes a real `npm --prefix web-slide start` run:

```
GUARD GATE OK: the guard sets an exit code instead of calling exit, npm start printed a retired line and exited 1, and the runbook paragraph names the restart loop and what to do about it
```

Run by hand on the real file as well (assumption A-GC3, which was only proved on a scratchpad copy at plan time): `npm --prefix web-slide start` printed the unchanged stderr line "web-slide is retired and was NOT started. ..." and exited **1**; no hang. The only difference in `retired.js` against its pre-edit content is the replacement of `process.exit(1)` by a five-line comment plus `process.exitCode = 1`; the stderr text is byte-identical (`git diff -U0`).

Runbook honesty point found while writing IN-02: the plan's wording describes a supervisor "still calling `npm start`". The template unit in `web-slide/README.md` actually runs `node server.js`, which the guard does NOT intercept. So the sentence says both things: an `npm start` entry under `Restart=always` loops; the README template unit would not loop, it would keep the retired app running; the fix is the same, remove the entry.

Stale gate noticed (logged in `deferred-items.md`): `19-01-PLAN.md` DOC-05 doc+artefact gate asserts the literal `process.exit(1)` in `retired.js`. This plan's IN-01 change is what makes that assertion false. It is a plan gate nobody re-runs, not product behaviour.

MUT-DOC01B-i: content committed first (`cf7fea9`), reference copy from `git show HEAD:.planning/ROADMAP.md`. One mutation, one file: in the `ROADMAP.md:1176` block the label `**Đính chính 2026-10-12 (v8.1.26):**` became `**Đính chính 2026-10-12:**` (date kept, version removed). Gate exit 1, stderr verbatim:

```
A LIVE PLANNING DOCUMENT STILL ASSERTS THE RETAKE MISATTRIBUTION WITHOUT A DATED CORRECTION:
.planning/ROADMAP.md:1176 - no version-tagged correction marker in the four-line window - line reads "Vì sao OBS-05 nằm ở đây: nếu một bản cập nhật dslrBooth thôi bắn `session_start` cho retake, `attempt_no` đứng"
this phase established that the cancel-button line belongs to v8.2.0 and the /api/cancel change to v8.3.0; a correction block has to name the version it retracts, name the right one, and cite where that was read
```

RESTORED_CMP_OK

MUT-IN02-i: reference copy from `git show HEAD:mirror-request/docs/OPS-RUNBOOK.md`. The whole supervisor paragraph addition was deleted from section 12. Gate exit 1, stderr verbatim:

```
THE GUARD PARAGRAPH DOES NOT NAME THE SUPERVISOR RESTART POLICY: a supervisor still calling npm start turns this guard into a restart loop that reprints the warning every few seconds, and an operator reading those logs concludes the service is broken
```

RESTORED_CMP_OK

Human check left open on purpose (the plan's `<human-check>`): whether an operator who sees the same warning repeat every few seconds understands at once that the job is to remove the `web-slide` supervisor entry rather than to fix `web-slide`, and whether the paragraph reads as a plain statement of the guard's limit rather than an excuse. That is a reading judgement; no gate in this ledger answers it. It is verification item 4 of `19-VERIFICATION.md` `human_verification` and stays with a person.

## Task 3 - close-out of the gap run

Precondition: `git cat-file -e c424cc1:.planning/phases/19-docs-runbook-cleanup/19-05-PLAN.md` succeeded (PRECONDITION_OK), and `git diff --stat c424cc1 -- <that file>` was empty before the edit, so the base copy equals the pre-edit file.

PRE-FIX RED (19-05 literals), close-out gate on the unedited `19-05-PLAN.md`, exit 1:

```
19-05-PLAN.md IS UNCHANGED: the colon-less pattern matches the MEA-01 section heading and never the version field, so the backfill gate would read the wrong line - two regular expression literals have to change
```

BYTE PROOF: the only change to `19-05-PLAN.md` is the substitution `Phiên bản dslrBooth[^\n]*` -> `Phiên bản dslrBooth:[^\n]*`.

```
old pattern occurrences at the PHASE 19 BASE copy: 2
byte length base / now: 50900 / 50902  -> delta 2 bytes (one colon per literal)
now === (base copy with ONLY that substitution applied): true
now !== base (the edit happened): true
colon-less occurrences now: 0, colon form occurrences now: 2
```

The comparison is a string equality of the whole file against the transformed base, not a diff read by eye, so it also excludes an accidental change on any other line. `git diff --stat` shows `2 insertions(+), 2 deletions(-)`, i.e. the two lines that carry the two probes.

Pattern resolution on `13-MEASUREMENTS.md` (read-only, Phase 13 owns it; `git diff --name-only 793d6b4..HEAD -- .planning/phases/13-operator-gate` is empty):

```
old pattern /Phiên bản dslrBooth[^\n]*/ matches 2 lines:
  14: ## MEA-01 — Phiên bản dslrBooth và trạng thái auto-update      <- the heading, and what .exec returned first
  20: - Phiên bản dslrBooth: CHƯA ĐO
new pattern /Phiên bản dslrBooth:[^\n]*/ matches 1 line:
  20: - Phiên bản dslrBooth: CHƯA ĐO                                  <- a list item carrying the unmeasured marker
.exec of the old pattern returns "Phiên bản dslrBooth và trạng thái auto-update"; .exec of the new one returns "Phiên bản dslrBooth: CHƯA ĐO"
```

POST-FIX GREEN (close-out gate), exit 0, stdout verbatim:

```
CLOSEOUT GATE OK: 19-05 differs from its base by exactly the two regex literals and the new pattern resolves to the unmeasured field line, the deferred-item entry is closed, COVERAGE.md carries a reasoned no-API declaration, 7 findings are all off open, DOC-01 and DOC-03 are still unticked, and the marker inventory is {".planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md":1,"DEPLOYMENT.md":2,"mirror-request/docs/OPS-RUNBOOK.md":1}
```

MUT-P05-i: `13-MEASUREMENTS.md` is inside a fenced directory, so the mutation is **copy-only, no restore needed**. The file was copied into the session scratchpad, the leading `- ` of the version field line was removed in the copy, and a text-substituted copy of the gate (path replaced, nothing else) was pointed at the mutated copy. Gate exit 1, stderr verbatim:

```
THE COLON PATTERN DOES NOT LAND ON THE FIELD LIST ITEM: it landed on "Phiên bản dslrBooth: CHƯA ĐO", and the field is a list item beginning with a dash - the heading of the same section is what the colon-less pattern used to match first
```

The original `13-MEASUREMENTS.md` was compared with its `HEAD` content afterwards: identical.

P9/P11 gate, exit 0 (anchored on `GAP RUN BASE: 793d6b4`, see the top of this ledger):

```
P9/P11 OK: nothing under the four source trees differs from c424cc1, and 33 covered_files plus the fenced set are untouched since the gap run base 793d6b4
```

`COVERAGE.md` self-check (the file was written at plan time, committed in `793d6b4`, and is unchanged by this run):

- Claim 1, "the phase opens no client, SDK or endpoint": confirmed by the P9 result above (the four source trees do not differ from `c424cc1`) and by `git diff --name-only 793d6b4..HEAD`, whose product-adjacent entries are only `web-slide/retired.js` (one line of exit handling), `mirror-request/docs/OPS-RUNBOOK.md` and `DEPLOYMENT.md` (prose).
- Claim 2, "the probe's only signal is a string inside a gate script": the recorded probe output (`consumes` + `webhook`) quotes `...if(!/ALERT_WEBHOOK_URL/.test(cfg))die("UNOBSERVABLE: ALERT_WEBHOOK_U...`, which is JavaScript inside an `<automated>` tag of a PLAN. I could not re-run the probe in this runtime: the `api-coverage` verb is not in this gsd-tools build (`Unknown command: api-coverage`), so the check is on the recorded output, not a fresh run. The seal gate shape was checked by the close-out gate's own regex: one `No external API integration: <reason>` line, reason longer than 12 characters, no `| capability |` table row.
- Result: I agree with the declaration; no capability row was added.

Disposition close: 7 findings, 0 `open`. `fixed`: CR-01, WR-01, WR-02 (19-06), WR-03, WR-04, IN-01, IN-02 (19-07). No row is `deferred`, so no reason is owed in a `Source` cell. Counter `open: 0` equals the number of `open` rows.

Requirement boxes unchanged: `[ ] DOC-01`, `[x] DOC-02`, `[ ] DOC-03`, `[x] DOC-04`, `[x] DOC-05`; `REQUIREMENTS.md` was not edited.

Marker inventory (tracked tree outside the Phase 19 and Phase 13 directories): `DEPLOYMENT.md` 2, `OPS-RUNBOOK.md` 1, `07-EVIDENCE-dslrbooth-triggers.md` 1, nothing else. This run added no occurrence.

CLOSE FLOOR: the four commands run on the final tree, results verbatim.

```
npm --prefix mirror-request test            exit 0   Test Files  116 passed (116) / Tests  1367 passed (1367)
npm --prefix dslrbooth-agent test           exit 0   Test Files  23 passed (23)    / Tests  310 passed (310)
npm --prefix mirror-request run typecheck   exit 0   0 lines matching "error TS"
npm --prefix dslrbooth-agent run typecheck  exit 0   0 lines matching "error TS"
```

The floor recorded in `19-VALIDATION.md` is 116 files / 1367 tests (server) and 23 files / 310 tests (Agent), two `tsc --noEmit` at exit 0: the result sits exactly on it. These four commands are a **floor, not evidence about the work of this run**: the run changed no product source file under the four source trees (`web-slide/retired.js` is outside both suites), so a green floor says only that nothing was broken, not that anything was proved. `19-VALIDATION.md` also notes that the two typechecks cover `src/**` only, so they say nothing about `test/**`.

MUTATION COUNT for this plan: 4 codes (`MUT-WR03-i` with two mutants, `MUT-DOC01B-i`, `MUT-IN02-i`, `MUT-P05-i`). Three are in-place and restored, giving four `RESTORED_CMP_OK` lines in this ledger (two belong to `MUT-WR03-i`); `MUT-P05-i` is copy-only.

KHÔNG CHỨNG MINH:

1. **Nửa booth của DOC-01 và DOC-03 vẫn chưa đo.** Phiên bản dslrBooth chạy thật trên máy booth (MEA-01) chưa ai đọc từ màn hình About; `DOC-01` và `DOC-03` vẫn `[ ]`. Việc sửa biểu thức chính quy ở `19-05` và việc đính chính phiên bản retake không làm REQ nào tiến thêm một bước.
2. **`19-05` vẫn không chạy được.** Bản sửa hai literal chỉ làm cổng của nó đọc đúng dòng trường thay vì tiêu đề mục; plan đó vẫn là `autonomous: false`, Task 1 của nó vẫn là một checkpoint chặn người, và Phase 13 vẫn chưa chạy. Mẫu mới được chứng minh trên hình dạng của `13-MEASUREMENTS.md` **hôm nay**; nếu Phase 13 đổi hình dạng file đó thì cổng cần đọc lại.
3. **Bốn mục `human_verification` của `19-VERIFICATION.md` vẫn chờ một người đọc.** Lượt này chỉ trả lời mục số 4 (đoạn §12 về guard) bằng một câu trong runbook cộng một `<human-check>`, và chính `<human-check>` đó chưa ai thực hiện: nó là phán đoán đọc hiểu, không có cổng nào trả lời.
4. **Các dấu `As of <sha>` trong runbook §2/§6 sẽ cũ khi Phase 15/16 ship.** Không gì trong lượt này giữ chúng đúng.
5. **Hàng NFR-3.4 chỉ khớp `src/triggers/server.ts` ở commit này.** Cổng fail-closed nếu file đó về sau có từ vựng xác thực, nhưng không thể biết một middleware xác thực thêm ở nơi khác; và việc ghi ra rằng bốn route không xác thực **không** làm chúng an toàn hơn (đó là AGT-12 và quyết định theo MEA-06).
6. **Việc gỡ `node-windows` và `service/install-service.js` chưa xảy ra.** Tài liệu chỉ ghi lại leftover; gỡ là việc mã nguồn của một phase khác cùng một lượt kiểm tính hợp lệ gói riêng. Và NFR-4.3 hiện ghi thẳng rằng mô hình Electron không tự khởi động lại sau crash.
7. **Cổng đính chính chạy khi có người chạy nó, không liên tục.** Một phase sau viết lại mệnh đề cũ ở một file thứ ba sẽ không bị bắt tới lần xác minh kế tiếp.

DEVIATIONS from the plan text (full list also in `19-07-SUMMARY.md`):

- `GAP RUN BASE` is `793d6b4` (the `HEAD` that `19-06` recorded when it started) instead of the `HEAD` at the start of this plan (`d91dc47`), and the dispatch text's statement that `19-06` wrote a `GAP RUN BASE` line was wrong. Using the earlier sha makes the fenced-file check cover the whole gap run, which is the stricter reading.
- The first `deferred-items.md` entry reads `status: resolved`, not the plan's `status: fixed`, because the open-artifact scanner only treats `resolved` as closed (verified: `audit-open` no longer lists that entry, and would list a `fixed` one). The word "fixed" is in the entry's `Resolution` line.
- `MUT-WR03-i`: the plan's literal wording (drop one route from the `Target` column only) stays green; a second mutant that removes the route from the whole row reds. Both recorded; the weakness is logged in `deferred-items.md`.
- Two extra copies of the Windows-service model were corrected in `requirements.md` (AC-6 "service restarts"; the `node-windows` line under Dependencies) and NFR-4.3/AC-5 describe the two real preferences (`startWithWindows`, `startRelayOnLaunch`) rather than "two checkboxes in the tray", because the tray menu is only `Show`/`Quit`.
- The runbook sentence for IN-02 also says that the README template unit runs `node server.js` (not guarded), because that is what the file really contains.
