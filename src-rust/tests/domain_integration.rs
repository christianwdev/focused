use chrono::{Duration, TimeZone, Utc};
use focused::domain::guard::{
    is_guard_engaged, is_strict_lock, tick_guard, tick_timer, GuardCooldowns, GuardExecutor,
};
use focused::domain::invariants::check_invariants;
use focused::domain::ipc::{
    dispatch_domain_command, AddGuardedAppArgs, AddGuardedSiteArgs, AddTaskArgs,
    ApplySyncedStateArgs, GuardedAppPatch, GuardedSitePatch, IdArg, IpcCommand, IpcEnvelope,
    QuitAppArgs, StartLockdownArgs, StartTimerArgs, StopLockdownArgs, TaskPatch, TimerConfigPatch,
    UpdateGuardedAppArgs, UpdateGuardedSiteArgs, UpdateTaskArgs,
};
use focused::domain::models::{AppBlockPolicy, AppState, TimerMode, ViewMode};
use focused::domain::state::{default_state, normalize_loaded_state};
use focused::domain::validation::{is_protected, ForegroundWindow, PROTECTED_PROCESSES};
use serde_json::json;
use std::cell::Cell;
use std::collections::HashSet;

struct FakeGuardExecutor {
    running: HashSet<String>,
    foreground: Option<ForegroundWindow>,
    terminated: Vec<String>,
    minimized: Vec<usize>,
    process_queries: Cell<usize>,
}

impl FakeGuardExecutor {
    fn new() -> Self {
        Self {
            running: HashSet::new(),
            foreground: None,
            terminated: Vec::new(),
            minimized: Vec::new(),
            process_queries: Cell::new(0),
        }
    }
}

impl GuardExecutor for FakeGuardExecutor {
    fn running_process_names(&self) -> HashSet<String> {
        self.process_queries.set(self.process_queries.get() + 1);
        self.running.clone()
    }

    fn terminate_process_by_name(&mut self, process_name: &str) -> bool {
        assert!(
            !is_protected(process_name),
            "SAFETY VIOLATION: attempted to terminate protected process {process_name}"
        );
        self.terminated.push(process_name.to_string());
        self.running.remove(process_name)
    }

    fn foreground_window(&self) -> Option<ForegroundWindow> {
        self.foreground.clone()
    }

    fn minimize_window(&mut self, handle: usize) {
        self.minimized.push(handle);
    }
}

fn fixed_time() -> chrono::DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 6, 15, 14, 0, 0).unwrap()
}

#[test]
fn strict_lockdown_blocks_weakening_and_allows_strengthening() {
    let now = fixed_time();
    let today = "2026-06-15";
    let mut state = default_state(now, today);

    // Enable Discord (45m daily cap) and start Strict Lockdown for 60m.
    let discord_id = state
        .guarded_apps
        .iter()
        .find(|a| a.process_name == "discord.exe")
        .unwrap()
        .id
        .clone();
    let site_id = state.guarded_sites[0].id.clone();

    let enable_res = dispatch_domain_command(
        &mut state,
        IpcCommand::GuardUpdate(UpdateGuardedAppArgs {
            id: discord_id.clone(),
            patch: GuardedAppPatch {
                enabled: Some(true),
                ..Default::default()
            },
        }),
        now,
        today,
    );
    assert_eq!(enable_res.response["ok"], true);

    dispatch_domain_command(
        &mut state,
        IpcCommand::GuardStartLockdown(StartLockdownArgs {
            duration_minutes: 60,
            strict_mode: true,
        }),
        now,
        today,
    );
    assert!(is_strict_lock(&state));
    assert!(is_guard_engaged(&state));

    // Weakening attempts must all fail during Strict Lockdown:
    let disable_app = dispatch_domain_command(
        &mut state,
        IpcCommand::GuardUpdate(UpdateGuardedAppArgs {
            id: discord_id.clone(),
            patch: GuardedAppPatch {
                enabled: Some(false),
                ..Default::default()
            },
        }),
        now,
        today,
    );
    assert_eq!(disable_app.response["ok"], false);

    let raise_cap = dispatch_domain_command(
        &mut state,
        IpcCommand::GuardUpdate(UpdateGuardedAppArgs {
            id: discord_id.clone(),
            patch: GuardedAppPatch {
                daily_limit_minutes: Some(Some(60)),
                ..Default::default()
            },
        }),
        now,
        today,
    );
    assert_eq!(raise_cap.response["ok"], false);

    let relax_to_focus_only = dispatch_domain_command(
        &mut state,
        IpcCommand::GuardUpdate(UpdateGuardedAppArgs {
            id: discord_id.clone(),
            patch: GuardedAppPatch {
                daily_limit_minutes: Some(None),
                ..Default::default()
            },
        }),
        now,
        today,
    );
    assert_eq!(relax_to_focus_only.response["ok"], false);

    let delete_app = dispatch_domain_command(
        &mut state,
        IpcCommand::GuardDelete(IdArg {
            id: discord_id.clone(),
        }),
        now,
        today,
    );
    assert_eq!(delete_app.response["ok"], false);

    let disable_site = dispatch_domain_command(
        &mut state,
        IpcCommand::SitesUpdate(UpdateGuardedSiteArgs {
            id: site_id.clone(),
            patch: GuardedSitePatch {
                enabled: Some(false),
                ..Default::default()
            },
        }),
        now,
        today,
    );
    assert_eq!(disable_site.response["ok"], false);

    let delete_site = dispatch_domain_command(
        &mut state,
        IpcCommand::SitesDelete(IdArg { id: site_id }),
        now,
        today,
    );
    assert_eq!(delete_site.response["ok"], false);

    let stop_without_override = dispatch_domain_command(
        &mut state,
        IpcCommand::GuardStopLockdown(StopLockdownArgs {
            emergency_override: false,
        }),
        now,
        today,
    );
    assert_eq!(stop_without_override.response["ok"], false);
    assert!(is_strict_lock(&state));

    let quit_without_force = dispatch_domain_command(
        &mut state,
        IpcCommand::AppQuit(QuitAppArgs { force: false }),
        now,
        today,
    );
    assert_eq!(quit_without_force.response["ok"], false);

    // Strengthening a rule (45m -> 15m -> AlwaysBlock) MUST still succeed:
    let tighten_cap = dispatch_domain_command(
        &mut state,
        IpcCommand::GuardUpdate(UpdateGuardedAppArgs {
            id: discord_id.clone(),
            patch: GuardedAppPatch {
                daily_limit_minutes: Some(Some(15)),
                ..Default::default()
            },
        }),
        now,
        today,
    );
    assert_eq!(tighten_cap.response["ok"], true);
    assert_eq!(
        state
            .guarded_apps
            .iter()
            .find(|a| a.id == discord_id)
            .unwrap()
            .policy,
        AppBlockPolicy::DailyCapMinutes(15)
    );

    let tighten_always = dispatch_domain_command(
        &mut state,
        IpcCommand::GuardUpdate(UpdateGuardedAppArgs {
            id: discord_id.clone(),
            patch: GuardedAppPatch {
                daily_limit_minutes: Some(Some(0)),
                ..Default::default()
            },
        }),
        now,
        today,
    );
    assert_eq!(tighten_always.response["ok"], true);

    // Emergency override unlocks cleanly:
    let override_res = dispatch_domain_command(
        &mut state,
        IpcCommand::GuardStopLockdown(StopLockdownArgs {
            emergency_override: true,
        }),
        now,
        today,
    );
    assert_eq!(override_res.response["ok"], true);
    assert!(!state.lockdown.is_active());
    assert!(check_invariants(&state).is_ok());
}

#[test]
fn riot_active_match_protection_skips_launcher_kill_even_during_lockdown() {
    let now = fixed_time();
    let today = "2026-06-15";
    let mut state = default_state(now, today);
    let riot_id = state
        .guarded_apps
        .iter()
        .find(|a| a.process_name == "riotclientux.exe")
        .unwrap()
        .id
        .clone();

    dispatch_domain_command(
        &mut state,
        IpcCommand::GuardUpdate(UpdateGuardedAppArgs {
            id: riot_id,
            patch: GuardedAppPatch {
                enabled: Some(true),
                ..Default::default()
            },
        }),
        now,
        today,
    );
    dispatch_domain_command(
        &mut state,
        IpcCommand::GuardStartLockdown(StartLockdownArgs {
            duration_minutes: 60,
            strict_mode: true,
        }),
        now,
        today,
    );

    let mut exec = FakeGuardExecutor::new();
    exec.running.insert("riotclientux.exe".into());
    exec.running.insert("valorant-win64-shipping.exe".into());
    exec.running.insert("vgc.exe".into());
    let mut cooldowns = GuardCooldowns::new();

    // Active match running: Riot Client MUST NOT be killed.
    tick_guard(&mut state, &mut exec, 2, now, today, &mut cooldowns);
    assert!(exec.terminated.is_empty());
    assert!(exec.running.contains("riotclientux.exe"));

    // Once match ends, Riot Client IS terminated while vgc.exe remains untouched.
    exec.running.remove("valorant-win64-shipping.exe");
    tick_guard(
        &mut state,
        &mut exec,
        2,
        now + Duration::seconds(2),
        today,
        &mut cooldowns,
    );
    assert_eq!(exec.terminated, vec!["riotclientux.exe"]);
    assert!(exec.running.contains("vgc.exe"));
    assert_eq!(state.daily_stats[today].blocked_attempts, 1);
    assert_eq!(state.recent_blocks.len(), 1);
}

#[test]
fn guard_skips_process_snapshot_when_no_apps_enabled() {
    let now = fixed_time();
    let today = "2026-06-15";
    let mut state = default_state(now, today);
    let mut exec = FakeGuardExecutor::new();
    let mut cooldowns = GuardCooldowns::new();

    // Default apps are all disabled.
    tick_guard(&mut state, &mut exec, 2, now, today, &mut cooldowns);
    assert_eq!(exec.process_queries.get(), 0);
}

#[test]
fn app_daily_cap_accumulates_and_blocks_with_cooldown_dedup() {
    let now = fixed_time();
    let today = "2026-06-15";
    let mut state = default_state(now, today);

    // Add a custom app with 1-minute (60s) daily cap.
    let res = dispatch_domain_command(
        &mut state,
        IpcCommand::GuardAdd(AddGuardedAppArgs {
            name: "Slack".into(),
            process_name: "slack.exe".into(),
            extra_processes: None,
            skip_if_running: None,
            safe_note: None,
            daily_limit_minutes: Some(1),
            block_during_focus: Some(true),
        }),
        now,
        today,
    );
    assert_eq!(res.response["ok"], true);

    let mut exec = FakeGuardExecutor::new();
    let mut cooldowns = GuardCooldowns::new();
    exec.running.insert("slack.exe".into());

    // Simulate 11 ticks of 5s = 55s -> still under 60s limit, not killed.
    for i in 0..11 {
        tick_guard(
            &mut state,
            &mut exec,
            5,
            now + Duration::seconds(i * 5),
            today,
            &mut cooldowns,
        );
    }
    assert!(exec.terminated.is_empty());

    // 12th tick pushes usage to 60s -> terminated & 1 block recorded.
    let t_block = now + Duration::seconds(55);
    tick_guard(&mut state, &mut exec, 5, t_block, today, &mut cooldowns);
    assert_eq!(exec.terminated.len(), 1);
    assert_eq!(state.daily_stats[today].blocked_attempts, 1);

    // Re-opened 3s later: still killed, but deduplicated (cooldown is 8s).
    exec.running.insert("slack.exe".into());
    tick_guard(
        &mut state,
        &mut exec,
        2,
        t_block + Duration::seconds(3),
        today,
        &mut cooldowns,
    );
    assert_eq!(exec.terminated.len(), 2);
    assert_eq!(state.daily_stats[today].blocked_attempts, 1);

    // Re-opened 9s later: killed AND recorded as second attempt.
    exec.running.insert("slack.exe".into());
    tick_guard(
        &mut state,
        &mut exec,
        2,
        t_block + Duration::seconds(9),
        today,
        &mut cooldowns,
    );
    assert_eq!(exec.terminated.len(), 3);
    assert_eq!(state.daily_stats[today].blocked_attempts, 2);
}

#[test]
fn browser_tab_guard_minimizes_browsers_and_ignores_editors() {
    let now = fixed_time();
    let today = "2026-06-15";
    let mut state = default_state(now, today);

    // Start focus timer so enabled default sites (X / YouTube) are actively enforced.
    dispatch_domain_command(
        &mut state,
        IpcCommand::TimerStart(StartTimerArgs::default()),
        now,
        today,
    );

    let mut exec = FakeGuardExecutor::new();
    let mut cooldowns = GuardCooldowns::new();

    // Non-browser window containing "YouTube" in its title MUST NOT be minimized.
    exec.foreground = Some(ForegroundWindow {
        handle: 101,
        process_name: "code.exe".into(),
        title: "youtube-downloader.rs - Visual Studio Code".into(),
    });
    tick_guard(&mut state, &mut exec, 2, now, today, &mut cooldowns);
    assert!(exec.minimized.is_empty());

    // Browser window on YouTube MUST be minimized and recorded.
    exec.foreground = Some(ForegroundWindow {
        handle: 202,
        process_name: "chrome.exe".into(),
        title: "Rust Conf Keynote - YouTube - Google Chrome".into(),
    });
    tick_guard(
        &mut state,
        &mut exec,
        2,
        now + Duration::seconds(2),
        today,
        &mut cooldowns,
    );
    assert_eq!(exec.minimized, vec![202]);
    assert_eq!(state.daily_stats[today].blocked_attempts, 1);
    assert_eq!(state.recent_blocks[0].app_name, "YouTube");
}

#[test]
fn midnight_rollover_resets_daily_tasks_and_app_usage() {
    let now = fixed_time();
    let day1 = "2026-06-15";
    let day2 = "2026-06-16";
    let mut state = default_state(now, day1);

    // Add a recurring daily task with completed sub-steps and mark it completed.
    dispatch_domain_command(
        &mut state,
        IpcCommand::TasksAdd(AddTaskArgs {
            title: "Morning review".into(),
            tag: "routine".into(),
            notes: "Keep it brief\n[x] Check calendar\n- [X] Plan top 3\n[ ] Already open".into(),
            pinned: false,
            daily: true,
        }),
        now,
        day1,
    );
    let daily_id = state.tasks[0].id.clone();
    dispatch_domain_command(
        &mut state,
        IpcCommand::TasksUpdate(UpdateTaskArgs {
            id: daily_id.clone(),
            patch: TaskPatch {
                completed: Some(true),
                ..Default::default()
            },
        }),
        now,
        day1,
    );
    state.guarded_apps[0].used_seconds_today = 1234;

    // Advance into next calendar day.
    let next_day_time = now + Duration::hours(12);
    let tick = tick_timer(&mut state, next_day_time, day2);
    assert!(tick.changed);
    assert!(tick.should_save);
    assert_eq!(state.last_active_date, day2);
    assert_eq!(state.guarded_apps[0].used_seconds_today, 0);

    let daily_task = state.tasks.iter().find(|t| t.id == daily_id).unwrap();
    assert!(!daily_task.completed);
    assert!(daily_task.completed_at.is_none());
    assert_eq!(
        daily_task.notes,
        "Keep it brief\n[ ] Check calendar\n- [ ] Plan top 3\n[ ] Already open"
    );
    assert!(check_invariants(&state).is_ok());
}

#[test]
fn focus_timer_completes_logs_session_and_tracks_task_seconds() {
    let now = fixed_time();
    let today = "2026-06-15";
    let mut state = default_state(now, today);
    let task_id = state.tasks[0].id.clone();

    dispatch_domain_command(
        &mut state,
        IpcCommand::TimerStart(StartTimerArgs {
            task_id: Some(Some(task_id.clone())),
            mode: Some(TimerMode::Focus),
            target_minutes: Some(1),
        }),
        now,
        today,
    );
    assert!(state.timer.running);
    assert_eq!(state.timer.target_seconds, 60);

    for sec in 1..=60 {
        tick_timer(&mut state, now + Duration::seconds(sec), today);
    }

    assert!(!state.timer.running);
    assert_eq!(state.timer.elapsed_seconds, 0);
    assert_eq!(state.sessions.len(), 1);
    assert_eq!(state.sessions[0].duration_seconds, 60);
    assert_eq!(state.sessions[0].task_id.as_deref(), Some(task_id.as_str()));
    assert_eq!(state.daily_stats[today].worked_seconds, 60);
    assert_eq!(state.daily_stats[today].sessions_count, 1);
    assert_eq!(
        state
            .tasks
            .iter()
            .find(|t| t.id == task_id)
            .unwrap()
            .total_seconds,
        60
    );
    assert!(check_invariants(&state).is_ok());
}

#[test]
fn legacy_state_migrations_and_v2_deleted_riot_not_reinserted() {
    let now = fixed_time();
    let today = "2026-06-15";

    let raw = json!({
        "version": 2,
        "lastActiveDate": "2026-06-15",
        "tasks": [],
        "sessions": [],
        "dailyStats": {},
        "timer": {
            "running": true,
            "mode": "focus",
            "activeTaskId": "non-existent-id",
            "elapsedSeconds": 12,
            "targetSeconds": 1500,
            "sessionStartedAt": null,
            "autoLockGuard": true
        },
        "guardedApps": [
            {
                "id": "bad-protected",
                "name": "Vanguard",
                "processName": "vgc.exe",
                "dailyLimitMinutes": 0,
                "usedSecondsToday": 0,
                "enabled": true,
                "blockDuringFocus": true,
                "isRunningNow": true,
                "lastBlockedAt": null
            }
        ],
        "guardedSites": [],
        "lockdown": {
            "active": true,
            "endsAt": null,
            "strictMode": true,
            "durationMinutes": 60
        },
        "settings": {
            "alwaysOnTop": true,
            "opacity": 0.98,
            "compactMode": true,
            "viewMode": "notch",
            "launchOnStartup": false,
            "dailyGoalMinutes": 240,
            "hostsBlockingSynced": false
        },
        "recentBlocks": []
    });

    let mut parsed: AppState = serde_json::from_value(raw).unwrap();
    normalize_loaded_state(&mut parsed, now, today);

    // Illegal/corrupt states normalized cleanly:
    assert!(!parsed.timer.running);
    assert_eq!(parsed.timer.active_task_id, None);
    assert!(!parsed.lockdown.is_active());
    assert_eq!(parsed.settings.opacity, 1.0);
    assert_eq!(parsed.settings.view_mode, ViewMode::Pill);
    // Protected process stripped; Riot Client NOT silently re-inserted on v2:
    assert!(parsed.guarded_apps.is_empty());
    assert!(check_invariants(&parsed).is_ok());

    // Wire serialization preserves compactMode derived from viewMode:
    let serialized = serde_json::to_value(&parsed).unwrap();
    assert_eq!(serialized["settings"]["viewMode"], "pill");
    assert_eq!(serialized["settings"]["compactMode"], true);
    assert_eq!(serialized["lockdown"]["active"], false);
    assert!(serialized["lockdown"]["endsAt"].is_null());
}

#[test]
fn ipc_envelope_deserializes_nullable_patch_fields_precisely() {
    // Explicit null sets dailyLimitMinutes to FocusOnly (Some(None)).
    let set_null: IpcEnvelope = serde_json::from_value(json!({
        "id": 1,
        "method": "guard:update",
        "args": { "id": "app-1", "patch": { "dailyLimitMinutes": null } }
    }))
    .unwrap();
    match set_null.command {
        IpcCommand::GuardUpdate(args) => assert_eq!(args.patch.daily_limit_minutes, Some(None)),
        other => panic!("unexpected command: {other:?}"),
    }

    // Omitted field leaves dailyLimitMinutes untouched (None).
    let omitted: IpcEnvelope = serde_json::from_value(json!({
        "id": 2,
        "method": "guard:update",
        "args": { "id": "app-1", "patch": { "enabled": true } }
    }))
    .unwrap();
    match omitted.command {
        IpcCommand::GuardUpdate(args) => assert_eq!(args.patch.daily_limit_minutes, None),
        other => panic!("unexpected command: {other:?}"),
    }

    // Protected process names are all rejected via guard:add.
    let now = fixed_time();
    let today = "2026-06-15";
    let mut state = default_state(now, today);
    for protected in PROTECTED_PROCESSES {
        let res = dispatch_domain_command(
            &mut state,
            IpcCommand::GuardAdd(AddGuardedAppArgs {
                name: "Test".into(),
                process_name: (*protected).into(),
                extra_processes: None,
                skip_if_running: None,
                safe_note: None,
                daily_limit_minutes: Some(0),
                block_during_focus: Some(true),
            }),
            now,
            today,
        );
        assert_eq!(
            res.response["ok"], false,
            "protected process {protected} was accepted!"
        );
    }

    // Apply sync with active task cleared preserves invariants.
    let remote = default_state(now, today);
    dispatch_domain_command(
        &mut state,
        IpcCommand::TimerConfig(TimerConfigPatch {
            active_task_id: Some(None),
            ..Default::default()
        }),
        now,
        today,
    );
    dispatch_domain_command(
        &mut state,
        IpcCommand::StateApplySync(Box::new(ApplySyncedStateArgs { state: remote })),
        now,
        today,
    );
    assert!(check_invariants(&state).is_ok());

    // Duplicate domain rejected cleanly.
    let dup = dispatch_domain_command(
        &mut state,
        IpcCommand::SitesAdd(AddGuardedSiteArgs {
            name: "X".into(),
            domain: "https://www.X.com/home?foo=bar".into(),
            always_block: false,
        }),
        now,
        today,
    );
    assert_eq!(dup.response["ok"], false);
}

#[test]
fn init_script_wire_contract_deserializes_every_ipc_method() {
    let now = fixed_time();
    let today = "2026-06-15";
    let sample_state = default_state(now, today);

    // Every message mirrors the exact `{ id, method, args }` JSON emitted by `INIT_SCRIPT`.
    let wire_messages = vec![
        json!({ "id": 1, "method": "state:get", "args": {} }),
        json!({ "id": 2, "method": "state:get" }),
        json!({ "id": 3, "method": "tasks:add", "args": { "title": "Ship release", "tag": "work" } }),
        json!({ "id": 4, "method": "tasks:update", "args": { "id": "t1", "patch": { "completed": true } } }),
        json!({ "id": 5, "method": "tasks:delete", "args": { "id": "t1" } }),
        json!({ "id": 6, "method": "tasks:reorder", "args": { "id": "t1", "direction": "up" } }),
        json!({ "id": 7, "method": "tasks:reorder-list", "args": { "orderedIds": ["t1", "t2"] } }),
        json!({ "id": 8, "method": "timer:start", "args": {} }),
        json!({ "id": 9, "method": "timer:start", "args": { "taskId": "t1", "mode": "focus", "targetMinutes": 25 } }),
        json!({ "id": 10, "method": "timer:pause", "args": {} }),
        json!({ "id": 11, "method": "timer:stop-and-log", "args": {} }),
        json!({ "id": 12, "method": "timer:reset", "args": {} }),
        json!({ "id": 13, "method": "timer:config", "args": { "activeTaskId": null, "autoLockGuard": true } }),
        json!({ "id": 14, "method": "guard:running-apps", "args": {} }),
        json!({ "id": 15, "method": "guard:add", "args": { "name": "Slack", "processName": "slack.exe", "dailyLimitMinutes": null, "blockDuringFocus": true } }),
        json!({ "id": 16, "method": "guard:update", "args": { "id": "a1", "patch": { "enabled": true, "dailyLimitMinutes": 0 } } }),
        json!({ "id": 17, "method": "guard:delete", "args": { "id": "a1" } }),
        json!({ "id": 18, "method": "sites:add", "args": { "name": "", "domain": "news.ycombinator.com", "alwaysBlock": false } }),
        json!({ "id": 19, "method": "sites:update", "args": { "id": "s1", "patch": { "alwaysBlock": true } } }),
        json!({ "id": 20, "method": "sites:delete", "args": { "id": "s1" } }),
        json!({ "id": 21, "method": "sites:sync-hosts", "args": { "mode": "apply" } }),
        json!({ "id": 22, "method": "guard:start-lockdown", "args": { "durationMinutes": 60, "strictMode": true } }),
        json!({ "id": 23, "method": "guard:stop-lockdown", "args": {} }),
        json!({ "id": 24, "method": "settings:update", "args": { "alwaysOnTop": false, "opacity": 0.9 } }),
        json!({ "id": 25, "method": "window:set-view-mode", "args": { "mode": "pill" } }),
        json!({ "id": 26, "method": "window:set-mini-expanded", "args": { "expanded": true } }),
        json!({ "id": 34, "method": "window:get-mini-placement", "args": {} }),
        json!({ "id": 27, "method": "window:hide-to-tray", "args": {} }),
        json!({ "id": 28, "method": "window:drag", "args": {} }),
        json!({ "id": 29, "method": "app:quit", "args": { "force": false } }),
        json!({ "id": 30, "method": "app:open-data-folder", "args": {} }),
        json!({ "id": 35, "method": "agent-api:control", "args": "status" }),
        json!({ "id": 31, "method": "sync:get-config", "args": {} }),
        json!({ "id": 32, "method": "sync:set-config", "args": { "config": { "serverUrl": "https://focused-api.christianw.dev", "email": null, "sessionToken": null, "csrfToken": null, "deviceId": "dev-1", "revision": 0, "lastSyncedAt": null } } }),
        json!({ "id": 33, "method": "state:apply-sync", "args": { "state": sample_state } }),
    ];

    for msg in wire_messages {
        let parsed: Result<IpcEnvelope, _> = serde_json::from_value(msg.clone());
        assert!(
            parsed.is_ok(),
            "failed to deserialize INIT_SCRIPT IPC message {msg}: {:?}",
            parsed.err()
        );
    }

    // Also verify StateApplySync clears remote `isRunningNow` flags.
    let mut local = default_state(now, today);
    let mut remote = default_state(now, today);
    remote.guarded_apps[0].is_running_now = true;
    dispatch_domain_command(
        &mut local,
        IpcCommand::StateApplySync(Box::new(ApplySyncedStateArgs { state: remote })),
        now,
        today,
    );
    assert!(local.guarded_apps.iter().all(|a| !a.is_running_now));
}

#[test]
fn mini_drawer_opens_upward_when_near_bottom_and_pins_bottom_edge() {
    use focused::domain::geometry::{
        compute_mini_popup_bounds, preferred_mini_drawer_direction, MiniDrawerDirection, PixelRect,
        WorkArea,
    };

    let work = WorkArea {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1040,
    };
    let target_w = 344;
    let collapsed_h = 64;
    let popup_h = 168;
    let overlap = 4;
    let expanded_h = collapsed_h + popup_h - overlap;
    let pad = 8;

    // 1. Pill near top of screen opens DOWNWARD directly below the pill.
    let top_pill = PixelRect {
        x: 1500,
        y: 40,
        width: target_w,
        height: collapsed_h,
    };
    assert_eq!(
        preferred_mini_drawer_direction(top_pill, work, collapsed_h, expanded_h, pad),
        MiniDrawerDirection::Down
    );
    let (down_pos, down_dir) =
        compute_mini_popup_bounds(top_pill, work, target_w, popup_h, overlap, pad);
    assert_eq!(down_dir, MiniDrawerDirection::Down);
    assert_eq!(down_pos, (1500, top_pill.y + collapsed_h - overlap));

    // 2. Pill near bottom of screen opens UPWARD directly above the pill without moving the pill.
    let bottom_pill = PixelRect {
        x: 1500,
        y: 968,
        width: target_w,
        height: collapsed_h,
    };
    assert_eq!(
        preferred_mini_drawer_direction(bottom_pill, work, collapsed_h, expanded_h, pad),
        MiniDrawerDirection::Up
    );

    let ((up_x, up_y), up_dir) =
        compute_mini_popup_bounds(bottom_pill, work, target_w, popup_h, overlap, pad);
    assert_eq!(up_dir, MiniDrawerDirection::Up);
    assert_eq!(up_x, 1500);
    assert_eq!(up_y + popup_h - overlap, bottom_pill.y);

    // 3. Pill parked completely flush against the taskbar opens cleanly above the pill.
    let flush_pill = PixelRect {
        x: 1500,
        y: work.bottom - collapsed_h,
        width: target_w,
        height: collapsed_h,
    };
    let ((flush_x, flush_y), flush_dir) =
        compute_mini_popup_bounds(flush_pill, work, target_w, popup_h, overlap, pad);
    assert_eq!(flush_dir, MiniDrawerDirection::Up);
    assert_eq!(flush_x, 1500);
    assert_eq!(flush_y + popup_h - overlap, flush_pill.y);
}

#[test]
fn strict_lockdown_survives_duplicate_starts_and_remote_rule_replacement() {
    let now = fixed_time();
    let today = "2026-06-15";
    let mut state = default_state(now, today);
    state.guarded_apps[0].enabled = true;
    for (duration_minutes, strict_mode) in [(60, true), (5, false)] {
        dispatch_domain_command(
            &mut state,
            IpcCommand::GuardStartLockdown(StartLockdownArgs {
                duration_minutes,
                strict_mode,
            }),
            now,
            today,
        );
    }
    assert!(is_strict_lock(&state));
    assert_eq!(state.lockdown.duration_minutes, 60);
    let mut remote = state.clone();
    remote.guarded_apps.clear();
    remote.guarded_sites.clear();
    remote.timer.auto_lock_guard = false;
    remote.tasks[0].title = "Synced task".into();
    let before = state.clone();
    dispatch_domain_command(
        &mut state,
        IpcCommand::StateApplySync(Box::new(ApplySyncedStateArgs { state: remote })),
        now,
        today,
    );
    assert_eq!(state.guarded_apps, before.guarded_apps);
    assert_eq!(state.guarded_sites, before.guarded_sites);
    assert!(state.timer.auto_lock_guard);
    assert_eq!(state.tasks[0].title, "Synced task");
}

#[test]
fn sync_uses_the_snapshot_date_for_recurring_tasks_and_usage() {
    let now = fixed_time();
    let today = "2026-06-15";
    for (local_date, remote_date, stale) in
        [("2026-06-14", today, false), (today, "2026-06-14", true)]
    {
        let mut state = default_state(now, local_date);
        let mut remote = default_state(now, remote_date);
        remote.guarded_apps[0].used_seconds_today = 300;
        remote.tasks[0].daily = true;
        remote.tasks[0].completed = true;
        remote.tasks[0].notes = "[x] Review".into();
        dispatch_domain_command(
            &mut state,
            IpcCommand::StateApplySync(Box::new(ApplySyncedStateArgs { state: remote })),
            now,
            today,
        );
        assert_eq!(state.last_active_date, today);
        assert_eq!(state.tasks[0].completed, !stale);
        assert_eq!(
            state.tasks[0].notes,
            if stale { "[ ] Review" } else { "[x] Review" }
        );
        assert_eq!(
            state.guarded_apps[0].used_seconds_today,
            if stale { 0 } else { 300 }
        );
    }
}

#[test]
fn switching_tasks_splits_sessions_without_double_counting() {
    let now = fixed_time();
    let today = "2026-06-15";
    let mut s = default_state(now, today);
    let a = s.tasks[0].id.clone();
    let b = s.tasks[1].id.clone();
    dispatch_domain_command(
        &mut s,
        IpcCommand::TimerStart(Default::default()),
        now,
        today,
    );
    for i in 1..=8 {
        tick_timer(&mut s, now + Duration::seconds(i), today);
    }
    let switch_at = now + Duration::seconds(8);
    dispatch_domain_command(
        &mut s,
        IpcCommand::TimerStart(StartTimerArgs {
            task_id: Some(Some(b.clone())),
            ..Default::default()
        }),
        switch_at,
        today,
    );
    assert!(s.timer.running);
    assert_eq!(s.timer.elapsed_seconds, 0);
    assert_eq!(s.timer.session_started_at, Some(switch_at.to_rfc3339()));
    assert_eq!(s.sessions[0].task_id.as_ref(), Some(&a));
    assert_eq!(s.sessions[0].duration_seconds, 8);
    for i in 9..=15 {
        tick_timer(&mut s, now + Duration::seconds(i), today);
    }
    let end = now + Duration::seconds(15);
    dispatch_domain_command(&mut s, IpcCommand::TimerPause, end, today);
    let select = |id| {
        IpcCommand::TimerConfig(TimerConfigPatch {
            active_task_id: Some(id),
            ..Default::default()
        })
    };
    dispatch_domain_command(&mut s, select(Some(b.clone())), end, today);
    assert_eq!(s.timer.elapsed_seconds, 7, "same task must resume");
    dispatch_domain_command(&mut s, select(None), end, today);
    assert!(!s.timer.running);
    assert_eq!(s.timer.active_task_id, None);
    assert_eq!(s.timer.elapsed_seconds, 0);
    assert_eq!(s.sessions.len(), 2);
    assert_eq!(s.sessions[0].task_id.as_ref(), Some(&b));
    assert_eq!(s.sessions[0].duration_seconds, 7);
    assert_eq!(s.tasks[0].today_seconds, 8);
    assert_eq!(s.tasks[1].today_seconds, 7);
    assert_eq!(s.daily_stats[today].worked_seconds, 15);
    assert_eq!(s.daily_stats[today].sessions_count, 2);
    tick_timer(&mut s, end + Duration::days(1), "2026-06-16");
    assert_eq!(s.tasks[0].total_seconds, 8);
    assert_eq!(s.tasks[1].total_seconds, 7);
    assert!(s.tasks.iter().all(|t| t.today_seconds == 0));
}

#[test]
fn finishing_or_deleting_a_task_never_transfers_elapsed_time() {
    let now = fixed_time();
    let today = "2026-06-15";
    for delete in [false, true] {
        let mut s = default_state(now, today);
        let id = s.tasks[0].id.clone();
        s.tasks[2].pinned = true;
        let next = s.tasks[2].id.clone();
        dispatch_domain_command(
            &mut s,
            IpcCommand::TimerStart(Default::default()),
            now,
            today,
        );
        for i in 1..=6 {
            tick_timer(&mut s, now + Duration::seconds(i), today);
        }
        let command = if delete {
            IpcCommand::TasksDelete(IdArg { id: id.clone() })
        } else {
            IpcCommand::TasksUpdate(UpdateTaskArgs {
                id: id.clone(),
                patch: TaskPatch {
                    completed: Some(true),
                    ..Default::default()
                },
            })
        };
        dispatch_domain_command(&mut s, command, now + Duration::seconds(6), today);
        assert_eq!(s.sessions[0].task_id.as_ref(), Some(&id));
        assert_eq!(s.timer.active_task_id.as_ref(), Some(&next));
        assert!(!s.timer.running);
        assert_eq!(s.timer.elapsed_seconds, 0);
        // A late click in a second window cannot revive this task.
        dispatch_domain_command(
            &mut s,
            IpcCommand::TimerStart(StartTimerArgs {
                task_id: Some(Some(id)),
                ..Default::default()
            }),
            now + Duration::seconds(7),
            today,
        );
        assert!(!s.timer.running);
        assert_eq!(s.timer.active_task_id, Some(next));
    }
}

#[test]
fn scheduled_tasks_reopen_only_after_crossing_a_selected_day() {
    use focused::domain::state::ensure_today_rollover;
    let now = fixed_time();
    let friday = "2026-06-19";
    let mut s = default_state(now, friday);
    let id = s.tasks[0].id.clone();
    let set_days = |mask| {
        serde_json::from_value::<IpcEnvelope>(json!({
            "id":1,"method":"tasks:update","args":{"id":id,"patch":{"repeatDays":mask}}
        }))
        .unwrap()
        .command
    };
    dispatch_domain_command(&mut s, set_days(1), now, friday);
    s.tasks[0].completed = true;
    s.tasks[0].completed_at = Some(now.to_rfc3339());
    s.tasks[0].notes = "Notes\n[x] First".into();
    let mut saved: AppState = serde_json::from_value(serde_json::to_value(&s).unwrap()).unwrap();
    ensure_today_rollover(&mut saved, "2026-06-21");
    assert!(saved.tasks[0].completed);
    assert!(saved.tasks[0].notes.contains("[x]"));
    // Closed all Monday. Tuesday's launch still catches Monday's reset.
    normalize_loaded_state(&mut saved, now, "2026-06-23");
    assert!(!saved.tasks[0].completed);
    assert_eq!(saved.tasks[0].completed_at, None);
    assert_eq!(saved.tasks[0].notes, "Notes\n[ ] First");
    saved.tasks[0].completed = true;
    assert!(!ensure_today_rollover(&mut saved, "2026-06-23"));
    assert!(saved.tasks[0].completed);
    ensure_today_rollover(&mut saved, "2027-01-01");
    assert!(!saved.tasks[0].completed);

    dispatch_domain_command(&mut s, set_days(127), now, friday);
    assert!(s.tasks[0].daily);
    assert!(serde_json::to_value(&s.tasks[0])
        .unwrap()
        .get("repeatDays")
        .is_none());
    dispatch_domain_command(&mut s, set_days(0), now, friday);
    assert!(!s.tasks[0].daily);
    ensure_today_rollover(&mut s, "2026-06-30");
    assert!(s.tasks[0].completed);
}

#[test]
fn sync_cannot_reassign_a_paused_session_to_another_task() {
    let now = fixed_time();
    let today = "2026-06-15";
    let mut s = default_state(now, today);
    let original = s.tasks[0].id.clone();
    s.timer.elapsed_seconds = 20;
    s.timer.session_started_at = Some(now.to_rfc3339());
    s.tasks[0].total_seconds = 20;
    s.tasks[0].today_seconds = 20;
    let mut remote = s.clone();
    remote.timer.active_task_id = Some(s.tasks[1].id.clone());
    dispatch_domain_command(
        &mut s,
        IpcCommand::StateApplySync(Box::new(ApplySyncedStateArgs {
            state: remote.clone(),
        })),
        now,
        today,
    );
    assert_eq!(s.timer.active_task_id.as_ref(), Some(&original));
    assert_eq!(s.timer.elapsed_seconds, 20);
    remote.tasks.remove(0);
    dispatch_domain_command(
        &mut s,
        IpcCommand::StateApplySync(Box::new(ApplySyncedStateArgs { state: remote })),
        now,
        today,
    );
    assert_eq!(s.timer.elapsed_seconds, 0);
    assert_eq!(s.sessions[0].task_id.as_ref(), Some(&original));
    assert_eq!(s.sessions[0].duration_seconds, 20);
}

#[test]
fn project_folders_round_trip_and_legacy_tasks_land_in_inbox() {
    let today = "2026-01-01";
    let now = Utc.with_ymd_and_hms(2026, 1, 1, 12, 0, 0).unwrap();
    let mut legacy = json!(default_state(now, today));
    legacy.as_object_mut().unwrap().remove("projects");
    legacy.as_object_mut().unwrap().remove("selectedProjectId");
    for task in legacy["tasks"].as_array_mut().unwrap() {
        task.as_object_mut().unwrap().remove("projectId");
    }
    let mut state: AppState = serde_json::from_value(legacy).unwrap();
    assert!(state.tasks.iter().all(|t| t.project_id.is_empty()));
    let dispatch = |state: &mut AppState, method: &str, args: serde_json::Value| {
        let env: IpcEnvelope =
            serde_json::from_value(json!({"id":1,"method":method,"args":args})).unwrap();
        dispatch_domain_command(state, env.command, now, today);
    };
    dispatch(
        &mut state,
        "projects:edit",
        json!({"op":"create","name":"Launch"}),
    );
    let project = state.selected_project_id.clone();
    assert!(!project.is_empty());
    dispatch(
        &mut state,
        "projects:edit",
        json!({"op":"addList","name":"In review"}),
    );
    dispatch(
        &mut state,
        "tasks:add",
        json!({"title":"Check copy","tag":"In review"}),
    );
    let task = state.tasks[0].clone();
    assert_eq!(task.project_id, project);
    assert_eq!(state.projects[1].lists, ["In review"]);
    let mut loaded: AppState = serde_json::from_value(json!(state)).unwrap();
    assert_eq!(loaded, state);
    dispatch(
        &mut loaded,
        "projects:edit",
        json!({"op":"move","task":task.id,"project":""}),
    );
    assert!(loaded.tasks[0].project_id.is_empty());
    assert!(loaded.tasks[0].tag.is_empty());
    dispatch(
        &mut loaded,
        "projects:edit",
        json!({"op":"select","id":"missing"}),
    );
    assert_eq!(loaded.selected_project_id, project);
}

#[test]
fn project_management_protects_inbox_and_preserves_tasks_and_running_timer() {
    let today = "2026-01-01";
    let now = Utc.with_ymd_and_hms(2026, 1, 1, 12, 0, 0).unwrap();
    let mut state = default_state(now, today);
    let edit = |s: &mut AppState, args: serde_json::Value| {
        let env: IpcEnvelope =
            serde_json::from_value(json!({"id":1,"method":"projects:edit","args":args})).unwrap();
        dispatch_domain_command(s, env.command, now, today);
    };
    edit(&mut state, json!({"op":"create","name":"Work"}));
    let id = state.selected_project_id.clone();
    edit(&mut state, json!({"op":"addList","name":"Design"}));
    for name in ["  ", " iNbOx "] {
        edit(&mut state, json!({"op":"rename","id":id,"name":name}));
    }
    edit(&mut state, json!({"op":"rename","id":"","name":"Other"}));
    edit(&mut state, json!({"op":"delete","id":""}));
    assert_eq!(state.projects[0].name, "Inbox");
    assert_eq!(state.projects[1].name, "Work");
    edit(
        &mut state,
        json!({"op":"rename","id":id,"name":"  Studio  "}),
    );
    assert_eq!(state.projects[1].name, "Studio");
    assert_eq!(state.projects[1].lists, ["Design"]);
    assert_eq!(state.selected_project_id, id);
    state.tasks[0].notes = "Keep me".into();
    state.tasks[0].total_seconds = 350;
    state.tasks[1].completed = true;
    let original = state.tasks.clone();
    state.tasks[0].project_id = id.clone();
    state.tasks[1].project_id = id.clone();
    state.timer.active_task_id = Some(state.tasks[0].id.clone());
    state.timer.running = true;
    state.timer.session_started_at = Some(now.to_rfc3339());
    let timer = state.timer.clone();
    edit(&mut state, json!({"op":"delete","id":id}));
    assert!(state.selected_project_id.is_empty());
    assert_eq!(state.projects.len(), 1);
    assert_eq!(state.tasks, original);
    assert_eq!(state.timer, timer);
    let loaded: AppState = serde_json::from_value(json!(state)).unwrap();
    assert_eq!(loaded, state);
}

#[test]
fn board_drop_moves_and_reorders_only_peers_in_one_save() {
    use focused::domain::ipc::{ProjectEdit, SideEffect};
    let today = "2026-06-15";
    let now = Utc.with_ymd_and_hms(2026, 6, 15, 12, 0, 0).unwrap();
    let mut state = default_state(now, today);
    let pinned = state.tasks[0].clone();
    let original = state.tasks[1].clone();
    let other = state.tasks[2].clone();
    let place = |s: &mut AppState, before: Option<String>| {
        dispatch_domain_command(
            s,
            IpcCommand::Project(ProjectEdit::Place {
                task: other.id.clone(),
                tag: original.tag.clone(),
                before,
            }),
            now,
            today,
        )
    };
    let result = place(&mut state, Some(original.id.clone()));
    assert_eq!(result.effects, vec![SideEffect::SaveState]);
    state = serde_json::from_value(json!(state)).unwrap();
    assert_eq!(state.tasks[0], pinned);
    assert_eq!(state.tasks[1].id, other.id);
    assert_eq!(state.tasks[1].tag, original.tag);
    assert!(state.projects[0].lists.contains(&other.tag));
    place(&mut state, None);
    assert_eq!(state.tasks[1].id, original.id);
    assert_eq!(state.tasks[2].id, other.id);
    dispatch_domain_command(
        &mut state,
        IpcCommand::Project(ProjectEdit::Create {
            name: "Elsewhere".into(),
        }),
        now,
        today,
    );
    let unchanged = state.clone();
    place(&mut state, Some(original.id.clone()));
    assert_eq!(state, unchanged);
}

#[test]
fn switching_projects_preserves_a_live_session_and_its_time() {
    use focused::domain::ipc::ProjectEdit;
    let today = "2026-06-15";
    let now = Utc.with_ymd_and_hms(2026, 6, 15, 12, 0, 0).unwrap();
    let mut state = default_state(now, today);
    let owner = state.tasks[0].id.clone();
    dispatch_domain_command(
        &mut state,
        IpcCommand::TimerStart(StartTimerArgs::default()),
        now,
        today,
    );
    tick_timer(&mut state, now + Duration::seconds(10), today);
    let timer = state.timer.clone();
    dispatch_domain_command(
        &mut state,
        IpcCommand::Project(ProjectEdit::Create {
            name: "Another project".into(),
        }),
        now,
        today,
    );
    dispatch_domain_command(
        &mut state,
        IpcCommand::TasksAdd(AddTaskArgs {
            title: "Other work".into(),
            ..Default::default()
        }),
        now,
        today,
    );
    assert_eq!(state.timer, timer);
    assert_eq!(state.timer.active_task_id.as_ref(), Some(&owner));
    assert_eq!(state.tasks[0].total_seconds, 0);
    assert!(state.sessions.is_empty());
}

#[test]
fn daily_reset_leaves_markdown_code_blocks_untouched() {
    let notes = "~~~md\n[x] example\n~~~\n[x] actual";
    assert_eq!(
        focused::domain::state::reset_daily_task_notes(notes),
        "~~~md\n[x] example\n~~~\n[ ] actual"
    );
}

#[test]
fn desktop_sync_contract_round_trips_and_applies_projects() {
    let wire: serde_json::Value =
        serde_json::from_str(include_str!("../../shared/sync-state.json")).unwrap();
    let remote: AppState = serde_json::from_value(wire.clone()).unwrap();
    assert_eq!(serde_json::to_value(&remote).unwrap(), wire);
    let now = fixed_time();
    let day = remote.last_active_date.clone();
    let mut state = default_state(now, &day);
    let expected = remote.clone();
    dispatch_domain_command(
        &mut state,
        IpcCommand::StateApplySync(Box::new(ApplySyncedStateArgs { state: remote })),
        now,
        &day,
    );
    assert_eq!(state.projects, expected.projects);
    assert_eq!(state.tasks, expected.tasks);
    // A valid local selection stays local even when another device is on Work.
    assert!(state.selected_project_id.is_empty());
}

#[test]
fn unix_protected_processes_and_browsers_are_recognized() {
    use focused::domain::validation::{is_browser_process, match_blocked_site};

    for proc_name in [
        "hyprland",
        "hyprland.exe",
        "systemd",
        "waybar",
        "launchd",
        "windowserver",
        "focused",
        "webkitwebprocess",
    ] {
        assert!(
            is_protected(proc_name),
            "expected {proc_name} to be protected"
        );
    }

    let state = default_state(fixed_time(), "2026-06-15");
    for browser in ["chromium", "brave-browser", "firefox", "zen-bin", "safari"] {
        assert!(
            is_browser_process(browser),
            "expected {browser} to be recognized as a browser"
        );
        let fg = ForegroundWindow {
            handle: 42,
            process_name: browser.into(),
            title: "Home / X".into(),
        };
        assert!(
            match_blocked_site(&fg, &state.guarded_sites).is_some(),
            "expected Tab Guard to match {browser}"
        );
    }
}
