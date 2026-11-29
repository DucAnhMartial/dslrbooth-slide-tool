//! The WebSocket link to the Extension Service (port of
//! `src/websocket/connection.ts`): Bearer auth, 10 s handshake timeout,
//! heartbeat, reconnect with backoff, and logs that never carry a body.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::Message;
use tracing::{debug, error, info, warn};

#[derive(Clone)]
pub struct WsConfig {
    pub url: String,
    pub token: Option<String>,
    pub reconnect_base_delay: Duration,
    pub reconnect_max_delay: Duration,
    pub heartbeat_interval: Duration,
}

pub enum WsEvent {
    Connected,
    Disconnected,
    Message(Value),
}

pub type OnWsEvent = Arc<dyn Fn(WsEvent) + Send + Sync>;

enum Out {
    Text(String),
    Close,
}

/// Bodies are never logged: the server's `config` carries dslrBoothPassword.
pub fn describe(msg: &Value) -> String {
    ["type", "action", "jobId"]
        .iter()
        .filter_map(|k| {
            msg.get(*k).map(|v| match v {
                Value::String(s) => format!("{k}={s}"),
                other => format!("{k}={other}"),
            })
        })
        .collect::<Vec<_>>()
        .join(" ")
}

struct Run {
    /// Cleared by `disconnect()`; a run whose flag is clear reports nothing.
    alive: Arc<AtomicBool>,
    task: JoinHandle<()>,
}

pub struct WsConnection {
    config: WsConfig,
    on_event: OnWsEvent,
    out: Arc<Mutex<Option<mpsc::UnboundedSender<Out>>>>,
    run: Mutex<Option<Run>>,
}

impl WsConnection {
    pub fn new(config: WsConfig, on_event: OnWsEvent) -> Self {
        Self {
            config,
            on_event,
            out: Arc::default(),
            run: Mutex::new(None),
        }
    }

    /// Starts the connect/reconnect loop; a no-op while one is running.
    pub fn connect(&self) {
        let mut run = self.run.lock().unwrap_or_else(|e| e.into_inner());
        if run.as_ref().is_some_and(|r| !r.task.is_finished()) {
            return;
        }
        let alive = Arc::new(AtomicBool::new(true));
        let task = tokio::spawn(run_loop(
            self.config.clone(),
            self.on_event.clone(),
            self.out.clone(),
            alive.clone(),
        ));
        *run = Some(Run { alive, task });
    }

    pub fn send(&self, msg: &Value) -> bool {
        let out = self.out.lock().unwrap_or_else(|e| e.into_inner());
        match out.as_ref() {
            Some(tx) if tx.send(Out::Text(msg.to_string())).is_ok() => {
                debug!("Sent WS message: {}", describe(msg));
                true
            }
            _ => {
                warn!("Cannot send: WebSocket not open");
                false
            }
        }
    }

    /// Stops reconnecting and closes the socket (1000, "shutdown") without
    /// reporting a status change: the caller sets its own state.
    pub fn disconnect(&self) {
        let Some(run) = self.run.lock().unwrap_or_else(|e| e.into_inner()).take() else {
            return;
        };
        run.alive.store(false, Ordering::SeqCst);
        match self.out.lock().unwrap_or_else(|e| e.into_inner()).take() {
            Some(tx) if tx.send(Out::Close).is_ok() => {
                // Give the close frame a moment, then make sure the task is gone.
                let abort = run.task.abort_handle();
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    abort.abort();
                });
            }
            _ => run.task.abort(),
        }
    }
}

async fn run_loop(
    config: WsConfig,
    on_event: OnWsEvent,
    out: Arc<Mutex<Option<mpsc::UnboundedSender<Out>>>>,
    alive: Arc<AtomicBool>,
) {
    let emit = |event: WsEvent| {
        if alive.load(Ordering::SeqCst) {
            on_event(event);
        }
    };
    let mut delay = config.reconnect_base_delay;
    loop {
        info!("Connecting to Extension Service: {}", config.url);
        let (code, reason) = match connect_once(&config).await {
            Err(message) => {
                error!("WebSocket error: {message}");
                (1006, String::new())
            }
            Ok(mut ws) => {
                info!("WebSocket connected to Extension Service");
                let (tx, mut rx) = mpsc::unbounded_channel();
                let own_tx = tx.clone();
                *out.lock().unwrap_or_else(|e| e.into_inner()) = Some(tx);
                emit(WsEvent::Connected);

                let mut heartbeat = tokio::time::interval_at(
                    tokio::time::Instant::now() + config.heartbeat_interval,
                    config.heartbeat_interval,
                );
                let stable = tokio::time::sleep(
                    (config.heartbeat_interval * 2).max(Duration::from_secs(30)),
                );
                tokio::pin!(stable);
                let mut stable_done = false;
                let closed = loop {
                    tokio::select! {
                        incoming = ws.next() => match incoming {
                            Some(Ok(Message::Text(text))) => dispatch(text.as_str(), &emit),
                            Some(Ok(Message::Binary(bytes))) => dispatch(&String::from_utf8_lossy(&bytes), &emit),
                            Some(Ok(Message::Close(frame))) => {
                                break frame.map(|f| (u16::from(f.code), f.reason.to_string())).unwrap_or((1005, String::new()));
                            }
                            Some(Ok(_)) => {}
                            Some(Err(e)) => {
                                error!("WebSocket error: {e}");
                                break (1006, String::new());
                            }
                            None => break (1006, String::new()),
                        },
                        sending = rx.recv() => match sending {
                            Some(Out::Text(text)) => {
                                if let Err(e) = ws.send(Message::text(text)).await {
                                    error!("Send failed: {e}");
                                }
                            }
                            Some(Out::Close) | None => {
                                let _ = ws.close(Some(CloseFrame { code: CloseCode::Normal, reason: "shutdown".into() })).await;
                                return;
                            }
                        },
                        _ = heartbeat.tick() => {
                            let beat = json!({"type": "heartbeat", "timestamp": chrono::Utc::now().timestamp_millis()});
                            if ws.send(Message::text(beat.to_string())).await.is_ok() {
                                debug!("Sent WS message: {}", describe(&beat));
                            }
                        }
                        _ = &mut stable, if !stable_done => {
                            stable_done = true;
                            delay = config.reconnect_base_delay;
                        }
                    }
                };
                // A quick stop/start may already have stored the next connection's sender: only clear our own.
                let mut slot = out.lock().unwrap_or_else(|e| e.into_inner());
                if slot.as_ref().is_some_and(|s| s.same_channel(&own_tx)) {
                    *slot = None;
                }
                drop(slot);
                closed
            }
        };
        let reason = if reason.is_empty() {
            "no reason".to_string()
        } else {
            reason
        };
        warn!("WebSocket closed: code={code}, reason={reason}");
        emit(WsEvent::Disconnected);
        if !alive.load(Ordering::SeqCst) {
            return;
        }
        info!("Reconnecting in {}ms", delay.as_millis());
        tokio::time::sleep(delay).await;
        delay = (delay * 2).min(config.reconnect_max_delay);
    }
}

type Socket =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn connect_once(config: &WsConfig) -> Result<Socket, String> {
    let mut request = config
        .url
        .as_str()
        .into_client_request()
        .map_err(|e| e.to_string())?;
    if let Some(token) = config.token.as_deref().filter(|t| !t.is_empty()) {
        let value = format!("Bearer {token}")
            .parse()
            .map_err(|_| "the token is not a valid header value".to_string())?;
        request.headers_mut().insert("authorization", value);
    }
    match tokio::time::timeout(
        Duration::from_secs(10),
        tokio_tungstenite::connect_async(request),
    )
    .await
    {
        Ok(Ok((ws, _))) => Ok(ws),
        Ok(Err(e)) => Err(e.to_string()),
        Err(_) => Err("Opening handshake has timed out".into()),
    }
}

fn dispatch(text: &str, emit: &impl Fn(WsEvent)) {
    match serde_json::from_str::<Value>(text) {
        Ok(msg) => {
            debug!("Received WS message: {}", describe(&msg));
            emit(WsEvent::Message(msg));
        }
        Err(e) => error!("Failed to parse WS message: {e}"),
    }
}
