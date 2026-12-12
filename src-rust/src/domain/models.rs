use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::collections::HashMap;

pub const DEFAULT_SYNC_SERVER_URL: &str = "https://focused-api.christianw.dev";
pub const MAX_SESSIONS: usize = 200;
pub const MAX_RECENT_BLOCKS: usize = 30;
pub const MIN_OPACITY: f64 = 0.75;
pub const MAX_OPACITY: f64 = 1.0;
pub const MIN_DAILY_GOAL_MINUTES: u64 = 15;
pub const MAX_DAILY_GOAL_MINUTES: u64 = 960;
pub const MIN_LOCKDOWN_MINUTES: u64 = 5;
pub const MAX_LOCKDOWN_MINUTES: u64 = 720;
pub const MAX_APP_DAILY_LIMIT_MINUTES: u64 = 720;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TimerMode {
    #[default]
    Focus,
    Stopwatch,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ViewMode {
    #[default]
    Full,
    #[serde(alias = "notch")]
    Pill,
}

impl ViewMode {
    #[must_use]
    pub const fn is_compact(self) -> bool {
        !matches!(self, Self::Full)
    }

    #[must_use]
    pub const fn toggled(self) -> Self {
        match self {
            Self::Full => Self::Pill,
            Self::Pill => Self::Full,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BlockKind {
    App,
    Site,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum AppBlockPolicy {
    #[default]
    FocusOnly,
    AlwaysBlock,
    DailyCapMinutes(u64),
}

impl AppBlockPolicy {
    #[must_use]
    pub fn from_daily_limit_minutes(limit: Option<u64>) -> Self {
        match limit {
            None => Self::FocusOnly,
            Some(0) => Self::AlwaysBlock,
            Some(mins) => Self::DailyCapMinutes(mins.min(MAX_APP_DAILY_LIMIT_MINUTES)),
        }
    }

    #[must_use]
    pub const fn to_daily_limit_minutes(self) -> Option<u64> {
        match self {
            Self::FocusOnly => None,
            Self::AlwaysBlock => Some(0),
            Self::DailyCapMinutes(mins) => Some(mins),
        }
    }

    /// Returns `true` when transitioning from `self` to `next` relaxes blocking enforcement.
    #[must_use]
    pub const fn is_weakened_by(self, next: Self) -> bool {
        match (self, next) {
            (Self::AlwaysBlock, Self::AlwaysBlock) | (Self::FocusOnly, _) => false,
            (Self::AlwaysBlock, Self::DailyCapMinutes(_) | Self::FocusOnly) => true,
            (Self::DailyCapMinutes(_), Self::FocusOnly) => true,
            (Self::DailyCapMinutes(_), Self::AlwaysBlock) => false,
            (Self::DailyCapMinutes(old), Self::DailyCapMinutes(new)) => new > old,
        }
    }
}

mod app_block_policy_serde {
    use super::AppBlockPolicy;
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S>(policy: &AppBlockPolicy, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        match policy.to_daily_limit_minutes() {
            Some(v) => serializer.serialize_some(&v),
            None => serializer.serialize_none(),
        }
    }

    pub fn deserialize<'de, D>(deserializer: D) -> Result<AppBlockPolicy, D::Error>
    where
        D: Deserializer<'de>,
    {
        let opt = Option::<u64>::deserialize(deserializer)?;
        Ok(AppBlockPolicy::from_daily_limit_minutes(opt))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub lists: Vec<String>,
}
pub fn default_projects() -> Vec<Project> {
    vec![Project {
        id: String::new(),
        name: "Inbox".into(),
        lists: Vec::new(),
    }]
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskItem {
    #[serde(default)]
    pub project_id: String,
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub tag: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub completed: bool,
    #[serde(default)]
    pub completed_at: Option<String>,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub daily: bool,
    /// Monday is bit 0, Sunday is bit 6. Daily tasks keep their legacy flag.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub repeat_days: u8,
    #[serde(default)]
    pub total_seconds: u64,
    #[serde(default)]
    pub today_seconds: u64,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub order: i64,
}

fn is_zero(value: &u8) -> bool {
    *value == 0
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkSession {
    pub id: String,
    pub task_id: Option<String>,
    pub task_title: String,
    pub started_at: String,
    pub ended_at: String,
    pub duration_seconds: u64,
    #[serde(default)]
    pub mode: TimerMode,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyStat {
    pub date: String,
    #[serde(default)]
    pub worked_seconds: u64,
    #[serde(default)]
    pub sessions_count: u64,
    #[serde(default)]
    pub blocked_attempts: u64,
    #[serde(default)]
    pub tasks_completed: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerState {
    #[serde(default)]
    pub running: bool,
    #[serde(default)]
    pub mode: TimerMode,
    #[serde(default)]
    pub active_task_id: Option<String>,
    #[serde(default)]
    pub elapsed_seconds: u64,
    #[serde(default = "default_target_seconds")]
    pub target_seconds: u64,
    #[serde(default)]
    pub session_started_at: Option<String>,
    #[serde(default = "default_true")]
    pub auto_lock_guard: bool,
}

const fn default_target_seconds() -> u64 {
    45 * 60
}

const fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuardedApp {
    pub id: String,
    pub name: String,
    pub process_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra_processes: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skip_if_running: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub safe_note: Option<String>,
    #[serde(default, rename = "dailyLimitMinutes", with = "app_block_policy_serde")]
    pub policy: AppBlockPolicy,
    #[serde(default)]
    pub used_seconds_today: u64,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub block_during_focus: bool,
    #[serde(default)]
    pub is_running_now: bool,
    #[serde(default)]
    pub last_blocked_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuardedSite {
    pub id: String,
    pub name: String,
    pub domains: Vec<String>,
    pub title_keywords: Vec<String>,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub block_during_focus: bool,
    #[serde(default)]
    pub always_block: bool,
    #[serde(default)]
    pub last_blocked_at: Option<String>,
}

/// Phase of a Hard Lockdown session.
///
/// Makes invalid combinations (`active: true` with no `ends_at`, or `active: false` with a
/// dangling `ends_at`) unrepresentable in memory while preserving exact JSON wire compatibility.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum LockdownPhase {
    #[default]
    Inactive,
    Active {
        ends_at: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LockdownState {
    pub phase: LockdownPhase,
    pub strict_mode: bool,
    pub duration_minutes: u64,
}

impl LockdownState {
    #[must_use]
    pub const fn inactive(duration_minutes: u64, strict_mode: bool) -> Self {
        Self {
            phase: LockdownPhase::Inactive,
            strict_mode,
            duration_minutes,
        }
    }

    #[must_use]
    pub const fn is_active(&self) -> bool {
        matches!(self.phase, LockdownPhase::Active { .. })
    }

    #[must_use]
    pub const fn is_strict_active(&self) -> bool {
        self.is_active() && self.strict_mode
    }

    #[must_use]
    pub fn ends_at(&self) -> Option<&str> {
        match &self.phase {
            LockdownPhase::Inactive => None,
            LockdownPhase::Active { ends_at } => Some(ends_at.as_str()),
        }
    }

    pub fn activate(&mut self, ends_at: String, duration_minutes: u64, strict_mode: bool) {
        self.phase = LockdownPhase::Active { ends_at };
        self.duration_minutes = duration_minutes.clamp(MIN_LOCKDOWN_MINUTES, MAX_LOCKDOWN_MINUTES);
        self.strict_mode = strict_mode;
    }

    pub fn deactivate(&mut self) {
        self.phase = LockdownPhase::Inactive;
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LockdownWire {
    #[serde(default)]
    active: bool,
    #[serde(default)]
    ends_at: Option<String>,
    #[serde(default = "default_true")]
    strict_mode: bool,
    #[serde(default = "default_lockdown_duration")]
    duration_minutes: u64,
}

const fn default_lockdown_duration() -> u64 {
    60
}

impl From<LockdownWire> for LockdownState {
    fn from(wire: LockdownWire) -> Self {
        let phase = match (wire.active, wire.ends_at) {
            (true, Some(ends_at)) if !ends_at.trim().is_empty() => {
                LockdownPhase::Active { ends_at }
            }
            _ => LockdownPhase::Inactive,
        };
        Self {
            phase,
            strict_mode: wire.strict_mode,
            duration_minutes: wire
                .duration_minutes
                .clamp(MIN_LOCKDOWN_MINUTES, MAX_LOCKDOWN_MINUTES),
        }
    }
}

impl From<LockdownState> for LockdownWire {
    fn from(state: LockdownState) -> Self {
        let (active, ends_at) = match state.phase {
            LockdownPhase::Inactive => (false, None),
            LockdownPhase::Active { ends_at } => (true, Some(ends_at)),
        };
        Self {
            active,
            ends_at,
            strict_mode: state.strict_mode,
            duration_minutes: state.duration_minutes,
        }
    }
}

impl Serialize for LockdownState {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        LockdownWire::from(self.clone()).serialize(serializer)
    }
}

impl<'de> Deserialize<'de> for LockdownState {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        Ok(Self::from(LockdownWire::deserialize(deserializer)?))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockEvent {
    pub id: String,
    pub app_name: String,
    pub process_name: String,
    pub reason: String,
    pub timestamp: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<BlockKind>,
}

/// Persisted application settings.
///
/// `view_mode` is the single source of truth; the legacy `compactMode` wire field is derived on
/// serialization and migrated automatically on deserialization.
#[derive(Debug, Clone, PartialEq)]
pub struct AppSettings {
    pub always_on_top: bool,
    pub opacity: f64,
    pub view_mode: ViewMode,
    pub launch_on_startup: bool,
    pub daily_goal_minutes: u64,
    pub hosts_blocking_synced: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppSettingsWire {
    #[serde(default = "default_true")]
    always_on_top: bool,
    #[serde(default = "default_opacity")]
    opacity: f64,
    #[serde(default)]
    compact_mode: bool,
    #[serde(default)]
    view_mode: Option<String>,
    #[serde(default)]
    launch_on_startup: bool,
    #[serde(default = "default_daily_goal")]
    daily_goal_minutes: u64,
    #[serde(default)]
    hosts_blocking_synced: bool,
}

const fn default_opacity() -> f64 {
    1.0
}

const fn default_daily_goal() -> u64 {
    240
}

impl From<AppSettingsWire> for AppSettings {
    fn from(wire: AppSettingsWire) -> Self {
        let view_mode = match wire.view_mode.as_deref() {
            Some("full") => ViewMode::Full,
            Some("pill" | "notch") => ViewMode::Pill,
            _ => {
                if wire.compact_mode {
                    ViewMode::Pill
                } else {
                    ViewMode::Full
                }
            }
        };
        let opacity = if wire.opacity.is_finite() {
            wire.opacity.clamp(MIN_OPACITY, MAX_OPACITY)
        } else {
            MAX_OPACITY
        };
        Self {
            always_on_top: wire.always_on_top,
            opacity,
            view_mode,
            launch_on_startup: wire.launch_on_startup,
            daily_goal_minutes: wire
                .daily_goal_minutes
                .clamp(MIN_DAILY_GOAL_MINUTES, MAX_DAILY_GOAL_MINUTES),
            hosts_blocking_synced: wire.hosts_blocking_synced,
        }
    }
}

impl From<AppSettings> for AppSettingsWire {
    fn from(settings: AppSettings) -> Self {
        let mode_str = match settings.view_mode {
            ViewMode::Full => "full",
            ViewMode::Pill => "pill",
        };
        Self {
            always_on_top: settings.always_on_top,
            opacity: settings.opacity,
            compact_mode: settings.view_mode.is_compact(),
            view_mode: Some(mode_str.to_string()),
            launch_on_startup: settings.launch_on_startup,
            daily_goal_minutes: settings.daily_goal_minutes,
            hosts_blocking_synced: settings.hosts_blocking_synced,
        }
    }
}

impl Serialize for AppSettings {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        AppSettingsWire::from(self.clone()).serialize(serializer)
    }
}

impl<'de> Deserialize<'de> for AppSettings {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        Ok(Self::from(AppSettingsWire::deserialize(deserializer)?))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningProcessInfo {
    pub process_name: String,
    pub display_name: String,
    pub window_title: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppState {
    #[serde(default = "default_version")]
    pub version: u32,
    pub last_active_date: String,
    #[serde(default)]
    pub tasks: Vec<TaskItem>,
    #[serde(default = "default_projects")]
    pub projects: Vec<Project>,
    #[serde(default)]
    pub selected_project_id: String,
    #[serde(default)]
    pub sessions: Vec<WorkSession>,
    #[serde(default)]
    pub daily_stats: HashMap<String, DailyStat>,
    pub timer: TimerState,
    #[serde(default)]
    pub guarded_apps: Vec<GuardedApp>,
    #[serde(default)]
    pub guarded_sites: Vec<GuardedSite>,
    pub lockdown: LockdownState,
    pub settings: AppSettings,
    #[serde(default)]
    pub recent_blocks: Vec<BlockEvent>,
}

const fn default_version() -> u32 {
    2
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncConfig {
    #[serde(default = "default_server_url")]
    pub server_url: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub session_token: Option<String>,
    #[serde(default)]
    pub csrf_token: Option<String>,
    #[serde(default)]
    pub device_id: String,
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub last_synced_at: Option<String>,
}

fn default_server_url() -> String {
    DEFAULT_SYNC_SERVER_URL.to_string()
}
