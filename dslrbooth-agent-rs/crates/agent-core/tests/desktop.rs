//! The desktop shell's platform-independent half. Ported from
//! electron-logtail, electron-ipc, electron-config-ipc, electron-env-import,
//! electron-start-inflight and electron-start-failure-visible tests.

mod common;

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use agent_core::config_store::{
    decrypt_electron_secret, local_state_dpapi_blob, ConfigStore, SecretEncryptor,
};
use agent_core::desktop::Desktop;
use agent_core::log_tail::{LogTail, SECRET_MASK};
use agent_core::logging::{level_filter, RollingFile};
use base64::Engine;
use chrono::NaiveDate;
use serde_json::{json, Value};
use tracing::level_filters::LevelFilter;

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

// ---- fake key store -------------------------------------------------------

struct FakeEncryptor {
    available: bool,
}

impl SecretEncryptor for FakeEncryptor {
    fn is_available(&self) -> bool {
        self.available
    }
    fn encrypt(&self, plaintext: &str) -> Result<String, String> {
        Ok(B64.encode(format!(
            "wrapped:{}",
            plaintext.chars().rev().collect::<String>()
        )))
    }
    fn decrypt(&self, ciphertext: &str) -> Result<String, String> {
        let raw = String::from_utf8(B64.decode(ciphertext).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        raw.strip_prefix("wrapped:")
            .map(|s| s.chars().rev().collect())
            .ok_or_else(|| "not ours".to_string())
    }
}

fn store(path: &Path, available: bool) -> ConfigStore {
    ConfigStore::new(
        path.to_path_buf(),
        Box::new(FakeEncryptor { available }),
        None,
    )
}

fn complete() -> Value {
    json!({
        "extensionServiceWsUrl": "ws://svc.test/agent",
        "extensionServiceWsToken": "tok-PLAIN",
        "dslrBoothPassword": "pw-PLAIN",
        "dslrBoothApiPort": 1500,
        "triggerServerPort": 3001,
        "logLevel": "info",
        "logDir": "logs",
        "autoOpenDisplay": true,
    })
}

fn obj(v: Value) -> serde_json::Map<String, Value> {
    v.as_object().unwrap().clone()
}

// ---- logging --------------------------------------------------------------

#[test]
fn winston_level_names_map_onto_tracing_levels() {
    assert_eq!(level_filter("error"), LevelFilter::ERROR);
    assert_eq!(level_filter("warn"), LevelFilter::WARN);
    assert_eq!(level_filter("info"), LevelFilter::INFO);
    assert_eq!(level_filter("http"), LevelFilter::DEBUG);
    assert_eq!(level_filter("verbose"), LevelFilter::DEBUG);
    assert_eq!(level_filter("debug"), LevelFilter::DEBUG);
    assert_eq!(level_filter("silly"), LevelFilter::TRACE);
    assert_eq!(level_filter("nonsense"), LevelFilter::INFO);
}

#[test]
fn the_rolling_file_writes_todays_file_and_rolls_to_dot_n_at_the_size_cap() {
    let dir = tempfile::tempdir().unwrap();
    let today = chrono::Local::now().date_naive();
    let base = format!("app-{}.log", today.format("%Y-%m-%d"));
    let rolling = RollingFile::new(dir.path().to_path_buf(), 30, 14);
    let mut w = rolling.writer();
    w.write_all(b"0123456789012345678901234\n").unwrap();
    w.write_all(b"second line, over the cap\n").unwrap();
    assert_eq!(
        fs::read_to_string(dir.path().join(&base)).unwrap(),
        "0123456789012345678901234\n"
    );
    assert_eq!(
        fs::read_to_string(dir.path().join(format!("{base}.1"))).unwrap(),
        "second line, over the cap\n"
    );
    // A restart continues the newest file of the day.
    let mut again = RollingFile::new(dir.path().to_path_buf(), 1_000, 14).writer();
    again.write_all(b"after restart\n").unwrap();
    assert!(fs::read_to_string(dir.path().join(format!("{base}.1")))
        .unwrap()
        .ends_with("after restart\n"));
}

#[test]
fn the_rolling_file_deletes_logs_older_than_the_retention() {
    let dir = tempfile::tempdir().unwrap();
    let old = dir.path().join("app-2020-01-01.log");
    let keep = dir.path().join("event-outbox.jsonl");
    fs::write(&old, "old").unwrap();
    fs::write(&keep, "{}").unwrap();
    let month_ago = SystemTime::now() - Duration::from_secs(30 * 24 * 3600);
    for p in [&old, &keep] {
        fs::File::options()
            .write(true)
            .open(p)
            .unwrap()
            .set_modified(month_ago)
            .unwrap();
    }
    RollingFile::new(dir.path().to_path_buf(), 1_000, 14)
        .writer()
        .write_all(b"x\n")
        .unwrap();
    assert!(!old.exists());
    assert!(keep.exists(), "only app-*.log files are pruned");
}

// ---- log tail -------------------------------------------------------------

fn day(d: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 1, d).unwrap()
}

fn append(path: &Path, text: &str) {
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .unwrap()
        .write_all(text.as_bytes())
        .unwrap();
}

#[test]
fn the_tail_emits_complete_lines_in_order_and_holds_back_a_partial_one() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("app-2026-01-15.log");
    let mut tail = LogTail::new(dir.path().to_path_buf());
    assert!(tail.poll(day(15), &[]).is_empty(), "no file yet: quiet");
    append(&file, "line one\nline two\npart");
    assert_eq!(tail.poll(day(15), &[]), ["line one", "line two"]);
    assert!(tail.poll(day(15), &[]).is_empty());
    append(&file, "ial\r\n");
    assert_eq!(tail.poll(day(15), &[]), ["partial"]);
    assert_eq!(tail.recent(), ["line one", "line two", "partial"]);
}

#[test]
fn the_tail_follows_midnight_size_rotation_and_truncation() {
    let dir = tempfile::tempdir().unwrap();
    let mut tail = LogTail::new(dir.path().to_path_buf());
    append(&dir.path().join("app-2026-01-15.log"), "a\n");
    assert_eq!(tail.poll(day(15), &[]), ["a"]);
    append(&dir.path().join("app-2026-01-16.log"), "b\n");
    assert_eq!(tail.poll(day(16), &[]), ["b"]);
    append(&dir.path().join("app-2026-01-16.log.1"), "c\n");
    fs::write(dir.path().join("app-2026-01-16.log.2.gz"), "zip").unwrap();
    assert_eq!(tail.poll(day(16), &[]), ["c"]);
    for n in 2..=10 {
        append(&dir.path().join(format!("app-2026-01-16.log.{n}")), "");
    }
    append(&dir.path().join("app-2026-01-16.log.10"), "ten\n");
    assert_eq!(tail.poll(day(16), &[]), ["ten"], ".10 beats .9 numerically");
    fs::write(dir.path().join("app-2026-01-16.log.10"), "n\n").unwrap();
    assert_eq!(
        tail.poll(day(16), &[]),
        ["n"],
        "a shrunk file restarts at 0"
    );
}

#[test]
fn the_tail_masks_secrets_caps_its_buffer_and_its_read_size() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("app-2026-01-15.log");
    let mut tail = LogTail::new(dir.path().to_path_buf());
    append(&file, "token=tok-123 pw=pw-9\n");
    assert_eq!(
        tail.poll(day(15), &["tok-123".into(), String::new(), "pw-9".into()]),
        [format!("token={SECRET_MASK} pw={SECRET_MASK}")]
    );
    let many: String = (0..600).map(|i| format!("l{i}\n")).collect();
    append(&file, &many);
    tail.poll(day(15), &[]);
    let recent = tail.recent();
    assert_eq!(recent.len(), 500);
    assert_eq!(recent.last().unwrap(), "l599");
    let big = "x".repeat(70 * 1024) + "\nend\n";
    append(&file, &big);
    assert!(
        tail.poll(day(15), &[]).is_empty(),
        "64 KiB per poll, line not complete yet"
    );
    assert_eq!(tail.poll(day(15), &[]).len(), 2);
}

// ---- config store ---------------------------------------------------------

#[test]
fn a_missing_file_is_first_run_with_defaults_and_no_secrets() {
    let dir = tempfile::tempdir().unwrap();
    let s = store(&dir.path().join("c.json"), true);
    assert!(s.is_first_run());
    assert_eq!(
        s.snapshot(),
        json!({
            "extensionServiceWsUrl": "", "dslrBoothApiPort": 1500, "triggerServerPort": 3001,
            "logLevel": "info", "logDir": "logs", "autoOpenDisplay": true,
            "hasExtensionServiceWsToken": false, "hasDslrBoothPassword": false,
            "isFirstRun": true, "legacyEnvPath": null,
        })
    );
    assert_eq!(
        s.preferences(),
        json!({"startWithWindows": true, "startRelayOnLaunch": true})
    );
}

#[test]
fn saving_wraps_both_secrets_and_a_fresh_store_reads_them_back() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("c.json");
    store(&path, true).apply_patch(&obj(complete())).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(!text.contains("tok-PLAIN") && !text.contains("pw-PLAIN"));
    let doc: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(doc["version"], 1);
    assert_eq!(doc["secrets"]["dslrBoothPassword"]["wrapped"], true);
    let again = store(&path, true);
    assert!(!again.is_first_run());
    let config = again.build_config().unwrap();
    assert_eq!(config.extension_service_ws_token, "tok-PLAIN");
    assert_eq!(config.dslr_booth_password, "pw-PLAIN");
    assert_eq!(again.snapshot()["hasDslrBoothPassword"], true);
    assert!(!again.snapshot().to_string().contains("PLAIN"));
}

#[test]
fn blank_secrets_keep_the_stored_ones_and_a_value_replaces_them() {
    let dir = tempfile::tempdir().unwrap();
    let s = store(&dir.path().join("c.json"), true);
    s.apply_patch(&obj(complete())).unwrap();
    s.apply_patch(&obj(
        json!({"extensionServiceWsToken": "", "dslrBoothApiPort": 1600}),
    ))
    .unwrap();
    assert_eq!(
        s.build_config().unwrap().extension_service_ws_token,
        "tok-PLAIN"
    );
    s.apply_patch(&obj(json!({"dslrBoothPassword": "new"})))
        .unwrap();
    let c = s.build_config().unwrap();
    assert_eq!(
        (c.dslr_booth_password.as_str(), c.dslr_booth_api_port),
        ("new", 1600)
    );
}

#[test]
fn an_invalid_or_unknown_patch_returns_field_errors_and_writes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("c.json");
    let s = store(&path, true);
    let errors = s
        .apply_patch(&obj(
            json!({"extensionServiceWsUrl": "http://x", "triggerServerPort": 0}),
        ))
        .unwrap_err();
    assert_eq!(
        errors["extensionServiceWsUrl"],
        "extensionServiceWsUrl must start with ws:// or wss://"
    );
    assert_eq!(
        errors["triggerServerPort"],
        "triggerServerPort must be an integer between 1 and 65535"
    );
    let errors = s.apply_patch(&obj(json!({"readyPollMs": 5}))).unwrap_err();
    assert_eq!(
        errors["readyPollMs"],
        "Unknown configuration field: readyPollMs"
    );
    assert!(!path.exists());
}

#[test]
fn without_a_key_store_secrets_are_stored_unwrapped_with_one_warning_then_upgraded() {
    let (logs, _g) = common::capture();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("c.json");
    store(&path, false).apply_patch(&obj(complete())).unwrap();
    assert_eq!(
        logs.count(
            "Platform key store unavailable; storing configuration secrets unencrypted on disk."
        ),
        1
    );
    let doc: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(
        doc["secrets"]["extensionServiceWsToken"],
        json!({"value": "tok-PLAIN", "wrapped": false})
    );
    store(&path, true)
        .apply_patch(&obj(json!({"logLevel": "warn"})))
        .unwrap();
    let doc: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(doc["secrets"]["extensionServiceWsToken"]["wrapped"], true);
}

#[test]
fn an_undecryptable_secret_loads_as_unset_without_crashing() {
    let (logs, _g) = common::capture();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("c.json");
    store(&path, true).apply_patch(&obj(complete())).unwrap();
    let mut doc: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
    doc["secrets"]["dslrBoothPassword"]["value"] = json!("garbage");
    fs::write(&path, doc.to_string()).unwrap();
    let s = store(&path, true);
    assert_eq!(s.snapshot()["hasDslrBoothPassword"], false);
    assert!(s
        .build_config()
        .unwrap_err()
        .contains_key("dslrBoothPassword"));
    assert!(logs.count("Could not decrypt stored dslrBoothPassword; treating it as unset.") >= 1);
}

#[test]
fn preferences_are_stored_beside_the_config_and_type_checked() {
    let dir = tempfile::tempdir().unwrap();
    let s = store(&dir.path().join("c.json"), true);
    s.set_preferences(&obj(json!({"startWithWindows": false})))
        .unwrap();
    assert_eq!(
        s.preferences(),
        json!({"startWithWindows": false, "startRelayOnLaunch": true})
    );
    assert_eq!(
        s.set_preferences(&obj(json!({"startWithWindows": "no"})))
            .unwrap_err()["startWithWindows"],
        "startWithWindows must be a boolean"
    );
    assert_eq!(
        s.set_preferences(&obj(json!({"x": true}))).unwrap_err()["x"],
        "Unknown preference field: x"
    );
    s.apply_patch(&obj(complete())).unwrap();
    assert_eq!(
        s.preferences()["startWithWindows"],
        false,
        "a config save keeps preferences"
    );
}

#[test]
fn a_legacy_env_file_is_imported_through_the_same_validator() {
    let dir = tempfile::tempdir().unwrap();
    let env =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../dslrbooth-agent/.env.example");
    let path = dir.path().join("c.json");
    let s = ConfigStore::new(
        path.clone(),
        Box::new(FakeEncryptor { available: true }),
        Some(env.clone()),
    );
    assert_eq!(
        s.snapshot()["legacyEnvPath"],
        env.to_string_lossy().as_ref()
    );
    let (snapshot, mut fields) = s.import_legacy().unwrap();
    fields.sort();
    assert_eq!(
        fields,
        [
            "autoOpenDisplay",
            "dslrBoothApiPort",
            "dslrBoothPassword",
            "extensionServiceWsToken",
            "extensionServiceWsUrl",
            "logLevel",
            "triggerServerPort"
        ]
    );
    assert_eq!(
        snapshot["extensionServiceWsUrl"],
        "ws://203.0.113.10:3002/agent"
    );
    assert_eq!(snapshot["hasDslrBoothPassword"], true);
    assert!(!snapshot.to_string().contains("your-dslrbooth-password"));
    assert_eq!(s.build_config().unwrap().log_dir, "logs");

    let partial = dir.path().join("partial.env");
    fs::write(&partial, "DSLRBOOTH_PASSWORD=x\n").unwrap();
    let other = ConfigStore::new(
        dir.path().join("d.json"),
        Box::new(FakeEncryptor { available: true }),
        Some(partial),
    );
    assert!(other
        .import_legacy()
        .unwrap_err()
        .contains_key("extensionServiceWsUrl"));
    assert!(!dir.path().join("d.json").exists());
    let none = store(&dir.path().join("e.json"), true);
    assert_eq!(
        none.import_legacy().unwrap_err()["_"],
        "No legacy configuration file was found."
    );
}

// ---- Electron carry-over ----------------------------------------------------

fn electron_encrypt(key: &[u8; 32], plaintext: &str) -> String {
    use aes_gcm::aead::{Aead, KeyInit};
    let cipher = aes_gcm::Aes256Gcm::new(key.into());
    let nonce = [7u8; 12];
    let mut blob = b"v10".to_vec();
    blob.extend_from_slice(&nonce);
    blob.extend(
        cipher
            .encrypt((&nonce).into(), plaintext.as_bytes())
            .unwrap(),
    );
    B64.encode(blob)
}

#[test]
fn electron_safe_storage_ciphertext_decrypts_with_the_local_state_key() {
    let key = [42u8; 32];
    let ct = electron_encrypt(&key, "tok-é");
    assert_eq!(decrypt_electron_secret(&key, &ct).unwrap(), "tok-é");
    assert!(decrypt_electron_secret(&[1u8; 32], &ct).is_err());
    assert!(
        decrypt_electron_secret(&key, &B64.encode(b"v11xxxxxxxxxxxxxxxxxxxxxxxxxxxx")).is_err()
    );

    let mut prefixed = b"DPAPI".to_vec();
    prefixed.extend_from_slice(b"blob");
    let local_state = json!({"os_crypt": {"encrypted_key": B64.encode(&prefixed)}}).to_string();
    assert_eq!(local_state_dpapi_blob(&local_state).unwrap(), b"blob");
    assert!(local_state_dpapi_blob("{}").is_err());
}

#[test]
fn an_electron_config_is_carried_over_and_an_unreadable_secret_is_reported() {
    let dir = tempfile::tempdir().unwrap();
    let key = [9u8; 32];
    let electron = dir.path().join("config.json");
    fs::write(
        &electron,
        json!({
            "version": 1, "extensionServiceWsUrl": "wss://svc/agent", "dslrBoothApiPort": 1501,
            "triggerServerPort": 3005, "logLevel": "debug", "logDir": "logs", "autoOpenDisplay": false,
            "secrets": {
                "extensionServiceWsToken": {"value": electron_encrypt(&key, "tok-E"), "wrapped": true},
                "dslrBoothPassword": {"value": "corrupt", "wrapped": true}
            },
            "preferences": {"startWithWindows": false, "startRelayOnLaunch": true}
        })
        .to_string(),
    )
    .unwrap();
    let path = dir.path().join("config-rs.json");
    let s = store(&path, true);
    let unreadable = s
        .import_electron(&electron, &|ct| decrypt_electron_secret(&key, ct))
        .unwrap();
    assert_eq!(unreadable, ["dslrBoothPassword"]);
    let snap = s.snapshot();
    assert_eq!(snap["extensionServiceWsUrl"], "wss://svc/agent");
    assert_eq!(snap["triggerServerPort"], 3005);
    assert_eq!(snap["autoOpenDisplay"], false);
    assert_eq!(snap["hasExtensionServiceWsToken"], true);
    assert_eq!(snap["hasDslrBoothPassword"], false);
    assert_eq!(s.preferences()["startWithWindows"], false);
    assert!(!fs::read_to_string(&path).unwrap().contains("tok-E"));
    let token = s.build_config().unwrap_err();
    assert!(token.contains_key("dslrBoothPassword"));
    // The Electron file itself is left alone, so a rollback keeps working.
    assert!(fs::read_to_string(&electron).unwrap().contains("corrupt"));
}

// ---- desktop controller ---------------------------------------------------

struct Shell {
    desktop: Arc<Desktop>,
    pushed: Arc<Mutex<Vec<agent_core::agent::AgentStatus>>>,
    autostart: Arc<Mutex<Vec<bool>>>,
    levels: Arc<Mutex<Vec<String>>>,
    _dir: tempfile::TempDir,
}

async fn shell() -> Shell {
    let dir = tempfile::tempdir().unwrap();
    let pushed: Arc<Mutex<Vec<_>>> = Arc::default();
    let autostart: Arc<Mutex<Vec<bool>>> = Arc::default();
    let levels: Arc<Mutex<Vec<String>>> = Arc::default();
    let (p, a, l) = (pushed.clone(), autostart.clone(), levels.clone());
    let desktop = Desktop::new(
        store(&dir.path().join("c.json"), true),
        dir.path().join("logs"),
        Arc::new(move |s| p.lock().unwrap().push(s)),
        Arc::new(move |level: &str| l.lock().unwrap().push(level.to_string())),
        Box::new(move |on| a.lock().unwrap().push(on)),
    );
    Shell {
        desktop: Arc::new(desktop),
        pushed,
        autostart,
        levels,
        _dir: dir,
    }
}

async fn free_port() -> u16 {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    l.local_addr().unwrap().port()
}

async fn configured(s: &Shell) -> u16 {
    let port = free_port().await;
    let mut patch = complete();
    // Nothing listens there: the relay just keeps retrying the socket.
    patch["extensionServiceWsUrl"] = json!(format!("ws://127.0.0.1:{}/agent", free_port().await));
    patch["triggerServerPort"] = json!(port);
    assert_eq!(
        s.desktop.config_set(patch).await,
        json!({"ok": true, "restartRequired": false})
    );
    port
}

#[tokio::test]
async fn start_on_an_unusable_config_returns_field_errors_logs_them_and_builds_nothing() {
    let (logs, _g) = common::capture();
    let s = shell().await;
    let result = s.desktop.agent_start().await;
    assert_eq!(result["ok"], false);
    assert_eq!(
        result["errors"]["extensionServiceWsUrl"],
        "Missing required value: extensionServiceWsUrl"
    );
    assert!(!s.desktop.agent_status().await.running);
    assert_eq!(
        logs.count("Start refused: the stored configuration is not usable — extensionServiceWsUrl: Missing required value: extensionServiceWsUrl; extensionServiceWsToken: Missing required value: extensionServiceWsToken; dslrBoothPassword: Missing required value: dslrBoothPassword"),
        1
    );
}

#[tokio::test]
async fn start_binds_stop_releases_and_status_is_pushed() {
    let s = shell().await;
    let port = configured(&s).await;
    assert_eq!(s.desktop.agent_start().await, json!({"ok": true}));
    let status = s.desktop.agent_status().await;
    assert!(status.running && status.trigger_port == Some(port));
    assert!(s.pushed.lock().unwrap().iter().any(|st| st.running));
    assert_eq!(*s.levels.lock().unwrap(), vec!["info".to_string()]);
    assert_eq!(s.desktop.agent_stop().await, json!({"ok": true}));
    assert!(!s.desktop.agent_status().await.running);
    assert_eq!(
        s.pushed.lock().unwrap().last().unwrap(),
        &agent_core::agent::AgentStatus::idle()
    );
    std::net::TcpListener::bind(("127.0.0.1", port)).expect("released");
    assert_eq!(s.desktop.agent_start().await, json!({"ok": true}));
    s.desktop.agent_stop().await;
}

#[tokio::test]
async fn two_concurrent_starts_share_one_relay() {
    let s = shell().await;
    configured(&s).await;
    let (a, b) = tokio::join!(s.desktop.agent_start(), s.desktop.agent_start());
    assert_eq!((a, b), (json!({"ok": true}), json!({"ok": true})));
    assert!(s.desktop.agent_status().await.running);
    s.desktop.agent_stop().await;
}

#[tokio::test]
async fn an_occupied_trigger_port_is_a_readable_failure() {
    let (logs, _g) = common::capture();
    let s = shell().await;
    let port = configured(&s).await;
    let _held = std::net::TcpListener::bind(("127.0.0.1", port)).unwrap();
    let result = s.desktop.agent_start().await;
    assert_eq!(result["ok"], false);
    assert!(result["error"]
        .as_str()
        .unwrap()
        .contains(&port.to_string()));
    assert_eq!(logs.count("Start failed: "), 1);
    // A failed relay is released before the next attempt builds a new one.
    drop(_held);
    assert_eq!(s.desktop.agent_start().await, json!({"ok": true}));
    s.desktop.agent_stop().await;
}

#[tokio::test]
async fn config_set_while_running_applies_safe_fields_live_and_flags_bootstrap_ones() {
    let s = shell().await;
    configured(&s).await;
    s.desktop.agent_start().await;
    assert_eq!(
        s.desktop
            .config_set(json!({"logLevel": "debug", "autoOpenDisplay": false}))
            .await,
        json!({"ok": true, "restartRequired": false})
    );
    assert_eq!(s.levels.lock().unwrap().last().unwrap(), "debug");
    let live = s.desktop.live_snapshot().await.unwrap();
    assert!(!live.auto_open_display);
    assert_eq!(
        s.desktop
            .config_set(json!({"triggerServerPort": 4999, "dslrBoothApiPort": 1777}))
            .await,
        json!({"ok": true, "restartRequired": true})
    );
    assert_eq!(
        s.desktop.live_snapshot().await.unwrap().dslr_booth_api_port,
        1777
    );
    assert_eq!(s.desktop.config_get()["triggerServerPort"], 4999);
    assert_eq!(
        s.desktop.config_set(json!({"triggerServerPort": 0})).await["errors"]["triggerServerPort"],
        "triggerServerPort must be an integer between 1 and 65535"
    );
    s.desktop.agent_stop().await;
    assert_eq!(
        s.desktop
            .config_set(json!({"triggerServerPort": 5000}))
            .await,
        json!({"ok": true, "restartRequired": false})
    );
}

#[tokio::test]
async fn preferences_drive_the_login_item_and_auto_start() {
    let s = shell().await;
    assert!(
        !s.desktop.maybe_auto_start().await,
        "incomplete config never auto-starts"
    );
    configured(&s).await;
    s.desktop
        .preferences_set(json!({"startRelayOnLaunch": false}))
        .await;
    assert!(
        s.autostart.lock().unwrap().is_empty(),
        "only startWithWindows touches the login item"
    );
    assert!(!s.desktop.maybe_auto_start().await);
    s.desktop
        .preferences_set(json!({"startRelayOnLaunch": true, "startWithWindows": false}))
        .await;
    assert_eq!(*s.autostart.lock().unwrap(), vec![false]);
    assert!(s.desktop.maybe_auto_start().await);
    assert!(s.desktop.agent_status().await.running);
    s.desktop.agent_stop().await;
}

#[tokio::test]
async fn the_mask_list_is_the_two_stored_secrets() {
    let s = shell().await;
    configured(&s).await;
    assert_eq!(s.desktop.mask_secrets(), ["tok-PLAIN", "pw-PLAIN"]);
}

#[test]
fn a_save_replaces_the_config_atomically_and_leaves_no_temp_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config-rs.json");
    // A temp file left by an earlier interrupted save must not survive or be read.
    std::fs::write(dir.path().join("config-rs.json.tmp"), "{ torn").unwrap();
    let s = store(&path, true);
    s.apply_patch(complete().as_object().unwrap()).unwrap();
    assert!(!dir.path().join("config-rs.json.tmp").exists());
    let saved: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(saved["extensionServiceWsUrl"], "ws://svc.test/agent");
}
