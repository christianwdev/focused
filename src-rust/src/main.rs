#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
fn main() {
    eprintln!("Focused desktop binary targets Windows, Linux, and macOS. Run `cargo test --lib` to test the cross-platform domain core.");
}

#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
mod agent_api;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
mod bridge;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
mod platform;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
mod store;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
mod tray;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
mod updater;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
mod window;
#[cfg(all(windows, test))]
mod window_smoke;

#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use bridge::{
    build_mini_drawer_webview, build_webview, handle_ipc_message, push_mini_drawer_state,
    push_mini_placement, push_state_json_to_webview, push_window_opacity, resolve_ipc,
    ShellContext,
};
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use chrono::Utc;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use focused::domain::guard::{
    is_guard_engaged, is_strict_lock, tick_guard, tick_timer, GuardCooldowns,
};
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use focused::domain::ipc::{dispatch_domain_command, IpcCommand, SideEffect};
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use focused::domain::models::AppState;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use serde_json::json;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use std::time::Instant;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use tao::event::{Event, StartCause, WindowEvent};
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use tao::event_loop::{ControlFlow, EventLoopBuilder};
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use tray::TrayController;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use window::{
    build_main_window, build_mini_drawer_window, install_panic_hook, show_and_focus,
    spawn_hotkey_thread, spawn_ticker_thread, toggle_visibility, WindowGeometry,
};

#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
#[derive(Debug)]
pub enum UserEvent {
    Ipc {
        from_drawer: bool,
        raw: String,
    },
    AgentWrite(Box<agent_api::workspace::Pending>),
    UpdatePrepared {
        req_id: u64,
        result: Result<std::process::ChildStdin, &'static str>,
    },
    HideMiniDrawer(u64),
    TimerTick,
    GuardTick,
    ShowMainWindow,
    ToggleVisibility,
    TrayToggleVisible,
    TrayToggleCompact,
    TrayToggleTop,
    TrayToggleTimer,
    TrayQuit,
    HostsSyncResult {
        req_id: u64,
        ok: bool,
        message: Option<String>,
        error: Option<String>,
        synced: Option<bool>,
    },
}

#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
pub(crate) fn lock_state(state: &Arc<Mutex<AppState>>) -> MutexGuard<'_, AppState> {
    state.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
fn main() {
    install_panic_hook();
    platform::init_process();

    if !platform::acquire_single_instance_or_focus() {
        return;
    }

    let initial = match store::load_state() {
        Ok(state) => state,
        Err(err) => {
            store::log_error("load_state", &err);
            platform::show_load_error(&err);
            return;
        }
    };
    let state = Arc::new(Mutex::new(initial));
    let mut event_loop_builder = EventLoopBuilder::<UserEvent>::with_user_event();
    platform::configure_event_loop(&mut event_loop_builder);
    let event_loop = event_loop_builder.build();
    let proxy = event_loop.create_proxy();
    platform::start_instance_listener(proxy.clone());

    let writes = proxy.clone();
    let mut agent_api = agent_api::AgentApi::new(47831, move |pending| {
        let _ = writes.send_event(UserEvent::AgentWrite(pending));
    });

    let (init_mode, init_top, init_opacity, init_locked) = {
        let s = lock_state(&state);
        (
            s.settings.view_mode,
            s.settings.always_on_top,
            s.settings.opacity,
            is_guard_engaged(&s),
        )
    };

    let window = build_main_window(&event_loop, init_mode, init_top, init_opacity, init_locked);
    let main_window_id = window.id();
    let webview = build_webview(&window, proxy.clone());

    let drawer_window = build_mini_drawer_window(&window, &event_loop, init_top, init_opacity);
    let drawer_webview = build_mini_drawer_webview(&drawer_window, proxy.clone());

    push_window_opacity(&webview, init_opacity);
    push_window_opacity(&drawer_webview, init_opacity);

    window.set_visible(true);
    window.set_focus();

    let mut tray_ctrl = TrayController::new();
    spawn_hotkey_thread(proxy.clone());
    spawn_ticker_thread(proxy.clone());

    let mut last_guard_instant = Instant::now();
    let mut guard_cooldowns = GuardCooldowns::new();
    let mut guard_executor = platform::new_guard_executor();
    let mut geometry = WindowGeometry::new();
    let mut updating = false;

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::NewEvents(StartCause::Init) => {
                let s = lock_state(&state);
                tray_ctrl.init(proxy.clone(), &s);
            }

            Event::WindowEvent {
                window_id,
                event: WindowEvent::CloseRequested,
                ..
            } => {
                geometry.hide_mini_drawer_now(&drawer_window);
                let dir = geometry.current_mini_direction(&window);
                push_mini_drawer_state(&webview, false, dir);
                push_mini_drawer_state(&drawer_webview, false, dir);
                if window_id == main_window_id {
                    platform::hide_to_tray(&window);
                }
            }

            Event::WindowEvent {
                window_id,
                event: WindowEvent::Moved(_),
                ..
            } if window_id == main_window_id => {
                let view_mode = lock_state(&state).settings.view_mode;
                if geometry.is_mini_expanded() {
                    geometry.hide_mini_drawer_now(&drawer_window);
                    let dir = geometry.current_mini_direction(&window);
                    push_mini_drawer_state(&webview, false, dir);
                    push_mini_drawer_state(&drawer_webview, false, dir);
                    push_mini_placement(&webview, dir);
                } else if let Some(dir) = geometry.sync_moved_mini_direction(&window, view_mode) {
                    push_mini_placement(&webview, dir);
                    push_mini_drawer_state(&drawer_webview, false, dir);
                }
            }

            Event::UserEvent(UserEvent::HideMiniDrawer(gen)) => {
                geometry.finish_delayed_hide(gen, &drawer_window);
            }

            Event::UserEvent(UserEvent::ShowMainWindow) => {
                show_and_focus(&window);
            }

            Event::UserEvent(UserEvent::ToggleVisibility | UserEvent::TrayToggleVisible) => {
                geometry.hide_mini_drawer_now(&drawer_window);
                let dir = geometry.current_mini_direction(&window);
                push_mini_drawer_state(&webview, false, dir);
                push_mini_drawer_state(&drawer_webview, false, dir);
                toggle_visibility(&window);
            }

            Event::UserEvent(UserEvent::TrayToggleCompact) => {
                let (state_json, compact_dir) = {
                    let mut s = lock_state(&state);
                    let next_mode = s.settings.view_mode.toggled();
                    s.settings.view_mode = next_mode;
                    geometry.apply_mode(&window, &drawer_window, next_mode);
                    let dir = geometry.current_mini_direction(&window);
                    store::save_state(&s);
                    (
                        serde_json::to_string(&*s).ok(),
                        (next_mode.is_compact(), dir),
                    )
                };
                push_mini_drawer_state(&webview, false, compact_dir.1);
                push_mini_drawer_state(&drawer_webview, false, compact_dir.1);
                if compact_dir.0 {
                    push_mini_placement(&webview, compact_dir.1);
                }
                if let Some(json_str) = state_json {
                    push_state_json_to_webview(&webview, &json_str);
                    push_state_json_to_webview(&drawer_webview, &json_str);
                }
            }

            Event::UserEvent(UserEvent::TrayToggleTop) => {
                let (top, state_json) = {
                    let mut s = lock_state(&state);
                    s.settings.always_on_top = !s.settings.always_on_top;
                    store::save_state(&s);
                    (s.settings.always_on_top, serde_json::to_string(&*s).ok())
                };
                platform::set_pinned(&window, &drawer_window, top);
                if let Some(json_str) = state_json {
                    push_state_json_to_webview(&webview, &json_str);
                    push_state_json_to_webview(&drawer_webview, &json_str);
                }
            }

            Event::UserEvent(UserEvent::TrayToggleTimer) => {
                let state_json = {
                    let mut s = lock_state(&state);
                    let cmd = if s.timer.running {
                        IpcCommand::TimerPause
                    } else {
                        IpcCommand::TimerStart(Default::default())
                    };
                    let outcome =
                        dispatch_domain_command(&mut s, cmd, Utc::now(), &store::today_key());
                    for effect in outcome.effects {
                        match effect {
                            SideEffect::SaveState => store::save_state(&s),
                            SideEffect::SyncTray => tray_ctrl.update(&s),
                            SideEffect::TriggerGuardTick => {
                                let _ = proxy.send_event(UserEvent::GuardTick);
                            }
                            _ => {}
                        }
                    }
                    serde_json::to_string(&*s).ok()
                };
                if let Some(json_str) = state_json {
                    push_state_json_to_webview(&webview, &json_str);
                    push_state_json_to_webview(&drawer_webview, &json_str);
                }
            }

            Event::UserEvent(UserEvent::TrayQuit) => {
                let s = lock_state(&state);
                if !is_strict_lock(&s) {
                    geometry.hide_mini_drawer_now(&drawer_window);
                    store::save_state(&s);
                    *control_flow = ControlFlow::Exit;
                }
            }

            Event::UserEvent(UserEvent::TimerTick) => {
                let state_json = {
                    let mut s = lock_state(&state);
                    let tick = tick_timer(&mut s, Utc::now(), &store::today_key());
                    if tick.should_save {
                        store::save_state(&s);
                    }
                    if tick.changed {
                        tray_ctrl.update(&s);
                        serde_json::to_string(&*s).ok()
                    } else {
                        None
                    }
                };
                if let Some(json_str) = state_json {
                    push_state_json_to_webview(&webview, &json_str);
                    push_state_json_to_webview(&drawer_webview, &json_str);
                }
            }

            Event::UserEvent(UserEvent::GuardTick) => {
                let now_inst = Instant::now();
                let delta = now_inst
                    .duration_since(last_guard_instant)
                    .as_secs()
                    .clamp(1, 5);
                last_guard_instant = now_inst;

                let state_json = {
                    let mut s = lock_state(&state);
                    let changed = tick_guard(
                        &mut s,
                        &mut guard_executor,
                        delta,
                        Utc::now(),
                        &store::today_key(),
                        &mut guard_cooldowns,
                    );
                    if changed {
                        store::save_state(&s);
                        tray_ctrl.update(&s);
                        serde_json::to_string(&*s).ok()
                    } else {
                        None
                    }
                };
                if let Some(json_str) = state_json {
                    push_state_json_to_webview(&webview, &json_str);
                    push_state_json_to_webview(&drawer_webview, &json_str);
                }
            }

            Event::UserEvent(UserEvent::HostsSyncResult {
                req_id,
                ok,
                message,
                error,
                synced,
            }) => {
                let (resp, state_json) = {
                    let mut s = lock_state(&state);
                    if let Some(val) = synced {
                        s.settings.hosts_blocking_synced = val;
                        store::save_state(&s);
                    }
                    let resp = json!({
                        "ok": ok,
                        "message": message,
                        "error": error,
                        "state": &*s,
                    });
                    (resp, serde_json::to_string(&*s).ok())
                };
                resolve_ipc(&webview, req_id, &resp);
                if let Some(json_str) = state_json {
                    push_state_json_to_webview(&webview, &json_str);
                    push_state_json_to_webview(&drawer_webview, &json_str);
                }
            }

            Event::UserEvent(UserEvent::UpdatePrepared { req_id, result }) => {
                updating = false;
                let state = lock_state(&state);
                let approval = result.and_then(|pipe| {
                    updater::approve(pipe, &state, &agent_api, store::try_save_state)
                });
                if let Err(error) = approval {
                    resolve_ipc(&webview, req_id, &json!({ "error": error }));
                } else {
                    geometry.hide_mini_drawer_now(&drawer_window);
                    *control_flow = ControlFlow::Exit;
                }
            }
            Event::UserEvent(UserEvent::AgentWrite(pending)) => {
                agent_api.apply(*pending, &state, store::try_save_state, |s| {
                    tray_ctrl.update(s);
                    if let Ok(json) = serde_json::to_string(s) {
                        push_state_json_to_webview(&webview, &json);
                        push_state_json_to_webview(&drawer_webview, &json);
                    }
                });
            }
            Event::UserEvent(UserEvent::Ipc { from_drawer, raw }) => {
                let caller_webview = if from_drawer {
                    &drawer_webview
                } else {
                    &webview
                };
                let mut ctx = ShellContext {
                    updating: &mut updating,
                    agent_api: &mut agent_api,
                    state: &state,
                    window: &window,
                    webview: &webview,
                    drawer_window: &drawer_window,
                    drawer_webview: &drawer_webview,
                    caller_webview,
                    tray_ctrl: &mut tray_ctrl,
                    geometry: &mut geometry,
                    proxy: &proxy,
                    control_flow,
                };
                handle_ipc_message(&raw, &mut ctx);
            }

            _ => {}
        }
    });
}
