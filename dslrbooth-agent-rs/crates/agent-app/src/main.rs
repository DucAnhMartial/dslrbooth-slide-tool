//! The Tauri shell around agent-core: window, tray, close-to-tray, single
//! instance, start with Windows, and the commands the UI calls. Everything
//! the relay does lives in agent-core.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod secrets;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use agent_core::agent::AgentStatus;
use agent_core::config_store::{decrypt_electron_secret, ConfigStore};
use agent_core::desktop::Desktop;
use agent_core::log_tail::LogTail;
use serde_json::Value;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tracing::{info, warn};

type Shared = Arc<Desktop>;

/// `%APPDATA%\dslrbooth-agent`: the folder the Electron build used, so logs
/// and the event outbox carry over as they are.
fn user_data_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("dslrbooth-agent")
}

fn find_legacy_env(data_dir: &Path) -> Option<PathBuf> {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf));
    [
        exe_dir,
        std::env::current_dir().ok(),
        Some(data_dir.to_path_buf()),
    ]
    .into_iter()
    .flatten()
    .map(|d| d.join(".env"))
    .find(|p| p.exists())
}

/// First run of the Rust build on a booth that ran the Electron one: carry
/// its config.json over (the Electron file stays as it is for a rollback).
fn import_electron(store: &ConfigStore, data_dir: &Path) {
    let electron = data_dir.join("config.json");
    if !store.is_first_run() || !electron.exists() {
        return;
    }
    let key = std::fs::read_to_string(data_dir.join("Local State"))
        .map_err(|e| e.to_string())
        .and_then(|text| secrets::electron_key(&text));
    let decrypt = |ct: &str| match &key {
        Ok(k) => decrypt_electron_secret(k, ct),
        Err(e) => Err(e.clone()),
    };
    match store.import_electron(&electron, &decrypt) {
        Ok(unreadable) if unreadable.is_empty() => {
            info!("Imported the Electron build's configuration")
        }
        Ok(unreadable) => warn!(
            "Imported the Electron build's configuration, but could not read {}; retype it in Settings",
            unreadable.join(", ")
        ),
        Err(e) => warn!("Could not import the Electron build's configuration: {e}"),
    }
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn tooltip(running: bool) -> &'static str {
    if running {
        "dslrBooth Agent — đang chạy"
    } else {
        "dslrBooth Agent — đã dừng"
    }
}

#[tauri::command]
fn config_get(d: State<'_, Shared>) -> Value {
    d.config_get()
}
#[tauri::command]
async fn config_set(d: State<'_, Shared>, patch: Value) -> Result<Value, ()> {
    Ok(d.config_set(patch).await)
}
#[tauri::command]
fn config_import_legacy(d: State<'_, Shared>) -> Value {
    d.config_import_legacy()
}
#[tauri::command]
async fn agent_start(d: State<'_, Shared>) -> Result<Value, ()> {
    Ok(d.agent_start().await)
}
#[tauri::command]
async fn agent_stop(d: State<'_, Shared>) -> Result<Value, ()> {
    Ok(d.agent_stop().await)
}
#[tauri::command]
async fn agent_status(d: State<'_, Shared>) -> Result<AgentStatus, ()> {
    Ok(d.agent_status().await)
}
#[tauri::command]
fn log_recent(tail: State<'_, Arc<std::sync::Mutex<LogTail>>>) -> Vec<String> {
    tail.lock().map(|t| t.recent()).unwrap_or_default()
}
#[tauri::command]
fn log_folder(dir: State<'_, LogDir>) -> String {
    dir.0.to_string_lossy().into_owned()
}
#[tauri::command]
fn preferences_get(d: State<'_, Shared>) -> Value {
    d.preferences_get()
}
#[tauri::command]
async fn preferences_set(d: State<'_, Shared>, patch: Value) -> Result<Value, ()> {
    Ok(d.preferences_set(patch).await)
}

struct LogDir(PathBuf);

fn main() {
    let data_dir = user_data_dir();
    let log_dir = data_dir.join("logs");
    let logs = agent_core::logging::init(&log_dir, "info");
    info!("=== dslrBooth Agent starting ===");

    tauri::Builder::default()
        // Registered first: a second launch would fight the first for the trigger port.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_main(app)
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(move |app| {
            let handle = app.handle().clone();
            let store = ConfigStore::new(
                data_dir.join("config-rs.json"),
                Box::new(secrets::Dpapi),
                find_legacy_env(&data_dir),
            );
            import_electron(&store, &data_dir);

            let show = MenuItem::with_id(app, "show", "Hiện cửa sổ", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Thoát hẳn", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let tray = TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().cloned().expect("bundle icon"))
                .tooltip(tooltip(false))
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main(app),
                    "quit" => {
                        let app = app.clone();
                        tauri::async_runtime::spawn(async move {
                            app.state::<Shared>().agent_stop().await;
                            app.exit(0);
                        });
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            let push_app = handle.clone();
            let login_app = handle.clone();
            let desktop = Arc::new(Desktop::new(
                store,
                log_dir.clone(),
                Arc::new(move |status: AgentStatus| {
                    let _ = tray.set_tooltip(Some(tooltip(status.running)));
                    let _ = push_app.emit("agent-status", status);
                }),
                Arc::new(move |level: &str| logs.set_level(level)),
                Box::new(move |on| {
                    let launcher = login_app.autolaunch();
                    let result = if on {
                        launcher.enable()
                    } else {
                        launcher.disable()
                    };
                    if let Err(e) = result {
                        warn!("Could not change start with Windows: {e}");
                    }
                }),
            ));
            app.manage(desktop.clone());
            app.manage(LogDir(log_dir.clone()));

            // Keep the login item in line with the stored preference (on by default).
            let wanted = desktop.preferences_get()["startWithWindows"] == true;
            if handle.autolaunch().is_enabled().unwrap_or(!wanted) != wanted {
                let launcher = handle.autolaunch();
                let _ = if wanted {
                    launcher.enable()
                } else {
                    launcher.disable()
                };
            }

            // The log pane: tail the file the logger writes, masked.
            let tail = Arc::new(std::sync::Mutex::new(LogTail::new(log_dir.clone())));
            app.manage(tail.clone());
            let (tail_app, tail_desktop) = (handle.clone(), desktop.clone());
            tauri::async_runtime::spawn(async move {
                loop {
                    let today = chrono::Local::now().date_naive();
                    let lines = tail
                        .lock()
                        .map(|mut t| t.poll(today, &tail_desktop.mask_secrets()))
                        .unwrap_or_default();
                    for line in lines {
                        let _ = tail_app.emit("log-line", line);
                    }
                    tokio::time::sleep(Duration::from_secs(1)).await;
                }
            });

            tauri::async_runtime::spawn(async move {
                desktop.maybe_auto_start().await;
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window must never stop the relay: hide to the tray.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            config_get,
            config_set,
            config_import_legacy,
            agent_start,
            agent_stop,
            agent_status,
            log_recent,
            log_folder,
            preferences_get,
            preferences_set
        ])
        .run(tauri::generate_context!())
        .expect("error while running the dslrBooth Agent");
}
