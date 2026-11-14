// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
use keyring::v1::{Entry, Error};
use tauri::Manager;

use tauri_plugin_deep_link::DeepLinkExt;

/// Keychain entry identity: the service is shared by every moko credential,
/// the `key` (entry username) distinguishes them (e.g. `auth-token`,
/// `claude-oauth`). Identity works the same on every platform (macOS
/// Keychain, Windows Credential Manager, Linux Secret Service).
const KEYRING_SERVICE: &str = "moko";

fn token_entry(key: &str) -> keyring::v1::Result<Entry> {
    Entry::new(KEYRING_SERVICE, key)
}

#[tauri::command]
#[specta::specta]
fn keychain_set_token(key: String, value: String) -> Result<(), String> {
    token_entry(&key)
        .and_then(|entry| entry.set_password(&value))
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
fn keychain_get_token(key: String) -> Result<Option<String>, String> {
    match token_entry(&key).and_then(|entry| entry.get_password()) {
        Ok(token) => Ok(Some(token)),
        // Signed out — no entry stored; this is not an error.
        Err(Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
#[specta::specta]
fn keychain_delete_token(key: String) -> Result<(), String> {
    match token_entry(&key).and_then(|entry| entry.delete_credential()) {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn specta_builder() -> tauri_specta::Builder<tauri::Wry> {
    tauri_specta::Builder::new()
        .commands(tauri_specta::collect_commands![
            keychain_set_token,
            keychain_get_token,
            keychain_delete_token
        ])
        .error_handling(tauri_specta::ErrorHandlingMode::Throw)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        // Must be registered FIRST: plugins run in registration order and on
        // Windows/Linux a deep link arrives as CLI args of a second process.
        // This plugin detects the running instance and forwards the args —
        // with its `deep-link` feature the open-url event fires in the
        // running instance before this callback, which focuses the window.
        // (Snap/flatpak need extra D-Bus permissions; see the plugin docs.)
        builder = builder.plugin(tauri_plugin_single_instance::init(
            |app: &tauri::AppHandle, _argv, _cwd| {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            },
        ));
    }

    builder = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(specta_builder().invoke_handler())
        .setup(|app| {
            #[cfg(any(windows, target_os = "linux"))]
            {
                // Deep links only reach installed apps. Register the
                // configured `moko` scheme for the current executable so
                // `cargo tauri dev` and AppImages receive moko:// URLs.
                // macOS only supports static registration from
                // tauri.conf.json, so this is gated off there.
                app.deep_link().register_all()?;
            }
            Ok(())
        });

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use std::{fs, path::PathBuf};

    fn bindings_path() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../gui/src/lib/bindings.ts")
    }

    #[test]
    #[ignore = "generates the committed TypeScript bindings"]
    fn export_bindings() {
        super::specta_builder()
            .export(specta_typescript::Typescript::default(), bindings_path())
            .expect("failed to export TypeScript bindings");
    }

    #[test]
    fn bindings_are_current() {
        let generated = std::env::temp_dir().join(format!(
            "moko-bindings-{}.ts",
            std::process::id()
        ));
        super::specta_builder()
            .export(specta_typescript::Typescript::default(), &generated)
            .expect("failed to export TypeScript bindings");
        let actual = fs::read(&generated).expect("failed to read generated TypeScript bindings");
        fs::remove_file(&generated).expect("failed to remove temporary TypeScript bindings");
        let committed = fs::read(bindings_path())
            .expect("bindings are missing; run pnpm bindings:generate");
        assert!(
            actual == committed,
            "bindings are stale; run pnpm bindings:generate"
        );
    }
}
