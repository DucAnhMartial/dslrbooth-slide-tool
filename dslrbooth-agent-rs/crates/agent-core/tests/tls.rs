//! Production talks to the server over `wss://`. rustls needs a process-level
//! crypto provider; without one the TLS handshake panics and kills the WS task.

#[tokio::test]
async fn a_wss_handshake_fails_cleanly_instead_of_panicking() {
    // A plain TCP peer that closes immediately: the TLS client starts its handshake and gets EOF.
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        if let Ok((sock, _)) = listener.accept().await {
            drop(sock);
        }
    });
    let outcome = tokio::spawn(async move {
        tokio_tungstenite::connect_async(format!("wss://127.0.0.1:{port}/agent")).await
    })
    .await;
    let result = outcome.expect("the wss handshake panicked (no rustls crypto provider)");
    assert!(result.is_err());
}
