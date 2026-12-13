//! Resumable, checksum-verified model downloads.
//!
//! The flow (partial file, resume with a Range request, SHA-256 verify, then
//! rename) follows hex's `download_artifact` (https://github.com/anomalyco/hex,
//! `src/transcription/models.rs`, `src/net/download.rs`).
//! Copyright (c) 2026 Christopher Langton. MIT License; see `models.rs` for the
//! full notice.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use reqwest::StatusCode;
use reqwest::header::{CONTENT_RANGE, RANGE};
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;

const DEFAULT_ENDPOINT: &str = "https://huggingface.co";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    Downloading,
    Verifying,
}

#[derive(Debug)]
pub enum DownloadError {
    Network(String),
    Io(std::io::Error),
    /// The finished file had the wrong size or SHA-256; it was deleted.
    Checksum,
    Cancelled,
}

impl std::fmt::Display for DownloadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(reason) => write!(f, "Download failed: {reason}"),
            Self::Io(error) => write!(f, "Couldn't save the model: {error}"),
            Self::Checksum => f.write_str("The downloaded model didn't match its checksum"),
            Self::Cancelled => f.write_str("Download cancelled"),
        }
    }
}

impl std::error::Error for DownloadError {}

impl From<std::io::Error> for DownloadError {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error)
    }
}

impl From<reqwest::Error> for DownloadError {
    fn from(error: reqwest::Error) -> Self {
        Self::Network(error.to_string())
    }
}

/// What to fetch and how to check it.
pub struct Artifact<'a> {
    pub url: &'a str,
    pub bytes: u64,
    pub sha256: &'a str,
}

/// The file a download in progress writes to, next to `dest`.
pub fn partial_path(dest: &Path) -> PathBuf {
    let mut name = dest.file_name().unwrap_or_default().to_os_string();
    name.push(".partial");
    dest.with_file_name(name)
}

/// Downloads `artifact` to `dest`. Bytes go to [`partial_path`] first, which a
/// later call resumes from; the file is renamed to `dest` only once its size
/// and SHA-256 match. A checksum mismatch deletes the partial file; network
/// errors and cancellation keep it for the retry.
pub async fn fetch_verified(
    client: &reqwest::Client,
    artifact: &Artifact<'_>,
    dest: &Path,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(Stage, u64),
) -> Result<(), DownloadError> {
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let partial = partial_path(dest);
    let mut have = tokio::fs::metadata(&partial).await.map_or(0, |meta| meta.len());
    if have > artifact.bytes {
        tokio::fs::remove_file(&partial).await?;
        have = 0;
    }

    if have < artifact.bytes {
        let mut request = client.get(artifact.url);
        if have > 0 {
            request = request.header(RANGE, format!("bytes={have}-"));
        }
        let mut response = request.send().await?;
        let status = response.status();
        let append = match status {
            StatusCode::PARTIAL_CONTENT if range_start(&response) == Some(have) => true,
            // The server ignored the range: start over.
            StatusCode::OK => false,
            // Nothing past what we have.
            StatusCode::RANGE_NOT_SATISFIABLE => true,
            _ => {
                let reason = format!("the server answered {status}");
                return Err(DownloadError::Network(reason));
            }
        };
        if !append {
            have = 0;
        }
        let mut file = tokio::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .append(append)
            .truncate(!append)
            .open(&partial)
            .await?;
        on_progress(Stage::Downloading, have);
        if status != StatusCode::RANGE_NOT_SATISFIABLE {
            while let Some(chunk) = response.chunk().await? {
                if cancel.load(Ordering::Relaxed) {
                    file.flush().await?;
                    return Err(DownloadError::Cancelled);
                }
                file.write_all(&chunk).await?;
                have += chunk.len() as u64;
                on_progress(Stage::Downloading, have);
                if have > artifact.bytes {
                    break;
                }
            }
        }
        file.flush().await?;
        file.sync_all().await?;
    }

    on_progress(Stage::Verifying, have);
    let expected = artifact.sha256.to_ascii_lowercase();
    let bytes = artifact.bytes;
    let path = partial.clone();
    let verified = tokio::task::spawn_blocking(move || matches_pin(&path, bytes, &expected))
        .await
        .map_err(|error| DownloadError::Io(std::io::Error::other(error)))??;
    if !verified {
        tokio::fs::remove_file(&partial).await?;
        return Err(DownloadError::Checksum);
    }
    tokio::fs::rename(&partial, dest).await?;
    Ok(())
}

fn range_start(response: &reqwest::Response) -> Option<u64> {
    let value = response.headers().get(CONTENT_RANGE)?.to_str().ok()?;
    let (start, _) = value.strip_prefix("bytes ")?.split_once('-')?;
    start.trim().parse().ok()
}

/// Whether the file at `path` has `bytes` bytes and that SHA-256 (lowercase hex).
fn matches_pin(path: &Path, bytes: u64, sha256: &str) -> std::io::Result<bool> {
    let mut file = std::fs::File::open(path)?;
    if file.metadata()?.len() != bytes {
        return Ok(false);
    }
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; 1 << 20];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hasher.finalize()) == sha256)
}

/// `{endpoint}/{repository}/resolve/{revision}/{filename}` on `HF_ENDPOINT`.
pub fn hf_url(repository: &str, revision: &str, filename: &str) -> String {
    let endpoint = hf_endpoint(std::env::var("HF_ENDPOINT").ok().as_deref());
    format!("{endpoint}/{repository}/resolve/{revision}/{filename}")
}

/// An `HF_ENDPOINT` value as a base URL: HTTPS, with a host and no user info,
/// query or fragment. Anything else keeps huggingface.co. The pinned SHA-256
/// still guards every byte a mirror serves.
pub fn hf_endpoint(value: Option<&str>) -> String {
    let Some(value) = value.map(str::trim).filter(|value| !value.is_empty()) else {
        return DEFAULT_ENDPOINT.to_owned();
    };
    let valid = reqwest::Url::parse(value).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str().is_some_and(|host| !host.is_empty())
            && url.username().is_empty()
            && url.password().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
    });
    if valid {
        value.trim_end_matches('/').to_owned()
    } else {
        eprintln!("ignoring HF_ENDPOINT {value:?}; model downloads use huggingface.co");
        DEFAULT_ENDPOINT.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    /// Serves `body` over HTTP/1.1, honouring `Range: bytes=N-`, and records
    /// each request's Range header.
    struct Server {
        url: String,
        ranges: Arc<Mutex<Vec<Option<String>>>>,
    }

    impl Server {
        fn start(body: Vec<u8>) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}/model.gguf", listener.local_addr().unwrap());
            let ranges = Arc::new(Mutex::new(Vec::new()));
            let seen = ranges.clone();
            std::thread::spawn(move || {
                for stream in listener.incoming() {
                    let mut stream = stream.unwrap();
                    let mut reader = BufReader::new(stream.try_clone().unwrap());
                    let mut range = None;
                    loop {
                        let mut line = String::new();
                        reader.read_line(&mut line).unwrap();
                        if line.trim().is_empty() {
                            break;
                        }
                        if let Some((name, value)) = line.split_once(':')
                            && name.eq_ignore_ascii_case("range")
                        {
                            range = Some(value.trim().to_owned());
                        }
                    }
                    seen.lock().unwrap().push(range.clone());
                    let start = range
                        .as_deref()
                        .and_then(|r| r.strip_prefix("bytes="))
                        .and_then(|r| r.trim_end_matches('-').parse::<usize>().ok());
                    let head = match start {
                        Some(start) => format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {start}-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body.len() - 1,
                            body.len(),
                            body.len() - start
                        ),
                        None => format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body.len()
                        ),
                    };
                    stream.write_all(head.as_bytes()).unwrap();
                    stream.write_all(&body[start.unwrap_or(0)..]).unwrap();
                }
            });
            Self { url, ranges }
        }

        fn ranges(&self) -> Vec<Option<String>> {
            self.ranges.lock().unwrap().clone()
        }
    }

    fn body() -> Vec<u8> {
        (0..200_000u32).map(|i| (i % 251) as u8).collect()
    }

    fn sha256_hex(bytes: &[u8]) -> String {
        format!("{:x}", Sha256::digest(bytes))
    }

    async fn fetch(
        server: &Server,
        body: &[u8],
        sha256: &str,
        dest: &Path,
    ) -> Result<(), DownloadError> {
        let artifact = Artifact {
            url: &server.url,
            bytes: body.len() as u64,
            sha256,
        };
        fetch_verified(&reqwest::Client::new(), &artifact, dest, &AtomicBool::new(false), |_, _| {})
            .await
    }

    #[tokio::test]
    async fn downloads_verifies_and_renames() {
        let body = body();
        let server = Server::start(body.clone());
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("models").join("model.gguf");
        let artifact = Artifact {
            url: &server.url,
            bytes: body.len() as u64,
            sha256: &sha256_hex(&body),
        };
        let mut last = None;
        let cancel = AtomicBool::new(false);
        fetch_verified(&reqwest::Client::new(), &artifact, &dest, &cancel, |stage, done| {
            last = Some((stage, done))
        })
        .await
        .unwrap();

        assert_eq!(std::fs::read(&dest).unwrap(), body);
        assert!(!partial_path(&dest).exists());
        assert_eq!(last, Some((Stage::Verifying, body.len() as u64)));
        assert_eq!(server.ranges(), vec![None]);
    }

    #[tokio::test]
    async fn a_checksum_mismatch_deletes_the_partial_file() {
        let body = body();
        let server = Server::start(body.clone());
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("model.gguf");

        let result = fetch(&server, &body, &"0".repeat(64), &dest).await;

        assert!(matches!(result, Err(DownloadError::Checksum)));
        assert!(!dest.exists());
        assert!(!partial_path(&dest).exists());
    }

    #[tokio::test]
    async fn resumes_from_a_partial_file() {
        let body = body();
        let server = Server::start(body.clone());
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("model.gguf");
        std::fs::write(partial_path(&dest), &body[..70_000]).unwrap();

        fetch(&server, &body, &sha256_hex(&body), &dest).await.unwrap();

        assert_eq!(std::fs::read(&dest).unwrap(), body);
        assert_eq!(server.ranges(), vec![Some("bytes=70000-".to_owned())]);
    }

    #[tokio::test]
    async fn a_complete_partial_file_is_verified_without_a_request() {
        let body = body();
        let server = Server::start(body.clone());
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("model.gguf");
        std::fs::write(partial_path(&dest), &body).unwrap();

        fetch(&server, &body, &sha256_hex(&body), &dest).await.unwrap();

        assert_eq!(std::fs::read(&dest).unwrap(), body);
        assert!(server.ranges().is_empty());
    }

    #[tokio::test]
    async fn cancelling_keeps_the_partial_file() {
        let body = body();
        let server = Server::start(body.clone());
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("model.gguf");
        let artifact = Artifact {
            url: &server.url,
            bytes: body.len() as u64,
            sha256: &sha256_hex(&body),
        };
        let cancel = AtomicBool::new(false);
        let result = fetch_verified(&reqwest::Client::new(), &artifact, &dest, &cancel, |_, done| {
            if done > 0 {
                cancel.store(true, Ordering::Relaxed);
            }
        })
        .await;

        assert!(matches!(result, Err(DownloadError::Cancelled)));
        assert!(!dest.exists());
        assert!(partial_path(&dest).exists());
    }

    #[test]
    fn hf_endpoint_accepts_only_plain_https_urls() {
        assert_eq!(hf_endpoint(None), "https://huggingface.co");
        assert_eq!(hf_endpoint(Some(" ")), "https://huggingface.co");
        assert_eq!(hf_endpoint(Some("https://hf-mirror.com/")), "https://hf-mirror.com");
        assert_eq!(hf_endpoint(Some("http://hf-mirror.com")), "https://huggingface.co");
        assert_eq!(hf_endpoint(Some("https://u:p@hf-mirror.com")), "https://huggingface.co");
        assert_eq!(hf_endpoint(Some("https://hf-mirror.com/?x=1")), "https://huggingface.co");
    }
}
