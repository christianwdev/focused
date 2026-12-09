use crate::models::*;
use chrono::{DateTime, Utc};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;
use windows_sys::Win32::Foundation::SYSTEMTIME;
use windows_sys::Win32::System::SystemInformation::GetLocalTime;

pub fn today_key() -> String {
    unsafe {
        let mut st: SYSTEMTIME = std::mem::zeroed();
        GetLocalTime(&mut st);
        format!("{:04}-{:02}-{:02}", st.wYear, st.wMonth, st.wDay)
    }
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

pub fn data_file_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    base.join("lockin-app").join("data").join("lockin-data.json")
}

pub fn default_tasks() -> Vec<TaskItem> {
    let now = now_iso();
    let seeds = [
        ("Plan today's top priority", "focus", true),
        ("Deep work block", "work", false),
        ("Review notes & clear inbox", "admin", false),
    ];

    seeds
        .iter()
        .enumerate()
        .map(|(i, (title, tag, pinned))| TaskItem {
            id: Uuid::new_v4().to_string(),
            title: (*title).to_string(),
            tag: (*tag).to_string(),
            notes: String::new(),
            completed: false,
            completed_at: None,
            pinned: *pinned,
            daily: false,
            total_seconds: 0,
            created_at: now.clone(),
            order: i as i64,
        })
        .collect()
}

pub fn default_guarded_apps() -> Vec<GuardedApp> {
    vec![
        GuardedApp {
            id: Uuid::new_v4().to_string(),
            name: "Riot Client".to_string(),
            process_name: "riotclientux.exe".to_string(),
            extra_processes: Some(vec![
                "riotclientservices.exe".to_string(),
                "leagueclientux.exe".to_string(),
                "leagueclient.exe".to_string(),
            ]),
            skip_if_running: Some(vec![
                "valorant-win64-shipping.exe".to_string(),
                "league of legends.exe".to_string(),
            ]),
            safe_note: Some(
                "Safe launcher block — never touches Vanguard (vgc) and skips active matches."
                    .to_string(),
            ),
            daily_limit_minutes: Some(30),
            used_seconds_today: 0,
            enabled: false,
            block_during_focus: true,
            is_running_now: false,
            last_blocked_at: None,
        },
        GuardedApp {
            id: Uuid::new_v4().to_string(),
            name: "Discord".to_string(),
            process_name: "discord.exe".to_string(),
            extra_processes: None,
            skip_if_running: None,
            safe_note: None,
            daily_limit_minutes: Some(45),
            used_seconds_today: 0,
            enabled: false,
            block_during_focus: true,
            is_running_now: false,
            last_blocked_at: None,
        },
        GuardedApp {
            id: Uuid::new_v4().to_string(),
            name: "Steam".to_string(),
            process_name: "steam.exe".to_string(),
            extra_processes: None,
            skip_if_running: None,
            safe_note: None,
            daily_limit_minutes: Some(30),
            used_seconds_today: 0,
            enabled: false,
            block_during_focus: true,
            is_running_now: false,
            last_blocked_at: None,
        },
    ]
}

pub fn default_guarded_sites() -> Vec<GuardedSite> {
    vec![
        GuardedSite {
            id: Uuid::new_v4().to_string(),
            name: "X / Twitter".to_string(),
            domains: vec![
                "x.com".into(),
                "www.x.com".into(),
                "twitter.com".into(),
                "www.twitter.com".into(),
                "mobile.x.com".into(),
                "mobile.twitter.com".into(),
            ],
            title_keywords: vec!["/ x".into(), "on x:".into(), "x.com".into(), "twitter".into()],
            enabled: true,
            block_during_focus: true,
            always_block: false,
            last_blocked_at: None,
        },
        GuardedSite {
            id: Uuid::new_v4().to_string(),
            name: "YouTube".to_string(),
            domains: vec![
                "youtube.com".into(),
                "www.youtube.com".into(),
                "m.youtube.com".into(),
                "youtu.be".into(),
            ],
            title_keywords: vec!["- youtube".into(), "youtube".into()],
            enabled: true,
            block_during_focus: true,
            always_block: false,
            last_blocked_at: None,
        },
        GuardedSite {
            id: Uuid::new_v4().to_string(),
            name: "Twitch".to_string(),
            domains: vec!["twitch.tv".into(), "www.twitch.tv".into()],
            title_keywords: vec!["- twitch".into()],
            enabled: false,
            block_during_focus: true,
            always_block: false,
            last_blocked_at: None,
        },
        GuardedSite {
            id: Uuid::new_v4().to_string(),
            name: "Reddit".to_string(),
            domains: vec!["reddit.com".into(), "www.reddit.com".into(), "old.reddit.com".into()],
            title_keywords: vec!["- reddit".into(), ": reddit".into()],
            enabled: false,
            block_during_focus: true,
            always_block: false,
            last_blocked_at: None,
        },
        GuardedSite {
            id: Uuid::new_v4().to_string(),
            name: "TikTok".to_string(),
            domains: vec!["tiktok.com".into(), "www.tiktok.com".into()],
            title_keywords: vec!["tiktok".into()],
            enabled: false,
            block_during_focus: true,
            always_block: false,
            last_blocked_at: None,
        },
    ]
}

pub fn empty_daily_stat(date: &str) -> DailyStat {
    DailyStat {
        date: date.to_string(),
        worked_seconds: 0,
        sessions_count: 0,
        blocked_attempts: 0,
        tasks_completed: 0,
    }
}

pub fn default_state() -> AppState {
    let today = today_key();
    let tasks = default_tasks();
    let active_task_id = tasks.first().map(|t| t.id.clone());
    let mut daily_stats = HashMap::new();
    daily_stats.insert(today.clone(), empty_daily_stat(&today));

    AppState {
        version: 2,
        last_active_date: today,
        tasks,
        sessions: Vec::new(),
        daily_stats,
        timer: TimerState {
            running: false,
            mode: "focus".to_string(),
            active_task_id,
            elapsed_seconds: 0,
            target_seconds: 45 * 60,
            session_started_at: None,
            auto_lock_guard: true,
        },
        guarded_apps: default_guarded_apps(),
        guarded_sites: default_guarded_sites(),
        lockdown: LockdownState {
            active: false,
            ends_at: None,
            strict_mode: true,
            duration_minutes: 60,
        },
        settings: AppSettings {
            always_on_top: true,
            opacity: 1.0,
            compact_mode: false,
            view_mode: "full".to_string(),
            launch_on_startup: false,
            daily_goal_minutes: 240,
            hosts_blocking_synced: false,
            window_bounds: None,
            compact_position: None,
            notch_position: None,
        },
        recent_blocks: Vec::new(),
    }
}

pub fn load_state() -> AppState {
    let path = data_file_path();

    // If AppData has no saved file yet, auto-import a portable lockin-data.json next to LockIn.exe
    let raw_opt = if path.exists() {
        fs::read_to_string(&path).ok()
    } else {
        let sibling = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join("lockin-data.json")));
        sibling.and_then(|s| fs::read_to_string(s).ok())
    };

    let mut state = match raw_opt {
        Some(raw) => serde_json::from_str::<AppState>(&raw).unwrap_or_else(|_| default_state()),
        None => default_state(),
    };

    state.timer.running = false;
    for app in &mut state.guarded_apps {
        app.is_running_now = false;
    }

    // Migrate old default 0.98 opacity -> 1.0 so WebView2 never uses WS_EX_LAYERED unless user asks
    if (state.settings.opacity - 0.98).abs() < 0.005 {
        state.settings.opacity = 1.0;
    }

    // Normalize view_mode from legacy compact_mode boolean
    if !matches!(state.settings.view_mode.as_str(), "full" | "pill" | "notch") {
        state.settings.view_mode = if state.settings.compact_mode {
            "pill".to_string()
        } else {
            "full".to_string()
        };
    }
    state.settings.compact_mode = state.settings.view_mode != "full";

    if state.guarded_sites.is_empty() {
        state.guarded_sites = default_guarded_sites();
    }
    if !state.guarded_apps.iter().any(|g| g.process_name == "riotclientux.exe") {
        if let Some(riot) = default_guarded_apps().into_iter().next() {
            state.guarded_apps.insert(0, riot);
        }
    }

    if state.lockdown.active {
        if let Some(ref ends) = state.lockdown.ends_at {
            if let Ok(dt) = DateTime::parse_from_rfc3339(ends) {
                if dt.with_timezone(&Utc) <= Utc::now() {
                    state.lockdown.active = false;
                    state.lockdown.ends_at = None;
                }
            }
        }
    }

    ensure_today_rollover(&mut state);
    save_state(&state);
    state
}

pub fn ensure_today_rollover(state: &mut AppState) -> bool {
    let today = today_key();
    let mut changed = false;
    if !state.daily_stats.contains_key(&today) {
        state.daily_stats.insert(today.clone(), empty_daily_stat(&today));
        changed = true;
    }
    if state.last_active_date != today {
        state.last_active_date = today;
        for app in &mut state.guarded_apps {
            app.used_seconds_today = 0;
        }
        // Auto-reset recurring daily tasks (and their sub-steps) at midnight
        for task in &mut state.tasks {
            if task.daily {
                task.completed = false;
                task.completed_at = None;
                if !task.notes.is_empty() {
                    task.notes = task
                        .notes
                        .lines()
                        .map(|line| {
                            if let Some(rest) = line.strip_prefix("[x] ").or_else(|| line.strip_prefix("[X] ")) {
                                format!("[ ] {rest}")
                            } else if let Some(rest) = line.strip_prefix("- [x] ").or_else(|| line.strip_prefix("- [X] ")) {
                                format!("- [ ] {rest}")
                            } else {
                                line.to_string()
                            }
                        })
                        .collect::<Vec<_>>()
                        .join("\n");
                }
            }
        }
        changed = true;
    }
    changed
}

pub fn save_state(state: &AppState) {
    let path = data_file_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(state) {
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, &path);
        }
    }
}

pub fn sync_config_path() -> PathBuf {
    data_file_path().with_file_name("sync-auth.json")
}

pub fn load_sync_config() -> SyncConfig {
    let path = sync_config_path();
    let mut cfg = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<SyncConfig>(&raw).ok())
        .unwrap_or(SyncConfig {
            server_url: "https://focused-api.christianw.dev".to_string(),
            email: None,
            session_token: None,
            csrf_token: None,
            device_id: Uuid::new_v4().to_string(),
            revision: 0,
            last_synced_at: None,
        });
    if cfg.device_id.trim().is_empty() {
        cfg.device_id = Uuid::new_v4().to_string();
        save_sync_config(&cfg);
    }
    if cfg.server_url.trim().is_empty()
        || (cfg.session_token.is_none() && cfg.server_url.trim() == "http://localhost:8787")
    {
        cfg.server_url = "https://focused-api.christianw.dev".to_string();
    }
    cfg
}

pub fn save_sync_config(cfg: &SyncConfig) {
    let path = sync_config_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(cfg) {
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, &path);
        }
    }
}
