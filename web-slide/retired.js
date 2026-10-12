#!/usr/bin/env node
// Retirement guard for web-slide.
//
// web-slide is retired: the room screen is now served by mirror-request at
// GET /display-screen (cutover D-05/D-06). Its source stays in git as the
// layout reference (D-08), so the app is not deleted - but `npm start` must
// no longer bring it to life. Starting it binds a port, creates ./uploads and
// exposes an unauthenticated upload endpoint.
//
// This file is what `scripts.start` in package.json runs. It deliberately
// loads nothing and does one thing: say so on stderr and exit 1. stderr, not
// stdout, because npm prints its own "> web-slide@1.0.0 start" banner on
// stdout, so stdout is not a channel a caller can read this warning from.
//
// LIMIT: only the `npm start` path is intercepted. Running `node server.js`
// directly is NOT guarded - see mirror-request/docs/OPS-RUNBOOK.md section 12.
'use strict'

console.error(
  'web-slide is retired and was NOT started. ' +
    'The room screen is now served by mirror-request at GET /display-screen. ' +
    'See mirror-request/docs/OPS-RUNBOOK.md section 12 (The cutover: retiring web-slide).'
)
// The exit code is set rather than forced with an immediate exit call. This
// file opens no handle (it loads nothing and listens on nothing), so the process
// ends by itself once the line above has flushed, and that line cannot be cut
// off mid-write when stderr is a pipe. Do not add a module load or a timer here:
// a handle would turn this exit code into a hang.
process.exitCode = 1
