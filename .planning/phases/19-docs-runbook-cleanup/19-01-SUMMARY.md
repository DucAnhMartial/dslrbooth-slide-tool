---
phase: 19-docs-runbook-cleanup
plan: 01
subsystem: docs
tags: [web-slide, npm-start-guard, runbook, wr-06, loopback, mutation-proof, scope-gates]

requires:
  - phase: 18-agent-transport
    provides: "18-VERIFICATION.md covered_files list and the WR-06 hand-over in 18-REVIEW-DISPOSITION.md"
provides:
  - "web-slide/retired.js guard: npm start prints a retirement warning on stderr and exits 1"
  - "OPS-RUNBOOK section 12 paragraph stating the guard, exit code 1 and the uncovered node server.js path"
  - "Agent README and NFR-3.3 stating the real bind address 127.0.0.1 (WR-06 closed)"
  - "PHASE 19 BASE: c424cc1 and the P9/P10/P11 scope gates every later Phase 19 plan reuses"
affects: [19-02, 19-03, 19-04, 19-05]

actuals:
  tokens: 3000
  tasks: 3
  commits: 5
plan_head_before: c424cc12a0e58938f2ad5ccdbd8718f891919c33
plan_head_after: d252dbca749681d358f9d0c512e7a4000788e9ce

tech-stack:
  added: []
  patterns:
    - "Fail-closed probe: UNOBSERVABLE is never a pass; probe refuses to spawn the retired app while scripts.start names it"
    - "Commit content first, then break-red-restore-cmp each probe, ledger committed second"
    - "Document claim derived from source (app.listen address argument), not typed twice"

key-files:
  created:
    - web-slide/retired.js
    - .planning/phases/19-docs-runbook-cleanup/19-01-MEASUREMENTS.md
  modified:
    - web-slide/package.json
    - mirror-request/docs/OPS-RUNBOOK.md
    - dslrbooth-agent/README.md
    - dslrbooth-agent/.planning/requirements.md
    - .planning/phases/18-agent-transport/18-REVIEW-DISPOSITION.md

key-decisions:
  - "Guard npm start only, not node server.js: success criterion 4 and audit L3 name npm start, and changing the app entry point is product work outside a documentation phase; the limit is written into runbook section 12"
  - "DOC-05 passes only on the conjunction rc 1 AND stderr matches retired AND no module-load banner AND no listening URL, because the retired entry point also exits 1 on a port clash"
  - "WR-06 original DOC-02/DOC-04 label kept visible in the disposition row with a dated correction beside it, not deleted"

requirements-completed: [DOC-05]

coverage:
  - id: D1
    description: "npm start in web-slide prints a retirement warning on stderr, exits 1, starts nothing"
    requirement: DOC-05
    verification:
      - kind: other
        ref: "node probe1 (DOC-05 behaviour): DOC-05 OK: npm start rc=1, warning on stderr, app not started"
        status: pass
    human_judgment: false
  - id: D2
    description: "OPS-RUNBOOK section 12 names the guard, exit code 1 and the unguarded node server.js path"
    requirement: DOC-05
    verification:
      - kind: other
        ref: "node probe2 (DOC-05 doc+artefact): DOC-05 DOC+ARTEFACT OK"
        status: pass
    human_judgment: true
    rationale: "A probe proves the words are present and the limit is stated; whether an operator reads them as intended is a reader judgment"
  - id: D3
    description: "Agent README and NFR-3.3 state 127.0.0.1 and the disposition WR-06 row reads closed"
    verification:
      - kind: other
        ref: "node probe4 (WR-06): WR-06 OK, derived from the app.listen argument in src/triggers/server.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "Phase base sha, regression floor and P9/P10/P11 scope gates exist and are proven red by mutation"
    verification:
      - kind: other
        ref: "19-01-MEASUREMENTS.md ledger gate: 19-01 LEDGER COMPLETE: 7 mutations, 7 restores"
        status: pass
      - kind: integration
        ref: "npm --prefix mirror-request test (116 files / 1367 tests); npm --prefix dslrbooth-agent test (23 files / 310 tests)"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-10-11
status: complete
---

# Phase 19 Plan 01: web-slide npm start guard, Agent bind-address correction, phase gates Summary

**`npm start` in `web-slide` now prints a retirement warning on stderr and exits 1 without starting the app, behind a fail-closed probe proven red by three mutants; the Agent README and NFR-3.3 now say `127.0.0.1`; the phase base `c424cc1` and three scope gates are recorded for the later plans.**

## Performance

- **Duration:** 4 min
- **Started:** 2026-10-11T11:54:12Z
- **Completed:** 2026-10-11T11:58:03Z
- **Tasks:** 3
- **Files modified:** 7 (2 created, 5 modified)

## Accomplishments

- `web-slide/retired.js` (CommonJS, no requires, no listen, no directory creation) writes one line to stderr and calls `process.exit(1)`; `scripts.start` is the only changed key in `web-slide/package.json` (`main`, dependencies, engines untouched, D-08 respected).
- OPS-RUNBOOK section 12 gets one bold-lead paragraph: the guard, exit `1`, and in plain words that `node server.js` is not guarded (README historical install block and template systemd unit still name it).
- DOC-05 probe fails closed: it refuses to spawn while `scripts.start` names `server.js`, and passes only on rc 1 plus stderr `retired` plus no module-load banner plus no listening URL. RED control, GREEN run and mutants `MUT-D05-i/ii/iii` each red for their own reason.
- WR-06 closed: README Security bullet and NFR-3.3 state `127.0.0.1`, the `Configurable` target is gone, the `18-REVIEW-DISPOSITION.md` row reads `closed` with the DOC-02/DOC-04 mislabel corrected beside the still-visible original. The probe derives the expected address from `app.listen` in `src/triggers/server.ts`, which was read but not written.
- Regression floor observed and unchanged: server 116 files / 1367 tests, Agent 23 files / 310 tests, both typechecks exit 0. P9, P10, P11 exist, are green, and were each proven red by one mutation (`MUT-P9-i`, `MUT-P10-i`, `MUT-P11-i`).

## Task Commits

1. **Task 1: web-slide cannot be started by hand, every layer** - `d261e68` (feat), ledger `5cc0b1a` (docs)
2. **Task 2: WR-06 Agent documents say the real bind address** - `77aff07` (docs), ledger `f3407e4` (docs)
3. **Task 3: phase-wide gates and regression floor** - `d252dbc` (docs)

**Plan metadata:** committed after this file (docs: complete plan).

## Files Created/Modified

- `web-slide/retired.js` - retirement guard, one stderr line then exit 1
- `web-slide/package.json` - `scripts.start` is now `node retired.js`
- `mirror-request/docs/OPS-RUNBOOK.md` - section 12 guard paragraph with the uncovered `node server.js` path
- `dslrbooth-agent/README.md` - Security bullet now `127.0.0.1:3001`, loopback only, the only access control
- `dslrbooth-agent/.planning/requirements.md` - NFR-3.3 row corrected
- `.planning/phases/18-agent-transport/18-REVIEW-DISPOSITION.md` - WR-06 row `closed`, label correction appended
- `.planning/phases/19-docs-runbook-cleanup/19-01-MEASUREMENTS.md` - PHASE 19 BASE, regression floor, 7-mutation ledger, what this plan did not prove

## Decisions Made

- Guard `npm start` only. Guarding `server.js` itself was declined as product work; the limit is stated in runbook section 12 and in the ledger.
- Keep the original WR-06 label visible and mark it corrected, rather than deleting it to satisfy a gate.
- `.planning/codebase/STACK.md` line 30 (`npm start` runs `server.js`) is now stale. It is a generated map, so it was left alone and recorded in the ledger; refresh it with `/gsd-map-codebase`.

## Deviations from Plan

None - plan executed exactly as written.

Minor execution notes, not deviations: `MUT-P10-i` landed the synthetic share URL mid-line instead of on its own line (the gate reads added lines, so it still reds for its own reason); probe commands were extracted verbatim from the plan into scratchpad files and run from the repository root.

## Issues Encountered

None. No B-4 time-sensitive server test went red, so no re-run was needed.

## Known Stubs

None.

## Threat Flags

None - no new network endpoint, auth path or schema change; the change reduces the `npm start` attack surface only.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 19-02. Later plans measure scope against `PHASE 19 BASE: c424cc1` in `19-01-MEASUREMENTS.md`.
- `.planning/state.json` (modified) and `.planning/milestone.lock` (untracked) are GSD-written and were not staged.
- Residual: `node server.js` direct invocation remains a live way to start the retired app; Phase 18 verification is stale for its own reasons and is to be re-run once after Phase 19.

## Self-Check: PASSED

---
*Phase: 19-docs-runbook-cleanup*
*Completed: 2026-10-11*
