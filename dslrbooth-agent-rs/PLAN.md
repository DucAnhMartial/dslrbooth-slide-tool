# dslrBooth Agent (Rust/Tauri) Implementation Plan

> Executed inline (superpowers:executing-plans), TDD per task, one commit per feature.

**Goal:** Rewrite `dslrbooth-agent/` (TypeScript/Electron) as a Rust + Tauri 2 Windows desktop app with byte-for-byte protocol parity and an operator-friendly UI. `dslrbooth-agent/` stays untouched as the rollback.

**Architecture:** Cargo workspace. `crates/agent-core` holds everything platform-independent (relay, WS protocol, outbox, config + validation, config store, trigger server, display launcher, log writer + tail, desktop controller = the old `ipcHandlers.ts`) and is built/tested on Linux. `crates/agent-app` is a thin Tauri shell (DPAPI, Electron-secret import, tray, close-to-tray, autostart, single instance, window) with a vanilla HTML/JS frontend in `crates/agent-app/ui/`.

**Tech stack:** tokio, tokio-tungstenite (rustls + webpki roots, same Mozilla CA set Node ships), axum 0.8, reqwest (no TLS, loopback only), serde_json (preserve_order), uuid v4, tracing + tracing-subscriber (reloadable level), dotenvy (pure parser), aes-gcm (Electron safeStorage format), windows-sys (DPAPI), tauri 2 + single-instance + autostart plugins.

**Spec:** the coordinator brief + the TS sources/tests in `dslrbooth-agent/` (the tests are the behaviour spec) + `mirror-request/src/agent/agentConfigContract.ts`, `agentServer.ts`, `queueService.ts#onAgentAck`.

## Global constraints

- Agent is a dumb relay; no new behaviour beyond parity (ponytail).
- NAK strings byte-identical: `busy: a start_session is already in progress`, `a local session started while waiting for the start screen`, `agent stopped or disconnected while waiting for the start screen`, `Unknown action: <action>`; retry while dslrBooth says `/not on the start screen/i`.
- WS: `Authorization: Bearer <token>`, 10 s handshake timeout, no deflate, heartbeat `{type:"heartbeat",timestamp}` every 15 s, reconnect 2 s doubling to 30 s, reset after a connection stays up max(2×heartbeat, 30 s). Bodies never logged (`describe()` = type/action/jobId only).
- On connect: `{type:"config_request"}` then replay outbox. `event_ack` marks acked.
- Event frame `{type:"event",event_id:<uuid v4>,event,jobId?,payload:{...params,photoUrl?},timestamp}`; minted once, stored object replayed.
- Outbox `<logDir>/event-outbox.jsonl`, same line format, `{"_acked":id}` lines, compaction after 100 acks via fsynced `<file>.tmp` + rename; rename failure = warning, nothing lost; 24 h drop with warning.
- Trigger server on `127.0.0.1:<port>`; Host must be `127.0.0.1:<port>`/`localhost:<port>`; `Sec-Fetch-Site` absent, `same-origin` or `none`; else 403. Routes `/dslrbooth-event`, `/health`, `/display`, `/display-state`.
- Remote config: SAFE = logLevel, autoOpenDisplay, dslrBoothApiPort, dslrBoothPassword; READ_ONLY = extensionServiceWsUrl, extensionServiceWsToken, triggerServerPort, logDir; SERVER_DERIVED = forwardedEventTypes (fail-open). Log levels = winston's npm set.
- Paths: user data `%APPDATA%\dslrbooth-agent`; logs + outbox `…\logs` (shared with Electron so the outbox carries over); Rust config `…\config-rs.json` (Electron's `config.json` left untouched so rollback keeps working); log files `app-YYYY-MM-DD.log[.N]`, 10 MB size roll, 14-day retention.
- Commits: scope `agent-rs-<feature>`, no Co-Authored-By / session / generated lines. `cargo fmt`, `cargo clippy -p agent-core -- -D warnings`, `cargo test -p agent-core` before each core commit.

## Review focus

1. dslrBooth answers non-JSON / times out → ack `ok:false` with `Invalid JSON response: …` / `Request timeout (10s)` / `Connection failed: …` (Task 3 test).
2. Trigger port already held → `start()` returns, `running=false`, `lastError` set, no socket dialled (Task 6 test).
3. Corrupt outbox line / locked rename → skipped with warning, no data loss (Task 2 tests).
4. A WS drop-and-reconnect during the start_session wait → `agent stopped or disconnected…` NAK, booth not called again (Task 4 test).
5. Electron secret that cannot be decrypted → imported as unset, operator asked to retype; never a crash (Task 7 test).

---

### Task 1: Workspace + config validation + contract pins — `feat(agent-rs-config)`
Files: `Cargo.toml`, `crates/agent-core/{Cargo.toml,src/lib.rs,src/config.rs,src/live_config.rs}`, `tests/contract.rs`.
- `parse_config_values(&ConfigValues) -> Result<Config, BTreeMap<&'static str,String>>` with config.ts messages verbatim; `config_values_from_env(&HashMap<String,String>)`.
- `LiveConfig::apply(&Value) -> Vec<&'static str>` with warnings verbatim, credentials hook, log-level hook, forwarded set.
- Contract test reads `mirror-request/src/agent/agentConfigContract.ts` and `queueService.ts` and asserts field lists and that each NAK string matches the server's no-retry regex.
- Tests ported from `config-values`, `config-reload` (LiveConfig half).

### Task 2: Outbox — `feat(agent-rs-outbox)`
`src/outbox.rs`: `EventOutbox::open(path, now)`, `append(&Value)`, `mark_acked(&str)`, `pending() -> Vec<Value>`. Tests ported from `outbox.test.ts` (incl. locked rename via a directory squatting `<file>` rename target on Linux).

### Task 3: dslrBooth client + reachability — `feat(agent-rs-dslrbooth)`
`src/dslrbooth.rs`: `DslrBoothClient::new(port,password)`, `update_credentials`, `start_session(mode) -> ApiResult`; `src/reachability.rs`: `probe_tcp(port, timeout)`. Tests against an axum stub.

### Task 4: Command + service-message handlers — `feat(agent-rs-commands)`
`src/commands.rs` (in-flight guard, generation snapshots before the first await, retry loop, NAK strings) and `src/messages.rs` (config / reload_config / announcement). Tests ported from `command-retry-until-ready`, `command-active-job-id`, `config-reload` (handler half), paused tokio time.

### Task 5: Trigger server + display — `feat(agent-rs-trigger)`
`src/trigger.rs` (`TriggerServer::bind(port, on_event) -> io::Result<TriggerServer>`, `update_display`, `close`), display page verbatim, `src/display.rs` (Edge kiosk launcher, Windows only at runtime). Tests from `trigger-origin-guard`, `trigger-bind`, `display-page-no-queue`.

### Task 6: WS connection + Agent lifecycle — `feat(agent-rs-relay)`
`src/ws.rs` (`WsConnection`), `src/agent.rs` (`Agent::new(Config, AgentOptions)`, `start/stop/status/subscribe/live`). Tests from `connection-auth`, `connection-log-redaction`, `agent-lifecycle`, `agent-status`, `agent-event-id`, `agent-event-filter`, `agent-local-session` against a tokio-tungstenite stub server.

### Task 7: Logging, log tail, config store, desktop controller — `feat(agent-rs-desktop-core)`
`src/logging.rs` (rotating writer, `{ts} [LEVEL]: msg`, reload handle), `src/log_tail.rs`, `src/config_store.rs` (`SecretEncryptor` trait, v1 schema, `.env` import, Electron import with `decrypt_electron_secret(key, b64)`), `src/desktop.rs` (port of `ipcHandlers.ts` + `maybeAutoStartOnLaunch`). Tests from `electron-logtail`, `electron-ipc`, `electron-config-ipc`, `electron-env-import`, `electron-start-inflight`, `electron-start-failure-visible`.

### Task 8: Tauri shell — `feat(agent-rs-app)`
`crates/agent-app`: DPAPI encryptor, Electron Local State key unwrap, tray (Hiện cửa sổ / Thoát), close-to-tray, single instance, autostart plugin, Tauri commands mirroring the IPC channels, status/log events.

### Task 9: UI — `feat(agent-rs-ui)` (ui-ux-pro-max first)
`crates/agent-app/ui/{index.html,app.js,styles.css}`: one big status banner, Start/Stop, Settings, Log; Vietnamese copy; inline validation mirroring config.ts; keyboard + contrast.

### Task 10: CI + docs — `ci(agent-rs)`, `docs(agent-rs)`
Windows job in `.github/workflows/ci.yml` (core tests + clippy + `tauri build --bundles nsis`, upload artifact); Linux job for the core. `README.md` here; OPS-RUNBOOK-AGENT.md section (install, upgrade carry-over, rollback).
