//! Deterministic TokenStore keychain-backend tests. The production
//! OS keychain is asynchronous host state and may be absent on a
//! headless runner, so these tests drive the same TokenStore logic
//! through an in-memory backend whose miss and failure modes are explicit.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use super::{kobo_source, KOBO_TOKEN};
use epiora_app::bridge::tokens::{token_key, KeychainBackend, TokenBackend, TokenStore};

#[derive(Clone, Default)]
struct MockKeychain {
    entries: Arc<Mutex<BTreeMap<String, String>>>,
    unavailable: Arc<Mutex<bool>>,
}

impl MockKeychain {
    fn new() -> Self {
        Self::default()
    }

    fn insert(&self, key: &str, secret: &str) {
        self.entries
            .lock()
            .unwrap()
            .insert(key.to_string(), secret.to_string());
    }

    fn contains(&self, key: &str) -> bool {
        self.entries.lock().unwrap().contains_key(key)
    }

    fn set_unavailable(&self, unavailable: bool) {
        *self.unavailable.lock().unwrap() = unavailable;
    }

    fn check_available(&self) -> Result<(), ()> {
        if *self.unavailable.lock().unwrap() {
            Err(())
        } else {
            Ok(())
        }
    }
}

impl KeychainBackend for MockKeychain {
    type Error = ();

    fn get(&self, key: &str) -> Result<Option<String>, Self::Error> {
        self.check_available()?;
        Ok(self.entries.lock().unwrap().get(key).cloned())
    }

    fn set(&self, key: &str, secret: &str) -> Result<(), Self::Error> {
        self.check_available()?;
        self.insert(key, secret);
        Ok(())
    }

    fn delete(&self, key: &str) -> Result<(), Self::Error> {
        self.check_available()?;
        self.entries.lock().unwrap().remove(key);
        Ok(())
    }
}

#[test]
fn token_lookup_reads_memory_regardless_of_the_remember_flag() {
    let keychain = MockKeychain::new();
    let tokens = TokenStore::with_keychain(keychain.clone());
    let mut source = kobo_source("https://bridge.test");
    source.account = format!("memory-lookup-{}", std::process::id());
    let key = token_key(&source).unwrap();

    // A remember=false write is memory-only and removes any stale
    // persistent copy of the same credential identity.
    keychain.insert(&key, "stale-keychain-copy");
    source.remember = false;
    tokens.set(&source, KOBO_TOKEN).unwrap();
    assert!(!keychain.contains(&key));

    // The write preference is not part of lookup identity: either
    // remember value finds the memory-only secret.
    assert_eq!(tokens.get(&source).unwrap(), Some(KOBO_TOKEN.to_string()));
    source.remember = true;
    assert_eq!(tokens.get(&source).unwrap(), Some(KOBO_TOKEN.to_string()));

    // Forget clears both stores, not just the store named by the
    // current remember flag.
    keychain.insert(&key, "stale-keychain-copy");
    tokens.forget(&source).unwrap();
    assert!(!keychain.contains(&key));
    assert_eq!(tokens.get(&source).unwrap(), None);
    source.remember = false;
    assert_eq!(tokens.get(&source).unwrap(), None);
}

#[test]
fn token_lookup_distinguishes_keychain_miss_from_unavailable() {
    let keychain = MockKeychain::new();
    let tokens = TokenStore::with_keychain(keychain.clone());
    let mut source = kobo_source("https://bridge.test");
    source.account = format!("keychain-miss-{}", std::process::id());
    source.remember = false;

    // No memory entry plus a keychain that simply has no entry is a
    // miss, not an authentication failure.
    assert_eq!(tokens.get(&source).unwrap(), None);

    // An actually unavailable keychain remains bridge_auth.
    keychain.set_unavailable(true);
    let err = tokens.get(&source).unwrap_err();
    assert_eq!(err.code(), "bridge_auth");
}
