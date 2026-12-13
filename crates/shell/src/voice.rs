use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{Runtime, Webview};

pub fn permission<R: Runtime>(_webview: Webview<R>, kind: PermissionKind) -> PermissionResponse {
    match kind {
        PermissionKind::Microphone => PermissionResponse::Allow,
        _ => PermissionResponse::Default,
    }
}

#[cfg(target_os = "linux")]
pub fn enable_capture<R: Runtime>(app: &tauri::AppHandle<R>) {
    use tauri::Manager;
    use webkit2gtk::{SettingsExt, WebViewExt};

    for window in app.webview_windows().values() {
        let _ = window.with_webview(|webview| {
            if let Some(settings) = WebViewExt::settings(&webview.inner()) {
                settings.set_enable_media_stream(true);
            }
        });
    }
}

#[cfg(not(target_os = "linux"))]
pub fn enable_capture<R: Runtime>(_app: &tauri::AppHandle<R>) {}
