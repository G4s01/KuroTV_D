use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::header::{
    HeaderMap, HeaderName, HeaderValue, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, COOKIE,
    RANGE, USER_AGENT,
};
use reqwest::redirect::Policy;
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;
use url::Url;

use crate::http_client::{SharedCookieJar, DEFAULT_DESKTOP_USER_AGENT};
use crate::stream_proxy::{validate_upstream_url, StreamProxyState};

pub const MIN_VALID_VIDEO_BYTES: u64 = 16_384;
const PROGRESS_THROTTLE_MS: u128 = 180;
const PROBE_TIMEOUT_SECS: u64 = 8;

#[derive(Debug, Clone)]
struct ActiveTransferControl {
    cancel_token: CancellationToken,
    delete_partial: Arc<AtomicBool>,
}

#[derive(Clone)]
pub struct DownloadState {
    default_dir: PathBuf,
    http_client: reqwest::Client,
    cookie_jar: Arc<Mutex<SharedCookieJar>>,
    active_transfers: Arc<Mutex<HashMap<String, ActiveTransferControl>>>,
    allow_loopback_upstream: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEventPayload {
    pub id: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub progress: u8,
    pub speed_bytes_per_sec: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTransferOutcome {
    pub id: String,
    pub status: String, // "completed" | "paused" | "cancelled"
    pub file_path: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalFileStatus {
    pub exists: bool,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DownloadStorageStats {
    pub app_downloads_bytes: u64,
    pub free_disk_bytes: Option<u64>,
    pub active_directory: String,
    pub default_directory: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartDownloadRequest {
    pub id: String,
    pub anime_id: String,
    pub episode_number: u32,
    pub url: String,
    pub headers: Option<HashMap<String, String>>,
    pub custom_dir: Option<String>,
}

/// Sanitizes identifiers into safe single path segments free of traversal sequences.
pub fn sanitize_filename(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.chars().all(|c| c == '.') {
        return "unknown".to_string();
    }

    let mut sanitized: String = trimmed
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.' {
                c
            } else {
                '_'
            }
        })
        .collect();

    while sanitized.contains("..") {
        sanitized = sanitized.replace("..", "_");
    }
    while sanitized.starts_with('.') {
        sanitized.remove(0);
    }

    if sanitized.len() > 80 {
        sanitized.truncate(80);
    }

    if sanitized.is_empty() || sanitized.chars().all(|c| c == '.') {
        "unknown".to_string()
    } else {
        sanitized
    }
}

fn validate_download_url(raw_url: &str, allow_loopback: bool) -> Result<Url, String> {
    validate_upstream_url(raw_url, allow_loopback).map_err(|status| {
        if status == StatusCode::FORBIDDEN {
            "Host URL non consentito per il download (indirizzo privato o locale bloccato)"
                .to_string()
        } else {
            "URL download o schema non valido (richiesto http/https)".to_string()
        }
    })
}

pub fn resolve_download_root(
    default_dir: &Path,
    custom_dir: Option<&str>,
) -> Result<PathBuf, String> {
    let candidate = match custom_dir.map(str::trim).filter(|s| !s.is_empty()) {
        Some(custom) => {
            let pb = PathBuf::from(custom);
            if !pb.is_absolute() {
                return Err("La cartella download personalizzata deve essere un percorso assoluto".to_string());
            }
            pb
        }
        None => default_dir.to_path_buf(),
    };

    std::fs::create_dir_all(&candidate).map_err(|e| {
        format!(
            "Impossibile creare la cartella download {}: {e}",
            candidate.display()
        )
    })?;

    std::fs::canonicalize(&candidate).map_err(|e| {
        format!(
            "Impossibile risolvere la cartella download {}: {e}",
            candidate.display()
        )
    })
}

pub fn resolve_episode_paths(
    root_dir: &Path,
    anime_id: &str,
    episode_number: u32,
) -> Result<(PathBuf, PathBuf, PathBuf), String> {
    if episode_number == 0 {
        return Err("Numero episodio non valido (0)".to_string());
    }

    let safe_id = sanitize_filename(anime_id);
    std::fs::create_dir_all(root_dir)
        .map_err(|e| format!("Impossibile creare root download: {e}"))?;
    let canon_root = std::fs::canonicalize(root_dir)
        .map_err(|e| format!("Impossibile canonicalizzare root download: {e}"))?;

    let anime_dir = canon_root.join(&safe_id);
    std::fs::create_dir_all(&anime_dir)
        .map_err(|e| format!("Impossibile creare cartella serie: {e}"))?;
    let canon_anime = std::fs::canonicalize(&anime_dir)
        .map_err(|e| format!("Impossibile canonicalizzare cartella serie: {e}"))?;

    if !canon_anime.starts_with(&canon_root) {
        return Err("Path traversal bloccato nella cartella serie".to_string());
    }

    let final_path = canon_anime.join(format!("ep_{episode_number}.mp4"));
    let part_path = canon_anime.join(format!("ep_{episode_number}.mp4.part"));

    Ok((canon_anime, final_path, part_path))
}

pub fn validate_response_headers(
    status: StatusCode,
    content_type: Option<&str>,
) -> Result<(), String> {
    if !status.is_success() {
        return Err(format!("Errore server download (HTTP {})", status.as_u16()));
    }

    if let Some(ct) = content_type {
        let lower = ct.to_ascii_lowercase();
        let invalid = [
            "text/html",
            "text/plain",
            "application/vnd.apple.mpegurl",
            "application/x-mpegurl",
            "application/json",
            "application/xml",
            "text/xml",
        ];
        if invalid.iter().any(|bad| lower.contains(bad)) {
            return Err(format!(
                "Tipo contenuto non valido per salvataggio MP4 ({ct})"
            ));
        }
    }

    Ok(())
}

pub fn validate_first_video_chunk(chunk: &[u8]) -> Result<(), String> {
    let trimmed = chunk
        .strip_prefix(b"\xEF\xBB\xBF")
        .unwrap_or(chunk);
    let prefix = String::from_utf8_lossy(&trimmed[..trimmed.len().min(64)])
        .trim_start()
        .to_ascii_lowercase();

    if prefix.starts_with("#extm3u")
        || prefix.starts_with("<!doctype")
        || prefix.starts_with("<html")
        || prefix.starts_with("<?xml")
    {
        return Err(
            "Il server ha restituito una playlist HLS o pagina HTML invece di un flusso MP4"
                .to_string(),
        );
    }

    Ok(())
}

fn parse_total_bytes_from_content_range(header_val: &str) -> Option<u64> {
    let slash_idx = header_val.rfind('/')?;
    let total_str = header_val[slash_idx + 1..].trim();
    if total_str == "*" {
        return None;
    }
    total_str.parse::<u64>().ok().filter(|&n| n > 0)
}

fn parse_content_length(headers: &HeaderMap) -> Option<u64> {
    headers
        .get(CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok())
        .filter(|&n| n > 0)
}

fn extract_total_bytes_from_probe_headers(status: StatusCode, headers: &HeaderMap) -> Option<u64> {
    if status == StatusCode::PARTIAL_CONTENT {
        return headers
            .get(CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(parse_total_bytes_from_content_range);
    }
    if status.is_success() {
        return parse_content_length(headers);
    }
    None
}

fn compute_dir_size_recursive(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut sum = 0u64;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            sum = sum.saturating_add(compute_dir_size_recursive(&path));
        } else if let Ok(meta) = entry.metadata() {
            sum = sum.saturating_add(meta.len());
        }
    }
    sum
}

impl DownloadState {
    pub fn new(
        default_dir: PathBuf,
        cookie_jar: Arc<Mutex<SharedCookieJar>>,
    ) -> Result<Self, String> {
        Self::new_with_options(default_dir, cookie_jar, false)
    }

    #[cfg(test)]
    pub(crate) fn new_for_tests(
        default_dir: PathBuf,
        cookie_jar: Arc<Mutex<SharedCookieJar>>,
    ) -> Result<Self, String> {
        Self::new_with_options(default_dir, cookie_jar, true)
    }

    fn new_with_options(
        default_dir: PathBuf,
        cookie_jar: Arc<Mutex<SharedCookieJar>>,
        allow_loopback_upstream: bool,
    ) -> Result<Self, String> {
        std::fs::create_dir_all(&default_dir).map_err(|e| {
            format!(
                "Impossibile creare cartella predefinita download {}: {e}",
                default_dir.display()
            )
        })?;

        let canonical_default = std::fs::canonicalize(&default_dir).unwrap_or(default_dir);

        let http_client = reqwest::Client::builder()
            .redirect(Policy::custom(move |attempt| {
                if attempt.previous().len() >= 8 {
                    return attempt.stop();
                }
                if validate_upstream_url(attempt.url().as_str(), allow_loopback_upstream).is_err() {
                    return attempt.error(std::io::Error::new(
                        std::io::ErrorKind::PermissionDenied,
                        "Blocked download redirect to disallowed upstream host",
                    ));
                }
                attempt.follow()
            }))
            .connect_timeout(Duration::from_secs(15))
            .build()
            .map_err(|e| format!("Impossibile inizializzare reqwest downloader: {e}"))?;

        Ok(Self {
            default_dir: canonical_default,
            http_client,
            cookie_jar,
            active_transfers: Arc::new(Mutex::new(HashMap::new())),
            allow_loopback_upstream,
        })
    }

    pub fn default_dir(&self) -> &Path {
        &self.default_dir
    }

    /// Probes the remote MP4 file size via HEAD with a safe GET `Range: bytes=0-0` fallback.
    /// Never reads the response body and enforces the same SSRF validation as real downloads.
    pub async fn probe_file_size(
        &self,
        url: &str,
        extra_headers: Option<&HashMap<String, String>>,
    ) -> Result<Option<u64>, String> {
        let _parsed_url = validate_download_url(url, self.allow_loopback_upstream)?;
        let timeout = Duration::from_secs(PROBE_TIMEOUT_SECS);

        let head_headers = self.build_request_headers(url, extra_headers, None);
        let head_resp = self
            .http_client
            .head(url)
            .headers(head_headers)
            .timeout(timeout)
            .send()
            .await
            .map_err(|e| format!("Probe HEAD fallito: {e}"))?;

        let head_status = head_resp.status();
        let head_ct = head_resp
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string);

        if head_status.is_success() {
            validate_response_headers(head_status, head_ct.as_deref())?;
            if let Some(len) = parse_content_length(head_resp.headers()) {
                return Ok(Some(len));
            }
        } else if !matches!(
            head_status,
            StatusCode::METHOD_NOT_ALLOWED
                | StatusCode::FORBIDDEN
                | StatusCode::NOT_IMPLEMENTED
                | StatusCode::BAD_REQUEST
        ) {
            return Err(format!(
                "Errore probe dimensione (HTTP {})",
                head_status.as_u16()
            ));
        }

        drop(head_resp);

        let mut range_headers = self.build_request_headers(url, extra_headers, None);
        range_headers.insert(RANGE, HeaderValue::from_static("bytes=0-0"));

        let range_resp = self
            .http_client
            .get(url)
            .headers(range_headers)
            .timeout(timeout)
            .send()
            .await
            .map_err(|e| format!("Probe Range fallito: {e}"))?;

        let range_status = range_resp.status();
        let range_ct = range_resp
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string);

        validate_response_headers(range_status, range_ct.as_deref())?;
        let total = extract_total_bytes_from_probe_headers(range_status, range_resp.headers());
        drop(range_resp);
        Ok(total)
    }

    fn register_transfer(&self, id: &str) -> (CancellationToken, Arc<AtomicBool>) {
        let token = CancellationToken::new();
        let delete_partial = Arc::new(AtomicBool::new(false));
        let control = ActiveTransferControl {
            cancel_token: token.clone(),
            delete_partial: Arc::clone(&delete_partial),
        };
        if let Ok(mut guard) = self.active_transfers.lock() {
            if let Some(prev) = guard.insert(id.to_string(), control) {
                prev.delete_partial.store(false, Ordering::SeqCst);
                prev.cancel_token.cancel();
            }
        }
        (token, delete_partial)
    }

    fn unregister_transfer(&self, id: &str, token: &CancellationToken) {
        if let Ok(mut guard) = self.active_transfers.lock() {
            let matches_current = guard
                .get(id)
                .map(|c| c.cancel_token.is_cancelled() == token.is_cancelled())
                .unwrap_or(false);
            if matches_current {
                guard.remove(id);
            }
        }
    }

    pub fn interrupt_transfer(&self, id: &str, delete_partial: bool) -> bool {
        if let Ok(guard) = self.active_transfers.lock() {
            if let Some(control) = guard.get(id) {
                control.delete_partial.store(delete_partial, Ordering::SeqCst);
                control.cancel_token.cancel();
                return true;
            }
        }
        false
    }

    fn build_request_headers(
        &self,
        url: &str,
        extra: Option<&HashMap<String, String>>,
        range_offset: Option<u64>,
    ) -> HeaderMap {
        let mut headers = HeaderMap::new();
        let mut has_ua = false;
        let mut has_cookie = false;

        if let Some(map) = extra {
            for (k, v) in map {
                let lower = k.trim().to_ascii_lowercase();
                if lower == "host" || lower == "content-length" || lower == "range" {
                    continue;
                }
                if lower == "user-agent" {
                    has_ua = true;
                }
                if lower == "cookie" {
                    has_cookie = true;
                }
                if let (Ok(name), Ok(val)) = (
                    HeaderName::from_bytes(lower.as_bytes()),
                    HeaderValue::from_str(v),
                ) {
                    headers.insert(name, val);
                }
            }
        }

        if !has_ua {
            if let Ok(val) = HeaderValue::from_str(DEFAULT_DESKTOP_USER_AGENT) {
                headers.insert(USER_AGENT, val);
            }
        }

        if !has_cookie {
            if let Ok(jar) = self.cookie_jar.lock() {
                if let Some(cookie_header) = jar.cookie_header_for_url(url) {
                    if let Ok(val) = HeaderValue::from_str(&cookie_header) {
                        headers.insert(COOKIE, val);
                    }
                }
            }
        }

        if let Some(offset) = range_offset.filter(|&o| o > 0) {
            if let Ok(val) = HeaderValue::from_str(&format!("bytes={offset}-")) {
                headers.insert(RANGE, val);
            }
        }

        headers
    }

    pub async fn execute_transfer<F>(
        &self,
        req: StartDownloadRequest,
        mut on_progress: F,
    ) -> Result<DownloadTransferOutcome, String>
    where
        F: FnMut(DownloadProgressEventPayload) + Send,
    {
        let _parsed_url = validate_download_url(&req.url, self.allow_loopback_upstream)?;
        let root_dir = resolve_download_root(&self.default_dir, req.custom_dir.as_deref())?;
        let (_anime_dir, final_path, part_path) =
            resolve_episode_paths(&root_dir, &req.anime_id, req.episode_number)?;

        // Check if already validly completed on disk
        if let Ok(meta) = tokio::fs::metadata(&final_path).await {
            if meta.is_file() && meta.len() >= MIN_VALID_VIDEO_BYTES {
                return Ok(DownloadTransferOutcome {
                    id: req.id,
                    status: "completed".to_string(),
                    file_path: final_path.to_string_lossy().to_string(),
                    downloaded_bytes: meta.len(),
                    total_bytes: meta.len(),
                });
            }
            let _ = tokio::fs::remove_file(&final_path).await;
        }

        let (cancel_token, delete_partial) = self.register_transfer(&req.id);

        let result = self
            .run_transfer_loop(
                &req,
                &final_path,
                &part_path,
                &cancel_token,
                &delete_partial,
                &mut on_progress,
            )
            .await;

        self.unregister_transfer(&req.id, &cancel_token);
        result
    }

    async fn run_transfer_loop<F>(
        &self,
        req: &StartDownloadRequest,
        final_path: &Path,
        part_path: &Path,
        cancel_token: &CancellationToken,
        delete_partial: &Arc<AtomicBool>,
        on_progress: &mut F,
    ) -> Result<DownloadTransferOutcome, String>
    where
        F: FnMut(DownloadProgressEventPayload) + Send,
    {
        let mut resume_offset = tokio::fs::metadata(part_path)
            .await
            .map(|m| if m.is_file() { m.len() } else { 0 })
            .unwrap_or(0);

        let mut response = {
            let headers =
                self.build_request_headers(&req.url, req.headers.as_ref(), Some(resume_offset));
            let send_fut = self.http_client.get(&req.url).headers(headers).send();
            let resp = tokio::select! {
                _ = cancel_token.cancelled() => {
                    if delete_partial.load(Ordering::SeqCst) {
                        let _ = tokio::fs::remove_file(part_path).await;
                    }
                    return Ok(DownloadTransferOutcome {
                        id: req.id.clone(),
                        status: if delete_partial.load(Ordering::SeqCst) {
                            "cancelled".to_string()
                        } else {
                            "paused".to_string()
                        },
                        file_path: final_path.to_string_lossy().to_string(),
                        downloaded_bytes: resume_offset,
                        total_bytes: 0,
                    });
                }
                res = send_fut => res.map_err(|e| format!("Connessione download fallita: {e}"))?,
            };

            if resp.status() == StatusCode::RANGE_NOT_SATISFIABLE && resume_offset > 0 {
                let _ = tokio::fs::remove_file(part_path).await;
                resume_offset = 0;
                let fresh_headers =
                    self.build_request_headers(&req.url, req.headers.as_ref(), None);
                self.http_client
                    .get(&req.url)
                    .headers(fresh_headers)
                    .send()
                    .await
                    .map_err(|e| format!("Connessione download fallita: {e}"))?
            } else {
                resp
            }
        };

        let status = response.status();
        let content_type = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string);

        validate_response_headers(status, content_type.as_deref())?;

        let is_partial_resume = status == StatusCode::PARTIAL_CONTENT && resume_offset > 0;
        let content_len = response
            .headers()
            .get(CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);

        let total_bytes = if is_partial_resume {
            response
                .headers()
                .get(CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(parse_total_bytes_from_content_range)
                .unwrap_or_else(|| resume_offset.saturating_add(content_len))
        } else {
            content_len
        };

        let mut written: u64 = if is_partial_resume { resume_offset } else { 0 };
        let mut checked_magic = is_partial_resume;
        let mut last_emit = Instant::now() - Duration::from_millis(PROGRESS_THROTTLE_MS as u64);
        let mut last_speed_bytes: u64 = written;
        let mut last_speed_at = Instant::now();
        let mut smoothed_speed_bps: f64 = 0.0;

        let mut file = if is_partial_resume {
            tokio::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(part_path)
                .await
                .map_err(|e| format!("Impossibile aprire file .part in append: {e}"))?
        } else {
            tokio::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(part_path)
                .await
                .map_err(|e| format!("Impossibile creare file .part: {e}"))?
        };

        loop {
            let chunk_opt = tokio::select! {
                _ = cancel_token.cancelled() => {
                    let _ = file.flush().await;
                    drop(file);
                    let remove_part = delete_partial.load(Ordering::SeqCst);
                    if remove_part {
                        let _ = tokio::fs::remove_file(part_path).await;
                    }
                    return Ok(DownloadTransferOutcome {
                        id: req.id.clone(),
                        status: if remove_part { "cancelled".to_string() } else { "paused".to_string() },
                        file_path: final_path.to_string_lossy().to_string(),
                        downloaded_bytes: written,
                        total_bytes,
                    });
                }
                chunk_res = response.chunk() => {
                    chunk_res.map_err(|e| format!("Errore lettura stream video: {e}"))?
                }
            };

            let Some(chunk) = chunk_opt else {
                break;
            };

            if chunk.is_empty() {
                continue;
            }

            if !checked_magic {
                if let Err(err) = validate_first_video_chunk(&chunk) {
                    drop(file);
                    let _ = tokio::fs::remove_file(part_path).await;
                    return Err(err);
                }
                checked_magic = true;
            }

            file.write_all(&chunk)
                .await
                .map_err(|e| format!("Errore scrittura su disco: {e}"))?;
            written = written.saturating_add(chunk.len() as u64);

            if last_emit.elapsed().as_millis() >= PROGRESS_THROTTLE_MS {
                let elapsed_secs = last_speed_at.elapsed().as_secs_f64();
                if elapsed_secs > 0.05 {
                    let delta = written.saturating_sub(last_speed_bytes);
                    let instant_bps = delta as f64 / elapsed_secs;
                    smoothed_speed_bps = if smoothed_speed_bps <= 0.0 {
                        instant_bps
                    } else {
                        smoothed_speed_bps * 0.65 + instant_bps * 0.35
                    };
                    last_speed_bytes = written;
                    last_speed_at = Instant::now();
                }

                let pct = if total_bytes > 0 {
                    ((written as f64 / total_bytes as f64) * 100.0).round().clamp(0.0, 100.0) as u8
                } else {
                    0
                };
                on_progress(DownloadProgressEventPayload {
                    id: req.id.clone(),
                    downloaded_bytes: written,
                    total_bytes,
                    progress: pct,
                    speed_bytes_per_sec: smoothed_speed_bps.round().max(0.0) as u64,
                });
                last_emit = Instant::now();
            }
        }

        file.flush()
            .await
            .map_err(|e| format!("Errore flush file download: {e}"))?;
        drop(file);

        if written < MIN_VALID_VIDEO_BYTES {
            let _ = tokio::fs::remove_file(part_path).await;
            return Err("File video scaricato non valido o incompleto".to_string());
        }

        tokio::fs::rename(part_path, final_path)
            .await
            .map_err(|e| format!("Errore finalizzazione file .mp4: {e}"))?;

        let final_total = total_bytes.max(written);
        on_progress(DownloadProgressEventPayload {
            id: req.id.clone(),
            downloaded_bytes: written,
            total_bytes: final_total,
            progress: 100,
            speed_bytes_per_sec: 0,
        });

        Ok(DownloadTransferOutcome {
            id: req.id.clone(),
            status: "completed".to_string(),
            file_path: final_path.to_string_lossy().to_string(),
            downloaded_bytes: written,
            total_bytes: final_total,
        })
    }
}

#[tauri::command]
pub fn download_get_default_dir(state: State<'_, DownloadState>) -> String {
    state.default_dir().to_string_lossy().to_string()
}

#[tauri::command]
pub fn download_register_custom_dir(
    state: State<'_, DownloadState>,
    proxy_state: State<'_, StreamProxyState>,
    path: String,
) -> Result<String, String> {
    let resolved = resolve_download_root(state.default_dir(), Some(&path))?;
    proxy_state.add_allowed_local_root(resolved.clone())?;
    Ok(resolved.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn download_probe_file_size(
    state: State<'_, DownloadState>,
    url: String,
    headers: Option<HashMap<String, String>>,
) -> Result<Option<u64>, String> {
    state.probe_file_size(&url, headers.as_ref()).await
}

#[tauri::command]
pub async fn download_start_transfer(
    app: AppHandle,
    state: State<'_, DownloadState>,
    request: StartDownloadRequest,
) -> Result<DownloadTransferOutcome, String> {
    state
        .execute_transfer(request, move |payload| {
            let _ = app.emit("kuro://download-progress", payload);
        })
        .await
}

#[tauri::command]
pub fn download_interrupt_transfer(
    state: State<'_, DownloadState>,
    id: String,
    delete_partial: bool,
) -> bool {
    state.interrupt_transfer(&id, delete_partial)
}

#[tauri::command]
pub fn download_check_local_file(
    state: State<'_, DownloadState>,
    file_path: String,
    custom_dir: Option<String>,
) -> LocalFileStatus {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return LocalFileStatus {
            exists: false,
            size_bytes: 0,
        };
    }

    let candidate = PathBuf::from(trimmed);
    let Ok(canon_file) = std::fs::canonicalize(&candidate) else {
        return LocalFileStatus {
            exists: false,
            size_bytes: 0,
        };
    };

    let mut allowed_roots = vec![state.default_dir().to_path_buf()];
    if let Some(custom) = custom_dir.as_deref() {
        if let Ok(custom_root) = resolve_download_root(state.default_dir(), Some(custom)) {
            allowed_roots.push(custom_root);
        }
    }

    let is_inside_root = allowed_roots
        .iter()
        .any(|root| canon_file.starts_with(root));
    if !is_inside_root {
        return LocalFileStatus {
            exists: false,
            size_bytes: 0,
        };
    }

    match std::fs::metadata(&canon_file) {
        Ok(meta) if meta.is_file() => LocalFileStatus {
            exists: true,
            size_bytes: meta.len(),
        },
        _ => LocalFileStatus {
            exists: false,
            size_bytes: 0,
        },
    }
}

#[tauri::command]
pub fn download_delete_episode_file(
    state: State<'_, DownloadState>,
    anime_id: String,
    episode_number: u32,
    custom_dir: Option<String>,
) -> Result<(), String> {
    let mut roots = vec![state.default_dir().to_path_buf()];
    if let Some(custom) = custom_dir.as_deref() {
        if let Ok(custom_root) = resolve_download_root(state.default_dir(), Some(custom)) {
            if !roots.contains(&custom_root) {
                roots.push(custom_root);
            }
        }
    }

    for root in roots {
        if let Ok((_dir, final_path, part_path)) =
            resolve_episode_paths(&root, &anime_id, episode_number)
        {
            if final_path.exists() {
                let _ = std::fs::remove_file(&final_path);
            }
            if part_path.exists() {
                let _ = std::fs::remove_file(&part_path);
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub fn download_delete_anime_dir(
    state: State<'_, DownloadState>,
    anime_id: String,
    custom_dir: Option<String>,
) -> Result<(), String> {
    let safe_id = sanitize_filename(&anime_id);
    let mut roots = vec![state.default_dir().to_path_buf()];
    if let Some(custom) = custom_dir.as_deref() {
        if let Ok(custom_root) = resolve_download_root(state.default_dir(), Some(custom)) {
            if !roots.contains(&custom_root) {
                roots.push(custom_root);
            }
        }
    }

    for root in roots {
        let target = root.join(&safe_id);
        if target.exists() {
            if let Ok(canon) = std::fs::canonicalize(&target) {
                if canon.starts_with(&root) {
                    let _ = std::fs::remove_dir_all(&canon);
                }
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub fn download_clear_all_files(
    state: State<'_, DownloadState>,
    custom_dir: Option<String>,
) -> Result<(), String> {
    let mut roots = vec![state.default_dir().to_path_buf()];
    if let Some(custom) = custom_dir.as_deref() {
        if let Ok(custom_root) = resolve_download_root(state.default_dir(), Some(custom)) {
            if !roots.contains(&custom_root) {
                roots.push(custom_root);
            }
        }
    }

    for root in roots {
        if let Ok(entries) = std::fs::read_dir(&root) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    let _ = std::fs::remove_dir_all(&path);
                } else {
                    let _ = std::fs::remove_file(&path);
                }
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub fn download_get_storage_stats(
    state: State<'_, DownloadState>,
    custom_dir: Option<String>,
) -> Result<DownloadStorageStats, String> {
    let default_dir = state.default_dir().to_path_buf();
    let active_dir = resolve_download_root(&default_dir, custom_dir.as_deref())?;

    let mut total_bytes = compute_dir_size_recursive(&default_dir);
    if active_dir != default_dir {
        total_bytes = total_bytes.saturating_add(compute_dir_size_recursive(&active_dir));
    }

    let free_disk_bytes = fs2::available_space(&active_dir).ok();

    Ok(DownloadStorageStats {
        app_downloads_bytes: total_bytes,
        free_disk_bytes,
        active_directory: active_dir.to_string_lossy().to_string(),
        default_directory: default_dir.to_string_lossy().to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::extract::State as AxumState;
    use axum::http::HeaderMap as AxumHeaderMap;
    use axum::response::IntoResponse;
    use axum::routing::get;
    use axum::Router;
    use tokio::net::TcpListener;

    #[test]
    fn sanitize_filename_blocks_traversal_and_unsafe_chars() {
        assert_eq!(sanitize_filename("../../etc/passwd"), "____etc_passwd");
        assert_eq!(sanitize_filename(".."), "unknown");
        assert_eq!(sanitize_filename("..."), "unknown");
        assert_eq!(sanitize_filename("solo:leveling/ep?1"), "solo_leveling_ep_1");
        assert_eq!(sanitize_filename(".hidden"), "hidden");
    }

    #[test]
    fn validation_rejects_m3u8_and_html_and_accepts_mp4() {
        assert!(validate_response_headers(StatusCode::OK, Some("video/mp4")).is_ok());
        assert!(validate_response_headers(
            StatusCode::OK,
            Some("application/vnd.apple.mpegurl")
        )
        .is_err());
        assert!(validate_response_headers(StatusCode::OK, Some("text/html")).is_err());

        assert!(validate_first_video_chunk(b"#EXTM3U\n#EXT-X-VERSION:3").is_err());
        assert!(validate_first_video_chunk(b"<!DOCTYPE html><html>").is_err());
        assert!(validate_first_video_chunk(b"\x00\x00\x00\x20ftypisom\x00\x00").is_ok());
    }

    #[tokio::test]
    async fn download_pause_resume_with_range_and_rejects_hls_payloads() {
        let base_tmp = std::env::temp_dir().join(format!(
            "kurotv_dl_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let default_dir = base_tmp.join("downloads");
        let jar = Arc::new(Mutex::new(SharedCookieJar::new()));
        let state = DownloadState::new_for_tests(default_dir.clone(), jar).expect("download state");

        // Build deterministic 32 KiB mock MP4 payload
        let mut mp4_bytes = vec![b'\x00', 0x00, 0x00, 0x20, b'f', b't', b'y', b'p'];
        mp4_bytes.resize(32 * 1024, b'A');
        let payload = Arc::new(mp4_bytes);

        let app = Router::new()
            .route(
                "/video.mp4",
                get(
                    |AxumState(data): AxumState<Arc<Vec<u8>>>, headers: AxumHeaderMap| async move {
                        if let Some(range_val) = headers.get("range").and_then(|v| v.to_str().ok())
                        {
                            if let Some(start_str) =
                                range_val.strip_prefix("bytes=").and_then(|s| s.strip_suffix('-'))
                            {
                                if let Ok(start) = start_str.parse::<usize>() {
                                    if start < data.len() {
                                        let slice = data[start..].to_vec();
                                        let total = data.len();
                                        return (
                                            StatusCode::PARTIAL_CONTENT,
                                            [
                                                (CONTENT_TYPE, "video/mp4".to_string()),
                                                (
                                                    CONTENT_RANGE,
                                                    format!("bytes {start}-{}/{total}", total - 1),
                                                ),
                                                (CONTENT_LENGTH, slice.len().to_string()),
                                            ],
                                            slice,
                                        )
                                            .into_response();
                                    }
                                }
                            }
                        }
                        (
                            StatusCode::OK,
                            [
                                (CONTENT_TYPE, "video/mp4".to_string()),
                                (CONTENT_LENGTH, data.len().to_string()),
                            ],
                            data.as_ref().clone(),
                        )
                            .into_response()
                    },
                ),
            )
            .route(
                "/fake.mp4",
                get(|| async {
                    (
                        StatusCode::OK,
                        [(CONTENT_TYPE, "application/octet-stream")],
                        "#EXTM3U\n#EXT-X-TARGETDURATION:10\n",
                    )
                }),
            )
            .with_state(Arc::clone(&payload));

        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("addr");
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        // 1. Pre-seed half .part file to test Range resume (simulating prior pause)
        let (_, final_path, part_path) =
            resolve_episode_paths(&default_dir, "solo-leveling", 1).expect("paths");
        std::fs::write(&part_path, &payload[..16_384]).expect("write half part");

        let outcome = state
            .execute_transfer(
                StartDownloadRequest {
                    id: "solo-leveling-ep-1".to_string(),
                    anime_id: "solo-leveling".to_string(),
                    episode_number: 1,
                    url: format!("http://{addr}/video.mp4"),
                    headers: None,
                    custom_dir: None,
                },
                |_evt| {},
            )
            .await
            .expect("resumed download succeeds");

        assert_eq!(outcome.status, "completed");
        assert_eq!(outcome.downloaded_bytes, 32_768);
        assert!(final_path.exists());
        assert!(!part_path.exists());
        assert_eq!(std::fs::read(&final_path).unwrap(), *payload);

        // 2. Ensure disguised .m3u8 playlist is rejected and leaves no .mp4
        let hls_res = state
            .execute_transfer(
                StartDownloadRequest {
                    id: "solo-leveling-ep-2".to_string(),
                    anime_id: "solo-leveling".to_string(),
                    episode_number: 2,
                    url: format!("http://{addr}/fake.mp4"),
                    headers: None,
                    custom_dir: None,
                },
                |_| {},
            )
            .await;
        assert!(hls_res.is_err());

        let (_, ep2_final, ep2_part) =
            resolve_episode_paths(&default_dir, "solo-leveling", 2).expect("ep2 paths");
        assert!(!ep2_final.exists());
        assert!(!ep2_part.exists());

        let _ = std::fs::remove_dir_all(&base_tmp);
    }

    #[tokio::test]
    async fn download_blocks_private_loopback_and_disallowed_schemes() {
        let base_tmp = std::env::temp_dir().join(format!(
            "kurotv_dl_ssrf_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let default_dir = base_tmp.join("downloads");
        let jar = Arc::new(Mutex::new(SharedCookieJar::new()));
        let state = DownloadState::new(default_dir, jar).expect("download state");

        for blocked in [
            "http://127.0.0.1:8080/ep.mp4",
            "http://localhost/ep.mp4",
            "http://169.254.169.254/latest/meta-data/",
            "http://10.0.0.5/ep.mp4",
            "http://192.168.1.10/ep.mp4",
            "file:///etc/passwd",
            "ftp://example.com/ep.mp4",
        ] {
            let res = state
                .execute_transfer(
                    StartDownloadRequest {
                        id: "ssrf-test".to_string(),
                        anime_id: "ssrf-test".to_string(),
                        episode_number: 1,
                        url: blocked.to_string(),
                        headers: None,
                        custom_dir: None,
                    },
                    |_| {},
                )
                .await;
            assert!(res.is_err(), "expected {blocked} to be blocked");
        }

        let _ = std::fs::remove_dir_all(&base_tmp);
    }

    #[tokio::test]
    async fn probe_file_size_supports_head_range_fallback_and_blocks_invalid_targets() {
        use axum::routing::head;

        let base_tmp = std::env::temp_dir().join(format!(
            "kurotv_dl_probe_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let default_dir = base_tmp.join("downloads");
        let jar = Arc::new(Mutex::new(SharedCookieJar::new()));
        let state = DownloadState::new_for_tests(default_dir, jar).expect("download state");

        let app = Router::new()
            .route(
                "/head-ok.mp4",
                head(|| async {
                    (
                        StatusCode::OK,
                        [
                            (CONTENT_TYPE, "video/mp4"),
                            (CONTENT_LENGTH, "123456789"),
                        ],
                    )
                }),
            )
            .route(
                "/range-fallback.mp4",
                head(|| async { StatusCode::METHOD_NOT_ALLOWED }).get(
                    |headers: AxumHeaderMap| async move {
                        let range = headers.get("range").and_then(|v| v.to_str().ok());
                        assert_eq!(range, Some("bytes=0-0"));
                        (
                            StatusCode::PARTIAL_CONTENT,
                            [
                                (CONTENT_TYPE, "video/mp4"),
                                (CONTENT_RANGE, "bytes 0-0/987654321"),
                                (CONTENT_LENGTH, "1"),
                            ],
                            vec![0u8],
                        )
                    },
                ),
            )
            .route(
                "/no-range-200.mp4",
                head(|| async {
                    (StatusCode::OK, [(CONTENT_TYPE, "video/mp4")])
                })
                .get(|| async {
                    let body = vec![0u8; 4096];
                    (
                        StatusCode::OK,
                        [
                            (CONTENT_TYPE, "video/mp4"),
                            (CONTENT_LENGTH, "4096"),
                        ],
                        body,
                    )
                }),
            )
            .route(
                "/playlist.m3u8",
                head(|| async {
                    (
                        StatusCode::OK,
                        [
                            (CONTENT_TYPE, "application/vnd.apple.mpegurl"),
                            (CONTENT_LENGTH, "1024"),
                        ],
                    )
                }),
            );

        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("addr");
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        assert_eq!(
            state
                .probe_file_size(&format!("http://{addr}/head-ok.mp4"), None)
                .await
                .expect("head ok"),
            Some(123_456_789)
        );
        assert_eq!(
            state
                .probe_file_size(&format!("http://{addr}/range-fallback.mp4"), None)
                .await
                .expect("range fallback"),
            Some(987_654_321)
        );
        assert_eq!(
            state
                .probe_file_size(&format!("http://{addr}/no-range-200.mp4"), None)
                .await
                .expect("200 fallback"),
            Some(4_096)
        );
        assert!(state
            .probe_file_size(&format!("http://{addr}/playlist.m3u8"), None)
            .await
            .is_err());

        // SSRF check with default (non-loopback) DownloadState
        let prod_dir = base_tmp.join("prod_downloads");
        let prod_jar = Arc::new(Mutex::new(SharedCookieJar::new()));
        let prod_state = DownloadState::new(prod_dir, prod_jar).expect("prod state");
        assert!(prod_state
            .probe_file_size(&format!("http://{addr}/head-ok.mp4"), None)
            .await
            .is_err());

        let _ = std::fs::remove_dir_all(&base_tmp);
    }
}
