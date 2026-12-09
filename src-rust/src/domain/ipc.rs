use crate::domain::guard::{finalize_timer, is_strict_lock};
use crate::domain::invariants::debug_assert_invariants;
use crate::domain::models::{
    AppBlockPolicy, AppState, GuardedApp, GuardedSite, SyncConfig, TaskItem, TimerMode, ViewMode,
    MAX_DAILY_GOAL_MINUTES, MAX_LOCKDOWN_MINUTES, MAX_OPACITY, MIN_DAILY_GOAL_MINUTES,
    MIN_LOCKDOWN_MINUTES, MIN_OPACITY,
};
use crate::domain::state::{empty_daily_stat, ensure_today_rollover, sanitize_guarded_apps};
use crate::domain::validation::{validate_domain, validate_process_name};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Deserializer};
use serde_json::{json, Value};
use std::collections::HashMap;
use uuid::Uuid;

/// Distinguishes an omitted JSON field (`None`) from an explicit `null` (`Some(None)`).
fn deserialize_nullable_field<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone)]
pub struct IpcEnvelope {
    pub id: u64,
    pub command: IpcCommand,
}

#[derive(Deserialize)]
struct RawIpcEnvelope {
    id: u64,
    method: String,
    #[serde(default)]
    args: Value,
}

impl<'de> Deserialize<'de> for IpcEnvelope {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let raw = RawIpcEnvelope::deserialize(deserializer)?;
        let args = if raw.args.is_null() {
            Value::Object(serde_json::Map::new())
        } else {
            raw.args
        };
        let command = parse_ipc_command(&raw.method, args).map_err(serde::de::Error::custom)?;
        Ok(Self {
            id: raw.id,
            command,
        })
    }
}

fn decode_args<T: for<'de> Deserialize<'de>>(method: &str, args: Value) -> Result<T, String> {
    serde_json::from_value(args).map_err(|err| format!("invalid args for '{method}': {err}"))
}

fn parse_ipc_command(method: &str, args: Value) -> Result<IpcCommand, String> {
    match method {
        "state:get" => Ok(IpcCommand::StateGet),
        "tasks:add" => Ok(IpcCommand::TasksAdd(decode_args(method, args)?)),
        "tasks:update" => Ok(IpcCommand::TasksUpdate(decode_args(method, args)?)),
        "tasks:delete" => Ok(IpcCommand::TasksDelete(decode_args(method, args)?)),
        "tasks:reorder" => Ok(IpcCommand::TasksReorder(decode_args(method, args)?)),
        "tasks:reorder-list" => Ok(IpcCommand::TasksReorderList(decode_args(method, args)?)),
        "timer:start" => Ok(IpcCommand::TimerStart(decode_args(method, args)?)),
        "timer:pause" => Ok(IpcCommand::TimerPause),
        "timer:stop-and-log" => Ok(IpcCommand::TimerStopAndLog),
        "timer:reset" => Ok(IpcCommand::TimerReset),
        "timer:config" => Ok(IpcCommand::TimerConfig(decode_args(method, args)?)),
        "guard:running-apps" => Ok(IpcCommand::GuardRunningApps),
        "guard:add" => Ok(IpcCommand::GuardAdd(decode_args(method, args)?)),
        "guard:update" => Ok(IpcCommand::GuardUpdate(decode_args(method, args)?)),
        "guard:delete" => Ok(IpcCommand::GuardDelete(decode_args(method, args)?)),
        "sites:add" => Ok(IpcCommand::SitesAdd(decode_args(method, args)?)),
        "sites:update" => Ok(IpcCommand::SitesUpdate(decode_args(method, args)?)),
        "sites:delete" => Ok(IpcCommand::SitesDelete(decode_args(method, args)?)),
        "sites:sync-hosts" => Ok(IpcCommand::SitesSyncHosts(decode_args(method, args)?)),
        "guard:start-lockdown" => Ok(IpcCommand::GuardStartLockdown(decode_args(method, args)?)),
        "guard:stop-lockdown" => Ok(IpcCommand::GuardStopLockdown(decode_args(method, args)?)),
        "settings:update" => Ok(IpcCommand::SettingsUpdate(decode_args(method, args)?)),
        "window:set-view-mode" => Ok(IpcCommand::WindowSetViewMode(decode_args(method, args)?)),
        "window:set-mini-expanded" => Ok(IpcCommand::WindowSetMiniExpanded(decode_args(
            method, args,
        )?)),
        "window:hide-to-tray" => Ok(IpcCommand::WindowHideToTray),
        "window:drag" => Ok(IpcCommand::WindowDrag),
        "app:quit" => Ok(IpcCommand::AppQuit(decode_args(method, args)?)),
        "app:open-data-folder" => Ok(IpcCommand::AppOpenDataFolder),
        "sync:get-config" => Ok(IpcCommand::SyncGetConfig),
        "sync:set-config" => Ok(IpcCommand::SyncSetConfig(decode_args(method, args)?)),
        "state:apply-sync" => Ok(IpcCommand::StateApplySync(decode_args(method, args)?)),
        other => Err(format!("unknown IPC method '{other}'")),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReorderDirection {
    Up,
    Down,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HostsSyncMode {
    Apply,
    Clear,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddTaskArgs {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub tag: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub daily: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskPatch {
    pub title: Option<String>,
    pub tag: Option<String>,
    pub notes: Option<String>,
    pub pinned: Option<bool>,
    pub daily: Option<bool>,
    pub completed: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTaskArgs {
    pub id: String,
    pub patch: TaskPatch,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdArg {
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderTaskArgs {
    pub id: String,
    pub direction: ReorderDirection,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderTasksListArgs {
    pub ordered_ids: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartTimerArgs {
    #[serde(default, deserialize_with = "deserialize_nullable_field")]
    pub task_id: Option<Option<String>>,
    pub mode: Option<TimerMode>,
    pub target_minutes: Option<u64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerConfigPatch {
    pub mode: Option<TimerMode>,
    #[serde(default, deserialize_with = "deserialize_nullable_field")]
    pub active_task_id: Option<Option<String>>,
    pub target_seconds: Option<u64>,
    pub auto_lock_guard: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddGuardedAppArgs {
    #[serde(default)]
    pub name: String,
    pub process_name: String,
    pub extra_processes: Option<Vec<String>>,
    pub skip_if_running: Option<Vec<String>>,
    pub safe_note: Option<String>,
    #[serde(default)]
    pub daily_limit_minutes: Option<u64>,
    pub block_during_focus: Option<bool>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuardedAppPatch {
    pub name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable_field")]
    pub daily_limit_minutes: Option<Option<u64>>,
    pub enabled: Option<bool>,
    pub block_during_focus: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateGuardedAppArgs {
    pub id: String,
    pub patch: GuardedAppPatch,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddGuardedSiteArgs {
    #[serde(default)]
    pub name: String,
    pub domain: String,
    #[serde(default)]
    pub always_block: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuardedSitePatch {
    pub enabled: Option<bool>,
    pub block_during_focus: Option<bool>,
    pub always_block: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateGuardedSiteArgs {
    pub id: String,
    pub patch: GuardedSitePatch,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncHostsArgs {
    pub mode: HostsSyncMode,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartLockdownArgs {
    #[serde(default = "default_lockdown_minutes")]
    pub duration_minutes: u64,
    #[serde(default = "default_strict_mode")]
    pub strict_mode: bool,
}

const fn default_lockdown_minutes() -> u64 {
    60
}

const fn default_strict_mode() -> bool {
    true
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StopLockdownArgs {
    #[serde(default)]
    pub emergency_override: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub always_on_top: Option<bool>,
    pub opacity: Option<f64>,
    pub daily_goal_minutes: Option<u64>,
    pub launch_on_startup: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetViewModeArgs {
    pub mode: ViewMode,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetMiniExpandedArgs {
    pub expanded: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuitAppArgs {
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetSyncConfigArgs {
    pub config: SyncConfig,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplySyncedStateArgs {
    pub state: AppState,
}

/// Exhaustive, strongly-typed IPC protocol between the React WebView2 frontend and the Rust core.
#[derive(Debug, Clone)]
pub enum IpcCommand {
    StateGet,

    TasksAdd(AddTaskArgs),
    TasksUpdate(UpdateTaskArgs),
    TasksDelete(IdArg),
    TasksReorder(ReorderTaskArgs),
    TasksReorderList(ReorderTasksListArgs),

    TimerStart(StartTimerArgs),
    TimerPause,
    TimerStopAndLog,
    TimerReset,
    TimerConfig(TimerConfigPatch),

    GuardRunningApps,
    GuardAdd(AddGuardedAppArgs),
    GuardUpdate(UpdateGuardedAppArgs),
    GuardDelete(IdArg),

    SitesAdd(AddGuardedSiteArgs),
    SitesUpdate(UpdateGuardedSiteArgs),
    SitesDelete(IdArg),
    SitesSyncHosts(SyncHostsArgs),

    GuardStartLockdown(StartLockdownArgs),
    GuardStopLockdown(StopLockdownArgs),

    SettingsUpdate(SettingsPatch),
    WindowSetViewMode(SetViewModeArgs),
    WindowSetMiniExpanded(SetMiniExpandedArgs),
    WindowHideToTray,
    WindowDrag,

    AppQuit(QuitAppArgs),
    AppOpenDataFolder,

    SyncGetConfig,
    SyncSetConfig(SetSyncConfigArgs),
    StateApplySync(ApplySyncedStateArgs),
}

/// Side effects requested by pure domain transitions and executed by the platform shell.
#[derive(Debug, Clone, PartialEq)]
pub enum SideEffect {
    SaveState,
    SyncTray,
    TriggerGuardTick,
    SetAlwaysOnTop(bool),
    SetOpacity(f64),
    SetRunOnStartup(bool),
    ApplyViewMode(ViewMode),
    SetMiniExpanded(bool),
    HideToTray,
    OpenDataFolder,
    ExitApp,
}

#[derive(Debug, Clone)]
pub struct DispatchResult {
    pub response: Value,
    pub push_state: bool,
    pub effects: Vec<SideEffect>,
}

impl DispatchResult {
    fn state_response(state: &AppState, effects: Vec<SideEffect>) -> Self {
        Self {
            response: serde_json::to_value(state).unwrap_or(Value::Null),
            push_state: true,
            effects,
        }
    }

    fn ok_state(state: &AppState, effects: Vec<SideEffect>) -> Self {
        Self {
            response: json!({ "ok": true, "state": state }),
            push_state: true,
            effects,
        }
    }

    fn err_state(state: &AppState, error: impl Into<String>) -> Self {
        Self {
            response: json!({ "ok": false, "error": error.into(), "state": state }),
            push_state: false,
            effects: Vec::new(),
        }
    }
}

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
        IpcCommand::StateGet => {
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

        IpcCommand::TasksAdd(args) => {
            let title = args.title.trim().to_string();
            let mut effects = Vec::new();
            if !title.is_empty() {
                let tag: String = args.tag.trim().chars().take(24).collect();
                let notes: String = args.notes.trim().chars().take(4000).collect();
                let min_order = state.tasks.iter().map(|t| t.order).min().unwrap_or(0);
                let new_id = Uuid::new_v4().to_string();
                state.tasks.insert(
                    0,
                    TaskItem {
                        id: new_id.clone(),
                        title,
                        tag,
                        notes,
                        completed: false,
                        completed_at: None,
                        pinned: args.pinned,
                        daily: args.daily,
                        total_seconds: 0,
                        created_at: now.to_rfc3339(),
                        order: min_order - 1,
                    },
                );
                if state.timer.active_task_id.is_none() {
                    state.timer.active_task_id = Some(new_id);
                }
                effects.push(SideEffect::SaveState);
            }
            DispatchResult::state_response(state, effects)
        }

        IpcCommand::TasksUpdate(args) => {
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
            if delta_done != 0 {
                let stat = state
                    .daily_stats
                    .entry(today.to_string())
                    .or_insert_with(|| empty_daily_stat(today));
                stat.tasks_completed = (stat.tasks_completed as i64 + delta_done).max(0) as u64;
            }
            DispatchResult::state_response(state, vec![SideEffect::SaveState])
        }

        IpcCommand::TasksDelete(args) => {
            state.tasks.retain(|t| t.id != args.id);
            if state.timer.active_task_id.as_deref() == Some(args.id.as_str()) {
                state.timer.active_task_id = state
                    .tasks
                    .iter()
                    .find(|t| !t.completed)
                    .map(|t| t.id.clone());
            }
            DispatchResult::state_response(state, vec![SideEffect::SaveState])
        }

        IpcCommand::TasksReorder(args) => {
            let mut effects = Vec::new();
            state.tasks.sort_by_key(|t| t.order);
            if let Some(idx) = state.tasks.iter().position(|t| t.id == args.id) {
                let swap_idx = match args.direction {
                    ReorderDirection::Up => idx.checked_sub(1),
                    ReorderDirection::Down if idx + 1 < state.tasks.len() => Some(idx + 1),
                    ReorderDirection::Down => None,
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

        IpcCommand::TasksReorderList(args) => {
            let mut pos_map: HashMap<String, i64> = HashMap::new();
            for (i, id) in args.ordered_ids.iter().enumerate() {
                pos_map.entry(id.clone()).or_insert(i as i64);
            }
            let base = args.ordered_ids.len() as i64;
            state.tasks.sort_by_key(|t| t.order);
            let mut tail = 0i64;
            for task in &mut state.tasks {
                if let Some(&new_ord) = pos_map.get(&task.id) {
                    task.order = new_ord;
                } else {
                    task.order = base + tail;
                    tail += 1;
                }
            }
            state.tasks.sort_by_key(|t| t.order);
            for (i, t) in state.tasks.iter_mut().enumerate() {
                t.order = i as i64;
            }
            DispatchResult::state_response(state, vec![SideEffect::SaveState])
        }

        IpcCommand::TimerStart(args) => {
            if let Some(tid_opt) = args.task_id {
                state.timer.active_task_id =
                    tid_opt.filter(|id| state.tasks.iter().any(|t| &t.id == id));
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

        IpcCommand::TimerConfig(patch) => {
            if let Some(mode) = patch.mode {
                state.timer.mode = mode;
            }
            if let Some(tid_opt) = patch.active_task_id {
                state.timer.active_task_id =
                    tid_opt.filter(|id| state.tasks.iter().any(|t| &t.id == id));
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

        IpcCommand::GuardAdd(args) => match validate_process_name(&args.process_name) {
            Err(err) => DispatchResult::err_state(state, err),
            Ok(pname) => {
                if state.guarded_apps.iter().any(|a| a.process_name == pname) {
                    DispatchResult::err_state(
                        state,
                        format!("{pname} is already in your App Guard list."),
                    )
                } else {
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
                            policy: AppBlockPolicy::from_daily_limit_minutes(
                                args.daily_limit_minutes,
                            ),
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
            }
        },

        IpcCommand::GuardUpdate(args) => {
            let strict = is_strict_lock(state);
            if let Some(app) = state.guarded_apps.iter_mut().find(|a| a.id == args.id) {
                let next_policy = args
                    .patch
                    .daily_limit_minutes
                    .map(AppBlockPolicy::from_daily_limit_minutes);
                let weakening = args.patch.enabled == Some(false)
                    || args.patch.block_during_focus == Some(false)
                    || next_policy.is_some_and(|next| app.policy.is_weakened_by(next));

                if strict && weakening {
                    DispatchResult::err_state(
                        state,
                        "Strict Lockdown is active — cannot weaken or disable app rules until it ends.",
                    )
                } else {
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
            } else {
                DispatchResult::err_state(state, "App rule not found.")
            }
        }

        IpcCommand::GuardDelete(args) => {
            if is_strict_lock(state) {
                DispatchResult::err_state(
                    state,
                    "Strict Lockdown is active — cannot remove guarded apps until it ends.",
                )
            } else {
                state.guarded_apps.retain(|a| a.id != args.id);
                DispatchResult::ok_state(state, vec![SideEffect::SaveState])
            }
        }

        IpcCommand::SitesAdd(args) => match validate_domain(&args.domain) {
            Err(err) => DispatchResult::err_state(state, err),
            Ok((domain, variants)) => {
                if state
                    .guarded_sites
                    .iter()
                    .any(|s| s.domains.contains(&domain))
                {
                    DispatchResult::err_state(
                        state,
                        format!("{domain} is already in your Website Guard list."),
                    )
                } else {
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
            }
        },

        IpcCommand::SitesUpdate(args) => {
            let strict = is_strict_lock(state);
            if let Some(site) = state.guarded_sites.iter_mut().find(|x| x.id == args.id) {
                let weakening = args.patch.enabled == Some(false)
                    || args.patch.block_during_focus == Some(false)
                    || args.patch.always_block == Some(false);
                if strict && weakening {
                    DispatchResult::err_state(
                        state,
                        "Strict Lockdown is active — cannot disable website blocks until it ends.",
                    )
                } else {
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
            } else {
                DispatchResult::err_state(state, "Website rule not found.")
            }
        }

        IpcCommand::SitesDelete(args) => {
            if is_strict_lock(state) {
                DispatchResult::err_state(
                    state,
                    "Strict Lockdown is active — cannot remove blocked sites until it ends.",
                )
            } else {
                state.guarded_sites.retain(|x| x.id != args.id);
                DispatchResult::ok_state(state, vec![SideEffect::SaveState])
            }
        }

        IpcCommand::GuardStartLockdown(args) => {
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

        IpcCommand::GuardStopLockdown(args) => {
            if is_strict_lock(state) && !args.emergency_override {
                DispatchResult::err_state(
                    state,
                    "Strict Mode is on. Use Emergency Override to unlock early.",
                )
            } else {
                state.lockdown.deactivate();
                DispatchResult::ok_state(state, vec![SideEffect::SaveState, SideEffect::SyncTray])
            }
        }

        IpcCommand::SettingsUpdate(patch) => {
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

        IpcCommand::WindowSetViewMode(args) => {
            let mut effects = Vec::new();
            if state.settings.view_mode != args.mode {
                state.settings.view_mode = args.mode;
                effects.push(SideEffect::ApplyViewMode(args.mode));
                effects.push(SideEffect::SaveState);
            }
            DispatchResult::state_response(state, effects)
        }

        IpcCommand::WindowSetMiniExpanded(args) => DispatchResult {
            response: Value::Null,
            push_state: false,
            effects: vec![SideEffect::SetMiniExpanded(args.expanded)],
        },

        IpcCommand::WindowHideToTray => DispatchResult {
            response: Value::Null,
            push_state: false,
            effects: vec![SideEffect::HideToTray],
        },

        IpcCommand::AppOpenDataFolder => DispatchResult {
            response: Value::Null,
            push_state: false,
            effects: vec![SideEffect::OpenDataFolder],
        },

        IpcCommand::StateApplySync(args) => {
            let remote = args.state;
            state.tasks = remote.tasks;
            state.sessions = remote.sessions;
            state.sessions.truncate(crate::domain::models::MAX_SESSIONS);
            state.daily_stats = remote.daily_stats;
            state.guarded_apps = remote.guarded_apps;
            sanitize_guarded_apps(&mut state.guarded_apps);
            for app in &mut state.guarded_apps {
                app.is_running_now = false;
            }
            state.guarded_sites = remote.guarded_sites;
            state.settings.daily_goal_minutes = remote
                .settings
                .daily_goal_minutes
                .clamp(MIN_DAILY_GOAL_MINUTES, MAX_DAILY_GOAL_MINUTES);

            if !state.timer.running {
                state.timer.active_task_id = remote
                    .timer
                    .active_task_id
                    .filter(|id| state.tasks.iter().any(|t| &t.id == id && !t.completed));
                state.timer.mode = remote.timer.mode;
                state.timer.target_seconds = remote.timer.target_seconds.max(60);
                state.timer.auto_lock_guard = remote.timer.auto_lock_guard;
            } else if let Some(ref active_id) = state.timer.active_task_id {
                if !state.tasks.iter().any(|t| &t.id == active_id) {
                    state.timer.active_task_id = None;
                }
            }

            ensure_today_rollover(state, today);
            DispatchResult::state_response(state, vec![SideEffect::SaveState, SideEffect::SyncTray])
        }

        IpcCommand::AppQuit(args) => {
            if is_strict_lock(state) && !args.force {
                DispatchResult {
                    response: json!({
                        "ok": false,
                        "error": "Strict Lockdown is active. Hide to tray or use Emergency Override to exit."
                    }),
                    push_state: false,
                    effects: Vec::new(),
                }
            } else {
                DispatchResult {
                    response: json!({ "ok": true }),
                    push_state: false,
                    effects: vec![SideEffect::SaveState, SideEffect::ExitApp],
                }
            }
        }

        // Shell-only commands (should be intercepted before domain dispatch).
        IpcCommand::WindowDrag
        | IpcCommand::GuardRunningApps
        | IpcCommand::SitesSyncHosts(_)
        | IpcCommand::SyncGetConfig
        | IpcCommand::SyncSetConfig(_) => DispatchResult {
            response: Value::Null,
            push_state: false,
            effects: Vec::new(),
        },
    };

    debug_assert_invariants(state);
    result
}
