//! The `command` branch: the only place the Agent calls the dslrBooth Local API
//! (port of `src/commands.ts`).
//!
//! The NAK strings below are read by `QueueService.onAgentAck` on the server;
//! keep them byte-identical (pinned by tests/contract.rs).

use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Map, Value};
use tokio::time::Instant;
use tracing::{error, info, warn};

use crate::dslrbooth::ApiResult;

pub const NAK_BUSY: &str = "busy: a start_session is already in progress";
pub const NAK_LOCAL_SESSION: &str = "a local session started while waiting for the start screen";
pub const NAK_INACTIVE: &str = "agent stopped or disconnected while waiting for the start screen";
/// dslrBooth's own "not ready" answer, matched case-insensitively.
pub const NOT_READY_MARKER: &str = "not on the start screen";

/// What the relay core needs from its surroundings. The Agent implements it;
/// tests implement a fake.
pub trait Port: Send + Sync + 'static {
    fn start_session(&self, mode: &str) -> impl Future<Output = ApiResult> + Send;
    fn close_display(&self) -> impl Future<Output = ()> + Send;
    fn send(&self, msg: Value);
    /// Merges `patch` (a JSON object) into the display state.
    fn update_display(&self, patch: Value);
    fn open_display(&self);
    fn set_active_job_id(&self, job_id: Option<Value>);
    /// Count of local `session_start` triggers; compared for equality only.
    fn local_session_generation(&self) -> u64;
    /// Changes on every stop and socket status change.
    fn connection_generation(&self) -> u64;
}

pub type BoxFuture = Pin<Box<dyn Future<Output = ()> + Send>>;

pub struct CommandHandler<P: Port> {
    port: Arc<P>,
    in_flight: Arc<AtomicBool>,
    ready_poll: Duration,
    ready_retry_total: Duration,
}

/// Releases the in-flight guard however the command ends (even if dropped).
struct InFlight(Arc<AtomicBool>);
impl Drop for InFlight {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

pub fn ack(job_id: &Option<Value>, ok: bool, error_message: &str) -> Value {
    let mut m = Map::new();
    m.insert("type".into(), json!("ack"));
    if let Some(id) = job_id {
        m.insert("jobId".into(), id.clone());
    }
    m.insert("ok".into(), json!(ok));
    m.insert("errorMessage".into(), json!(error_message));
    Value::Object(m)
}

/// `${value}` in JavaScript for a field that may be absent.
fn js_text(value: Option<&Value>) -> String {
    match value {
        None => "undefined".into(),
        Some(Value::String(s)) => s.clone(),
        Some(other) => other.to_string(),
    }
}

impl<P: Port> CommandHandler<P> {
    pub fn port(&self) -> &Arc<P> {
        &self.port
    }

    pub fn new(port: Arc<P>, ready_poll: Duration, ready_retry_total: Duration) -> Self {
        Self {
            port,
            in_flight: Arc::new(AtomicBool::new(false)),
            ready_poll,
            ready_retry_total,
        }
    }

    /// `None` when `msg` is not a command. Otherwise the synchronous part
    /// (validation, in-flight guard, generation snapshots) has already run when
    /// this returns, so it happens in message order; the future does the rest.
    pub fn handle(&self, msg: &Value) -> Option<BoxFuture> {
        if msg.get("type").and_then(Value::as_str) != Some("command") {
            return None;
        }
        let port = self.port.clone();
        let job_id = msg.get("jobId").cloned();
        let action = msg.get("action");
        let mode = msg
            .get("mode")
            .and_then(Value::as_str)
            .filter(|m| !m.is_empty())
            .unwrap_or("print")
            .to_string();

        if action.and_then(Value::as_str) != Some("start_session") {
            let action = js_text(action);
            warn!("Unknown command action: {action}");
            port.send(ack(&job_id, false, &format!("Unknown action: {action}")));
            return Some(Box::pin(async {}));
        }

        let shown = match &job_id {
            Some(Value::String(s)) if !s.is_empty() => s.clone(),
            None | Some(Value::Null) | Some(Value::String(_)) => "unknown".into(),
            Some(other) => other.to_string(),
        };
        info!("Command received: start_session (mode={mode}, jobId={shown})");

        if self.in_flight.swap(true, Ordering::SeqCst) {
            warn!("{NAK_BUSY}");
            port.send(ack(&job_id, false, NAK_BUSY));
            return Some(Box::pin(async {}));
        }
        let guard = InFlight(self.in_flight.clone());
        // Snapshot BEFORE the first await: a session_start that lands while
        // the display window is closing must still cancel this command.
        let connection_at_entry = port.connection_generation();
        let local_at_entry = port.local_session_generation();
        let (poll, total) = (self.ready_poll, self.ready_retry_total);

        Some(Box::pin(async move {
            let _guard = guard;
            let local_started = || port.local_session_generation() != local_at_entry;
            let connection_changed = || port.connection_generation() != connection_at_entry;
            let abort = |message: &str| {
                port.set_active_job_id(None);
                warn!("{message}");
                port.send(ack(&job_id, false, message));
            };

            port.close_display().await;
            // Stamp BEFORE the call that can make dslrBooth fire session_start.
            port.set_active_job_id(job_id.clone());
            let arrived_at = Instant::now();
            if local_started() {
                return abort(NAK_LOCAL_SESSION);
            }
            if connection_changed() {
                return abort(NAK_INACTIVE);
            }
            let mut result = port.start_session(&mode).await;

            while !result.is_successful
                && result
                    .error_message
                    .to_lowercase()
                    .contains(NOT_READY_MARKER)
            {
                if local_started() {
                    return abort(NAK_LOCAL_SESSION);
                }
                if arrived_at.elapsed() + poll > total {
                    break;
                }
                tokio::time::sleep(poll).await;
                if local_started() {
                    return abort(NAK_LOCAL_SESSION);
                }
                if connection_changed() {
                    return abort(NAK_INACTIVE);
                }
                result = port.start_session(&mode).await;
            }

            if result.is_successful {
                port.update_display(json!({"phase": "busy", "endsAt": null}));
                info!("dslrBooth API success: {}", result.raw_response);
                port.send(ack(&job_id, true, ""));
            } else {
                // A failed start never opened a session for this job; a stale
                // id would misattribute the next trigger.
                port.set_active_job_id(None);
                error!("dslrBooth API failed: {}", result.error_message);
                port.send(ack(&job_id, false, &result.error_message));
            }
        }))
    }
}
