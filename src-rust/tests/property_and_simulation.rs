use chrono::{Duration, TimeZone, Utc};
use focused::domain::guard::{
    is_strict_lock, tick_guard, tick_timer, GuardCooldowns, GuardExecutor,
};
use focused::domain::invariants::check_invariants;
use focused::domain::ipc::{
    dispatch_domain_command, AddGuardedAppArgs, AddGuardedSiteArgs, AddTaskArgs, GuardedAppPatch,
    GuardedSitePatch, IdArg, IpcCommand, QuitAppArgs, ReorderTasksListArgs, SetViewModeArgs,
    SettingsPatch, StartLockdownArgs, StartTimerArgs, StopLockdownArgs, TaskPatch,
    UpdateGuardedAppArgs, UpdateGuardedSiteArgs, UpdateTaskArgs,
};
use focused::domain::models::{AppSettings, LockdownState, ViewMode};
use focused::domain::state::default_state;
use focused::domain::validation::{
    is_protected, is_safe_hosts_domain, validate_domain, validate_process_name, ForegroundWindow,
    PROTECTED_PROCESSES,
};
use proptest::prelude::*;
use serde_json::json;
use std::collections::HashSet;

// ---------------------------------------------------------------------------
// Property-Based Tests (proptest)
// ---------------------------------------------------------------------------

proptest! {
    #[test]
    fn prop_validate_process_never_accepts_protected_variants(
        idx in 0usize..PROTECTED_PROCESSES.len(),
        prefix in "[ \t\"']{0,3}",
        suffix in "[ \t\"']{0,3}",
        uppercase in any::<bool>(),
    ) {
        let base = PROTECTED_PROCESSES[idx];
        let cased = if uppercase { base.to_uppercase() } else { base.to_string() };
        let input = format!("{prefix}{cased}{suffix}");
        prop_assert!(
            validate_process_name(&input).is_err(),
            "protected process variant {:?} must never be accepted",
            input
        );
    }

    #[test]
    fn prop_validate_process_output_always_safe_and_normalized(raw in "\\PC{0,100}") {
        if let Ok(norm) = validate_process_name(&raw) {
            prop_assert!(norm.ends_with(".exe"));
            prop_assert!(norm.len() >= 5 && norm.len() <= 85);
            prop_assert_eq!(&norm, &norm.to_lowercase());
            prop_assert!(!is_protected(&norm));
        }
    }

    #[test]
    fn prop_validate_domain_never_allows_hosts_injection(raw in "\\PC{0,120}") {
        if let Ok((domain, variants)) = validate_domain(&raw) {
            prop_assert!(is_safe_hosts_domain(&domain));
            prop_assert!(!variants.is_empty());
            for v in variants {
                prop_assert!(is_safe_hosts_domain(&v));
                prop_assert!(!v.chars().any(|c| c.is_whitespace() || c == '#' || c == '/'));
            }
        }
    }

    #[test]
    fn prop_lockdown_wire_never_produces_illegal_state(
        active in any::<bool>(),
        ends_at in proptest::option::of("[a-zA-Z0-9:+-]{0,30}"),
        strict_mode in any::<bool>(),
        duration_minutes in 0u64..2000,
    ) {
        let wire = json!({
            "active": active,
            "endsAt": ends_at,
            "strictMode": strict_mode,
            "durationMinutes": duration_minutes,
        });
        let parsed: LockdownState = serde_json::from_value(wire).unwrap();
        let round_trip = serde_json::to_value(&parsed).unwrap();

        let rt_active = round_trip["active"].as_bool().unwrap();
        let rt_ends_is_some = !round_trip["endsAt"].is_null();
        prop_assert_eq!(rt_active, rt_ends_is_some);
        let rt_dur = round_trip["durationMinutes"].as_u64().unwrap();
        prop_assert!((5..=720).contains(&rt_dur));
    }

    #[test]
    fn prop_settings_wire_compact_mode_always_matches_view_mode(
        compact_mode in any::<bool>(),
        view_mode in proptest::option::of(prop_oneof![
            Just("full".to_string()),
            Just("pill".to_string()),
            Just("notch".to_string()),
            Just("garbage".to_string()),
        ]),
        opacity in -2.0f64..3.0f64,
        daily_goal_minutes in 0u64..5000,
    ) {
        let wire = json!({
            "alwaysOnTop": true,
            "opacity": opacity,
            "compactMode": compact_mode,
            "viewMode": view_mode,
            "launchOnStartup": false,
            "dailyGoalMinutes": daily_goal_minutes,
            "hostsBlockingSynced": false,
        });
        let parsed: AppSettings = serde_json::from_value(wire).unwrap();
        let rt = serde_json::to_value(&parsed).unwrap();
        let rt_view = rt["viewMode"].as_str().unwrap();
        let rt_compact = rt["compactMode"].as_bool().unwrap();
        prop_assert!(rt_view == "full" || rt_view == "pill");
        prop_assert_eq!(rt_compact, rt_view != "full");
        let rt_op = rt["opacity"].as_f64().unwrap();
        prop_assert!((0.75..=1.0).contains(&rt_op));
    }

    #[test]
    fn prop_reorder_list_preserves_task_set_and_produces_dense_order(
        task_count in 1usize..12,
        subset_indices in proptest::collection::vec(0usize..15, 0..15),
    ) {
        let now = Utc.with_ymd_and_hms(2026, 6, 15, 10, 0, 0).unwrap();
        let today = "2026-06-15";
        let mut state = default_state(now, today);
        state.tasks.clear();
        state.timer.active_task_id = None;

        for i in 0..task_count {
            dispatch_domain_command(
                &mut state,
                IpcCommand::TasksAdd(AddTaskArgs {
                    title: format!("Task {i}"),
                    ..Default::default()
                }),
                now,
                today,
            );
        }

        let before_ids: HashSet<String> = state.tasks.iter().map(|t| t.id.clone()).collect();
        let ordered_ids: Vec<String> = subset_indices
            .into_iter()
            .filter_map(|i| state.tasks.get(i).map(|t| t.id.clone()))
            .collect();

        dispatch_domain_command(
            &mut state,
            IpcCommand::TasksReorderList(ReorderTasksListArgs { ordered_ids }),
            now,
            today,
        );

        let after_ids: HashSet<String> = state.tasks.iter().map(|t| t.id.clone()).collect();
        prop_assert_eq!(before_ids, after_ids);
        let orders: Vec<i64> = state.tasks.iter().map(|t| t.order).collect();
        let expected: Vec<i64> = (0..task_count as i64).collect();
        prop_assert_eq!(orders, expected);
        prop_assert!(check_invariants(&state).is_ok());
    }
}

// ---------------------------------------------------------------------------
// Seeded Deterministic Simulation Testing (DST)
// ---------------------------------------------------------------------------

struct SimRng(u64);

impl SimRng {
    fn new(seed: u64) -> Self {
        Self(seed.max(1))
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }

    fn gen_range(&mut self, upper: usize) -> usize {
        (self.next_u64() as usize) % upper
    }

    fn gen_bool(&mut self) -> bool {
        (self.next_u64() & 1) == 1
    }
}

struct SimOsExecutor {
    running: HashSet<String>,
    foreground: Option<ForegroundWindow>,
    seed: u64,
    step: usize,
}

impl GuardExecutor for SimOsExecutor {
    fn running_process_names(&self) -> HashSet<String> {
        self.running.clone()
    }

    fn terminate_process_by_name(&mut self, process_name: &str) -> bool {
        assert!(
            !is_protected(process_name),
            "DST seed={} step={}: attempted to terminate protected process '{}'",
            self.seed,
            self.step,
            process_name
        );
        if process_name == "riotclientux.exe" {
            assert!(
                !self.running.contains("valorant-win64-shipping.exe")
                    && !self.running.contains("league of legends.exe"),
                "DST seed={} step={}: killed Riot Client while an active match was running!",
                self.seed,
                self.step
            );
        }
        self.running.remove(process_name)
    }

    fn foreground_window(&self) -> Option<ForegroundWindow> {
        self.foreground.clone()
    }

    fn minimize_window(&mut self, _handle: usize) {
        self.foreground = None;
    }
}

#[test]
fn deterministic_simulation_preserves_all_safety_and_state_invariants() {
    const SEEDS: u64 = 50;
    const STEPS_PER_SEED: usize = 400;

    let candidate_procs = [
        "discord.exe",
        "steam.exe",
        "riotclientux.exe",
        "valorant-win64-shipping.exe",
        "vgc.exe",
        "explorer.exe",
        "slack.exe",
        "spotify.exe",
    ];

    for seed in 1..=SEEDS {
        let mut rng = SimRng::new(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15));
        let mut now = Utc.with_ymd_and_hms(2026, 6, 15, 23, 50, 0).unwrap();
        let mut today = now.format("%Y-%m-%d").to_string();
        let mut state = default_state(now, &today);
        let mut cooldowns = GuardCooldowns::new();
        let mut os = SimOsExecutor {
            running: HashSet::from(["vgc.exe".to_string(), "explorer.exe".to_string()]),
            foreground: None,
            seed,
            step: 0,
        };

        for step in 0..STEPS_PER_SEED {
            os.step = step;
            let strict_before = is_strict_lock(&state);
            let action = rng.gen_range(20);

            match action {
                0..=2 => {
                    // Advance simulated clock by 1..=120s (crosses midnight & lockdown expiry).
                    let jump = (rng.gen_range(120) + 1) as i64;
                    now += Duration::seconds(jump);
                    today = now.format("%Y-%m-%d").to_string();
                    tick_timer(&mut state, now, &today);
                }
                3..=5 => {
                    // Mutate simulated OS process table & foreground window, then run GuardTick.
                    let proc = candidate_procs[rng.gen_range(candidate_procs.len())];
                    if rng.gen_bool() {
                        os.running.insert(proc.to_string());
                    } else if proc != "vgc.exe" && proc != "explorer.exe" {
                        os.running.remove(proc);
                    }
                    os.foreground = if rng.gen_bool() {
                        Some(ForegroundWindow {
                            handle: step + 1,
                            process_name: if rng.gen_bool() {
                                "chrome.exe".into()
                            } else {
                                "code.exe".into()
                            },
                            title: if rng.gen_bool() {
                                "Home / X - Chrome".into()
                            } else {
                                "focused - main.rs".into()
                            },
                        })
                    } else {
                        None
                    };
                    let delta = (rng.gen_range(5) + 1) as u64;
                    tick_guard(&mut state, &mut os, delta, now, &today, &mut cooldowns);
                }
                6 => {
                    dispatch_domain_command(
                        &mut state,
                        IpcCommand::TasksAdd(AddTaskArgs {
                            title: format!("Sim task {step}"),
                            tag: if rng.gen_bool() {
                                "work".into()
                            } else {
                                "".into()
                            },
                            notes: "[x] Substep 1".into(),
                            pinned: rng.gen_bool(),
                            daily: rng.gen_bool(),
                        }),
                        now,
                        &today,
                    );
                }
                7 => {
                    if let Some(t) = state.tasks.get(rng.gen_range(state.tasks.len().max(1))) {
                        let id = t.id.clone();
                        dispatch_domain_command(
                            &mut state,
                            IpcCommand::TasksUpdate(UpdateTaskArgs {
                                id,
                                patch: TaskPatch {
                                    completed: Some(rng.gen_bool()),
                                    pinned: Some(rng.gen_bool()),
                                    ..Default::default()
                                },
                            }),
                            now,
                            &today,
                        );
                    }
                }
                8 => {
                    if let Some(t) = state.tasks.get(rng.gen_range(state.tasks.len().max(1))) {
                        let id = t.id.clone();
                        dispatch_domain_command(
                            &mut state,
                            IpcCommand::TasksDelete(IdArg { id }),
                            now,
                            &today,
                        );
                    }
                }
                9 => {
                    let cmd = match rng.gen_range(4) {
                        0 => IpcCommand::TimerStart(StartTimerArgs::default()),
                        1 => IpcCommand::TimerPause,
                        2 => IpcCommand::TimerStopAndLog,
                        _ => IpcCommand::TimerReset,
                    };
                    dispatch_domain_command(&mut state, cmd, now, &today);
                }
                10 => {
                    // Attempt to add random or adversarial processes (including protected ones).
                    let proc = candidate_procs[rng.gen_range(candidate_procs.len())];
                    let res = dispatch_domain_command(
                        &mut state,
                        IpcCommand::GuardAdd(AddGuardedAppArgs {
                            name: proc.to_string(),
                            process_name: proc.to_string(),
                            extra_processes: None,
                            skip_if_running: None,
                            safe_note: None,
                            daily_limit_minutes: match rng.gen_range(3) {
                                0 => None,
                                1 => Some(0),
                                _ => Some(15),
                            },
                            block_during_focus: Some(true),
                        }),
                        now,
                        &today,
                    );
                    if is_protected(proc) {
                        assert_eq!(
                            res.response["ok"], false,
                            "DST seed={seed} step={step}: protected process {proc} accepted"
                        );
                    }
                }
                11 => {
                    // Attempt to disable or weaken an app rule — MUST fail during strict lockdown.
                    if !state.guarded_apps.is_empty() {
                        let idx = rng.gen_range(state.guarded_apps.len());
                        let id = state.guarded_apps[idx].id.clone();
                        let res = dispatch_domain_command(
                            &mut state,
                            IpcCommand::GuardUpdate(UpdateGuardedAppArgs {
                                id,
                                patch: GuardedAppPatch {
                                    enabled: Some(false),
                                    ..Default::default()
                                },
                            }),
                            now,
                            &today,
                        );
                        if strict_before {
                            assert_eq!(
                                res.response["ok"], false,
                                "DST seed={seed} step={step}: disabled app rule during strict lockdown"
                            );
                        }
                    }
                }
                12 => {
                    // Attempt to delete an app rule — MUST fail during strict lockdown.
                    if !state.guarded_apps.is_empty() {
                        let idx = rng.gen_range(state.guarded_apps.len());
                        let id = state.guarded_apps[idx].id.clone();
                        let res = dispatch_domain_command(
                            &mut state,
                            IpcCommand::GuardDelete(IdArg { id }),
                            now,
                            &today,
                        );
                        if strict_before {
                            assert_eq!(
                                res.response["ok"], false,
                                "DST seed={seed} step={step}: deleted app rule during strict lockdown"
                            );
                        }
                    }
                }
                13 => {
                    // Attempt to disable or delete a site rule — MUST fail during strict lockdown.
                    if !state.guarded_sites.is_empty() {
                        let idx = rng.gen_range(state.guarded_sites.len());
                        let id = state.guarded_sites[idx].id.clone();
                        let res = if rng.gen_bool() {
                            dispatch_domain_command(
                                &mut state,
                                IpcCommand::SitesUpdate(UpdateGuardedSiteArgs {
                                    id,
                                    patch: GuardedSitePatch {
                                        enabled: Some(false),
                                        ..Default::default()
                                    },
                                }),
                                now,
                                &today,
                            )
                        } else {
                            dispatch_domain_command(
                                &mut state,
                                IpcCommand::SitesDelete(IdArg { id }),
                                now,
                                &today,
                            )
                        };
                        if strict_before {
                            assert_eq!(
                                res.response["ok"], false,
                                "DST seed={seed} step={step}: weakened/deleted site during strict lockdown"
                            );
                        }
                    }
                }
                14 => {
                    let domain = match rng.gen_range(3) {
                        0 => "news.ycombinator.com",
                        1 => "bad domain\n0.0.0.0 evil.com",
                        _ => "instagram.com",
                    };
                    dispatch_domain_command(
                        &mut state,
                        IpcCommand::SitesAdd(AddGuardedSiteArgs {
                            name: "".into(),
                            domain: domain.into(),
                            always_block: rng.gen_bool(),
                        }),
                        now,
                        &today,
                    );
                }
                15 => {
                    dispatch_domain_command(
                        &mut state,
                        IpcCommand::GuardStartLockdown(StartLockdownArgs {
                            duration_minutes: (rng.gen_range(60) + 5) as u64,
                            strict_mode: rng.gen_bool(),
                        }),
                        now,
                        &today,
                    );
                }
                16 => {
                    let override_flag = rng.gen_range(5) == 0;
                    let res = dispatch_domain_command(
                        &mut state,
                        IpcCommand::GuardStopLockdown(StopLockdownArgs {
                            emergency_override: override_flag,
                        }),
                        now,
                        &today,
                    );
                    if strict_before && !override_flag {
                        assert_eq!(
                            res.response["ok"], false,
                            "DST seed={seed} step={step}: stopped strict lockdown without override"
                        );
                    }
                }
                17 => {
                    let res = dispatch_domain_command(
                        &mut state,
                        IpcCommand::AppQuit(QuitAppArgs { force: false }),
                        now,
                        &today,
                    );
                    if strict_before {
                        assert_eq!(
                            res.response["ok"], false,
                            "DST seed={seed} step={step}: allowed non-forced quit during strict lockdown"
                        );
                    }
                }
                18 => {
                    dispatch_domain_command(
                        &mut state,
                        IpcCommand::SettingsUpdate(SettingsPatch {
                            always_on_top: Some(rng.gen_bool()),
                            opacity: Some(0.5 + (rng.gen_range(100) as f64) / 100.0),
                            daily_goal_minutes: Some(rng.gen_range(1200) as u64),
                            launch_on_startup: Some(rng.gen_bool()),
                        }),
                        now,
                        &today,
                    );
                }
                _ => {
                    let mode = if rng.gen_bool() {
                        ViewMode::Full
                    } else {
                        ViewMode::Pill
                    };
                    dispatch_domain_command(
                        &mut state,
                        IpcCommand::WindowSetViewMode(SetViewModeArgs { mode }),
                        now,
                        &today,
                    );
                }
            }

            if let Err(err) = check_invariants(&state) {
                panic!("DST invariant violated at seed={seed} step={step}: {err}");
            }
        }
    }
}
