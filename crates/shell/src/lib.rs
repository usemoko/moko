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
/// webview; the GUI calls this once its first frame has painted.
#[cfg(desktop)]
#[tauri::command]
fn show_main_window(window: tauri::WebviewWindow) {
    let _ = window.show();
    let _ = window.set_focus();
}

/// If the GUI hasn't painted within 500 ms, show the window anyway so a slow
/// start never looks like a dead click. The webview is pre-filled with the
/// theme's background so that early window is never white.
#[cfg(desktop)]
fn show_main_window_fallback(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let dark = matches!(window.theme(), Ok(tauri::Theme::Dark));
        let color = if dark {
            tauri::window::Color(0x0f, 0x0f, 0x10, 0xff)
        } else {
            tauri::window::Color(0xff, 0xff, 0xff, 0xff)
        };
        let _ = window.set_background_color(Some(color));
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(500));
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
