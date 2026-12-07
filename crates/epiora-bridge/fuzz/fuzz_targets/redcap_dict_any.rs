#![no_main]
use libfuzzer_sys::fuzz_target;

// Arbitrary bytes → `redcap_dict::parse` (v1.2 spec §9): must return, never panic.
fuzz_target!(|data: &[u8]| {
    epiora_bridge::redcap_dict_any(data);
});
