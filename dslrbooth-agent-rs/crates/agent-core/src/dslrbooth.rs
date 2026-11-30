//! dslrBooth Local API client (port of `src/dslrbooth/client.ts`).
//!
//! Credentials are mutable because the server may push new ones; every call
//! reads them at request time. Neither value is ever logged.

use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;

#[derive(Debug, Clone, PartialEq)]
pub struct ApiResult {
    pub is_successful: bool,
    pub error_message: String,
    pub raw_response: String,
}

impl ApiResult {
    fn failed(error_message: String, raw_response: String) -> Self {
        Self {
            is_successful: false,
            error_message,
            raw_response,
        }
    }
}

/// The NAK text the server classifies (audit N1). A refused connect (dslrBooth
/// not running) is worded exactly as the TS Agent's Node error, so the server
/// holds the queue instead of failing the guest; anything else carries its
/// cause chain for the log. `without_url`: the URL holds the API password.
fn connection_failed(e: reqwest::Error, port: u16) -> String {
    let e = e.without_url();
    let mut text = format!("Connection failed: {e}");
    let mut source = std::error::Error::source(&e);
    while let Some(cause) = source {
        if let Some(io) = cause.downcast_ref::<std::io::Error>() {
            if io.kind() == std::io::ErrorKind::ConnectionRefused {
                return format!("Connection failed: connect ECONNREFUSED 127.0.0.1:{port}");
            }
        }
        text.push_str(&format!(": {cause}"));
        source = cause.source();
    }
    text
}

pub struct DslrBoothClient {
    credentials: Mutex<(u16, String)>,
    http: reqwest::Client,
}

impl DslrBoothClient {
    pub fn new(port: u16, password: String) -> Self {
        Self {
            credentials: Mutex::new((port, password)),
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .no_proxy()
                .build()
                .expect("reqwest client without TLS always builds"),
        }
    }

    pub fn update_credentials(&self, port: u16, password: String) {
        *self.credentials.lock().unwrap_or_else(|e| e.into_inner()) = (port, password);
    }

    async fn call(&self, action: &str, params: &[(&str, &str)]) -> ApiResult {
        let (port, password) = self
            .credentials
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        let mut url = reqwest::Url::parse(&format!("http://127.0.0.1:{port}/api/{action}"))
            .expect("static URL shape");
        url.query_pairs_mut()
            .extend_pairs(params.iter().copied())
            .append_pair("password", &password);

        let response = match self.http.get(url).send().await {
            Ok(r) => r,
            Err(e) if e.is_timeout() => {
                return ApiResult::failed("Request timeout (10s)".into(), String::new())
            }
            Err(e) => return ApiResult::failed(connection_failed(e, port), String::new()),
        };
        let body = match response.text().await {
            Ok(b) => b,
            Err(e) if e.is_timeout() => {
                return ApiResult::failed("Request timeout (10s)".into(), String::new())
            }
            Err(e) => return ApiResult::failed(connection_failed(e, port), String::new()),
        };
        match serde_json::from_str::<Value>(&body) {
            Ok(Value::Object(parsed)) => ApiResult {
                is_successful: parsed.get("IsSuccessful") == Some(&Value::Bool(true)),
                error_message: parsed
                    .get("ErrorMessage")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                raw_response: body,
            },
            _ => ApiResult::failed(
                format!(
                    "Invalid JSON response: {}",
                    body.chars().take(200).collect::<String>()
                ),
                body,
            ),
        }
    }

    pub async fn start_session(&self, mode: &str) -> ApiResult {
        self.call("start", &[("mode", mode)]).await
    }
}
