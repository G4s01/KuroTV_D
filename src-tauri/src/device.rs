use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceMetadata {
    pub device_name: String,
    pub device_type: &'static str,
    pub platform: &'static str,
}

const GENERIC_HOST_NAMES: &[&str] = &[
    "localhost",
    "localhost.localdomain",
    "desktop",
    "pc",
    "computer",
    "workstation",
    "linux",
    "windows",
    "archlinux",
    "ubuntu",
    "fedora",
    "debian",
    "unknown",
    "generic",
    "device",
];

pub fn is_generic_device_name(candidate: &str) -> bool {
    let trimmed = candidate.trim();
    if trimmed.is_empty() {
        return true;
    }
    let lower = trimmed.to_ascii_lowercase();
    GENERIC_HOST_NAMES.contains(&lower.as_str())
}

fn read_hostname() -> Option<String> {
    if let Ok(win_name) = std::env::var("COMPUTERNAME") {
        let clean = win_name.trim().to_string();
        if !clean.is_empty() {
            return Some(clean);
        }
    }
    if let Ok(unix_name) = std::env::var("HOSTNAME") {
        let clean = unix_name.trim().to_string();
        if !clean.is_empty() {
            return Some(clean);
        }
    }
    if let Ok(proc_host) = std::fs::read_to_string("/proc/sys/kernel/hostname") {
        let clean = proc_host.trim().to_string();
        if !clean.is_empty() {
            return Some(clean);
        }
    }
    if let Ok(etc_host) = std::fs::read_to_string("/etc/hostname") {
        let clean = etc_host.trim().to_string();
        if !clean.is_empty() {
            return Some(clean);
        }
    }
    None
}

fn read_linux_distro_name() -> Option<String> {
    let content = std::fs::read_to_string("/etc/os-release").ok()?;
    for line in content.lines() {
        if let Some(rest) = line.strip_prefix("PRETTY_NAME=") {
            let clean = rest.trim().trim_matches('"').trim_matches('\'').trim();
            if !clean.is_empty() {
                return Some(clean.to_string());
            }
        }
    }
    for line in content.lines() {
        if let Some(rest) = line.strip_prefix("NAME=") {
            let clean = rest.trim().trim_matches('"').trim_matches('\'').trim();
            if !clean.is_empty() {
                return Some(clean.to_string());
            }
        }
    }
    None
}

pub fn format_desktop_device_name(
    os: &str,
    hostname: Option<&str>,
    distro: Option<&str>,
) -> String {
    let valid_host = hostname
        .map(str::trim)
        .filter(|h| !is_generic_device_name(h));

    let os_label = match os {
        "windows" => "Windows".to_string(),
        "linux" => distro
            .map(str::trim)
            .filter(|d| !d.is_empty())
            .map(|d| d.to_string())
            .unwrap_or_else(|| "Linux".to_string()),
        other => other.to_string(),
    };

    match valid_host {
        Some(host) => format!("{host} ({os_label})"),
        None => format!("KuroTV {os_label}"),
    }
}

pub fn detect_device_metadata() -> DeviceMetadata {
    let os = std::env::consts::OS;

    let hostname = read_hostname();
    let distro = if os == "linux" {
        read_linux_distro_name()
    } else {
        None
    };

    let device_name = format_desktop_device_name(
        os,
        hostname.as_deref(),
        distro.as_deref(),
    );

    DeviceMetadata {
        device_name,
        device_type: "desktop",
        platform: os,
    }
}

#[tauri::command]
pub fn get_device_metadata() -> DeviceMetadata {
    detect_device_metadata()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_generic_hostnames_and_formats_desktop_identity() {
        assert!(is_generic_device_name(""));
        assert!(is_generic_device_name("localhost"));
        assert!(is_generic_device_name("LOCALHOST.LOCALDOMAIN"));
        assert!(is_generic_device_name("desktop"));
        assert!(!is_generic_device_name("kuro-workstation"));

        assert_eq!(
            format_desktop_device_name("linux", Some("g4s-rig"), Some("Arch Linux")),
            "g4s-rig (Arch Linux)"
        );
        assert_eq!(
            format_desktop_device_name("linux", Some("localhost"), Some("Arch Linux")),
            "KuroTV Arch Linux"
        );
        assert_eq!(
            format_desktop_device_name("windows", Some("GAMING-PC"), None),
            "GAMING-PC (Windows)"
        );
        assert_eq!(
            format_desktop_device_name("windows", Some("desktop"), None),
            "KuroTV Windows"
        );
    }

    #[test]
    fn detect_device_metadata_always_uses_desktop_type() {
        let meta = detect_device_metadata();
        assert_eq!(meta.device_type, "desktop");
        assert!(!meta.device_name.is_empty());
        assert!(!meta.platform.is_empty());
    }
}
