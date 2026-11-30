# dslrBooth Agent — Rust / Tauri build

The Windows booth-PC relay, rewritten in Rust with a Tauri 2 window. Same
job as `../dslrbooth-agent/` (which stays as the rollback): a dumb relay
between the Extension Service (WebSocket) and the dslrBooth Local API on
this PC. All business logic stays in `../mirror-request/`.

## Layout

| Path | What |
|---|---|
| `crates/agent-core/` | Everything platform-independent: config + validation, live config, outbox, dslrBooth client, command/message handlers, trigger server + display page, WebSocket link, Agent lifecycle, rolling logs, log tail, config store (incl. Electron carry-over), desktop controller. Built and tested on Linux. |
| `crates/agent-app/` | The thin Tauri shell: DPAPI, Electron `Local State` key, tray, close-to-tray, single instance, start with Windows, the commands the UI calls. |
| `crates/agent-app/ui/` | The operator window: plain HTML/CSS/JS, no framework, no network. `logic.js` holds the pure display/validation logic. |
| `crates/agent-app/ui-tests/` | `node --test` checks for `logic.js`. |
| `PLAN.md` | The implementation plan this was built from. |

## Build, test, run

```bash
cd dslrbooth-agent-rs
cargo fmt --all --check
cargo clippy -p agent-core --all-targets -- -D warnings
cargo test                      # = agent-core only (default member)
node --test crates/agent-app/ui-tests/logic.test.js
```

`cargo test` includes `tests/contract.rs`, which reads
`../mirror-request/src/agent/agentConfigContract.ts` and the no-retry regex in
`../mirror-request/src/queue/queueService.ts`: the NAK strings and the
config field lists cannot drift from the server without a red test.

The app crate needs the Tauri system libraries. On Linux (webkit2gtk-4.1,
libsoup-3.0, ayatana-appindicator) it compiles and lints:

```bash
cargo clippy -p agent-app -- -D warnings
```

### Windows installer

Built by CI (`.github/workflows/ci.yml`, job `agent-rs-windows`) on
`windows-latest`; download the `dslrbooth-agent-rs-installer` artifact. On a
Windows machine with Rust, Node and the WebView2 runtime:

```powershell
cd dslrbooth-agent-rs\crates\agent-app
npx --yes @tauri-apps/cli@2 build --bundles nsis
# -> dslrbooth-agent-rs\target\release\bundle\nsis\dslrBooth Agent_<version>_x64-setup.exe
```

The installer is per-user (`installMode: currentUser`) and unsigned, like the
Electron one (SmartScreen: **More info → Run anyway**).

## Where things live on the booth PC

| What | Path |
|---|---|
| Config (this build) | `%APPDATA%\dslrbooth-agent\config-rs.json` — secrets DPAPI-wrapped (current Windows user) |
| Config (Electron build, read once, never written) | `%APPDATA%\dslrbooth-agent\config.json` |
| Logs | `%APPDATA%\dslrbooth-agent\logs\app-YYYY-MM-DD.log[.N]` (10 MB roll, 14 days) |
| Event outbox | `%APPDATA%\dslrbooth-agent\logs\event-outbox.jsonl` (same file and format as the Electron build) |

Install, upgrade from the Electron build and rollback are in
`../dslrbooth-agent/docs/OPS-RUNBOOK-AGENT.md` §10.

## Differences from the TS Agent (deliberate, small)

- The window applies the stored `logLevel` when the relay starts (Electron
  only applied it once the CMS pushed one).
- At launch the start-with-Windows login item is brought in line with the
  stored preference (on by default); Electron only wrote it when the box was
  ticked.
- The log pane tails the log file whether or not the relay runs.
- Rolled log files are not gzipped (see the `shortcut:` note in `logging.rs`).
- A failed trigger-port bind reports `listen 127.0.0.1:<port>: <OS error>`
  rather than Node's `EADDRINUSE` text.
