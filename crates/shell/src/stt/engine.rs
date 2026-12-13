// Worker design and run sequence ported from hex
// (https://github.com/anomalyco/hex), MIT License,
// Copyright (c) 2026 Christopher Langton.

use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, mpsc};
use std::thread;

use transcribe_cpp::{Backend, DeviceType, Model, ModelOptions, RunOptions, SessionOptions};

use super::audio;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SttError {
    NoModel,
    Load(String),
    Transcribe(String),
    Stopped,
}

impl fmt::Display for SttError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoModel => f.write_str("no speech model is loaded"),
            Self::Load(reason) => write!(f, "could not load the speech model: {reason}"),
            Self::Transcribe(reason) => write!(f, "transcription failed: {reason}"),
            Self::Stopped => f.write_str("the speech engine stopped"),
        }
    }
}

impl std::error::Error for SttError {}

type Reply<T> = mpsc::Sender<Result<T, SttError>>;

enum Job {
    Load(PathBuf, Reply<()>),
    Transcribe(Vec<f32>, Reply<String>),
}

/// Handle to the one worker thread that owns the loaded model. Every call
/// blocks until the worker answers, so call it off the async runtime.
#[derive(Clone)]
pub struct Engine {
    jobs: mpsc::Sender<Job>,
}

impl Engine {
    pub fn spawn() -> Self {
        let (jobs, inbox) = mpsc::channel();
        thread::Builder::new()
            .name("stt-engine".into())
            .spawn(move || Worker { model: None }.serve(inbox))
            .expect("failed to spawn the speech engine thread");
        Self { jobs }
    }

    /// Loads the GGUF model at `path` and keeps it loaded for later
    /// transcriptions. Loading the path already loaded does nothing; another
    /// path replaces the loaded model.
    pub fn load(&self, path: PathBuf) -> Result<(), SttError> {
        self.ask(|reply| Job::Load(path, reply))
    }

    /// Transcribes 16 kHz mono f32 PCM with the loaded model.
    pub fn transcribe(&self, pcm: Vec<f32>) -> Result<String, SttError> {
        self.ask(|reply| Job::Transcribe(pcm, reply))
    }

    /// Loads `model` unless it's already loaded, then transcribes with it.
    pub fn transcribe_with(&self, model: PathBuf, pcm: Vec<f32>) -> Result<String, SttError> {
        self.load(model)?;
        self.transcribe(pcm)
    }

    fn ask<T>(&self, job: impl FnOnce(Reply<T>) -> Job) -> Result<T, SttError> {
        let (reply, answer) = mpsc::channel();
        self.jobs.send(job(reply)).map_err(|_| SttError::Stopped)?;
        answer.recv().map_err(|_| SttError::Stopped)?
    }
}

struct Loaded {
    path: PathBuf,
    model: Model,
    window: Option<usize>,
    session_options: SessionOptions,
}

impl Loaded {
    fn open(path: PathBuf) -> Result<Self, SttError> {
        let model = load_model(&path)?;
        let max_audio_ms = model
            .capabilities()
            .map_err(|error| SttError::Load(error.to_string()))?
            .max_audio_ms;
        let on_gpu = model
            .device()
            .is_ok_and(|device| device.device_type != DeviceType::Cpu);
        let loaded = Self {
            window: audio::window_samples(&model.arch(), max_audio_ms),
            path,
            model,
            // On a GPU only the per-token decoder runs on the CPU, and spinning
            // ggml worker threads stall it.
            session_options: SessionOptions {
                n_threads: if on_gpu { 1 } else { 0 },
                ..Default::default()
            },
        };
        // Warm up so the first real transcription doesn't pay for kernel setup.
        loaded
            .run(&[0.0; audio::SAMPLE_RATE])
            .map_err(SttError::Load)?;
        Ok(loaded)
    }

    /// Runs the clip window by window, each padded to the model's minimum,
    /// on a fresh session so scheduler scratch is freed between runs.
    fn run(&self, pcm: &[f32]) -> Result<String, String> {
        let mut pieces = Vec::new();
        for range in audio::chunk_ranges(pcm, self.window.unwrap_or(usize::MAX)) {
            let mut chunk = pcm[range].to_vec();
            audio::pad_to_minimum(&mut chunk);
            let transcript = self
                .model
                .session_with(&self.session_options)
                .and_then(|mut session| session.run(&chunk, &RunOptions::default()))
                .map_err(|error| error.to_string())?;
            let text = transcript.text.trim();
            if !text.is_empty() {
                pieces.push(text.to_owned());
            }
        }
        Ok(pieces.join(" "))
    }
}

struct Worker {
    model: Option<Loaded>,
}

impl Worker {
    fn serve(mut self, inbox: mpsc::Receiver<Job>) {
        for job in inbox {
            match job {
                Job::Load(path, reply) => {
                    let _ = reply.send(self.load(path));
                }
                Job::Transcribe(pcm, reply) => {
                    let _ = reply.send(self.transcribe(&pcm));
                }
            }
        }
    }

    fn load(&mut self, path: PathBuf) -> Result<(), SttError> {
        if self
            .model
            .as_ref()
            .is_some_and(|loaded| loaded.path == path)
        {
            return Ok(());
        }
        self.model = None;
        self.model = Some(Loaded::open(path)?);
        Ok(())
    }

    fn transcribe(&self, pcm: &[f32]) -> Result<String, SttError> {
        let loaded = self.model.as_ref().ok_or(SttError::NoModel)?;
        loaded.run(pcm).map_err(SttError::Transcribe)
    }
}

/// Transcribes the request body (raw little-endian f32 samples, 16 kHz mono)
/// with the active voice model, loading it first if needed.
/// From the webview: `invoke('stt_transcribe', new Uint8Array(samples.buffer))`.
#[tauri::command]
pub async fn stt_transcribe(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
    engine: tauri::State<'_, Engine>,
) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("send the audio as raw bytes, not JSON".into());
    };
    let pcm = audio::pcm_from_le_bytes(bytes)?;
    let model = active_model(&app)?;
    let engine = engine.inner().clone();
    off_main(move || engine.transcribe_with(model, pcm)).await
}

/// Loads the active voice model ahead of a transcription, so loading
/// overlaps with recording.
#[tauri::command]
pub async fn stt_load_active_model(
    app: tauri::AppHandle,
    engine: tauri::State<'_, Engine>,
) -> Result<(), String> {
    let model = active_model(&app)?;
    let engine = engine.inner().clone();
    off_main(move || engine.load(model)).await
}

fn active_model(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    super::models::active_model_path(app).ok_or_else(|| {
        "the active voice model isn't installed; pick one in Settings → Voice".into()
    })
}

/// Loads the GGUF model at `path`, replacing any other loaded model.
#[tauri::command]
pub async fn stt_load_model(path: PathBuf, engine: tauri::State<'_, Engine>) -> Result<(), String> {
    let engine = engine.inner().clone();
    off_main(move || engine.load(path)).await
}

async fn off_main<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, SttError> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|_| SttError::Stopped.to_string())?
        .map_err(|error| error.to_string())
}

fn load_model(path: &Path) -> Result<Model, SttError> {
    init_backends()?;
    let load = |backend| {
        Model::load_with(
            path,
            &ModelOptions {
                backend,
                ..Default::default()
            },
        )
    };
    load(Backend::Auto)
        .or_else(|_| load(Backend::Cpu))
        .map_err(|error| SttError::Load(error.to_string()))
}

fn init_backends() -> Result<(), SttError> {
    static INIT: OnceLock<Result<(), String>> = OnceLock::new();
    INIT.get_or_init(|| {
        transcribe_cpp::init_logging();
        transcribe_cpp::init_backends_default().map_err(|error| error.to_string())
    })
    .clone()
    .map_err(SttError::Load)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transcribing_before_any_model_is_loaded_is_an_error() {
        let engine = Engine::spawn();
        assert_eq!(engine.transcribe(vec![0.0; 16_000]), Err(SttError::NoModel));
    }

    #[test]
    fn loading_a_missing_file_is_an_error_and_the_engine_keeps_serving() {
        let engine = Engine::spawn();
        let result = engine.load(PathBuf::from("/nonexistent/moko/model.gguf"));
        assert!(matches!(result, Err(SttError::Load(_))), "{result:?}");
        assert_eq!(engine.transcribe(vec![0.0; 16_000]), Err(SttError::NoModel));
    }

    #[test]
    fn transcribing_with_a_missing_model_file_is_a_load_error() {
        let engine = Engine::spawn();
        let result = engine.transcribe_with(
            PathBuf::from("/nonexistent/moko/model.gguf"),
            vec![0.0; 16_000],
        );
        assert!(matches!(result, Err(SttError::Load(_))), "{result:?}");
    }

    #[test]
    fn loading_a_file_that_is_not_a_model_is_an_error() {
        let path =
            std::env::temp_dir().join(format!("moko-stt-not-a-model-{}.gguf", std::process::id()));
        std::fs::write(&path, b"definitely not a gguf file").unwrap();
        let result = Engine::spawn().load(path.clone());
        std::fs::remove_file(&path).unwrap();
        assert!(matches!(result, Err(SttError::Load(_))), "{result:?}");
    }

    /// Set MOKO_STT_TEST_MODEL to a catalog GGUF and run with `--ignored`.
    #[test]
    #[ignore = "needs a real model: set MOKO_STT_TEST_MODEL"]
    fn a_loaded_model_transcribes_a_short_quiet_clip() {
        let path = std::env::var_os("MOKO_STT_TEST_MODEL").expect("MOKO_STT_TEST_MODEL is unset");
        let engine = Engine::spawn();
        engine.load(PathBuf::from(&path)).unwrap();
        engine.load(PathBuf::from(&path)).unwrap();
        let text = engine.transcribe(vec![0.0; 4_000]).unwrap();
        assert!(
            text.trim().len() < 40,
            "invented text from silence: {text:?}"
        );
    }
}
