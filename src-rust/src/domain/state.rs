use crate::domain::invariants::debug_assert_invariants;
use crate::domain::models::{
    AppBlockPolicy, AppSettings, AppState, DailyStat, GuardedApp, GuardedSite, LockdownState,
    SyncConfig, TaskItem, TimerMode, TimerState, ViewMode, DEFAULT_SYNC_SERVER_URL,
    MAX_RECENT_BLOCKS, MAX_SESSIONS,
};
use crate::domain::validation::is_protected;
use chrono::{DateTime, Datelike, NaiveDate, Utc};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

#[must_use]
pub fn default_tasks(now_iso: &str) -> Vec<TaskItem> {
    let seeds = [
        ("Plan today's top priority", "focus", true),
        ("Deep work block", "work", false),
        ("Review notes & clear inbox", "admin", false),
    ];

    seeds
        .iter()
        .enumerate()
        .map(|(i, (title, tag, pinned))| TaskItem {
            project_id: String::new(),
            id: Uuid::new_v4().to_string(),
            title: (*title).to_string(),
            tag: (*tag).to_string(),
            notes: String::new(),
            completed: false,
            completed_at: None,
            pinned: *pinned,
            daily: false,
            repeat_days: 0,
            total_seconds: 0,
            today_seconds: 0,
            created_at: now_iso.to_string(),
            order: i as i64,
        })
        .collect()
}

#[must_use]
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
            policy: AppBlockPolicy::DailyCapMinutes(30),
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
            policy: AppBlockPolicy::DailyCapMinutes(45),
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
            policy: AppBlockPolicy::DailyCapMinutes(30),
            used_seconds_today: 0,
            enabled: false,
            block_during_focus: true,
            is_running_now: false,
            last_blocked_at: None,
        },
    ]
}

#[must_use]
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
            title_keywords: vec![
                "/ x".into(),
                "on x:".into(),
                "x.com".into(),
                "twitter".into(),
            ],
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
            domains: vec![
                "reddit.com".into(),
                "www.reddit.com".into(),
                "old.reddit.com".into(),
            ],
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

#[must_use]
pub fn empty_daily_stat(date: &str) -> DailyStat {
    DailyStat {
        date: date.to_string(),
        worked_seconds: 0,
        sessions_count: 0,
        blocked_attempts: 0,
        tasks_completed: 0,
    }
}

#[must_use]
pub fn default_state(now: DateTime<Utc>, today: &str) -> AppState {
    let now_iso = now.to_rfc3339();
    let tasks = default_tasks(&now_iso);
    let active_task_id = tasks.first().map(|t| t.id.clone());
    let mut daily_stats = HashMap::new();
    daily_stats.insert(today.to_string(), empty_daily_stat(today));

    let state = AppState {
        version: 2,
        last_active_date: today.to_string(),
        tasks,
        projects: crate::domain::models::default_projects(),
        selected_project_id: String::new(),
        sessions: Vec::new(),
        daily_stats,
        timer: TimerState {
            running: false,
            mode: TimerMode::Focus,
            active_task_id,
            elapsed_seconds: 0,
            target_seconds: 45 * 60,
            session_started_at: None,
            auto_lock_guard: true,
        },
        guarded_apps: default_guarded_apps(),
        guarded_sites: default_guarded_sites(),
        lockdown: LockdownState::inactive(60, true),
        settings: AppSettings {
            always_on_top: true,
            opacity: 1.0,
            view_mode: ViewMode::Full,
            launch_on_startup: false,
            daily_goal_minutes: 240,
            hosts_blocking_synced: false,
        },
        recent_blocks: Vec::new(),
    };
    debug_assert_invariants(&state);
    state
}

#[must_use]
pub fn default_sync_config() -> SyncConfig {
    SyncConfig {
        server_url: DEFAULT_SYNC_SERVER_URL.to_string(),
        email: None,
        session_token: None,
        csrf_token: None,
        device_id: Uuid::new_v4().to_string(),
        revision: 0,
        last_synced_at: None,
    }
}

/// Normalizes a deserialized `AppState` on startup or after loading from disk.
///
/// Enforces all domain invariants (safe process rules, non-dangling active task,
/// expired lockdown cleanup, legacy opacity migration, daily rollover).
pub fn normalize_loaded_state(state: &mut AppState, now: DateTime<Utc>, today: &str) {
    state.timer.running = false;
    for app in &mut state.guarded_apps {
        app.is_running_now = false;
    }

    // Migrate old default 0.98 opacity -> 1.0 so WebView2 avoids WS_EX_LAYERED unless requested.
    if (state.settings.opacity - 0.98).abs() < 0.005 {
        state.settings.opacity = 1.0;
    }

    // Migrate v1 state files that predated website guarding without re-inserting user-deleted rules on v2+.
    if state.version < 2 {
        if state.guarded_sites.is_empty() {
            state.guarded_sites = default_guarded_sites();
        }
        state.version = 2;
    }

    normalize_projects(state);
    sanitize_guarded_apps(&mut state.guarded_apps);

    state.sessions.truncate(MAX_SESSIONS);
    state.recent_blocks.truncate(MAX_RECENT_BLOCKS);

    expire_lockdown_if_elapsed(state, now);
    ensure_today_rollover(state, today);
    if let Some(ref active_id) = state.timer.active_task_id {
        if !state
            .tasks
            .iter()
            .any(|t| &t.id == active_id && !t.completed)
        {
            // Old versions could leave a completed task selected on exit.
            // Detach dangling IDs before checking invariants in finalize_timer.
            if !state.tasks.iter().any(|t| &t.id == active_id) {
                state.timer.active_task_id = None;
            }
            crate::domain::guard::finalize_timer(state, now, today);
            state.timer.active_task_id = state
                .tasks
                .iter()
                .find(|t| !t.completed)
                .map(|t| t.id.clone());
        }
    }

    debug_assert_invariants(state);
}

pub fn normalize_projects(state: &mut AppState) {
    let mut ids = HashSet::new();
    state.projects.retain(|p| ids.insert(p.id.clone()));
    if !ids.contains("") {
        state
            .projects
            .insert(0, crate::domain::models::default_projects().remove(0));
    }
    if !ids.contains(&state.selected_project_id) {
        state.selected_project_id.clear();
    }
    for task in &mut state.tasks {
        if !ids.contains(&task.project_id) {
            task.project_id.clear();
        }
    }
}

/// Removes protected processes and duplicate process entries from `guarded_apps`.
pub fn sanitize_guarded_apps(apps: &mut Vec<GuardedApp>) {
    let mut seen = HashSet::new();
    apps.retain_mut(|app| {
        app.process_name = app.process_name.trim().to_lowercase();
        if is_protected(&app.process_name) || !seen.insert(app.process_name.clone()) {
            return false;
        }
        if let Some(ref mut extras) = app.extra_processes {
            extras.retain(|p| !is_protected(p));
        }
        true
    });
}

/// Deactivates lockdown if its deadline has passed or its timestamp is malformed.
pub fn expire_lockdown_if_elapsed(state: &mut AppState, now: DateTime<Utc>) -> bool {
    if let Some(ends) = state.lockdown.ends_at() {
        let expired = match DateTime::parse_from_rfc3339(ends) {
            Ok(dt) => dt.with_timezone(&Utc) <= now,
            Err(_) => true,
        };
        if expired {
            state.lockdown.deactivate();
            return true;
        }
    }
    false
}

/// Resets checked markdown sub-step lines (`[x]`, `[X]`, `- [x]`, `- [X]`) for recurring daily tasks.
#[must_use]
pub fn reset_daily_task_notes(notes: &str) -> String {
    if notes.is_empty() {
        return String::new();
    }
    let mut fence = String::new();
    notes
        .lines()
        .map(|line| {
            let trimmed = line.trim_start_matches(' ');
            let marker: String = trimmed
                .chars()
                .take_while(|&c| c == '`' || c == '~')
                .take_while(|&c| trimmed.starts_with(c))
                .collect();
            let valid = marker.len() >= 3 && line.len() - trimmed.len() <= 3;
            if !fence.is_empty() {
                if valid && marker.starts_with(&fence) && trimmed.trim_end() == marker {
                    fence.clear();
                }
                return line.to_owned();
            }
            if valid {
                fence = marker;
                return line.to_owned();
            }
            if let Some(rest) = line
                .strip_prefix("[x] ")
                .or_else(|| line.strip_prefix("[X] "))
            {
                format!("[ ] {rest}")
            } else if let Some(rest) = line
                .strip_prefix("- [x] ")
                .or_else(|| line.strip_prefix("- [X] "))
            {
                format!("- [ ] {rest}")
            } else {
                line.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Include missed reset days while closed. One week covers every possible schedule.
fn crossed_weekdays(previous: &str, today: &str) -> u8 {
    let (Ok(previous), Ok(today)) = (previous.parse::<NaiveDate>(), today.parse::<NaiveDate>())
    else {
        return 0;
    };
    let days = (today - previous).num_days().clamp(0, 7) as u32;
    let first = previous.weekday().num_days_from_monday();
    (1..=days).fold(0, |mask, offset| mask | (1 << ((first + offset) % 7)))
}

/// Reset daily usage and reopen recurring tasks on their scheduled local dates.
pub fn ensure_today_rollover(state: &mut AppState, today: &str) -> bool {
    let mut changed = false;
    if !state.daily_stats.contains_key(today) {
        state
            .daily_stats
            .insert(today.to_string(), empty_daily_stat(today));
        changed = true;
    }
    if state.last_active_date != today {
        let crossed = crossed_weekdays(&state.last_active_date, today);
        state.last_active_date = today.to_string();
        for app in &mut state.guarded_apps {
            app.used_seconds_today = 0;
        }
        for task in &mut state.tasks {
            task.today_seconds = 0;
            if task.daily || task.repeat_days & crossed != 0 {
                task.completed = false;
                task.completed_at = None;
                task.notes = reset_daily_task_notes(&task.notes);
            }
        }
        changed = true;
    }
    changed
}

/// Normalizes a loaded `SyncConfig` (ensures non-empty `device_id` and default server URL).
pub fn normalize_sync_config(cfg: &mut SyncConfig) -> bool {
    let mut changed = false;
    if cfg.device_id.trim().is_empty() {
        cfg.device_id = Uuid::new_v4().to_string();
        changed = true;
    }
    if cfg.server_url.trim().is_empty()
        || (cfg.session_token.is_none() && cfg.server_url.trim() == "http://localhost:8787")
    {
        cfg.server_url = DEFAULT_SYNC_SERVER_URL.to_string();
        changed = true;
    }
    changed
}
