use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Query, RawQuery, State as AxumState};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::Router;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::net::TcpListener;
use tokio::sync::{oneshot, Mutex};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

pub const DEFAULT_MAL_LOOPBACK_PORT: u16 = 43821;
pub const DEFAULT_SYNC_LOOPBACK_PORT: u16 = 43824;
const DEFAULT_WAIT_TIMEOUT_MS: u64 = 180_000;
const MAL_FALLBACK_PORTS: [u16; 3] = [DEFAULT_MAL_LOOPBACK_PORT, 43822, 43823];
const SYNC_FALLBACK_PORTS: [u16; 3] = [DEFAULT_SYNC_LOOPBACK_PORT, 43825, 43826];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LoopbackProvider {
    Mal,
    KuroSync,
}

impl LoopbackProvider {
    fn callback_path(self) -> &'static str {
        match self {
            Self::Mal => "/mal-callback",
            Self::KuroSync => "/kurosync-callback",
        }
    }

    fn event_name(self) -> &'static str {
        match self {
            Self::Mal => "kuro://mal-oauth-callback",
            Self::KuroSync => "kuro://sync-oauth-callback",
        }
    }

    fn page_title(self) -> &'static str {
        match self {
            Self::Mal => "KuroTV Desktop — MyAnimeList",
            Self::KuroSync => "KuroTV Desktop — KuroSync",
        }
    }

    fn badge_label(self) -> &'static str {
        match self {
            Self::Mal => "KUROTV DESKTOP • MYANIMELIST",
            Self::KuroSync => "KUROTV DESKTOP • KUROSYNC",
        }
    }

    fn fallback_ports(self) -> &'static [u16; 3] {
        match self {
            Self::Mal => &MAL_FALLBACK_PORTS,
            Self::KuroSync => &SYNC_FALLBACK_PORTS,
        }
    }

    fn missing_payload_message(self) -> &'static str {
        match self {
            Self::Mal => {
                "NESSUN CODICE DI AUTORIZZAZIONE PRESENTE. TORNA IN KUROTV DESKTOP E RIPROVA IL LOGIN."
            }
            Self::KuroSync => {
                "NESSUN TOKEN DI AUTORIZZAZIONE PRESENTE. TORNA IN KUROTV DESKTOP E RIPROVA IL COLLEGAMENTO."
            }
        }
    }

    fn accepts_params(self, params: &HashMap<String, String>) -> bool {
        match self {
            Self::Mal => {
                params.contains_key("code")
                    || params.contains_key("error")
                    || params.contains_key("state")
            }
            Self::KuroSync => {
                params.contains_key("token")
                    || params.contains_key("code")
                    || params.contains_key("error")
                    || params.contains_key("state")
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OAuthLoopbackStartResult {
    pub session_id: String,
    pub port: u16,
    pub redirect_uri: String,
}

struct ActiveLoopbackSession {
    session_id: String,
    cancel: CancellationToken,
    callback_rx: Option<oneshot::Receiver<String>>,
}

#[derive(Clone, Default)]
pub struct OAuthLoopbackState {
    active: Arc<Mutex<Option<ActiveLoopbackSession>>>,
}

#[derive(Clone)]
struct LoopbackRouterState {
    provider: LoopbackProvider,
    session_id: String,
    port: u16,
    cancel: CancellationToken,
    callback_tx: Arc<Mutex<Option<oneshot::Sender<String>>>>,
    app_handle: Option<AppHandle>,
}

fn escape_html(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn render_oled_callback_page(
    provider: LoopbackProvider,
    is_error: bool,
    title: &str,
    subtitle: &str,
) -> impl IntoResponse {
    let accent = if is_error { "#EF4444" } else { "#10B981" };
    let html = format!(
        r#"<!doctype html>
<html lang="it">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>{}</title>
  <style>
    :root {{ color-scheme: dark; }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #000000;
      color: #FFFFFF;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      padding: 24px;
    }}
    .card {{
      width: 100%;
      max-width: 480px;
      background: #0D0D0D;
      border: 1px solid {accent};
      border-radius: 16px;
      padding: 28px 24px;
      text-align: center;
    }}
    .badge {{
      display: inline-block;
      padding: 5px 12px;
      border-radius: 999px;
      background: #171717;
      border: 1px solid {accent};
      color: {accent};
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      margin-bottom: 16px;
    }}
    h1 {{
      margin: 0 0 10px;
      font-size: 18px;
      letter-spacing: 0.04em;
      color: #FFFFFF;
    }}
    p {{
      margin: 0;
      font-size: 13px;
      line-height: 1.55;
      color: #B3B3B3;
    }}
  </style>
</head>
<body>
  <main class="card">
    <div class="badge">{}</div>
    <h1>{}</h1>
    <p>{}</p>
  </main>
</body>
</html>"#,
        escape_html(provider.page_title()),
        escape_html(provider.badge_label()),
        escape_html(title),
        escape_html(subtitle)
    );

    let mut headers = HeaderMap::new();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/html; charset=utf-8"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(header::PRAGMA, HeaderValue::from_static("no-cache"));
    (StatusCode::OK, headers, html)
}

async fn handle_oauth_callback(
    AxumState(state): AxumState<LoopbackRouterState>,
    RawQuery(raw_query): RawQuery,
    Query(params): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    if !state.provider.accepts_params(&params) {
        return render_oled_callback_page(
            state.provider,
            true,
            "CALLBACK INCOMPLETO",
            state.provider.missing_payload_message(),
        )
        .into_response();
    }

    let query_suffix = raw_query
        .as_deref()
        .filter(|q| !q.trim().is_empty())
        .map(|q| format!("?{q}"))
        .unwrap_or_default();

    let full_callback_url = format!(
        "http://127.0.0.1:{}{}{}",
        state.port,
        state.provider.callback_path(),
        query_suffix
    );

    if let Some(tx) = state.callback_tx.lock().await.take() {
        let _ = tx.send(full_callback_url.clone());
    }

    if let Some(ref app) = state.app_handle {
        let _ = app.emit(state.provider.event_name(), full_callback_url);
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }

    let cancel = state.cancel.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(250)).await;
        cancel.cancel();
    });

    if let Some(err_code) = params.get("error") {
        let desc = params
            .get("error_description")
            .map(|s| s.to_uppercase())
            .unwrap_or_else(|| format!("AUTORIZZAZIONE RIFIUTATA ({}).", err_code.to_uppercase()));
        return render_oled_callback_page(
            state.provider,
            true,
            "AUTORIZZAZIONE NON COMPLETATA",
            &desc,
        )
        .into_response();
    }

    let _session_id = &state.session_id;
    render_oled_callback_page(
        state.provider,
        false,
        "ACCESSO AUTORIZZATO!",
        "PUOI CHIUDERE QUESTA SCHEDA E TORNARE IN KUROTV DESKTOP.",
    )
    .into_response()
}

async fn bind_loopback_listener(
    provider: LoopbackProvider,
    preferred_port: Option<u16>,
) -> Result<TcpListener, String> {
    if let Some(port) = preferred_port {
        if port == 0 {
            return TcpListener::bind("127.0.0.1:0")
                .await
                .map_err(|e| format!("Impossibile avviare loopback OAuth locale: {e}"));
        }
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)).await {
            return Ok(listener);
        }
    } else {
        for candidate in provider.fallback_ports() {
            if let Ok(listener) = TcpListener::bind(("127.0.0.1", *candidate)).await {
                return Ok(listener);
            }
        }
    }

    TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Impossibile avviare loopback OAuth locale: {e}"))
}

impl OAuthLoopbackState {
    pub async fn start_server(
        &self,
        provider: LoopbackProvider,
        preferred_port: Option<u16>,
        app_handle: Option<AppHandle>,
    ) -> Result<OAuthLoopbackStartResult, String> {
        // Cancel any previously running OAuth loopback session
        if let Some(prev) = self.active.lock().await.take() {
            prev.cancel.cancel();
        }

        let listener = bind_loopback_listener(provider, preferred_port).await?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Impossibile leggere porta loopback: {e}"))?
            .port();

        let session_id = Uuid::new_v4().to_string();
        let redirect_uri = format!("http://127.0.0.1:{port}{}", provider.callback_path());
        let cancel = CancellationToken::new();
        let (tx, rx) = oneshot::channel::<String>();

        let router_state = LoopbackRouterState {
            provider,
            session_id: session_id.clone(),
            port,
            cancel: cancel.clone(),
            callback_tx: Arc::new(Mutex::new(Some(tx))),
            app_handle,
        };

        let app = Router::new()
            .route(provider.callback_path(), get(handle_oauth_callback))
            .route(
                "/favicon.ico",
                get(|| async { (StatusCode::NO_CONTENT, "") }),
            )
            .with_state(router_state);

        let shutdown_token = cancel.clone();
        let timeout_cancel = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(DEFAULT_WAIT_TIMEOUT_MS + 15_000)).await;
            timeout_cancel.cancel();
        });

        tokio::spawn(async move {
            let server = axum::serve(listener, app).with_graceful_shutdown(async move {
                shutdown_token.cancelled().await;
            });
            let _ = server.await;
        });

        *self.active.lock().await = Some(ActiveLoopbackSession {
            session_id: session_id.clone(),
            cancel,
            callback_rx: Some(rx),
        });

        Ok(OAuthLoopbackStartResult {
            session_id,
            port,
            redirect_uri,
        })
    }

    pub async fn wait_callback(
        &self,
        session_id: &str,
        timeout_ms: Option<u64>,
    ) -> Result<Option<String>, String> {
        let rx_opt = {
            let mut guard = self.active.lock().await;
            match guard.as_mut() {
                Some(active) if active.session_id == session_id => active.callback_rx.take(),
                _ => None,
            }
        };

        let Some(rx) = rx_opt else {
            return Ok(None);
        };

        let wait_ms = timeout_ms.unwrap_or(DEFAULT_WAIT_TIMEOUT_MS).clamp(1000, 300_000);
        let result = match tokio::time::timeout(Duration::from_millis(wait_ms), rx).await {
            Ok(Ok(url)) => Some(url),
            _ => None,
        };

        self.cancel_session(Some(session_id)).await;
        Ok(result)
    }

    pub async fn cancel_session(&self, session_id: Option<&str>) {
        let mut guard = self.active.lock().await;
        let matches = match (guard.as_ref(), session_id) {
            (Some(active), Some(id)) => active.session_id == id,
            (Some(_), None) => true,
            (None, _) => false,
        };
        if matches {
            if let Some(active) = guard.take() {
                active.cancel.cancel();
            }
        }
    }
}

#[tauri::command]
pub async fn mal_oauth_start_loopback(
    app: AppHandle,
    state: State<'_, OAuthLoopbackState>,
    preferred_port: Option<u16>,
) -> Result<OAuthLoopbackStartResult, String> {
    state
        .start_server(LoopbackProvider::Mal, preferred_port, Some(app))
        .await
}

#[tauri::command]
pub async fn mal_oauth_wait_callback(
    state: State<'_, OAuthLoopbackState>,
    session_id: String,
    timeout_ms: Option<u64>,
) -> Result<Option<String>, String> {
    state.wait_callback(&session_id, timeout_ms).await
}

#[tauri::command]
pub async fn mal_oauth_cancel_loopback(
    state: State<'_, OAuthLoopbackState>,
    session_id: Option<String>,
) -> Result<(), String> {
    state.cancel_session(session_id.as_deref()).await;
    Ok(())
}

#[tauri::command]
pub async fn sync_oauth_start_loopback(
    app: AppHandle,
    state: State<'_, OAuthLoopbackState>,
    preferred_port: Option<u16>,
) -> Result<OAuthLoopbackStartResult, String> {
    state
        .start_server(LoopbackProvider::KuroSync, preferred_port, Some(app))
        .await
}

#[tauri::command]
pub async fn sync_oauth_wait_callback(
    state: State<'_, OAuthLoopbackState>,
    session_id: String,
    timeout_ms: Option<u64>,
) -> Result<Option<String>, String> {
    state.wait_callback(&session_id, timeout_ms).await
}

#[tauri::command]
pub async fn sync_oauth_cancel_loopback(
    state: State<'_, OAuthLoopbackState>,
    session_id: Option<String>,
) -> Result<(), String> {
    state.cancel_session(session_id.as_deref()).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn loopback_captures_mal_callback_ignores_favicon_and_escapes_html() {
        let state = OAuthLoopbackState::default();
        let started = state
            .start_server(LoopbackProvider::Mal, Some(0), None)
            .await
            .expect("should bind ephemeral loopback port");
        assert!(started.redirect_uri.ends_with("/mal-callback"));
        assert!(started.port > 0);

        let wait_state = state.clone();
        let wait_session = started.session_id.clone();
        let wait_task =
            tokio::spawn(async move { wait_state.wait_callback(&wait_session, Some(5000)).await });

        let client = reqwest::Client::new();
        // Browser favicon probe must not consume or fail the callback session
        let fav = client
            .get(format!("http://127.0.0.1:{}/favicon.ico", started.port))
            .send()
            .await
            .expect("favicon request should succeed");
        assert_eq!(fav.status(), StatusCode::NO_CONTENT);

        let res = client
            .get(format!(
                "http://127.0.0.1:{}/mal-callback?code=pkce_code_123&state=csrf_state_xyz",
                started.port
            ))
            .send()
            .await
            .expect("callback request should succeed");
        assert_eq!(res.status(), StatusCode::OK);
        let body = res.text().await.expect("html body");
        assert!(body.contains("ACCESSO AUTORIZZATO!"));
        assert!(body.contains("KUROTV DESKTOP • MYANIMELIST"));

        let received = wait_task
            .await
            .expect("join wait task")
            .expect("wait result");
        assert_eq!(
            received.as_deref(),
            Some(
                format!(
                    "http://127.0.0.1:{}/mal-callback?code=pkce_code_123&state=csrf_state_xyz",
                    started.port
                )
                .as_str()
            )
        );
    }

    #[tokio::test]
    async fn loopback_captures_kurosync_callback_and_branding() {
        let state = OAuthLoopbackState::default();
        let started = state
            .start_server(LoopbackProvider::KuroSync, Some(0), None)
            .await
            .expect("should bind ephemeral kurosync loopback port");
        assert!(started.redirect_uri.ends_with("/kurosync-callback"));
        assert!(started.port > 0);

        let wait_state = state.clone();
        let wait_session = started.session_id.clone();
        let wait_task =
            tokio::spawn(async move { wait_state.wait_callback(&wait_session, Some(5000)).await });

        let client = reqwest::Client::new();
        let res = client
            .get(format!(
                "http://127.0.0.1:{}/kurosync-callback?token=qr_abc123&state=csrf_sync_xyz&profile=prof_1",
                started.port
            ))
            .send()
            .await
            .expect("kurosync callback request should succeed");
        assert_eq!(res.status(), StatusCode::OK);
        let body = res.text().await.expect("html body");
        assert!(body.contains("ACCESSO AUTORIZZATO!"));
        assert!(body.contains("KUROTV DESKTOP • KUROSYNC"));

        let received = wait_task
            .await
            .expect("join wait task")
            .expect("wait result");
        assert_eq!(
            received.as_deref(),
            Some(
                format!(
                    "http://127.0.0.1:{}/kurosync-callback?token=qr_abc123&state=csrf_sync_xyz&profile=prof_1",
                    started.port
                )
                .as_str()
            )
        );
    }

    #[tokio::test]
    async fn loopback_cancel_and_error_escaping_work_cleanly() {
        let state = OAuthLoopbackState::default();
        let started = state
            .start_server(LoopbackProvider::Mal, Some(0), None)
            .await
            .expect("bind");

        let client = reqwest::Client::new();
        let res = client
            .get(format!(
                "http://127.0.0.1:{}/mal-callback?error=access_denied&error_description=%3Cscript%3Ealert(1)%3C%2Fscript%3E&state=s1",
                started.port
            ))
            .send()
            .await
            .expect("error callback should respond");
        assert_eq!(res.status(), StatusCode::OK);
        let body = res.text().await.expect("body");
        assert!(!body.contains("<script>"));
        assert!(body.contains("&lt;SCRIPT&gt;"));

        let second = state
            .start_server(LoopbackProvider::KuroSync, Some(0), None)
            .await
            .expect("bind second");
        state.cancel_session(Some(&second.session_id)).await;
        let waited = state
            .wait_callback(&second.session_id, Some(1500))
            .await
            .expect("wait after cancel");
        assert_eq!(waited, None);
    }
}
