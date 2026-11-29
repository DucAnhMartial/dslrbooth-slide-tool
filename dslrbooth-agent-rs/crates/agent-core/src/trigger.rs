//! Loopback HTTP server dslrBooth posts its trigger events to, plus the
//! next-guest display page (port of `src/triggers/server.ts`).
//!
//! Loopback bind is the only access check `/dslrbooth-event` has. The Host +
//! Sec-Fetch-Site guard stops a web page in the booth PC's browser (CSRF,
//! DNS rebinding) from reaching it anyway.

use std::collections::HashMap;
use std::io;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde_json::{json, Map, Value};
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use tracing::{info, warn};

const DISPLAY_PAGE: &str = include_str!("display_page.html");

pub type OnEvent = Arc<dyn Fn(String, Map<String, Value>) + Send + Sync>;

pub fn initial_display_state() -> Value {
    json!({"phase": "idle", "guestName": null, "endsAt": null, "queueLength": 0, "upNext": []})
}

#[derive(Clone)]
struct AppState {
    allowed_hosts: Arc<[String; 2]>,
    display: Arc<Mutex<Value>>,
    on_event: OnEvent,
}

pub struct TriggerServer {
    display: Arc<Mutex<Value>>,
    shutdown: oneshot::Sender<()>,
    task: JoinHandle<()>,
}

fn text(status: StatusCode) -> Response {
    (status, status.canonical_reason().unwrap_or_default()).into_response()
}

async fn guard(State(state): State<AppState>, req: Request, next: Next) -> Response {
    match check(&state, &req) {
        Some(rejection) => rejection,
        None => next.run(req).await,
    }
}

fn check(state: &AppState, req: &Request) -> Option<Response> {
    let header_text = |name: &str| {
        req.headers()
            .get(name)
            .map(|v| String::from_utf8_lossy(v.as_bytes()).into_owned())
    };
    let host = header_text(header::HOST.as_str());
    let site = header_text("sec-fetch-site");
    let host_ok = host
        .as_ref()
        .is_some_and(|h| state.allowed_hosts.contains(&h.to_lowercase()));
    let site_ok = site
        .as_deref()
        .is_none_or(|s| s == "same-origin" || s == "none");
    if !host_ok || !site_ok {
        let (method, path) = (req.method().to_string(), req.uri().path().to_string());
        warn!(
            "Trigger server rejected {} {} (host={}, sec-fetch-site={})",
            method,
            path,
            host.as_deref().unwrap_or("undefined"),
            site.as_deref().unwrap_or("undefined")
        );
        return Some(text(StatusCode::FORBIDDEN));
    }
    None
}

/// Always 200 — dslrBooth expects it. A repeated key is not a plain string
/// in Express's query parser, so it is left out of `params` the same way.
async fn dslrbooth_event(
    State(state): State<AppState>,
    Query(pairs): Query<Vec<(String, String)>>,
) -> Response {
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for (k, _) in &pairs {
        *counts.entry(k.as_str()).or_default() += 1;
    }
    let single = |k: &str| counts.get(k) == Some(&1);
    let mut event_type = None;
    let mut params = Map::new();
    for (k, v) in &pairs {
        if !single(k) {
            continue;
        }
        if k == "event_type" {
            event_type = Some(v.clone());
        } else {
            params.insert(k.clone(), Value::String(v.clone()));
        }
    }
    if let Some(event_type) = event_type.filter(|t| !t.is_empty()) {
        // Keys only: values carry share URLs, which are guest capabilities.
        let keys = Value::from(params.keys().cloned().collect::<Vec<_>>());
        info!("Trigger received: {event_type} keys={keys}");
        (state.on_event)(event_type, params);
    }
    text(StatusCode::OK)
}

async fn health() -> Json<Value> {
    Json(json!({"status": "ok", "timestamp": chrono::Utc::now().timestamp_millis()}))
}

async fn display_state(State(state): State<AppState>, _: HeaderMap) -> Json<Value> {
    Json(
        state
            .display
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone(),
    )
}

impl TriggerServer {
    /// Binds 127.0.0.1:`port` now, so an in-use port is an error here rather
    /// than later. Must be called inside a tokio runtime.
    pub fn bind(port: u16, on_event: OnEvent) -> io::Result<Self> {
        let std_listener = std::net::TcpListener::bind(("127.0.0.1", port))?;
        std_listener.set_nonblocking(true)?;
        let listener = tokio::net::TcpListener::from_std(std_listener)?;

        let display = Arc::new(Mutex::new(initial_display_state()));
        let state = AppState {
            allowed_hosts: Arc::new([format!("127.0.0.1:{port}"), format!("localhost:{port}")]),
            display: display.clone(),
            on_event,
        };
        let app = Router::new()
            .route("/dslrbooth-event", get(dslrbooth_event))
            .route("/health", get(health))
            .route("/display", get(|| async { Html(DISPLAY_PAGE) }))
            .route("/display-state", get(display_state))
            .layer(middleware::from_fn_with_state(state.clone(), guard))
            .with_state(state);

        let (shutdown, rx) = oneshot::channel::<()>();
        let task = tokio::spawn(async move {
            let serve = axum::serve(listener, app).with_graceful_shutdown(async {
                let _ = rx.await;
            });
            if let Err(e) = serve.await {
                warn!("Trigger server error: {e}");
            }
        });
        info!("Trigger HTTP server listening on port {port}");
        Ok(Self {
            display,
            shutdown,
            task,
        })
    }

    /// Shallow-merges a JSON object into the display state.
    pub fn update_display(&self, patch: Value) {
        let mut state = self.display.lock().unwrap_or_else(|e| e.into_inner());
        if let (Some(target), Value::Object(patch)) = (state.as_object_mut(), patch) {
            target.extend(patch);
        }
    }

    pub fn display_state(&self) -> Value {
        self.display
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Stops accepting and releases the port. A connection still open after
    /// 2 s (a kiosk window mid-poll) is cut, as `closeAllConnections` did.
    pub async fn close(self) {
        let _ = self.shutdown.send(());
        let abort = self.task.abort_handle();
        if tokio::time::timeout(Duration::from_secs(2), self.task)
            .await
            .is_err()
        {
            abort.abort();
        }
    }
}
