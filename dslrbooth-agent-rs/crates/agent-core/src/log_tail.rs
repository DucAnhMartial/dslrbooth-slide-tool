//! Tails the file the logger writes, for the window's log pane (port of
//! `src/electron/logTail.ts`). Masks every stored secret defensively: the
//! logger never writes them, but the pane is a new place they could show.

use std::collections::VecDeque;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;

use chrono::NaiveDate;

use crate::logging::{base_file_name, newest_file_name};

pub const SECRET_MASK: &str = "***MASKED***";
const BUFFER_CAP: usize = 500;
const BYTES_PER_POLL: u64 = 64 * 1024;

pub struct LogTail {
    dir: PathBuf,
    current: Option<String>,
    offset: u64,
    partial: Vec<u8>,
    buffer: VecDeque<String>,
}

fn mask(line: &str, secrets: &[String]) -> String {
    secrets
        .iter()
        .filter(|s| !s.is_empty())
        .fold(line.to_string(), |acc, s| {
            acc.replace(s.as_str(), SECRET_MASK)
        })
}

impl LogTail {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            current: None,
            offset: 0,
            partial: Vec::new(),
            buffer: VecDeque::new(),
        }
    }

    /// Reads what was appended since the last poll; returns the new complete
    /// lines, masked. `today` is the local date the logger names files by.
    pub fn poll(&mut self, today: NaiveDate, secrets: &[String]) -> Vec<String> {
        let (name, _) = newest_file_name(&self.dir, &base_file_name(today));
        if self.current.as_deref() != Some(&name) {
            self.current = Some(name.clone());
            self.offset = 0;
            self.partial.clear();
        }
        let Ok(mut file) = File::open(self.dir.join(&name)) else {
            return Vec::new();
        };
        let Ok(size) = file.metadata().map(|m| m.len()) else {
            return Vec::new();
        };
        if size < self.offset {
            self.offset = 0;
            self.partial.clear();
        }
        if size == self.offset {
            return Vec::new();
        }
        let take = (size - self.offset).min(BYTES_PER_POLL);
        let mut chunk = vec![0; take as usize];
        if file.seek(SeekFrom::Start(self.offset)).is_err() || file.read_exact(&mut chunk).is_err()
        {
            return Vec::new();
        }
        self.offset += take;
        self.partial.extend_from_slice(&chunk);

        let mut lines = Vec::new();
        while let Some(end) = self.partial.iter().position(|b| *b == b'\n') {
            let raw: Vec<u8> = self.partial.drain(..=end).collect();
            let text = String::from_utf8_lossy(&raw[..end]);
            let line = mask(text.strip_suffix('\r').unwrap_or(&text), secrets);
            self.buffer.push_back(line.clone());
            if self.buffer.len() > BUFFER_CAP {
                self.buffer.pop_front();
            }
            lines.push(line);
        }
        lines
    }

    /// The retained lines, oldest first.
    pub fn recent(&self) -> Vec<String> {
        self.buffer.iter().cloned().collect()
    }
}
