use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskItem {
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
    #[serde(default)]
    pub total_seconds: u64,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkSession {
    pub id: String,
    pub task_id: Option<String>,
    pub task_title: String,
    pub started_at: String,
    pub ended_at: String,
    pub duration_seconds: u64,
    pub mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerState {
    #[serde(default)]
    pub running: bool,
    #[serde(default = "default_timer_mode")]
    pub mode: String,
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

fn default_timer_mode() -> String {
    "focus".to_string()
}
fn default_target_seconds() -> u64 {
    45 * 60
}
fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    #[serde(default)]
    pub daily_limit_minutes: Option<u64>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LockdownState {
    #[serde(default)]
    pub active: bool,
    #[serde(default)]
    pub ends_at: Option<String>,
    #[serde(default = "default_true")]
    pub strict_mode: bool,
    #[serde(default = "default_lockdown_duration")]
    pub duration_minutes: u64,
}

fn default_lockdown_duration() -> u64 {
    60
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockEvent {
    pub id: String,
    pub app_name: String,
    pub process_name: String,
    pub reason: String,
    pub timestamp: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactPosition {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_true")]
    pub always_on_top: bool,
    #[serde(default = "default_opacity")]
    pub opacity: f64,
    #[serde(default)]
    pub compact_mode: bool,
    #[serde(default = "default_view_mode")]
    pub view_mode: String,
    #[serde(default)]
    pub launch_on_startup: bool,
    #[serde(default = "default_daily_goal")]
    pub daily_goal_minutes: u64,
    #[serde(default)]
    pub hosts_blocking_synced: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window_bounds: Option<WindowBounds>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compact_position: Option<CompactPosition>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notch_position: Option<CompactPosition>,
}

fn default_view_mode() -> String {
    "full".to_string()
}

fn default_opacity() -> f64 {
    1.0
}
fn default_daily_goal() -> u64 {
    240
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningProcessInfo {
    pub process_name: String,
    pub display_name: String,
    pub window_title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppState {
    #[serde(default = "default_version")]
    pub version: u32,
    pub last_active_date: String,
    #[serde(default)]
    pub tasks: Vec<TaskItem>,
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

fn default_version() -> u32 {
    2
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    "http://localhost:8787".to_string()
}
