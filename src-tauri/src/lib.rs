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
    if window.is_fullscreen().unwrap_or(false) == enabled {
        return Ok(enabled);
    }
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
    restore_fullscreen: Option<bool>,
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
                window.inner_size().ok()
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

    // Never touch window min_size / always_on_top / geometry if PiP was not active.
    // On Windows (tao), set_min_size internally calls set_inner_size, which clears
    // MAXIMIZED and repositions/resizes the window.
    let Some(prev) = guard.take() else {
        return Ok(false);
    };

    let should_restore_fullscreen = prev.was_fullscreen && restore_fullscreen.unwrap_or(true);

    let _ = window.set_always_on_top(false);
    let _ = window.set_min_size(Some(LogicalSize::new(960.0, 640.0)));

    if !prev.was_maximized && !should_restore_fullscreen {
        if let Some(sz) = prev.size {
            let _ = window.set_size(sz);
        } else {
            let _ = window.set_size(LogicalSize::new(1280.0, 800.0));
        }
        if let Some(pos) = prev.position {
            let _ = window.set_position(pos);
        }
    }

    if prev.was_maximized {
        let _ = window.maximize();
    }
    if should_restore_fullscreen {
        let _ = window.set_fullscreen(true);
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
            let resolved = if candidate.is_relative() {
                std::env::current_dir()
                    .map(|cwd| cwd.join(&candidate))
                    .unwrap_or(candidate)
            } else {
                candidate
            };
            if resolved.is_file() {
                return resolved;
            }
        }
    }
    current_exe
}

#[cfg(unix)]
const APPIMAGE_RUNTIME_VARS: &[&str] = &[
    "APPDIR",
    "APPIMAGE",
    "ARGV0",
    "OWD",
    "APPIMAGE_EXTRACT_AND_RUN",
    "APPIMAGE_UUID",
    "TARGET_APPIMAGE",
    "APPIMAGE_ORIGINAL_LD_LIBRARY_PATH",
    "APPIMAGE_ORIGINAL_PATH",
    "APPIMAGE_ORIGINAL_XDG_DATA_DIRS",
    "APPIMAGE_ORIGINAL_PYTHONHOME",
    "APPIMAGE_ORIGINAL_PYTHONPATH",
    "APPIMAGE_ORIGINAL_PERLLIB",
];

#[cfg(unix)]
const APPIMAGE_LIST_VARS: &[&str] = &[
    "LD_LIBRARY_PATH",
    "LD_PRELOAD",
    "PATH",
    "XDG_DATA_DIRS",
    "XDG_CONFIG_DIRS",
    "PKG_CONFIG_PATH",
    "GI_TYPELIB_PATH",
    "GST_PLUGIN_PATH",
    "GST_PLUGIN_PATH_1_0",
    "GST_PLUGIN_SYSTEM_PATH",
    "GST_PLUGIN_SYSTEM_PATH_1_0",
    "GTK_PATH",
    "QT_PLUGIN_PATH",
    "QML2_IMPORT_PATH",
    "PYTHONPATH",
    "PERLLIB",
];

#[cfg(unix)]
fn is_inside_old_mount(value: &str, old_appdir: Option<&str>) -> bool {
    if value.starts_with("/tmp/.mount_") {
        return true;
    }
    if let Some(appdir) = old_appdir {
        let trimmed = appdir.trim_end_matches('/');
        if !trimmed.is_empty()
            && (value == trimmed || value.starts_with(&format!("{trimmed}/")))
        {
            return true;
        }
    }
    false
}

#[cfg(unix)]
fn is_inside_old_mount_path(path: &std::path::Path, old_appdir: Option<&str>) -> bool {
    is_inside_old_mount(&path.to_string_lossy(), old_appdir)
}

#[cfg(unix)]
pub fn build_sanitized_unix_env(
    raw_env: &[(std::ffi::OsString, std::ffi::OsString)],
) -> Vec<(std::ffi::OsString, std::ffi::OsString)> {
    let old_appdir = raw_env
        .iter()
        .find(|(k, _)| k == "APPDIR")
        .map(|(_, v)| v.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty());

    let has_appimage_context = old_appdir.is_some()
        || raw_env
            .iter()
            .any(|(k, v)| k == "APPIMAGE" && !v.is_empty());

    if !has_appimage_context {
        return raw_env.to_vec();
    }

    let mut sanitized = Vec::with_capacity(raw_env.len());
    let mut has_path = false;

    for (key, value) in raw_env {
        let key_str = key.to_string_lossy();
        if APPIMAGE_RUNTIME_VARS.iter().any(|&v| v == key_str.as_ref()) {
            continue;
        }

        let val_str = value.to_string_lossy();
        if APPIMAGE_LIST_VARS.iter().any(|&v| v == key_str.as_ref()) {
            let kept: Vec<&str> = val_str
                .split(':')
                .filter(|seg| !seg.is_empty() && !is_inside_old_mount(seg, old_appdir.as_deref()))
                .collect();
            if key_str == "PATH" {
                has_path = true;
                let final_path = if kept.is_empty() {
                    "/usr/local/bin:/usr/bin:/bin".to_string()
                } else {
                    kept.join(":")
                };
                sanitized.push((key.clone(), std::ffi::OsString::from(final_path)));
            } else if !kept.is_empty() {
                sanitized.push((key.clone(), std::ffi::OsString::from(kept.join(":"))));
            }
            continue;
        }

        // Drop any single-value variable pointing into the dying AppImage FUSE mount
        // (e.g. GIO_MODULE_DIR, GDK_PIXBUF_MODULE_FILE, WEBKIT_EXEC_PATH, GST_PLUGIN_SCANNER, etc.).
        if is_inside_old_mount(&val_str, old_appdir.as_deref()) {
            continue;
        }

        sanitized.push((key.clone(), value.clone()));
    }

    if !has_path {
        sanitized.push((
            std::ffi::OsString::from("PATH"),
            std::ffi::OsString::from("/usr/local/bin:/usr/bin:/bin"),
        ));
    }

    sanitized
}

#[cfg(unix)]
fn resolve_relaunch_working_dir(
    owd: Option<&std::ffi::OsStr>,
    home: Option<&std::ffi::OsStr>,
    old_appdir: Option<&str>,
) -> std::path::PathBuf {
    if let Some(dir) = owd {
        if !dir.is_empty() {
            let path = std::path::PathBuf::from(dir);
            if path.is_dir() && !is_inside_old_mount_path(&path, old_appdir) {
                return path;
            }
        }
    }
    if let Some(dir) = home {
        if !dir.is_empty() {
            let path = std::path::PathBuf::from(dir);
            if path.is_dir() && !is_inside_old_mount_path(&path, old_appdir) {
                return path;
            }
        }
    }
    std::path::PathBuf::from("/")
}

fn spawn_detached_relaunch(target_exe: &std::path::Path, current_pid: u32) -> std::io::Result<()> {
    use std::process::{Command, Stdio};

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let raw_env: Vec<(std::ffi::OsString, std::ffi::OsString)> = std::env::vars_os().collect();
        let old_appdir = raw_env
            .iter()
            .find(|(k, _)| k == "APPDIR")
            .map(|(_, v)| v.to_string_lossy().into_owned())
            .filter(|s| !s.is_empty());
        let owd = raw_env.iter().find(|(k, _)| k == "OWD").map(|(_, v)| v.as_os_str());
        let home = raw_env.iter().find(|(k, _)| k == "HOME").map(|(_, v)| v.as_os_str());
        let work_dir = resolve_relaunch_working_dir(owd, home, old_appdir.as_deref());
        let clean_env = build_sanitized_unix_env(&raw_env);

        // Pass PID and executable as positional args to avoid any shell string interpolation.
        // Wait for the old PID to exit so tauri-plugin-single-instance releases its D-Bus lock
        // and the old AppImage FUSE mount is torn down before starting the new binary.
        let script = "trap '' HUP; pid=\"$1\"; shift; i=0; while kill -0 \"$pid\" 2>/dev/null && [ \"$i\" -lt 100 ]; do sleep 0.1; i=$((i+1)); done; sleep 0.4; trap - HUP; exec \"$@\"";

        let setsid_bin = ["/usr/bin/setsid", "/bin/setsid"]
            .into_iter()
            .find(|p| std::path::Path::new(p).is_file());

        let mut cmd = if let Some(setsid) = setsid_bin {
            let mut c = Command::new(setsid);
            c.args(["-f", "/bin/sh", "-c", script, "--"]);
            c
        } else {
            let mut c = Command::new("/bin/sh");
            c.args(["-c", script, "--"]);
            c
        };

        cmd.arg(current_pid.to_string())
            .arg(target_exe)
            .current_dir(work_dir)
            .env_clear()
            .envs(clean_env)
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

fn validate_external_url(raw_url: &str) -> Result<url::Url, String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty()
        || trimmed.contains('\0')
        || trimmed.contains('\r')
        || trimmed.contains('\n')
    {
        return Err("URL esterno non valido".to_string());
    }
    let normalized = if trimmed.starts_with("//") {
        format!("https:{trimmed}")
    } else {
        trimmed.to_string()
    };
    let parsed = url::Url::parse(&normalized).map_err(|e| format!("URL esterno non valido: {e}"))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        _ => Err("Schema URL non consentito".to_string()),
    }
}

#[cfg(target_os = "linux")]
fn spawn_linux_external_url(url: &str) -> Result<(), String> {
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    let raw_env: Vec<(std::ffi::OsString, std::ffi::OsString)> = std::env::vars_os().collect();
    let old_appdir = raw_env
        .iter()
        .find(|(k, _)| k == "APPDIR")
        .map(|(_, v)| v.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty());
    let owd = raw_env
        .iter()
        .find(|(k, _)| k == "OWD")
        .map(|(_, v)| v.as_os_str());
    let home = raw_env
        .iter()
        .find(|(k, _)| k == "HOME")
        .map(|(_, v)| v.as_os_str());
    let work_dir = resolve_relaunch_working_dir(owd, home, old_appdir.as_deref());
    let clean_env = build_sanitized_unix_env(&raw_env);

    // Strip AppImage FUSE environment so host launchers (xdg-open / gio / browser)
    // do not load bundled GTK/GLib/OpenSSL libraries from /tmp/.mount_*.
    let candidates: &[(&str, &[&str])] = &[
        ("xdg-open", &[]),
        ("gio", &["open"]),
        ("kde-open6", &[]),
        ("kde-open5", &[]),
        ("kde-open", &[]),
        ("gnome-open", &[]),
    ];

    let mut last_err = String::new();
    for (program, args) in candidates {
        let mut cmd = Command::new(program);
        cmd.args(*args)
            .arg(url)
            .current_dir(&work_dir)
            .env_clear()
            .envs(clean_env.iter().cloned())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0);

        match cmd.spawn() {
            Ok(mut child) => {
                // Reap launcher exit status in a detached thread to avoid zombie processes.
                let _ = std::thread::Builder::new()
                    .name("kuro-url-reaper".to_string())
                    .spawn(move || {
                        let _ = child.wait();
                    });
                return Ok(());
            }
            Err(err) => {
                last_err = format!("{program}: {err}");
            }
        }
    }

    Err(format!(
        "Impossibile aprire il browser predefinito ({last_err})"
    ))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let parsed = validate_external_url(&url)?;
    #[cfg(target_os = "linux")]
    {
        spawn_linux_external_url(parsed.as_str()).or_else(|_| {
            tauri_plugin_opener::open_url(parsed.as_str(), None::<&str>)
                .map_err(|e| format!("Errore apertura URL nel browser: {e}"))
        })
    }
    #[cfg(not(target_os = "linux"))]
    {
        tauri_plugin_opener::open_url(parsed.as_str(), None::<&str>)
            .map_err(|e| format!("Errore apertura URL nel browser: {e}"))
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
    #[cfg(target_os = "linux")]
    let appimage_env = app
        .env()
        .appimage
        .clone()
        .or_else(|| std::env::var_os("APPIMAGE"));
    #[cfg(not(target_os = "linux"))]
    let appimage_env: Option<std::ffi::OsString> = None;
    let target_exe = resolve_relaunch_executable(appimage_env.as_deref(), current_exe);
    let current_pid = std::process::id();

    if spawn_detached_relaunch(&target_exe, current_pid).is_ok() {
        app.exit(0);
    } else {
        app.restart();
    }
}

#[cfg(target_os = "linux")]
fn should_emit_pointer_leave(mode: gtk::gdk::CrossingMode, detail: gtk::gdk::NotifyType) -> bool {
    mode == gtk::gdk::CrossingMode::Normal && detail != gtk::gdk::NotifyType::Inferior
}

#[cfg(target_os = "linux")]
fn attach_linux_pointer_leave_hook(app: &tauri::App) {
    use gtk::gdk;
    use gtk::prelude::{WidgetExt, WidgetExtManual};

    let Some(window) = app.get_webview_window("main") else {
        return;
    };

    // WebKitGTK does not reliably dispatch DOM mouseleave/mouseout/pointerout when
    // the cursor exits the GTK window (especially on Wayland or with dmabuf disabled).
    // Forward native GTK leave-notify events directly to the frontend.
    let app_for_win = app.handle().clone();
    if let Ok(gtk_win) = window.gtk_window() {
        gtk_win.add_events(gdk::EventMask::LEAVE_NOTIFY_MASK);
        gtk_win.connect_leave_notify_event(move |_widget, event| {
            if should_emit_pointer_leave(event.mode(), event.detail()) {
                let _ = app_for_win.emit("kuro://window-pointer-leave", ());
            }
            gtk::glib::Propagation::Proceed
        });
    }

    let app_for_webview = app.handle().clone();
    let _ = window.with_webview(move |webview| {
        let wk_view = webview.inner();
        wk_view.add_events(gdk::EventMask::LEAVE_NOTIFY_MASK);
        wk_view.connect_leave_notify_event(move |_widget, event| {
            if should_emit_pointer_leave(event.mode(), event.detail()) {
                let _ = app_for_webview.emit("kuro://window-pointer-leave", ());
            }
            gtk::glib::Propagation::Proceed
        });
    });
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
            #[cfg(target_os = "linux")]
            attach_linux_pointer_leave_hook(app);
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(target_os = "linux")]
            if let tauri::WindowEvent::Focused(false) = event {
                if window.label() == "main" {
                    let _ = window.emit("kuro://window-pointer-leave", ());
                }
            }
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
            open_external_url,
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
            downloader::download_probe_file_size,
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
            oauth_loopback::sync_oauth_start_loopback,
            oauth_loopback::sync_oauth_wait_callback,
            oauth_loopback::sync_oauth_cancel_loopback,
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
    fn validate_external_url_allows_http_https_and_rejects_unsafe_schemes() {
        assert_eq!(
            validate_external_url("https://myanimelist.net/anime/52299")
                .expect("valid https")
                .as_str(),
            "https://myanimelist.net/anime/52299"
        );
        assert_eq!(
            validate_external_url("//www.youtube.com/watch?v=abc")
                .expect("protocol relative normalized")
                .as_str(),
            "https://www.youtube.com/watch?v=abc"
        );
        assert!(validate_external_url("http://example.com").is_ok());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("file:///etc/passwd").is_err());
        assert!(validate_external_url("https://example.com/\0bad").is_err());
        assert!(validate_external_url("   ").is_err());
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

    #[cfg(unix)]
    #[test]
    fn build_sanitized_unix_env_strips_old_appimage_mount_vars() {
        use std::ffi::OsString;
        let raw = vec![
            (OsString::from("APPDIR"), OsString::from("/tmp/.mount_KuroTVabc")),
            (OsString::from("APPIMAGE"), OsString::from("/home/user/KuroTV.AppImage")),
            (OsString::from("ARGV0"), OsString::from("./KuroTV.AppImage")),
            (OsString::from("OWD"), OsString::from("/home/user")),
            (OsString::from("APPIMAGE_EXTRACT_AND_RUN"), OsString::from("1")),
            (
                OsString::from("LD_LIBRARY_PATH"),
                OsString::from("/tmp/.mount_KuroTVabc/usr/lib:/usr/local/lib"),
            ),
            (
                OsString::from("PATH"),
                OsString::from("/tmp/.mount_KuroTVabc/usr/bin:/usr/bin:/bin"),
            ),
            (
                OsString::from("XDG_DATA_DIRS"),
                OsString::from("/tmp/.mount_KuroTVabc/usr/share:/usr/share"),
            ),
            (
                OsString::from("GIO_MODULE_DIR"),
                OsString::from("/tmp/.mount_KuroTVabc/usr/lib/gio/modules"),
            ),
            (
                OsString::from("GDK_PIXBUF_MODULE_FILE"),
                OsString::from("/tmp/.mount_KuroTVabc/usr/lib/gdk-pixbuf-2.0/loaders.cache"),
            ),
            (
                OsString::from("WEBKIT_EXEC_PATH"),
                OsString::from("/tmp/.mount_KuroTVabc/usr/lib/webkit2gtk-4.1"),
            ),
            (
                OsString::from("GST_PLUGIN_SYSTEM_PATH_1_0"),
                OsString::from("/tmp/.mount_KuroTVabc/usr/lib/gstreamer-1.0:/usr/lib/gstreamer-1.0"),
            ),
            (
                OsString::from("CUSTOM_OLD_MOUNT"),
                OsString::from("/tmp/.mount_other/lib/foo"),
            ),
            (OsString::from("DISPLAY"), OsString::from(":0")),
            (OsString::from("HOME"), OsString::from("/home/user")),
        ];

        let sanitized = build_sanitized_unix_env(&raw);
        let lookup = |k: &str| {
            sanitized
                .iter()
                .find(|(ek, _)| ek == k)
                .map(|(_, v)| v.to_string_lossy().into_owned())
        };

        assert_eq!(lookup("APPDIR"), None);
        assert_eq!(lookup("APPIMAGE"), None);
        assert_eq!(lookup("ARGV0"), None);
        assert_eq!(lookup("OWD"), None);
        assert_eq!(lookup("APPIMAGE_EXTRACT_AND_RUN"), None);
        assert_eq!(lookup("GIO_MODULE_DIR"), None);
        assert_eq!(lookup("GDK_PIXBUF_MODULE_FILE"), None);
        assert_eq!(lookup("WEBKIT_EXEC_PATH"), None);
        assert_eq!(lookup("CUSTOM_OLD_MOUNT"), None);

        assert_eq!(lookup("LD_LIBRARY_PATH").as_deref(), Some("/usr/local/lib"));
        assert_eq!(lookup("PATH").as_deref(), Some("/usr/bin:/bin"));
        assert_eq!(lookup("XDG_DATA_DIRS").as_deref(), Some("/usr/share"));
        assert_eq!(
            lookup("GST_PLUGIN_SYSTEM_PATH_1_0").as_deref(),
            Some("/usr/lib/gstreamer-1.0")
        );
        assert_eq!(lookup("DISPLAY").as_deref(), Some(":0"));
        assert_eq!(lookup("HOME").as_deref(), Some("/home/user"));
    }

    #[cfg(unix)]
    #[test]
    fn build_sanitized_unix_env_noop_without_appimage_context() {
        use std::ffi::OsString;
        let raw = vec![
            (OsString::from("HOME"), OsString::from("/home/user")),
            (OsString::from("PATH"), OsString::from("/usr/bin:/bin")),
            (OsString::from("DISPLAY"), OsString::from(":0")),
        ];
        assert_eq!(build_sanitized_unix_env(&raw), raw);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn should_emit_pointer_leave_filters_grabs_and_inferior_crossings() {
        use gtk::gdk::{CrossingMode, NotifyType};
        assert!(should_emit_pointer_leave(
            CrossingMode::Normal,
            NotifyType::Ancestor
        ));
        assert!(should_emit_pointer_leave(
            CrossingMode::Normal,
            NotifyType::Nonlinear
        ));
        assert!(should_emit_pointer_leave(
            CrossingMode::Normal,
            NotifyType::NonlinearVirtual
        ));
        assert!(should_emit_pointer_leave(
            CrossingMode::Normal,
            NotifyType::Virtual
        ));
        assert!(!should_emit_pointer_leave(
            CrossingMode::Normal,
            NotifyType::Inferior
        ));
        assert!(!should_emit_pointer_leave(
            CrossingMode::Grab,
            NotifyType::Nonlinear
        ));
        assert!(!should_emit_pointer_leave(
            CrossingMode::Ungrab,
            NotifyType::Ancestor
        ));
    }

    #[cfg(unix)]
    #[test]
    fn resolve_relaunch_working_dir_avoids_old_mount() {
        let temp_dir =
            std::env::temp_dir().join(format!("kurotv-relaunch-wd-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&temp_dir);

        let home_dir = temp_dir.join("home");
        let owd_dir = temp_dir.join("owd");
        std::fs::create_dir_all(&home_dir).expect("create home");
        std::fs::create_dir_all(&owd_dir).expect("create owd");

        assert_eq!(
            resolve_relaunch_working_dir(
                Some(owd_dir.as_os_str()),
                Some(home_dir.as_os_str()),
                Some("/tmp/.mount_old"),
            ),
            owd_dir
        );
        assert_eq!(
            resolve_relaunch_working_dir(
                Some(std::ffi::OsStr::new("/tmp/.mount_old/usr")),
                Some(home_dir.as_os_str()),
                Some("/tmp/.mount_old"),
            ),
            home_dir
        );
        assert_eq!(
            resolve_relaunch_working_dir(None, None, Some("/tmp/.mount_old")),
            std::path::PathBuf::from("/")
        );

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[cfg(unix)]
    #[test]
    fn spawn_detached_relaunch_runs_target_executable() {
        use std::os::unix::fs::PermissionsExt;

        let temp_dir =
            std::env::temp_dir().join(format!("kurotv-relaunch-run-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp_dir);
        std::fs::create_dir_all(&temp_dir).expect("create temp dir");

        let marker = temp_dir.join("restarted.txt");
        let script = temp_dir.join("fake-app.sh");
        std::fs::write(
            &script,
            format!("#!/bin/sh\necho ok > '{}'\n", marker.display()),
        )
        .expect("write script");
        let mut perms = std::fs::metadata(&script).expect("meta").permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(&script, perms).expect("chmod");

        // Spawn and reap a short-lived process so its PID is guaranteed to be valid and already exited.
        let mut exited_child = std::process::Command::new("/bin/true")
            .spawn()
            .expect("spawn /bin/true");
        let dead_pid = exited_child.id();
        let _ = exited_child.wait();

        spawn_detached_relaunch(&script, dead_pid).expect("spawn detached relaunch");

        let mut found = false;
        for _ in 0..40 {
            if marker.is_file() {
                found = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }

        let content = std::fs::read_to_string(&marker).unwrap_or_default();
        let _ = std::fs::remove_dir_all(&temp_dir);
        assert!(found, "detached relaunch did not execute target script");
        assert_eq!(content.trim(), "ok");
    }
}
