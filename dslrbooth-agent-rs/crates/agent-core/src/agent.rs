//! The relay's lifecycle (port of `src/agent.ts`).
//!
//! `Agent::new` binds nothing and dials nothing; the trigger port and the
//! socket exist only between `start()` and `stop()`, both idempotent.

use std::future::Future;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Map, Value};
use tokio::sync::watch;
use tokio::task::JoinHandle;
use tracing::{debug, error, info};

use crate::commands::{CommandHandler, Port};
use crate::config::Config;
use crate::display::{close_display_window, open_display_window};
use crate::dslrbooth::{ApiResult, DslrBoothClient};
use crate::live_config::{LiveConfig, LiveHooks};
use crate::messages::{config_request, handle_service_message};
use crate::outbox::EventOutbox;
use crate::reachability::probe_tcp;
use crate::trigger::TriggerServer;
use crate::ws::{WsConfig, WsConnection, WsEvent};

/// What a window can draw. Built field by field: never carries the WS token
/// or the dslrBooth password.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStatus {
    pub running: bool,
    /// "connected" | "disconnected"
    pub socket_state: &'static str,
    pub trigger_port: Option<u16>,
    /// "unknown" | "reachable" | "unreachable"
    pub dslr_booth_reachable: &'static str,
    pub last_event_at: Option<i64>,
    pub started_at: Option<i64>,
    pub last_error: Option<String>,
}

impl AgentStatus {
    pub fn idle() -> Self {
        Self {
            running: false,
            socket_state: "disconnected",
            trigger_port: None,
            dslr_booth_reachable: "unknown",
            last_event_at: None,
            started_at: None,
            last_error: None,
        }
    }
}

pub type LevelSetter = Box<dyn Fn(&str) + Send + Sync>;

pub struct AgentOptions {
    pub reachability_interval: Duration,
    /// How often unacked events are re-sent while connected (the server
    /// dedupes by event_id).
    pub replay_interval: Duration,
    /// Applies a server-pushed log level to the process logger.
    pub on_log_level: Option<LevelSetter>,
}

impl Default for AgentOptions {
    fn default() -> Self {
        Self {
            reachability_interval: Duration::from_secs(10),
            replay_interval: Duration::from_secs(60),
            on_log_level: None,
        }
    }
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

struct State {
    running: bool,
    socket_connected: bool,
    reachable: &'static str,
    last_event_at: Option<i64>,
    started_at: Option<i64>,
    last_error: Option<String>,
}

struct Inner {
    config: Config,
    live: LiveConfig,
    dslrbooth: Arc<DslrBoothClient>,
    outbox: Mutex<EventOutbox>,
    ws: WsConnection,
    commands: CommandHandler<Relay>,
    trigger: Mutex<Option<TriggerServer>>,
    active_job_id: Mutex<Option<Value>>,
    state: Mutex<State>,
    connection_generation: AtomicU64,
    local_session_generation: AtomicU64,
    reachability_interval: Duration,
    reachability_task: Mutex<Option<JoinHandle<()>>>,
    replay_interval: Duration,
    replay_task: Mutex<Option<JoinHandle<()>>>,
    self_ref: Weak<Inner>,
    status_tx: watch::Sender<AgentStatus>,
    lifecycle: tokio::sync::Mutex<()>,
}

/// The `Port` the command handler talks through. Weak, so the handler held
/// inside `Inner` does not keep `Inner` alive.
struct Relay(Weak<Inner>);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Port for Relay {
    fn start_session(&self, mode: &str) -> impl Future<Output = ApiResult> + Send {
        let client = self.0.upgrade().map(|i| i.dslrbooth.clone());
        let mode = mode.to_string();
        async move {
            match client {
                Some(c) => c.start_session(&mode).await,
                None => ApiResult {
                    is_successful: false,
                    error_message: "agent stopped".into(),
                    raw_response: String::new(),
                },
            }
        }
    }
    fn close_display(&self) -> impl Future<Output = ()> + Send {
        close_display_window()
    }
    fn send(&self, msg: Value) {
        if let Some(i) = self.0.upgrade() {
            i.ws.send(&msg);
        }
    }
    fn update_display(&self, patch: Value) {
        if let Some(i) = self.0.upgrade() {
            i.update_display(patch);
        }
    }
    fn open_display(&self) {
        if let Some(i) = self.0.upgrade() {
            open_display_window(i.config.trigger_server_port);
        }
    }
    fn set_active_job_id(&self, job_id: Option<Value>) {
        if let Some(i) = self.0.upgrade() {
            *lock(&i.active_job_id) = job_id;
        }
    }
    fn local_session_generation(&self) -> u64 {
        self.0
            .upgrade()
            .map_or(0, |i| i.local_session_generation.load(Ordering::SeqCst))
    }
    fn connection_generation(&self) -> u64 {
        // A dropped Agent is a changed connection.
        self.0
            .upgrade()
            .map_or(u64::MAX, |i| i.connection_generation.load(Ordering::SeqCst))
    }
}

impl Inner {
    fn status(&self) -> AgentStatus {
        let s = lock(&self.state);
        AgentStatus {
            running: s.running,
            socket_state: if s.socket_connected {
                "connected"
            } else {
                "disconnected"
            },
            trigger_port: s.running.then_some(self.config.trigger_server_port),
            dslr_booth_reachable: s.reachable,
            last_event_at: s.last_event_at,
            started_at: s.started_at,
            last_error: s.last_error.clone(),
        }
    }

    fn notify(&self) {
        self.status_tx.send_replace(self.status());
    }

    fn update_display(&self, patch: Value) {
        if let Some(server) = lock(&self.trigger).as_ref() {
            server.update_display(patch);
        }
    }

    fn on_ws_event(&self, event: WsEvent) {
        match event {
            WsEvent::Connected | WsEvent::Disconnected => {
                let connected = matches!(event, WsEvent::Connected);
                info!(
                    "WebSocket status: {}",
                    if connected {
                        "connected"
                    } else {
                        "disconnected"
                    }
                );
                lock(&self.state).socket_connected = connected;
                self.connection_generation.fetch_add(1, Ordering::SeqCst);
                self.notify();
                self.stop_replay();
                if connected {
                    self.ws.send(&config_request());
                    self.replay_pending();
                    let weak = self.self_ref.clone();
                    let interval = self.replay_interval;
                    *lock(&self.replay_task) = Some(tokio::spawn(async move {
                        loop {
                            tokio::time::sleep(interval).await;
                            match weak.upgrade() {
                                Some(inner) => inner.replay_pending(),
                                None => return,
                            }
                        }
                    }));
                }
            }
            WsEvent::Message(msg) => {
                if msg["type"] == "event_ack" {
                    if let Some(id) = msg["event_id"].as_str() {
                        lock(&self.outbox).mark_acked(id);
                        return;
                    }
                }
                if handle_service_message(&msg, &self.live, self.commands.port().as_ref()) {
                    return;
                }
                if let Some(work) = self.commands.handle(&msg) {
                    tokio::spawn(work);
                }
            }
        }
    }

    fn replay_pending(&self) {
        let pending = lock(&self.outbox).pending();
        for event in pending {
            self.ws.send(&event);
        }
    }

    fn stop_replay(&self) {
        if let Some(task) = lock(&self.replay_task).take() {
            task.abort();
        }
    }

    fn on_trigger(&self, event_type: String, params: Map<String, Value>) {
        lock(&self.state).last_event_at = Some(now_ms());
        // Bookkeeping BEFORE the forwarded-types filter: a filtered
        // session_start still cancels a waiting command, and a filtered
        // session_end still resets the display.
        if event_type == "session_start" {
            self.local_session_generation.fetch_add(1, Ordering::SeqCst);
        }
        if event_type == "session_end" {
            self.update_display(json!({"phase": "idle", "guestName": null, "endsAt": null}));
        }
        if let Some(forwarded) = self.live.forwarded_event_types() {
            if !forwarded.contains(&event_type) {
                debug!("Trigger {event_type} not forwarded: the service does not handle it");
                return;
            }
        }
        let photo_url = ["photoUrl", "photo_url", "url"]
            .iter()
            .find_map(|k| params.get(*k))
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let mut payload = params;
        if let Some(url) = photo_url {
            payload.insert("photoUrl".into(), Value::String(url));
        }
        let mut message = Map::new();
        message.insert("type".into(), json!("event"));
        // Minted once, here: a replay sends the stored object, same id.
        message.insert("event_id".into(), json!(uuid::Uuid::new_v4().to_string()));
        message.insert("event".into(), json!(event_type));
        if let Some(job) = lock(&self.active_job_id).clone() {
            message.insert("jobId".into(), job);
        }
        message.insert("payload".into(), Value::Object(payload));
        message.insert("timestamp".into(), json!(now_ms()));
        let message = Value::Object(message);
        // A failed append (disk full, file locked) is logged inside and never
        // skips the send: the server dedupes, a lost event cannot be recovered.
        lock(&self.outbox).append(&message);
        self.ws.send(&message);
    }
}

#[derive(Clone)]
pub struct Agent {
    inner: Arc<Inner>,
}

impl Agent {
    pub fn new(config: Config, options: AgentOptions) -> Self {
        let dslrbooth = Arc::new(DslrBoothClient::new(
            config.dslr_booth_api_port,
            config.dslr_booth_password.clone(),
        ));
        let client = dslrbooth.clone();
        let live = LiveConfig::new(
            &config,
            LiveHooks {
                on_credentials_change: Some(Box::new(move |port, pw| {
                    client.update_credentials(port, pw.to_string())
                })),
                on_log_level: options.on_log_level,
            },
        );
        let outbox = EventOutbox::open(
            PathBuf::from(&config.log_dir).join("event-outbox.jsonl"),
            Box::new(now_ms),
        );
        let inner = Arc::new_cyclic(|weak: &Weak<Inner>| {
            let w = weak.clone();
            let ws = WsConnection::new(
                WsConfig {
                    url: config.extension_service_ws_url.clone(),
                    token: Some(config.extension_service_ws_token.clone()),
                    reconnect_base_delay: Duration::from_secs(2),
                    reconnect_max_delay: Duration::from_secs(30),
                    heartbeat_interval: Duration::from_secs(15),
                },
                Arc::new(move |event| {
                    if let Some(inner) = w.upgrade() {
                        inner.on_ws_event(event);
                    }
                }),
            );
            Inner {
                commands: CommandHandler::new(
                    Arc::new(Relay(weak.clone())),
                    Duration::from_millis(config.ready_poll_ms),
                    Duration::from_millis(config.ready_retry_total_ms),
                ),
                live,
                dslrbooth,
                outbox: Mutex::new(outbox),
                ws,
                trigger: Mutex::new(None),
                active_job_id: Mutex::new(None),
                state: Mutex::new(State {
                    running: false,
                    socket_connected: false,
                    reachable: "unknown",
                    last_event_at: None,
                    started_at: None,
                    last_error: None,
                }),
                connection_generation: AtomicU64::new(0),
                local_session_generation: AtomicU64::new(0),
                reachability_interval: options.reachability_interval,
                reachability_task: Mutex::new(None),
                replay_interval: options.replay_interval,
                replay_task: Mutex::new(None),
                self_ref: weak.clone(),
                status_tx: watch::channel(AgentStatus::idle()).0,
                lifecycle: tokio::sync::Mutex::new(()),
                config,
            }
        });
        Self { inner }
    }

    pub fn live(&self) -> &LiveConfig {
        &self.inner.live
    }
    pub fn is_running(&self) -> bool {
        lock(&self.inner.state).running
    }
    pub fn status(&self) -> AgentStatus {
        self.inner.status()
    }
    pub fn subscribe(&self) -> watch::Receiver<AgentStatus> {
        self.inner.status_tx.subscribe()
    }

    pub async fn start(&self) {
        let inner = &self.inner;
        let _lifecycle = inner.lifecycle.lock().await;
        if lock(&inner.state).running {
            return;
        }
        let port = inner.config.trigger_server_port;
        let weak = Arc::downgrade(inner);
        let bound = TriggerServer::bind(
            port,
            Arc::new(move |event_type, params| {
                if let Some(i) = weak.upgrade() {
                    i.on_trigger(event_type, params);
                }
            }),
        );
        let server = match bound {
            Ok(server) => server,
            Err(e) => {
                let message = format!("listen 127.0.0.1:{port}: {e}");
                error!("Trigger server error: {message}");
                {
                    let mut s = lock(&inner.state);
                    s.last_error = Some(message);
                    s.running = false;
                }
                inner.notify();
                return;
            }
        };
        *lock(&inner.trigger) = Some(server);
        {
            let mut s = lock(&inner.state);
            s.last_error = None;
            s.running = true;
            s.started_at = Some(now_ms());
        }
        inner.ws.connect();

        let weak = Arc::downgrade(inner);
        let interval = inner.reachability_interval;
        *lock(&inner.reachability_task) = Some(tokio::spawn(async move {
            loop {
                let Some(port) = weak.upgrade().map(|i| i.live.dslr_booth_api_port()) else {
                    return;
                };
                let reachable = if probe_tcp(port, Duration::from_secs(1)).await {
                    "reachable"
                } else {
                    "unreachable"
                };
                let Some(i) = weak.upgrade() else { return };
                let changed = {
                    let mut s = lock(&i.state);
                    let changed = s.running && s.reachable != reachable;
                    if changed {
                        s.reachable = reachable;
                    }
                    changed
                };
                if changed {
                    i.notify();
                }
                drop(i);
                tokio::time::sleep(interval).await;
            }
        }));
        inner.notify();
    }

    pub async fn stop(&self) {
        let inner = &self.inner;
        let _lifecycle = inner.lifecycle.lock().await;
        if !lock(&inner.state).running && lock(&inner.trigger).is_none() {
            return;
        }
        {
            let mut s = lock(&inner.state);
            s.running = false;
            s.reachable = "unknown";
            s.socket_connected = false;
        }
        if let Some(task) = lock(&inner.reachability_task).take() {
            task.abort();
        }
        inner.ws.disconnect();
        inner.stop_replay();
        inner.connection_generation.fetch_add(1, Ordering::SeqCst);
        close_display_window().await;
        let server = lock(&inner.trigger).take();
        if let Some(server) = server {
            server.close().await;
        }
        inner.notify();
    }
}
