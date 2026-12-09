use crate::models::{AppState, BlockEvent, GuardedApp, GuardedSite, WorkSession};
use crate::{store, win32};
use chrono::{DateTime, Utc};
use std::collections::HashMap;
use std::time::Instant;
use uuid::Uuid;

pub fn is_strict_lock(state: &AppState) -> bool {
    state.lockdown.active && state.lockdown.strict_mode
}

pub fn is_guard_engaged(state: &AppState) -> bool {
    state.lockdown.active || (state.timer.running && state.timer.auto_lock_guard)
}

pub fn finalize_timer(state: &mut AppState) {
    let elapsed = state.timer.elapsed_seconds;
    let active_task = state
        .timer
        .active_task_id
        .as_ref()
        .and_then(|id| state.tasks.iter().find(|t| &t.id == id))
        .cloned();

    if elapsed >= 5 {
        let now = store::now_iso();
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
                    .unwrap_or_else(|| now.clone()),
                ended_at: now,
                duration_seconds: elapsed,
                mode: state.timer.mode.clone(),
            },
        );
        if state.sessions.len() > 200 {
            state.sessions.truncate(200);
        }
        let today = store::today_key();
        let stat = state
            .daily_stats
            .entry(today.clone())
            .or_insert_with(|| store::empty_daily_stat(&today));
        stat.sessions_count += 1;
    }

    state.timer.running = false;
    state.timer.elapsed_seconds = 0;
    state.timer.session_started_at = None;
}

fn get_app_block_reason(app: &GuardedApp, state: &AppState) -> Option<String> {
    if !app.enabled {
        return None;
    }
    if state.lockdown.active {
        return Some("Hard Lockdown active".into());
    }
    if state.timer.running && state.timer.auto_lock_guard && app.block_during_focus {
        return Some("Focus session active".into());
    }
    if let Some(limit_mins) = app.daily_limit_minutes {
        let limit_sec = limit_mins * 60;
        if limit_sec == 0 {
            return Some("Always blocked".into());
        }
        if app.used_seconds_today >= limit_sec {
            return Some(format!("Daily {limit_mins}m limit reached"));
        }
    }
    None
}

fn get_active_blocked_sites(state: &AppState) -> Vec<(GuardedSite, String)> {
    let mut out = Vec::new();
    for site in &state.guarded_sites {
        if !site.enabled {
            continue;
        }
        if site.always_block {
            out.push((site.clone(), "Site always blocked".into()));
        } else if state.lockdown.active {
            out.push((site.clone(), "Hard Lockdown active".into()));
        } else if state.timer.running && state.timer.auto_lock_guard && site.block_during_focus {
            out.push((site.clone(), "Focus session active".into()));
        }
    }
    out
}

/// Runs once per second; returns `true` when state changed.
pub fn tick_timer(s: &mut AppState) -> bool {
    let mut changed = store::ensure_today_rollover(s);

    if s.lockdown.active {
        if let Some(ref ends) = s.lockdown.ends_at {
            if let Ok(dt) = DateTime::parse_from_rfc3339(ends) {
                if dt.with_timezone(&Utc) <= Utc::now() {
                    s.lockdown.active = false;
                    s.lockdown.ends_at = None;
                    changed = true;
                    store::save_state(s);
                }
            }
        }
    }

    if s.timer.running {
        s.timer.elapsed_seconds += 1;
        let today = store::today_key();
        let stat = s
            .daily_stats
            .entry(today.clone())
            .or_insert_with(|| store::empty_daily_stat(&today));
        stat.worked_seconds += 1;

        if let Some(ref tid) = s.timer.active_task_id.clone() {
            if let Some(task) = s.tasks.iter_mut().find(|t| &t.id == tid) {
                task.total_seconds += 1;
            }
        }

        changed = true;
        if s.timer.mode == "focus" && s.timer.elapsed_seconds >= s.timer.target_seconds {
            finalize_timer(s);
            store::save_state(s);
        } else if s.timer.elapsed_seconds % 10 == 0 {
            store::save_state(s);
        }
    }

    changed
}

/// Runs every ~2s for App Guard + Browser Tab Guard; returns `true` when state changed.
pub fn tick_guard(
    s: &mut AppState,
    last_guard_instant: &mut Instant,
    last_block_record: &mut HashMap<String, Instant>,
) -> bool {
    let now_inst = Instant::now();
    let delta = now_inst
        .duration_since(*last_guard_instant)
        .as_secs()
        .clamp(1, 5);
    *last_guard_instant = now_inst;

    let mut changed = false;

    // 1. Native Win32 App Guard — 0% CPU when no apps are enabled
    if s.guarded_apps.iter().any(|a| a.enabled) {
        let running_set = win32::get_running_process_names();
        let state_snapshot = s.clone();

        let mut new_blocks: Vec<BlockEvent> = Vec::new();
        for app in &mut s.guarded_apps {
            let mut all_procs = vec![app.process_name.clone()];
            if let Some(ref extras) = app.extra_processes {
                all_procs.extend(extras.clone());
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

            // Active-match safety check (never kill Riot launcher during a live match)
            if let Some(ref skips) = app.skip_if_running {
                if skips.iter().any(|p| running_set.contains(p)) {
                    continue;
                }
            }

            let mut reason = get_app_block_reason(app, &state_snapshot);
            if reason.is_none() {
                app.used_seconds_today += delta;
                changed = true;
                reason = get_app_block_reason(app, &state_snapshot);
            }

            if let Some(reason_str) = reason {
                let mut killed_any = false;
                for p in &matching {
                    if win32::terminate_process_by_name(p) {
                        killed_any = true;
                    }
                }
                if killed_any {
                    app.is_running_now = false;
                    let key = format!("app:{}", app.process_name);
                    let allow_record = last_block_record
                        .get(&key)
                        .map(|t| now_inst.duration_since(*t).as_secs() >= 8)
                        .unwrap_or(true);
                    if allow_record {
                        last_block_record.insert(key, now_inst);
                        let ts = store::now_iso();
                        app.last_blocked_at = Some(ts.clone());
                        new_blocks.push(BlockEvent {
                            id: Uuid::new_v4().to_string(),
                            app_name: app.name.clone(),
                            process_name: app.process_name.clone(),
                            reason: reason_str,
                            timestamp: ts,
                            kind: Some("app".into()),
                        });
                        changed = true;
                    }
                }
            }
        }

        if !new_blocks.is_empty() {
            let today = store::today_key();
            let stat = s
                .daily_stats
                .entry(today.clone())
                .or_insert_with(|| store::empty_daily_stat(&today));
            stat.blocked_attempts += new_blocks.len() as u64;
            for b in new_blocks {
                s.recent_blocks.insert(0, b);
            }
            s.recent_blocks.truncate(30);
        }
    }

    // 2. Native Win32 Browser Tab Guard (<0.2ms, zero admin)
    let active_sites = get_active_blocked_sites(s);
    if !active_sites.is_empty() {
        if let Some(fg) = win32::get_foreground_window_info() {
            let sites_only: Vec<GuardedSite> =
                active_sites.iter().map(|(site, _)| site.clone()).collect();
            if let Some(matched) = win32::match_blocked_site(&fg, &sites_only) {
                let reason = active_sites
                    .iter()
                    .find(|(site, _)| site.id == matched.id)
                    .map(|(_, r)| r.clone())
                    .unwrap_or_else(|| "Site blocked".into());
                win32::minimize_hwnd(fg.hwnd);

                let key = format!("site:{}", matched.id);
                let allow_record = last_block_record
                    .get(&key)
                    .map(|t| now_inst.duration_since(*t).as_secs() >= 6)
                    .unwrap_or(true);
                if allow_record {
                    last_block_record.insert(key, now_inst);
                    let ts = store::now_iso();
                    if let Some(site_mut) = s.guarded_sites.iter_mut().find(|x| x.id == matched.id) {
                        site_mut.last_blocked_at = Some(ts.clone());
                    }
                    let today = store::today_key();
                    let stat = s
                        .daily_stats
                        .entry(today.clone())
                        .or_insert_with(|| store::empty_daily_stat(&today));
                    stat.blocked_attempts += 1;
                    s.recent_blocks.insert(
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
                            kind: Some("site".into()),
                        },
                    );
                    s.recent_blocks.truncate(30);
                    changed = true;
                }
            }
        }
    }

    if changed {
        store::save_state(s);
    }
    changed
}
