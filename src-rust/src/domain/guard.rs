use crate::domain::invariants::debug_assert_invariants;
use crate::domain::models::{
    AppBlockPolicy, AppState, BlockEvent, BlockKind, GuardedApp, GuardedSite, TimerMode,
    WorkSession, MAX_RECENT_BLOCKS, MAX_SESSIONS,
};
use crate::domain::state::{empty_daily_stat, ensure_today_rollover, expire_lockdown_if_elapsed};
use crate::domain::validation::{
    builtin_skip_if_running, is_protected, match_blocked_site, ForegroundWindow,
};
use chrono::{DateTime, Utc};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

const APP_BLOCK_RECORD_COOLDOWN_SECS: i64 = 8;
const SITE_BLOCK_RECORD_COOLDOWN_SECS: i64 = 6;

/// Platform boundary for querying running processes and enforcing blocks.
///
/// Production uses the Win32 implementation; tests and deterministic simulation inject a fake
/// executor so all guard policies run at full speed with zero OS side effects.
pub trait GuardExecutor {
    fn running_process_names(&self) -> HashSet<String>;
    fn terminate_process_by_name(&mut self, process_name: &str) -> bool;
    fn foreground_window(&self) -> Option<ForegroundWindow>;
    fn minimize_window(&mut self, handle: usize);
}

/// Tracks block-event deduplication cooldowns using injected timestamps (deterministic).
#[derive(Debug, Default)]
pub struct GuardCooldowns {
    last_recorded: HashMap<String, DateTime<Utc>>,
}

impl GuardCooldowns {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    fn allow_and_mark(&mut self, key: String, now: DateTime<Utc>, cooldown_secs: i64) -> bool {
        let allowed = self
            .last_recorded
            .get(&key)
            .map(|prev| (now - *prev).num_seconds() >= cooldown_secs)
            .unwrap_or(true);
        if allowed {
            self.last_recorded.insert(key, now);
        }
        allowed
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TimerTickOutcome {
    pub changed: bool,
    pub should_save: bool,
}

#[must_use]
pub fn is_strict_lock(state: &AppState) -> bool {
    state.lockdown.is_strict_active()
}

#[must_use]
pub fn is_guard_engaged(state: &AppState) -> bool {
    state.lockdown.is_active() || (state.timer.running && state.timer.auto_lock_guard)
}

pub fn finalize_timer(state: &mut AppState, now: DateTime<Utc>, today: &str) {
    let elapsed = state.timer.elapsed_seconds;
    let active_task = state
        .timer
        .active_task_id
        .as_ref()
        .and_then(|id| state.tasks.iter().find(|t| &t.id == id))
        .cloned();

    if elapsed >= 5 {
        let now_iso = now.to_rfc3339();
        state.sessions.insert(
            0,
            WorkSession {
                id: Uuid::new_v4().to_string(),
                task_id: active_task.as_ref().map(|t| t.id.clone()),
                task_title: active_task
                    .as_ref()
                    .map(|t| t.title.clone())
                    .unwrap_or_else(|| "General Focus".into()),
                started_at: state
                    .timer
                    .session_started_at
                    .clone()
                    .unwrap_or_else(|| now_iso.clone()),
                ended_at: now_iso,
                duration_seconds: elapsed,
                mode: state.timer.mode,
            },
        );
        state.sessions.truncate(MAX_SESSIONS);
        let stat = state
            .daily_stats
            .entry(today.to_string())
            .or_insert_with(|| empty_daily_stat(today));
        stat.sessions_count += 1;
    }

    state.timer.running = false;
    state.timer.elapsed_seconds = 0;
    state.timer.session_started_at = None;
    debug_assert_invariants(state);
}

#[must_use]
pub fn get_app_block_reason(app: &GuardedApp, state: &AppState) -> Option<String> {
    if !app.enabled {
        return None;
    }
    if state.lockdown.is_active() {
        return Some("Hard Lockdown active".into());
    }
    if state.timer.running && state.timer.auto_lock_guard && app.block_during_focus {
        return Some("Focus session active".into());
    }
    match app.policy {
        AppBlockPolicy::FocusOnly => None,
        AppBlockPolicy::AlwaysBlock => Some("Always blocked".into()),
        AppBlockPolicy::DailyCapMinutes(limit_mins) => {
            let limit_sec = limit_mins.saturating_mul(60);
            if app.used_seconds_today >= limit_sec {
                Some(format!("Daily {limit_mins}m limit reached"))
            } else {
                None
            }
        }
    }
}

#[must_use]
pub fn get_active_blocked_sites(state: &AppState) -> Vec<(GuardedSite, String)> {
    let mut out = Vec::new();
    for site in &state.guarded_sites {
        if !site.enabled {
            continue;
        }
        if site.always_block {
            out.push((site.clone(), "Site always blocked".into()));
        } else if state.lockdown.is_active() {
            out.push((site.clone(), "Hard Lockdown active".into()));
        } else if state.timer.running && state.timer.auto_lock_guard && site.block_during_focus {
            out.push((site.clone(), "Focus session active".into()));
        }
    }
    out
}

/// Advances the timer and lockdown expiration by 1 second.
pub fn tick_timer(state: &mut AppState, now: DateTime<Utc>, today: &str) -> TimerTickOutcome {
    let mut changed = ensure_today_rollover(state, today);
    let mut should_save = changed;

    if expire_lockdown_if_elapsed(state, now) {
        changed = true;
        should_save = true;
    }

    if state.timer.running {
        state.timer.elapsed_seconds += 1;
        let stat = state
            .daily_stats
            .entry(today.to_string())
            .or_insert_with(|| empty_daily_stat(today));
        stat.worked_seconds += 1;

        if let Some(tid) = state.timer.active_task_id.clone() {
            if let Some(task) = state.tasks.iter_mut().find(|t| t.id == tid) {
                task.total_seconds += 1;
                task.today_seconds += 1;
            }
        }

        changed = true;
        if state.timer.mode == TimerMode::Focus
            && state.timer.elapsed_seconds >= state.timer.target_seconds
        {
            finalize_timer(state, now, today);
            should_save = true;
        } else if state.timer.elapsed_seconds.is_multiple_of(10) {
            should_save = true;
        }
    }

    debug_assert_invariants(state);
    TimerTickOutcome {
        changed,
        should_save,
    }
}

/// Evaluates App Guard and Browser Tab Guard policies for one tick.
///
/// Returns `true` when `state` changed (and therefore should be persisted & pushed to the UI).
pub fn tick_guard<E: GuardExecutor>(
    state: &mut AppState,
    executor: &mut E,
    delta_secs: u64,
    now: DateTime<Utc>,
    today: &str,
    cooldowns: &mut GuardCooldowns,
) -> bool {
    let delta = delta_secs.clamp(1, 5);
    let mut changed = ensure_today_rollover(state, today);

    // 1. Process-level App Guard — skipped completely (0% CPU) when no apps are enabled.
    if state.guarded_apps.iter().any(|a| a.enabled) {
        let running_set = executor.running_process_names();
        let state_snapshot = state.clone();
        let mut new_blocks: Vec<BlockEvent> = Vec::new();

        for app in &mut state.guarded_apps {
            let mut all_procs = vec![app.process_name.clone()];
            if let Some(ref extras) = app.extra_processes {
                all_procs.extend(extras.iter().cloned());
            }
            let matching: Vec<String> = all_procs
                .into_iter()
                .filter(|p| running_set.contains(p))
                .collect();
            let is_running = !matching.is_empty();

            if app.is_running_now != is_running {
                app.is_running_now = is_running;
                changed = true;
            }
            if !is_running || !app.enabled {
                continue;
            }

            // Active-match safety check (never kill Riot launcher during a live match, even if
            // added manually without custom `skip_if_running` metadata).
            let has_custom_skip = app
                .skip_if_running
                .as_ref()
                .is_some_and(|skips| skips.iter().any(|p| running_set.contains(p)));
            let has_builtin_skip = matching.iter().any(|proc_name| {
                builtin_skip_if_running(proc_name)
                    .iter()
                    .any(|p| running_set.contains(*p))
            });
            if has_custom_skip || has_builtin_skip {
                continue;
            }

            let mut reason = get_app_block_reason(app, &state_snapshot);
            if reason.is_none() {
                app.used_seconds_today += delta;
                changed = true;
                reason = get_app_block_reason(app, &state_snapshot);
            }

            if let Some(reason_str) = reason {
                let mut killed_any = false;
                for proc_name in &matching {
                    // Defense-in-depth: never attempt to terminate a protected process.
                    if !is_protected(proc_name) && executor.terminate_process_by_name(proc_name) {
                        killed_any = true;
                    }
                }
                if killed_any {
                    app.is_running_now = false;
                    let key = format!("app:{}", app.process_name);
                    if cooldowns.allow_and_mark(key, now, APP_BLOCK_RECORD_COOLDOWN_SECS) {
                        let ts = now.to_rfc3339();
                        app.last_blocked_at = Some(ts.clone());
                        new_blocks.push(BlockEvent {
                            id: Uuid::new_v4().to_string(),
                            app_name: app.name.clone(),
                            process_name: app.process_name.clone(),
                            reason: reason_str,
                            timestamp: ts,
                            kind: Some(BlockKind::App),
                        });
                        changed = true;
                    }
                }
            }
        }

        if !new_blocks.is_empty() {
            let stat = state
                .daily_stats
                .entry(today.to_string())
                .or_insert_with(|| empty_daily_stat(today));
            stat.blocked_attempts += new_blocks.len() as u64;
            for b in new_blocks {
                state.recent_blocks.insert(0, b);
            }
            state.recent_blocks.truncate(MAX_RECENT_BLOCKS);
        }
    }

    // 2. Zero-admin Browser Tab Guard.
    let active_sites = get_active_blocked_sites(state);
    if !active_sites.is_empty() {
        if let Some(fg) = executor.foreground_window() {
            let sites_only: Vec<GuardedSite> =
                active_sites.iter().map(|(site, _)| site.clone()).collect();
            if let Some(matched) = match_blocked_site(&fg, &sites_only) {
                let reason = active_sites
                    .iter()
                    .find(|(site, _)| site.id == matched.id)
                    .map(|(_, r)| r.clone())
                    .unwrap_or_else(|| "Site blocked".into());
                executor.minimize_window(fg.handle);

                let key = format!("site:{}", matched.id);
                if cooldowns.allow_and_mark(key, now, SITE_BLOCK_RECORD_COOLDOWN_SECS) {
                    let ts = now.to_rfc3339();
                    if let Some(site_mut) =
                        state.guarded_sites.iter_mut().find(|x| x.id == matched.id)
                    {
                        site_mut.last_blocked_at = Some(ts.clone());
                    }
                    let stat = state
                        .daily_stats
                        .entry(today.to_string())
                        .or_insert_with(|| empty_daily_stat(today));
                    stat.blocked_attempts += 1;
                    state.recent_blocks.insert(
                        0,
                        BlockEvent {
                            id: Uuid::new_v4().to_string(),
                            app_name: matched.name.clone(),
                            process_name: matched
                                .domains
                                .first()
                                .cloned()
                                .unwrap_or_else(|| matched.name.clone()),
                            reason: format!("{reason} (Tab Guard)"),
                            timestamp: ts,
                            kind: Some(BlockKind::Site),
                        },
                    );
                    state.recent_blocks.truncate(MAX_RECENT_BLOCKS);
                    changed = true;
                }
            }
        }
    }

    debug_assert_invariants(state);
    changed
}
