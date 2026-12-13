//! Tauri commands for the voice model catalog and downloads.

use std::collections::HashMap;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

use super::download::{self, Artifact, DownloadError, Stage};
use super::models::{CATALOG, ModelChoice, ModelId, ModelStore, Source};

/// Emitted while a model downloads; see [`DownloadEvent`].
const DOWNLOAD_EVENT: &str = "voice-model-download";
const PROGRESS_INTERVAL: Duration = Duration::from_millis(200);

pub struct VoiceModels {
    client: reqwest::Client,
    downloads: Arc<Downloads>,
    /// Serialises read-modify-write of the settings file.
    settings: Mutex<()>,
}

impl Default for VoiceModels {
    fn default() -> Self {
        Self {
            client: download::client(),
            downloads: Arc::default(),
            settings: Mutex::default(),
        }
    }
}

/// How a download ended: the error is shown to the person as is.
type Outcome = Result<(), String>;

/// Model downloads in flight, at most one per model. A caller asking for a
/// model already downloading joins that download and gets its outcome.
#[derive(Default)]
pub struct Downloads(Mutex<HashMap<ModelId, Running>>);

struct Running {
    cancel: CancellationToken,
    done: watch::Receiver<Option<Outcome>>,
}

impl Downloads {
    /// Joins the download of `model` in flight, or runs `start` as a new one
    /// in the background. Either way the future resolves with its outcome.
    pub fn join_or_start<F, Fut>(
        self: &Arc<Self>,
        model: ModelId,
        start: F,
    ) -> impl Future<Output = Outcome> + Send + 'static
    where
        F: FnOnce(CancellationToken) -> Fut,
        Fut: Future<Output = Outcome> + Send + 'static,
    {
        let mut done = {
            let mut running = self.0.lock().unwrap();
            if let Some(download) = running.get(&model) {
                download.done.clone()
            } else {
                let cancel = CancellationToken::new();
                let (sender, done) = watch::channel(None);
                running.insert(
                    model,
                    Running {
                        cancel: cancel.clone(),
                        done: done.clone(),
                    },
                );
                let finish = Finish {
                    downloads: self.clone(),
                    model,
                    done: sender,
                    forgotten: false,
                };
                let work = start(cancel);
                tauri::async_runtime::spawn(async move { finish.send(work.await) });
                done
            }
        };
        async move {
            match done.wait_for(Option::is_some).await {
                Ok(outcome) => outcome.clone().unwrap_or(Ok(())),
                Err(_) => Err("The download stopped unexpectedly".into()),
            }
        }
    }

    /// Cancels the download of `model`, if one is in flight.
    pub fn cancel(&self, model: ModelId) {
        if let Some(download) = self.0.lock().unwrap().get(&model) {
            download.cancel.cancel();
        }
    }

    pub fn in_flight(&self) -> Vec<ModelId> {
        self.0.lock().unwrap().keys().copied().collect()
    }
}

/// Forgets a download when its task ends, however it ends. A task that
/// panicked drops this without sending, which ends its callers' waits.
struct Finish {
    downloads: Arc<Downloads>,
    model: ModelId,
    done: watch::Sender<Option<Outcome>>,
    forgotten: bool,
}

impl Finish {
    /// Forgets the download before waking its callers, so a caller that
    /// retries straight away starts a new download instead of joining this one.
    fn send(mut self, outcome: Outcome) {
        self.forget();
        self.done.send_replace(Some(outcome));
    }

    fn forget(&mut self) {
        if !std::mem::replace(&mut self.forgotten, true) {
            self.downloads
                .0
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&self.model);
        }
    }
}

impl Drop for Finish {
    fn drop(&mut self) {
        self.forget();
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum ModelSource {
    HfCache,
    App,
    Custom,
}

impl From<Source> for ModelSource {
    fn from(source: Source) -> Self {
        match source {
            Source::HfCache => Self::HfCache,
            Source::App => Self::App,
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceModel {
    id: String,
    name: String,
    /// Pinned size for catalog models, file size for custom ones.
    bytes: Option<u64>,
    installed: bool,
    /// Absent when not installed.
    source: Option<ModelSource>,
    active: bool,
    /// Whether delete removes anything (moko's downloads and custom entries).
    deletable: bool,
    downloading: bool,
    custom: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum EventStage {
    Downloading,
    Verifying,
    Done,
    Failed,
    Cancelled,
}

impl From<Stage> for EventStage {
    fn from(stage: Stage) -> Self {
        match stage {
            Stage::Downloading => Self::Downloading,
            Stage::Verifying => Self::Verifying,
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadEvent {
    id: &'static str,
    stage: EventStage,
    downloaded: u64,
    total: u64,
    error: Option<String>,
}

fn emit(
    app: &AppHandle,
    model: ModelId,
    stage: EventStage,
    downloaded: u64,
    error: Option<String>,
) {
    let event = DownloadEvent {
        id: model.slug(),
        stage,
        downloaded,
        total: model.entry().bytes,
        error,
    };
    let _ = app.emit(DOWNLOAD_EVENT, event);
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
    let downloading = state.downloads.in_flight();
    let active = store.active();
    let mut models = CATALOG
        .iter()
        .map(|entry| {
            let located = store.locate(entry.id);
            let source = located
                .as_ref()
                .map(|found| ModelSource::from(found.source));
            VoiceModel {
                id: entry.id.slug().into(),
                name: entry.name.into(),
                bytes: Some(entry.bytes),
                installed: located.is_some(),
                source,
                active: active == ModelChoice::Catalog(entry.id),
                deletable: source == Some(ModelSource::App),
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
            source: Some(ModelSource::Custom),
            deletable: true,
            downloading: false,
            custom: true,
        }
    }));
    Ok(models)
}

/// Downloads a catalog model unless it's already on disk, reporting progress
/// as [`DOWNLOAD_EVENT`]s. Resolves when the model is ready. Asking for a model
/// that is already downloading joins that download.
#[tauri::command]
pub async fn download_voice_model(
    app: AppHandle,
    state: State<'_, VoiceModels>,
    id: String,
) -> Result<(), String> {
    let model = catalog_id(&id)?;
    let store = store(&app)?;
    if store.locate(model).is_some() {
        emit(&app, model, EventStage::Done, model.entry().bytes, None);
        return Ok(());
    }
    let client = state.client.clone();
    state
        .downloads
        .join_or_start(model, move |cancel| async move {
            let result = fetch_model(&app, &client, &store, model, &cancel).await;
            match result {
                Ok(()) => {
                    emit(&app, model, EventStage::Done, model.entry().bytes, None);
                    Ok(())
                }
                Err(DownloadError::Cancelled) => {
                    emit(&app, model, EventStage::Cancelled, 0, None);
                    Err(DownloadError::Cancelled.to_string())
                }
                Err(error) => {
                    let message = error.to_string();
                    emit(&app, model, EventStage::Failed, 0, Some(message.clone()));
                    Err(message)
                }
            }
        })
        .await
}

/// Uses the Hugging Face cache's copy of `model` once its hash checks out,
/// else downloads it into moko's app data.
async fn fetch_model(
    app: &AppHandle,
    client: &reqwest::Client,
    store: &ModelStore,
    model: ModelId,
    cancel: &CancellationToken,
) -> Result<(), DownloadError> {
    let entry = model.entry();
    let mut last = (Stage::Downloading, Instant::now() - PROGRESS_INTERVAL);
    let mut progress = |stage: Stage, downloaded| {
        if stage != last.0 || last.1.elapsed() >= PROGRESS_INTERVAL {
            last = (stage, Instant::now());
            emit(app, model, stage.into(), downloaded, None);
        }
    };

    if store.hf_cache_candidate(entry).is_some() {
        progress(Stage::Verifying, 0);
        let cached = store.clone();
        let adopt = tokio::task::spawn_blocking(move || cached.adopt_hf_cache(entry));
        let adopted = tokio::select! {
            biased;
            () = cancel.cancelled() => return Err(DownloadError::Cancelled),
            adopted = adopt => matches!(adopted, Ok(Ok(true))),
        };
        if adopted {
            return Ok(());
        }
    }

    let url = download::hf_url(entry.repository, entry.revision, entry.filename);
    let artifact = Artifact {
        url: &url,
        bytes: entry.bytes,
        sha256: entry.sha256,
    };
    download::fetch_verified(
        client,
        &artifact,
        &store.managed_path(entry),
        cancel,
        progress,
    )
    .await
}

/// Stops a download; its partial file is kept so the next download resumes.
#[tauri::command]
pub fn cancel_voice_model_download(
    state: State<'_, VoiceModels>,
    id: String,
) -> Result<(), String> {
    state.downloads.cancel(catalog_id(&id)?);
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
        && state.downloads.in_flight().contains(&model)
    {
        return Err("Cancel the download before deleting the model".into());
    }
    let _guard = state.settings.lock().unwrap();
    store(&app)?
        .delete(&choice)
        .map_err(|error| error.to_string())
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
pub async fn set_active_voice_model(
    app: AppHandle,
    state: State<'_, VoiceModels>,
    id: String,
) -> Result<(), String> {
    let choice: ModelChoice = id.parse()?;
    let _guard = state.settings.lock().unwrap();
    store(&app)?
        .set_active(&choice)
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    const MODEL: ModelId = ModelId::ParakeetV2;

    #[tokio::test]
    async fn a_second_caller_joins_the_download_in_flight() {
        let downloads = Arc::new(Downloads::default());
        let starts = Arc::new(AtomicUsize::new(0));
        let (release, gate) = tokio::sync::oneshot::channel::<()>();
        let counted = starts.clone();
        let first = downloads.join_or_start(MODEL, move |_| async move {
            counted.fetch_add(1, Ordering::SeqCst);
            let _ = gate.await;
            Ok(())
        });
        let second = downloads.join_or_start(MODEL, |_| async { Err("started twice".into()) });
        assert!(downloads.in_flight().contains(&MODEL));

        release.send(()).unwrap();
        assert_eq!(first.await, Ok(()));
        assert_eq!(second.await, Ok(()));
        assert_eq!(starts.load(Ordering::SeqCst), 1);
        assert!(downloads.in_flight().is_empty());
    }

    #[tokio::test]
    async fn cancelling_ends_every_caller_with_the_cancel_error() {
        let downloads = Arc::new(Downloads::default());
        let first = downloads.join_or_start(MODEL, |cancel| async move {
            cancel.cancelled().await;
            Err(DownloadError::Cancelled.to_string())
        });
        let second = downloads.join_or_start(MODEL, |_| async { Ok(()) });

        downloads.cancel(MODEL);
        let cancelled = Err(DownloadError::Cancelled.to_string());
        assert_eq!(first.await, cancelled);
        assert_eq!(second.await, cancelled);
        assert!(downloads.in_flight().is_empty());
    }

    #[tokio::test]
    async fn a_download_that_panics_is_forgotten_and_reported() {
        let downloads = Arc::new(Downloads::default());
        let result = downloads
            .join_or_start(MODEL, |_| async { panic!("boom") })
            .await;
        assert!(result.is_err());
        assert!(downloads.in_flight().is_empty());
    }
}
