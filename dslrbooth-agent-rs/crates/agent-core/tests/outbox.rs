//! Ported from dslrbooth-agent/test/outbox.test.ts.

mod common;

use std::fs;
use std::path::PathBuf;

use agent_core::outbox::EventOutbox;
use serde_json::{json, Value};

const NOW: i64 = 2_000_000_000;
const DAY: i64 = 24 * 60 * 60 * 1000;

fn event(id: &str, timestamp: i64) -> Value {
    json!({"type": "event", "event_id": id, "event": "file_upload", "timestamp": timestamp})
}

fn setup() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("logs").join("outbox.jsonl");
    (dir, file)
}

fn open(file: &std::path::Path) -> EventOutbox {
    EventOutbox::open(file.to_path_buf(), Box::new(|| NOW))
}

fn ids(events: &[Value]) -> Vec<String> {
    events
        .iter()
        .map(|e| e["event_id"].as_str().unwrap().to_string())
        .collect()
}

#[test]
fn roundtrips_appended_events_in_file_order_with_the_ts_line_format() {
    let (_d, file) = setup();
    let mut outbox = open(&file);
    outbox.append(&event("one", NOW));
    outbox.append(&event("two", NOW));
    assert_eq!(ids(&open(&file).pending()), ["one", "two"]);
    let text = fs::read_to_string(&file).unwrap();
    assert_eq!(
        text.lines().next().unwrap(),
        r#"{"type":"event","event_id":"one","event":"file_upload","timestamp":2000000000}"#
    );
}

#[test]
fn persists_acknowledgements_across_restart() {
    let (_d, file) = setup();
    let mut outbox = open(&file);
    outbox.append(&event("one", NOW));
    outbox.append(&event("two", NOW));
    outbox.mark_acked("one");
    assert!(fs::read_to_string(&file)
        .unwrap()
        .contains("{\"_acked\":\"one\"}\n"));
    assert_eq!(ids(&open(&file).pending()), ["two"]);
}

#[test]
fn compacts_after_one_hundred_acknowledgements_via_tmp_and_rename() {
    let (_d, file) = setup();
    let mut outbox = open(&file);
    for i in 0..101 {
        outbox.append(&event(&format!("evt-{i}"), NOW));
    }
    for i in 0..100 {
        outbox.mark_acked(&format!("evt-{i}"));
    }
    assert_eq!(ids(&outbox.pending()), ["evt-100"]);
    assert!(!fs::read_to_string(&file).unwrap().contains("_acked"));
    assert!(!file.with_extension("jsonl.tmp").exists());
    assert_eq!(ids(&open(&file).pending()), ["evt-100"]);
}

#[test]
fn drops_entries_older_than_24_hours_and_warns_with_count_and_ids() {
    let (logs, _g) = common::capture();
    let (_d, file) = setup();
    let mut outbox = open(&file);
    outbox.append(&event("expired-1", NOW - DAY - 1));
    outbox.append(&event("expired-2", NOW - 25 * 60 * 60 * 1000));
    outbox.append(&event("live", NOW));
    assert_eq!(ids(&outbox.pending()), ["live"]);
    assert!(!fs::read_to_string(&file).unwrap().contains("expired"));
    assert_eq!(
        logs.count("Event outbox dropped 2 unacked event(s) older than 24h: expired-1, expired-2"),
        1
    );
}

#[test]
fn skips_corrupt_lines_without_losing_valid_replay_order() {
    let (logs, _g) = common::capture();
    let (_d, file) = setup();
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(
        &file,
        format!(
            "{}\nnot-json\n{{\"no\":\"id\"}}\n{}\n",
            event("one", NOW),
            event("two", NOW)
        ),
    )
    .unwrap();
    assert_eq!(ids(&open(&file).pending()), ["one", "two"]);
    assert!(logs.count("Event outbox skipped a corrupt JSONL line") >= 1);
    assert!(logs.count("Event outbox skipped a line without event_id") >= 1);
}

#[test]
fn survives_a_compaction_the_filesystem_refuses_no_panic_a_warning_nothing_lost() {
    let (logs, _g) = common::capture();
    let (_d, file) = setup();
    let mut outbox = open(&file);
    for i in 0..101 {
        outbox.append(&event(&format!("evt-{i}"), NOW));
    }
    // A directory squatting on the temp path makes the compaction fail the
    // way a locked file does on Windows: the original must stay intact.
    let tmp = PathBuf::from(format!("{}.tmp", file.display()));
    fs::create_dir_all(tmp.join("locked")).unwrap();
    for i in 0..100 {
        outbox.mark_acked(&format!("evt-{i}"));
    }
    assert!(logs.count("Event outbox compaction skipped:") >= 1);
    assert_eq!(ids(&outbox.pending()), ["evt-100"]);
    assert_eq!(ids(&open(&file).pending()), ["evt-100"]);
}
