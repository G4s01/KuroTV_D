use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, COOKIE, LOCATION, SET_COOKIE, USER_AGENT};
use reqwest::redirect::Policy;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use tauri::State;
use url::Url;

pub const DEFAULT_DESKTOP_USER_AGENT: &str =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DEFAULT_TIMEOUT_MS: u64 = 15_000;
const MAX_REDIRECTS: usize = 5;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CookieEntry {
    pub name: String,
    pub value: String,
    pub domain: String,
    pub path: String,
    pub expires_ms: Option<i64>,
}

#[derive(Debug, Default)]
pub struct SharedCookieJar {
    // Keyed by normalized domain -> (cookie name -> CookieEntry)
    domains: HashMap<String, HashMap<String, CookieEntry>>,
}

impl SharedCookieJar {
    pub fn new() -> Self {
        Self::default()
    }

    fn normalize_domain(domain: &str) -> String {
        domain.trim().trim_start_matches('.').to_ascii_lowercase()
    }

    fn now_ms() -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0)
    }

    fn is_domain_match(cookie_domain: &str, target_host: &str) -> bool {
        if cookie_domain.is_empty() || target_host.is_empty() {
            return false;
        }
        let clean_cookie = Self::normalize_domain(cookie_domain);
        let clean_target = Self::normalize_domain(target_host);
        clean_cookie == clean_target || clean_target.ends_with(&format!(".{clean_cookie}"))
    }

    #[allow(dead_code)]
    pub fn set_cookie_pair(
        &mut self,
        name: &str,
        value: &str,
        domain: &str,
        path: Option<&str>,
    ) {
        let clean_name = name.trim();
        let clean_domain = Self::normalize_domain(domain);
        if clean_name.is_empty() || clean_domain.is_empty() {
            return;
        }

        let entry = CookieEntry {
            name: clean_name.to_string(),
            value: value.trim().to_string(),
            domain: clean_domain.clone(),
            path: path
                .map(|p| if p.trim().is_empty() { "/" } else { p.trim() })
                .unwrap_or("/")
                .to_string(),
            expires_ms: None,
        };

        self.domains
            .entry(clean_domain)
            .or_default()
            .insert(entry.name.clone(), entry);
    }

    pub fn set_cookie_header(&mut self, raw_header: &str, request_url: &str) {
        let default_domain = Url::parse(request_url)
            .ok()
            .and_then(|u| u.host_str().map(Self::normalize_domain))
            .unwrap_or_default();

        let parts: Vec<&str> = raw_header.split(';').map(|s| s.trim()).collect();
        let Some(first) = parts.first().copied() else {
            return;
        };
        let Some((name_raw, value_raw)) = first.split_once('=') else {
            return;
        };

        let name = name_raw.trim();
        if name.is_empty() {
            return;
        }
        let value = value_raw.trim();

        let mut domain = default_domain;
        let mut path = "/".to_string();
        let mut expires_ms: Option<i64> = None;

        for attr in parts.iter().skip(1) {
            let (k_raw, v_raw) = match attr.split_once('=') {
                Some((k, v)) => (k.trim().to_ascii_lowercase(), v.trim()),
                None => (attr.trim().to_ascii_lowercase(), ""),
            };
            match k_raw.as_str() {
                "domain" => {
                    let norm = Self::normalize_domain(v_raw);
                    if !norm.is_empty() {
                        domain = norm;
                    }
                }
                "path" => {
                    path = if v_raw.is_empty() {
                        "/".to_string()
                    } else {
                        v_raw.to_string()
                    };
                }
                "max-age" => {
                    if let Ok(secs) = v_raw.parse::<i64>() {
                        expires_ms = Some(Self::now_ms().saturating_add(secs.saturating_mul(1000)));
                    }
                }
                _ => {}
            }
        }

        if domain.is_empty() {
            return;
        }

        let entry = CookieEntry {
            name: name.to_string(),
            value: value.to_string(),
            domain: domain.clone(),
            path,
            expires_ms,
        };

        self.domains
            .entry(domain)
            .or_default()
            .insert(entry.name.clone(), entry);
    }

    pub fn cookie_header_for_url(&self, target_url: &str) -> Option<String> {
        let parsed = Url::parse(target_url).ok()?;
        let host = parsed.host_str()?;
        let pathname = if parsed.path().is_empty() {
            "/"
        } else {
            parsed.path()
        };
        let now = Self::now_ms();

        let mut pairs = Vec::new();
        for (domain, entries) in &self.domains {
            if !Self::is_domain_match(domain, host) {
                continue;
            }
            for entry in entries.values() {
                if let Some(exp) = entry.expires_ms {
                    if exp <= now {
                        continue;
                    }
                }
                if !pathname.starts_with(&entry.path) {
                    continue;
                }
                pairs.push(format!("{}={}", entry.name, entry.value));
            }
        }

        if pairs.is_empty() {
            None
        } else {
            pairs.sort();
            Some(pairs.join("; "))
        }
    }

    pub fn get_map_for_url(&self, target_url: &str) -> HashMap<String, String> {
        let mut out = HashMap::new();
        let Ok(parsed) = Url::parse(target_url) else {
            return out;
        };
        let Some(host) = parsed.host_str() else {
            return out;
        };
        let now = Self::now_ms();
        for (domain, entries) in &self.domains {
            if !Self::is_domain_match(domain, host) {
                continue;
            }
            for entry in entries.values() {
                if entry.expires_ms.map(|e| e <= now).unwrap_or(false) {
                    continue;
                }
                out.insert(entry.name.clone(), entry.value.clone());
            }
        }
        out
    }

    pub fn clear(&mut self) {
        self.domains.clear();
    }
}

#[derive(Clone)]
pub struct HttpClientState {
    client: reqwest::Client,
    pub cookie_jar: Arc<Mutex<SharedCookieJar>>,
}

impl HttpClientState {
    pub fn new() -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .redirect(Policy::none())
            .connect_timeout(Duration::from_secs(8))
            .pool_idle_timeout(Duration::from_secs(90))
            .tcp_nodelay(true)
            .build()
            .map_err(|e| format!("Failed to initialize reqwest HTTP client: {e}"))?;

        Ok(Self {
            client,
            cookie_jar: Arc::new(Mutex::new(SharedCookieJar::new())),
        })
    }

    pub async fn execute_fetch(&self, req: HttpFetchRequest) -> Result<HttpFetchResponse, String> {
        let follow = req.follow_redirects.unwrap_or(false);
        let max_hops = if follow { MAX_REDIRECTS } else { 0 };
        let mut current_url = validate_http_url(&req.url)?;
        let mut method = parse_method(req.method.as_deref().unwrap_or("GET"))?;
        let mut body = req.body.clone();
        let timeout_ms = req.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS).clamp(1000, 120_000);

        for hop in 0..=max_hops {
            let mut header_map = build_header_map(req.headers.as_ref())?;

            // Merge stored cookies with any caller-supplied Cookie header
            let jar_cookie = {
                let jar = self
                    .cookie_jar
                    .lock()
                    .map_err(|_| "Cookie jar lock poisoned".to_string())?;
                jar.cookie_header_for_url(&current_url)
            };

            if let Some(jar_str) = jar_cookie {
                let merged = match header_map.get(COOKIE).and_then(|v| v.to_str().ok()) {
                    Some(existing) if !existing.trim().is_empty() => {
                        format!("{}; {}", jar_str, existing.trim())
                    }
                    _ => jar_str,
                };
                if let Ok(val) = HeaderValue::from_str(&merged) {
                    header_map.insert(COOKIE, val);
                }
            }

            let mut builder = self
                .client
                .request(method.clone(), &current_url)
                .headers(header_map)
                .timeout(Duration::from_millis(timeout_ms));

            if let Some(ref b) = body {
                builder = builder.body(b.clone());
            }

            let response = builder
                .send()
                .await
                .map_err(|e| format_reqwest_error(&e, &current_url))?;

            let status = response.status().as_u16();
            let mut set_cookies = Vec::new();
            for val in response.headers().get_all(SET_COOKIE) {
                if let Ok(s) = val.to_str() {
                    set_cookies.push(s.to_string());
                }
            }

            if !set_cookies.is_empty() {
                if let Ok(mut jar) = self.cookie_jar.lock() {
                    for sc in &set_cookies {
                        jar.set_cookie_header(sc, &current_url);
                    }
                }
            }

            let headers_map = flatten_response_headers(response.headers());
            let location = headers_map.get("location").cloned();

            if follow && (300..400).contains(&status) && hop < max_hops {
                if let Some(loc) = location {
                    let mut next_url = resolve_redirect_url(&loc, &current_url)?;
                    if next_url.starts_with("http://www.animeworld.")
                        || next_url.starts_with("http://animeworld.")
                    {
                        next_url = format!("https:{}", &next_url["http:".len()..]);
                    }
                    if matches!(status, 301..=303) {
                        method = Method::GET;
                        body = None;
                    }
                    current_url = next_url;
                    continue;
                }
            }

            let text = response
                .text()
                .await
                .map_err(|e| format!("Failed reading HTTP body from {current_url}: {e}"))?;

            if follow && text.len() < 800 && text.contains("document.cookie") && hop < max_hops {
                if let Some(next_url) = self.try_handle_js_challenge(&text, &current_url) {
                    method = Method::GET;
                    body = None;
                    current_url = next_url;
                    continue;
                }
            }

            return Ok(HttpFetchResponse {
                status,
                final_url: current_url,
                headers: headers_map,
                set_cookies,
                body: text,
            });
        }

        Err(format!("Too many HTTP redirects (max {MAX_REDIRECTS})"))
    }

    fn try_handle_js_challenge(&self, html: &str, current_url: &str) -> Option<String> {
        let cookie_val = extract_js_assignment(html, "document.cookie")?;
        if let Ok(mut jar) = self.cookie_jar.lock() {
            jar.set_cookie_header(&cookie_val, current_url);
        }
        let target = extract_js_redirect(html).unwrap_or_else(|| current_url.to_string());
        resolve_redirect_url(&target, current_url).ok()
    }
}

fn extract_js_assignment(html: &str, marker: &str) -> Option<String> {
    let idx = html.find(marker)?;
    let rest = &html[idx + marker.len()..];
    let eq = rest.find('=')?;
    extract_quoted_literal(rest[eq + 1..].trim_start())
}

fn extract_js_redirect(html: &str) -> Option<String> {
    for pattern in ["location.href", "location.replace", "location"] {
        if let Some(idx) = html.find(pattern) {
            let rest = html[idx + pattern.len()..].trim_start();
            if let Some(after_eq) = rest.strip_prefix('=').or_else(|| rest.strip_prefix('(')) {
                if let Some(found) = extract_quoted_literal(after_eq.trim_start()) {
                    return Some(found);
                }
            }
        }
    }
    None
}

fn extract_quoted_literal(input: &str) -> Option<String> {
    let mut chars = input.chars();
    let quote = chars.next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let rest = &input[quote.len_utf8()..];
    let end = rest.find(quote)?;
    Some(rest[..end].to_string())
}

fn validate_http_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let parsed = Url::parse(trimmed).map_err(|e| format!("Invalid URL '{trimmed}': {e}"))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed.to_string()),
        scheme => Err(format!("Disallowed URL scheme '{scheme}'")),
    }
}

fn resolve_redirect_url(location: &str, base: &str) -> Result<String, String> {
    let base_url = Url::parse(base).map_err(|e| format!("Invalid base URL '{base}': {e}"))?;
    let resolved = base_url
        .join(location.trim())
        .map_err(|e| format!("Invalid redirect location '{location}': {e}"))?;
    match resolved.scheme() {
        "http" | "https" => Ok(resolved.to_string()),
        scheme => Err(format!("Disallowed redirect scheme '{scheme}'")),
    }
}

fn parse_method(raw: &str) -> Result<Method, String> {
    Method::from_bytes(raw.trim().to_ascii_uppercase().as_bytes())
        .map_err(|e| format!("Unsupported HTTP method '{raw}': {e}"))
}

fn build_header_map(custom: Option<&HashMap<String, String>>) -> Result<HeaderMap, String> {
    let mut map = HeaderMap::new();
    map.insert(
        USER_AGENT,
        HeaderValue::from_static(DEFAULT_DESKTOP_USER_AGENT),
    );
    map.insert(
        HeaderName::from_static("accept"),
        HeaderValue::from_static(
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        ),
    );
    map.insert(
        HeaderName::from_static("accept-language"),
        HeaderValue::from_static("it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7"),
    );

    if let Some(headers) = custom {
        for (k, v) in headers {
            if let (Ok(name), Ok(val)) = (
                HeaderName::from_bytes(k.trim().as_bytes()),
                HeaderValue::from_str(v.trim()),
            ) {
                map.insert(name, val);
            }
        }
    }

    Ok(map)
}

fn flatten_response_headers(headers: &HeaderMap) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for (k, v) in headers.iter() {
        if k == SET_COOKIE {
            continue;
        }
        if let Ok(val) = v.to_str() {
            map.insert(k.as_str().to_ascii_lowercase(), val.to_string());
        }
    }
    if let Some(loc) = headers.get(LOCATION).and_then(|v| v.to_str().ok()) {
        map.insert("location".to_string(), loc.to_string());
    }
    map
}

fn format_reqwest_error(err: &reqwest::Error, url: &str) -> String {
    if err.is_timeout() {
        format!("ETIMEDOUT: Request timed out for {url}: {err}")
    } else if err.is_connect() {
        format!("ERR_NETWORK: Connection failed for {url}: {err}")
    } else {
        format!("HTTP request failed for {url}: {err}")
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpFetchRequest {
    pub url: String,
    pub method: Option<String>,
    pub headers: Option<HashMap<String, String>>,
    pub body: Option<String>,
    pub timeout_ms: Option<u64>,
    pub follow_redirects: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpPostFormRequest {
    pub url: String,
    pub form: HashMap<String, String>,
    pub headers: Option<HashMap<String, String>>,
    pub timeout_ms: Option<u64>,
    pub follow_redirects: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetCookieRequest {
    pub url: Option<String>,
    pub raw_cookie: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpFetchResponse {
    pub status: u16,
    pub final_url: String,
    pub headers: HashMap<String, String>,
    pub set_cookies: Vec<String>,
    pub body: String,
}

#[tauri::command]
pub async fn http_fetch_page(
    state: State<'_, HttpClientState>,
    request: HttpFetchRequest,
) -> Result<HttpFetchResponse, String> {
    state.execute_fetch(request).await
}

#[tauri::command]
pub async fn http_post_form(
    state: State<'_, HttpClientState>,
    request: HttpPostFormRequest,
) -> Result<HttpFetchResponse, String> {
    let encoded = {
        let mut serializer = url::form_urlencoded::Serializer::new(String::new());
        for (k, v) in &request.form {
            serializer.append_pair(k, v);
        }
        serializer.finish()
    };

    let mut headers = request.headers.unwrap_or_default();
    headers
        .entry("Content-Type".to_string())
        .or_insert_with(|| "application/x-www-form-urlencoded; charset=UTF-8".to_string());

    state
        .execute_fetch(HttpFetchRequest {
            url: request.url,
            method: Some("POST".to_string()),
            headers: Some(headers),
            body: Some(encoded),
            timeout_ms: request.timeout_ms,
            follow_redirects: request.follow_redirects,
        })
        .await
}

#[tauri::command]
pub fn http_set_cookie(
    state: State<'_, HttpClientState>,
    request: SetCookieRequest,
) -> Result<(), String> {
    let mut jar = state
        .cookie_jar
        .lock()
        .map_err(|_| "Cookie jar lock poisoned".to_string())?;
    let target_url = request
        .url
        .as_deref()
        .unwrap_or("https://www.animeworld.so/");
    jar.set_cookie_header(&request.raw_cookie, target_url);
    Ok(())
}

#[tauri::command]
pub fn http_get_cookies(
    state: State<'_, HttpClientState>,
    url: String,
) -> Result<HashMap<String, String>, String> {
    let jar = state
        .cookie_jar
        .lock()
        .map_err(|_| "Cookie jar lock poisoned".to_string())?;
    Ok(jar.get_map_for_url(&url))
}

#[tauri::command]
pub fn http_clear_cookies(state: State<'_, HttpClientState>) -> Result<(), String> {
    let mut jar = state
        .cookie_jar
        .lock()
        .map_err(|_| "Cookie jar lock poisoned".to_string())?;
    jar.clear();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn cookie_store_captures_and_matches_domain_and_path() {
        let mut jar = SharedCookieJar::new();
        jar.set_cookie_header(
            "cf_clearance=abc123; path=/; domain=.animeworld.so",
            "https://www.animeworld.so/",
        );
        jar.set_cookie_header(
            "ep_token=secret; path=/api",
            "https://www.animeworld.so/api/episode/info",
        );

        let home_cookie = jar
            .cookie_header_for_url("https://www.animeworld.so/")
            .expect("should match domain");
        assert!(home_cookie.contains("cf_clearance=abc123"));
        assert!(!home_cookie.contains("ep_token=secret"));

        let api_cookie = jar
            .cookie_header_for_url("https://cdn.animeworld.so/api/test")
            .expect("subdomain should match");
        assert!(api_cookie.contains("cf_clearance=abc123"));
        assert!(!api_cookie.contains("ep_token=secret"));

        let exact_api_cookie = jar
            .cookie_header_for_url("https://www.animeworld.so/api/episode/info?id=9")
            .expect("exact host + /api path should match");
        assert!(exact_api_cookie.contains("ep_token=secret"));
    }

    #[tokio::test]
    async fn http_fetch_page_rejects_non_http_schemes() {
        let state = HttpClientState::new().unwrap();
        let err = state
            .execute_fetch(HttpFetchRequest {
                url: "file:///etc/passwd".to_string(),
                method: None,
                headers: None,
                body: None,
                timeout_ms: None,
                follow_redirects: None,
            })
            .await
            .expect_err("file:// must be rejected");
        assert!(err.contains("Disallowed URL scheme"));
    }

    #[tokio::test]
    async fn http_fetch_captures_cookies_across_redirects_js_challenge_and_post() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..5 {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let mut buf = vec![0u8; 4096];
                let n = socket.read(&mut buf).await.unwrap_or(0);
                let req_str = String::from_utf8_lossy(&buf[..n]).to_string();
                let first_line = req_str.lines().next().unwrap_or("");

                let response = if first_line.starts_with("GET /redirect ") {
                    "HTTP/1.1 302 Found\r\nLocation: /target\r\nSet-Cookie: sess=r302; Path=/\r\nContent-Length: 0\r\n\r\n".to_string()
                } else if first_line.starts_with("GET /challenge ") {
                    let body = "<html><script>document.cookie=\"js_tok=pass99; path=/\"; location.href=\"/target\";</script></html>";
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    )
                } else if first_line.starts_with("POST /form ") {
                    let body = if req_str.contains("keyword=frieren") {
                        "FORM_OK"
                    } else {
                        "FORM_BAD"
                    };
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    )
                } else {
                    let has_cookie = req_str.to_ascii_lowercase().contains("cookie:");
                    let body = if has_cookie {
                        format!("OK:{}", req_str.lines().find(|l| l.to_ascii_lowercase().starts_with("cookie:")).unwrap_or(""))
                    } else {
                        "NO_COOKIE".to_string()
                    };
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    )
                };

                let _ = socket.write_all(response.as_bytes()).await;
            }
        });

        let state = HttpClientState::new().unwrap();
        let base = format!("http://{addr}");

        // 1. 302 Redirect + Set-Cookie capture
        let res = state
            .execute_fetch(HttpFetchRequest {
                url: format!("{base}/redirect"),
                method: Some("GET".to_string()),
                headers: None,
                body: None,
                timeout_ms: Some(5000),
                follow_redirects: Some(true),
            })
            .await
            .unwrap();
        assert_eq!(res.status, 200);
        assert!(res.body.contains("sess=r302"));
        assert_eq!(res.final_url, format!("{base}/target"));

        // 2. JS document.cookie challenge bypass
        let res_js = state
            .execute_fetch(HttpFetchRequest {
                url: format!("{base}/challenge"),
                method: Some("GET".to_string()),
                headers: None,
                body: None,
                timeout_ms: Some(5000),
                follow_redirects: Some(true),
            })
            .await
            .unwrap();
        assert_eq!(res_js.status, 200);
        assert!(res_js.body.contains("js_tok=pass99"));

        // 3. POST form request
        let mut form = HashMap::new();
        form.insert("keyword".to_string(), "frieren".to_string());
        let mut serializer = url::form_urlencoded::Serializer::new(String::new());
        for (k, v) in &form {
            serializer.append_pair(k, v);
        }
        let mut headers = HashMap::new();
        headers.insert(
            "Content-Type".to_string(),
            "application/x-www-form-urlencoded".to_string(),
        );
        let res_post = state
            .execute_fetch(HttpFetchRequest {
                url: format!("{base}/form"),
                method: Some("POST".to_string()),
                headers: Some(headers),
                body: Some(serializer.finish()),
                timeout_ms: Some(5000),
                follow_redirects: Some(false),
            })
            .await
            .unwrap();
        assert_eq!(res_post.body, "FORM_OK");

        server.abort();
    }
}
