//! Windows DPAPI (CryptProtectData, current user) for the two secrets, and
//! the Electron build's safeStorage key from its `Local State`.
//! Elsewhere the key store is "unavailable" and the core stores plaintext
//! with a warning, as the Electron build did.

use agent_core::config_store::SecretEncryptor;
use base64::Engine;

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

pub struct Dpapi;

impl SecretEncryptor for Dpapi {
    fn is_available(&self) -> bool {
        cfg!(windows)
    }
    fn encrypt(&self, plaintext: &str) -> Result<String, String> {
        dpapi(true, plaintext.as_bytes()).map(|b| B64.encode(b))
    }
    fn decrypt(&self, ciphertext: &str) -> Result<String, String> {
        let raw = B64.decode(ciphertext).map_err(|e| e.to_string())?;
        String::from_utf8(dpapi(false, &raw)?).map_err(|e| e.to_string())
    }
}

/// The 32-byte AES key Electron's safeStorage used, unwrapped from `Local State`.
pub fn electron_key(local_state_json: &str) -> Result<Vec<u8>, String> {
    dpapi(
        false,
        &agent_core::config_store::local_state_dpapi_blob(local_state_json)?,
    )
}

#[cfg(windows)]
fn dpapi(protect: bool, data: &[u8]) -> Result<Vec<u8>, String> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };
    // SAFETY: `input` points at `data` for the duration of the call; the
    // output buffer is allocated by Windows and released with LocalFree.
    unsafe {
        let ok = if protect {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData as _);
        Ok(bytes)
    }
}

#[cfg(not(windows))]
fn dpapi(_protect: bool, _data: &[u8]) -> Result<Vec<u8>, String> {
    Err("DPAPI is Windows only".into())
}
