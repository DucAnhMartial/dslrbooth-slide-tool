//! The next-guest display window: Microsoft Edge in kiosk mode on
//! `http://127.0.0.1:<port>/display`, closed with taskkill before a session
//! starts so dslrBooth gets the screen back (port of `src/display/launcher.ts`).
//! Windows only at runtime; a no-op elsewhere.

use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use tracing::{debug, error, info, warn};

static DISPLAY: Mutex<Option<Child>> = Mutex::new(None);

fn edge_path() -> Option<PathBuf> {
    ["PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"]
        .iter()
        .filter_map(std::env::var_os)
        .map(|base| {
            PathBuf::from(base)
                .join("Microsoft")
                .join("Edge")
                .join("Application")
                .join("msedge.exe")
        })
        .find(|p| p.exists())
}

pub fn open_display_window(port: u16) {
    if !cfg!(windows) {
        debug!("Display auto-open skipped: Windows only");
        return;
    }
    let url = format!("http://127.0.0.1:{port}/display");
    let Some(edge) = edge_path() else {
        error!("Microsoft Edge not found; cannot safely show and auto-hide the guest display");
        return;
    };
    let mut slot = DISPLAY.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(child) = slot.as_mut() {
        if matches!(child.try_wait(), Ok(None)) {
            return;
        }
    }
    let profile = std::env::var_os("TEMP")
        .map(PathBuf::from)
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_default()
        .join("dslrbooth-agent-display");
    let spawned = Command::new(edge)
        .args([
            "--kiosk",
            &url,
            "--edge-kiosk-type=fullscreen",
            "--no-first-run",
            &format!("--user-data-dir={}", profile.display()),
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    match spawned {
        Ok(child) => {
            *slot = Some(child);
            info!("Display opened in Edge kiosk mode: {url}");
        }
        Err(e) => error!("Failed to auto-open display: {e}"),
    }
}

pub async fn close_display_window() {
    let child = DISPLAY.lock().unwrap_or_else(|e| e.into_inner()).take();
    let Some(mut child) = child.filter(|_| cfg!(windows)) else {
        return;
    };
    // Edge already exited: its PID may be reused, and `/T /F` would kill someone else's tree.
    if matches!(child.try_wait(), Ok(Some(_))) {
        return;
    }
    // `child` stays alive (handle held) until taskkill is done, so the PID cannot be recycled meanwhile.
    let pid = child.id();
    let status = tokio::process::Command::new("taskkill.exe")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await;
    match status {
        Ok(_) => info!("Display hidden; returning control to dslrBooth"),
        Err(e) => warn!("Failed to close display window: {e}"),
    }
    drop(child);
}
