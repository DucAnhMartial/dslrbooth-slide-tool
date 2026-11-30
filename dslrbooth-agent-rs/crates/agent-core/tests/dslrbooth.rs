//! The dslrBooth Local API client and the reachability probe.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_core::dslrbooth::DslrBoothClient;
use agent_core::reachability::probe_tcp;
use axum::extract::{Query, State};
use axum::routing::get;
use axum::Router;

type Seen = Arc<Mutex<Vec<(String, HashMap<String, String>)>>>;

async fn stub(body: &'static str) -> (u16, Seen) {
    let seen: Seen = Arc::default();
    let app = Router::new()
        .route(
            "/api/{action}",
            get(
                move |State(seen): State<Seen>,
                      axum::extract::Path(action): axum::extract::Path<String>,
                      Query(q): Query<HashMap<String, String>>| async move {
                    seen.lock().unwrap().push((action, q));
                    body
                },
            ),
        )
        .with_state(seen.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (port, seen)
}

async fn free_port() -> u16 {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    l.local_addr().unwrap().port()
}

#[tokio::test]
async fn start_session_calls_api_start_with_mode_and_password_and_parses_success() {
    let (port, seen) = stub(r#"{"IsSuccessful":true,"ErrorMessage":null}"#).await;
    let client = DslrBoothClient::new(port, "p&w d".into());
    let result = client.start_session("gif").await;
    assert!(result.is_successful);
    assert_eq!(result.error_message, "");
    assert_eq!(
        result.raw_response,
        r#"{"IsSuccessful":true,"ErrorMessage":null}"#
    );
    let seen = seen.lock().unwrap();
    assert_eq!(seen[0].0, "start");
    assert_eq!(seen[0].1["mode"], "gif");
    assert_eq!(seen[0].1["password"], "p&w d");
}

#[tokio::test]
async fn a_failure_carries_dslrbooths_error_message() {
    let (port, _) =
        stub(r#"{"IsSuccessful":false,"ErrorMessage":"Not on the start screen"}"#).await;
    let result = DslrBoothClient::new(port, "pw".into())
        .start_session("print")
        .await;
    assert!(!result.is_successful);
    assert_eq!(result.error_message, "Not on the start screen");
}

#[tokio::test]
async fn update_credentials_reaches_the_very_next_call() {
    let (old, _) = stub(r#"{"IsSuccessful":true}"#).await;
    let (new, seen) = stub(r#"{"IsSuccessful":true}"#).await;
    let client = DslrBoothClient::new(old, "a".into());
    client.update_credentials(new, "b".into());
    assert!(client.start_session("print").await.is_successful);
    assert_eq!(seen.lock().unwrap()[0].1["password"], "b");
}

#[tokio::test]
async fn a_non_json_body_is_an_invalid_json_failure() {
    let (port, _) = stub("<html>oops</html>").await;
    let result = DslrBoothClient::new(port, "pw".into())
        .start_session("print")
        .await;
    assert!(!result.is_successful);
    assert_eq!(
        result.error_message,
        "Invalid JSON response: <html>oops</html>"
    );
}

#[tokio::test]
async fn a_closed_port_is_a_connection_failure_not_a_panic() {
    let port = free_port().await;
    let result = DslrBoothClient::new(port, "S3CRETPW".into())
        .start_session("print")
        .await;
    assert!(!result.is_successful);
    // The TS Agent's exact text: the server's config-fault regex (ECONNREFUSED)
    // holds the queue on it instead of failing the guest (audit N1).
    assert_eq!(
        result.error_message,
        format!("Connection failed: connect ECONNREFUSED 127.0.0.1:{port}")
    );
    // The message is logged and sent to the server in the NAK: it must not carry the URL's password.
    assert!(
        !result.error_message.contains("S3CRETPW"),
        "{}",
        result.error_message
    );
    assert_eq!(result.raw_response, "");
}

#[tokio::test]
async fn probe_is_true_for_a_listener_and_false_for_a_closed_port() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let open = listener.local_addr().unwrap().port();
    assert!(probe_tcp(open, Duration::from_secs(1)).await);
    drop(listener);
    assert!(!probe_tcp(free_port().await, Duration::from_secs(1)).await);
}
