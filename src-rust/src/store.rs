use chrono::{Local, Utc};
use focused::domain::models::{AppState, SyncConfig};
use focused::domain::state::{
    default_state, default_sync_config, normalize_loaded_state, normalize_sync_config,
};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub fn today_key() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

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

pub fn load_state() -> AppState {
    let path = data_file_path();
    let now = Utc::now();
    let today = today_key();

    // If AppData has no saved file yet, auto-import a portable lockin-data.json next to the binary.
    let raw_opt = if path.exists() {
        fs::read_to_string(&path).ok()
    } else {
        let sibling = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join("lockin-data.json")));
        sibling.and_then(|s| fs::read_to_string(s).ok())
    };

    let mut state = match raw_opt {
        Some(raw) => match serde_json::from_str::<AppState>(&raw) {
            Ok(parsed) => parsed,
            Err(err) => {
                log_error("load_state:deserialize", &err);
                default_state(now, &today)
            }
        },
        None => default_state(now, &today),
    };

    normalize_loaded_state(&mut state, now, &today);
    save_state(&state);
    state
}

fn write_json_atomic<T: serde::Serialize>(path: &Path, value: &T, label: &str) {
    if let Some(parent) = path.parent() {
        if let Err(err) = fs::create_dir_all(parent) {
            log_error(label, &err);
            return;
        }
    }
    let json = match serde_json::to_string_pretty(value) {
        Ok(s) => s,
        Err(err) => {
            log_error(label, &err);
            return;
        }
    };
    let tmp = path.with_extension("json.tmp");
    if let Err(err) = fs::write(&tmp, json) {
        log_error(label, &err);
        return;
    }
    if let Err(err) = crate::win32::atomic_replace_file(&tmp, path) {
        log_error(label, &err);
        let _ = fs::remove_file(&tmp);
    }
}

pub fn save_state(state: &AppState) {
    write_json_atomic(&data_file_path(), state, "save_state");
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
