use crate::domain::guard::{finalize_timer, is_strict_lock};
use crate::domain::invariants::debug_assert_invariants;
use crate::domain::ipc::{
    AddGuardedAppArgs, AddGuardedSiteArgs, AddTaskArgs, ApplySyncedStateArgs, DispatchResult,
    IdArg, IpcCommand, QuitAppArgs, ReorderDirection, ReorderTaskArgs, ReorderTasksListArgs,
    SettingsPatch, SideEffect, StartLockdownArgs, StartTimerArgs, StopLockdownArgs,
    TimerConfigPatch, UpdateGuardedAppArgs, UpdateGuardedSiteArgs, UpdateTaskArgs,
};
use crate::domain::models::{
    AppBlockPolicy, AppState, GuardedApp, GuardedSite, TaskItem, MAX_DAILY_GOAL_MINUTES,
    MAX_LOCKDOWN_MINUTES, MAX_OPACITY, MAX_SESSIONS, MIN_DAILY_GOAL_MINUTES, MIN_LOCKDOWN_MINUTES,
    MIN_OPACITY,
};
use crate::domain::state::{empty_daily_stat, ensure_today_rollover, sanitize_guarded_apps};
use crate::domain::validation::{validate_domain, validate_process_name};
use chrono::{DateTime, Duration, Utc};
use serde_json::{json, Value};
use std::collections::HashMap;
use uuid::Uuid;

/// Pure domain state transition for all synchronous state-mutating IPC commands.
///
/// Commands that require OS queries or async worker threads (`WindowDrag`, `GuardRunningApps`,
/// `SitesSyncHosts`, `SyncGetConfig`, `SyncSetConfig`) are handled directly by the shell before
/// calling `dispatch_domain_command`.
pub fn dispatch_domain_command(
    state: &mut AppState,
    command: IpcCommand,
    now: DateTime<Utc>,
    today: &str,
) -> DispatchResult {
    let result = match command {
        IpcCommand::StateGet => handle_state_get(state, today),

        IpcCommand::Project(edit) => handle_project(state, edit),
        IpcCommand::TasksAdd(args) => handle_tasks_add(state, args, now),
        IpcCommand::TasksUpdate(args) => handle_tasks_update(state, args, now, today),
        IpcCommand::TasksDelete(args) => handle_tasks_delete(state, args, now, today),
        IpcCommand::TasksReorder(args) => handle_tasks_reorder(state, args),
        IpcCommand::TasksReorderList(args) => handle_tasks_reorder_list(state, args),

        IpcCommand::TimerStart(args) => handle_timer_start(state, args, now, today),
        IpcCommand::TimerPause => {
            state.timer.running = false;
            DispatchResult::state_response(state, vec![SideEffect::SaveState, SideEffect::SyncTray])
        }
        IpcCommand::TimerStopAndLog => {
            finalize_timer(state, now, today);
            DispatchResult::state_response(state, vec![SideEffect::SaveState, SideEffect::SyncTray])
        }
        IpcCommand::TimerReset => {
            state.timer.running = false;
            state.timer.elapsed_seconds = 0;
            state.timer.session_started_at = None;
            DispatchResult::state_response(state, vec![SideEffect::SaveState, SideEffect::SyncTray])
        }
        IpcCommand::TimerConfig(patch) => handle_timer_config(state, patch, now, today),

        IpcCommand::GuardAdd(args) => handle_guard_add(state, args),
        IpcCommand::GuardUpdate(args) => handle_guard_update(state, args),
        IpcCommand::GuardDelete(args) => handle_guard_delete(state, args),

        IpcCommand::SitesAdd(args) => handle_sites_add(state, args),
        IpcCommand::SitesUpdate(args) => handle_sites_update(state, args),
        IpcCommand::SitesDelete(args) => handle_sites_delete(state, args),

        IpcCommand::GuardStartLockdown(args) => handle_start_lockdown(state, args, now),
        IpcCommand::GuardStopLockdown(args) => handle_stop_lockdown(state, args),

        IpcCommand::SettingsUpdate(patch) => handle_settings_update(state, patch),
        IpcCommand::WindowSetViewMode(args) => {
            let mut effects = Vec::new();
            if state.settings.view_mode != args.mode {
                state.settings.view_mode = args.mode;
                effects.push(SideEffect::ApplyViewMode(args.mode));
                effects.push(SideEffect::SaveState);
            }
            DispatchResult::state_response(state, effects)
        }
        IpcCommand::WindowSetMiniExpanded(args) => {
            DispatchResult::effect_only(SideEffect::SetMiniExpanded(args.expanded))
        }
        IpcCommand::WindowHideToTray => DispatchResult::effect_only(SideEffect::HideToTray),
        IpcCommand::AppOpenDataFolder => DispatchResult::effect_only(SideEffect::OpenDataFolder),

        IpcCommand::StateApplySync(args) => handle_apply_sync(state, *args, now, today),
        IpcCommand::AppQuit(args) => handle_app_quit(state, args),

        // Shell-only commands (should be intercepted before domain dispatch).
        IpcCommand::WindowDrag
        | IpcCommand::WindowGetMiniPlacement
        | IpcCommand::GuardRunningApps
        | IpcCommand::SitesSyncHosts(_)
        | IpcCommand::InstallUpdate(_)
        | IpcCommand::WindowMaximize(_)
        | IpcCommand::AgentApi(_)
        | IpcCommand::AgentEditing(_)
        | IpcCommand::SyncGetConfig
        | IpcCommand::SyncSetConfig(_) => DispatchResult::noop(),
    };

    debug_assert_invariants(state);
    result
}

fn handle_state_get(state: &mut AppState, today: &str) -> DispatchResult {
    let rolled = ensure_today_rollover(state, today);
    DispatchResult {
        response: serde_json::to_value(&*state).unwrap_or(Value::Null),
        push_state: false,
        effects: if rolled {
            vec![SideEffect::SaveState]
        } else {
            Vec::new()
        },
    }
}

fn project_name(state: &AppState, name: &str, except: Option<&str>) -> Option<String> {
    let name: String = name.trim().chars().take(64).collect();
    let duplicate = state
        .projects
        .iter()
        .any(|p| Some(p.id.as_str()) != except && p.name.to_lowercase() == name.to_lowercase());
    (!name.is_empty() && !duplicate).then_some(name)
}

/// Create a project without switching the open checklist.
pub fn create_project(state: &mut AppState, name: &str) -> Option<String> {
    let name = project_name(state, name, None)?;
    let id = Uuid::new_v4().to_string();
    state.projects.push(crate::domain::models::Project {
        id: id.clone(),
        name,
        lists: vec![],
    });
    Some(id)
}

/// Rename in place without altering selection, task membership or the timer.
pub fn rename_project(state: &mut AppState, id: &str, name: &str) -> bool {
    let Some(name) = project_name(state, name, Some(id)) else {
        return false;
    };
    let Some(project) = state
        .projects
        .iter_mut()
        .find(|p| !p.id.is_empty() && p.id == id)
    else {
        return false;
    };
    project.name = name;
    true
}

fn handle_project(state: &mut AppState, edit: crate::domain::ipc::ProjectEdit) -> DispatchResult {
    use crate::domain::ipc::ProjectEdit;
    let previous = state.selected_project_id.clone();
    match edit {
        ProjectEdit::Create { name } => {
            if let Some(id) = create_project(state, &name) {
                state.selected_project_id = id;
            }
        }
        ProjectEdit::Rename { id, name } => {
            rename_project(state, &id, &name);
        }
        ProjectEdit::Delete { id } => {
            if !id.is_empty() && state.projects.iter().any(|p| p.id == id) {
                state.projects.retain(|p| p.id != id);
                // The empty project ID is Inbox. Keep the task IDs, tags and timer history.
                for task in state.tasks.iter_mut().filter(|t| t.project_id == id) {
                    task.project_id.clear();
                }
                if state.selected_project_id == id {
                    state.selected_project_id.clear();
                }
            }
        }
        ProjectEdit::Select { id } => {
            if state.projects.iter().any(|p| p.id == id) {
                state.selected_project_id = id;
            }
        }
        ProjectEdit::AddList { name } => {
            let name: String = name.trim().chars().take(24).collect();
            if let Some(project) = state
                .projects
                .iter_mut()
                .find(|p| p.id == state.selected_project_id)
            {
                if !name.is_empty() && !project.lists.contains(&name) {
                    project.lists.push(name);
                }
            }
        }
        ProjectEdit::Place { task, tag, before } => {
            return place_card(state, task, tag, before);
        }
        ProjectEdit::Move { task, project } => {
            if state.projects.iter().any(|p| p.id == project) {
                if let Some(t) = state
                    .tasks
                    .iter_mut()
                    .find(|t| t.id == task && t.project_id != project)
                {
                    t.project_id = project;
                    t.tag.clear();
                }
            }
        }
    }
    let moved = state.timer.active_task_id.as_ref().is_some_and(|id| {
        state
            .tasks
            .iter()
            .any(|t| &t.id == id && t.project_id != state.selected_project_id)
    });
    if (previous != state.selected_project_id || moved)
        && !state.timer.running
        && state.timer.elapsed_seconds == 0
        && state.timer.session_started_at.is_none()
    {
        select_next_task(state);
    }
    DispatchResult::state_response(state, vec![SideEffect::SaveState, SideEffect::SyncTray])
}

fn handle_tasks_add(state: &mut AppState, args: AddTaskArgs, now: DateTime<Utc>) -> DispatchResult {
    let mut effects = Vec::new();
    if let Some(id) = add_project_task(state, state.selected_project_id.clone(), args, now) {
        if state.timer.active_task_id.is_none() && state.timer.session_started_at.is_none() {
            state.timer.active_task_id = Some(id);
        }
        effects.push(SideEffect::SaveState);
    }
    DispatchResult::state_response(state, effects)
}

/// Add a card without changing the visible project or active timer.
pub fn add_project_task(
    state: &mut AppState,
    project_id: String,
    args: AddTaskArgs,
    now: DateTime<Utc>,
) -> Option<String> {
    if !state.projects.iter().any(|p| p.id == project_id) {
        return None;
    }
    let title = args.title.trim().to_string();

    if !title.is_empty() {
        let tag: String = args.tag.trim().chars().take(24).collect();
        let notes: String = args.notes.trim().chars().take(4000).collect();
        let min_order = state.tasks.iter().map(|t| t.order).min().unwrap_or(0);
        let new_id = Uuid::new_v4().to_string();

        state.tasks.insert(
            0,
            TaskItem {
                project_id,
                id: new_id.clone(),
                title,
                tag,
                notes,
                completed: false,
                completed_at: None,
                pinned: args.pinned,
                daily: args.daily,
                repeat_days: 0,
                total_seconds: 0,
                today_seconds: 0,
                created_at: now.to_rfc3339(),
                order: min_order - 1,
            },
        );

        Some(new_id)
    } else {
        None
    }
}

fn handle_tasks_update(
    state: &mut AppState,
    args: UpdateTaskArgs,
    now: DateTime<Utc>,
    today: &str,
) -> DispatchResult {
    let mut delta_done: i64 = 0;

    if let Some(task) = state.tasks.iter_mut().find(|t| t.id == args.id) {
        if let Some(title) = args.patch.title {
            let trimmed = title.trim();
            if !trimmed.is_empty() {
                task.title = trimmed.to_string();
            }
        }
        if let Some(tag) = args.patch.tag {
            task.tag = tag.trim().chars().take(24).collect();
        }
        if let Some(notes) = args.patch.notes {
            task.notes = notes.chars().take(4000).collect();
        }
        if let Some(pinned) = args.patch.pinned {
            task.pinned = pinned;
        }
        if let Some(daily) = args.patch.daily {
            task.daily = daily;
            task.repeat_days = 0;
        }
        if let Some(days) = args.patch.repeat_days {
            let days = days & 0x7f;
            task.daily = days == 0x7f;
            task.repeat_days = if task.daily { 0 } else { days };
        }
        if let Some(completed) = args.patch.completed {
            if completed != task.completed {
                task.completed = completed;
                task.completed_at = if completed {
                    delta_done = 1;
                    Some(now.to_rfc3339())
                } else {
                    delta_done = -1;
                    None
                };
            }
        }
    }

    let completed_active = delta_done == 1 && state.timer.active_task_id.as_ref() == Some(&args.id);
    if completed_active {
        finalize_timer(state, now, today);
        select_next_task(state);
    }

    if delta_done != 0 {
        let stat = state
            .daily_stats
            .entry(today.to_string())
            .or_insert_with(|| empty_daily_stat(today));
        stat.tasks_completed = (stat.tasks_completed as i64 + delta_done).max(0) as u64;
    }

    task_change_response(state, completed_active)
}

fn select_next_task(state: &mut AppState) {
    state.timer.active_task_id = state
        .tasks
        .iter()
        .filter(|task| !task.completed && task.project_id == state.selected_project_id)
        .min_by_key(|task| (!task.pinned, task.order))
        .map(|task| task.id.clone());
}

fn task_change_response(state: &AppState, changed_active: bool) -> DispatchResult {
    let mut effects = vec![SideEffect::SaveState];
    if changed_active {
        effects.push(SideEffect::SyncTray);
    }
    DispatchResult::state_response(state, effects)
}

fn handle_tasks_delete(
    state: &mut AppState,
    args: IdArg,
    now: DateTime<Utc>,
    today: &str,
) -> DispatchResult {
    let deleting_active = state.timer.active_task_id.as_ref() == Some(&args.id);
    if deleting_active {
        finalize_timer(state, now, today);
    }
    state.tasks.retain(|t| t.id != args.id);
    if deleting_active {
        select_next_task(state);
    }
    task_change_response(state, deleting_active)
}

fn handle_tasks_reorder(state: &mut AppState, args: ReorderTaskArgs) -> DispatchResult {
    let mut effects = Vec::new();
    state.tasks.sort_by_key(|t| t.order);

    if let Some(idx) = state.tasks.iter().position(|t| t.id == args.id) {
        let project = &state.tasks[idx].project_id;
        let swap_idx = match args.direction {
            ReorderDirection::Up => (0..idx)
                .rev()
                .find(|&j| &state.tasks[j].project_id == project),
            ReorderDirection::Down => {
                (idx + 1..state.tasks.len()).find(|&j| &state.tasks[j].project_id == project)
            }
        };

        if let Some(j) = swap_idx {
            state.tasks.swap(idx, j);
            for (i, t) in state.tasks.iter_mut().enumerate() {
                t.order = i as i64;
            }
            effects.push(SideEffect::SaveState);
        }
    }

    DispatchResult::state_response(state, effects)
}

/// Retag and reorder as one save, preserving other projects and priority groups.
fn place_card(
    state: &mut AppState,
    task: String,
    tag: String,
    before: Option<String>,
) -> DispatchResult {
    let Some(source) = state
        .tasks
        .iter()
        .find(|t| t.id == task && t.project_id == state.selected_project_id)
    else {
        return DispatchResult::state_response(state, vec![]);
    };
    let tag: String = tag.trim().chars().take(24).collect();
    let mut peers: Vec<_> = state
        .tasks
        .iter()
        .filter(|t| {
            t.project_id == source.project_id
                && t.tag == tag
                && t.completed == source.completed
                && t.pinned == source.pinned
                && t.id != task
        })
        .collect();
    peers.sort_by_key(|t| t.order);
    let mut ordered_ids: Vec<_> = peers.into_iter().map(|t| t.id.clone()).collect();
    let index = ordered_ids
        .iter()
        .position(|id| Some(id) == before.as_ref())
        .unwrap_or(ordered_ids.len());
    // Keep a list inferred from a tag available after its last card moves out.
    if source.tag != tag
        && !source.tag.is_empty()
        && !state
            .tasks
            .iter()
            .any(|t| t.id != task && t.project_id == source.project_id && t.tag == source.tag)
    {
        if let Some(project) = state
            .projects
            .iter_mut()
            .find(|p| p.id == source.project_id)
        {
            if !project.lists.contains(&source.tag) {
                project.lists.push(source.tag.clone());
            }
        }
    }
    if let Some(card) = state.tasks.iter_mut().find(|t| t.id == task) {
        card.tag = tag;
    }
    ordered_ids.insert(index, task);
    handle_tasks_reorder_list(state, ReorderTasksListArgs { ordered_ids })
}

fn handle_tasks_reorder_list(state: &mut AppState, args: ReorderTasksListArgs) -> DispatchResult {
    let mut pos_map: HashMap<String, i64> = HashMap::new();
    for (i, id) in args.ordered_ids.iter().enumerate() {
        pos_map.entry(id.clone()).or_insert(i as i64);
    }

    // Keep tasks outside the filtered view in their original slots.
    state.tasks.sort_by_key(|t| t.order);
    let mut slots = Vec::new();
    let mut visible = Vec::new();
    for (index, t) in state.tasks.iter().enumerate() {
        if t.project_id == state.selected_project_id && pos_map.contains_key(&t.id) {
            slots.push(index);
            visible.push(t.clone());
        }
    }
    visible.sort_by_key(|t| pos_map[&t.id]);
    for (index, task) in slots.into_iter().zip(visible) {
        state.tasks[index] = task;
    }
    for (i, t) in state.tasks.iter_mut().enumerate() {
        t.order = i as i64;
    }

    DispatchResult::state_response(state, vec![SideEffect::SaveState])
}

/// Split a running or paused session before changing its owner. Ticks already
/// credit the task and daily totals, so only the session log needs closing.
fn switch_task(state: &mut AppState, next: Option<String>, now: DateTime<Utc>, today: &str) {
    if state.timer.active_task_id == next {
        return;
    }
    let running = state.timer.running;
    finalize_timer(state, now, today);
    state.timer.active_task_id = next;
    if running {
        state.timer.running = true;
        state.timer.session_started_at = Some(now.to_rfc3339());
    }
}

fn handle_timer_start(
    state: &mut AppState,
    args: StartTimerArgs,
    now: DateTime<Utc>,
    today: &str,
) -> DispatchResult {
    if let Some(next) = args.task_id {
        if next
            .as_ref()
            .is_some_and(|id| !state.tasks.iter().any(|t| &t.id == id && !t.completed))
        {
            return DispatchResult::state_response(state, vec![]);
        }
        switch_task(state, next, now, today);
    }
    if let Some(mode) = args.mode {
        state.timer.mode = mode;
    }
    if let Some(mins) = args.target_minutes {
        if mins > 0 {
            state.timer.target_seconds = mins.saturating_mul(60);
        }
    }
    if state.timer.session_started_at.is_none() {
        state.timer.session_started_at = Some(now.to_rfc3339());
    }
    state.timer.running = true;

    DispatchResult::state_response(
        state,
        vec![
            SideEffect::SaveState,
            SideEffect::SyncTray,
            SideEffect::TriggerGuardTick,
        ],
    )
}

fn handle_timer_config(
    state: &mut AppState,
    patch: TimerConfigPatch,
    now: DateTime<Utc>,
    today: &str,
) -> DispatchResult {
    if let Some(next) = patch.active_task_id {
        if next
            .as_ref()
            .is_none_or(|id| state.tasks.iter().any(|t| &t.id == id && !t.completed))
        {
            switch_task(state, next, now, today);
        }
    }
    if let Some(mode) = patch.mode {
        state.timer.mode = mode;
    }
    if let Some(target) = patch.target_seconds {
        if target >= 60 {
            state.timer.target_seconds = target;
        }
    }
    if let Some(auto) = patch.auto_lock_guard {
        if auto || !is_strict_lock(state) {
            state.timer.auto_lock_guard = auto;
        }
    }

    DispatchResult::state_response(state, vec![SideEffect::SaveState])
}

fn handle_guard_add(state: &mut AppState, args: AddGuardedAppArgs) -> DispatchResult {
    let pname = match validate_process_name(&args.process_name) {
        Ok(name) => name,
        Err(err) => return DispatchResult::err_state(state, err),
    };

    if state.guarded_apps.iter().any(|a| a.process_name == pname) {
        return DispatchResult::err_state(
            state,
            format!("{pname} is already in your App Guard list."),
        );
    }

    let trimmed_name = args.name.trim();
    let name = if trimmed_name.is_empty() {
        pname.trim_end_matches(".exe").to_string()
    } else {
        trimmed_name.to_string()
    };

    let extra = args.extra_processes.map(|list| {
        list.into_iter()
            .filter_map(|p| validate_process_name(&p).ok())
            .collect::<Vec<_>>()
    });
    let skips = args
        .skip_if_running
        .map(|list| list.into_iter().map(|p| p.to_lowercase()).collect());

    state.guarded_apps.insert(
        0,
        GuardedApp {
            id: Uuid::new_v4().to_string(),
            name,
            process_name: pname,
            extra_processes: extra,
            skip_if_running: skips,
            safe_note: args.safe_note,
            policy: AppBlockPolicy::from_daily_limit_minutes(args.daily_limit_minutes),
            used_seconds_today: 0,
            enabled: true,
            block_during_focus: args.block_during_focus.unwrap_or(true),
            is_running_now: false,
            last_blocked_at: None,
        },
    );

    DispatchResult::ok_state(
        state,
        vec![SideEffect::SaveState, SideEffect::TriggerGuardTick],
    )
}

fn handle_guard_update(state: &mut AppState, args: UpdateGuardedAppArgs) -> DispatchResult {
    let strict = is_strict_lock(state);
    let Some(app) = state.guarded_apps.iter_mut().find(|a| a.id == args.id) else {
        return DispatchResult::err_state(state, "App rule not found.");
    };

    let next_policy = args
        .patch
        .daily_limit_minutes
        .map(AppBlockPolicy::from_daily_limit_minutes);
    let weakening = args.patch.enabled == Some(false)
        || args.patch.block_during_focus == Some(false)
        || next_policy.is_some_and(|next| app.policy.is_weakened_by(next));

    if strict && weakening {
        return DispatchResult::err_state(
            state,
            "Strict Lockdown is active — cannot weaken or disable app rules until it ends.",
        );
    }

    if let Some(name) = args.patch.name {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            app.name = trimmed.to_string();
        }
    }
    if let Some(enabled) = args.patch.enabled {
        app.enabled = enabled;
    }
    if let Some(bf) = args.patch.block_during_focus {
        app.block_during_focus = bf;
    }
    if let Some(policy) = next_policy {
        app.policy = policy;
    }

    DispatchResult::ok_state(
        state,
        vec![SideEffect::SaveState, SideEffect::TriggerGuardTick],
    )
}

fn handle_guard_delete(state: &mut AppState, args: IdArg) -> DispatchResult {
    if is_strict_lock(state) {
        return DispatchResult::err_state(
            state,
            "Strict Lockdown is active — cannot remove guarded apps until it ends.",
        );
    }

    state.guarded_apps.retain(|a| a.id != args.id);
    DispatchResult::ok_state(state, vec![SideEffect::SaveState])
}

fn handle_sites_add(state: &mut AppState, args: AddGuardedSiteArgs) -> DispatchResult {
    let (domain, variants) = match validate_domain(&args.domain) {
        Ok(valid) => valid,
        Err(err) => return DispatchResult::err_state(state, err),
    };

    if state
        .guarded_sites
        .iter()
        .any(|s| s.domains.contains(&domain))
    {
        return DispatchResult::err_state(
            state,
            format!("{domain} is already in your Website Guard list."),
        );
    }

    let base = domain.split('.').next().unwrap_or(&domain);
    let mut ch = base.chars();
    let default_name = match ch.next() {
        Some(first) => first.to_uppercase().collect::<String>() + ch.as_str(),
        None => domain.clone(),
    };
    let trimmed = args.name.trim();
    let name = if trimmed.is_empty() {
        default_name
    } else {
        trimmed.to_string()
    };

    state.guarded_sites.insert(
        0,
        GuardedSite {
            id: Uuid::new_v4().to_string(),
            name,
            domains: variants,
            title_keywords: vec![base.to_string(), domain],
            enabled: true,
            block_during_focus: true,
            always_block: args.always_block,
            last_blocked_at: None,
        },
    );

    DispatchResult::ok_state(state, vec![SideEffect::SaveState])
}

fn handle_sites_update(state: &mut AppState, args: UpdateGuardedSiteArgs) -> DispatchResult {
    let strict = is_strict_lock(state);
    let Some(site) = state.guarded_sites.iter_mut().find(|x| x.id == args.id) else {
        return DispatchResult::err_state(state, "Website rule not found.");
    };

    let weakening = args.patch.enabled == Some(false)
        || args.patch.block_during_focus == Some(false)
        || args.patch.always_block == Some(false);

    if strict && weakening {
        return DispatchResult::err_state(
            state,
            "Strict Lockdown is active — cannot disable website blocks until it ends.",
        );
    }

    if let Some(enabled) = args.patch.enabled {
        site.enabled = enabled;
    }
    if let Some(bf) = args.patch.block_during_focus {
        site.block_during_focus = bf;
    }
    if let Some(ab) = args.patch.always_block {
        site.always_block = ab;
    }

    DispatchResult::ok_state(state, vec![SideEffect::SaveState])
}

fn handle_sites_delete(state: &mut AppState, args: IdArg) -> DispatchResult {
    if is_strict_lock(state) {
        return DispatchResult::err_state(
            state,
            "Strict Lockdown is active — cannot remove blocked sites until it ends.",
        );
    }

    state.guarded_sites.retain(|x| x.id != args.id);
    DispatchResult::ok_state(state, vec![SideEffect::SaveState])
}

fn handle_start_lockdown(
    state: &mut AppState,
    args: StartLockdownArgs,
    now: DateTime<Utc>,
) -> DispatchResult {
    // A duplicate or stale start request must not shorten or downgrade a strict session.
    if is_strict_lock(state) {
        return DispatchResult::state_response(state, Vec::new());
    }
    let mins = args
        .duration_minutes
        .clamp(MIN_LOCKDOWN_MINUTES, MAX_LOCKDOWN_MINUTES);

    if !state.guarded_apps.iter().any(|a| a.enabled)
        && !state.guarded_sites.iter().any(|s| s.enabled)
    {
        for app in &mut state.guarded_apps {
            app.enabled = true;
        }
    }

    let ends_at = (now + Duration::minutes(mins as i64)).to_rfc3339();
    state.lockdown.activate(ends_at, mins, args.strict_mode);

    DispatchResult::state_response(
        state,
        vec![
            SideEffect::SaveState,
            SideEffect::SyncTray,
            SideEffect::TriggerGuardTick,
        ],
    )
}

fn handle_stop_lockdown(state: &mut AppState, args: StopLockdownArgs) -> DispatchResult {
    if is_strict_lock(state) && !args.emergency_override {
        return DispatchResult::err_state(
            state,
            "Strict Mode is on. Use Emergency Override to unlock early.",
        );
    }

    state.lockdown.deactivate();
    DispatchResult::ok_state(state, vec![SideEffect::SaveState, SideEffect::SyncTray])
}

fn handle_settings_update(state: &mut AppState, patch: SettingsPatch) -> DispatchResult {
    let mut effects = vec![SideEffect::SaveState];

    if let Some(top) = patch.always_on_top {
        state.settings.always_on_top = top;
        effects.push(SideEffect::SetAlwaysOnTop(top));
    }
    if let Some(op) = patch.opacity {
        if op.is_finite() {
            let clamped = op.clamp(MIN_OPACITY, MAX_OPACITY);
            state.settings.opacity = clamped;
            effects.push(SideEffect::SetOpacity(clamped));
        }
    }
    if let Some(goal) = patch.daily_goal_minutes {
        state.settings.daily_goal_minutes =
            goal.clamp(MIN_DAILY_GOAL_MINUTES, MAX_DAILY_GOAL_MINUTES);
    }
    if let Some(startup) = patch.launch_on_startup {
        state.settings.launch_on_startup = startup;
        effects.push(SideEffect::SetRunOnStartup(startup));
    }

    DispatchResult::state_response(state, effects)
}

fn handle_apply_sync(
    state: &mut AppState,
    args: ApplySyncedStateArgs,
    now: DateTime<Utc>,
    today: &str,
) -> DispatchResult {
    // Reset yesterday's recurring tasks and app usage against the snapshot's
    // own date, even if this device has already rolled over.
    let mut remote = args.state;
    ensure_today_rollover(&mut remote, today);
    ensure_today_rollover(state, today);
    let strict = is_strict_lock(state);
    let lost_task = state
        .timer
        .active_task_id
        .as_ref()
        .is_some_and(|id| !remote.tasks.iter().any(|t| &t.id == id && !t.completed));
    let has_session = state.timer.running || state.timer.elapsed_seconds > 0;
    state.sessions = remote.sessions;
    state.sessions.truncate(MAX_SESSIONS);
    state.daily_stats = remote.daily_stats;
    // Close a local session with its original task title before the remote
    // snapshot removes that task. Never transfer its elapsed time.
    if has_session && lost_task {
        finalize_timer(state, now, today);
        state.timer.active_task_id = None;
    }
    state.tasks = remote.tasks;
    state.projects = remote.projects;
    crate::domain::state::normalize_projects(state);
    if !strict {
        state.guarded_apps = remote.guarded_apps;
        sanitize_guarded_apps(&mut state.guarded_apps);
        for app in &mut state.guarded_apps {
            app.is_running_now = false;
        }
        state.guarded_sites = remote.guarded_sites;
    }
    state.settings.daily_goal_minutes = remote
        .settings
        .daily_goal_minutes
        .clamp(MIN_DAILY_GOAL_MINUTES, MAX_DAILY_GOAL_MINUTES);

    if !has_session {
        state.timer.active_task_id = remote
            .timer
            .active_task_id
            .filter(|id| state.tasks.iter().any(|t| &t.id == id && !t.completed));
        state.timer.mode = remote.timer.mode;
        state.timer.target_seconds = remote.timer.target_seconds.max(60);
        if !strict || remote.timer.auto_lock_guard {
            state.timer.auto_lock_guard = remote.timer.auto_lock_guard;
        }
    }

    DispatchResult::state_response(state, vec![SideEffect::SaveState, SideEffect::SyncTray])
}

fn handle_app_quit(state: &AppState, args: QuitAppArgs) -> DispatchResult {
    if is_strict_lock(state) && !args.force {
        return DispatchResult {
            response: json!({
                "ok": false,
                "error": "Strict Lockdown is active. Hide to tray or use Emergency Override to exit."
            }),
            push_state: false,
            effects: Vec::new(),
        };
    }

    DispatchResult {
        response: json!({ "ok": true }),
        push_state: false,
        effects: vec![SideEffect::SaveState, SideEffect::ExitApp],
    }
}
