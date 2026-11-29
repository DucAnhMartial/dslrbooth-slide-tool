//! Logging: `<ISO timestamp> [LEVEL]: message` lines (winston's format) to the
//! console and to `<dir>/app-YYYY-MM-DD.log`, rolled to `.log.1`, `.log.2`…
//! at 10 MB, pruned after 14 days, level reloadable at runtime.
//!
//! shortcut: finished files are not gzipped as winston's zippedArchive did;
//! add it if 14 days of logs ever outgrow the booth PC's disk.

use std::fmt;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use chrono::{Local, NaiveDate};
use tracing::level_filters::LevelFilter;
use tracing::{Event, Level, Subscriber};
use tracing_subscriber::fmt::format::Writer;
use tracing_subscriber::fmt::{FmtContext, FormatEvent, FormatFields, MakeWriter};
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::registry::LookupSpan;
use tracing_subscriber::reload;
use tracing_subscriber::util::SubscriberInitExt;

pub struct LineFormat;

fn level_name(level: &Level) -> &'static str {
    match *level {
        Level::ERROR => "ERROR",
        Level::WARN => "WARN",
        Level::INFO => "INFO",
        Level::DEBUG => "DEBUG",
        Level::TRACE => "SILLY",
    }
}

impl<S, N> FormatEvent<S, N> for LineFormat
where
    S: Subscriber + for<'a> LookupSpan<'a>,
    N: for<'a> FormatFields<'a> + 'static,
{
    fn format_event(
        &self,
        ctx: &FmtContext<'_, S, N>,
        mut writer: Writer<'_>,
        event: &Event<'_>,
    ) -> fmt::Result {
        let ts = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%S%.3fZ");
        write!(writer, "{ts} [{}]: ", level_name(event.metadata().level()))?;
        ctx.field_format().format_fields(writer.by_ref(), event)?;
        writeln!(writer)
    }
}

/// Winston's npm level names onto tracing's five. Unknown names mean info.
pub fn level_filter(level: &str) -> LevelFilter {
    match level {
        "error" => LevelFilter::ERROR,
        "warn" => LevelFilter::WARN,
        "http" | "verbose" | "debug" => LevelFilter::DEBUG,
        "silly" => LevelFilter::TRACE,
        _ => LevelFilter::INFO,
    }
}

pub fn base_file_name(date: NaiveDate) -> String {
    format!("app-{}.log", date.format("%Y-%m-%d"))
}

/// The live file for `base`: the highest-numbered plain one (`base`,
/// `base.1`, … compared numerically; `.gz` and other suffixes ignored).
pub fn newest_file_name(dir: &Path, base: &str) -> (String, u32) {
    let mut best = (base.to_string(), 0);
    let Ok(entries) = fs::read_dir(dir) else {
        return best;
    };
    for name in entries
        .flatten()
        .filter_map(|e| e.file_name().into_string().ok())
    {
        let Some(rest) = name.strip_prefix(base) else {
            continue;
        };
        let n = match rest.strip_prefix('.') {
            Some(digits) if !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()) => {
                digits.parse().unwrap_or(0)
            }
            _ => continue,
        };
        if n > best.1 {
            best = (name, n);
        }
    }
    best
}

struct Current {
    date: NaiveDate,
    index: u32,
    file: File,
    size: u64,
}

struct Rolling {
    dir: PathBuf,
    max_bytes: u64,
    keep: Duration,
    current: Option<Current>,
}

#[derive(Clone)]
pub struct RollingFile(Arc<Mutex<Rolling>>);

impl RollingFile {
    pub fn new(dir: PathBuf, max_bytes: u64, keep_days: u64) -> Self {
        Self(Arc::new(Mutex::new(Rolling {
            dir,
            max_bytes,
            keep: Duration::from_secs(keep_days * 24 * 3600),
            current: None,
        })))
    }

    pub fn writer(&self) -> RollingWriter {
        RollingWriter(self.0.clone())
    }
}

impl Rolling {
    fn path(&self, date: NaiveDate, index: u32) -> PathBuf {
        let base = base_file_name(date);
        self.dir.join(if index == 0 {
            base
        } else {
            format!("{base}.{index}")
        })
    }

    fn open(&mut self, date: NaiveDate, index: u32) -> io::Result<()> {
        fs::create_dir_all(&self.dir)?;
        let path = self.path(date, index);
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        let size = file.metadata()?.len();
        self.current = Some(Current {
            date,
            index,
            file,
            size,
        });
        Ok(())
    }

    fn prune(&self) {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return;
        };
        let cutoff = SystemTime::now() - self.keep;
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let old = entry
                .metadata()
                .and_then(|m| m.modified())
                .is_ok_and(|t| t < cutoff);
            if name.starts_with("app-") && name.contains(".log") && old {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    fn write(&mut self, buf: &[u8]) -> io::Result<()> {
        let today = Local::now().date_naive();
        if self.current.as_ref().is_none_or(|c| c.date != today) {
            let (_, index) = newest_file_name(&self.dir, &base_file_name(today));
            self.open(today, index)?;
            self.prune();
        }
        let current = self.current.as_ref().expect("opened above");
        if current.size > 0 && current.size + buf.len() as u64 > self.max_bytes {
            let next = current.index + 1;
            self.open(today, next)?;
        }
        let current = self.current.as_mut().expect("opened above");
        current.file.write_all(buf)?;
        current.size += buf.len() as u64;
        Ok(())
    }
}

pub struct RollingWriter(Arc<Mutex<Rolling>>);

impl Write for RollingWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .write(buf)?;
        Ok(buf.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl<'a> MakeWriter<'a> for RollingFile {
    type Writer = RollingWriter;
    fn make_writer(&'a self) -> Self::Writer {
        self.writer()
    }
}

/// Changes the process log level at runtime.
#[derive(Clone)]
pub struct LogHandle(reload::Handle<LevelFilter, tracing_subscriber::Registry>);

impl LogHandle {
    pub fn set_level(&self, level: &str) {
        let _ = self.0.modify(|f| *f = level_filter(level));
    }
}

/// Installs the process-wide subscriber: console + rolling file under `dir`.
pub fn init(dir: &Path, level: &str) -> LogHandle {
    let (filter, handle) = reload::Layer::new(level_filter(level));
    let file = RollingFile::new(dir.to_path_buf(), 10 * 1024 * 1024, 14);
    let _ = tracing_subscriber::registry()
        .with(filter)
        .with(
            tracing_subscriber::fmt::layer()
                .event_format(LineFormat)
                .with_writer(io::stdout),
        )
        .with(
            tracing_subscriber::fmt::layer()
                .event_format(LineFormat)
                .with_writer(file),
        )
        .try_init();
    LogHandle(handle)
}
