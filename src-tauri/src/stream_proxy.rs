use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::header::{
    ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_METHODS, ACCESS_CONTROL_ALLOW_ORIGIN,
    ACCEPT_ENCODING, ACCEPT_RANGES, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, COOKIE, ORIGIN,
    RANGE, REFERER, USER_AGENT, VARY,
};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use axum::Router;
use bytes::Bytes;
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use reqwest::redirect::Policy;
use serde::{Deserialize, Serialize};
use tauri::State as TauriState;
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use url::Url;
use uuid::Uuid;

use crate::http_client::{SharedCookieJar, DEFAULT_DESKTOP_USER_AGENT};

const MAX_PLAYLIST_BYTES: usize = 5 * 1024 * 1024; // 5 MiB cap for .m3u8 text rewrite
const LOCAL_CHUNK_SIZE: usize = 64 * 1024;

#[derive(Clone)]
pub struct StreamProxyState {
    port: u16,
    token: String,
    upstream_client: reqwest::Client,
    cookie_jar: Arc<Mutex<SharedCookieJar>>,
    allowed_local_roots: Arc<Mutex<Vec<PathBuf>>>,
    allow_loopback_upstream: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamProxyInfo {
    pub base_url: String,
    pub token: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalPlayerResult {
    pub launched: bool,
    pub player_name: String,
}

impl StreamProxyState {
    pub async fn start(
        cookie_jar: Arc<Mutex<SharedCookieJar>>,
        default_download_dir: PathBuf,
    ) -> Result<Self, String> {
        Self::start_with_options(cookie_jar, default_download_dir, false).await
    }

    pub async fn start_with_options(
        cookie_jar: Arc<Mutex<SharedCookieJar>>,
        default_download_dir: PathBuf,
        allow_loopback_upstream: bool,
    ) -> Result<Self, String> {
        std::fs::create_dir_all(&default_download_dir).map_err(|e| {
            format!(
                "Failed to create download root {}: {e}",
                default_download_dir.display()
            )
        })?;

        let canonical_root = std::fs::canonicalize(&default_download_dir)
            .unwrap_or_else(|_| default_download_dir.clone());

        let upstream_client = reqwest::Client::builder()
            .redirect(Policy::custom(move |attempt| {
                if attempt.previous().len() >= 6 {
                    return attempt.stop();
                }
                if validate_upstream_url(attempt.url().as_str(), allow_loopback_upstream).is_err() {
                    return attempt.error(std::io::Error::new(
                        std::io::ErrorKind::PermissionDenied,
                        "Blocked redirect to disallowed upstream host",
                    ));
                }
                attempt.follow()
            }))
            .connect_timeout(Duration::from_secs(10))
            .pool_idle_timeout(Duration::from_secs(90))
            .tcp_nodelay(true)
            .build()
            .map_err(|e| format!("Failed to create proxy reqwest client: {e}"))?;

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind local stream proxy: {e}"))?;

        let addr: SocketAddr = listener
            .local_addr()
            .map_err(|e| format!("Failed to read local proxy address: {e}"))?;

        let state = Self {
            port: addr.port(),
            token: Uuid::new_v4().simple().to_string(),
            upstream_client,
            cookie_jar,
            allowed_local_roots: Arc::new(Mutex::new(vec![canonical_root])),
            allow_loopback_upstream,
        };

        let app = Router::new()
            .route("/stream", any(handle_stream_proxy))
            .route("/local", any(handle_local_file))
            .with_state(state.clone());

        tokio::spawn(async move {
            if let Err(err) = axum::serve(listener, app).await {
                eprintln!("[StreamProxy] server exited with error: {err}");
            }
        });

        Ok(state)
    }

    pub fn base_url(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    #[allow(dead_code)]
    pub fn token(&self) -> &str {
        &self.token
    }

    pub fn info(&self) -> StreamProxyInfo {
        StreamProxyInfo {
            base_url: self.base_url(),
            token: self.token.clone(),
        }
    }

    #[allow(dead_code)]
    pub fn add_allowed_local_root(&self, root: PathBuf) -> Result<(), String> {
        std::fs::create_dir_all(&root)
            .map_err(|e| format!("Failed to ensure download directory: {e}"))?;
        let canonical = std::fs::canonicalize(&root).unwrap_or(root);
        let mut guard = self
            .allowed_local_roots
            .lock()
            .map_err(|_| "Allowed local roots lock poisoned".to_string())?;
        if !guard.iter().any(|existing| existing == &canonical) {
            guard.push(canonical);
        }
        Ok(())
    }

    pub fn build_stream_url(&self, target_url: &str, referer: Option<&str>) -> String {
        build_proxied_stream_uri(
            &self.base_url(),
            &self.token,
            target_url,
            referer.unwrap_or(""),
        )
    }

    pub fn build_local_url(&self, file_path: &str) -> Result<String, String> {
        let roots = self
            .allowed_local_roots
            .lock()
            .map_err(|_| "Allowed local roots lock poisoned".to_string())?
            .clone();

        let canonical = resolve_authorized_local_path(file_path, &roots)
            .map_err(|status| format!("Unauthorized or invalid local media file (HTTP {status})"))?;

        let path_str = canonical.to_string_lossy();
        let encoded_path = utf8_percent_encode(&path_str, NON_ALPHANUMERIC);
        let encoded_tok = utf8_percent_encode(&self.token, NON_ALPHANUMERIC);
        Ok(format!(
            "{}/local?path={}&token={}",
            self.base_url(),
            encoded_path,
            encoded_tok
        ))
    }

    fn verify_token(&self, query_token: Option<&str>, headers: &HeaderMap) -> bool {
        let candidate = query_token.or_else(|| {
            headers
                .get("x-kuro-proxy-token")
                .and_then(|v| v.to_str().ok())
        });
        match candidate {
            Some(tok) => constant_time_eq(tok.as_bytes(), self.token.as_bytes()),
            None => false,
        }
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn build_proxied_stream_uri(
    base_url: &str,
    token: &str,
    target_url: &str,
    referer: &str,
) -> String {
    let encoded_url = utf8_percent_encode(target_url, NON_ALPHANUMERIC);
    let encoded_tok = utf8_percent_encode(token, NON_ALPHANUMERIC);
    if referer.trim().is_empty() {
        format!("{base_url}/stream?url={encoded_url}&token={encoded_tok}")
    } else {
        let encoded_ref = utf8_percent_encode(referer.trim(), NON_ALPHANUMERIC);
        format!("{base_url}/stream?url={encoded_url}&referer={encoded_ref}&token={encoded_tok}")
    }
}

#[derive(Debug, Deserialize)]
struct StreamQuery {
    url: Option<String>,
    referer: Option<String>,
    token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct LocalFileQuery {
    path: Option<String>,
    token: Option<String>,
}

fn cors_headers(origin_header: Option<&HeaderValue>) -> HeaderMap {
    let mut map = HeaderMap::new();
    map.insert(VARY, HeaderValue::from_static("Origin"));

    if let Some(allowed_origin) = origin_header
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|orig| is_allowed_webview_origin(orig))
    {
        if let Ok(val) = HeaderValue::from_str(allowed_origin) {
            map.insert(ACCESS_CONTROL_ALLOW_ORIGIN, val);
        }
    }
    map.insert(
        ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, HEAD, OPTIONS"),
    );
    map.insert(
        ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("Range, Content-Type, X-Kuro-Proxy-Token"),
    );
    map
}

fn is_allowed_webview_origin(origin: &str) -> bool {
    let Ok(parsed) = Url::parse(origin.trim()) else {
        return false;
    };
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
        || (parsed.path() != "/" && !parsed.path().is_empty())
    {
        return false;
    }

    let scheme = parsed.scheme();
    match parsed.host() {
        Some(url::Host::Domain(host)) => {
            let lower = host.to_ascii_lowercase();
            (scheme == "http" && lower == "localhost")
                || (scheme == "tauri" && lower == "localhost")
                || ((scheme == "http" || scheme == "https") && lower == "tauri.localhost")
        }
        Some(url::Host::Ipv4(v4)) => scheme == "http" && v4.is_loopback(),
        _ => false,
    }
}

fn with_cors_response(status: StatusCode, body: impl Into<Body>, origin: Option<&HeaderValue>) -> Response {
    let mut resp = Response::builder()
        .status(status)
        .body(body.into())
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    for (k, v) in cors_headers(origin) {
        if let Some(name) = k {
            resp.headers_mut().insert(name, v);
        }
    }
    resp
}

fn is_disallowed_ipv4(v4: std::net::Ipv4Addr) -> bool {
    let octets = v4.octets();
    let is_cgnat = octets[0] == 100 && (octets[1] & 0b1100_0000) == 64;
    let is_zero_net = octets[0] == 0;
    v4.is_loopback()
        || v4.is_private()
        || v4.is_link_local()
        || v4.is_unspecified()
        || v4.is_broadcast()
        || v4.is_documentation()
        || v4.is_multicast()
        || is_cgnat
        || is_zero_net
}

fn is_disallowed_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_disallowed_ipv4(v4),
        IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_disallowed_ipv4(mapped);
            }
            let seg0 = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (seg0 & 0xfe00) == 0xfc00
                || (seg0 & 0xffc0) == 0xfe80
        }
    }
}

pub(crate) fn validate_upstream_url(raw: &str, allow_loopback: bool) -> Result<Url, StatusCode> {
    let parsed = Url::parse(raw.trim()).map_err(|_| StatusCode::BAD_REQUEST)?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err(StatusCode::BAD_REQUEST),
    }

    if !allow_loopback {
        match parsed.host() {
            Some(url::Host::Ipv4(v4)) => {
                if is_disallowed_ipv4(v4) {
                    return Err(StatusCode::FORBIDDEN);
                }
            }
            Some(url::Host::Ipv6(v6)) => {
                if is_disallowed_ip(IpAddr::V6(v6)) {
                    return Err(StatusCode::FORBIDDEN);
                }
            }
            Some(url::Host::Domain(domain)) => {
                let lower = domain.trim_end_matches('.').to_ascii_lowercase();
                if lower == "localhost"
                    || lower.ends_with(".localhost")
                    || lower == "metadata.google.internal"
                    || lower.ends_with(".local")
                    || lower.ends_with(".internal")
                {
                    return Err(StatusCode::FORBIDDEN);
                }
            }
            None => return Err(StatusCode::BAD_REQUEST),
        }
    }

    Ok(parsed)
}

async fn handle_stream_proxy(
    State(state): State<StreamProxyState>,
    method: Method,
    headers: HeaderMap,
    Query(query): Query<StreamQuery>,
) -> Response {
    let origin_hdr = headers.get(ORIGIN).cloned();

    if method == Method::OPTIONS {
        return with_cors_response(StatusCode::NO_CONTENT, Body::empty(), origin_hdr.as_ref());
    }

    if method != Method::GET && method != Method::HEAD {
        return with_cors_response(StatusCode::METHOD_NOT_ALLOWED, Body::empty(), origin_hdr.as_ref());
    }

    if !state.verify_token(query.token.as_deref(), &headers) {
        return with_cors_response(
            StatusCode::FORBIDDEN,
            "Invalid or missing stream proxy token",
            origin_hdr.as_ref(),
        );
    }

    let Some(raw_target) = query.url.as_deref() else {
        return with_cors_response(
            StatusCode::BAD_REQUEST,
            "Missing target stream URL",
            origin_hdr.as_ref(),
        );
    };

    let target_url = match validate_upstream_url(raw_target, state.allow_loopback_upstream) {
        Ok(u) => u,
        Err(status) => {
            return with_cors_response(status, "Disallowed target URL", origin_hdr.as_ref());
        }
    };

    let req_method = if method == Method::HEAD {
        reqwest::Method::HEAD
    } else {
        reqwest::Method::GET
    };

    let mut req_builder = state.upstream_client.request(req_method, target_url.clone());
    req_builder = req_builder.header(USER_AGENT, DEFAULT_DESKTOP_USER_AGENT);

    let referer_str = query.referer.as_deref().map(str::trim).unwrap_or("");
    if !referer_str.is_empty() {
        if let Ok(ref_url) = Url::parse(referer_str) {
            if matches!(ref_url.scheme(), "http" | "https") {
                req_builder = req_builder.header(REFERER, ref_url.as_str());
                if let Some(host) = ref_url.host_str() {
                    let origin_val = match ref_url.port() {
                        Some(p) => format!("{}://{}:{}", ref_url.scheme(), host, p),
                        None => format!("{}://{}", ref_url.scheme(), host),
                    };
                    req_builder = req_builder.header(ORIGIN, origin_val);
                }
            }
        }
    }

    if let Ok(jar) = state.cookie_jar.lock() {
        if let Some(cookie_hdr) = jar.cookie_header_for_url(target_url.as_str()) {
            req_builder = req_builder.header(COOKIE, cookie_hdr);
        }
    }

    if let Some(range_hdr) = headers.get(RANGE) {
        if let Ok(s) = range_hdr.to_str() {
            req_builder = req_builder.header(RANGE, s);
        }
    }

    if headers.contains_key(RANGE) || !target_url.path().to_ascii_lowercase().ends_with(".m3u8") {
        req_builder = req_builder.header(ACCEPT_ENCODING, HeaderValue::from_static("identity"));
    }

    let upstream_res = match req_builder.send().await {
        Ok(r) => r,
        Err(err) => {
            return with_cors_response(
                StatusCode::BAD_GATEWAY,
                format!("Upstream stream request failed: {err}"),
                origin_hdr.as_ref(),
            );
        }
    };

    let upstream_status =
        StatusCode::from_u16(upstream_res.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let final_upstream_url = upstream_res.url().to_string();
    let upstream_headers = upstream_res.headers().clone();

    let content_type = upstream_headers
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    let looks_like_hls = content_type.contains("mpegurl")
        || target_url
            .path()
            .to_ascii_lowercase()
            .ends_with(".m3u8")
        || upstream_res
            .url()
            .path()
            .to_ascii_lowercase()
            .ends_with(".m3u8");

    if method == Method::GET && upstream_status.is_success() && looks_like_hls {
        let mut bytes_buf = Vec::new();
        let mut body_stream = upstream_res.bytes_stream();
        use futures_util_or_stream_read::*;
        while let Some(chunk_res) = next_chunk(&mut body_stream).await {
            let Ok(chunk) = chunk_res else {
                return with_cors_response(
                    StatusCode::BAD_GATEWAY,
                    "Failed reading HLS playlist from upstream",
                    origin_hdr.as_ref(),
                );
            };
            if bytes_buf.len() + chunk.len() > MAX_PLAYLIST_BYTES {
                return with_cors_response(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "HLS playlist exceeds safe size limit",
                    origin_hdr.as_ref(),
                );
            }
            bytes_buf.extend_from_slice(&chunk);
        }

        let playlist_text = String::from_utf8_lossy(&bytes_buf);
        let rewritten = rewrite_hls_playlist(
            &playlist_text,
            &final_upstream_url,
            &state.base_url(),
            &state.token,
            referer_str,
        );

        let mut resp = with_cors_response(upstream_status, rewritten, origin_hdr.as_ref());
        resp.headers_mut().insert(
            CONTENT_TYPE,
            HeaderValue::from_static("application/vnd.apple.mpegurl; charset=utf-8"),
        );
        return resp;
    }

    // Stream binary video / audio / segments directly with Range / Content-Range preserved
    let mut resp_builder = Response::builder().status(upstream_status);
    for (k, v) in cors_headers(origin_hdr.as_ref()) {
        if let Some(name) = k {
            resp_builder = resp_builder.header(name, v);
        }
    }

    for header_name in [
        CONTENT_TYPE,
        CONTENT_LENGTH,
        CONTENT_RANGE,
        ACCEPT_RANGES,
        HeaderName::from_static("cache-control"),
    ] {
        if let Some(val) = upstream_headers.get(&header_name) {
            resp_builder = resp_builder.header(header_name, val.clone());
        }
    }

    if upstream_headers.get(ACCEPT_RANGES).is_none() {
        resp_builder = resp_builder.header(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    }

    let body = if method == Method::HEAD {
        Body::empty()
    } else {
        Body::from_stream(upstream_res.bytes_stream())
    };

    resp_builder
        .body(body)
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

// Helper trait avoiding external futures-util crate dependency while polling reqwest::Response::bytes_stream()
mod futures_util_or_stream_read {
    use bytes::Bytes;
    use futures_core::Stream;
    use std::future::poll_fn;
    use std::pin::Pin;
    use std::task::Poll;

    pub async fn next_chunk<S>(stream: &mut S) -> Option<Result<Bytes, reqwest::Error>>
    where
        S: Stream<Item = Result<Bytes, reqwest::Error>> + Unpin,
    {
        poll_fn(|cx| match Pin::new(&mut *stream).poll_next(cx) {
            Poll::Ready(val) => Poll::Ready(val),
            Poll::Pending => Poll::Pending,
        })
        .await
    }
}

pub fn rewrite_hls_playlist(
    playlist_text: &str,
    upstream_playlist_url: &str,
    proxy_base_url: &str,
    token: &str,
    referer: &str,
) -> String {
    let Ok(base) = Url::parse(upstream_playlist_url) else {
        return playlist_text.to_string();
    };

    let mut out = String::with_capacity(playlist_text.len() + 256);
    for (idx, line) in playlist_text.lines().enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.starts_with('#') {
            out.push_str(&rewrite_hls_attribute_uris(
                line,
                &base,
                proxy_base_url,
                token,
                referer,
            ));
        } else if let Ok(resolved) = base.join(trimmed) {
            if matches!(resolved.scheme(), "http" | "https") {
                out.push_str(&build_proxied_stream_uri(
                    proxy_base_url,
                    token,
                    resolved.as_str(),
                    referer,
                ));
            } else {
                out.push_str(line);
            }
        } else {
            out.push_str(line);
        }
    }
    out
}

fn rewrite_hls_attribute_uris(
    line: &str,
    base: &Url,
    proxy_base_url: &str,
    token: &str,
    referer: &str,
) -> String {
    let mut result = line.to_string();
    let mut search_from = 0;

    while let Some(rel_idx) = result[search_from..].find("URI=\"") {
        let uri_start = search_from + rel_idx + 5;
        let Some(rel_end) = result[uri_start..].find('"') else {
            break;
        };
        let uri_end = uri_start + rel_end;
        let raw_uri = result[uri_start..uri_end].to_string();

        if let Ok(resolved) = base.join(raw_uri.trim()) {
            if matches!(resolved.scheme(), "http" | "https") {
                let proxied =
                    build_proxied_stream_uri(proxy_base_url, token, resolved.as_str(), referer);
                result.replace_range(uri_start..uri_end, &proxied);
                search_from = uri_start + proxied.len() + 1;
                continue;
            }
        }
        search_from = uri_end + 1;
    }

    result
}

pub fn resolve_authorized_local_path(
    raw_path: &str,
    allowed_roots: &[PathBuf],
) -> Result<PathBuf, StatusCode> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(StatusCode::BAD_REQUEST);
    }

    let candidate = PathBuf::from(trimmed);
    let canonical = std::fs::canonicalize(&candidate).map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            StatusCode::NOT_FOUND
        } else {
            StatusCode::FORBIDDEN
        }
    })?;

    let is_inside_root = allowed_roots.iter().any(|root| {
        let canonical_root = std::fs::canonicalize(root).unwrap_or_else(|_| root.clone());
        canonical.starts_with(&canonical_root)
    });

    if !is_inside_root {
        return Err(StatusCode::FORBIDDEN);
    }

    let meta = std::fs::metadata(&canonical).map_err(|_| StatusCode::NOT_FOUND)?;
    if !meta.is_file() {
        return Err(StatusCode::FORBIDDEN);
    }

    Ok(canonical)
}

fn infer_media_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mkv") => "video/x-matroska",
        Some("ts") => "video/mp2t",
        _ => "application/octet-stream",
    }
}

pub fn parse_single_byte_range(header: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let trimmed = header.trim();
    let spec = trimmed.strip_prefix("bytes=")?;
    if spec.contains(',') {
        return None;
    }
    let (start_str, end_str) = spec.split_once('-')?;

    if start_str.is_empty() {
        let suffix_len = end_str.trim().parse::<u64>().ok()?;
        if suffix_len == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix_len);
        return Some((start, total_len - 1));
    }

    let start = start_str.trim().parse::<u64>().ok()?;
    if start >= total_len {
        return None;
    }

    let end = if end_str.trim().is_empty() {
        total_len - 1
    } else {
        let parsed_end = end_str.trim().parse::<u64>().ok()?;
        if parsed_end < start {
            return None;
        }
        parsed_end.min(total_len - 1)
    };

    Some((start, end))
}

async fn handle_local_file(
    State(state): State<StreamProxyState>,
    method: Method,
    headers: HeaderMap,
    Query(query): Query<LocalFileQuery>,
) -> Response {
    let origin_hdr = headers.get(ORIGIN).cloned();

    if method == Method::OPTIONS {
        return with_cors_response(StatusCode::NO_CONTENT, Body::empty(), origin_hdr.as_ref());
    }

    if method != Method::GET && method != Method::HEAD {
        return with_cors_response(StatusCode::METHOD_NOT_ALLOWED, Body::empty(), origin_hdr.as_ref());
    }

    if !state.verify_token(query.token.as_deref(), &headers) {
        return with_cors_response(
            StatusCode::FORBIDDEN,
            "Invalid or missing stream proxy token",
            origin_hdr.as_ref(),
        );
    }

    let Some(raw_path) = query.path.as_deref() else {
        return with_cors_response(StatusCode::BAD_REQUEST, "Missing local file path", origin_hdr.as_ref());
    };

    let roots = {
        let Ok(guard) = state.allowed_local_roots.lock() else {
            return with_cors_response(StatusCode::INTERNAL_SERVER_ERROR, Body::empty(), origin_hdr.as_ref());
        };
        guard.clone()
    };

    let canonical = match resolve_authorized_local_path(raw_path, &roots) {
        Ok(p) => p,
        Err(status) => {
            return with_cors_response(status, "Forbidden or missing local file", origin_hdr.as_ref());
        }
    };

    let mut file = match File::open(&canonical).await {
        Ok(f) => f,
        Err(_) => {
            return with_cors_response(StatusCode::NOT_FOUND, "Local file not found", origin_hdr.as_ref());
        }
    };

    let total_len = match file.metadata().await {
        Ok(m) => m.len(),
        Err(_) => {
            return with_cors_response(StatusCode::INTERNAL_SERVER_ERROR, Body::empty(), origin_hdr.as_ref());
        }
    };

    let mime = infer_media_mime(&canonical);
    let range_header = headers.get(RANGE).and_then(|v| v.to_str().ok());

    let (status, start, end, content_len) = if let Some(rh) = range_header {
        match parse_single_byte_range(rh, total_len) {
            Some((s, e)) => (StatusCode::PARTIAL_CONTENT, s, e, e - s + 1),
            None => {
                let mut resp = with_cors_response(
                    StatusCode::RANGE_NOT_SATISFIABLE,
                    Body::empty(),
                    origin_hdr.as_ref(),
                );
                if let Ok(val) = HeaderValue::from_str(&format!("bytes */{total_len}")) {
                    resp.headers_mut().insert(CONTENT_RANGE, val);
                }
                return resp;
            }
        }
    } else {
        (StatusCode::OK, 0, total_len.saturating_sub(1), total_len)
    };

    let mut resp_builder = Response::builder().status(status);
    for (k, v) in cors_headers(origin_hdr.as_ref()) {
        if let Some(name) = k {
            resp_builder = resp_builder.header(name, v);
        }
    }
    resp_builder = resp_builder
        .header(CONTENT_TYPE, HeaderValue::from_static(mime))
        .header(ACCEPT_RANGES, HeaderValue::from_static("bytes"))
        .header(CONTENT_LENGTH, HeaderValue::from(content_len));

    if status == StatusCode::PARTIAL_CONTENT {
        if let Ok(cr) = HeaderValue::from_str(&format!("bytes {start}-{end}/{total_len}")) {
            resp_builder = resp_builder.header(CONTENT_RANGE, cr);
        }
    }

    if method == Method::HEAD || content_len == 0 {
        return resp_builder
            .body(Body::empty())
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    if start > 0 && file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
        return with_cors_response(StatusCode::INTERNAL_SERVER_ERROR, Body::empty(), origin_hdr.as_ref());
    }

    let chunk_stream = async_stream_file_range(file, content_len);
    resp_builder
        .body(Body::from_stream(chunk_stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn async_stream_file_range(
    mut file: File,
    content_len: u64,
) -> impl futures_core::Stream<Item = Result<Bytes, Infallible>> {
    let (tx, mut rx) = tokio::sync::mpsc::channel::<Result<Bytes, Infallible>>(8);
    tokio::spawn(async move {
        let mut buf = vec![0u8; LOCAL_CHUNK_SIZE];
        let mut rem = content_len;
        while rem > 0 {
            let to_read = (rem as usize).min(buf.len());
            match file.read(&mut buf[..to_read]).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    rem = rem.saturating_sub(n as u64);
                    if tx.send(Ok(Bytes::copy_from_slice(&buf[..n]))).await.is_err() {
                        break;
                    }
                }
            }
        }
    });

    futures_stream_from_poll(move |cx| rx.poll_recv(cx))
}

fn futures_stream_from_poll<F, Item>(poll_fn_cb: F) -> PollStream<F>
where
    F: FnMut(&mut std::task::Context<'_>) -> std::task::Poll<Option<Item>> + Unpin,
{
    PollStream { poll_fn_cb }
}

struct PollStream<F> {
    poll_fn_cb: F,
}

impl<F, Item> futures_core::Stream for PollStream<F>
where
    F: FnMut(&mut std::task::Context<'_>) -> std::task::Poll<Option<Item>> + Unpin,
{
    type Item = Item;

    fn poll_next(
        mut self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Option<Self::Item>> {
        (self.poll_fn_cb)(cx)
    }
}

fn find_player_executable(choice: &str) -> Option<(&'static str, PathBuf)> {
    let candidates: Vec<(&'static str, &[&str])> = match choice {
        "mpv" => vec![("mpv", mpv_candidates())],
        "vlc" => vec![("vlc", vlc_candidates())],
        _ => vec![("mpv", mpv_candidates()), ("vlc", vlc_candidates())],
    };

    for (name, paths) in candidates {
        for raw in paths {
            let p = Path::new(raw);
            if p.is_absolute() {
                if p.is_file() {
                    return Some((name, p.to_path_buf()));
                }
            } else if let Some(found) = find_on_path(raw) {
                return Some((name, found));
            }
        }
    }

    None
}

fn mpv_candidates() -> &'static [&'static str] {
    #[cfg(target_os = "windows")]
    {
        &[
            "mpv.exe",
            "C:\\Program Files\\mpv\\mpv.exe",
            "C:\\Program Files (x86)\\mpv\\mpv.exe",
        ]
    }
    #[cfg(not(target_os = "windows"))]
    {
        &["mpv", "/usr/bin/mpv", "/usr/local/bin/mpv"]
    }
}

fn vlc_candidates() -> &'static [&'static str] {
    #[cfg(target_os = "windows")]
    {
        &[
            "vlc.exe",
            "C:\\Program Files\\VideoLAN\\VLC\\vlc.exe",
            "C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe",
        ]
    }
    #[cfg(not(target_os = "windows"))]
    {
        &["vlc", "/usr/bin/vlc", "/usr/local/bin/vlc"]
    }
}

fn find_on_path(binary: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(binary);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedExternalPlayers {
    pub mpv_path: Option<String>,
    pub vlc_path: Option<String>,
}

#[tauri::command]
pub fn detect_external_players() -> DetectedExternalPlayers {
    DetectedExternalPlayers {
        mpv_path: find_player_executable("mpv").map(|(_, path)| path.to_string_lossy().to_string()),
        vlc_path: find_player_executable("vlc").map(|(_, path)| path.to_string_lossy().to_string()),
    }
}

#[tauri::command]
pub fn get_stream_proxy_info(state: TauriState<'_, StreamProxyState>) -> StreamProxyInfo {
    state.info()
}

#[tauri::command]
pub fn build_proxied_stream_url(
    state: TauriState<'_, StreamProxyState>,
    url: String,
    referer: Option<String>,
) -> Result<String, String> {
    let parsed = validate_upstream_url(&url, false)
        .map_err(|status| format!("URL stream non valido o non consentito (HTTP {status})"))?;
    Ok(state.build_stream_url(parsed.as_str(), referer.as_deref()))
}

#[tauri::command]
pub fn build_proxied_local_url(
    state: TauriState<'_, StreamProxyState>,
    file_path: String,
) -> Result<String, String> {
    state.build_local_url(&file_path)
}

#[tauri::command]
pub fn open_external_player(
    state: TauriState<'_, StreamProxyState>,
    target_url: String,
    referer: Option<String>,
    title: Option<String>,
    choice: Option<String>,
) -> Result<ExternalPlayerResult, String> {
    let clean_target = target_url.trim();
    if clean_target.is_empty() || clean_target.contains('\0') {
        return Err("Percorso o URL video non valido".to_string());
    }

    // Validate either authorized local file path or valid http/https stream URL
    let resolved_target = if clean_target.starts_with("http://") || clean_target.starts_with("https://") {
        let parsed = Url::parse(clean_target).map_err(|e| format!("URL non valido: {e}"))?;
        parsed.to_string()
    } else {
        let roots = state
            .allowed_local_roots
            .lock()
            .map_err(|_| "Allowed local roots lock poisoned".to_string())?
            .clone();
        let canonical = resolve_authorized_local_path(clean_target, &roots)
            .map_err(|status| format!("File locale non autorizzato o mancante (HTTP {status})"))?;
        canonical.to_string_lossy().to_string()
    };

    let mode = choice.unwrap_or_else(|| "auto".to_string()).to_ascii_lowercase();
    let (player_name, exe_path) = find_player_executable(&mode).ok_or_else(|| {
        match mode.as_str() {
            "mpv" => "mpv non trovato nel PATH di sistema o nelle cartelle standard.".to_string(),
            "vlc" => "VLC non trovato nel PATH di sistema o nelle cartelle standard.".to_string(),
            _ => "Nessun player esterno trovato (installa mpv o VLC).".to_string(),
        }
    })?;

    let mut cmd = std::process::Command::new(&exe_path);
    let clean_title = title.as_deref().unwrap_or("KuroTV Desktop").trim();

    if player_name == "mpv" {
        cmd.arg("--force-window=immediate");
        if let Some(ref_val) = referer.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            if let Ok(ref_url) = Url::parse(ref_val) {
                if matches!(ref_url.scheme(), "http" | "https") {
                    cmd.arg(format!("--referrer={}", ref_url.as_str()));
                }
            }
        }
        if !clean_title.is_empty() {
            cmd.arg(format!("--force-media-title={clean_title}"));
        }
        cmd.arg("--").arg(&resolved_target);
    } else {
        if let Some(ref_val) = referer.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            if let Ok(ref_url) = Url::parse(ref_val) {
                if matches!(ref_url.scheme(), "http" | "https") {
                    cmd.arg(format!("--http-referrer={}", ref_url.as_str()));
                }
            }
        }
        if !clean_title.is_empty() {
            cmd.arg(format!("--meta-title={clean_title}"));
        }
        cmd.arg(&resolved_target);
    }

    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    cmd.spawn()
        .map_err(|e| format!("Avvio di {player_name} fallito: {e}"))?;

    Ok(ExternalPlayerResult {
        launched: true,
        player_name: player_name.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncWriteExt;
    use tokio::net::TcpListener;

    #[test]
    fn hls_playlist_rewrite_proxies_variants_segments_and_keys() {
        let m3u8 = "\
#EXTM3U
#EXT-X-VERSION:3
#EXT-X-KEY:METHOD=AES-128,URI=\"keys/enc.key\",IV=0x01
#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1920x1080
1080p/index.m3u8?token=abc
#EXTINF:6.0,
seg-001.ts
";
        let out = rewrite_hls_playlist(
            m3u8,
            "https://cdn.example.com/hls/ep1/master.m3u8",
            "http://127.0.0.1:45555",
            "secret_tok",
            "https://www.animeworld.so/",
        );

        assert!(out.contains("http://127.0.0.1:45555/stream?url=https%3A%2F%2Fcdn%2Eexample%2Ecom%2Fhls%2Fep1%2Fkeys%2Fenc%2Ekey"));
        assert!(out.contains("http://127.0.0.1:45555/stream?url=https%3A%2F%2Fcdn%2Eexample%2Ecom%2Fhls%2Fep1%2F1080p%2Findex%2Em3u8%3Ftoken%3Dabc"));
        assert!(out.contains("http://127.0.0.1:45555/stream?url=https%3A%2F%2Fcdn%2Eexample%2Ecom%2Fhls%2Fep1%2Fseg%2D001%2Ets"));
        assert!(out.contains("token=secret%5Ftok"));
    }

    #[test]
    fn local_path_resolver_blocks_traversal_outside_authorized_root() {
        let base = std::env::temp_dir().join(format!("kurotv_proxy_test_{}", Uuid::new_v4()));
        let downloads = base.join("downloads");
        std::fs::create_dir_all(&downloads).unwrap();
        let allowed_file = downloads.join("ep_1.mp4");
        let outside_file = base.join("secret.txt");
        std::fs::write(&allowed_file, b"MP4DATA").unwrap();
        std::fs::write(&outside_file, b"TOPSECRET").unwrap();

        let ok = resolve_authorized_local_path(
            allowed_file.to_str().unwrap(),
            &[downloads.clone()],
        );
        assert!(ok.is_ok());

        let traversal = downloads.join("..").join("secret.txt");
        let err = resolve_authorized_local_path(
            traversal.to_str().unwrap(),
            &[downloads.clone()],
        );
        assert_eq!(err.unwrap_err(), StatusCode::FORBIDDEN);

        let _ = std::fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn proxy_serves_local_range_206_blocks_bad_token_and_rewrites_remote_hls() {
        let base = std::env::temp_dir().join(format!("kurotv_proxy_http_{}", Uuid::new_v4()));
        let downloads = base.join("downloads");
        std::fs::create_dir_all(&downloads).unwrap();
        let sample_mp4 = downloads.join("ep_1.mp4");
        std::fs::write(&sample_mp4, b"0123456789ABCDEF").unwrap();

        // Upstream mock server for HLS + Referer + Cookie verification
        let upstream = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let upstream_addr = upstream.local_addr().unwrap();
        let upstream_task = tokio::spawn(async move {
            for _ in 0..2 {
                let Ok((mut sock, _)) = upstream.accept().await else {
                    break;
                };
                let mut buf = vec![0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                let lower = req.to_ascii_lowercase();
                let first_line = req.lines().next().unwrap_or("");

                let resp = if first_line.starts_with("GET /master.m3u8") {
                    assert!(lower.contains("referer: https://www.animeworld.so/"));
                    assert!(lower.contains("cookie: aw_sess=vip42"));
                    let body = "#EXTM3U\n#EXTINF:5.0,\nseg0.ts\n";
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    )
                } else {
                    "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-3/10\r\nContent-Length: 4\r\n\r\nABCD".to_string()
                };
                let _ = sock.write_all(resp.as_bytes()).await;
            }
        });

        let jar = Arc::new(Mutex::new(SharedCookieJar::new()));
        jar.lock().unwrap().set_cookie_pair(
            "aw_sess",
            "vip42",
            "127.0.0.1",
            Some("/"),
        );

        let proxy = StreamProxyState::start_with_options(jar, downloads.clone(), true)
            .await
            .unwrap();

        let client = reqwest::Client::new();

        // 1. Reject missing or wrong token with 403
        let bad = client
            .get(format!(
                "{}/local?path={}&token=wrong",
                proxy.base_url(),
                utf8_percent_encode(sample_mp4.to_str().unwrap(), NON_ALPHANUMERIC)
            ))
            .send()
            .await
            .unwrap();
        assert_eq!(bad.status(), 403);

        // 2. Serve Range 206 Partial Content for local file
        let local_url = proxy.build_local_url(sample_mp4.to_str().unwrap()).unwrap();
        let range_res = client
            .get(&local_url)
            .header(RANGE, "bytes=4-9")
            .send()
            .await
            .unwrap();
        assert_eq!(range_res.status(), 206);
        assert_eq!(
            range_res.headers().get(CONTENT_RANGE).unwrap(),
            "bytes 4-9/16"
        );
        assert_eq!(range_res.text().await.unwrap(), "456789");

        // 3. Rewrite upstream HLS playlist and inject Referer + Cookie
        let hls_proxied_url = proxy.build_stream_url(
            &format!("http://{upstream_addr}/master.m3u8"),
            Some("https://www.animeworld.so/"),
        );
        let hls_res = client.get(&hls_proxied_url).send().await.unwrap();
        assert_eq!(hls_res.status(), 200);
        let body = hls_res.text().await.unwrap();
        assert!(body.contains("/stream?url="));
        assert!(body.contains("seg0%2Ets"));

        upstream_task.abort();
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn detect_external_players_returns_serializable_paths() {
        let detected = detect_external_players();
        if let Some(mpv) = detected.mpv_path {
            assert!(Path::new(&mpv).exists());
        }
        if let Some(vlc) = detected.vlc_path {
            assert!(Path::new(&vlc).exists());
        }
    }

    #[test]
    fn cors_headers_allow_only_trusted_webview_origins_and_never_wildcard() {
        for trusted in [
            "http://localhost:1420",
            "http://127.0.0.1:5173",
            "tauri://localhost",
            "http://tauri.localhost",
            "https://tauri.localhost",
        ] {
            let hdr = HeaderValue::from_static(trusted);
            let cors = cors_headers(Some(&hdr));
            assert_eq!(
                cors.get(ACCESS_CONTROL_ALLOW_ORIGIN).and_then(|v| v.to_str().ok()),
                Some(trusted)
            );
            assert_eq!(cors.get(VARY).and_then(|v| v.to_str().ok()), Some("Origin"));
        }

        for untrusted in [
            "https://evil.example",
            "http://tauri.localhost.evil.com",
            "https://tauri.localhost.attacker.org",
            "http://localhost@evil.com",
            "http://localhost:1420/path",
        ] {
            let hdr = HeaderValue::from_str(untrusted).unwrap();
            let cors = cors_headers(Some(&hdr));
            assert!(
                cors.get(ACCESS_CONTROL_ALLOW_ORIGIN).is_none(),
                "untrusted origin {untrusted} must not receive ACAO"
            );
            assert_eq!(cors.get(VARY).and_then(|v| v.to_str().ok()), Some("Origin"));
        }

        let no_origin = cors_headers(None);
        assert!(no_origin.get(ACCESS_CONTROL_ALLOW_ORIGIN).is_none());
        assert_eq!(no_origin.get(VARY).and_then(|v| v.to_str().ok()), Some("Origin"));
    }

    #[test]
    fn validate_upstream_url_blocks_ssrf_and_allows_public_streams() {
        for blocked in [
            "http://127.0.0.1/secret",
            "http://localhost:8080/a",
            "http://sub.localhost/a",
            "http://10.0.0.5/internal",
            "http://172.16.4.2/internal",
            "http://192.168.1.1/admin",
            "http://169.254.169.254/latest/meta-data/",
            "http://100.64.0.1/cgnat",
            "http://0x7f000001/hex-loopback",
            "http://[::1]/v6-loopback",
            "http://[fc00::1]/ula",
            "http://[fe80::1]/link-local",
            "http://[::ffff:127.0.0.1]/v4-mapped",
            "http://metadata.google.internal/computeMetadata/v1/",
            "file:///etc/passwd",
        ] {
            assert!(
                validate_upstream_url(blocked, false).is_err(),
                "expected SSRF target to be blocked: {blocked}"
            );
        }

        assert!(validate_upstream_url("https://cdn.example.com/stream/ep1.mp4", false).is_ok());
        assert!(validate_upstream_url("http://127.0.0.1:9999/master.m3u8", true).is_ok());
    }
}
