//! End to end against a real WebSocket stub, a real dslrBooth stub and real
//! HTTP triggers. Ported from agent-lifecycle, agent-status, agent-event-id,
//! agent-event-filter, agent-local-session, connection-auth and
//! connection-log-redaction tests.

// The tungstenite handshake callback's error type is large by design.
#![allow(clippy::result_large_err)]

mod common;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_core::agent::{Agent, AgentOptions};
use agent_core::config::{parse_config_values, Config, ConfigValues};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
use tokio_tungstenite::tungstenite::Message;

type Seen<T> = Arc<Mutex<Vec<T>>>;

async fn free_port() -> u16 {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    l.local_addr().unwrap().port()
}

/// The Extension Service stand-in. Never acks events unless told to.
struct Service {
    url: String,
    received: Arc<Mutex<Vec<Value>>>,
    auth: Seen<(String, Option<String>)>,
    connections: Arc<AtomicUsize>,
    to_agent: Arc<Mutex<Option<mpsc::UnboundedSender<Option<String>>>>>,
}

impl Service {
    async fn start() -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!(
            "ws://127.0.0.1:{}/agent",
            listener.local_addr().unwrap().port()
        );
        let received: Arc<Mutex<Vec<Value>>> = Arc::default();
        let auth: Seen<(String, Option<String>)> = Arc::default();
        let connections = Arc::new(AtomicUsize::new(0));
        let to_agent: Arc<Mutex<Option<mpsc::UnboundedSender<Option<String>>>>> = Arc::default();
        let (r, a, c, t) = (
            received.clone(),
            auth.clone(),
            connections.clone(),
            to_agent.clone(),
        );
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let a = a.clone();
                let callback = move |req: &Request, resp: Response| {
                    a.lock().unwrap().push((
                        req.uri().to_string(),
                        req.headers()
                            .get("authorization")
                            .map(|v| v.to_str().unwrap().to_string()),
                    ));
                    Ok(resp)
                };
                let Ok(ws) = tokio_tungstenite::accept_hdr_async(stream, callback).await else {
                    continue;
                };
                c.fetch_add(1, Ordering::SeqCst);
                let (mut sink, mut source) = ws.split();
                let (tx, mut rx) = mpsc::unbounded_channel::<Option<String>>();
                *t.lock().unwrap() = Some(tx);
                let r = r.clone();
                tokio::spawn(async move {
                    loop {
                        tokio::select! {
                            msg = source.next() => match msg {
                                Some(Ok(Message::Text(text))) => r.lock().unwrap().push(serde_json::from_str(&text).unwrap()),
                                Some(Ok(_)) => {}
                                _ => break,
                            },
                            out = rx.recv() => match out {
                                Some(Some(text)) => { let _ = sink.send(Message::text(text)).await; }
                                _ => { let _ = sink.close().await; break; }
                            },
                        }
                    }
                });
            }
        });
        Self {
            url,
            received,
            auth,
            connections,
            to_agent,
        }
    }

    fn send(&self, msg: Value) {
        self.to_agent
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .send(Some(msg.to_string()))
            .unwrap();
    }

    fn drop_connection(&self) {
        if let Some(tx) = self.to_agent.lock().unwrap().take() {
            let _ = tx.send(None);
        }
    }

    fn messages(&self) -> Vec<Value> {
        self.received.lock().unwrap().clone()
    }

    fn of_type(&self, t: &str) -> Vec<Value> {
        self.messages()
            .into_iter()
            .filter(|m| m["type"] == t)
            .collect()
    }

    async fn wait_for(&self, what: &str, pred: impl Fn(&[Value]) -> bool) {
        for _ in 0..1000 {
            if pred(&self.messages()) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("timed out waiting for {what}; got {:?}", self.messages());
    }
}

/// A dslrBooth Local API answering with a fixed body, counting calls.
async fn booth(body: &'static str) -> (u16, Arc<AtomicUsize>) {
    let calls = Arc::new(AtomicUsize::new(0));
    let c = calls.clone();
    let app = axum::Router::new().route(
        "/api/start",
        axum::routing::get(move || {
            c.fetch_add(1, Ordering::SeqCst);
            async move { body }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (port, calls)
}

const OK: &str = r#"{"IsSuccessful":true}"#;
const NOT_READY: &str =
    r#"{"IsSuccessful":false,"ErrorMessage":"The booth is not on the start screen"}"#;

struct Rig {
    agent: Agent,
    service: Service,
    trigger_port: u16,
    booth_calls: Arc<AtomicUsize>,
    booth_port: u16,
    dir: tempfile::TempDir,
}

async fn rig_with(body: &'static str, tweak: impl FnOnce(&mut Config)) -> Rig {
    rig_full(body, tweak, Duration::from_secs(60)).await
}

async fn rig_full(
    body: &'static str,
    tweak: impl FnOnce(&mut Config),
    replay_interval: Duration,
) -> Rig {
    let service = Service::start().await;
    let (booth_port, booth_calls) = booth(body).await;
    let dir = tempfile::tempdir().unwrap();
    let trigger_port = free_port().await;
    let mut config = parse_config_values(&ConfigValues {
        extension_service_ws_url: Some(service.url.clone()),
        extension_service_ws_token: Some("tok-SECRET-1".into()),
        dslr_booth_password: Some("pw-SECRET-2".into()),
        dslr_booth_api_port: Some(booth_port.into()),
        trigger_server_port: Some(trigger_port.into()),
        log_dir: Some(dir.path().to_string_lossy().into_owned()),
        ready_poll_ms: Some(100),
        ready_retry_total_ms: Some(2_000),
        ..Default::default()
    })
    .unwrap();
    tweak(&mut config);
    let agent = Agent::new(
        config,
        AgentOptions {
            reachability_interval: Duration::from_millis(50),
            replay_interval,
            ..Default::default()
        },
    );
    Rig {
        agent,
        service,
        trigger_port,
        booth_calls,
        booth_port,
        dir,
    }
}

async fn rig() -> Rig {
    rig_with(OK, |_| {}).await
}

impl Rig {
    async fn started(self) -> Self {
        self.agent.start().await;
        self.service
            .wait_for("config_request", |m| {
                m.iter().any(|m| m["type"] == "config_request")
            })
            .await;
        self
    }

    async fn http(&self, path: &str) -> (u16, String) {
        let mut s = tokio::net::TcpStream::connect(("127.0.0.1", self.trigger_port))
            .await
            .unwrap();
        let req = format!(
            "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
            self.trigger_port
        );
        s.write_all(req.as_bytes()).await.unwrap();
        let mut raw = String::new();
        s.read_to_string(&mut raw).await.unwrap();
        (
            raw[9..12].parse().unwrap(),
            raw.split_once("\r\n\r\n").unwrap().1.to_string(),
        )
    }

    async fn trigger(&self, query: &str) {
        assert_eq!(self.http(&format!("/dslrbooth-event?{query}")).await.0, 200);
    }

    async fn display_state(&self) -> Value {
        serde_json::from_str(&self.http("/display-state").await.1).unwrap()
    }

    fn outbox_lines(&self) -> Vec<Value> {
        std::fs::read_to_string(self.dir.path().join("event-outbox.jsonl"))
            .unwrap_or_default()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect()
    }
}

#[tokio::test]
async fn nothing_is_bound_or_dialled_before_start_then_both_happen() {
    let r = rig().await;
    assert!(
        tokio::net::TcpStream::connect(("127.0.0.1", r.trigger_port))
            .await
            .is_err()
    );
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(r.service.connections.load(Ordering::SeqCst), 0);
    let r = r.started().await;
    assert!(r.agent.is_running());
    assert_eq!(r.http("/health").await.0, 200);
    assert_eq!(r.service.connections.load(Ordering::SeqCst), 1);
    assert_eq!(
        r.service.messages()[0],
        json!({"type": "config_request"}),
        "the first frame after connect is a bare config_request"
    );
    r.agent.stop().await;
}

#[tokio::test]
async fn sends_the_bearer_token_and_the_url_unchanged() {
    let r = rig().await.started().await;
    assert_eq!(
        r.service.auth.lock().unwrap()[0],
        (
            "/agent".to_string(),
            Some("Bearer tok-SECRET-1".to_string())
        )
    );
    r.agent.stop().await;
}

#[tokio::test]
async fn a_trigger_becomes_exactly_one_event_frame_identical_to_its_outbox_line() {
    let r = rig().await.started().await;
    r.trigger("event_type=file_upload&photo_url=http%3A%2F%2Fx%2Fa.jpg")
        .await;
    r.service
        .wait_for("event", |m| m.iter().any(|m| m["type"] == "event"))
        .await;
    let events = r.service.of_type("event");
    assert_eq!(events.len(), 1);
    let e = &events[0];
    assert_eq!(e["event"], "file_upload");
    assert!(e.get("jobId").is_none());
    assert_eq!(
        e["payload"],
        json!({"photo_url": "http://x/a.jpg", "photoUrl": "http://x/a.jpg"})
    );
    let id = e["event_id"].as_str().unwrap();
    let uuid = uuid::Uuid::parse_str(id).unwrap();
    assert_eq!(uuid.get_version_num(), 4);
    assert!(e["timestamp"].as_i64().unwrap() > 1_600_000_000_000);
    assert_eq!(r.outbox_lines(), vec![e.clone()]);
    let keys: Vec<&String> = e.as_object().unwrap().keys().collect();
    assert_eq!(keys, ["type", "event_id", "event", "payload", "timestamp"]);
    assert!(r.agent.status().last_event_at.is_some());
    r.agent.stop().await;
}

#[tokio::test]
async fn three_triggers_give_three_distinct_uuids() {
    let r = rig().await.started().await;
    for _ in 0..3 {
        r.trigger("event_type=printing").await;
    }
    r.service
        .wait_for("3 events", |m| {
            m.iter().filter(|m| m["type"] == "event").count() == 3
        })
        .await;
    let ids: std::collections::HashSet<String> = r
        .service
        .of_type("event")
        .iter()
        .map(|e| e["event_id"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(ids.len(), 3);
    r.agent.stop().await;
}

#[tokio::test]
async fn an_event_ack_is_recorded_in_the_outbox() {
    let r = rig().await.started().await;
    r.trigger("event_type=printing").await;
    r.service
        .wait_for("event", |m| m.iter().any(|m| m["type"] == "event"))
        .await;
    let id = r.service.of_type("event")[0]["event_id"].clone();
    r.service.send(json!({"type": "event_ack", "event_id": id}));
    for _ in 0..200 {
        if r.outbox_lines().iter().any(|l| l["_acked"] == id) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert!(r.outbox_lines().iter().any(|l| l["_acked"] == id));
    r.agent.stop().await;
}

#[tokio::test]
async fn a_reconnect_replays_the_stored_event_with_the_same_id_and_no_new_line() {
    let r = rig().await.started().await;
    r.service.drop_connection();
    for _ in 0..200 {
        if r.agent.status().socket_state == "disconnected" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    r.trigger("event_type=session_end").await;
    assert_eq!(r.outbox_lines().len(), 1);
    let stored = r.outbox_lines()[0].clone();
    // Reconnect backoff starts at 2 s.
    for _ in 0..1000 {
        if !r.service.of_type("event").is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(r.service.of_type("event"), vec![stored]);
    assert_eq!(r.service.of_type("config_request").len(), 2);
    assert_eq!(r.outbox_lines().len(), 1);
    r.agent.stop().await;
}

#[tokio::test]
async fn a_start_session_command_reaches_the_booth_and_later_events_carry_the_job_id() {
    let r = rig().await.started().await;
    r.service.send(
        json!({"type": "command", "action": "start_session", "jobId": "job-1", "mode": "print"}),
    );
    r.service
        .wait_for("ack", |m| m.iter().any(|m| m["type"] == "ack"))
        .await;
    assert_eq!(
        r.service.of_type("ack"),
        vec![json!({"type": "ack", "jobId": "job-1", "ok": true, "errorMessage": ""})]
    );
    assert_eq!(r.booth_calls.load(Ordering::SeqCst), 1);
    assert_eq!(r.display_state().await["phase"], "busy");
    r.trigger("event_type=session_start").await;
    r.service
        .wait_for("event", |m| m.iter().any(|m| m["type"] == "event"))
        .await;
    assert_eq!(r.service.of_type("event")[0]["jobId"], "job-1");
    r.agent.stop().await;
}

#[tokio::test]
async fn an_unknown_action_is_nakked_and_nothing_reaches_the_booth() {
    let r = rig().await.started().await;
    r.service
        .send(json!({"type": "command", "action": "reboot", "jobId": "j"}));
    r.service
        .wait_for("ack", |m| m.iter().any(|m| m["type"] == "ack"))
        .await;
    assert_eq!(
        r.service.of_type("ack")[0],
        json!({"type": "ack", "jobId": "j", "ok": false, "errorMessage": "Unknown action: reboot"})
    );
    assert_eq!(r.booth_calls.load(Ordering::SeqCst), 0);
    r.agent.stop().await;
}

#[tokio::test]
async fn session_end_resets_the_display_even_when_the_service_filters_it() {
    let r = rig().await.started().await;
    r.service
        .send(json!({"type": "announcement", "data": {"guestName": "Lan", "endsAt": 5}}));
    r.service
        .send(json!({"type": "config", "data": {"forwardedEventTypes": ["file_upload"]}}));
    for _ in 0..200 {
        if r.display_state().await["phase"] == "announcing" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    // Wait for the config frame to land before the filtered trigger.
    for _ in 0..200 {
        if r.agent.live().forwarded_event_types().is_some() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    r.trigger("event_type=session_end").await;
    let state = r.display_state().await;
    assert_eq!(state["phase"], "idle");
    assert_eq!(state["guestName"], Value::Null);
    assert_eq!(state["endsAt"], Value::Null);
    r.trigger("event_type=file_upload").await;
    r.service
        .wait_for("event", |m| m.iter().any(|m| m["type"] == "event"))
        .await;
    let events = r.service.of_type("event");
    assert_eq!(
        events.len(),
        1,
        "session_end was filtered, file_upload was not"
    );
    assert_eq!(events[0]["event"], "file_upload");
    assert_eq!(r.outbox_lines().len(), 1);
    r.agent.stop().await;
}

#[tokio::test]
async fn a_filtered_local_session_start_still_cancels_the_waiting_command() {
    let r = rig_with(NOT_READY, |_| {}).await.started().await;
    r.service
        .send(json!({"type": "config", "data": {"forwardedEventTypes": ["file_upload"]}}));
    r.service
        .send(json!({"type": "command", "action": "start_session", "jobId": "job-E"}));
    for _ in 0..200 {
        if r.booth_calls.load(Ordering::SeqCst) >= 1 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    r.trigger("event_type=session_start").await;
    r.service
        .wait_for("ack", |m| m.iter().any(|m| m["type"] == "ack"))
        .await;
    assert_eq!(
        r.service.of_type("ack")[0],
        json!({"type": "ack", "jobId": "job-E", "ok": false, "errorMessage": "a local session started while waiting for the start screen"})
    );
    assert!(r.service.of_type("event").is_empty());
    r.agent.stop().await;
}

#[tokio::test]
async fn a_never_ready_booth_ends_at_the_deadline_with_the_booths_message() {
    let r = rig_with(NOT_READY, |c| c.ready_retry_total_ms = 300)
        .await
        .started()
        .await;
    r.service
        .send(json!({"type": "command", "action": "start_session", "jobId": "job-N"}));
    r.service
        .wait_for("ack", |m| m.iter().any(|m| m["type"] == "ack"))
        .await;
    assert_eq!(
        r.service.of_type("ack")[0]["errorMessage"],
        "The booth is not on the start screen"
    );
    assert_eq!(r.booth_calls.load(Ordering::SeqCst), 3);
    r.agent.stop().await;
}

#[tokio::test]
async fn stop_releases_the_port_and_start_twice_dials_once() {
    let r = rig().await;
    r.agent.stop().await; // before any start
    r.agent.start().await;
    r.agent.start().await;
    r.service
        .wait_for("config_request", |m| !m.is_empty())
        .await;
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(r.service.connections.load(Ordering::SeqCst), 1);
    r.agent.stop().await;
    r.agent.stop().await;
    assert!(!r.agent.is_running());
    std::net::TcpListener::bind(("127.0.0.1", r.trigger_port)).expect("port released");
    let s = r.agent.status();
    assert_eq!(s.socket_state, "disconnected");
    assert_eq!(s.trigger_port, None);
    assert_eq!(s.dslr_booth_reachable, "unknown");
}

#[tokio::test]
async fn an_occupied_trigger_port_is_a_recorded_failure_that_clears_once_it_frees() {
    let r = rig().await;
    let held = std::net::TcpListener::bind(("127.0.0.1", r.trigger_port)).unwrap();
    r.agent.start().await;
    assert!(!r.agent.is_running());
    let err = r.agent.status().last_error.expect("failure recorded");
    assert!(err.contains(&r.trigger_port.to_string()), "{err}");
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(r.service.connections.load(Ordering::SeqCst), 0);
    drop(held);
    r.agent.start().await;
    assert!(r.agent.is_running());
    assert_eq!(r.agent.status().last_error, None);
    r.agent.stop().await;
}

#[tokio::test]
async fn status_reports_lifecycle_and_never_carries_a_secret() {
    let r = rig().await;
    let s = r.agent.status();
    assert!(!s.running);
    assert_eq!(s.socket_state, "disconnected");
    assert_eq!(s.trigger_port, None);
    assert_eq!(s.dslr_booth_reachable, "unknown");
    let mut rx = r.agent.subscribe();
    let r = r.started().await;
    for _ in 0..200 {
        if r.agent.status().dslr_booth_reachable == "reachable" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let s = r.agent.status();
    assert!(s.running && s.started_at.is_some());
    assert_eq!(s.socket_state, "connected");
    assert_eq!(s.trigger_port, Some(r.trigger_port));
    assert_eq!(s.dslr_booth_reachable, "reachable");
    assert!(rx.has_changed().unwrap());
    assert!(rx.borrow_and_update().running);
    let text = serde_json::to_string(&s).unwrap();
    assert!(!text.contains("SECRET"));
    assert!(text.contains("\"socketState\":\"connected\""));
    r.agent.stop().await;
}

#[tokio::test]
async fn reachability_follows_the_live_port_not_the_boot_value() {
    let r = rig().await.started().await;
    for _ in 0..200 {
        if r.agent.status().dslr_booth_reachable == "reachable" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let closed = free_port().await;
    assert_ne!(closed, r.booth_port);
    r.agent.live().apply(&json!({"dslrBoothApiPort": closed}));
    for _ in 0..200 {
        if r.agent.status().dslr_booth_reachable == "unreachable" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(r.agent.status().dslr_booth_reachable, "unreachable");
    r.agent.stop().await;
}

#[tokio::test]
async fn message_bodies_and_secrets_never_reach_the_log() {
    let (logs, _g) = common::capture();
    let r = rig().await.started().await;
    r.service.send(json!({"type": "config", "data": {"dslrBoothPassword": "pushed-SECRET-3", "logLevel": "debug"}}));
    for _ in 0..200 {
        if r.agent.live().dslr_booth_password() == "pushed-SECRET-3" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    r.service
        .send(json!({"type": "command", "action": "start_session", "jobId": "job-L"}));
    r.service
        .wait_for("ack", |m| m.iter().any(|m| m["type"] == "ack"))
        .await;
    r.agent.stop().await;
    let text = logs.text();
    assert!(text.contains("Received WS message: type=config"));
    assert!(
        text.contains("Sent WS message: type=ack jobId=job-L"),
        "{text}"
    );
    assert!(!text.contains("SECRET"), "{text}");
}

#[tokio::test]
async fn while_connected_unacked_events_are_replayed_periodically_and_stop_with_the_agent() {
    let r = rig_full(OK, |_| {}, Duration::from_millis(300))
        .await
        .started()
        .await;
    r.trigger("event_type=printing").await;
    r.service
        .wait_for("a replay", |m| {
            m.iter().filter(|m| m["type"] == "event").count() >= 2
        })
        .await;
    let events = r.service.of_type("event");
    assert_eq!(
        events[0], events[1],
        "the replay is the stored object, same event_id"
    );
    assert_eq!(r.outbox_lines().len(), 1);
    r.agent.stop().await;
    let after_stop = r.service.of_type("event").len();
    tokio::time::sleep(Duration::from_millis(700)).await;
    assert_eq!(r.service.of_type("event").len(), after_stop);
}

#[tokio::test]
async fn an_acked_event_is_not_replayed() {
    let r = rig_full(OK, |_| {}, Duration::from_millis(300))
        .await
        .started()
        .await;
    r.trigger("event_type=printing").await;
    r.service
        .wait_for("event", |m| m.iter().any(|m| m["type"] == "event"))
        .await;
    let id = r.service.of_type("event")[0]["event_id"].clone();
    r.service.send(json!({"type": "event_ack", "event_id": id}));
    tokio::time::sleep(Duration::from_millis(800)).await;
    assert_eq!(r.service.of_type("event").len(), 1);
    r.agent.stop().await;
}

#[tokio::test]
async fn a_failed_outbox_append_is_logged_and_the_event_is_still_sent() {
    let (logs, _g) = common::capture();
    let r = rig().await;
    // A directory where the outbox file should be: every append fails.
    std::fs::create_dir_all(r.dir.path().join("event-outbox.jsonl").join("locked")).unwrap();
    let r = r.started().await;
    r.trigger("event_type=file_upload&param1=C%3A%5Cphotos%5Ca.jpg")
        .await;
    r.service
        .wait_for("event", |m| m.iter().any(|m| m["type"] == "event"))
        .await;
    let event = &r.service.of_type("event")[0];
    assert_eq!(
        event["payload"]["param1"], "C:\\photos\\a.jpg",
        "param1 forwarded unchanged"
    );
    assert_eq!(logs.count("Event outbox append failed:"), 1);
    r.agent.stop().await;
}
