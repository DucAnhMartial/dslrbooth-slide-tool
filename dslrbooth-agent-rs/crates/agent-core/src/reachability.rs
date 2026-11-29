//! A bare TCP-connect probe of 127.0.0.1:port: sends no bytes, carries no
//! password, cannot start a session. Answers "is dslrBooth listening at all".

use std::time::Duration;

use tokio::net::TcpStream;

pub async fn probe_tcp(port: u16, timeout: Duration) -> bool {
    matches!(
        tokio::time::timeout(timeout, TcpStream::connect(("127.0.0.1", port))).await,
        Ok(Ok(_))
    )
}
