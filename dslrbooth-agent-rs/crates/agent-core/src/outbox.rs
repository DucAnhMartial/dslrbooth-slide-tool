//! Durable JSONL outbox of events not yet acknowledged by the server
//! (port of `src/outbox.ts`, same file format: one event object per line,
//! `{"_acked":"<id>"}` lines for acknowledgements).

use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::PathBuf;

use serde_json::Value;
use tracing::{error, warn};

const MAX_AGE_MS: i64 = 24 * 60 * 60 * 1000;
const COMPACT_AFTER_ACKS: usize = 100;

pub type Clock = Box<dyn Fn() -> i64 + Send + Sync>;

pub struct EventOutbox {
    path: PathBuf,
    now: Clock,
    acked: HashSet<String>,
    ack_lines: usize,
}

enum Line {
    Event(Value),
    Acked(String),
}

fn event_id(event: &Value) -> &str {
    event["event_id"].as_str().unwrap_or_default()
}

impl EventOutbox {
    pub fn open(path: PathBuf, now: Clock) -> Self {
        if let Some(dir) = path.parent() {
            if let Err(e) = fs::create_dir_all(dir) {
                error!("Event outbox directory could not be created: {e}");
            }
        }
        let mut outbox = Self {
            path,
            now,
            acked: HashSet::new(),
            ack_lines: 0,
        };
        for line in outbox.scan() {
            if let Line::Acked(id) = line {
                outbox.acked.insert(id);
                outbox.ack_lines += 1;
            }
        }
        outbox
    }

    fn append_line(&self, line: &str) -> io::Result<()> {
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)?;
        file.write_all(format!("{line}\n").as_bytes())?;
        // Durable before the event goes on the wire: a power cut must not
        // lose an event the server never acked.
        file.sync_all()
    }

    pub fn append(&mut self, event: &Value) {
        if let Err(e) = self.append_line(&event.to_string()) {
            error!("Event outbox append failed: {e}");
        }
    }

    pub fn mark_acked(&mut self, id: &str) {
        if !self.acked.insert(id.to_string()) {
            return;
        }
        self.ack_lines += 1;
        if let Err(e) = self.append_line(&serde_json::json!({ "_acked": id }).to_string()) {
            error!("Event outbox ack write failed: {e}");
        }
        if self.ack_lines >= COMPACT_AFTER_ACKS {
            let events = self.unacked();
            self.compact(&events);
        }
    }

    /// Unacked events younger than 24 h, in file order. Older ones are
    /// dropped with a warning naming them.
    pub fn pending(&mut self) -> Vec<Value> {
        let cutoff = (self.now)() - MAX_AGE_MS;
        let pending = self.unacked();
        let (live, dropped): (Vec<Value>, Vec<Value>) = pending
            .into_iter()
            .partition(|e| e["timestamp"].as_f64().is_none_or(|t| t >= cutoff as f64));
        if !dropped.is_empty() {
            let ids: Vec<&str> = dropped.iter().map(event_id).collect();
            warn!(
                "Event outbox dropped {} unacked event(s) older than 24h: {}",
                ids.len(),
                ids.join(", ")
            );
            self.compact(&live);
        }
        live
    }

    fn unacked(&self) -> Vec<Value> {
        self.scan()
            .into_iter()
            .filter_map(|line| match line {
                Line::Event(e) if !self.acked.contains(event_id(&e)) => Some(e),
                _ => None,
            })
            .collect()
    }

    fn scan(&self) -> Vec<Line> {
        let Ok(text) = fs::read_to_string(&self.path) else {
            return Vec::new();
        };
        let mut lines = Vec::new();
        for raw in text.split('\n').filter(|l| !l.trim().is_empty()) {
            match serde_json::from_str::<Value>(raw) {
                Ok(value) => {
                    if let Some(id) = value.get("_acked").and_then(Value::as_str) {
                        lines.push(Line::Acked(id.to_string()));
                    } else if value.get("event_id").is_some_and(Value::is_string) {
                        lines.push(Line::Event(value));
                    } else {
                        warn!("Event outbox skipped a line without event_id");
                    }
                }
                Err(_) => warn!("Event outbox skipped a corrupt JSONL line"),
            }
        }
        lines
    }

    /// Write-then-rename, fsynced: a crash or power loss mid-write must not
    /// truncate the only copy of unacked events. A refused write or rename
    /// (antivirus/indexer lock on Windows) keeps the original and the acked
    /// set, so the next ack retries.
    fn compact(&mut self, events: &[Value]) {
        let tmp = PathBuf::from(format!("{}.tmp", self.path.display()));
        let content: String = events.iter().map(|e| format!("{e}\n")).collect();
        let result = (|| -> io::Result<()> {
            let mut file = fs::File::create(&tmp)?;
            file.write_all(content.as_bytes())?;
            file.sync_all()?;
            drop(file);
            fs::rename(&tmp, &self.path)
        })();
        if let Err(e) = result {
            warn!("Event outbox compaction skipped: {e}");
            return;
        }
        self.acked.clear();
        self.ack_lines = 0;
    }
}
