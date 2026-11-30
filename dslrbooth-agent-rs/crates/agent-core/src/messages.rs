//! Service → Agent messages that do not touch the dslrBooth Local API:
//! `config`, `reload_config`, `announcement` (port of `src/agentMessages.ts`).

use serde_json::{json, Value};
use tracing::info;

use crate::commands::Port;
use crate::live_config::LiveConfig;

/// The only configuration message the Agent sends: a bare request, carrying
/// no snapshot and no credentials.
pub fn config_request() -> Value {
    json!({"type": "config_request"})
}

/// Returns `false` for anything it does not consume.
pub fn handle_service_message(msg: &Value, live: &LiveConfig, port: &impl Port) -> bool {
    match msg.get("type").and_then(Value::as_str) {
        Some("config") => {
            live.apply(msg.get("data").unwrap_or(&Value::Null));
            true
        }
        Some("reload_config") => {
            port.send(config_request());
            true
        }
        Some("announcement") => {
            let data = msg.get("data").unwrap_or(&Value::Null);
            let guest = data.get("guestName").and_then(Value::as_str);
            let number = |k: &str| data.get(k).filter(|v| v.is_number()).cloned();
            port.update_display(json!({
                "phase": "announcing",
                "guestName": guest.unwrap_or("Khách tiếp theo"),
                "endsAt": number("endsAt").unwrap_or(Value::Null),
                "queueLength": number("queueLength").unwrap_or(json!(0)),
                "upNext": data.get("upNext").filter(|v| v.is_array()).cloned().unwrap_or(json!([])),
            }));
            info!(
                "Next guest announcement received: {}",
                guest.unwrap_or("unknown")
            );
            if live.auto_open_display() {
                port.open_display();
            }
            true
        }
        _ => false,
    }
}
