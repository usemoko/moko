//! Speech-to-text model catalog, install state and the active-model setting.
//!
//! The catalog pins, the locale default and the Hugging Face cache lookup are
//! ported from hex (https://github.com/anomalyco/hex,
//! `src/transcription/{artifacts,definitions,models,found_models}.rs`).
//!
//! Copyright (c) 2026 Christopher Langton
//!
//! Permission is hereby granted, free of charge, to any person obtaining a copy
//! of this software and associated documentation files (the "Software"), to deal
//! in the Software without restriction, including without limitation the rights
//! to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//! copies of the Software, and to permit persons to whom the Software is
//! furnished to do so, subject to the following conditions:
//!
//! The above copyright notice and this permission notice shall be included in all
//! copies or substantial portions of the Software.
//!
//! THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
//! IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
//! FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//! AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
//! LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//! OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
//! SOFTWARE.

use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// The models moko can download.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum ModelId {
    ParakeetUnifiedEn,
    ParakeetV3,
    ParakeetV2,
    WhisperLargeV3Turbo,
}

/// A pinned GGUF on Hugging Face.
#[derive(Debug)]
pub struct CatalogEntry {
    pub id: ModelId,
    pub name: &'static str,
    pub repository: &'static str,
    pub filename: &'static str,
    pub revision: &'static str,
    pub bytes: u64,
    pub sha256: &'static str,
    /// ISO 639-1 codes; empty means every Whisper language.
    pub languages: &'static [&'static str],
}

pub const PARAKEET_V3_LANGUAGES: &[&str] = &[
    "bg", "hr", "cs", "da", "nl", "en", "et", "fi", "fr", "de", "el", "hu", "it", "lv", "lt", "mt",
    "pl", "pt", "ro", "ru", "sk", "sl", "es", "sv", "uk",
];

pub const CATALOG: &[CatalogEntry] = &[
    CatalogEntry {
        id: ModelId::ParakeetUnifiedEn,
        name: "Parakeet Unified English",
        repository: "handy-computer/parakeet-unified-en-0.6b-gguf",
        filename: "parakeet-unified-en-0.6b-Q8_0.gguf",
        revision: "7e948f21b7bdbac698d3318db9d350f1096f3b6c",
        bytes: 731_357_568,
        sha256: "4b50b6dd862bf6e346929aaf4f5eaacec003bfa3f56462d6c874b41ef2f38795",
        languages: &["en"],
    },
    CatalogEntry {
        id: ModelId::ParakeetV3,
        name: "Parakeet v3",
        repository: "handy-computer/parakeet-tdt-0.6b-v3-gguf",
        filename: "parakeet-tdt-0.6b-v3-Q8_0.gguf",
        revision: "85ac09ea12fc4b1112fa76810059364bc6adc9de",
        bytes: 739_508_576,
        sha256: "5859f77944efcd8eafa23a6350731960b2b55b2203df51f319665c807d802cc7",
        languages: PARAKEET_V3_LANGUAGES,
    },
    CatalogEntry {
        id: ModelId::ParakeetV2,
        name: "Parakeet v2",
        repository: "handy-computer/parakeet-tdt-0.6b-v2-gguf",
        filename: "parakeet-tdt-0.6b-v2-Q8_0.gguf",
        revision: "07cee0616125a08ef619729bb47f40ef747e4bc4",
        bytes: 729_574_912,
        sha256: "f0d0e99cebb6d3b83f1f7069b82b5d3c2e39a54545b0da039cb4bafd9c4e5caa",
        languages: &["en"],
    },
    CatalogEntry {
        id: ModelId::WhisperLargeV3Turbo,
        name: "Whisper large-v3-turbo",
        repository: "handy-computer/whisper-large-v3-turbo-gguf",
        filename: "whisper-large-v3-turbo-Q8_0.gguf",
        revision: "d222c9f621c1128299248f2ded4d8a1820519780",
        bytes: 886_381_824,
        sha256: "d5e65f2b0828802ae2c231673d31982cebe3a778c95d9494a9f3efee6bd17448",
        languages: &[],
    },
];

impl ModelId {
    /// The id the webview and the settings file use.
    pub fn slug(self) -> &'static str {
        match self {
            Self::ParakeetUnifiedEn => "parakeet-unified-en",
            Self::ParakeetV3 => "parakeet-v3",
            Self::ParakeetV2 => "parakeet-v2",
            Self::WhisperLargeV3Turbo => "whisper-large-v3-turbo",
        }
    }

    pub fn entry(self) -> &'static CatalogEntry {
        CATALOG
            .iter()
            .find(|entry| entry.id == self)
            .expect("every id is in the catalog")
    }
}

/// The first model to offer for a locale such as `pt-BR` or `de_DE.UTF-8`.
pub fn default_model_for_locale(locale: &str) -> ModelId {
    let language = locale
        .split(['-', '_', '.', '@'])
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    match language.as_str() {
        "" | "c" | "posix" | "en" => ModelId::ParakeetUnifiedEn,
        // hex recommends Whisper over Parakeet v3 for these two.
        "fi" | "da" => ModelId::WhisperLargeV3Turbo,
        code if PARAKEET_V3_LANGUAGES.contains(&code) => ModelId::ParakeetV3,
        _ => ModelId::WhisperLargeV3Turbo,
    }
}

/// Where a catalog model was found.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Source {
    /// The Hugging Face hub cache. Moko reads it but never writes or deletes.
    HfCache,
    /// Moko's app-data models dir; moko owns these files.
    App,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Located {
    pub path: PathBuf,
    pub source: Source,
}

/// Model files and the voice settings under moko's app-data dir.
#[derive(Clone)]
pub struct ModelStore {
    root: PathBuf,
    hf_cache: Option<PathBuf>,
    default: ModelId,
}

/// The file the engine should load for the active model, or `None` when it
/// isn't downloaded (or a custom file went missing). Does blocking file I/O.
pub fn active_model_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    ModelStore::for_app(app).ok()?.active_model_path()
}

impl ModelStore {
    /// The store in `<app-data>/voice`, with the system's HF cache and locale.
    pub fn for_app(app: &tauri::AppHandle) -> tauri::Result<Self> {
        use tauri::Manager;
        let root = app.path().app_data_dir()?.join("voice");
        Ok(Self::new(&root, hf_hub_cache_dir(), default_model()))
    }

    /// `root` is moko's voice dir in app-data, `hf_cache` the hub cache
    /// ([`hf_hub_cache_dir`]), `default` the model used until one is chosen.
    pub fn new(root: &Path, hf_cache: Option<PathBuf>, default: ModelId) -> Self {
        Self {
            root: root.to_path_buf(),
            hf_cache,
            default,
        }
    }

    /// Where moko downloads `entry` to.
    pub fn managed_path(&self, entry: &CatalogEntry) -> PathBuf {
        self.root.join("models").join(entry.filename)
    }

    /// The pinned revision in the hub cache if present, else moko's download.
    /// A file counts only at its pinned size. A cache copy counts when it's a
    /// symlink to the blob named by the pinned SHA-256, or a plain file that
    /// [`Self::adopt_hf_cache`] hashed and hasn't changed since. Cheap: no
    /// hashing.
    pub fn locate(&self, id: ModelId) -> Option<Located> {
        self.locate_entry(id.entry())
    }

    fn locate_entry(&self, entry: &CatalogEntry) -> Option<Located> {
        if let Some(path) = self.hf_cache_path(entry) {
            return Some(Located {
                path,
                source: Source::HfCache,
            });
        }
        let path = self.managed_path(entry);
        has_size(&path, entry.bytes).then_some(Located {
            path,
            source: Source::App,
        })
    }

    /// Checks a plain-file copy of `entry` in the hub cache against the pinned
    /// SHA-256, once, and records a receipt so [`Self::locate`] trusts it until
    /// the file changes. Returns whether the cache now has a usable copy.
    /// Hashes the whole file, so call it off the async runtime.
    pub fn adopt_hf_cache(&self, entry: &CatalogEntry) -> io::Result<bool> {
        if self.hf_cache_path(entry).is_some() {
            return Ok(true);
        }
        let Some(path) = self.hf_cache_candidate(entry) else {
            return Ok(false);
        };
        let sha256 = super::download::sha256_file(&path)?;
        if sha256 != entry.sha256.to_ascii_lowercase() {
            return Ok(false);
        }
        let receipt = Receipt::of(&path, sha256)?;
        let file = self.receipt_path(entry);
        fs::create_dir_all(self.root.join("hf-cache"))?;
        let temp = file.with_extension("json.tmp");
        fs::write(&temp, serde_json::to_vec_pretty(&receipt)?)?;
        fs::rename(temp, file)?;
        Ok(true)
    }

    /// The pinned snapshot file in the hub cache at the pinned size, verified
    /// or not. A symlink to a blob other than the pinned SHA-256 never counts.
    pub fn hf_cache_candidate(&self, entry: &CatalogEntry) -> Option<PathBuf> {
        let repo = format!("models--{}", entry.repository.replace('/', "--"));
        let path = self
            .hf_cache
            .as_ref()?
            .join(repo)
            .join("snapshots")
            .join(entry.revision)
            .join(entry.filename);
        if !has_size(&path, entry.bytes) {
            return None;
        }
        if let Ok(target) = fs::read_link(&path) {
            let blob = target.file_name()?.to_string_lossy().to_ascii_lowercase();
            if blob != entry.sha256 {
                return None;
            }
        }
        Some(path)
    }

    fn hf_cache_path(&self, entry: &CatalogEntry) -> Option<PathBuf> {
        let path = self.hf_cache_candidate(entry)?;
        if fs::symlink_metadata(&path).is_ok_and(|meta| meta.is_symlink()) {
            return Some(path);
        }
        let receipt: Receipt =
            serde_json::from_slice(&fs::read(self.receipt_path(entry)).ok()?).ok()?;
        receipt.holds(&path, entry.sha256).then_some(path)
    }

    fn receipt_path(&self, entry: &CatalogEntry) -> PathBuf {
        self.root
            .join("hf-cache")
            .join(format!("{}.json", entry.id.slug()))
    }
}

/// Moko's note that it hashed a hub-cache file in full and it matched: the
/// file is trusted while its path, size and modification time stay the same.
#[derive(Serialize, Deserialize)]
struct Receipt {
    path: PathBuf,
    bytes: u64,
    modified_ns: u64,
    sha256: String,
}

impl Receipt {
    fn of(path: &Path, sha256: String) -> io::Result<Self> {
        let meta = fs::metadata(path)?;
        Ok(Self {
            path: path.to_path_buf(),
            bytes: meta.len(),
            modified_ns: modified_ns(&meta)
                .ok_or_else(|| io::Error::other("no modification time"))?,
            sha256,
        })
    }

    fn holds(&self, path: &Path, sha256: &str) -> bool {
        self.path == path
            && self.sha256.eq_ignore_ascii_case(sha256)
            && fs::metadata(path).is_ok_and(|meta| {
                meta.len() == self.bytes && modified_ns(&meta) == Some(self.modified_ns)
            })
    }
}

fn modified_ns(meta: &fs::Metadata) -> Option<u64> {
    let modified = meta.modified().ok()?;
    u64::try_from(
        modified
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_nanos(),
    )
    .ok()
}

impl ModelStore {
    /// The chosen model, or the locale default until one is chosen. A custom
    /// model that was removed falls back to the default too.
    pub fn active(&self) -> ModelChoice {
        let settings = self.settings();
        match settings.active.and_then(|id| id.parse().ok()) {
            Some(ModelChoice::Custom(id)) if !settings.custom.iter().any(|m| m.id == id) => {
                ModelChoice::Catalog(self.default)
            }
            Some(choice) => choice,
            None => ModelChoice::Catalog(self.default),
        }
    }

    pub fn set_active(&self, choice: &ModelChoice) -> io::Result<()> {
        let mut settings = self.settings();
        if let ModelChoice::Custom(id) = choice
            && !settings.custom.iter().any(|m| &m.id == id)
        {
            return Err(io::Error::new(
                io::ErrorKind::NotFound,
                "no such model file",
            ));
        }
        settings.active = Some(choice.to_string());
        self.save(&settings)
    }

    /// The file the engine should load, if the active model is on disk.
    pub fn active_model_path(&self) -> Option<PathBuf> {
        match self.active() {
            ModelChoice::Catalog(id) => self.locate(id).map(|found| found.path),
            ModelChoice::Custom(id) => self
                .custom_models()
                .into_iter()
                .find(|m| m.id == id)
                .map(|m| m.path)
                .filter(|path| path.is_file()),
        }
    }

    pub fn custom_models(&self) -> Vec<CustomModel> {
        self.settings().custom
    }

    /// Adds a GGUF file where it is; moko never copies, moves or deletes it.
    pub fn add_custom(&self, path: &Path) -> io::Result<CustomModel> {
        let path = fs::canonicalize(path)?;
        let mut magic = [0; 4];
        fs::File::open(&path)?
            .read_exact(&mut magic)
            .map_err(|_| not_gguf())?;
        if &magic != b"GGUF" {
            return Err(not_gguf());
        }
        let digest = Sha256::digest(path.as_os_str().as_encoded_bytes());
        let id = format!("custom-{:x}", digest)[..23].to_owned();
        let mut settings = self.settings();
        if let Some(existing) = settings.custom.iter().find(|m| m.id == id) {
            return Ok(existing.clone());
        }
        let name = path
            .file_stem()
            .map(|stem| stem.to_string_lossy().into_owned())
            .unwrap_or_else(|| id.clone());
        let model = CustomModel { id, name, path };
        settings.custom.push(model.clone());
        self.save(&settings)?;
        Ok(model)
    }

    /// Deletes a downloaded model and its partial file, or forgets a custom one.
    /// Files in the Hugging Face cache and custom files are left alone.
    pub fn delete(&self, choice: &ModelChoice) -> io::Result<()> {
        match choice {
            ModelChoice::Catalog(id) => {
                let path = self.managed_path(id.entry());
                remove_if_present(&path)?;
                remove_if_present(&super::download::partial_path(&path))
            }
            ModelChoice::Custom(id) => {
                let mut settings = self.settings();
                settings.custom.retain(|m| &m.id != id);
                if settings.active.as_deref() == Some(id) {
                    settings.active = None;
                }
                self.save(&settings)
            }
        }
    }

    fn settings_path(&self) -> PathBuf {
        self.root.join("settings.json")
    }

    fn settings(&self) -> Settings {
        fs::read(self.settings_path())
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    fn save(&self, settings: &Settings) -> io::Result<()> {
        fs::create_dir_all(&self.root)?;
        let path = self.settings_path();
        let temp = path.with_extension("json.tmp");
        fs::write(&temp, serde_json::to_vec_pretty(settings)?)?;
        fs::rename(temp, path)
    }
}

/// A model the user can pick: a catalog entry or a custom GGUF. Written as the
/// catalog slug (`parakeet-v3`) or the custom id (`custom-<16 hex>`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ModelChoice {
    Catalog(ModelId),
    Custom(String),
}

impl std::fmt::Display for ModelChoice {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Catalog(id) => f.write_str(id.slug()),
            Self::Custom(id) => f.write_str(id),
        }
    }
}

impl std::str::FromStr for ModelChoice {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        if let Some(entry) = CATALOG.iter().find(|entry| entry.id.slug() == value) {
            return Ok(Self::Catalog(entry.id));
        }
        if value.starts_with("custom-") {
            return Ok(Self::Custom(value.to_owned()));
        }
        Err(format!("Unknown voice model: {value}"))
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CustomModel {
    pub id: String,
    pub name: String,
    pub path: PathBuf,
}

#[derive(Default, Serialize, Deserialize)]
struct Settings {
    active: Option<String>,
    #[serde(default)]
    custom: Vec<CustomModel>,
}

fn not_gguf() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "That file isn't a GGUF model")
}

fn remove_if_present(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

fn has_size(path: &Path, bytes: u64) -> bool {
    fs::metadata(path).is_ok_and(|meta| meta.is_file() && meta.len() == bytes)
}

/// The Hugging Face hub cache: `HF_HUB_CACHE`, else `HF_HOME/hub`, else
/// `~/.cache/huggingface/hub`.
pub fn hf_hub_cache_dir() -> Option<PathBuf> {
    let var = |name| std::env::var_os(name).filter(|value| !value.is_empty());
    if let Some(dir) = var("HF_HUB_CACHE") {
        return Some(dir.into());
    }
    if let Some(home) = var("HF_HOME") {
        return Some(PathBuf::from(home).join("hub"));
    }
    std::env::home_dir().map(|home| home.join(".cache").join("huggingface").join("hub"))
}

/// [`default_model_for_locale`] for the OS's preferred UI locale.
pub fn default_model() -> ModelId {
    default_model_for_locale(&sys_locale::get_locale().unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_model_follows_the_locale() {
        assert_eq!(
            default_model_for_locale("en-US"),
            ModelId::ParakeetUnifiedEn
        );
        assert_eq!(
            default_model_for_locale("en_GB.UTF-8"),
            ModelId::ParakeetUnifiedEn
        );
        assert_eq!(default_model_for_locale("pt-BR"), ModelId::ParakeetV3);
        assert_eq!(default_model_for_locale("de_DE.UTF-8"), ModelId::ParakeetV3);
        assert_eq!(
            default_model_for_locale("ja-JP"),
            ModelId::WhisperLargeV3Turbo
        );
        assert_eq!(
            default_model_for_locale("zh-Hans-CN"),
            ModelId::WhisperLargeV3Turbo
        );
        // hex ranks Whisper above Parakeet v3 for Finnish and Danish.
        assert_eq!(
            default_model_for_locale("fi-FI"),
            ModelId::WhisperLargeV3Turbo
        );
        assert_eq!(default_model_for_locale("da"), ModelId::WhisperLargeV3Turbo);
        // POSIX or empty locales fall back to English, as hex does.
        assert_eq!(default_model_for_locale("C"), ModelId::ParakeetUnifiedEn);
        assert_eq!(default_model_for_locale(""), ModelId::ParakeetUnifiedEn);
    }

    struct Fixture {
        _dir: tempfile::TempDir,
        app: PathBuf,
        hub: PathBuf,
    }

    impl Fixture {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let app = dir.path().join("app");
            let hub = dir.path().join("hub");
            Self {
                _dir: dir,
                app,
                hub,
            }
        }

        fn store(&self) -> ModelStore {
            ModelStore::new(
                &self.app,
                Some(self.hub.clone()),
                ModelId::ParakeetUnifiedEn,
            )
        }

        /// A sparse file of the pinned size at the pinned snapshot path.
        fn put_in_hub(&self, entry: &CatalogEntry, bytes: u64) -> PathBuf {
            let repo = format!("models--{}", entry.repository.replace('/', "--"));
            let snapshot = self.hub.join(repo).join("snapshots").join(entry.revision);
            fs::create_dir_all(&snapshot).unwrap();
            let path = snapshot.join(entry.filename);
            fs::File::create(&path).unwrap().set_len(bytes).unwrap();
            path
        }

        fn put_in_app(&self, entry: &CatalogEntry) -> PathBuf {
            let path = self.store().managed_path(entry);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::File::create(&path)
                .unwrap()
                .set_len(entry.bytes)
                .unwrap();
            path
        }

        fn write_in_hub(&self, entry: &CatalogEntry, content: &[u8]) -> PathBuf {
            let path = self.put_in_hub(entry, 0);
            fs::write(&path, content).unwrap();
            path
        }
    }

    /// A catalog entry pinned to `content`, small enough to hash in a test.
    fn entry_for(content: &[u8]) -> &'static CatalogEntry {
        let sha256 = format!("{:x}", Sha256::digest(content));
        Box::leak(Box::new(CatalogEntry {
            id: ModelId::ParakeetV2,
            name: "Test model",
            repository: "test/model",
            filename: "model.gguf",
            revision: "0123abcd",
            bytes: content.len() as u64,
            sha256: Box::leak(sha256.into_boxed_str()),
            languages: &[],
        }))
    }

    #[test]
    fn locate_prefers_a_checked_hugging_face_copy_then_app_data() {
        let fx = Fixture::new();
        let entry = entry_for(b"pinned model bytes");
        assert_eq!(fx.store().locate_entry(entry), None);

        let app = fx.put_in_app(entry);
        assert_eq!(
            fx.store().locate_entry(entry),
            Some(Located {
                path: app,
                source: Source::App
            })
        );

        let hub = fx.write_in_hub(entry, b"pinned model bytes");
        assert!(fx.store().adopt_hf_cache(entry).unwrap());
        assert_eq!(
            fx.store().locate_entry(entry),
            Some(Located {
                path: hub,
                source: Source::HfCache
            })
        );
    }

    #[test]
    fn a_cached_copy_counts_only_after_its_hash_is_checked_once() {
        let fx = Fixture::new();
        let entry = entry_for(b"pinned model bytes");
        let hub = fx.write_in_hub(entry, b"pinned model bytes");
        assert_eq!(fx.store().locate_entry(entry), None);

        assert!(fx.store().adopt_hf_cache(entry).unwrap());
        let found = Some(Located {
            path: hub.clone(),
            source: Source::HfCache,
        });
        // The receipt lives in moko's app data, so a fresh store trusts it.
        assert_eq!(fx.store().locate_entry(entry), found);

        // Another file of the same size isn't the one that was checked.
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(&hub, b"other model bytes!").unwrap();
        assert_eq!(fx.store().locate_entry(entry), None);
        assert!(!fx.store().adopt_hf_cache(entry).unwrap());
        assert_eq!(fx.store().locate_entry(entry), None);
    }

    #[test]
    fn locate_ignores_a_cached_file_of_the_wrong_size() {
        let fx = Fixture::new();
        let entry = ModelId::ParakeetV2.entry();
        fx.put_in_hub(entry, 1024);
        assert_eq!(fx.store().locate(entry.id), None);
    }

    fn gguf(dir: &Path, name: &str) -> PathBuf {
        let path = dir.join(name);
        fs::write(&path, b"GGUF\x03\0\0\0rest of the header").unwrap();
        path
    }

    #[test]
    fn the_active_model_defaults_to_the_locale_pick_and_persists() {
        let fx = Fixture::new();
        assert_eq!(
            fx.store().active(),
            ModelChoice::Catalog(ModelId::ParakeetUnifiedEn)
        );

        fx.store()
            .set_active(&ModelChoice::Catalog(ModelId::WhisperLargeV3Turbo))
            .unwrap();
        assert_eq!(
            fx.store().active(),
            ModelChoice::Catalog(ModelId::WhisperLargeV3Turbo)
        );
    }

    #[test]
    fn the_active_path_is_none_until_the_model_is_installed() {
        let fx = Fixture::new();
        let entry = ModelId::ParakeetUnifiedEn.entry();
        assert_eq!(fx.store().active_model_path(), None);
        let path = fx.put_in_app(entry);
        assert_eq!(fx.store().active_model_path(), Some(path));
    }

    #[test]
    fn a_custom_gguf_is_listed_and_can_be_made_active() {
        let fx = Fixture::new();
        let dir = tempfile::tempdir().unwrap();
        let file = gguf(dir.path(), "my-model.gguf");

        let custom = fx.store().add_custom(&file).unwrap();
        assert_eq!(custom.name, "my-model");
        assert_eq!(custom.path, file);
        assert_eq!(fx.store().custom_models(), vec![custom.clone()]);
        // Adding the same file again keeps one entry.
        assert_eq!(fx.store().add_custom(&file).unwrap(), custom);
        assert_eq!(fx.store().custom_models().len(), 1);

        let choice = ModelChoice::Custom(custom.id.clone());
        fx.store().set_active(&choice).unwrap();
        assert_eq!(fx.store().active_model_path(), Some(file));
    }

    #[test]
    fn a_file_that_is_not_gguf_is_refused() {
        let fx = Fixture::new();
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("notes.txt");
        fs::write(&file, b"hello").unwrap();
        assert!(fx.store().add_custom(&file).is_err());
        assert!(fx.store().custom_models().is_empty());
    }

    #[test]
    fn delete_removes_only_files_moko_owns() {
        let fx = Fixture::new();
        let entry = ModelId::ParakeetV2.entry();
        let app = fx.put_in_app(entry);
        fs::write(crate::stt::download::partial_path(&app), b"partial").unwrap();
        let hub = fx.put_in_hub(entry, entry.bytes);

        fx.store().delete(&ModelChoice::Catalog(entry.id)).unwrap();
        assert!(!app.exists());
        assert!(!crate::stt::download::partial_path(&app).exists());
        assert!(hub.exists());
    }

    #[test]
    fn deleting_a_custom_model_forgets_it_but_keeps_the_file() {
        let fx = Fixture::new();
        let dir = tempfile::tempdir().unwrap();
        let file = gguf(dir.path(), "mine.gguf");
        let custom = fx.store().add_custom(&file).unwrap();
        let choice = ModelChoice::Custom(custom.id);
        fx.store().set_active(&choice).unwrap();

        fx.store().delete(&choice).unwrap();
        assert!(file.exists());
        assert!(fx.store().custom_models().is_empty());
        assert_eq!(
            fx.store().active(),
            ModelChoice::Catalog(ModelId::ParakeetUnifiedEn)
        );
    }

    #[test]
    fn choices_round_trip_as_strings() {
        for choice in [
            ModelChoice::Catalog(ModelId::ParakeetV3),
            ModelChoice::Custom("custom-0123456789abcdef".into()),
        ] {
            assert_eq!(choice.to_string().parse::<ModelChoice>().unwrap(), choice);
        }
        assert_eq!(
            ModelChoice::Catalog(ModelId::ParakeetV3).to_string(),
            "parakeet-v3"
        );
        assert!("nope".parse::<ModelChoice>().is_err());
    }

    #[cfg(unix)]
    #[test]
    fn locate_trusts_a_cache_symlink_only_to_the_pinned_blob() {
        let fx = Fixture::new();
        let entry = ModelId::ParakeetV2.entry();
        let file = fx.put_in_hub(entry, entry.bytes);
        let blobs = fx.hub.join("blobs");
        fs::create_dir_all(&blobs).unwrap();

        let wrong = blobs.join("0".repeat(64));
        fs::rename(&file, &wrong).unwrap();
        std::os::unix::fs::symlink(&wrong, &file).unwrap();
        assert_eq!(fx.store().locate(entry.id), None);

        let pinned = blobs.join(entry.sha256);
        fs::rename(&wrong, &pinned).unwrap();
        fs::remove_file(&file).unwrap();
        std::os::unix::fs::symlink(&pinned, &file).unwrap();
        assert_eq!(
            fx.store().locate(entry.id),
            Some(Located {
                path: file,
                source: Source::HfCache
            })
        );
    }
}
