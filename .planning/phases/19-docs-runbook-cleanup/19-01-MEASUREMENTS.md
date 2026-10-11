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

<!-- gsd:write-continue -->
