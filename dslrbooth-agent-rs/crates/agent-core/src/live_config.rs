//! The four remotely-tunable values (port of `src/liveConfig.ts`).
//!
//! Consumers read through this holder at call time; nothing is captured at
//! construction. Nothing here writes a file or the environment: the server is
//! the single source of truth.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::Value;
use tracing::{info, warn};

use crate::config::{Config, LOG_LEVELS};

/// Must equal `SAFE_AGENT_CONFIG_FIELDS` in mirror-request (pinned by tests/contract.rs).
pub const SAFE_AGENT_CONFIG_FIELDS: [&str; 4] = [
    "logLevel",
    "autoOpenDisplay",
    "dslrBoothApiPort",
    "dslrBoothPassword",
];
/// Never accepted from the wire.
pub const READ_ONLY_AGENT_CONFIG_FIELDS: [&str; 4] = [
    "extensionServiceWsUrl",
    "extensionServiceWsToken",
    "triggerServerPort",
    "logDir",
];
/// Derived and pushed by the server, never operator-editable.
pub const SERVER_DERIVED_AGENT_CONFIG_FIELDS: [&str; 1] = ["forwardedEventTypes"];

pub fn is_safe_agent_config_field(key: &str) -> bool {
    SAFE_AGENT_CONFIG_FIELDS.contains(&key)
}

#[derive(Debug, Clone, PartialEq)]
pub struct SafeAgentConfig {
    pub log_level: String,
    pub auto_open_display: bool,
    pub dslr_booth_api_port: u16,
    pub dslr_booth_password: String,
}

type CredentialsHook = Box<dyn Fn(u16, &str) + Send + Sync>;
type LevelHook = Box<dyn Fn(&str) + Send + Sync>;

#[derive(Default)]
pub struct LiveHooks {
    /// Called only when the port or the password actually changed.
    pub on_credentials_change: Option<CredentialsHook>,
    /// Called only when the log level actually changed.
    pub on_log_level: Option<LevelHook>,
}

struct State {
    values: SafeAgentConfig,
    /// `None` = no list received yet = forward everything. Never reset to `None`.
    forwarded: Option<HashSet<String>>,
}

pub struct LiveConfig {
    state: Mutex<State>,
    hooks: LiveHooks,
}

impl LiveConfig {
    pub fn new(boot: &Config, hooks: LiveHooks) -> Self {
        Self {
            state: Mutex::new(State {
                values: SafeAgentConfig {
                    log_level: boot.log_level.clone(),
                    auto_open_display: boot.auto_open_display,
                    dslr_booth_api_port: boot.dslr_booth_api_port,
                    dslr_booth_password: boot.dslr_booth_password.clone(),
                },
                forwarded: None,
            }),
            hooks,
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn log_level(&self) -> String {
        self.lock().values.log_level.clone()
    }
    pub fn auto_open_display(&self) -> bool {
        self.lock().values.auto_open_display
    }
    pub fn dslr_booth_api_port(&self) -> u16 {
        self.lock().values.dslr_booth_api_port
    }
    pub fn dslr_booth_password(&self) -> String {
        self.lock().values.dslr_booth_password.clone()
    }
    pub fn forwarded_event_types(&self) -> Option<HashSet<String>> {
        self.lock().forwarded.clone()
    }
    pub fn snapshot(&self) -> SafeAgentConfig {
        self.lock().values.clone()
    }

    /// Applies an inbound payload key by key; returns the safe keys applied.
    /// Unknown, read-only and mistyped values are warned about (key only,
    /// never the value) and dropped.
    pub fn apply(&self, partial: &Value) -> Vec<&'static str> {
        let mut applied = Vec::new();
        let Some(map) = partial.as_object() else {
            return applied;
        };
        let (before, after) = {
            let mut state = self.lock();
            let before = state.values.clone();
            for (key, value) in map {
                if key == SERVER_DERIVED_AGENT_CONFIG_FIELDS[0] {
                    assign_forwarded(&mut state, value);
                    continue;
                }
                let Some(field) = SAFE_AGENT_CONFIG_FIELDS.iter().find(|f| **f == key) else {
                    let why = if READ_ONLY_AGENT_CONFIG_FIELDS.contains(&key.as_str()) {
                        "it is read-only and must be edited on the booth machine"
                    } else {
                        "it is not a known configuration field"
                    };
                    warn!("Ignored config field \"{key}\" from Extension Service: {why}");
                    continue;
                };
                if assign(&mut state.values, field, value) {
                    applied.push(*field);
                }
            }
            (before, state.values.clone())
        };

        if before.log_level != after.log_level {
            if let Some(hook) = &self.hooks.on_log_level {
                hook(&after.log_level);
            }
            info!(
                "Log level set to \"{}\" by Extension Service",
                after.log_level
            );
        }
        if before.dslr_booth_api_port != after.dslr_booth_api_port
            || before.dslr_booth_password != after.dslr_booth_password
        {
            if let Some(hook) = &self.hooks.on_credentials_change {
                hook(after.dslr_booth_api_port, &after.dslr_booth_password);
            }
        }
        if !applied.is_empty() {
            info!(
                "Applied Agent configuration from Extension Service: {}",
                applied.join(", ")
            );
        }
        applied
    }
}

fn assign(values: &mut SafeAgentConfig, key: &str, value: &Value) -> bool {
    match key {
        "logLevel" => match value.as_str().filter(|v| LOG_LEVELS.contains(v)) {
            Some(level) => {
                values.log_level = level.to_string();
                true
            }
            None => {
                warn!(
                    "Ignored config field \"logLevel\": not one of {}",
                    LOG_LEVELS.join(", ")
                );
                false
            }
        },
        "autoOpenDisplay" => match value.as_bool() {
            Some(b) => {
                values.auto_open_display = b;
                true
            }
            None => {
                warn!("Ignored config field \"autoOpenDisplay\": expected a boolean");
                false
            }
        },
        "dslrBoothApiPort" => match value.as_u64().filter(|p| (1..=65535).contains(p)) {
            // JSON 1500.0 is an integer in JavaScript; accept it the same way.
            Some(p) => {
                values.dslr_booth_api_port = p as u16;
                true
            }
            None => match value
                .as_f64()
                .filter(|f| f.fract() == 0.0 && (1.0..=65535.0).contains(f))
            {
                Some(f) => {
                    values.dslr_booth_api_port = f as u16;
                    true
                }
                None => {
                    warn!("Ignored config field \"dslrBoothApiPort\": expected a port between 1 and 65535");
                    false
                }
            },
        },
        "dslrBoothPassword" => match value.as_str().filter(|s| !s.is_empty()) {
            Some(pw) => {
                values.dslr_booth_password = pw.to_string();
                true
            }
            None => {
                warn!("Ignored config field \"dslrBoothPassword\": expected a non-empty string");
                false
            }
        },
        _ => false,
    }
}

/// FAIL OPEN: only a non-empty array of strings replaces the list.
fn assign_forwarded(state: &mut State, value: &Value) {
    let list: Option<Vec<String>> = value
        .as_array()
        .filter(|a| !a.is_empty())
        .and_then(|a| a.iter().map(|v| v.as_str().map(str::to_owned)).collect());
    match list {
        Some(list) => {
            info!(
                "Applied forwardedEventTypes from Extension Service: {}",
                dedup(&list).join(", ")
            );
            state.forwarded = Some(list.into_iter().collect());
        }
        None => warn!("Ignored config field \"forwardedEventTypes\": expected a non-empty array of strings; forwarding every event type"),
    }
}

/// `[...new Set(list)]`: first occurrence order.
fn dedup(list: &[String]) -> Vec<&str> {
    let mut seen = HashSet::new();
    list.iter()
        .map(String::as_str)
        .filter(|s| seen.insert(*s))
        .collect()
}
