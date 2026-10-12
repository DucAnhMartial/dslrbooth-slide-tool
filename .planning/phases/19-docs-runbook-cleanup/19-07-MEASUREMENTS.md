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
