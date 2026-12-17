use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct AppStorageState {
    file_path: PathBuf,
    data: Mutex<HashMap<String, Value>>,
}

impl AppStorageState {
    pub fn load_or_create(dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(dir)
            .map_err(|e| format!("Failed to create app data directory '{}': {e}", dir.display()))?;

        let file_path = dir.join("kurotv-storage.json");
        let data = if file_path.exists() {
            let raw = fs::read_to_string(&file_path)
                .map_err(|e| format!("Failed to read storage file '{}': {e}", file_path.display()))?;
            if raw.trim().is_empty() {
                HashMap::new()
            } else {
                serde_json::from_str::<HashMap<String, Value>>(&raw).unwrap_or_default()
            }
        } else {
            HashMap::new()
        };

        Ok(Self {
            file_path,
            data: Mutex::new(data),
        })
    }

    fn persist_map(&self, map: &HashMap<String, Value>) -> Result<(), String> {
        let json = serde_json::to_string_pretty(map)
            .map_err(|e| format!("Failed to serialize storage: {e}"))?;

        let parent = self
            .file_path
            .parent()
            .ok_or_else(|| "Invalid storage file path".to_string())?;
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create storage directory: {e}"))?;

        let tmp_path = parent.join("kurotv-storage.json.tmp");
        {
            let mut file = fs::File::create(&tmp_path)
                .map_err(|e| format!("Failed to create temp storage file: {e}"))?;
            file.write_all(json.as_bytes())
                .map_err(|e| format!("Failed to write temp storage file: {e}"))?;
            file.sync_all()
                .map_err(|e| format!("Failed to sync temp storage file: {e}"))?;
        }

        fs::rename(&tmp_path, &self.file_path)
            .map_err(|e| format!("Failed to commit atomic storage file: {e}"))?;

        Ok(())
    }

    pub fn get_all(&self) -> Result<HashMap<String, Value>, String> {
        let guard = self
            .data
            .lock()
            .map_err(|_| "Storage mutex poisoned".to_string())?;
        Ok(guard.clone())
    }

    pub fn set(&self, key: String, value: Value) -> Result<(), String> {
        if key.trim().is_empty() {
            return Err("Storage key cannot be empty".to_string());
        }
        let mut guard = self
            .data
            .lock()
            .map_err(|_| "Storage mutex poisoned".to_string())?;
        guard.insert(key, value);
        self.persist_map(&guard)
    }

    pub fn remove(&self, key: &str) -> Result<(), String> {
        let mut guard = self
            .data
            .lock()
            .map_err(|_| "Storage mutex poisoned".to_string())?;
        if guard.remove(key).is_some() {
            self.persist_map(&guard)?;
        }
        Ok(())
    }

    pub fn batch_update(
        &self,
        entries: HashMap<String, Value>,
        removals: Vec<String>,
    ) -> Result<(), String> {
        let mut guard = self
            .data
            .lock()
            .map_err(|_| "Storage mutex poisoned".to_string())?;

        for key in removals {
            guard.remove(&key);
        }
        for (key, value) in entries {
            if !key.trim().is_empty() {
                guard.insert(key, value);
            }
        }

        self.persist_map(&guard)
    }

    pub fn clear_all(&self) -> Result<(), String> {
        let mut guard = self
            .data
            .lock()
            .map_err(|_| "Storage mutex poisoned".to_string())?;
        guard.clear();
        self.persist_map(&guard)
    }
}

#[tauri::command]
pub fn storage_get_all(
    state: tauri::State<'_, AppStorageState>,
) -> Result<HashMap<String, Value>, String> {
    state.get_all()
}

#[tauri::command]
pub fn storage_set(
    state: tauri::State<'_, AppStorageState>,
    key: String,
    value: Value,
) -> Result<(), String> {
    state.set(key, value)
}

#[tauri::command]
pub fn storage_remove(
    state: tauri::State<'_, AppStorageState>,
    key: String,
) -> Result<(), String> {
    state.remove(&key)
}

#[tauri::command]
pub fn storage_batch_set(
    state: tauri::State<'_, AppStorageState>,
    entries: HashMap<String, Value>,
    removals: Vec<String>,
) -> Result<(), String> {
    state.batch_update(entries, removals)
}

#[tauri::command]
pub fn storage_clear_all(state: tauri::State<'_, AppStorageState>) -> Result<(), String> {
    state.clear_all()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("kurotv_d_test_{label}_{nanos}"));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn storage_persists_sets_batch_and_removals_atomically() {
        let dir = make_temp_dir("atomic");

        {
            let store = AppStorageState::load_or_create(&dir).expect("load store");
            store
                .set("settings.themeFamily".to_string(), Value::String("pikachu".into()))
                .expect("set string");
            store
                .set("player.volume".to_string(), serde_json::json!(85))
                .expect("set number");
            store
                .set("sync.is_paused".to_string(), Value::Bool(false))
                .expect("set bool");
        }

        // Reload from disk to verify durability
        let reloaded = AppStorageState::load_or_create(&dir).expect("reload store");
        let all = reloaded.get_all().expect("get all");
        assert_eq!(all.get("settings.themeFamily"), Some(&Value::String("pikachu".into())));
        assert_eq!(all.get("player.volume"), Some(&serde_json::json!(85)));
        assert_eq!(all.get("sync.is_paused"), Some(&Value::Bool(false)));

        let mut batch = HashMap::new();
        batch.insert("settings.tld".to_string(), Value::String("ac".into()));
        reloaded
            .batch_update(batch, vec!["sync.is_paused".to_string()])
            .expect("batch update");

        let after_batch = reloaded.get_all().expect("get all after batch");
        assert_eq!(after_batch.get("settings.tld"), Some(&Value::String("ac".into())));
        assert!(!after_batch.contains_key("sync.is_paused"));

        reloaded.clear_all().expect("clear all");
        assert!(reloaded.get_all().expect("get all empty").is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn storage_rejects_empty_key() {
        let dir = make_temp_dir("empty_key");
        let store = AppStorageState::load_or_create(&dir).expect("load store");
        assert!(store.set("   ".to_string(), Value::Bool(true)).is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
