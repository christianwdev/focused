use crate::platform;
use crate::store;
use crate::tray::TrayController;
use crate::window::WindowGeometry;
use crate::{lock_state, UserEvent};
use chrono::Utc;
use focused::domain::geometry::MiniDrawerDirection;
use focused::domain::guard::is_strict_lock;
use focused::domain::ipc::{
    dispatch_domain_command, HostsSyncMode, IpcCommand, IpcEnvelope, SideEffect,
};
use focused::domain::models::AppState;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tao::event_loop::{ControlFlow, EventLoopProxy};
use tao::window::Window;
use wry::{http::Response, WebView, WebViewBuilder};

include!(concat!(env!("OUT_DIR"), "/embedded_assets.rs"));

const INIT_SCRIPT: &str = r#"
(function () {
  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();
  const placementListeners = new Set();
  const drawerStateListeners = new Set();

  window.__lockinResolve = function (id, payload, error) {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (error) entry.reject(new Error(error));
    else entry.resolve(payload);
  };

  window.__lockinPushState = function (state) {
    for (const cb of listeners) {
      try { cb(state); } catch (e) {}
    }
  };

  window.__lockinMiniPlacement = function (direction) {
    for (const cb of placementListeners) {
      try { cb(direction); } catch (e) {}
    }
  };

  window.__lockinMiniDrawerState = function (payload) {
    for (const cb of drawerStateListeners) {
      try { cb(payload); } catch (e) {}
    }
  };

  function call(method, args) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      const message = JSON.stringify({ id, method, args: args ?? {} });
      pending.set(id, { resolve, reject });
      try {
        window.ipc.postMessage(message);
      } catch (error) {
        pending.delete(id);
        reject(error);
      }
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
    editProject: (edit) => call('projects:edit',edit),
    maximizeWindow: maximized => call('window:maximize', { maximized }),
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
    getMiniPlacement: () => call('window:get-mini-placement'),
    onMiniPlacement: (cb) => {
      placementListeners.add(cb);
      return () => placementListeners.delete(cb);
    },
    onMiniDrawerState: (cb) => {
      drawerStateListeners.add(cb);
      return () => drawerStateListeners.delete(cb);
    },
    minimizeToTray: () => call('window:hide-to-tray'),
    quitApp: (force) => call('app:quit', { force: Boolean(force) }),
    installUpdate: (version) => call('app:install-update', { version }),
    openDataFolder: () => call('app:open-data-folder'),
    setEditingTask: (id) => call('agent-api:editing', {id}),
    controlAgentApi: (action) => call('agent-api:control', action),
    getSyncConfig: () => call('sync:get-config'),
    setSyncConfig: (config) => call('sync:set-config', { config }),
    applySyncedState: (state) => call('state:apply-sync', { state }),
  };
})();
"#;

fn build_webview_with_url(
    window: &Window,
    proxy: EventLoopProxy<UserEvent>,
    url: &'static str,
    from_drawer: bool,
) -> WebView {
    let builder = WebViewBuilder::new()
        .with_transparent(true)
        // Only the bundled document may use this WebView's native bridge.
        .with_navigation_handler(move |target| target == url)
        .with_new_window_req_handler(|_| false)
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
            let _ = proxy.send_event(UserEvent::Ipc {
                from_drawer,
                raw: req.body().to_string(),
            });
        })
        .with_url(url);
    platform::build_platform_webview(builder, window)
}

pub fn build_webview(window: &Window, proxy: EventLoopProxy<UserEvent>) -> WebView {
    build_webview_with_url(window, proxy, platform::app_url(false), false)
}

pub fn build_mini_drawer_webview(window: &Window, proxy: EventLoopProxy<UserEvent>) -> WebView {
    build_webview_with_url(window, proxy, platform::app_url(true), true)
}

#[cfg(windows)]
pub fn push_window_opacity(_webview: &WebView, _opacity: f64) {}

#[cfg(not(windows))]
pub fn push_window_opacity(webview: &WebView, opacity: f64) {
    let clamped = opacity.clamp(0.75, 1.0);
    let js = format!(
        "(function(o){{ if (document.documentElement) document.documentElement.style.opacity = o; }})('{clamped:.3}');"
    );
    let _ = webview.evaluate_script(&js);
}

pub fn push_state_json_to_webview(webview: &WebView, json_str: &str) {
    let js = format!("window.__lockinPushState && window.__lockinPushState({json_str});");
    let _ = webview.evaluate_script(&js);
}

pub fn push_mini_placement(webview: &WebView, dir: MiniDrawerDirection) {
    if let Ok(json_str) = serde_json::to_string(&dir) {
        let js =
            format!("window.__lockinMiniPlacement && window.__lockinMiniPlacement({json_str});");
        let _ = webview.evaluate_script(&js);
    }
}

pub fn push_mini_drawer_state(webview: &WebView, open: bool, dir: MiniDrawerDirection) {
    let payload = json!({ "open": open, "direction": dir });
    if let Ok(json_str) = serde_json::to_string(&payload) {
        let js = format!(
            "window.__lockinMiniDrawerState && window.__lockinMiniDrawerState({json_str});"
        );
        let _ = webview.evaluate_script(&js);
    }
}

pub fn resolve_ipc(webview: &WebView, id: u64, payload: &Value) {
    if id == 0 {
        return;
    }
    if let Ok(json_str) = serde_json::to_string(payload) {
        let js = format!("window.__lockinResolve && window.__lockinResolve({id}, {json_str});");
        let _ = webview.evaluate_script(&js);
    }
}

pub struct ShellContext<'a> {
    pub updating: &'a mut bool,
    pub agent_api: &'a mut crate::agent_api::AgentApi,
    pub state: &'a Arc<Mutex<AppState>>,
    pub window: &'a Window,
    pub webview: &'a WebView,
    pub drawer_window: &'a Window,
    pub drawer_webview: &'a WebView,
    pub caller_webview: &'a WebView,
    pub tray_ctrl: &'a mut TrayController,
    pub geometry: &'a mut WindowGeometry,
    pub proxy: &'a EventLoopProxy<UserEvent>,
    pub control_flow: &'a mut ControlFlow,
}

pub fn handle_ipc_message(raw: &str, ctx: &mut ShellContext<'_>) {
    let envelope = match serde_json::from_str::<IpcEnvelope>(raw) {
        Ok(env) => env,
        Err(err) => {
            store::log_error("ipc:deserialize", &err);
            // A valid request ID can still accompany invalid arguments, for
            // example an incompatible cloud snapshot. Release the caller.
            if let Ok(request) = serde_json::from_str::<Value>(raw) {
                if let Some(id) = request["id"].as_u64().filter(|id| *id != 0) {
                    let _ = ctx.caller_webview.evaluate_script(&format!(
                        "window.__lockinResolve?.({id}, null, 'Focused rejected invalid request data.');"
                    ));
                }
            }
            return;
        }
    };

    match envelope.command {
        IpcCommand::WindowDrag => {
            if ctx.window.drag_window().is_err() {
                platform::start_window_drag(ctx.window);
            }
        }

        IpcCommand::GuardRunningApps => {
            let apps = platform::list_visible_apps();
            let val = serde_json::to_value(apps).unwrap_or_else(|_| Value::Array(vec![]));
            resolve_ipc(ctx.caller_webview, envelope.id, &val);
        }

        IpcCommand::InstallUpdate(args) => {
            let result = if !std::ptr::eq(ctx.caller_webview, ctx.webview) {
                Err("Open Settings in the main window to update.")
            } else if *ctx.updating {
                Err("An update is already in progress.")
            } else {
                crate::updater::start(
                    args.version,
                    envelope.id,
                    ctx.proxy.clone(),
                    &lock_state(ctx.state),
                    ctx.agent_api,
                )
            };
            match result {
                Ok(()) => *ctx.updating = true,
                Err(error) => {
                    resolve_ipc(ctx.caller_webview, envelope.id, &json!({"error": error}))
                }
            }
        }
        IpcCommand::WindowMaximize(args) => {
            if let Some(maximized) = args.maximized {
                platform::set_maximized(ctx.window, maximized);
            }
            resolve_ipc(
                ctx.caller_webview,
                envelope.id,
                &json!(ctx.window.is_maximized()),
            );
        }
        IpcCommand::AgentEditing(args) => {
            ctx.agent_api.editing = Some(args.id).filter(|id| !id.is_empty());
            resolve_ipc(ctx.caller_webview, envelope.id, &Value::Null);
        }
        IpcCommand::AgentApi(action) => {
            let result = ctx.agent_api.control(action, ctx.state);
            resolve_ipc(ctx.caller_webview, envelope.id, &result);
        }

        IpcCommand::SyncGetConfig => {
            let cfg = store::load_sync_config();
            let val = serde_json::to_value(&cfg).unwrap_or(Value::Null);
            resolve_ipc(ctx.caller_webview, envelope.id, &val);
        }

        IpcCommand::SyncSetConfig(args) => {
            let mut cfg = args.config;
            if cfg.device_id.trim().is_empty() {
                cfg.device_id = store::load_sync_config().device_id;
            }
            store::save_sync_config(&cfg);
            let val = serde_json::to_value(&cfg).unwrap_or(Value::Null);
            resolve_ipc(ctx.caller_webview, envelope.id, &val);
        }

        IpcCommand::WindowGetMiniPlacement => {
            let dir = ctx.geometry.current_mini_direction(ctx.window);
            let val = serde_json::to_value(dir).unwrap_or_else(|_| json!("down"));
            resolve_ipc(ctx.caller_webview, envelope.id, &val);
        }

        IpcCommand::WindowSetMiniExpanded(args) => {
            let (view_mode, always_on_top) = {
                let s = lock_state(ctx.state);
                (s.settings.view_mode, s.settings.always_on_top)
            };
            let dir = ctx.geometry.apply_mini_expanded(
                ctx.window,
                ctx.drawer_window,
                view_mode,
                always_on_top,
                args.expanded,
                ctx.proxy,
            );
            let is_open = ctx.geometry.is_mini_expanded();
            push_mini_drawer_state(ctx.webview, is_open, dir);
            push_mini_drawer_state(ctx.drawer_webview, is_open, dir);
            let val = serde_json::to_value(dir).unwrap_or_else(|_| json!("down"));
            resolve_ipc(ctx.caller_webview, envelope.id, &val);
        }

        IpcCommand::SitesSyncHosts(args) => {
            handle_hosts_sync(envelope.id, args.mode, ctx);
        }

        domain_cmd => {
            // Serialize state before releasing MutexGuard so WebView2 COM calls never hold the lock.
            let (outcome, state_json_opt) = {
                let mut s = lock_state(ctx.state);
                let outcome =
                    dispatch_domain_command(&mut s, domain_cmd, Utc::now(), &store::today_key());

                let pushed = if outcome.push_state {
                    serde_json::to_string(&*s).ok()
                } else {
                    None
                };
                (outcome, pushed)
            };

            execute_side_effects(outcome.effects, ctx);
            resolve_ipc(ctx.caller_webview, envelope.id, &outcome.response);
            if let Some(json_str) = state_json_opt {
                push_state_json_to_webview(ctx.webview, &json_str);
                push_state_json_to_webview(ctx.drawer_webview, &json_str);
            }
        }
    }
}

fn handle_hosts_sync(req_id: u64, mode: HostsSyncMode, ctx: &ShellContext<'_>) {
    let (strict, domains) = {
        let s = lock_state(ctx.state);
        let strict = is_strict_lock(&s);
        let domains: Vec<String> = match mode {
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

    if mode == HostsSyncMode::Clear && strict {
        let s = lock_state(ctx.state);
        resolve_ipc(
            ctx.webview,
            req_id,
            &json!({
                "ok": false,
                "error": "Strict Lockdown is active — cannot clear hosts block until it ends.",
                "state": &*s
            }),
        );
        return;
    }

    let p = ctx.proxy.clone();
    std::thread::spawn(move || match platform::sync_hosts_file(&domains) {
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

fn execute_side_effects(effects: Vec<SideEffect>, ctx: &mut ShellContext<'_>) {
    for effect in effects {
        match effect {
            SideEffect::SaveState => store::save_state(&lock_state(ctx.state)),
            SideEffect::SyncTray => ctx.tray_ctrl.update(&lock_state(ctx.state)),
            SideEffect::TriggerGuardTick => {
                let _ = ctx.proxy.send_event(UserEvent::GuardTick);
            }
            SideEffect::SetAlwaysOnTop(top) => {
                platform::set_pinned(ctx.window, ctx.drawer_window, top);
            }
            SideEffect::SetOpacity(opacity) => {
                platform::set_window_opacity(ctx.window, opacity);
                platform::set_window_opacity(ctx.drawer_window, opacity);
                push_window_opacity(ctx.webview, opacity);
                push_window_opacity(ctx.drawer_webview, opacity);
            }
            SideEffect::SetRunOnStartup(enabled) => {
                platform::set_run_on_startup(enabled);
            }
            SideEffect::ApplyViewMode(next_mode) => {
                ctx.geometry
                    .apply_mode(ctx.window, ctx.drawer_window, next_mode);
                let dir = ctx.geometry.current_mini_direction(ctx.window);
                push_mini_drawer_state(ctx.webview, false, dir);
                push_mini_drawer_state(ctx.drawer_webview, false, dir);
                if next_mode.is_compact() {
                    push_mini_placement(ctx.webview, dir);
                }
            }
            SideEffect::SetMiniExpanded(next_expanded) => {
                let (mode, top) = {
                    let s = lock_state(ctx.state);
                    (s.settings.view_mode, s.settings.always_on_top)
                };
                let dir = ctx.geometry.apply_mini_expanded(
                    ctx.window,
                    ctx.drawer_window,
                    mode,
                    top,
                    next_expanded,
                    ctx.proxy,
                );
                let is_open = ctx.geometry.is_mini_expanded();
                push_mini_drawer_state(ctx.webview, is_open, dir);
                push_mini_drawer_state(ctx.drawer_webview, is_open, dir);
            }
            SideEffect::HideToTray => {
                ctx.geometry.hide_mini_drawer_now(ctx.drawer_window);
                let dir = ctx.geometry.current_mini_direction(ctx.window);
                push_mini_drawer_state(ctx.webview, false, dir);
                push_mini_drawer_state(ctx.drawer_webview, false, dir);
                platform::hide_to_tray(ctx.window);
            }
            SideEffect::OpenDataFolder => {
                platform::open_data_folder(&store::data_file_path());
            }
            SideEffect::ExitApp => {
                ctx.geometry.hide_mini_drawer_now(ctx.drawer_window);
                *ctx.control_flow = ControlFlow::Exit;
            }
        }
    }
}
