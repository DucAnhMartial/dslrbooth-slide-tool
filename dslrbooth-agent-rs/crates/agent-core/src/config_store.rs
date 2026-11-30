//! The per-user JSON configuration store (port of
//! `src/electron/configStore.ts` + `envImport.ts`), same v1 schema, plus the
//! one-time carry-over of the Electron build's own `config.json`.
//!
//! The platform key store arrives as a `SecretEncryptor` (DPAPI on Windows),
//! so this file stays testable anywhere.

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tracing::warn;

use crate::config::{
    config_values_from_env, parse_config_values, Config, ConfigValues, FieldErrors,
    DEFAULT_DSLRBOOTH_API_PORT, DEFAULT_TRIGGER_SERVER_PORT,
};

pub trait SecretEncryptor: Send + Sync {
    fn is_available(&self) -> bool;
    /// Returns a string safe to embed in JSON.
    fn encrypt(&self, plaintext: &str) -> Result<String, String>;
    fn decrypt(&self, ciphertext: &str) -> Result<String, String>;
}

/// The eight fields the settings form may write.
pub const CONFIG_FIELDS: [&str; 8] = [
    "extensionServiceWsUrl",
    "extensionServiceWsToken",
    "dslrBoothApiPort",
    "dslrBoothPassword",
    "triggerServerPort",
    "logLevel",
    "logDir",
    "autoOpenDisplay",
];
const SECRET_FIELDS: [&str; 2] = ["extensionServiceWsToken", "dslrBoothPassword"];
const PREFERENCE_FIELDS: [&str; 2] = ["startWithWindows", "startRelayOnLaunch"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StoredSecret {
    pub value: String,
    pub wrapped: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Secrets {
    pub extension_service_ws_token: Option<StoredSecret>,
    pub dslr_booth_password: Option<StoredSecret>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Preferences {
    pub start_with_windows: bool,
    pub start_relay_on_launch: bool,
}

/// Both on: a booth machine should start itself without being asked.
const DEFAULT_PREFERENCES: Preferences = Preferences {
    start_with_windows: true,
    start_relay_on_launch: true,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigFileV1 {
    pub version: u32,
    pub extension_service_ws_url: String,
    pub dslr_booth_api_port: i64,
    pub trigger_server_port: i64,
    pub log_level: String,
    pub log_dir: String,
    pub auto_open_display: bool,
    pub secrets: Secrets,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preferences: Option<Preferences>,
}

fn empty_doc() -> ConfigFileV1 {
    ConfigFileV1 {
        version: 1,
        extension_service_ws_url: String::new(),
        dslr_booth_api_port: DEFAULT_DSLRBOOTH_API_PORT.into(),
        trigger_server_port: DEFAULT_TRIGGER_SERVER_PORT.into(),
        log_level: "info".into(),
        log_dir: "logs".into(),
        auto_open_display: true,
        secrets: Secrets::default(),
        preferences: Some(DEFAULT_PREFERENCES),
    }
}

fn error_map(pairs: impl IntoIterator<Item = (String, String)>) -> FieldErrors {
    pairs
        .into_iter()
        .map(|(k, v)| (k, Value::String(v)))
        .collect()
}

pub struct ConfigStore {
    path: PathBuf,
    encryptor: Box<dyn SecretEncryptor>,
    legacy_env_path: Option<PathBuf>,
}

impl ConfigStore {
    pub fn new(
        path: PathBuf,
        encryptor: Box<dyn SecretEncryptor>,
        legacy_env_path: Option<PathBuf>,
    ) -> Self {
        Self {
            path,
            encryptor,
            legacy_env_path,
        }
    }

    pub fn is_first_run(&self) -> bool {
        !self.path.exists()
    }

    fn read(&self) -> ConfigFileV1 {
        match fs::read_to_string(&self.path) {
            Err(_) => empty_doc(),
            Ok(text) => serde_json::from_str(&text).unwrap_or_else(|e| {
                warn!(
                    "Configuration file is unreadable ({e}); using defaults until the next save."
                );
                empty_doc()
            }),
        }
    }

    fn write(&self, doc: &ConfigFileV1) -> Result<(), String> {
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let text = serde_json::to_string_pretty(doc).map_err(|e| e.to_string())?;
        // tmp + fsync + rename: a power cut mid-save must not leave a corrupt or empty
        // config, which would also skip the one-time Electron import on the next start.
        // Without the fsync the rename can reach disk before the data (audit N6).
        let tmp = self.path.with_extension("json.tmp");
        let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        file.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        drop(file);
        fs::rename(&tmp, &self.path).map_err(|e| e.to_string())
    }

    /// Never set and set-but-unreadable both come back as `None`: an
    /// undecryptable value degrades to "please retype it", never a crash.
    fn load_secret(&self, stored: &Option<StoredSecret>, field: &str) -> Option<String> {
        let stored = stored.as_ref()?;
        if !stored.wrapped {
            return Some(stored.value.clone());
        }
        match self.encryptor.decrypt(&stored.value) {
            Ok(v) => Some(v),
            Err(_) => {
                warn!("Could not decrypt stored {field}; treating it as unset. Retype it in the settings form.");
                None
            }
        }
    }

    fn wrap(&self, plaintext: &str, warn_unavailable: bool) -> StoredSecret {
        if self.encryptor.is_available() {
            if let Ok(value) = self.encryptor.encrypt(plaintext) {
                return StoredSecret {
                    value,
                    wrapped: true,
                };
            }
        }
        if warn_unavailable {
            warn!("Platform key store unavailable; storing configuration secrets unencrypted on disk.");
        }
        StoredSecret {
            value: plaintext.to_string(),
            wrapped: false,
        }
    }

    fn current_values(&self) -> (ConfigFileV1, ConfigValues) {
        let doc = self.read();
        let values = ConfigValues {
            extension_service_ws_url: Some(doc.extension_service_ws_url.clone())
                .filter(|s| !s.is_empty()),
            extension_service_ws_token: self.load_secret(
                &doc.secrets.extension_service_ws_token,
                "extensionServiceWsToken",
            ),
            dslr_booth_api_port: Some(doc.dslr_booth_api_port),
            dslr_booth_password: self
                .load_secret(&doc.secrets.dslr_booth_password, "dslrBoothPassword"),
            trigger_server_port: Some(doc.trigger_server_port),
            log_level: Some(doc.log_level.clone()),
            log_dir: Some(doc.log_dir.clone()),
            auto_open_display: Some(doc.auto_open_display),
            ready_poll_ms: None,
            ready_retry_total_ms: None,
        };
        (doc, values)
    }

    /// The six non-secret values plus presence flags; never a secret.
    pub fn snapshot(&self) -> Value {
        let (doc, values) = self.current_values();
        json!({
            "extensionServiceWsUrl": doc.extension_service_ws_url,
            "dslrBoothApiPort": doc.dslr_booth_api_port,
            "triggerServerPort": doc.trigger_server_port,
            "logLevel": doc.log_level,
            "logDir": doc.log_dir,
            "autoOpenDisplay": doc.auto_open_display,
            "hasExtensionServiceWsToken": values.extension_service_ws_token.is_some(),
            "hasDslrBoothPassword": values.dslr_booth_password.is_some(),
            "isFirstRun": self.is_first_run(),
            "legacyEnvPath": self.legacy_env_path.as_ref().map(|p| p.to_string_lossy().into_owned()),
        })
    }

    pub fn build_config(&self) -> Result<Config, FieldErrors> {
        parse_config_values(&self.current_values().1)
    }

    pub fn apply_patch(&self, patch: &Map<String, Value>) -> Result<(), FieldErrors> {
        let unknown: Vec<(String, String)> = patch
            .keys()
            .filter(|k| !CONFIG_FIELDS.contains(&k.as_str()))
            .map(|k| (k.clone(), format!("Unknown configuration field: {k}")))
            .collect();
        if !unknown.is_empty() {
            return Err(error_map(unknown));
        }
        let (doc, mut v) = self.current_values();
        // A value of the wrong JSON type is handed to the validator as an
        // invalid one (port 0, empty text), so it is reported, not ignored.
        let int = |x: &Value| x.as_i64().unwrap_or(0);
        let text = |x: &Value| x.as_str().unwrap_or_default().to_string();
        for (key, value) in patch {
            match key.as_str() {
                "extensionServiceWsUrl" => v.extension_service_ws_url = Some(text(value)),
                "dslrBoothApiPort" => v.dslr_booth_api_port = Some(int(value)),
                "triggerServerPort" => v.trigger_server_port = Some(int(value)),
                "logLevel" => v.log_level = Some(text(value)),
                "logDir" => v.log_dir = Some(text(value)),
                "autoOpenDisplay" => v.auto_open_display = value.as_bool().or(v.auto_open_display),
                // Absent or empty leaves the stored secret in place.
                secret if SECRET_FIELDS.contains(&secret) => {
                    if let Some(s) = value.as_str().filter(|s| !s.is_empty()) {
                        if secret == "extensionServiceWsToken" {
                            v.extension_service_ws_token = Some(s.to_string());
                        } else {
                            v.dslr_booth_password = Some(s.to_string());
                        }
                    }
                }
                _ => {}
            }
        }
        let config = parse_config_values(&v)?;
        let next = ConfigFileV1 {
            version: 1,
            extension_service_ws_url: config.extension_service_ws_url,
            dslr_booth_api_port: config.dslr_booth_api_port.into(),
            trigger_server_port: config.trigger_server_port.into(),
            log_level: config.log_level,
            log_dir: config.log_dir,
            auto_open_display: config.auto_open_display,
            secrets: Secrets {
                extension_service_ws_token: Some(
                    self.wrap(&config.extension_service_ws_token, true),
                ),
                dslr_booth_password: Some(self.wrap(&config.dslr_booth_password, false)),
            },
            preferences: doc.preferences,
        };
        self.write(&next)
            .map_err(|e| error_map([("_".to_string(), format!("Could not save: {e}"))]))
    }

    pub fn preferences(&self) -> Value {
        serde_json::to_value(self.read().preferences.unwrap_or(DEFAULT_PREFERENCES))
            .unwrap_or_default()
    }

    pub fn start_relay_on_launch(&self) -> bool {
        self.read()
            .preferences
            .unwrap_or(DEFAULT_PREFERENCES)
            .start_relay_on_launch
    }

    pub fn set_preferences(&self, patch: &Map<String, Value>) -> Result<(), FieldErrors> {
        let unknown: Vec<(String, String)> = patch
            .keys()
            .filter(|k| !PREFERENCE_FIELDS.contains(&k.as_str()))
            .map(|k| (k.clone(), format!("Unknown preference field: {k}")))
            .collect();
        if !unknown.is_empty() {
            return Err(error_map(unknown));
        }
        let wrong: Vec<(String, String)> = patch
            .iter()
            .filter(|(_, v)| !v.is_boolean())
            .map(|(k, _)| (k.clone(), format!("{k} must be a boolean")))
            .collect();
        if !wrong.is_empty() {
            return Err(error_map(wrong));
        }
        let mut doc = self.read();
        let mut prefs = doc.preferences.unwrap_or(DEFAULT_PREFERENCES);
        if let Some(b) = patch.get("startWithWindows").and_then(Value::as_bool) {
            prefs.start_with_windows = b;
        }
        if let Some(b) = patch.get("startRelayOnLaunch").and_then(Value::as_bool) {
            prefs.start_relay_on_launch = b;
        }
        doc.preferences = Some(prefs);
        self.write(&doc)
            .map_err(|e| error_map([("_".to_string(), format!("Could not save: {e}"))]))
    }

    /// Imports the discovered `.env` through the same `apply_patch` a form
    /// save uses. Returns the snapshot and the field NAMES the file set.
    pub fn import_legacy(&self) -> Result<(Value, Vec<String>), FieldErrors> {
        let Some(path) = &self.legacy_env_path else {
            return Err(error_map([(
                "_".to_string(),
                "No legacy configuration file was found.".to_string(),
            )]));
        };
        let vars: HashMap<String, String> = dotenvy::from_path_iter(path)
            .map_err(|e| error_map([("_".to_string(), e.to_string())]))?
            .filter_map(Result::ok)
            .collect();
        let v = config_values_from_env(&vars);
        let mut patch = Map::new();
        let mut put = |k: &str, x: Option<Value>| {
            if let Some(x) = x {
                patch.insert(k.to_string(), x);
            }
        };
        put(
            "extensionServiceWsUrl",
            v.extension_service_ws_url.map(Value::from),
        );
        put(
            "extensionServiceWsToken",
            v.extension_service_ws_token.map(Value::from),
        );
        put("dslrBoothApiPort", v.dslr_booth_api_port.map(Value::from));
        put("dslrBoothPassword", v.dslr_booth_password.map(Value::from));
        put("triggerServerPort", v.trigger_server_port.map(Value::from));
        put("logLevel", v.log_level.map(Value::from));
        put("logDir", v.log_dir.map(Value::from));
        put("autoOpenDisplay", v.auto_open_display.map(Value::from));
        let fields = patch.keys().cloned().collect();
        self.apply_patch(&patch)?;
        Ok((self.snapshot(), fields))
    }

    /// One-time carry-over of the Electron build's `config.json` (same v1
    /// schema). Wrapped secrets go through `decrypt` (Electron safeStorage);
    /// one that cannot be read is left unset and its name returned so the
    /// operator can be asked to retype it. The Electron file is not touched.
    pub fn import_electron(
        &self,
        electron_config: &Path,
        decrypt: &dyn Fn(&str) -> Result<String, String>,
    ) -> Result<Vec<&'static str>, String> {
        let text = fs::read_to_string(electron_config).map_err(|e| e.to_string())?;
        let old: ConfigFileV1 = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        let mut unreadable = Vec::new();
        let mut carry = |stored: &Option<StoredSecret>, name: &'static str, first: bool| {
            let plain = match stored {
                None => return None,
                Some(s) if !s.wrapped => Ok(s.value.clone()),
                Some(s) => decrypt(&s.value),
            };
            match plain {
                Ok(p) => Some(self.wrap(&p, first)),
                Err(_) => {
                    unreadable.push(name);
                    None
                }
            }
        };
        let secrets = Secrets {
            extension_service_ws_token: carry(
                &old.secrets.extension_service_ws_token,
                "extensionServiceWsToken",
                true,
            ),
            dslr_booth_password: carry(
                &old.secrets.dslr_booth_password,
                "dslrBoothPassword",
                false,
            ),
        };
        self.write(&ConfigFileV1 {
            version: 1,
            secrets,
            ..old
        })?;
        Ok(unreadable)
    }
}

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/// Electron `safeStorage` on Windows is Chromium's os_crypt: `v10` + 12-byte
/// nonce + AES-256-GCM ciphertext and tag, keyed by the 32-byte key that
/// `Local State` holds DPAPI-wrapped. `ciphertext_b64` is what
/// configStore.ts stored (base64 of that buffer).
pub fn decrypt_electron_secret(key: &[u8], ciphertext_b64: &str) -> Result<String, String> {
    use aes_gcm::aead::{Aead, KeyInit};
    let blob = B64.decode(ciphertext_b64).map_err(|e| e.to_string())?;
    let body = blob
        .strip_prefix(b"v10")
        .ok_or("not an os_crypt v10 value")?;
    if body.len() < 12 + 16 {
        return Err("ciphertext too short".into());
    }
    let (nonce, sealed) = body.split_at(12);
    let cipher = aes_gcm::Aes256Gcm::new_from_slice(key).map_err(|e| e.to_string())?;
    let plain = cipher
        .decrypt(nonce.into(), sealed)
        .map_err(|_| "authentication failed".to_string())?;
    String::from_utf8(plain).map_err(|e| e.to_string())
}

/// The DPAPI blob inside `Local State`'s `os_crypt.encrypted_key` (base64,
/// `DPAPI` prefix stripped). Unwrapping it needs the Windows user's DPAPI.
pub fn local_state_dpapi_blob(local_state_json: &str) -> Result<Vec<u8>, String> {
    let v: Value = serde_json::from_str(local_state_json).map_err(|e| e.to_string())?;
    let b64 = v["os_crypt"]["encrypted_key"]
        .as_str()
        .ok_or("Local State has no os_crypt.encrypted_key")?;
    let raw = B64.decode(b64).map_err(|e| e.to_string())?;
    raw.strip_prefix(b"DPAPI")
        .map(<[u8]>::to_vec)
        .ok_or_else(|| "encrypted_key lacks the DPAPI prefix".into())
}
