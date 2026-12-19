mod device;
mod downloader;
mod http_client;
mod oauth_loopback;
mod storage;
mod stream_proxy;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State};

#[derive(Default)]
struct AppCloseGuardState {
    allow_close: AtomicBool,
    flush_in_progress: AtomicBool,
}

#[derive(Debug, Clone)]
struct SavedPipGeometry {
    size: Option<PhysicalSize<u32>>,
    position: Option<PhysicalPosition<i32>>,
    was_maximized: bool,
    was_fullscreen: bool,
}

#[derive(Default)]
struct DesktopPipWindowState {
    saved: Mutex<Option<SavedPipGeometry>>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RuntimePlatformInfo {
    pub os: &'static str,
    pub arch: &'static str,
    pub device_type: &'static str,
    pub app_version: String,
}

pub fn build_runtime_platform_info(app_version: String) -> RuntimePlatformInfo {
    RuntimePlatformInfo {
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        device_type: "desktop",
        app_version,
    }
}

#[tauri::command]
fn get_runtime_platform(app: tauri::AppHandle) -> RuntimePlatformInfo {
    build_runtime_platform_info(app.package_info().version.to_string())
}

#[tauri::command]
fn confirm_app_close(app: tauri::AppHandle, close_state: State<'_, AppCloseGuardState>) {
    close_state.allow_close.store(true, Ordering::SeqCst);
    close_state.flush_in_progress.store(false, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.close();
    }
}

#[tauri::command]
fn set_desktop_fullscreen(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Finestra principale non disponibile".to_string())?;
    window
        .set_fullscreen(enabled)
        .map_err(|e| format!("Errore cambio fullscreen: {e}"))?;
    Ok(window.is_fullscreen().unwrap_or(enabled))
}

#[tauri::command]
fn set_desktop_pip_window(
    app: tauri::AppHandle,
    state: State<'_, DesktopPipWindowState>,
    enabled: bool,
) -> Result<bool, String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Finestra principale non disponibile".to_string())?;

    let mut guard = state
        .saved
        .lock()
        .map_err(|_| "Desktop PiP state lock poisoned".to_string())?;

    if enabled {
        if guard.is_none() {
            let was_fullscreen = window.is_fullscreen().unwrap_or(false);
            let was_maximized = window.is_maximized().unwrap_or(false);
            let size = if !was_fullscreen && !was_maximized {
                window.outer_size().ok()
            } else {
                None
            };
            let position = if !was_fullscreen && !was_maximized {
                window.outer_position().ok()
            } else {
                None
            };
            *guard = Some(SavedPipGeometry {
                size,
                position,
                was_maximized,
                was_fullscreen,
            });
        }

        if window.is_fullscreen().unwrap_or(false) {
            let _ = window.set_fullscreen(false);
        }
        if window.is_maximized().unwrap_or(false) {
            let _ = window.unmaximize();
        }
        let _ = window.set_min_size(Some(LogicalSize::new(320.0, 180.0)));
        let _ = window.set_size(LogicalSize::new(512.0, 288.0));
        let _ = window.set_always_on_top(true);
        return Ok(true);
    }

    let _ = window.set_always_on_top(false);
    let _ = window.set_min_size(Some(LogicalSize::new(960.0, 640.0)));

    if let Some(prev) = guard.take() {
        if let Some(sz) = prev.size {
            let _ = window.set_size(sz);
        } else {
            let _ = window.set_size(LogicalSize::new(1280.0, 800.0));
        }
        if let Some(pos) = prev.position {
            let _ = window.set_position(pos);
        }
        if prev.was_maximized {
            let _ = window.maximize();
        }
        if prev.was_fullscreen {
            let _ = window.set_fullscreen(true);
        }
    }

    Ok(false)
}

pub fn resolve_relaunch_executable(
    appimage_env: Option<&std::ffi::OsStr>,
    current_exe: std::path::PathBuf,
) -> std::path::PathBuf {
    if let Some(appimage) = appimage_env {
        if !appimage.is_empty() {
            let candidate = std::path::PathBuf::from(appimage);
            if candidate.is_file() {
                return candidate;
            }
        }
    }
    current_exe
}

fn spawn_detached_relaunch(target_exe: &std::path::Path, current_pid: u32) -> std::io::Result<()> {
    use std::process::{Command, Stdio};

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // Pass PID and executable as positional args to avoid any shell string interpolation.
        // Wait for the old PID to exit so tauri-plugin-single-instance releases its lock first.
        Command::new("/bin/sh")
            .args([
                "-c",
                "pid=\"$1\"; shift; i=0; while kill -0 \"$pid\" 2>/dev/null && [ $i -lt 80 ]; do sleep 0.1; i=$((i+1)); done; sleep 0.2; exec \"$@\"",
                "--",
            ])
            .arg(current_pid.to_string())
            .arg(target_exe)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()?;
        Ok(())
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                "try { Wait-Process -Id ([int]$env:KURO_OLD_PID) -Timeout 10 -ErrorAction SilentlyContinue } catch {}; Start-Sleep -Milliseconds 250; Start-Process -FilePath $env:KURO_RELAUNCH_EXE",
            ])
            .env("KURO_OLD_PID", current_pid.to_string())
            .env("KURO_RELAUNCH_EXE", target_exe)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
        Ok(())
    }
}

#[tauri::command]
fn relaunch_app(app: tauri::AppHandle) {
    let current_exe = match std::env::current_exe() {
        Ok(path) => path,
        Err(_) => {
            app.restart();
        }
    };
    let target_exe =
        resolve_relaunch_executable(std::env::var_os("APPIMAGE").as_deref(), current_exe);
    let current_pid = std::process::id();

    if spawn_detached_relaunch(&target_exe, current_pid).is_ok() {
        app.exit(0);
    } else {
        app.restart();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_deep_link::init());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }

                // Forward incoming deep-link CLI arguments to the active webview
                let deep_links: Vec<String> = args
                    .into_iter()
                    .filter(|arg| {
                        arg.starts_with("kurotv://")
                            || arg.starts_with("kurosync://")
                            || arg.starts_with("https://")
                            || arg.starts_with("http://")
                    })
                    .collect();

                if !deep_links.is_empty() {
                    let _ = app.emit("kuro://deep-link-args", deep_links);
                }
            }));

        let mut updater_builder = tauri_plugin_updater::Builder::new();
        if let Some(pubkey) = option_env!("TAURI_SIGNING_PUBLIC_KEY") {
            let trimmed = pubkey.trim();
            if !trimmed.is_empty() {
                updater_builder = updater_builder.pubkey(trimmed);
            }
        }
        builder = builder.plugin(updater_builder.build());
    }

    builder
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Unable to resolve app_data_dir: {e}"))?;
            let storage_state = storage::AppStorageState::load_or_create(&app_data_dir)?;
            let http_state = http_client::HttpClientState::new()?;
            let downloads_dir = app_data_dir.join("downloads");
            let download_state =
                downloader::DownloadState::new(downloads_dir.clone(), http_state.cookie_jar.clone())?;
            let proxy_state = tauri::async_runtime::block_on(stream_proxy::StreamProxyState::start(
                http_state.cookie_jar.clone(),
                downloads_dir,
            ))?;
            app.manage(storage_state);
            app.manage(http_state);
            app.manage(download_state);
            app.manage(proxy_state);
            app.manage(DesktopPipWindowState::default());
            app.manage(AppCloseGuardState::default());
            app.manage(oauth_loopback::OAuthLoopbackState::default());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                let close_state = window.state::<AppCloseGuardState>();
                if close_state.allow_close.load(Ordering::SeqCst) {
                    return;
                }
                api.prevent_close();
                if !close_state.flush_in_progress.swap(true, Ordering::SeqCst) {
                    let app_handle = window.app_handle().clone();
                    let _ = window.emit("kuro://app-close-requested", ());
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(1800)).await;
                        let guard = app_handle.state::<AppCloseGuardState>();
                        if !guard.allow_close.swap(true, Ordering::SeqCst) {
                            if let Some(main_win) = app_handle.get_webview_window("main") {
                                let _ = main_win.close();
                            }
                        }
                    });
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_runtime_platform,
            confirm_app_close,
            relaunch_app,
            device::get_device_metadata,
            storage::storage_get_all,
            storage::storage_set,
            storage::storage_remove,
            storage::storage_batch_set,
            storage::storage_clear_all,
            http_client::http_fetch_page,
            http_client::http_post_form,
            http_client::http_set_cookie,
            http_client::http_get_cookies,
            http_client::http_clear_cookies,
            set_desktop_fullscreen,
            set_desktop_pip_window,
            stream_proxy::get_stream_proxy_info,
            stream_proxy::build_proxied_stream_url,
            stream_proxy::build_proxied_local_url,
            stream_proxy::open_external_player,
            stream_proxy::detect_external_players,
            downloader::download_get_default_dir,
            downloader::download_register_custom_dir,
            downloader::download_start_transfer,
            downloader::download_interrupt_transfer,
            downloader::download_check_local_file,
            downloader::download_delete_episode_file,
            downloader::download_delete_anime_dir,
            downloader::download_clear_all_files,
            downloader::download_get_storage_stats,
            oauth_loopback::mal_oauth_start_loopback,
            oauth_loopback::mal_oauth_wait_callback,
            oauth_loopback::mal_oauth_cancel_loopback,
        ])
        .run(tauri::generate_context!())
        .expect("error while running KuroTV_D Tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runtime_platform_reports_desktop_and_version() {
        let info = build_runtime_platform_info("0.1.0".to_string());
        assert_eq!(info.device_type, "desktop");
        assert_eq!(info.app_version, "0.1.0");
        assert!(!info.os.is_empty());
        assert!(!info.arch.is_empty());
    }

    #[test]
    fn resolve_relaunch_executable_prefers_existing_appimage() {
        let temp_dir = std::env::temp_dir().join(format!("kurotv-relaunch-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&temp_dir);
        let fake_appimage = temp_dir.join("KuroTV.AppImage");
        std::fs::write(&fake_appimage, b"stub").expect("create fake appimage");
        let fallback = std::path::PathBuf::from("/tmp/.mount_abc/usr/bin/kurotv-d");

        let resolved =
            resolve_relaunch_executable(Some(fake_appimage.as_os_str()), fallback.clone());
        assert_eq!(resolved, fake_appimage);

        let missing = temp_dir.join("does-not-exist.AppImage");
        let resolved_missing =
            resolve_relaunch_executable(Some(missing.as_os_str()), fallback.clone());
        assert_eq!(resolved_missing, fallback);

        let resolved_none = resolve_relaunch_executable(None, fallback.clone());
        assert_eq!(resolved_none, fallback);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
