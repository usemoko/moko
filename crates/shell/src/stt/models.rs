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
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// The models moko can download.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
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
pub struct ModelStore {
    root: PathBuf,
    hf_cache: Option<PathBuf>,
    default: ModelId,
}

impl ModelStore {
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
    /// A file counts only at its pinned size, and a cache symlink only when its
    /// blob is named by the pinned SHA-256.
    pub fn locate(&self, id: ModelId) -> Option<Located> {
        let entry = id.entry();
        if let Some(path) = self.hf_cache_path(entry) {
            return Some(Located { path, source: Source::HfCache });
        }
        let path = self.managed_path(entry);
        has_size(&path, entry.bytes).then_some(Located { path, source: Source::App })
    }

    fn hf_cache_path(&self, entry: &CatalogEntry) -> Option<PathBuf> {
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
        assert_eq!(default_model_for_locale("en-US"), ModelId::ParakeetUnifiedEn);
        assert_eq!(default_model_for_locale("en_GB.UTF-8"), ModelId::ParakeetUnifiedEn);
        assert_eq!(default_model_for_locale("pt-BR"), ModelId::ParakeetV3);
        assert_eq!(default_model_for_locale("de_DE.UTF-8"), ModelId::ParakeetV3);
        assert_eq!(default_model_for_locale("ja-JP"), ModelId::WhisperLargeV3Turbo);
        assert_eq!(default_model_for_locale("zh-Hans-CN"), ModelId::WhisperLargeV3Turbo);
        // hex ranks Whisper above Parakeet v3 for Finnish and Danish.
        assert_eq!(default_model_for_locale("fi-FI"), ModelId::WhisperLargeV3Turbo);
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
            Self { _dir: dir, app, hub }
        }

        fn store(&self) -> ModelStore {
            ModelStore::new(&self.app, Some(self.hub.clone()), ModelId::ParakeetUnifiedEn)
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
            fs::File::create(&path).unwrap().set_len(entry.bytes).unwrap();
            path
        }
    }

    #[test]
    fn locate_prefers_the_hugging_face_cache_then_app_data() {
        let fx = Fixture::new();
        let entry = ModelId::ParakeetV2.entry();
        assert_eq!(fx.store().locate(entry.id), None);

        let app = fx.put_in_app(entry);
        assert_eq!(
            fx.store().locate(entry.id),
            Some(Located { path: app, source: Source::App })
        );

        let hub = fx.put_in_hub(entry, entry.bytes);
        assert_eq!(
            fx.store().locate(entry.id),
            Some(Located { path: hub, source: Source::HfCache })
        );
    }

    #[test]
    fn locate_ignores_a_cached_file_of_the_wrong_size() {
        let fx = Fixture::new();
        let entry = ModelId::ParakeetV2.entry();
        fx.put_in_hub(entry, 1024);
        assert_eq!(fx.store().locate(entry.id), None);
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
            Some(Located { path: file, source: Source::HfCache })
        );
    }
}
