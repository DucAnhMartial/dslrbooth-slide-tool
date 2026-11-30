//! Pins this Agent's protocol constants against the server's source, so a
//! change on either side is a red test rather than a silent drift.

use std::fs;
use std::path::PathBuf;

use agent_core::commands::{NAK_BUSY, NAK_INACTIVE, NAK_LOCAL_SESSION, NOT_READY_MARKER};
use agent_core::live_config::{
    READ_ONLY_AGENT_CONFIG_FIELDS, SAFE_AGENT_CONFIG_FIELDS, SERVER_DERIVED_AGENT_CONFIG_FIELDS,
};

fn server_file(rel: &str) -> String {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../mirror-request")
        .join(rel);
    fs::read_to_string(&path).unwrap_or_else(|e| panic!("read {}: {e}", path.display()))
}

fn ts_string_array(source: &str, name: &str) -> Vec<String> {
    let re = regex_lite::Regex::new(&format!(r"export const {name} = \[([^\]]*)\]")).unwrap();
    let body = &re
        .captures(source)
        .unwrap_or_else(|| panic!("{name} not found"))[1];
    regex_lite::Regex::new(r"'([^']*)'")
        .unwrap()
        .captures_iter(body)
        .map(|c| c[1].to_string())
        .collect()
}

#[test]
fn safe_and_read_only_field_lists_equal_the_servers() {
    let contract = server_file("src/agent/agentConfigContract.ts");
    assert_eq!(
        ts_string_array(&contract, "SAFE_AGENT_CONFIG_FIELDS"),
        SAFE_AGENT_CONFIG_FIELDS
    );
    assert_eq!(
        ts_string_array(&contract, "READ_ONLY_AGENT_CONFIG_FIELDS"),
        READ_ONLY_AGENT_CONFIG_FIELDS
    );
    assert!(contract.contains(&format!(
        "export const FORWARDED_EVENT_TYPES_FIELD = '{}'",
        SERVER_DERIVED_AGENT_CONFIG_FIELDS[0]
    )));
}

/// The no-retry regex in `QueueService.onAgentAck`, compiled here as-is.
fn server_no_retry_regex() -> regex_lite::Regex {
    let queue = server_file("src/queue/queueService.ts");
    let line = queue
        .lines()
        .find(|l| l.contains("not on the start screen") && l.contains(".test(reason)"))
        .expect("no-retry regex line in queueService.ts");
    let pattern = &line[line.find('/').unwrap() + 1..line.find("/i.test").unwrap()];
    regex_lite::Regex::new(&format!("(?i){pattern}")).unwrap()
}

#[test]
fn nak_strings_take_the_servers_no_retry_path_exactly_as_the_ts_agent_does() {
    assert_eq!(NAK_BUSY, "busy: a start_session is already in progress");
    assert_eq!(
        NAK_LOCAL_SESSION,
        "a local session started while waiting for the start screen"
    );
    assert_eq!(
        NAK_INACTIVE,
        "agent stopped or disconnected while waiting for the start screen"
    );
    assert_eq!(NOT_READY_MARKER, "not on the start screen");

    let re = server_no_retry_regex();
    assert!(re.is_match(NAK_BUSY));
    assert!(re.is_match(NAK_INACTIVE));
    assert!(re.is_match("Booth is NOT ON THE START SCREEN"));
    // A walk-up session is the booth's state, not the guest's: no retry charged (server K9).
    assert!(re.is_match(NAK_LOCAL_SESSION));
}

/// The config-fault regex in `QueueService.onAgentAck`, compiled here as-is.
fn server_config_fault_regex() -> regex_lite::Regex {
    let queue = server_file("src/queue/queueService.ts");
    let line = queue
        .lines()
        .find(|l| l.contains("Incorrect password") && l.contains(".test(reason)"))
        .expect("config-fault regex line in queueService.ts");
    let pattern = &line[line.find('/').unwrap() + 1..line.find("/i.test").unwrap()];
    regex_lite::Regex::new(&format!("(?i){pattern}")).unwrap()
}

/// dslrBooth not running must hold the queue, not fail the guest (audit N1):
/// the real NAK text for a closed port takes the server's config-fault path.
#[tokio::test]
async fn a_closed_dslrbooth_port_takes_the_servers_config_fault_path() {
    let port = {
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        l.local_addr().unwrap().port()
    };
    let result = agent_core::dslrbooth::DslrBoothClient::new(port, "pw".into())
        .start_session("print")
        .await;
    assert!(
        server_config_fault_regex().is_match(&result.error_message),
        "{}",
        result.error_message
    );
}
