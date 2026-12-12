use crate::domain::models::{AppState, SyncConfig, TimerMode, ViewMode};
use serde::{Deserialize, Deserializer};
use serde_json::{json, Value};

pub use crate::domain::commands::dispatch_domain_command;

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
        "projects:edit" => Ok(IpcCommand::Project(decode_args(method, args)?)),
        "window:maximize" => Ok(IpcCommand::WindowMaximize(decode_args(method, args)?)),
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
        "window:get-mini-placement" => Ok(IpcCommand::WindowGetMiniPlacement),
        "window:hide-to-tray" => Ok(IpcCommand::WindowHideToTray),
        "window:drag" => Ok(IpcCommand::WindowDrag),
        "app:quit" => Ok(IpcCommand::AppQuit(decode_args(method, args)?)),
        "app:install-update" => Ok(IpcCommand::InstallUpdate(decode_args(method, args)?)),
        "app:open-data-folder" => Ok(IpcCommand::AppOpenDataFolder),
        "agent-api:editing" => Ok(IpcCommand::AgentEditing(decode_args(method, args)?)),
        "agent-api:control" => Ok(IpcCommand::AgentApi(decode_args(method, args)?)),
        "sync:get-config" => Ok(IpcCommand::SyncGetConfig),
        "sync:set-config" => Ok(IpcCommand::SyncSetConfig(decode_args(method, args)?)),
        "state:apply-sync" => Ok(IpcCommand::StateApplySync(decode_args(method, args)?)),
        other => Err(format!("unknown IPC method '{other}'")),
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum ProjectEdit {
    Rename {
        id: String,
        name: String,
    },
    Delete {
        id: String,
    },
    Create {
        name: String,
    },
    Select {
        id: String,
    },
    AddList {
        name: String,
    },
    Move {
        task: String,
        project: String,
    },
    Place {
        task: String,
        tag: String,
        before: Option<String>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentApiAction {
    Status,
    Enable,
    Disable,
    Reveal,
    Rotate,
    EnableWrite,
    DisableWrite,
    RevealWrite,
    RotateWrite,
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
    pub repeat_days: Option<u8>,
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
#[serde(deny_unknown_fields)]
pub struct InstallUpdateArgs {
    pub version: String,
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

#[derive(Debug, Clone, Deserialize)]
pub struct MaximizeArgs {
    pub maximized: Option<bool>,
}

/// Exhaustive, strongly-typed IPC protocol between the React WebView2 frontend and the Rust core.
#[derive(Debug, Clone)]
pub enum IpcCommand {
    StateGet,

    Project(ProjectEdit),
    WindowMaximize(MaximizeArgs),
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
    WindowGetMiniPlacement,
    WindowHideToTray,
    WindowDrag,

    AppQuit(QuitAppArgs),
    AppOpenDataFolder,
    InstallUpdate(InstallUpdateArgs),

    AgentApi(AgentApiAction),
    AgentEditing(IdArg),
    SyncGetConfig,
    SyncSetConfig(SetSyncConfigArgs),
    StateApplySync(Box<ApplySyncedStateArgs>),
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
    pub(crate) fn state_response(state: &AppState, effects: Vec<SideEffect>) -> Self {
        Self {
            response: serde_json::to_value(state).unwrap_or(Value::Null),
            push_state: true,
            effects,
        }
    }

    pub(crate) fn ok_state(state: &AppState, effects: Vec<SideEffect>) -> Self {
        Self {
            response: json!({ "ok": true, "state": state }),
            push_state: true,
            effects,
        }
    }

    pub(crate) fn err_state(state: &AppState, error: impl Into<String>) -> Self {
        Self {
            response: json!({ "ok": false, "error": error.into(), "state": state }),
            push_state: false,
            effects: Vec::new(),
        }
    }

    pub(crate) fn effect_only(effect: SideEffect) -> Self {
        Self {
            response: Value::Null,
            push_state: false,
            effects: vec![effect],
        }
    }

    pub(crate) fn noop() -> Self {
        Self {
            response: Value::Null,
            push_state: false,
            effects: Vec::new(),
        }
    }
}
