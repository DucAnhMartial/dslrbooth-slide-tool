# 19-01 Measurements ledger

Evidence file for plan 19-01 (DOC-05 guard, WR-06 bind-address correction, phase-wide gates).
It is the evidence, not the subject: no mutation is ever applied to this file.

PHASE 19 BASE: c424cc1

Taken with `git rev-parse --short HEAD` at the start of plan 19-01 (2026-10-11T11:54Z). Every
scope, staleness and hygiene gate in Phase 19 measures against this one sha.

## DOC-05 RED control

Probe run while `web-slide/package.json` `scripts.start` still read `node server.js` (before the edit).
It refused to spawn, as designed, and exited 1. Verbatim:

```
RED: scripts.start still names the retired entry point - refusing to spawn it from a verify step, because an unguarded npm start WOULD START THE APP, bind a port, create ./uploads and append webhook-json.log
```

## DOC-05 GREEN run

After `scripts.start` became `node retired.js`:

```
DOC-05 OK: npm start rc=1, warning on stderr, app not started
DOC-05 DOC+ARTEFACT OK: section 12 names the guard, the exit code and the uncovered path; package.json changed only scripts.start; the guard only warns and exits
```

## DOC-05 mutation ledger

Task 1 content committed first (d261e68), so each restore reads a real HEAD copy. Each mutant was applied
alone, probed, restored with `git checkout --` (no stash) and compared with `cmp` against `git show HEAD:<path>`.
Each red below is the mutant's own reason, not an unreadable-file or TypeError red.

- MUT-D05-i: `web-slide/retired.js` final line `process.exit(1)` changed to `process.exit(0)`.
  Verbatim red: `EXIT CODE IS 0 NOT 1`
  RESTORED_CMP_OK web-slide/retired.js
- MUT-D05-ii: `web-slide/retired.js` `console.error(...)` call removed, exit 1 kept (the ambiguous case: rc 1 and silent).
  Verbatim red: `NO RETIREMENT WARNING ON STDERR: exit code 1 alone is NOT proof, because the retired entry point also exits 1 when its port is taken`
  RESTORED_CMP_OK web-slide/retired.js
- MUT-D05-iii: `web-slide/package.json` `scripts.start` put back to `node server.js`.
  Verbatim red: `RED: scripts.start still names the retired entry point - refusing to spawn it from a verify step, because an unguarded npm start WOULD START THE APP, bind a port, create ./uploads and append webhook-json.log`
  RESTORED_CMP_OK web-slide/package.json

After the three restores the GREEN probe was re-run: `DOC-05 OK: npm start rc=1, warning on stderr, app not started`.

## WR-06 mutation ledger

Task 2 content committed first (77aff07). `dslrbooth-agent/src/triggers/server.ts` was READ to derive the truth
(`app.listen(config.port, '127.0.0.1', ...)`) but is never written: it is in the `18-VERIFICATION.md`
`covered_files` list, and editing it would re-stale a verification this project re-runs once after Phase 19.

- MUT-WR06-i: `dslrbooth-agent/README.md` line 129, `127.0.0.1:3001` put back to the all-interfaces wildcard address.
  Verbatim red: `A STALE WILDCARD BIND CLAIM IS STILL IN dslrbooth-agent/README.md AT LINE(S) 129: the listen surface IS the only access check this server has, so a document that promises a LAN perimeter is worse than no document at all`
  RESTORED_CMP_OK dslrbooth-agent/README.md

After the restore the WR-06 probe was re-run and was green: `WR-06 OK: code binds '127.0.0.1', both documents state 127.0.0.1, no wildcard claim left, NFR-3.3 target corrected, disposition row closed and re-labelled`.

## Phase 19 regression floor

Observed on 2026-10-11 from the repository root, at HEAD f3407e4 (Task 1 and Task 2 already committed),
host load average 0.55 before the run. Counts are as printed, not as expected.

| Command | Result | Observed | Recorded floor (2026-10-09) | Direction |
|---|---|---|---|---|
| `npm --prefix mirror-request test` | exit 0 | 116 files / 1367 tests passed | 116 files / 1367 tests | unchanged |
| `npm --prefix mirror-request run typecheck` | exit 0 | no tsc errors | exit 0 | unchanged |
| `npm --prefix dslrbooth-agent test` | exit 0 | 23 files / 310 tests passed | 23 files / 310 tests | unchanged |
| `npm --prefix dslrbooth-agent run typecheck` | exit 0 | no tsc errors | exit 0 | unchanged |

None of the three time-sensitive server tests named in UAT-PENDING B-4 went red, so no re-run was needed. The
server typecheck covers `src/**` only, so it is not evidence about any file this plan edits.

## Phase-wide gate mutation ledger

P9, P10 and P11 are the three cross-cutting gates (probes 6, 8 and 7 of this plan's Task 3 `<verify>`).
Each was proven red by one mutation. MUT-P9-i and MUT-P11-i touched tracked, phase-unmodified files in place
(HEAD already held the right content); MUT-P10-i mutated the runbook paragraph Task 1 had already committed.
All three were restored with `git checkout --` (no stash) and compared with `cmp` against `git show HEAD:<path>`.
All three gates were re-run green afterwards (`P9 OK`, `P11 OK`, `P10 OK`).

- MUT-P9-i: one comment line appended to `mirror-request/src/app.ts`.
  Verbatim red (first lines): `PRODUCT CODE CHANGED IN A DOCUMENTATION PHASE:` ... `mirror-request/src/app.ts` listed under both "committed since c424cc1" and "working tree".
  RESTORED_CMP_OK mirror-request/src/app.ts
- MUT-P11-i: one line appended to `.planning/phases/18-agent-transport/18-01-PLAN.md`, a `covered_files` entry.
  Verbatim red: `PHASE 19 TOUCHED A FILE COVERED BY 18-VERIFICATION.md: .planning/phases/18-agent-transport/18-01-PLAN.md - that re-stales a verification this project plans to re-run exactly once after Phase 19, and none of Phase 19 target files is in that set, so this is a scope slip and not a necessity`
  RESTORED_CMP_OK .planning/phases/18-agent-transport/18-01-PLAN.md
- MUT-P10-i: a synthetic share-capability URL (`https://fotoshare.co/i/` plus an obviously fake token) inserted into the runbook section 12 guard paragraph. It landed mid-line rather than on its own line; the gate reads added lines, so that does not affect what it proves.
  Verbatim red: `NEW RUNBOOK TEXT CARRIES SOMETHING THAT MUST BE A PLACEHOLDER:` then `guest share capability URL: See https://fotoshare.co/i/<fake token> for the guest photo. ...` then `anyone with read access to the runbook would get the guest artefact itself, and the Agent logger does not mask these`
  RESTORED_CMP_OK mirror-request/docs/OPS-RUNBOOK.md

## What this plan did NOT prove

The guard covers the `npm start` path only. `node server.js` run directly is not intercepted, and the `web-slide`
README historical install block and its template systemd unit both still name it, so they remain live ways to start
the retired app, including its unauthenticated upload endpoint. The runbook section 12 paragraph says so in words.
Phase 18 verification is already stale for its own reasons (`18-UAT.md` lines 112-126) and is to be re-run once after
Phase 19; the P11 gate here only keeps Phase 19 from making that worse, it does not make it better. The DOC-05 probe
shows `npm start` does not start the app on this host (npm 11.12.1); it was not re-run on an older npm, where the
ELIFECYCLE text differs (19-RESEARCH A5) - the probe reads rc and stderr content, so it should be insensitive, but that
was not measured. WR-06 was verified against the `app.listen` argument in source and the document text; it did not
open a socket to confirm the bind.

Recorded side effect, deliberately not fixed: `.planning/codebase/STACK.md` line 30 says `web-slide`: `npm start` runs
`server.js`, which Task 1 made false. That file is a generated codebase map and must not be hand-edited; it is refreshed
by `/gsd-map-codebase`. Nothing under `.planning/codebase/` was touched in this phase.
