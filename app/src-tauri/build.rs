fn main() {
    // Headless logic tests compile the library with `--no-default-features`;
    // the desktop binary and its Tauri codegen are behind the `desktop`
    // feature so those machines need no Linux GUI development headers.
    if std::env::var_os("CARGO_FEATURE_DESKTOP").is_some() {
        tauri_build::build()
    }
}
