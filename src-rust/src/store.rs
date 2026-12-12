use chrono::Utc;
use focused::domain::models::{AppState, SyncConfig};
use focused::domain::state::{
    default_state, default_sync_config, normalize_loaded_state, normalize_sync_config,
};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub fn today_key() -> String {
    crate::win32::local_today_key()
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

#[cfg(test)]
pub fn data_file_path() -> PathBuf {
    thread_local! {
        static DATA: tempfile::TempDir = tempfile::tempdir().expect("isolated test storage");
    }
    DATA.with(|dir| dir.path().join("lockin-data.json"))
}

#[cfg(not(test))]
pub fn data_file_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    // Keep legacy `lockin-app` AppData directory so existing installs preserve tasks & stats.
    base.join("lockin-app")
        .join("data")
        .join("lockin-data.json")
}

pub fn sync_config_path() -> PathBuf {
    data_file_path().with_file_name("sync-auth.json")
}

pub fn log_error(context: &str, err: &dyn std::fmt::Display) {
    let log_path = data_file_path().with_file_name("focused.log");
    if let Some(parent) = log_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let line = format!("[{}] ERROR ({context}): {err}\n", now_iso());
    if let Ok(mut f) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
    {
        let _ = f.write_all(line.as_bytes());
    }
}

/// Only a missing file is a first run. Never replace unreadable user data
/// with defaults, including on the next timer or guard save.
fn read_state(path: &Path) -> std::io::Result<Option<AppState>> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|err| std::io::Error::new(std::io::ErrorKind::InvalidData, err)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err),
    }
}

pub fn load_state() -> Result<AppState, String> {
    let path = data_file_path();
    let now = Utc::now();
    let today = today_key();
    let read = |path: &Path| read_state(path).map_err(|err| format!("{}\n{err}", path.display()));
    let mut saved = read(&path)?;
    if saved.is_none() {
        // Preserve portable imports on first launch.
        if let Ok(exe) = std::env::current_exe() {
            saved = read(&exe.with_file_name("lockin-data.json"))?;
        }
    }
    let mut state = saved.unwrap_or_else(|| default_state(now, &today));
    normalize_loaded_state(&mut state, now, &today);
    save_state(&state);
    Ok(state)
}

fn write_json_atomic<T: serde::Serialize>(path: &Path, value: &T, label: &str) -> bool {
    if let Some(parent) = path.parent() {
        if let Err(err) = fs::create_dir_all(parent) {
            log_error(label, &err);
            return false;
        }
    }
    let json = match serde_json::to_string_pretty(value) {
        Ok(s) => s,
        Err(err) => {
            log_error(label, &err);
            return false;
        }
    };
    let tmp = path.with_extension("json.tmp");
    if let Err(err) = fs::write(&tmp, json) {
        log_error(label, &err);
        return false;
    }
    if let Err(err) = crate::win32::atomic_replace_file(&tmp, path) {
        log_error(label, &err);
        let _ = fs::remove_file(&tmp);
        return false;
    }
    true
}

pub fn save_state(state: &AppState) {
    try_save_state(state);
}

pub fn try_save_state(state: &AppState) -> bool {
    write_json_atomic(&data_file_path(), state, "save_state")
}

pub fn load_sync_config() -> SyncConfig {
    let path = sync_config_path();
    let mut cfg = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<SyncConfig>(&raw).ok())
        .unwrap_or_else(default_sync_config);

    if normalize_sync_config(&mut cfg) {
        save_sync_config(&cfg);
    }
    cfg
}

pub fn save_sync_config(cfg: &SyncConfig) {
    write_json_atomic(&sync_config_path(), cfg, "save_sync_config");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_absent_data_counts_as_a_first_run() {
        let path = std::env::temp_dir().join(format!("focused-{}.json", uuid::Uuid::new_v4()));
        assert!(read_state(&path).unwrap().is_none());
        let invalid = b"{\"tasks\":[";
        fs::write(&path, invalid).unwrap();
        assert_eq!(
            read_state(&path).unwrap_err().kind(),
            std::io::ErrorKind::InvalidData
        );
        assert_eq!(fs::read(&path).unwrap(), invalid);
        let state = default_state(Utc::now(), "2026-06-15");
        fs::write(&path, serde_json::to_vec(&state).unwrap()).unwrap();
        assert_eq!(read_state(&path).unwrap().unwrap().tasks, state.tasks);
        fs::remove_file(path).unwrap();
    }
}
