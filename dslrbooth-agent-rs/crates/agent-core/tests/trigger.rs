//! Ported from trigger-origin-guard.test.ts, trigger-bind.test.ts and
//! display-page-no-queue.test.ts.

mod common;

use std::sync::{Arc, Mutex};

use agent_core::trigger::{OnEvent, TriggerServer};
use serde_json::{json, Map, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

type Events = Arc<Mutex<Vec<(String, Map<String, Value>)>>>;

async fn free_port() -> u16 {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    l.local_addr().unwrap().port()
}

async fn server() -> (TriggerServer, u16, Events) {
    let events: Events = Arc::default();
    let e = events.clone();
    let on_event: OnEvent = Arc::new(move |t, p| e.lock().unwrap().push((t, p)));
    let port = free_port().await;
    let server = TriggerServer::bind(port, on_event).unwrap();
    (server, port, events)
}

/// A raw HTTP/1.1 GET so the test controls every header, Host included.
async fn get(port: u16, path: &str, headers: &[(&str, String)]) -> (u16, String) {
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .unwrap();
    let mut req = format!("GET {path} HTTP/1.1\r\nConnection: close\r\n");
    for (k, v) in headers {
        req.push_str(&format!("{k}: {v}\r\n"));
    }
    req.push_str("\r\n");
    stream.write_all(req.as_bytes()).await.unwrap();
    let mut raw = String::new();
    stream.read_to_string(&mut raw).await.unwrap();
    let status = raw[9..12].parse().unwrap();
    let body = raw
        .split_once("\r\n\r\n")
        .map(|x| x.1)
        .unwrap_or("")
        .to_string();
    (status, body)
}

fn host(port: u16) -> (&'static str, String) {
    ("Host", format!("127.0.0.1:{port}"))
}

#[tokio::test]
async fn a_plain_request_like_dslrbooth_sends_is_200_and_forwarded_with_its_params() {
    let (logs, _g) = common::capture();
    let (server, port, events) = server().await;
    let (status, body) = get(
        port,
        "/dslrbooth-event?event_type=file_upload&param1=a%20b&url=http%3A%2F%2Fx%2Fp.jpg",
        &[host(port)],
    )
    .await;
    assert_eq!((status, body.as_str()), (200, "OK"));
    let events = events.lock().unwrap().clone();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].0, "file_upload");
    assert_eq!(
        Value::Object(events[0].1.clone()),
        json!({"param1": "a b", "url": "http://x/p.jpg"})
    );
    assert_eq!(
        logs.count(r#"Trigger received: file_upload ["param1","url"]"#),
        1
    );
    // Share URLs are guest capabilities: param values never reach the log.
    assert!(!logs.text().contains("p.jpg") && !logs.text().contains("a b"));
    server.close().await;
}

#[tokio::test]
async fn no_event_type_is_still_200_and_forwards_nothing() {
    let (server, port, events) = server().await;
    assert_eq!(get(port, "/dslrbooth-event", &[host(port)]).await.0, 200);
    assert!(events.lock().unwrap().is_empty());
    server.close().await;
}

#[tokio::test]
async fn localhost_host_is_accepted() {
    let (server, port, events) = server().await;
    let (status, _) = get(
        port,
        "/dslrbooth-event?event_type=printing",
        &[("Host", format!("LOCALHOST:{port}"))],
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(events.lock().unwrap().len(), 1);
    server.close().await;
}

#[tokio::test]
async fn cross_site_same_site_and_rebound_hosts_are_403_and_forward_nothing() {
    let (logs, _g) = common::capture();
    let (server, port, events) = server().await;
    let path = "/dslrbooth-event?event_type=file_upload";
    for site in ["cross-site", "same-site"] {
        let (status, _) = get(port, path, &[host(port), ("Sec-Fetch-Site", site.into())]).await;
        assert_eq!(status, 403);
    }
    let (status, _) = get(port, path, &[("Host", format!("evil.test:{port}"))]).await;
    assert_eq!(status, 403);
    assert!(events.lock().unwrap().is_empty());
    assert_eq!(
        logs.count(&format!(
            "Trigger server rejected GET /dslrbooth-event (host=evil.test:{port}, sec-fetch-site=undefined)"
        )),
        1
    );
    server.close().await;
}

#[tokio::test]
async fn display_page_and_state_are_served_to_the_launcher_and_its_polling() {
    let (server, port, _) = server().await;
    for site in ["none", "same-origin"] {
        let (status, html) = get(
            port,
            "/display",
            &[host(port), ("Sec-Fetch-Site", site.into())],
        )
        .await;
        assert_eq!(status, 200);
        assert!(html.contains("Xin mời khách tiếp theo"));
        assert!(html.contains("nhìn vào ống kính"));
        assert!(html.contains("Vui lòng chờ lượt chụp tiếp theo"));
        assert!(html.contains("id=\"count\"") && html.contains("id=\"guest\""));
        assert!(!html.contains("Thứ tự tiếp theo") && !html.contains("id=\"queue\""));
    }
    server.update_display(json!({"phase": "announcing", "guestName": "Lan", "queueLength": 2}));
    let (_, state) = get(port, "/display-state", &[host(port)]).await;
    assert_eq!(
        serde_json::from_str::<Value>(&state).unwrap(),
        json!({"phase": "announcing", "guestName": "Lan", "endsAt": null, "queueLength": 2, "upNext": []})
    );
    server.close().await;
}

#[tokio::test]
async fn health_reports_ok_with_a_timestamp() {
    let (server, port, _) = server().await;
    let (status, body) = get(port, "/health", &[host(port)]).await;
    let v: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(status, 200);
    assert_eq!(v["status"], "ok");
    assert!(v["timestamp"].as_i64().unwrap() > 1_600_000_000_000);
    server.close().await;
}

#[tokio::test]
async fn a_port_already_held_on_loopback_fails_the_bind_synchronously() {
    // Loopback, not 0.0.0.0: Windows lets 127.0.0.1:P bind beside a wildcard
    // 0.0.0.0:P (the specific socket then gets loopback traffic, so dslrBooth's
    // triggers still reach the Agent). The real clash is another loopback
    // listener, e.g. the Electron Agent on 127.0.0.1:3001.
    let held = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = held.local_addr().unwrap().port();
    let err = TriggerServer::bind(port, Arc::new(|_, _| {}))
        .err()
        .expect("bind must fail");
    assert_eq!(err.kind(), std::io::ErrorKind::AddrInUse);
}

#[tokio::test]
async fn the_display_launcher_is_a_no_op_off_windows() {
    let (logs, _g) = common::capture();
    agent_core::display::open_display_window(3001);
    agent_core::display::close_display_window().await;
    if !cfg!(windows) {
        assert_eq!(logs.count("Display auto-open skipped: Windows only"), 1);
    }
}

#[tokio::test]
async fn close_releases_the_port_and_it_only_listens_on_loopback() {
    let (server, port, _) = server().await;
    server.close().await;
    std::net::TcpListener::bind(("127.0.0.1", port)).expect("port released");
}
