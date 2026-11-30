//! Ported from dslrbooth-agent/test/config-values.test.ts and the LiveConfig
//! half of config-reload.test.ts.

mod common;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use agent_core::config::{config_values_from_env, parse_config_values, ConfigValues, LOG_LEVELS};
use agent_core::live_config::{
    LiveConfig, LiveHooks, READ_ONLY_AGENT_CONFIG_FIELDS, SAFE_AGENT_CONFIG_FIELDS,
};
use serde_json::json;

fn required() -> ConfigValues {
    ConfigValues {
        extension_service_ws_url: Some("ws://example.test/agent".into()),
        extension_service_ws_token: Some("tok".into()),
        dslr_booth_password: Some("pw".into()),
        ..Default::default()
    }
}

#[test]
fn reports_one_field_error_per_required_field_when_all_three_are_missing() {
    let errors = parse_config_values(&ConfigValues::default()).unwrap_err();
    assert_eq!(
        errors.get("extensionServiceWsUrl").unwrap(),
        "Missing required value: extensionServiceWsUrl"
    );
    assert_eq!(
        errors.get("extensionServiceWsToken").unwrap(),
        "Missing required value: extensionServiceWsToken"
    );
    assert_eq!(
        errors.get("dslrBoothPassword").unwrap(),
        "Missing required value: dslrBoothPassword"
    );
    assert_eq!(errors.len(), 3);
}

#[test]
fn reports_an_empty_string_the_same_as_a_missing_value() {
    let values = ConfigValues {
        extension_service_ws_url: Some(String::new()),
        extension_service_ws_token: Some(String::new()),
        dslr_booth_password: Some(String::new()),
        ..Default::default()
    };
    assert_eq!(parse_config_values(&values).unwrap_err().len(), 3);
}

#[test]
fn refuses_a_service_url_that_is_not_ws_or_wss() {
    let values = ConfigValues {
        extension_service_ws_url: Some("http://example.test".into()),
        ..required()
    };
    assert_eq!(
        parse_config_values(&values)
            .unwrap_err()
            .get("extensionServiceWsUrl")
            .unwrap(),
        "extensionServiceWsUrl must start with ws:// or wss://"
    );
    for url in ["ws://a", "wss://a"] {
        let ok = ConfigValues {
            extension_service_ws_url: Some(url.into()),
            ..required()
        };
        assert!(parse_config_values(&ok).is_ok());
    }
}

#[test]
fn refuses_a_log_level_outside_log_levels_and_accepts_every_member() {
    let bad = ConfigValues {
        log_level: Some("trace".into()),
        ..required()
    };
    assert_eq!(
        parse_config_values(&bad)
            .unwrap_err()
            .get("logLevel")
            .unwrap(),
        "logLevel must be one of error, warn, info, http, verbose, debug, silly"
    );
    for level in LOG_LEVELS {
        let ok = ConfigValues {
            log_level: Some(level.to_string()),
            ..required()
        };
        assert_eq!(parse_config_values(&ok).unwrap().log_level, level);
    }
}

#[test]
fn refuses_out_of_range_ports_and_non_positive_timings() {
    let values = ConfigValues {
        dslr_booth_api_port: Some(0),
        trigger_server_port: Some(65536),
        ready_poll_ms: Some(0),
        ready_retry_total_ms: Some(-1),
        ..required()
    };
    let errors = parse_config_values(&values).unwrap_err();
    assert_eq!(
        errors.get("dslrBoothApiPort").unwrap(),
        "dslrBoothApiPort must be an integer between 1 and 65535"
    );
    assert_eq!(
        errors.get("triggerServerPort").unwrap(),
        "triggerServerPort must be an integer between 1 and 65535"
    );
    assert_eq!(
        errors.get("readyPollMs").unwrap(),
        "readyPollMs must be a positive integer"
    );
    assert_eq!(
        errors.get("readyRetryTotalMs").unwrap(),
        "readyRetryTotalMs must be a positive integer"
    );
}

#[test]
fn applies_the_shipped_defaults_for_absent_optional_fields() {
    let config = parse_config_values(&required()).unwrap();
    assert_eq!(config.dslr_booth_api_port, 1500);
    assert_eq!(config.trigger_server_port, 3001);
    assert_eq!(config.log_level, "info");
    assert_eq!(config.log_dir, "logs");
    assert!(config.auto_open_display);
    assert_eq!(config.ready_poll_ms, 2_000);
    assert_eq!(config.ready_retry_total_ms, 45_000);
}

#[test]
fn maps_every_env_variable_like_load_config() {
    let env: HashMap<String, String> = [
        ("EXTENSION_SERVICE_WS_URL", "wss://svc/agent"),
        ("EXTENSION_SERVICE_WS_TOKEN", "t"),
        ("DSLRBOOTH_API_PORT", "1600"),
        ("DSLRBOOTH_PASSWORD", "p"),
        ("TRIGGER_SERVER_PORT", "3002"),
        ("LOG_LEVEL", "debug"),
        ("LOG_DIR", "x"),
        ("AUTO_OPEN_DISPLAY", "No"),
        ("READY_POLL_MS", "100"),
        ("READY_RETRY_TOTAL_MS", "900"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.to_string()))
    .collect();
    let config = parse_config_values(&config_values_from_env(&env)).unwrap();
    assert_eq!(config.extension_service_ws_url, "wss://svc/agent");
    assert_eq!(config.dslr_booth_api_port, 1600);
    assert_eq!(config.trigger_server_port, 3002);
    assert_eq!(config.log_level, "debug");
    assert_eq!(config.log_dir, "x");
    assert!(!config.auto_open_display);
    assert_eq!(config.ready_poll_ms, 100);
    assert_eq!(config.ready_retry_total_ms, 900);
}

#[test]
fn env_port_that_is_not_a_number_is_a_field_error() {
    let mut env: HashMap<String, String> = HashMap::new();
    env.insert("EXTENSION_SERVICE_WS_URL".into(), "ws://a".into());
    env.insert("EXTENSION_SERVICE_WS_TOKEN".into(), "t".into());
    env.insert("DSLRBOOTH_PASSWORD".into(), "p".into());
    env.insert("DSLRBOOTH_API_PORT".into(), "abc".into());
    assert!(parse_config_values(&config_values_from_env(&env))
        .unwrap_err()
        .contains_key("dslrBoothApiPort"));
}

// ---- LiveConfig ------------------------------------------------------------

type Recorded<T> = Arc<Mutex<Vec<T>>>;

fn live_with_hooks() -> (LiveConfig, Recorded<(u16, String)>, Recorded<String>) {
    let creds = Arc::new(Mutex::new(Vec::new()));
    let levels = Arc::new(Mutex::new(Vec::new()));
    let (c, l) = (creds.clone(), levels.clone());
    let config = parse_config_values(&required()).unwrap();
    let live = LiveConfig::new(
        &config,
        LiveHooks {
            on_credentials_change: Some(Box::new(move |port, pw| {
                c.lock().unwrap().push((port, pw.to_string()))
            })),
            on_log_level: Some(Box::new(move |level| {
                l.lock().unwrap().push(level.to_string())
            })),
        },
    );
    (live, creds, levels)
}

#[test]
fn snapshot_reports_the_boot_values_before_anything_is_applied() {
    let (live, _, _) = live_with_hooks();
    let snap = live.snapshot();
    assert_eq!(snap.log_level, "info");
    assert!(snap.auto_open_display);
    assert_eq!(snap.dslr_booth_api_port, 1500);
    assert_eq!(snap.dslr_booth_password, "pw");
}

#[test]
fn names_its_four_safe_and_four_read_only_fields_without_overlap() {
    assert_eq!(
        SAFE_AGENT_CONFIG_FIELDS,
        [
            "logLevel",
            "autoOpenDisplay",
            "dslrBoothApiPort",
            "dslrBoothPassword"
        ]
    );
    assert_eq!(
        READ_ONLY_AGENT_CONFIG_FIELDS,
        [
            "extensionServiceWsUrl",
            "extensionServiceWsToken",
            "triggerServerPort",
            "logDir"
        ]
    );
    assert!(SAFE_AGENT_CONFIG_FIELDS
        .iter()
        .all(|f| !READ_ONLY_AGENT_CONFIG_FIELDS.contains(f)));
}

#[test]
fn applies_port_and_password_together_through_one_credentials_hook_call() {
    let (live, creds, _) = live_with_hooks();
    let applied = live.apply(&json!({"dslrBoothApiPort": 1700, "dslrBoothPassword": "new"}));
    assert_eq!(applied, vec!["dslrBoothApiPort", "dslrBoothPassword"]);
    assert_eq!(*creds.lock().unwrap(), vec![(1700, "new".to_string())]);
    assert_eq!(live.dslr_booth_api_port(), 1700);
}

#[test]
fn refuses_an_empty_password_and_never_logs_the_password() {
    let (logs, _g) = common::capture();
    let (live, creds, _) = live_with_hooks();
    live.apply(&json!({"dslrBoothPassword": ""}));
    assert_eq!(live.dslr_booth_password(), "pw");
    assert!(creds.lock().unwrap().is_empty());
    assert_eq!(
        logs.count("Ignored config field \"dslrBoothPassword\": expected a non-empty string"),
        1
    );
    live.apply(&json!({"dslrBoothPassword": "s3cr3t-value"}));
    assert!(!logs.text().contains("s3cr3t-value"));
}

#[test]
fn ignores_each_read_only_field_and_warns_once_naming_it() {
    for key in READ_ONLY_AGENT_CONFIG_FIELDS {
        let (logs, _g) = common::capture();
        let (live, _, _) = live_with_hooks();
        let applied = live.apply(&json!({ key: "x", "logLevel": "warn" }));
        assert_eq!(applied, vec!["logLevel"]);
        assert_eq!(
            logs.count(&format!(
                "Ignored config field \"{key}\" from Extension Service: it is read-only and must be edited on the booth machine"
            )),
            1
        );
    }
}

#[test]
fn warns_and_drops_an_unrecognised_key() {
    let (logs, _g) = common::capture();
    let (live, _, _) = live_with_hooks();
    assert!(live.apply(&json!({"surprise": 1})).is_empty());
    assert_eq!(
        logs.count("Ignored config field \"surprise\" from Extension Service: it is not a known configuration field"),
        1
    );
}

#[test]
fn a_new_log_level_reaches_the_level_hook_and_is_logged() {
    let (logs, _g) = common::capture();
    let (live, _, levels) = live_with_hooks();
    live.apply(&json!({"logLevel": "debug"}));
    assert_eq!(*levels.lock().unwrap(), vec!["debug".to_string()]);
    assert_eq!(
        logs.count("Log level set to \"debug\" by Extension Service"),
        1
    );
    live.apply(&json!({"logLevel": "debug"}));
    assert_eq!(
        levels.lock().unwrap().len(),
        1,
        "unchanged level does not re-fire the hook"
    );
    live.apply(&json!({"logLevel": "loud"}));
    assert_eq!(live.log_level(), "debug");
}

#[test]
fn auto_open_display_must_be_a_boolean() {
    let (live, _, _) = live_with_hooks();
    live.apply(&json!({"autoOpenDisplay": "false"}));
    assert!(live.auto_open_display());
    live.apply(&json!({"autoOpenDisplay": false}));
    assert!(!live.auto_open_display());
}

#[test]
fn forwarded_event_types_fail_open_and_keep_a_good_list() {
    let (logs, _g) = common::capture();
    let (live, _, _) = live_with_hooks();
    assert!(live.forwarded_event_types().is_none());
    live.apply(&json!({"forwardedEventTypes": []}));
    assert!(live.forwarded_event_types().is_none());
    let applied = live.apply(&json!({"forwardedEventTypes": ["session_start", "file_upload"]}));
    assert!(
        applied.is_empty(),
        "derived fields never join the applied list"
    );
    live.apply(&json!({"forwardedEventTypes": [1]}));
    let set = live.forwarded_event_types().unwrap();
    assert!(set.contains("session_start") && set.contains("file_upload") && set.len() == 2);
    assert_eq!(
        logs.count("Ignored config field \"forwardedEventTypes\": expected a non-empty array of strings; forwarding every event type"),
        2
    );
    assert_eq!(
        logs.count(
            "Applied forwardedEventTypes from Extension Service: session_start, file_upload"
        ),
        1
    );
}

#[test]
fn logs_the_applied_field_names() {
    let (logs, _g) = common::capture();
    let (live, _, _) = live_with_hooks();
    live.apply(&json!({"autoOpenDisplay": false, "dslrBoothApiPort": 1501}));
    assert_eq!(
        logs.count(
            "Applied Agent configuration from Extension Service: autoOpenDisplay, dslrBoothApiPort"
        ),
        1
    );
}
