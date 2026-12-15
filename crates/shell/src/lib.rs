#[cfg(desktop)]
mod sidecar;
#[cfg(desktop)]
pub mod stt;
mod voice;

#[cfg(desktop)]
use tauri::Manager;

#[cfg(desktop)]
#[tauri::command]
async fn agent_connection(
    state: tauri::State<'_, sidecar::AgentState>,
) -> Result<sidecar::AgentConnection, String> {
    state.connection().await
}

/// The main window starts hidden so the native window never shows a blank
/// webview; the GUI calls this once it has something real to paint.
#[cfg(desktop)]
#[tauri::command]
fn show_main_window(window: tauri::WebviewWindow) {
    if window.is_visible().unwrap_or(false) {
        return;
    }
    let _ = window.show();
    let _ = window.set_focus();
}

/// File in the app config dir holding the last `--background` the GUI painted,
/// so the native window opens in the user's theme and palette.
#[cfg(desktop)]
const WINDOW_BACKGROUND_FILE: &str = "window-background";

/// Parses `#rrggbb` (the form canvas normalizes opaque colors to).
#[cfg(any(desktop, test))]
fn parse_hex_color(value: &str) -> Option<(u8, u8, u8)> {
    let hex = value.trim().strip_prefix('#')?;
    if hex.len() != 6 || !hex.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }
    let channel = |at: usize| u8::from_str_radix(&hex[at..at + 2], 16).ok();
    Some((channel(0)?, channel(2)?, channel(4)?))
}

#[cfg(desktop)]
fn window_background_path(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join(WINDOW_BACKGROUND_FILE))
}

/// Remembers the GUI's resolved background color for the next launch. Skips
/// the write when the color is invalid or unchanged.
#[cfg(desktop)]
#[tauri::command]
async fn set_window_background(app: tauri::AppHandle, color: String) -> Result<(), String> {
    let color = color.trim().to_ascii_lowercase();
    if parse_hex_color(&color).is_none() {
        return Err(format!("not a #rrggbb color: {color}"));
    }
    let path = window_background_path(&app).ok_or("no app config dir")?;
    if std::fs::read_to_string(&path).is_ok_and(|saved| saved.trim() == color) {
        return Ok(());
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|err| err.to_string())?;
    }
    std::fs::write(&path, &color).map_err(|err| err.to_string())
}

/// Paints the hidden window in the saved GUI background (falling back to the
/// default palette's light or dark background for the OS theme), then, as a
/// safety net, shows it after 5 s if the GUI never asks to be shown (a broken
/// frontend) so the app doesn't run invisibly.
#[cfg(desktop)]
fn show_main_window_fallback(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let saved = window_background_path(app)
            .and_then(|path| std::fs::read_to_string(path).ok())
            .and_then(|value| parse_hex_color(&value));
        let (r, g, b) = saved.unwrap_or(match window.theme() {
            Ok(tauri::Theme::Dark) => (0x0f, 0x0f, 0x10),
            _ => (0xff, 0xff, 0xff),
        });
        let _ = window.set_background_color(Some(tauri::window::Color(r, g, b, 0xff)));
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(5));
        if let Some(window) = app.get_webview_window("main") {
            if !window.is_visible().unwrap_or(true) {
                let _ = window.show();
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .on_permission_request(voice::permission);

    #[cfg(desktop)]
    {
        builder = builder
            .setup(|app| {
                app.manage(sidecar::AgentState::spawn(app.handle()));
                app.manage(stt::Engine::spawn());
                app.manage(stt::commands::VoiceModels::default());
                voice::enable_capture(app.handle());
                show_main_window_fallback(app.handle());
                Ok(())
            })
            .invoke_handler(tauri::generate_handler![
                agent_connection,
                show_main_window,
                set_window_background,
                stt::engine::stt_transcribe,
                stt::engine::stt_load_active_model,
                stt::commands::list_voice_models,
                stt::commands::download_voice_model,
                stt::commands::cancel_voice_model_download,
                stt::commands::delete_voice_model,
                stt::commands::add_voice_model_file,
                stt::commands::set_active_voice_model,
            ]);
    }

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app_handle, _event| {
        #[cfg(desktop)]
        if let tauri::RunEvent::Exit = _event {
            if let Some(state) = _app_handle.try_state::<sidecar::AgentState>() {
                state.shutdown();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::parse_hex_color;

    #[test]
    fn parses_six_digit_hex_colors() {
        assert_eq!(parse_hex_color("#0f0f10"), Some((0x0f, 0x0f, 0x10)));
        assert_eq!(parse_hex_color(" #FBF1C7\n"), Some((0xfb, 0xf1, 0xc7)));
    }

    #[test]
    fn rejects_other_color_forms() {
        for value in ["", "#fff", "0f0f10", "#0f0f1g", "rgba(0, 0, 0, 0.5)", "#0f0f10ff"] {
            assert_eq!(parse_hex_color(value), None, "{value}");
        }
    }
}
