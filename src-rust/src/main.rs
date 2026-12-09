#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(windows))]
fn main() {
    eprintln!("Focused desktop binary targets Windows. Run `cargo test --lib` to test the cross-platform domain core.");
}

#[cfg(windows)]
mod store;
#[cfg(windows)]
mod tray;
#[cfg(windows)]
mod win32;

#[cfg(windows)]
use chrono::Utc;
#[cfg(windows)]
use focused::domain::guard::{
    is_guard_engaged, is_strict_lock, tick_guard, tick_timer, GuardCooldowns,
};
#[cfg(windows)]
use focused::domain::ipc::{
    dispatch_domain_command, HostsSyncMode, IpcCommand, IpcEnvelope, SideEffect,
};
#[cfg(windows)]
use focused::domain::models::{AppState, ViewMode};
#[cfg(windows)]
use serde_json::{json, Value};
#[cfg(windows)]
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
#[cfg(windows)]
use std::time::{Duration as StdDuration, Instant};
#[cfg(windows)]
use tao::dpi::{LogicalPosition, LogicalSize, PhysicalSize};
#[cfg(windows)]
use tao::event::{Event, StartCause, WindowEvent};
#[cfg(windows)]
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
#[cfg(windows)]
use tao::platform::windows::{WindowBuilderExtWindows, WindowExtWindows};
#[cfg(windows)]
use tao::window::{Icon as TaoIcon, Window, WindowBuilder};
#[cfg(windows)]
use tray::TrayController;
#[cfg(windows)]
use win32::Win32GuardExecutor;
#[cfg(windows)]
use windows_sys::Win32::Foundation::HWND;
#[cfg(windows)]
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, MOD_CONTROL, MOD_SHIFT};
#[cfg(windows)]
use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};
#[cfg(windows)]
use wry::{http::Response, WebView, WebViewBuilder};

#[cfg(windows)]
include!(concat!(env!("OUT_DIR"), "/embedded_assets.rs"));

#[cfg(windows)]
const FULL_DEFAULT_W: f64 = 420.0;
#[cfg(windows)]
const FULL_DEFAULT_H: f64 = 680.0;
#[cfg(windows)]
const MINI_W: f64 = 344.0;
#[cfg(windows)]
const MINI_H_COLLAPSED: f64 = 64.0;
#[cfg(windows)]
const MINI_H_EXPANDED: f64 = 220.0;

#[cfg(windows)]
#[derive(Debug)]
pub enum UserEvent {
    Ipc(String),
    TimerTick,
    GuardTick,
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

#[cfg(windows)]
const INIT_SCRIPT: &str = r#"
(function () {
  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();

  window.__lockinResolve = function (id, payload) {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    entry.resolve(payload);
  };

  window.__lockinPushState = function (state) {
    for (const cb of listeners) {
      try { cb(state); } catch (e) {}
    }
  };

  function call(method, args) {
    return new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, { resolve });
      window.ipc.postMessage(JSON.stringify({ id, method, args: args ?? {} }));
    });
  }

  // Native Win32 frameless dragging on titlebar & compact pill
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('button, input, select, textarea, a, [data-no-drag]')) return;
    if (target.closest('.titlebar, .mini-hero')) {
      e.preventDefault();
      window.ipc.postMessage(JSON.stringify({ id: 0, method: 'window:drag', args: {} }));
    }
  }, true);

  window.lockin = {
    getState: () => call('state:get'),
    onStateUpdate: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    addTask: (payload) => call('tasks:add', payload),
    updateTask: (id, patch) => call('tasks:update', { id, patch }),
    deleteTask: (id) => call('tasks:delete', { id }),
    reorderTask: (id, direction) => call('tasks:reorder', { id, direction }),
    reorderTasksList: (orderedIds) => call('tasks:reorder-list', { orderedIds }),

    startTimer: (payload) => call('timer:start', payload || {}),
    pauseTimer: () => call('timer:pause'),
    stopAndLogTimer: () => call('timer:stop-and-log'),
    resetTimer: () => call('timer:reset'),
    setTimerConfig: (patch) => call('timer:config', patch),

    getRunningApps: () => call('guard:running-apps'),
    addGuardedApp: (payload) => call('guard:add', payload),
    updateGuardedApp: (id, patch) => call('guard:update', { id, patch }),
    deleteGuardedApp: (id) => call('guard:delete', { id }),

    addGuardedSite: (payload) => call('sites:add', payload),
    updateGuardedSite: (id, patch) => call('sites:update', { id, patch }),
    deleteGuardedSite: (id) => call('sites:delete', { id }),
    syncHostsBlock: (mode) => call('sites:sync-hosts', { mode }),

    startLockdown: (payload) => call('guard:start-lockdown', payload),
    stopLockdown: (payload) => call('guard:stop-lockdown', payload || {}),

    updateSettings: (patch) => call('settings:update', patch),
    setViewMode: (mode) => call('window:set-view-mode', { mode }),
    setMiniExpanded: (expanded) => call('window:set-mini-expanded', { expanded: Boolean(expanded) }),
    minimizeToTray: () => call('window:hide-to-tray'),
    quitApp: (force) => call('app:quit', { force: Boolean(force) }),
    openDataFolder: () => call('app:open-data-folder'),
    getSyncConfig: () => call('sync:get-config'),
    setSyncConfig: (config) => call('sync:set-config', { config }),
    applySyncedState: (state) => call('state:apply-sync', { state }),
  };
})();
"#;

#[cfg(windows)]
fn lock_state(state: &Arc<Mutex<AppState>>) -> MutexGuard<'_, AppState> {
    state.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(windows)]
fn push_state_json_to_webview(webview: &WebView, json_str: &str) {
    let js = format!("window.__lockinPushState && window.__lockinPushState({json_str});");
    let _ = webview.evaluate_script(&js);
}

#[cfg(windows)]
fn resolve_ipc(webview: &WebView, id: u64, payload: &Value) {
    if id == 0 {
        return;
    }
    if let Ok(json_str) = serde_json::to_string(payload) {
        let js = format!("window.__lockinResolve && window.__lockinResolve({id}, {json_str});");
        let _ = webview.evaluate_script(&js);
    }
}

#[cfg(windows)]
fn spawn_hotkey_thread(proxy: EventLoopProxy<UserEvent>) {
    std::thread::spawn(move || {
        // SAFETY: `RegisterHotKey` and `GetMessageW` operate exclusively on this dedicated
        // thread's message queue with a stack-allocated zero-initialized `MSG`.
        unsafe {
            // Ctrl + Shift + K (0x4B)
            if RegisterHotKey(std::ptr::null_mut(), 1, MOD_CONTROL | MOD_SHIFT, 0x4B) != 0 {
                let mut msg: MSG = std::mem::zeroed();
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                    if msg.message == WM_HOTKEY && msg.wParam == 1 {
                        let _ = proxy.send_event(UserEvent::ToggleVisibility);
                    }
                }
            }
        }
    });
}

#[cfg(windows)]
fn spawn_ticker_thread(proxy: EventLoopProxy<UserEvent>) {
    std::thread::spawn(move || {
        let mut ticks: u64 = 0;
        loop {
            std::thread::sleep(StdDuration::from_secs(1));
            ticks += 1;
            if proxy.send_event(UserEvent::TimerTick).is_err() {
                break;
            }
            if ticks.is_multiple_of(2) && proxy.send_event(UserEvent::GuardTick).is_err() {
                break;
            }
        }
    });
}

#[cfg(windows)]
fn initial_window_position(window: &Window, w: f64, mode: ViewMode) -> LogicalPosition<f64> {
    if let Some(monitor) = window
        .primary_monitor()
        .or_else(|| window.current_monitor())
    {
        let scale = monitor.scale_factor();
        let size = monitor.size().to_logical::<f64>(scale);
        let pos = monitor.position().to_logical::<f64>(scale);
        return match mode {
            ViewMode::Full => LogicalPosition::new(
                (pos.x + size.width - w - 24.0).max(pos.x + 16.0),
                (pos.y + 32.0).max(pos.y + 16.0),
            ),
            ViewMode::Pill => LogicalPosition::new(
                (pos.x + size.width - w - 16.0).max(pos.x + 10.0),
                pos.y + 12.0,
            ),
        };
    }
    LogicalPosition::new(120.0, 60.0)
}

#[cfg(windows)]
fn mode_dimensions(mode: ViewMode) -> (f64, f64) {
    match mode {
        ViewMode::Pill => (MINI_W, MINI_H_COLLAPSED),
        ViewMode::Full => (FULL_DEFAULT_W, FULL_DEFAULT_H),
    }
}

#[cfg(windows)]
fn apply_window_mode_bounds(
    window: &Window,
    hwnd: HWND,
    next_mode: ViewMode,
    full_sz: &mut PhysicalSize<u32>,
    mini_expanded: &mut bool,
) {
    let next_is_full = next_mode == ViewMode::Full;
    if !next_is_full {
        *full_sz = window.inner_size();
    }

    let scale = window.scale_factor();
    let (target_w, target_h) = if !next_is_full {
        *mini_expanded = false;
        (
            (MINI_W * scale).round() as i32,
            (MINI_H_COLLAPSED * scale).round() as i32,
        )
    } else if full_sz.width >= 340 && full_sz.height >= 420 {
        (full_sz.width as i32, full_sz.height as i32)
    } else {
        (
            (FULL_DEFAULT_W * scale).round() as i32,
            (FULL_DEFAULT_H * scale).round() as i32,
        )
    };

    let target_pos = if !next_is_full {
        // Shrinking to top-left ALWAYS stays inside the monitor -> SWP_NOMOVE (zero DWM tear!)
        None
    } else {
        win32::compute_top_left_safe_pos(hwnd, target_w, target_h)
    };
    win32::set_window_bounds_async(hwnd, target_pos, target_w, target_h);
}

#[cfg(windows)]
fn main() {
    std::panic::set_hook(Box::new(|info| {
        let crash_path = store::data_file_path().with_file_name("crash.log");
        let entry = format!("[{}] PANIC: {}\n", store::now_iso(), info);
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&crash_path)
        {
            use std::io::Write;
            let _ = f.write_all(entry.as_bytes());
        }
    }));

    win32::set_app_user_model_id("Focused.Desktop.App");

    if !win32::acquire_single_instance_or_focus() {
        return;
    }

    let state = Arc::new(Mutex::new(store::load_state()));
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let (init_mode, init_top, init_opacity, init_locked) = {
        let s = lock_state(&state);
        (
            s.settings.view_mode,
            s.settings.always_on_top,
            s.settings.opacity,
            is_guard_engaged(&s),
        )
    };

    let (w_rgba, iw, ih) = tray::generate_rgba_icon(init_locked);
    let window_icon = TaoIcon::from_rgba(w_rgba.clone(), iw, ih).ok();
    let taskbar_icon = TaoIcon::from_rgba(w_rgba, iw, ih).ok();
    let (init_w, init_h) = mode_dimensions(init_mode);
    let init_is_full = init_mode == ViewMode::Full;

    let window = WindowBuilder::new()
        .with_title("Focused")
        .with_decorations(false)
        .with_transparent(true)
        .with_undecorated_shadow(false)
        .with_resizable(init_is_full)
        .with_always_on_top(init_top)
        .with_inner_size(LogicalSize::new(init_w, init_h))
        .with_min_inner_size(LogicalSize::new(MINI_W, MINI_H_COLLAPSED))
        .with_window_icon(window_icon)
        .with_taskbar_icon(taskbar_icon)
        .with_visible(false)
        .build(&event_loop)
        .expect("build window");

    let pos = initial_window_position(&window, init_w, init_mode);
    window.set_outer_position(pos);

    let hwnd = window.hwnd() as HWND;
    win32::set_window_opacity(hwnd, init_opacity);

    let ipc_proxy = proxy.clone();
    let webview = WebViewBuilder::new()
        .with_transparent(true)
        .with_initialization_script(INIT_SCRIPT)
        .with_custom_protocol("focused".into(), move |_id, request| {
            let path = request.uri().path().trim_start_matches('/');
            let file_path = if path.is_empty() { "index.html" } else { path };
            let builder = Response::builder();
            let resp = if let Some((bytes, mime)) = get_asset(file_path) {
                builder
                    .header("Content-Type", mime)
                    .body(bytes.to_vec().into())
            } else {
                builder.status(404).body(Vec::<u8>::new().into())
            };
            resp.unwrap_or_else(|_| Response::new(Vec::<u8>::new().into()))
        })
        .with_ipc_handler(move |req| {
            let _ = ipc_proxy.send_event(UserEvent::Ipc(req.body().to_string()));
        })
        .with_url("http://focused.localhost/index.html")
        .build(&window)
        .expect("build webview");

    window.set_visible(true);
    window.set_focus();

    let mut tray_ctrl = TrayController::new();
    spawn_hotkey_thread(proxy.clone());
    spawn_ticker_thread(proxy.clone());

    let mut last_guard_instant = Instant::now();
    let mut guard_cooldowns = GuardCooldowns::new();
    let mut guard_executor = Win32GuardExecutor;
    let mut full_saved_size = PhysicalSize::new(0u32, 0u32);
    let mut mini_expanded = false;

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::NewEvents(StartCause::Init) => {
                let s = lock_state(&state);
                tray_ctrl.init(proxy.clone(), &s);
            }

            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                window.set_visible(false);
            }

            Event::UserEvent(UserEvent::ToggleVisibility | UserEvent::TrayToggleVisible) => {
                if window.is_visible() && window.is_focused() {
                    window.set_visible(false);
                } else {
                    window.set_visible(true);
                    window.set_minimized(false);
                    window.set_focus();
                }
            }

            Event::UserEvent(UserEvent::TrayToggleCompact) => {
                let state_json = {
                    let mut s = lock_state(&state);
                    let next_mode = s.settings.view_mode.toggled();
                    s.settings.view_mode = next_mode;
                    apply_window_mode_bounds(
                        &window,
                        hwnd,
                        next_mode,
                        &mut full_saved_size,
                        &mut mini_expanded,
                    );
                    store::save_state(&s);
                    serde_json::to_string(&*s).ok()
                };
                if let Some(json_str) = state_json {
                    push_state_json_to_webview(&webview, &json_str);
                }
            }

            Event::UserEvent(UserEvent::TrayToggleTop) => {
                let state_json = {
                    let mut s = lock_state(&state);
                    s.settings.always_on_top = !s.settings.always_on_top;
                    window.set_always_on_top(s.settings.always_on_top);
                    store::save_state(&s);
                    serde_json::to_string(&*s).ok()
                };
                if let Some(json_str) = state_json {
                    push_state_json_to_webview(&webview, &json_str);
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
                    let outcome = dispatch_domain_command(&mut s, cmd, Utc::now(), &store::today_key());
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
                }
            }

            Event::UserEvent(UserEvent::TrayQuit) => {
                let s = lock_state(&state);
                if !is_strict_lock(&s) {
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
                }
            }

            Event::UserEvent(UserEvent::Ipc(raw)) => {
                let envelope = match serde_json::from_str::<IpcEnvelope>(&raw) {
                    Ok(env) => env,
                    Err(err) => {
                        store::log_error("ipc:deserialize", &err);
                        return;
                    }
                };

                match envelope.command {
                    IpcCommand::WindowDrag => {
                        if window.drag_window().is_err() {
                            win32::start_window_drag(hwnd);
                        }
                    }

                    IpcCommand::GuardRunningApps => {
                        let apps = win32::list_visible_apps();
                        let val = serde_json::to_value(apps).unwrap_or_else(|_| Value::Array(vec![]));
                        resolve_ipc(&webview, envelope.id, &val);
                    }

                    IpcCommand::SyncGetConfig => {
                        let cfg = store::load_sync_config();
                        let val = serde_json::to_value(&cfg).unwrap_or(Value::Null);
                        resolve_ipc(&webview, envelope.id, &val);
                    }

                    IpcCommand::SyncSetConfig(args) => {
                        let mut cfg = args.config;
                        if cfg.device_id.trim().is_empty() {
                            cfg.device_id = store::load_sync_config().device_id;
                        }
                        store::save_sync_config(&cfg);
                        let val = serde_json::to_value(&cfg).unwrap_or(Value::Null);
                        resolve_ipc(&webview, envelope.id, &val);
                    }

                    IpcCommand::SitesSyncHosts(args) => {
                        let (strict, domains) = {
                            let s = lock_state(&state);
                            let strict = is_strict_lock(&s);
                            let domains: Vec<String> = match args.mode {
                                HostsSyncMode::Apply => s
                                    .guarded_sites
                                    .iter()
                                    .filter(|site| site.enabled)
                                    .flat_map(|site| site.domains.clone())
                                    .collect(),
                                HostsSyncMode::Clear => Vec::new(),
                            };
                            (strict, domains)
                        };

                        if args.mode == HostsSyncMode::Clear && strict {
                            let s = lock_state(&state);
                            resolve_ipc(
                                &webview,
                                envelope.id,
                                &json!({
                                    "ok": false,
                                    "error": "Strict Lockdown is active — cannot clear hosts block until it ends.",
                                    "state": &*s
                                }),
                            );
                            return;
                        }

                        let req_id = envelope.id;
                        let p = proxy.clone();
                        std::thread::spawn(move || match win32::sync_hosts_file(&domains) {
                            Ok(m) => {
                                let _ = p.send_event(UserEvent::HostsSyncResult {
                                    req_id,
                                    ok: true,
                                    message: Some(m),
                                    error: None,
                                    synced: Some(!domains.is_empty()),
                                });
                            }
                            Err(e) => {
                                let _ = p.send_event(UserEvent::HostsSyncResult {
                                    req_id,
                                    ok: false,
                                    message: None,
                                    error: Some(e),
                                    synced: None,
                                });
                            }
                        });
                    }

                    domain_cmd => {
                        // Serialize state before releasing MutexGuard so WebView2 COM calls never hold the lock.
                        let (response, state_json_opt) = {
                            let mut s = lock_state(&state);
                            let outcome = dispatch_domain_command(
                                &mut s,
                                domain_cmd,
                                Utc::now(),
                                &store::today_key(),
                            );

                            for effect in outcome.effects {
                                match effect {
                                    SideEffect::SaveState => store::save_state(&s),
                                    SideEffect::SyncTray => tray_ctrl.update(&s),
                                    SideEffect::TriggerGuardTick => {
                                        let _ = proxy.send_event(UserEvent::GuardTick);
                                    }
                                    SideEffect::SetAlwaysOnTop(top) => {
                                        window.set_always_on_top(top);
                                    }
                                    SideEffect::SetOpacity(opacity) => {
                                        win32::set_window_opacity(hwnd, opacity);
                                    }
                                    SideEffect::SetRunOnStartup(enabled) => {
                                        win32::set_run_on_startup(enabled);
                                    }
                                    SideEffect::ApplyViewMode(next_mode) => {
                                        apply_window_mode_bounds(
                                            &window,
                                            hwnd,
                                            next_mode,
                                            &mut full_saved_size,
                                            &mut mini_expanded,
                                        );
                                    }
                                    SideEffect::SetMiniExpanded(next_expanded) => {
                                        if s.settings.view_mode.is_compact()
                                            && next_expanded != mini_expanded
                                        {
                                            mini_expanded = next_expanded;
                                            let h = if mini_expanded {
                                                MINI_H_EXPANDED
                                            } else {
                                                MINI_H_COLLAPSED
                                            };
                                            let scale = window.scale_factor();
                                            let pw = (MINI_W * scale).round() as i32;
                                            let ph = (h * scale).round() as i32;
                                            let target_pos = if mini_expanded {
                                                win32::compute_top_left_safe_pos(hwnd, pw, ph)
                                            } else {
                                                None
                                            };
                                            win32::set_window_bounds_async(hwnd, target_pos, pw, ph);
                                        } else {
                                            mini_expanded = next_expanded;
                                        }
                                    }
                                    SideEffect::HideToTray => window.set_visible(false),
                                    SideEffect::OpenDataFolder => {
                                        win32::open_data_folder(&store::data_file_path());
                                    }
                                    SideEffect::ExitApp => {
                                        *control_flow = ControlFlow::Exit;
                                    }
                                }
                            }

                            let pushed = if outcome.push_state {
                                serde_json::to_string(&*s).ok()
                            } else {
                                None
                            };
                            (outcome.response, pushed)
                        };

                        resolve_ipc(&webview, envelope.id, &response);
                        if let Some(json_str) = state_json_opt {
                            push_state_json_to_webview(&webview, &json_str);
                        }
                    }
                }
            }

            _ => {}
        }
    });
}
