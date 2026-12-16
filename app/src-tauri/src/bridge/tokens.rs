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

fn keychain_entry(key: &str) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new(SERVICE, key)
}

/// The persistent credential backend behind `TokenStore`. The trait
/// mirrors `keystore.rs`'s `KeySource` seam: production uses the OS
/// keychain, while integration tests drive the same TokenStore logic
/// with a deterministic mock. `Ok(None)` is specifically an absent
/// entry; any backend error is unavailable/failure territory.
pub trait KeychainBackend {
    /// Backend-specific failure; `TokenStore` deliberately collapses it
    /// to `bridge_auth` without carrying platform detail or secrets.
    type Error;

    /// Reads one secret, or `None` when the keychain has no entry.
    fn get(&self, key: &str) -> Result<Option<String>, Self::Error>;
    /// Writes one secret.
    fn set(&self, key: &str, secret: &str) -> Result<(), Self::Error>;
    /// Deletes one secret. A missing entry is success.
    fn delete(&self, key: &str) -> Result<(), Self::Error>;
}

/// The OS-keychain backend used by the desktop app.
pub struct OsKeychainBackend;

impl KeychainBackend for OsKeychainBackend {
    type Error = keyring::Error;

    fn get(&self, key: &str) -> Result<Option<String>, Self::Error> {
        match keychain_entry(key)?.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error),
        }
    }

    fn set(&self, key: &str, secret: &str) -> Result<(), Self::Error> {
        keychain_entry(key)?.set_password(secret)
    }

    fn delete(&self, key: &str) -> Result<(), Self::Error> {
        match keychain_entry(key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error),
        }
    }
}

/// Production token store backed by a keychain backend plus process memory.
pub struct TokenStore<K = OsKeychainBackend> {
    keychain: K,
}

impl TokenStore<OsKeychainBackend> {
    /// Constructs the store handle backed by the OS keychain.
    pub fn new() -> Self {
        Self {
            keychain: OsKeychainBackend,
        }
    }
}

impl<K: KeychainBackend> TokenStore<K> {
    /// Constructs the same store logic over another keychain backend.
    /// Integration tests use this seam; production commands use `new`.
    pub fn with_keychain(keychain: K) -> Self {
        Self { keychain }
    }
}

impl Default for TokenStore<OsKeychainBackend> {
    fn default() -> Self {
        Self::new()
    }
}

impl<K: KeychainBackend> TokenBackend for TokenStore<K> {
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
        self.keychain.get(&key).map_err(|_| BridgeError::auth())
    }

    fn set(&self, source: &BridgeSource, secret: &str) -> Result<(), BridgeError> {
        let key = token_key(source)?;
        if source.remember {
            self.keychain
                .set(&key, secret)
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
            let _ = self.keychain.delete(&key);
            Ok(())
        }
    }

    fn forget(&self, source: &BridgeSource) -> Result<(), BridgeError> {
        let key = token_key(source)?;
        memory()
            .lock()
            .map_err(|_| BridgeError::auth())?
            .remove(&key);
        self.keychain.delete(&key).map_err(|_| BridgeError::auth())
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
