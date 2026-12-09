#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod guard;
mod models;
mod store;
mod tray;
mod win32;

use chrono::{Duration, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration as StdDuration, Instant};
use tao::dpi::{LogicalPosition, LogicalSize, PhysicalSize};
use tao::event::{Event, StartCause, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::platform::windows::{WindowBuilderExtWindows, WindowExtWindows};
use tao::window::{Icon as TaoIcon, Window, WindowBuilder};
use uuid::Uuid;
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, MOD_CONTROL, MOD_SHIFT};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};
use wry::{http::Response, WebView, WebViewBuilder};

use guard::{finalize_timer, is_guard_engaged, is_strict_lock};
use models::*;
use tray::TrayController;

include!(concat!(env!("OUT_DIR"), "/embedded_assets.rs"));

const FULL_DEFAULT_W: f64 = 420.0;
const FULL_DEFAULT_H: f64 = 680.0;
const MINI_W: f64 = 344.0;
const MINI_H_COLLAPSED: f64 = 64.0;
const MINI_H_EXPANDED: f64 = 220.0;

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

#[derive(Deserialize)]
struct IpcMessage {
    id: u64,
    method: String,
    #[serde(default)]
    args: Value,
}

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
    toggleCompactMode: () => call('window:toggle-compact'),
    setViewMode: (mode) => call('window:set-view-mode', { mode }),
    setMiniExpanded: (expanded) => call('window:set-mini-expanded', { expanded: Boolean(expanded) }),
    getCorner: () => call('window:get-corner'),
    snapWindow: (anchor) => call('window:snap', { anchor }),
    minimizeToTray: () => call('window:hide-to-tray'),
    minimizeWindow: () => call('window:minimize'),
    quitApp: (force) => call('app:quit', { force: Boolean(force) }),
    openDataFolder: () => call('app:open-data-folder'),
    getSyncConfig: () => call('sync:get-config'),
    setSyncConfig: (config) => call('sync:set-config', { config }),
    applySyncedState: (state) => call('state:apply-sync', { state }),
  };
})();
"#;

fn push_state_json_to_webview(webview: &WebView, json_str: &str) {
    let js = format!("window.__lockinPushState && window.__lockinPushState({json_str});");
    let _ = webview.evaluate_script(&js);
}

fn resolve_ipc(webview: &WebView, id: u64, payload: &Value) {
    if id == 0 {
        return;
    }
    if let Ok(json_str) = serde_json::to_string(payload) {
        let js = format!("window.__lockinResolve && window.__lockinResolve({id}, {json_str});");
        let _ = webview.evaluate_script(&js);
    }
}

fn spawn_hotkey_thread(proxy: EventLoopProxy<UserEvent>) {
    std::thread::spawn(move || unsafe {
        // Ctrl + Shift + K (0x4B)
        if RegisterHotKey(std::ptr::null_mut(), 1, (MOD_CONTROL | MOD_SHIFT) as u32, 0x4B) != 0 {
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY && msg.wParam == 1 {
                    let _ = proxy.send_event(UserEvent::ToggleVisibility);
                }
            }
        }
    });
}

fn spawn_ticker_thread(proxy: EventLoopProxy<UserEvent>) {
    std::thread::spawn(move || {
        let mut ticks: u64 = 0;
        loop {
            std::thread::sleep(StdDuration::from_secs(1));
            ticks += 1;
            if proxy.send_event(UserEvent::TimerTick).is_err() {
                break;
            }
            if ticks % 2 == 0 {
                if proxy.send_event(UserEvent::GuardTick).is_err() {
                    break;
                }
            }
        }
    });
}

fn default_position_on_primary(window: &Window, w: f64, _h: f64) -> LogicalPosition<f64> {
    if let Some(monitor) = window.primary_monitor().or_else(|| window.current_monitor()) {
        let scale = monitor.scale_factor();
        let size = monitor.size().to_logical::<f64>(scale);
        let pos = monitor.position().to_logical::<f64>(scale);
        return LogicalPosition::new(
            (pos.x + size.width - w - 24.0).max(pos.x + 16.0),
            (pos.y + 32.0).max(pos.y + 16.0),
        );
    }
    LogicalPosition::new(120.0, 60.0)
}

fn anchor_position_on_current(window: &Window, w: f64, h: f64, anchor: &str) -> LogicalPosition<f64> {
    if let Some(monitor) = window.current_monitor().or_else(|| window.primary_monitor()) {
        let scale = monitor.scale_factor();
        let size = monitor.size().to_logical::<f64>(scale);
        let pos = monitor.position().to_logical::<f64>(scale);
        return match anchor {
            "top-center" => LogicalPosition::new(pos.x + (size.width - w) / 2.0, pos.y + 10.0),
            "top-right" => LogicalPosition::new((pos.x + size.width - w - 16.0).max(pos.x + 10.0), pos.y + 12.0),
            "bottom-right" => LogicalPosition::new(
                (pos.x + size.width - w - 16.0).max(pos.x + 10.0),
                (pos.y + size.height - h - 58.0).max(pos.y + 12.0),
            ),
            _ => LogicalPosition::new(pos.x + (size.width - w) / 2.0, pos.y + 10.0),
        };
    }
    LogicalPosition::new(240.0, 12.0)
}

fn mode_dimensions(mode: &str) -> (f64, f64) {
    match mode {
        "pill" | "notch" => (MINI_W, MINI_H_COLLAPSED),
        _ => (FULL_DEFAULT_W, FULL_DEFAULT_H),
    }
}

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

    if !win32::acquire_single_instance_or_focus() {
        return;
    }

    let state = Arc::new(Mutex::new(store::load_state()));
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let (init_mode, init_top, init_opacity, init_locked) = {
        let s = state.lock().unwrap();
        (
            s.settings.view_mode.clone(),
            s.settings.always_on_top,
            s.settings.opacity,
            is_guard_engaged(&s),
        )
    };

    let (w_rgba, iw, ih) = tray::generate_rgba_icon(init_locked);
    let window_icon = TaoIcon::from_rgba(w_rgba, iw, ih).ok();

    let (init_w, init_h) = mode_dimensions(&init_mode);
    let init_is_full = init_mode == "full";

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
        .with_visible(false)
        .build(&event_loop)
        .expect("build window");

    // Place cleanly on the Primary monitor (top-right corner for both full & mini checklist)
    let pos = if init_is_full {
        default_position_on_primary(&window, init_w, init_h)
    } else {
        anchor_position_on_current(&window, init_w, init_h, "top-right")
    };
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
            if let Some((bytes, mime)) = get_asset(file_path) {
                Response::builder()
                    .header("Content-Type", mime)
                    .body(bytes.to_vec().into())
                    .unwrap()
            } else {
                Response::builder()
                    .status(404)
                    .body(Vec::<u8>::new().into())
                    .unwrap()
            }
        })
        .with_ipc_handler(move |req| {
            let _ = ipc_proxy.send_event(UserEvent::Ipc(req.body().to_string()));
        })
        .with_url("http://focused.localhost/index.html")
        .build(&window)
        .expect("build webview");

    // Show immediately and bring to front
    window.set_visible(true);
    window.set_focus();

    let mut tray_ctrl = TrayController::new();

    spawn_hotkey_thread(proxy.clone());
    spawn_ticker_thread(proxy.clone());

    let mut last_guard_instant = Instant::now();
    let mut last_block_record: HashMap<String, Instant> = HashMap::new();
    let mut full_saved_size = PhysicalSize::new(0u32, 0u32);
    let mut mini_expanded = false;

    let apply_view_mode = |window: &Window,
                           hwnd: HWND,
                           s: &mut AppState,
                           target_mode: &str,
                           full_sz: &mut PhysicalSize<u32>,
                           m_expanded: &mut bool| {
        let normalized_target = if target_mode == "full" { "full" } else { "pill" };
        let prev_is_full = s.settings.view_mode == "full";
        let next_is_full = normalized_target == "full";
        if prev_is_full == next_is_full {
            return;
        }

        if prev_is_full {
            *full_sz = window.inner_size();
        }

        s.settings.view_mode = normalized_target.to_string();
        s.settings.compact_mode = !next_is_full;

        let scale = window.scale_factor();
        let (target_w, target_h) = if !next_is_full {
            *m_expanded = false;
            (
                (MINI_W * scale).round() as i32,
                (MINI_H_COLLAPSED * scale).round() as i32,
            )
        } else {
            if full_sz.width >= 340 && full_sz.height >= 420 {
                (full_sz.width as i32, full_sz.height as i32)
            } else {
                (
                    (FULL_DEFAULT_W * scale).round() as i32,
                    (FULL_DEFAULT_H * scale).round() as i32,
                )
            }
        };

        let target_pos = if !next_is_full {
            // Shrinking to top-left ALWAYS stays inside the monitor -> SWP_NOMOVE (zero DWM tear!)
            None
        } else {
            win32::compute_top_left_safe_pos(hwnd, target_w, target_h)
        };
        win32::set_window_bounds_async(hwnd, target_pos, target_w, target_h);
        store::save_state(s);
    };

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::NewEvents(StartCause::Init) => {
                let s = state.lock().unwrap();
                tray_ctrl.init(proxy.clone(), &s);
            }

            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                // Hide to system tray instead of killing timer/blocker
                window.set_visible(false);
            }

            Event::UserEvent(UserEvent::ToggleVisibility)
            | Event::UserEvent(UserEvent::TrayToggleVisible) => {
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
                    let mut s = state.lock().unwrap();
                    let target = if s.settings.view_mode == "full" { "pill" } else { "full" };
                    apply_view_mode(
                        &window,
                        hwnd,
                        &mut s,
                        target,
                        &mut full_saved_size,
                        &mut mini_expanded,
                    );
                    serde_json::to_string(&*s).ok()
                };
                if let Some(json_str) = state_json {
                    push_state_json_to_webview(&webview, &json_str);
                }
            }

            Event::UserEvent(UserEvent::TrayToggleTop) => {
                let state_json = {
                    let mut s = state.lock().unwrap();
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
                    let mut s = state.lock().unwrap();
                    if s.timer.running {
                        s.timer.running = false;
                    } else {
                        if s.timer.session_started_at.is_none() {
                            s.timer.session_started_at = Some(store::now_iso());
                        }
                        s.timer.running = true;
                    }
                    store::save_state(&s);
                    tray_ctrl.update(&s);
                    serde_json::to_string(&*s).ok()
                };
                if let Some(json_str) = state_json {
                    push_state_json_to_webview(&webview, &json_str);
                }
            }

            Event::UserEvent(UserEvent::TrayQuit) => {
                let s = state.lock().unwrap();
                if !is_strict_lock(&s) {
                    store::save_state(&s);
                    *control_flow = ControlFlow::Exit;
                }
            }

            Event::UserEvent(UserEvent::TimerTick) => {
                let state_json = {
                    let mut s = state.lock().unwrap();
                    if guard::tick_timer(&mut s) {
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
                let state_json = {
                    let mut s = state.lock().unwrap();
                    if guard::tick_guard(&mut s, &mut last_guard_instant, &mut last_block_record) {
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
                    let mut s = state.lock().unwrap();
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
                let Ok(msg) = serde_json::from_str::<IpcMessage>(&raw) else {
                    return;
                };

                if msg.method == "window:drag" {
                    if window.drag_window().is_err() {
                        win32::start_window_drag(hwnd);
                    }
                    return;
                }

                // Async hosts sync runs on worker thread so UI never freezes during UAC prompt
                if msg.method == "sites:sync-hosts" {
                    let mode = msg.args["mode"].as_str().unwrap_or("apply").to_string();
                    let (strict, domains) = {
                        let s = state.lock().unwrap();
                        let strict = is_strict_lock(&s);
                        let domains: Vec<String> = if mode == "apply" {
                            s.guarded_sites
                                .iter()
                                .filter(|site| site.enabled)
                                .flat_map(|site| site.domains.clone())
                                .collect()
                        } else {
                            Vec::new()
                        };
                        (strict, domains)
                    };

                    if mode == "clear" && strict {
                        let s = state.lock().unwrap();
                        resolve_ipc(
                            &webview,
                            msg.id,
                            &json!({
                                "ok": false,
                                "error": "Strict Lockdown is active — cannot clear hosts block until it ends.",
                                "state": &*s
                            }),
                        );
                        return;
                    }

                    let req_id = msg.id;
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
                    return;
                }

                let (response, state_json_opt) = {
                    let mut s = state.lock().unwrap();
                    let response: Value = match msg.method.as_str() {
                    "state:get" => {
                        store::ensure_today_rollover(&mut s);
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    // Tasks
                    "tasks:add" => {
                        let title = msg.args["title"].as_str().unwrap_or("").trim().to_string();
                        if !title.is_empty() {
                            let tag = msg.args["tag"]
                                .as_str()
                                .unwrap_or("")
                                .trim()
                                .chars()
                                .take(24)
                                .collect();
                            let notes = msg.args["notes"]
                                .as_str()
                                .unwrap_or("")
                                .trim()
                                .chars()
                                .take(4000)
                                .collect();
                            let pinned = msg.args["pinned"].as_bool().unwrap_or(false);
                            let daily = msg.args["daily"].as_bool().unwrap_or(false);
                            let min_order = s.tasks.iter().map(|t| t.order).min().unwrap_or(0);
                            let new_id = Uuid::new_v4().to_string();
                            s.tasks.insert(
                                0,
                                TaskItem {
                                    id: new_id.clone(),
                                    title,
                                    tag,
                                    notes,
                                    completed: false,
                                    completed_at: None,
                                    pinned,
                                    daily,
                                    total_seconds: 0,
                                    created_at: store::now_iso(),
                                    order: min_order - 1,
                                },
                            );
                            if s.timer.active_task_id.is_none() {
                                s.timer.active_task_id = Some(new_id);
                            }
                            store::save_state(&s);
                        }
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "tasks:update" => {
                        let id = msg.args["id"].as_str().unwrap_or("");
                        let patch = &msg.args["patch"];
                        let mut delta_done: i64 = 0;
                        if let Some(task) = s.tasks.iter_mut().find(|t| t.id == id) {
                            if let Some(title) = patch["title"].as_str() {
                                let t = title.trim();
                                if !t.is_empty() {
                                    task.title = t.to_string();
                                }
                            }
                            if let Some(tag) = patch["tag"].as_str() {
                                task.tag = tag.trim().chars().take(24).collect();
                            }
                            if let Some(notes) = patch["notes"].as_str() {
                                task.notes = notes.chars().take(4000).collect();
                            }
                            if let Some(pinned) = patch["pinned"].as_bool() {
                                task.pinned = pinned;
                            }
                            if let Some(daily) = patch["daily"].as_bool() {
                                task.daily = daily;
                            }
                            if let Some(completed) = patch["completed"].as_bool() {
                                if completed != task.completed {
                                    task.completed = completed;
                                    task.completed_at = if completed {
                                        delta_done = 1;
                                        Some(store::now_iso())
                                    } else {
                                        delta_done = -1;
                                        None
                                    };
                                }
                            }
                        }
                        if delta_done != 0 {
                            let today = store::today_key();
                            let stat = s
                                .daily_stats
                                .entry(today.clone())
                                .or_insert_with(|| store::empty_daily_stat(&today));
                            stat.tasks_completed = (stat.tasks_completed as i64 + delta_done).max(0) as u64;
                        }
                        store::save_state(&s);
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "tasks:delete" => {
                        let id = msg.args["id"].as_str().unwrap_or("");
                        s.tasks.retain(|t| t.id != id);
                        if s.timer.active_task_id.as_deref() == Some(id) {
                            s.timer.active_task_id = s
                                .tasks
                                .iter()
                                .find(|t| !t.completed)
                                .map(|t| t.id.clone());
                        }
                        store::save_state(&s);
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "tasks:reorder" => {
                        let id = msg.args["id"].as_str().unwrap_or("");
                        let dir = msg.args["direction"].as_str().unwrap_or("up");
                        s.tasks.sort_by_key(|t| t.order);
                        if let Some(idx) = s.tasks.iter().position(|t| t.id == id) {
                            let swap_idx = if dir == "up" {
                                idx.checked_sub(1)
                            } else if idx + 1 < s.tasks.len() {
                                Some(idx + 1)
                            } else {
                                None
                            };
                            if let Some(j) = swap_idx {
                                s.tasks.swap(idx, j);
                                for (i, t) in s.tasks.iter_mut().enumerate() {
                                    t.order = i as i64;
                                }
                                store::save_state(&s);
                            }
                        }
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "tasks:reorder-list" => {
                        if let Some(arr) = msg.args["orderedIds"].as_array() {
                            let ids: Vec<String> = arr
                                .iter()
                                .filter_map(|v| v.as_str().map(|x| x.to_string()))
                                .collect();
                            let mut pos_map: HashMap<String, i64> = HashMap::new();
                            for (i, id) in ids.iter().enumerate() {
                                pos_map.insert(id.clone(), i as i64);
                            }
                            let base = ids.len() as i64;
                            s.tasks.sort_by_key(|t| t.order);
                            let mut tail = 0i64;
                            for task in &mut s.tasks {
                                if let Some(&new_ord) = pos_map.get(&task.id) {
                                    task.order = new_ord;
                                } else {
                                    task.order = base + tail;
                                    tail += 1;
                                }
                            }
                            s.tasks.sort_by_key(|t| t.order);
                            for (i, t) in s.tasks.iter_mut().enumerate() {
                                t.order = i as i64;
                            }
                            store::save_state(&s);
                        }
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    // Timer
                    "timer:start" => {
                        if let Some(tid) = msg.args.get("taskId") {
                            s.timer.active_task_id = tid.as_str().map(|v| v.to_string());
                        }
                        if let Some(mode) = msg.args["mode"].as_str() {
                            if mode == "focus" || mode == "stopwatch" {
                                s.timer.mode = mode.to_string();
                            }
                        }
                        if let Some(mins) = msg.args["targetMinutes"].as_u64() {
                            if mins > 0 {
                                s.timer.target_seconds = mins * 60;
                            }
                        }
                        if s.timer.session_started_at.is_none() {
                            s.timer.session_started_at = Some(store::now_iso());
                        }
                        s.timer.running = true;
                        store::save_state(&s);
                        tray_ctrl.update(&s);
                        let _ = proxy.send_event(UserEvent::GuardTick);
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "timer:pause" => {
                        s.timer.running = false;
                        store::save_state(&s);
                        tray_ctrl.update(&s);
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "timer:stop-and-log" => {
                        finalize_timer(&mut s);
                        store::save_state(&s);
                        tray_ctrl.update(&s);
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "timer:reset" => {
                        s.timer.running = false;
                        s.timer.elapsed_seconds = 0;
                        s.timer.session_started_at = None;
                        store::save_state(&s);
                        tray_ctrl.update(&s);
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "timer:config" => {
                        if let Some(mode) = msg.args["mode"].as_str() {
                            if mode == "focus" || mode == "stopwatch" {
                                s.timer.mode = mode.to_string();
                            }
                        }
                        if let Some(tid) = msg.args.get("activeTaskId") {
                            s.timer.active_task_id = tid.as_str().map(|v| v.to_string());
                        }
                        if let Some(target) = msg.args["targetSeconds"].as_u64() {
                            if target >= 60 {
                                s.timer.target_seconds = target;
                            }
                        }
                        if let Some(auto) = msg.args["autoLockGuard"].as_bool() {
                            if auto || !is_strict_lock(&s) {
                                s.timer.auto_lock_guard = auto;
                            }
                        }
                        store::save_state(&s);
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    // App Guard
                    "guard:running-apps" => {
                        let apps = win32::list_visible_apps();
                        serde_json::to_value(apps).unwrap_or(Value::Array(vec![]))
                    }

                    "guard:add" => {
                        let raw_proc = msg.args["processName"].as_str().unwrap_or("");
                        match win32::validate_process_name(raw_proc) {
                            Err(err) => json!({ "ok": false, "error": err, "state": &*s }),
                            Ok(pname) => {
                                if s.guarded_apps.iter().any(|a| a.process_name == pname) {
                                    json!({
                                        "ok": false,
                                        "error": format!("{pname} is already in your App Guard list."),
                                        "state": &*s
                                    })
                                } else {
                                    let name = msg.args["name"]
                                        .as_str()
                                        .map(|v| v.trim())
                                        .filter(|v| !v.is_empty())
                                        .map(|v| v.to_string())
                                        .unwrap_or_else(|| pname.trim_end_matches(".exe").to_string());
                                    let daily_limit = msg.args["dailyLimitMinutes"]
                                        .as_u64()
                                        .map(|m| m.min(720));
                                    let extra = msg.args["extraProcesses"].as_array().map(|arr| {
                                        arr.iter()
                                            .filter_map(|v| v.as_str())
                                            .filter_map(|p| win32::validate_process_name(p).ok())
                                            .collect::<Vec<_>>()
                                    });
                                    let skips = msg.args["skipIfRunning"].as_array().map(|arr| {
                                        arr.iter()
                                            .filter_map(|v| v.as_str().map(|x| x.to_lowercase()))
                                            .collect::<Vec<_>>()
                                    });
                                    let safe_note =
                                        msg.args["safeNote"].as_str().map(|v| v.to_string());

                                    s.guarded_apps.insert(
                                        0,
                                        GuardedApp {
                                            id: Uuid::new_v4().to_string(),
                                            name,
                                            process_name: pname,
                                            extra_processes: extra,
                                            skip_if_running: skips,
                                            safe_note,
                                            daily_limit_minutes: daily_limit,
                                            used_seconds_today: 0,
                                            enabled: true,
                                            block_during_focus: msg.args["blockDuringFocus"]
                                                .as_bool()
                                                .unwrap_or(true),
                                            is_running_now: false,
                                            last_blocked_at: None,
                                        },
                                    );
                                    store::save_state(&s);
                                    let _ = proxy.send_event(UserEvent::GuardTick);
                                    json!({ "ok": true, "state": &*s })
                                }
                            }
                        }
                    }

                    "guard:update" => {
                        let id = msg.args["id"].as_str().unwrap_or("");
                        let patch = &msg.args["patch"];
                        let strict = is_strict_lock(&s);
                        if let Some(app) = s.guarded_apps.iter_mut().find(|a| a.id == id) {
                            let weakening = patch["enabled"].as_bool() == Some(false)
                                || patch["blockDuringFocus"].as_bool() == Some(false)
                                || (patch.get("dailyLimitMinutes").is_some()
                                    && (patch["dailyLimitMinutes"].is_null()
                                        || app
                                            .daily_limit_minutes
                                            .map(|old| patch["dailyLimitMinutes"].as_u64().unwrap_or(old) > old)
                                            .unwrap_or(false)));
                            if strict && weakening {
                                json!({
                                    "ok": false,
                                    "error": "Strict Lockdown is active — cannot weaken or disable app rules until it ends.",
                                    "state": &*s
                                })
                            } else {
                                if let Some(en) = patch["enabled"].as_bool() {
                                    app.enabled = en;
                                }
                                if let Some(bf) = patch["blockDuringFocus"].as_bool() {
                                    app.block_during_focus = bf;
                                }
                                if let Some(lim) = patch.get("dailyLimitMinutes") {
                                    app.daily_limit_minutes = lim.as_u64().map(|m| m.min(720));
                                }
                                store::save_state(&s);
                                let _ = proxy.send_event(UserEvent::GuardTick);
                                json!({ "ok": true, "state": &*s })
                            }
                        } else {
                            json!({ "ok": false, "error": "App rule not found.", "state": &*s })
                        }
                    }

                    "guard:delete" => {
                        let id = msg.args["id"].as_str().unwrap_or("");
                        if is_strict_lock(&s) {
                            json!({
                                "ok": false,
                                "error": "Strict Lockdown is active — cannot remove guarded apps until it ends.",
                                "state": &*s
                            })
                        } else {
                            s.guarded_apps.retain(|a| a.id != id);
                            store::save_state(&s);
                            json!({ "ok": true, "state": &*s })
                        }
                    }

                    // Sites
                    "sites:add" => {
                        let raw_domain = msg.args["domain"].as_str().unwrap_or("");
                        match win32::validate_domain(raw_domain) {
                            Err(err) => json!({ "ok": false, "error": err, "state": &*s }),
                            Ok((domain, variants)) => {
                                if s.guarded_sites.iter().any(|x| x.domains.contains(&domain)) {
                                    json!({
                                        "ok": false,
                                        "error": format!("{domain} is already in your Website Guard list."),
                                        "state": &*s
                                    })
                                } else {
                                    let base = domain.split('.').next().unwrap_or(&domain);
                                    let mut ch = base.chars();
                                    let default_name = match ch.next() {
                                        Some(first) => first.to_uppercase().collect::<String>() + ch.as_str(),
                                        None => domain.clone(),
                                    };
                                    let name = msg.args["name"]
                                        .as_str()
                                        .map(|v| v.trim())
                                        .filter(|v| !v.is_empty())
                                        .map(|v| v.to_string())
                                        .unwrap_or(default_name);
                                    s.guarded_sites.insert(
                                        0,
                                        GuardedSite {
                                            id: Uuid::new_v4().to_string(),
                                            name,
                                            domains: variants,
                                            title_keywords: vec![base.to_string(), domain],
                                            enabled: true,
                                            block_during_focus: true,
                                            always_block: msg.args["alwaysBlock"].as_bool().unwrap_or(false),
                                            last_blocked_at: None,
                                        },
                                    );
                                    store::save_state(&s);
                                    json!({ "ok": true, "state": &*s })
                                }
                            }
                        }
                    }

                    "sites:update" => {
                        let id = msg.args["id"].as_str().unwrap_or("");
                        let patch = &msg.args["patch"];
                        let strict = is_strict_lock(&s);
                        if let Some(site) = s.guarded_sites.iter_mut().find(|x| x.id == id) {
                            let weakening = patch["enabled"].as_bool() == Some(false)
                                || patch["blockDuringFocus"].as_bool() == Some(false)
                                || patch["alwaysBlock"].as_bool() == Some(false);
                            if strict && weakening {
                                json!({
                                    "ok": false,
                                    "error": "Strict Lockdown is active — cannot disable website blocks until it ends.",
                                    "state": &*s
                                })
                            } else {
                                if let Some(en) = patch["enabled"].as_bool() {
                                    site.enabled = en;
                                }
                                if let Some(bf) = patch["blockDuringFocus"].as_bool() {
                                    site.block_during_focus = bf;
                                }
                                if let Some(ab) = patch["alwaysBlock"].as_bool() {
                                    site.always_block = ab;
                                }
                                store::save_state(&s);
                                json!({ "ok": true, "state": &*s })
                            }
                        } else {
                            json!({ "ok": false, "error": "Website rule not found.", "state": &*s })
                        }
                    }

                    "sites:delete" => {
                        let id = msg.args["id"].as_str().unwrap_or("");
                        if is_strict_lock(&s) {
                            json!({
                                "ok": false,
                                "error": "Strict Lockdown is active — cannot remove blocked sites until it ends.",
                                "state": &*s
                            })
                        } else {
                            s.guarded_sites.retain(|x| x.id != id);
                            store::save_state(&s);
                            json!({ "ok": true, "state": &*s })
                        }
                    }

                    // Lockdown
                    "guard:start-lockdown" => {
                        let mins = msg.args["durationMinutes"].as_u64().unwrap_or(60).clamp(5, 720);
                        let strict = msg.args["strictMode"].as_bool().unwrap_or(true);
                        if !s.guarded_apps.iter().any(|a| a.enabled) {
                            for app in &mut s.guarded_apps {
                                app.enabled = true;
                            }
                        }
                        s.lockdown.active = true;
                        s.lockdown.strict_mode = strict;
                        s.lockdown.duration_minutes = mins;
                        s.lockdown.ends_at = Some((Utc::now() + Duration::minutes(mins as i64)).to_rfc3339());
                        store::save_state(&s);
                        tray_ctrl.update(&s);
                        let _ = proxy.send_event(UserEvent::GuardTick);
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "guard:stop-lockdown" => {
                        let override_flag = msg.args["emergencyOverride"].as_bool().unwrap_or(false);
                        if is_strict_lock(&s) && !override_flag {
                            json!({
                                "ok": false,
                                "error": "Strict Mode is on. Use Emergency Override to unlock early.",
                                "state": &*s
                            })
                        } else {
                            s.lockdown.active = false;
                            s.lockdown.ends_at = None;
                            store::save_state(&s);
                            tray_ctrl.update(&s);
                            json!({ "ok": true, "state": &*s })
                        }
                    }

                    // Window & Settings
                    "settings:update" => {
                        if let Some(top) = msg.args["alwaysOnTop"].as_bool() {
                            s.settings.always_on_top = top;
                            window.set_always_on_top(top);
                        }
                        if let Some(op) = msg.args["opacity"].as_f64() {
                            let c = op.clamp(0.75, 1.0);
                            s.settings.opacity = c;
                            win32::set_window_opacity(hwnd, c);
                        }
                        if let Some(goal) = msg.args["dailyGoalMinutes"].as_u64() {
                            s.settings.daily_goal_minutes = goal.clamp(15, 960);
                        }
                        if let Some(startup) = msg.args["launchOnStartup"].as_bool() {
                            s.settings.launch_on_startup = startup;
                            win32::set_run_on_startup(startup);
                        }
                        store::save_state(&s);
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "window:toggle-compact" => {
                        let target = if s.settings.view_mode == "full" { "pill" } else { "full" };
                        apply_view_mode(
                            &window,
                            hwnd,
                            &mut s,
                            target,
                            &mut full_saved_size,
                            &mut mini_expanded,
                        );
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "window:set-view-mode" => {
                        let mode = msg.args["mode"].as_str().unwrap_or("full");
                        apply_view_mode(
                            &window,
                            hwnd,
                            &mut s,
                            mode,
                            &mut full_saved_size,
                            &mut mini_expanded,
                        );
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "window:set-mini-expanded" => {
                        let next_expanded = msg.args["expanded"].as_bool().unwrap_or(true);
                        if s.settings.view_mode != "full" && next_expanded != mini_expanded {
                            mini_expanded = next_expanded;
                            let h = if mini_expanded { MINI_H_EXPANDED } else { MINI_H_COLLAPSED };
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
                        Value::Null
                    }

                    "window:get-corner" => Value::String("top-left".to_string()),

                    "window:snap" => {
                        let anchor = msg.args["anchor"].as_str().unwrap_or("top-right");
                        let (w, h) = mode_dimensions(&s.settings.view_mode);
                        let snapped = anchor_position_on_current(&window, w, h, anchor);
                        window.set_outer_position(snapped);
                        Value::Null
                    }

                    "window:hide-to-tray" => {
                        window.set_visible(false);
                        Value::Null
                    }

                    "window:minimize" => {
                        window.set_minimized(true);
                        Value::Null
                    }

                    "app:open-data-folder" => {
                        win32::open_data_folder(&store::data_file_path());
                        Value::Null
                    }

                    "sync:get-config" => {
                        let cfg = store::load_sync_config();
                        serde_json::to_value(&cfg).unwrap_or(Value::Null)
                    }

                    "sync:set-config" => {
                        if let Ok(mut cfg) = serde_json::from_value::<SyncConfig>(msg.args["config"].clone()) {
                            if cfg.device_id.trim().is_empty() {
                                cfg.device_id = store::load_sync_config().device_id;
                            }
                            store::save_sync_config(&cfg);
                            serde_json::to_value(&cfg).unwrap_or(Value::Null)
                        } else {
                            let cfg = store::load_sync_config();
                            serde_json::to_value(&cfg).unwrap_or(Value::Null)
                        }
                    }

                    "state:apply-sync" => {
                        if let Ok(remote) = serde_json::from_value::<AppState>(msg.args["state"].clone()) {
                            s.tasks = remote.tasks;
                            s.sessions = remote.sessions;
                            s.daily_stats = remote.daily_stats;
                            s.guarded_apps = remote.guarded_apps;
                            s.guarded_sites = remote.guarded_sites;
                            s.settings.daily_goal_minutes = remote.settings.daily_goal_minutes;
                            if !s.timer.running {
                                if let Some(ref active_id) = remote.timer.active_task_id {
                                    if s.tasks.iter().any(|t| &t.id == active_id && !t.completed) {
                                        s.timer.active_task_id = Some(active_id.clone());
                                    }
                                }
                                s.timer.mode = remote.timer.mode;
                                s.timer.target_seconds = remote.timer.target_seconds;
                                s.timer.auto_lock_guard = remote.timer.auto_lock_guard;
                            }
                            store::ensure_today_rollover(&mut s);
                            store::save_state(&s);
                            tray_ctrl.update(&s);
                        }
                        serde_json::to_value(&*s).unwrap_or(Value::Null)
                    }

                    "app:quit" => {
                        let force = msg.args["force"].as_bool().unwrap_or(false);
                        if is_strict_lock(&s) && !force {
                            json!({
                                "ok": false,
                                "error": "Strict Lockdown is active. Hide to tray or use Emergency Override to exit."
                            })
                        } else {
                            store::save_state(&s);
                            *control_flow = ControlFlow::Exit;
                            json!({ "ok": true })
                        }
                    }

                    _ => Value::Null,
                    };

                    // Serialize state before releasing MutexGuard so WebView2 COM calls never hold the lock
                    let should_push = !matches!(
                        msg.method.as_str(),
                        "state:get"
                            | "guard:running-apps"
                            | "window:set-mini-expanded"
                            | "window:get-corner"
                            | "window:hide-to-tray"
                            | "window:minimize"
                            | "app:open-data-folder"
                            | "sync:get-config"
                            | "sync:set-config"
                    );
                    let pushed = if should_push {
                        serde_json::to_string(&*s).ok()
                    } else {
                        None
                    };
                    (response, pushed)
                };

                resolve_ipc(&webview, msg.id, &response);
                if let Some(json_str) = state_json_opt {
                    push_state_json_to_webview(&webview, &json_str);
                }
            }

            _ => {}
        }
    });
}
