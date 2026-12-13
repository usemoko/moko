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
    state.connection()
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
                Ok(())
            })
            .invoke_handler(tauri::generate_handler![
                agent_connection,
                stt::engine::stt_load_model,
                stt::engine::stt_transcribe,
                stt::engine::stt_load_active_model,
                stt::commands::list_voice_models,
                stt::commands::download_voice_model,
                stt::commands::cancel_voice_model_download,
                stt::commands::delete_voice_model,
                stt::commands::add_voice_model_file,
                stt::commands::get_active_voice_model,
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
