//! Boot configuration and its single validator (port of `src/config.ts`).

use std::collections::HashMap;

use serde_json::{Map, Value};

/// Winston's npm levels: the only values `logLevel` may take (the server sends these names).
pub const LOG_LEVELS: [&str; 7] = ["error", "warn", "info", "http", "verbose", "debug", "silly"];

#[derive(Debug, Clone, PartialEq)]
pub struct Config {
    pub extension_service_ws_url: String,
    pub extension_service_ws_token: String,
    pub dslr_booth_api_port: u16,
    pub dslr_booth_password: String,
    pub trigger_server_port: u16,
    pub log_level: String,
    pub log_dir: String,
    pub auto_open_display: bool,
    pub ready_poll_ms: u64,
    pub ready_retry_total_ms: u64,
}

/// Already-typed, possibly-absent values. Integers are `i64` so an
/// out-of-range value reaches the validator instead of failing a conversion.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ConfigValues {
    pub extension_service_ws_url: Option<String>,
    pub extension_service_ws_token: Option<String>,
    pub dslr_booth_api_port: Option<i64>,
    pub dslr_booth_password: Option<String>,
    pub trigger_server_port: Option<i64>,
    pub log_level: Option<String>,
    pub log_dir: Option<String>,
    pub auto_open_display: Option<bool>,
    pub ready_poll_ms: Option<i64>,
    pub ready_retry_total_ms: Option<i64>,
}

/// Field name (camelCase, as on the wire and in the form) → message, in check order.
pub type FieldErrors = Map<String, Value>;

pub const DEFAULT_DSLRBOOTH_API_PORT: u16 = 1500;
pub const DEFAULT_TRIGGER_SERVER_PORT: u16 = 3001;

fn port(value: i64) -> Option<u16> {
    (1..=65535).contains(&value).then_some(value as u16)
}

fn non_empty(value: &Option<String>) -> Option<&str> {
    value.as_deref().filter(|s| !s.is_empty())
}

/// Returns the complete `Config` or every failing field; never a partial config.
pub fn parse_config_values(values: &ConfigValues) -> Result<Config, FieldErrors> {
    let mut errors = FieldErrors::new();
    let mut err = |field: &str, message: String| {
        errors.insert(field.to_string(), Value::String(message));
    };

    match non_empty(&values.extension_service_ws_url) {
        None => err(
            "extensionServiceWsUrl",
            "Missing required value: extensionServiceWsUrl".into(),
        ),
        Some(url) if !(url.starts_with("ws://") || url.starts_with("wss://")) => err(
            "extensionServiceWsUrl",
            "extensionServiceWsUrl must start with ws:// or wss://".into(),
        ),
        _ => {}
    }
    if non_empty(&values.extension_service_ws_token).is_none() {
        err(
            "extensionServiceWsToken",
            "Missing required value: extensionServiceWsToken".into(),
        );
    }
    if non_empty(&values.dslr_booth_password).is_none() {
        err(
            "dslrBoothPassword",
            "Missing required value: dslrBoothPassword".into(),
        );
    }

    let api_port = port(
        values
            .dslr_booth_api_port
            .unwrap_or(DEFAULT_DSLRBOOTH_API_PORT.into()),
    );
    if api_port.is_none() {
        err(
            "dslrBoothApiPort",
            "dslrBoothApiPort must be an integer between 1 and 65535".into(),
        );
    }
    let trigger_port = port(
        values
            .trigger_server_port
            .unwrap_or(DEFAULT_TRIGGER_SERVER_PORT.into()),
    );
    if trigger_port.is_none() {
        err(
            "triggerServerPort",
            "triggerServerPort must be an integer between 1 and 65535".into(),
        );
    }

    let log_level = values.log_level.clone().unwrap_or_else(|| "info".into());
    if !LOG_LEVELS.contains(&log_level.as_str()) {
        err(
            "logLevel",
            format!("logLevel must be one of {}", LOG_LEVELS.join(", ")),
        );
    }

    let ready_poll_ms = values.ready_poll_ms.unwrap_or(2_000);
    if ready_poll_ms < 1 {
        err(
            "readyPollMs",
            "readyPollMs must be a positive integer".into(),
        );
    }
    let ready_retry_total_ms = values.ready_retry_total_ms.unwrap_or(45_000);
    if ready_retry_total_ms < 1 {
        err(
            "readyRetryTotalMs",
            "readyRetryTotalMs must be a positive integer".into(),
        );
    }

    if !errors.is_empty() {
        return Err(errors);
    }
    Ok(Config {
        extension_service_ws_url: values.extension_service_ws_url.clone().unwrap_or_default(),
        extension_service_ws_token: values
            .extension_service_ws_token
            .clone()
            .unwrap_or_default(),
        dslr_booth_api_port: api_port.unwrap_or_default(),
        dslr_booth_password: values.dslr_booth_password.clone().unwrap_or_default(),
        trigger_server_port: trigger_port.unwrap_or_default(),
        log_level,
        log_dir: non_empty(&values.log_dir).unwrap_or("logs").to_string(),
        auto_open_display: values.auto_open_display.unwrap_or(true),
        ready_poll_ms: ready_poll_ms as u64,
        ready_retry_total_ms: ready_retry_total_ms as u64,
    })
}

/// JavaScript `parseInt(s, 10)`: leading integer, ignoring trailing junk.
/// NaN maps to 0, which every integer rule here refuses.
fn js_parse_int(s: &str) -> i64 {
    let t = s.trim_start();
    let (sign, digits) = match t.as_bytes().first() {
        Some(b'-') => (-1, &t[1..]),
        Some(b'+') => (1, &t[1..]),
        _ => (1, t),
    };
    let end = digits
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(digits.len());
    digits[..end].parse::<i64>().map(|n| sign * n).unwrap_or(0)
}

/// The `.env` variable mapping `loadConfig()` / `envImport.ts` use.
pub fn config_values_from_env(vars: &HashMap<String, String>) -> ConfigValues {
    let text = |k: &str| vars.get(k).filter(|v| !v.is_empty()).cloned();
    let int = |k: &str| {
        vars.get(k)
            .filter(|v| !v.is_empty())
            .map(|v| js_parse_int(v))
    };
    ConfigValues {
        extension_service_ws_url: text("EXTENSION_SERVICE_WS_URL"),
        extension_service_ws_token: text("EXTENSION_SERVICE_WS_TOKEN"),
        dslr_booth_api_port: int("DSLRBOOTH_API_PORT"),
        dslr_booth_password: text("DSLRBOOTH_PASSWORD"),
        trigger_server_port: int("TRIGGER_SERVER_PORT"),
        log_level: text("LOG_LEVEL"),
        log_dir: text("LOG_DIR"),
        auto_open_display: vars
            .get("AUTO_OPEN_DISPLAY")
            .map(|v| !["false", "0", "no"].contains(&v.to_lowercase().as_str())),
        ready_poll_ms: int("READY_POLL_MS"),
        ready_retry_total_ms: int("READY_RETRY_TOTAL_MS"),
    }
}
