use crate::domain::models::{
    AppState, MAX_DAILY_GOAL_MINUTES, MAX_LOCKDOWN_MINUTES, MAX_OPACITY, MAX_RECENT_BLOCKS,
    MAX_SESSIONS, MIN_DAILY_GOAL_MINUTES, MIN_LOCKDOWN_MINUTES, MIN_OPACITY,
};
use crate::domain::validation::is_protected;
use std::collections::HashSet;

/// Checks all domain and safety invariants on `AppState`.
///
/// Called in debug/test builds after every state transition and on every step of the
/// deterministic simulation test suite.
pub fn check_invariants(state: &AppState) -> Result<(), String> {
    if !state.settings.opacity.is_finite()
        || state.settings.opacity < MIN_OPACITY
        || state.settings.opacity > MAX_OPACITY
    {
        return Err(format!(
            "opacity {} outside [{MIN_OPACITY}, {MAX_OPACITY}]",
            state.settings.opacity
        ));
    }

    if state.settings.daily_goal_minutes < MIN_DAILY_GOAL_MINUTES
        || state.settings.daily_goal_minutes > MAX_DAILY_GOAL_MINUTES
    {
        return Err(format!(
            "daily_goal_minutes {} outside [{MIN_DAILY_GOAL_MINUTES}, {MAX_DAILY_GOAL_MINUTES}]",
            state.settings.daily_goal_minutes
        ));
    }

    if state.lockdown.duration_minutes < MIN_LOCKDOWN_MINUTES
        || state.lockdown.duration_minutes > MAX_LOCKDOWN_MINUTES
    {
        return Err(format!(
            "lockdown.duration_minutes {} outside [{MIN_LOCKDOWN_MINUTES}, {MAX_LOCKDOWN_MINUTES}]",
            state.lockdown.duration_minutes
        ));
    }

    if state.sessions.len() > MAX_SESSIONS {
        return Err(format!(
            "sessions length {} exceeds cap {MAX_SESSIONS}",
            state.sessions.len()
        ));
    }

    if state.recent_blocks.len() > MAX_RECENT_BLOCKS {
        return Err(format!(
            "recent_blocks length {} exceeds cap {MAX_RECENT_BLOCKS}",
            state.recent_blocks.len()
        ));
    }

    if !state.daily_stats.contains_key(&state.last_active_date) {
        return Err(format!(
            "daily_stats missing entry for last_active_date '{}'",
            state.last_active_date
        ));
    }

    if let Some(ref active_id) = state.timer.active_task_id {
        if !state.tasks.iter().any(|t| &t.id == active_id) {
            return Err(format!(
                "timer.active_task_id '{active_id}' references a non-existent task"
            ));
        }
    }

    let mut seen_procs = HashSet::new();
    for app in &state.guarded_apps {
        if is_protected(&app.process_name) {
            return Err(format!(
                "guarded app '{}' targets protected process '{}'",
                app.name, app.process_name
            ));
        }
        if !seen_procs.insert(app.process_name.clone()) {
            return Err(format!("duplicate guarded process '{}'", app.process_name));
        }
        if let Some(ref extras) = app.extra_processes {
            for extra in extras {
                if is_protected(extra) {
                    return Err(format!(
                        "guarded app '{}' includes protected extra process '{extra}'",
                        app.name
                    ));
                }
            }
        }
    }

    Ok(())
}

/// Asserts domain invariants in debug/test builds without runtime overhead in release builds.
#[inline]
pub fn debug_assert_invariants(state: &AppState) {
    if cfg!(any(debug_assertions, test)) {
        if let Err(err) = check_invariants(state) {
            panic!("Focused domain invariant violated: {err}");
        }
    }
}
