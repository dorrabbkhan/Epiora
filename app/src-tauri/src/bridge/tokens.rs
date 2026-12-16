//! Bridge credential storage (v1.2 Task 17a, spec §6.3). Remembered
//! secrets live in the OS keychain under service `org.epiora.app`;
//! non-remembered secrets live only in process memory. The key names
//! host and account, never the secret.

use std::collections::BTreeMap;
use std::sync::{Mutex, OnceLock};

use super::{platform_key, BridgeError, BridgeSource};

const SERVICE: &str = "org.epiora.app";

/// The credential backend used by bridge pulls. Implementations return
/// secrets only inside the Rust process; no method serializes them.
pub trait TokenBackend {
    /// Reads the stored secret, or `None` when none was stored.
    fn get(&self, source: &BridgeSource) -> Result<Option<String>, BridgeError>;
    /// Stores a first-use/replaced secret.
    fn set(&self, source: &BridgeSource, secret: &str) -> Result<(), BridgeError>;
    /// Clears both persistent and memory copies.
    fn forget(&self, source: &BridgeSource) -> Result<(), BridgeError>;
}

/// The stable keychain user key: `bridge:<platform>:<host>:<account>`.
/// The host keeps a non-default port but never includes the base path.
pub fn token_key(source: &BridgeSource) -> Result<String, BridgeError> {
    let url = reqwest::Url::parse(&source.base_url).map_err(|_| BridgeError::network())?;
    let host = url.host_str().ok_or_else(BridgeError::network)?;
    let authority = match url.port() {
        Some(port) => format!("{host}:{port}"),
        None => host.to_string(),
    };
    Ok(format!(
        "bridge:{}:{}:{}",
        platform_key(source),
        authority,
        source.account
    ))
}

fn memory() -> &'static Mutex<BTreeMap<String, String>> {
    static MEMORY: OnceLock<Mutex<BTreeMap<String, String>>> = OnceLock::new();
    MEMORY.get_or_init(|| Mutex::new(BTreeMap::new()))
}

fn keychain_entry(source: &BridgeSource) -> Result<keyring::Entry, BridgeError> {
    keyring::Entry::new(SERVICE, &token_key(source)?).map_err(|_| BridgeError::auth())
}

/// Production token store backed by the OS keychain plus process memory.
pub struct TokenStore;

impl TokenStore {
    /// Constructs the stateless store handle.
    pub fn new() -> Self {
        Self
    }
}

impl Default for TokenStore {
    fn default() -> Self {
        Self::new()
    }
}

impl TokenBackend for TokenStore {
    fn get(&self, source: &BridgeSource) -> Result<Option<String>, BridgeError> {
        let key = token_key(source)?;
        // `remember` chooses where `set` writes; it is not part of the
        // credential identity. A later Connect session may carry the
        // platform-default flag, so lookup checks the session memory and
        // then the keychain for the same logical source.
        if let Some(secret) = memory()
            .lock()
            .map_err(|_| BridgeError::auth())?
            .get(&key)
            .cloned()
        {
            return Ok(Some(secret));
        }
        match keychain_entry(source)?.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(BridgeError::auth()),
        }
    }

    fn set(&self, source: &BridgeSource, secret: &str) -> Result<(), BridgeError> {
        let key = token_key(source)?;
        if source.remember {
            keychain_entry(source)?
                .set_password(secret)
                .map_err(|_| BridgeError::auth())?;
            memory()
                .lock()
                .map_err(|_| BridgeError::auth())?
                .remove(&key);
            Ok(())
        } else {
            memory()
                .lock()
                .map_err(|_| BridgeError::auth())?
                .insert(key.clone(), secret.to_string());
            // A source whose remember flag was turned off must not keep a
            // persistent copy. Deletion is best-effort because an
            // unavailable keychain cannot have been written in this run.
            if let Ok(entry) = keychain_entry(source) {
                let _ = entry.delete_credential();
            }
            Ok(())
        }
    }

    fn forget(&self, source: &BridgeSource) -> Result<(), BridgeError> {
        let key = token_key(source)?;
        memory()
            .lock()
            .map_err(|_| BridgeError::auth())?
            .remove(&key);
        match keychain_entry(source)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(BridgeError::auth()),
        }
    }
}

/// Test and smoke-store implementation kept entirely in memory. It is
/// public because integration tests live outside the library crate.
pub struct MemoryTokenStore {
    entries: Mutex<BTreeMap<String, String>>,
}

impl MemoryTokenStore {
    /// An empty memory store.
    pub fn new() -> Self {
        Self {
            entries: Mutex::new(BTreeMap::new()),
        }
    }

    /// Reads a secret (test harness use).
    pub fn get(&self, source: &BridgeSource) -> Result<Option<String>, BridgeError> {
        <Self as TokenBackend>::get(self, source)
    }

    /// Seeds or replaces a secret (test harness use).
    pub fn set(&self, source: &BridgeSource, secret: &str) -> Result<(), BridgeError> {
        <Self as TokenBackend>::set(self, source, secret)
    }

    /// Clears a secret (test harness use).
    pub fn forget(&self, source: &BridgeSource) -> Result<(), BridgeError> {
        <Self as TokenBackend>::forget(self, source)
    }

    /// Stable keys currently held, for assertions that no key contains
    /// secret material.
    pub fn keys(&self) -> Vec<String> {
        self.entries
            .lock()
            .map(|entries| entries.keys().cloned().collect())
            .unwrap_or_default()
    }
}

impl Default for MemoryTokenStore {
    fn default() -> Self {
        Self::new()
    }
}

impl TokenBackend for MemoryTokenStore {
    fn get(&self, source: &BridgeSource) -> Result<Option<String>, BridgeError> {
        Ok(self
            .entries
            .lock()
            .map_err(|_| BridgeError::auth())?
            .get(&token_key(source)?)
            .cloned())
    }

    fn set(&self, source: &BridgeSource, secret: &str) -> Result<(), BridgeError> {
        self.entries
            .lock()
            .map_err(|_| BridgeError::auth())?
            .insert(token_key(source)?, secret.to_string());
        Ok(())
    }

    fn forget(&self, source: &BridgeSource) -> Result<(), BridgeError> {
        self.entries
            .lock()
            .map_err(|_| BridgeError::auth())?
            .remove(&token_key(source)?);
        Ok(())
    }
}
