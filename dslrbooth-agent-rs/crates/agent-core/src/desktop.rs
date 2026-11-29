//! What the window's buttons call (port of `src/electron/ipcHandlers.ts`).
//! Platform-free: the shell injects status push, log level and login item.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde_json::{json, Map, Value};
use tokio::task::JoinHandle;
use tracing::warn;

use crate::agent::{Agent, AgentOptions, AgentStatus};
use crate::config::FieldErrors;
use crate::config_store::ConfigStore;
use crate::live_config::{is_safe_agent_config_field, SafeAgentConfig};

pub type StatusPush = Arc<dyn Fn(AgentStatus) + Send + Sync>;
pub type LevelSet = Arc<dyn Fn(&str) + Send + Sync>;
pub type LoginItem = Box<dyn Fn(bool) + Send + Sync>;

struct Running {
    agent: Agent,
    pusher: JoinHandle<()>,
}

pub struct Desktop {
    store: ConfigStore,
    log_dir: PathBuf,
    push_status: StatusPush,
    set_level: LevelSet,
    set_login_item: LoginItem,
    /// Held across a whole start/stop, so a launch auto-start and a click
    /// cannot build two relays racing for the trigger port.
    running: tokio::sync::Mutex<Option<Running>>,
    mask: Mutex<Vec<String>>,
}

fn errors(e: FieldErrors) -> Value {
    json!({"ok": false, "errors": e})
}

fn as_patch(v: Value) -> Map<String, Value> {
    match v {
        Value::Object(m) => m,
        _ => Map::new(),
    }
}

impl Desktop {
    pub fn new(
        store: ConfigStore,
        log_dir: PathBuf,
        push_status: StatusPush,
        set_level: LevelSet,
        set_login_item: LoginItem,
    ) -> Self {
        let desktop = Self {
            store,
            log_dir,
            push_status,
            set_level,
            set_login_item,
            running: tokio::sync::Mutex::new(None),
            mask: Mutex::new(Vec::new()),
        };
        desktop.refresh_mask();
        desktop
    }

    pub fn store(&self) -> &ConfigStore {
        &self.store
    }

    fn refresh_mask(&self) {
        let secrets = match self.store.build_config() {
            Ok(c) => vec![c.extension_service_ws_token, c.dslr_booth_password],
            Err(_) => Vec::new(),
        };
        *self.mask.lock().unwrap_or_else(|e| e.into_inner()) = secrets;
    }

    /// The stored secrets, for masking the log pane.
    pub fn mask_secrets(&self) -> Vec<String> {
        self.mask.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn config_get(&self) -> Value {
        self.store.snapshot()
    }

    pub async fn config_set(&self, patch: Value) -> Value {
        let patch = as_patch(patch);
        if let Err(e) = self.store.apply_patch(&patch) {
            return errors(e);
        }
        self.refresh_mask();
        let mut restart_required = false;
        if let Some(running) = self.running.lock().await.as_ref() {
            let safe: Vec<&String> = patch
                .keys()
                .filter(|k| is_safe_agent_config_field(k))
                .collect();
            if !safe.is_empty() {
                if let Ok(c) = self.store.build_config() {
                    let all = json!({
                        "logLevel": c.log_level,
                        "autoOpenDisplay": c.auto_open_display,
                        "dslrBoothApiPort": c.dslr_booth_api_port,
                        "dslrBoothPassword": c.dslr_booth_password,
                    });
                    let subset: Map<String, Value> = safe
                        .iter()
                        .map(|k| ((*k).clone(), all[k.as_str()].clone()))
                        .collect();
                    // The same LiveConfig::apply the wire uses.
                    running.agent.live().apply(&Value::Object(subset));
                    (self.push_status)(running.agent.status());
                }
            }
            restart_required = patch.keys().any(|k| !is_safe_agent_config_field(k));
        }
        json!({"ok": true, "restartRequired": restart_required})
    }

    pub fn config_import_legacy(&self) -> Value {
        let result = self.store.import_legacy();
        self.refresh_mask();
        match result {
            Ok((snapshot, fields)) => {
                json!({"ok": true, "snapshot": snapshot, "importedFields": fields})
            }
            Err(e) => errors(e),
        }
    }

    pub async fn agent_start(&self) -> Value {
        let mut running = self.running.lock().await;
        if running.as_ref().is_some_and(|r| r.agent.is_running()) {
            return json!({"ok": true});
        }
        let mut config = match self.store.build_config() {
            Ok(c) => c,
            Err(e) => {
                let listed: Vec<String> = e
                    .iter()
                    .map(|(k, v)| format!("{k}: {}", v.as_str().unwrap_or_default()))
                    .collect();
                warn!(
                    "Start refused: the stored configuration is not usable — {}",
                    listed.join("; ")
                );
                return errors(e);
            }
        };
        // A previous failed start leaves a half-built relay; release it first.
        if let Some(old) = running.take() {
            old.agent.stop().await;
            old.pusher.abort();
        }
        // The outbox and logs live in the per-user directory, never beside the exe.
        config.log_dir = self.log_dir.to_string_lossy().into_owned();
        (self.set_level)(&config.log_level);
        let set_level = self.set_level.clone();
        let agent = Agent::new(
            config,
            AgentOptions {
                on_log_level: Some(Box::new(move |level| set_level(level))),
                ..Default::default()
            },
        );
        let mut rx = agent.subscribe();
        let push = self.push_status.clone();
        let pusher = tokio::spawn(async move {
            while rx.changed().await.is_ok() {
                let status = rx.borrow_and_update().clone();
                push(status);
            }
        });
        agent.start().await;
        (self.push_status)(agent.status());
        let ok = agent.is_running();
        let error = agent.status().last_error;
        *running = Some(Running { agent, pusher });
        if ok {
            return json!({"ok": true});
        }
        let error =
            error.unwrap_or_else(|| "The relay did not start, for an unrecorded reason.".into());
        warn!("Start failed: {error}");
        json!({"ok": false, "error": error})
    }

    pub async fn agent_stop(&self) -> Value {
        if let Some(old) = self.running.lock().await.take() {
            old.agent.stop().await;
            old.pusher.abort();
        }
        (self.push_status)(AgentStatus::idle());
        json!({"ok": true})
    }

    pub async fn agent_status(&self) -> AgentStatus {
        match self.running.lock().await.as_ref() {
            Some(r) => r.agent.status(),
            None => AgentStatus::idle(),
        }
    }

    /// The live remote-tunable values of the running relay, if any.
    pub async fn live_snapshot(&self) -> Option<SafeAgentConfig> {
        self.running
            .lock()
            .await
            .as_ref()
            .map(|r| r.agent.live().snapshot())
    }

    pub fn preferences_get(&self) -> Value {
        self.store.preferences()
    }

    pub async fn preferences_set(&self, patch: Value) -> Value {
        let patch = as_patch(patch);
        match self.store.set_preferences(&patch) {
            Err(e) => errors(e),
            Ok(()) => {
                // The only place a startup entry is written.
                if let Some(on) = patch.get("startWithWindows").and_then(Value::as_bool) {
                    (self.set_login_item)(on);
                }
                json!({"ok": true})
            }
        }
    }

    /// On launch: start only with a complete config and the preference on.
    pub async fn maybe_auto_start(&self) -> bool {
        if self.store.build_config().is_ok() && self.store.start_relay_on_launch() {
            self.agent_start().await;
            return true;
        }
        false
    }
}
