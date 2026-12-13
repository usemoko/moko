//! Tauri commands for the voice model catalog and downloads.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use super::download::{self, Artifact, DownloadError, Stage};
use super::models::{CATALOG, ModelChoice, ModelId, ModelStore, Source};

/// Emitted while a model downloads; see [`DownloadEvent`].
pub const DOWNLOAD_EVENT: &str = "voice-model-download";
const PROGRESS_INTERVAL: Duration = Duration::from_millis(200);

#[derive(Default)]
pub struct VoiceModels {
    client: reqwest::Client,
    downloads: Mutex<HashMap<ModelId, Arc<AtomicBool>>>,
    /// Serialises read-modify-write of the settings file.
    settings: Mutex<()>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceModel {
    id: String,
    name: String,
    /// Pinned size for catalog models, file size for custom ones.
    bytes: Option<u64>,
    installed: bool,
    /// `hf-cache`, `app` or `custom`; absent when not installed.
    source: Option<&'static str>,
    active: bool,
    /// Whether delete removes anything (moko's downloads and custom entries).
    deletable: bool,
    downloading: bool,
    custom: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadEvent {
    id: String,
    /// `downloading`, `verifying`, `done`, `failed` or `cancelled`.
    stage: &'static str,
    downloaded: u64,
    total: u64,
    error: Option<String>,
}

fn store(app: &AppHandle) -> Result<ModelStore, String> {
    ModelStore::for_app(app).map_err(|error| error.to_string())
}

fn catalog_id(id: &str) -> Result<ModelId, String> {
    match id.parse()? {
        ModelChoice::Catalog(id) => Ok(id),
        ModelChoice::Custom(_) => Err("Custom model files can't be downloaded".into()),
    }
}

#[tauri::command]
pub async fn list_voice_models(
    app: AppHandle,
    state: State<'_, VoiceModels>,
) -> Result<Vec<VoiceModel>, String> {
    let store = store(&app)?;
    let downloading = state.downloads.lock().unwrap().keys().copied().collect::<Vec<_>>();
    let active = store.active();
    let mut models = CATALOG
        .iter()
        .map(|entry| {
            let located = store.locate(entry.id);
            let source = located.as_ref().map(|found| match found.source {
                Source::HfCache => "hf-cache",
                Source::App => "app",
            });
            VoiceModel {
                id: entry.id.slug().into(),
                name: entry.name.into(),
                bytes: Some(entry.bytes),
                installed: located.is_some(),
                source,
                active: active == ModelChoice::Catalog(entry.id),
                deletable: source == Some("app"),
                downloading: downloading.contains(&entry.id),
                custom: false,
            }
        })
        .collect::<Vec<_>>();
    models.extend(store.custom_models().into_iter().map(|model| {
        let bytes = std::fs::metadata(&model.path).ok().map(|meta| meta.len());
        VoiceModel {
            active: active == ModelChoice::Custom(model.id.clone()),
            id: model.id,
            name: model.name,
            bytes,
            installed: bytes.is_some(),
            source: Some("custom"),
            deletable: true,
            downloading: false,
            custom: true,
        }
    }));
    Ok(models)
}

/// Downloads a catalog model unless it's already on disk, reporting progress
/// as [`DOWNLOAD_EVENT`]s. Resolves when the model is ready.
#[tauri::command]
pub async fn download_voice_model(
    app: AppHandle,
    state: State<'_, VoiceModels>,
    id: String,
) -> Result<(), String> {
    let model = catalog_id(&id)?;
    let entry = model.entry();
    let store = store(&app)?;
    let emit = |stage, downloaded, error: Option<String>| {
        let event = DownloadEvent {
            id: id.clone(),
            stage,
            downloaded,
            total: entry.bytes,
            error,
        };
        let _ = app.emit(DOWNLOAD_EVENT, event);
    };
    if store.locate(model).is_some() {
        emit("done", entry.bytes, None);
        return Ok(());
    }

    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut downloads = state.downloads.lock().unwrap();
        if downloads.contains_key(&model) {
            return Err(format!("{} is already downloading", entry.name));
        }
        downloads.insert(model, cancel.clone());
    }

    let url = download::hf_url(entry.repository, entry.revision, entry.filename);
    let artifact = Artifact {
        url: &url,
        bytes: entry.bytes,
        sha256: entry.sha256,
    };
    let mut last = (Stage::Downloading, Instant::now() - PROGRESS_INTERVAL);
    let result = download::fetch_verified(
        &state.client,
        &artifact,
        &store.managed_path(entry),
        &cancel,
        |stage, downloaded| {
            if stage != last.0 || last.1.elapsed() >= PROGRESS_INTERVAL {
                last = (stage, Instant::now());
                let stage = match stage {
                    Stage::Downloading => "downloading",
                    Stage::Verifying => "verifying",
                };
                emit(stage, downloaded, None);
            }
        },
    )
    .await;
    state.downloads.lock().unwrap().remove(&model);

    match result {
        Ok(()) => {
            emit("done", entry.bytes, None);
            Ok(())
        }
        Err(DownloadError::Cancelled) => {
            emit("cancelled", 0, None);
            Err(DownloadError::Cancelled.to_string())
        }
        Err(error) => {
            let message = error.to_string();
            emit("failed", 0, Some(message.clone()));
            Err(message)
        }
    }
}

/// Stops a download; its partial file is kept so the next download resumes.
#[tauri::command]
pub fn cancel_voice_model_download(
    state: State<'_, VoiceModels>,
    id: String,
) -> Result<(), String> {
    let model = catalog_id(&id)?;
    if let Some(cancel) = state.downloads.lock().unwrap().get(&model) {
        cancel.store(true, Ordering::Relaxed);
    }
    Ok(())
}

/// Deletes a model moko downloaded (never the Hugging Face cache), or forgets
/// a custom model file without touching it.
#[tauri::command]
pub async fn delete_voice_model(
    app: AppHandle,
    state: State<'_, VoiceModels>,
    id: String,
) -> Result<(), String> {
    let choice: ModelChoice = id.parse()?;
    if let ModelChoice::Catalog(model) = choice
        && state.downloads.lock().unwrap().contains_key(&model)
    {
        return Err("Cancel the download before deleting the model".into());
    }
    let _guard = state.settings.lock().unwrap();
    store(&app)?.delete(&choice).map_err(|error| error.to_string())
}

/// Adds a GGUF model file by path, where it is.
#[tauri::command]
pub async fn add_voice_model_file(
    app: AppHandle,
    state: State<'_, VoiceModels>,
    path: PathBuf,
) -> Result<String, String> {
    let _guard = state.settings.lock().unwrap();
    store(&app)?
        .add_custom(Path::new(&path))
        .map(|model| model.id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn get_active_voice_model(app: AppHandle) -> Result<String, String> {
    Ok(store(&app)?.active().to_string())
}

#[tauri::command]
pub async fn set_active_voice_model(
    app: AppHandle,
    state: State<'_, VoiceModels>,
    id: String,
) -> Result<(), String> {
    let choice: ModelChoice = id.parse()?;
    let _guard = state.settings.lock().unwrap();
    store(&app)?.set_active(&choice).map_err(|error| error.to_string())
}
