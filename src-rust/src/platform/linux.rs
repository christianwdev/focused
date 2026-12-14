use crate::platform::{build_unix_hosts_content, sanitize_hosts_domains, unix_common};
use crate::UserEvent;
use focused::domain::geometry::{PixelRect, WorkArea};
use focused::domain::guard::GuardExecutor;
use focused::domain::models::RunningProcessInfo;
use focused::domain::validation::{is_protected, ForegroundWindow};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::os::unix::fs::MetadataExt;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use tao::dpi::{PhysicalPosition, PhysicalSize};
use tao::event_loop::{EventLoopBuilder, EventLoopProxy};
use tao::platform::unix::{EventLoopBuilderExtUnix, WindowBuilderExtUnix, WindowExtUnix};
use tao::window::{Icon as TaoIcon, Window, WindowBuilder};
use wry::{WebView, WebViewBuilder, WebViewBuilderExtUnix};

pub type GuardBackend = LinuxGuardExecutor;

pub fn new_guard_executor() -> GuardBackend {
    LinuxGuardExecutor
}

pub fn init_process() {}

pub fn configure_event_loop(builder: &mut EventLoopBuilder<UserEvent>) {
    builder.with_app_id("dev.christianw.focused");
}

pub fn configure_main_window_builder(
    builder: WindowBuilder,
    _taskbar_icon: Option<TaoIcon>,
) -> WindowBuilder {
    builder
}

pub fn configure_drawer_window_builder(builder: WindowBuilder, owner: &Window) -> WindowBuilder {
    builder
        .with_skip_taskbar(true)
        .with_transient_for(owner.gtk_window())
}

pub fn build_platform_webview<'a>(builder: WebViewBuilder<'a>, window: &'a Window) -> WebView {
    let vbox = window.default_vbox().expect("gtk default vbox");
    builder.build_gtk(vbox).expect("build webview")
}

pub fn app_url(mini_drawer: bool) -> &'static str {
    unix_common::app_url(mini_drawer)
}

pub fn local_today_key() -> String {
    unix_common::local_today_key()
}

pub fn atomic_replace_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    unix_common::atomic_replace_file(src, dst)
}

#[cfg_attr(test, allow(dead_code))]
pub fn data_file_path() -> PathBuf {
    let base = std::env::var_os("XDG_DATA_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("HOME")
                .filter(|v| !v.is_empty())
                .map(|home| PathBuf::from(home).join(".local").join("share"))
        })
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("lockin-app")
        .join("data")
        .join("lockin-data.json")
}

fn instance_socket_path() -> PathBuf {
    if let Some(dir) = std::env::var_os("XDG_RUNTIME_DIR").filter(|v| !v.is_empty()) {
        return PathBuf::from(dir).join("focused.sock");
    }
    let uid = current_uid();
    std::env::temp_dir().join(format!("focused-{uid}.sock"))
}

pub fn acquire_single_instance_or_focus() -> bool {
    unix_common::acquire_single_instance(instance_socket_path())
}

pub fn start_instance_listener(proxy: EventLoopProxy<UserEvent>) {
    unix_common::start_instance_listener(proxy);
}

fn current_uid() -> u32 {
    // SAFETY: `geteuid` is always safe to call and returns the process's effective UID.
    unsafe { libc::geteuid() }
}

fn hyprland_socket_path() -> Option<PathBuf> {
    let sig = std::env::var("HYPRLAND_INSTANCE_SIGNATURE").ok()?;
    if sig.trim().is_empty() {
        return None;
    }
    if let Some(runtime_dir) = std::env::var_os("XDG_RUNTIME_DIR").filter(|v| !v.is_empty()) {
        let modern = PathBuf::from(runtime_dir)
            .join("hypr")
            .join(&sig)
            .join(".socket.sock");
        if modern.exists() {
            return Some(modern);
        }
    }
    let legacy = PathBuf::from("/tmp")
        .join("hypr")
        .join(&sig)
        .join(".socket.sock");
    legacy.exists().then_some(legacy)
}

fn hyprland_request(cmd: &str) -> Option<String> {
    let path = hyprland_socket_path()?;
    let mut stream = UnixStream::connect(path).ok()?;
    let _ = stream.set_write_timeout(Some(Duration::from_millis(250)));
    let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
    stream.write_all(cmd.as_bytes()).ok()?;
    let _ = stream.shutdown(std::net::Shutdown::Write);
    let mut out = String::new();
    stream.read_to_string(&mut out).ok()?;
    Some(out)
}

fn proc_names_for_pid(pid: u32) -> Vec<String> {
    let mut names = Vec::new();
    let proc_dir = PathBuf::from("/proc").join(pid.to_string());
    if let Ok(comm) = std::fs::read_to_string(proc_dir.join("comm")) {
        let trimmed = comm.trim().to_lowercase();
        if !trimmed.is_empty() {
            names.push(trimmed);
        }
    }
    if let Ok(exe) = std::fs::read_link(proc_dir.join("exe")) {
        if let Some(file) = exe.file_name().and_then(|f| f.to_str()) {
            let trimmed = file.trim().trim_end_matches(" (deleted)").to_lowercase();
            if !trimmed.is_empty() && !names.contains(&trimmed) {
                names.push(trimmed);
            }
        }
    }
    names
}

fn snapshot_proc_entries() -> Vec<(u32, u32, Vec<String>)> {
    let Ok(entries) = std::fs::read_dir("/proc") else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let Some(name_str) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let Ok(pid) = name_str.parse::<u32>() else {
            continue;
        };
        let uid = entry.metadata().map(|m| m.uid()).unwrap_or(u32::MAX);
        let names = proc_names_for_pid(pid);
        if !names.is_empty() {
            out.push((pid, uid, names));
        }
    }
    out
}

pub fn get_running_process_names() -> HashSet<String> {
    let mut set = HashSet::new();
    for (_pid, _uid, names) in snapshot_proc_entries() {
        for name in names {
            if !name.ends_with(".exe") {
                set.insert(format!("{name}.exe"));
            }
            set.insert(name);
        }
    }
    set
}

pub fn terminate_process_by_name(target: &str) -> bool {
    let trimmed = target.trim().to_lowercase();
    let stem = trimmed.trim_end_matches(".exe");
    if stem.is_empty() || is_protected(&trimmed) || is_protected(stem) {
        return false;
    }
    let my_uid = current_uid();
    let my_pid = std::process::id();
    let mut killed_any = false;
    for (pid, uid, names) in snapshot_proc_entries() {
        if pid == my_pid || uid != my_uid {
            continue;
        }
        let matches = names
            .iter()
            .any(|n| n == stem || n == &trimmed || n.trim_end_matches(".exe") == stem);
        if matches && unix_common::send_sigterm(pid) {
            killed_any = true;
        }
    }
    killed_any
}

fn list_hyprland_visible_apps() -> Option<Vec<RunningProcessInfo>> {
    let raw = hyprland_request("j/clients")?;
    let clients: Vec<Value> = serde_json::from_str(&raw).ok()?;
    let my_pid = std::process::id();
    let mut found: HashMap<String, RunningProcessInfo> = HashMap::new();
    for client in clients {
        if !client["mapped"].as_bool().unwrap_or(true) {
            continue;
        }
        let pid = client["pid"].as_u64().unwrap_or(0) as u32;
        if pid == 0 || pid == my_pid {
            continue;
        }
        let title = client["title"].as_str().unwrap_or("").trim();
        let class = client["class"].as_str().unwrap_or("").trim();
        let proc_name = proc_names_for_pid(pid)
            .into_iter()
            .next()
            .unwrap_or_else(|| class.to_lowercase());
        if proc_name.is_empty() || is_protected(&proc_name) {
            continue;
        }
        if found.contains_key(&proc_name) {
            continue;
        }
        let display = if !class.is_empty() {
            unix_common::display_name_from_process(class)
        } else {
            unix_common::display_name_from_process(&proc_name)
        };
        found.insert(
            proc_name.clone(),
            RunningProcessInfo {
                process_name: proc_name,
                display_name: display,
                window_title: title.chars().take(72).collect(),
            },
        );
    }
    let mut list: Vec<RunningProcessInfo> = found.into_values().collect();
    list.sort_by_key(|a| a.display_name.to_lowercase());
    Some(list)
}

pub fn list_visible_apps() -> Vec<RunningProcessInfo> {
    if let Some(list) = list_hyprland_visible_apps() {
        return list;
    }
    let my_uid = current_uid();
    let my_pid = std::process::id();
    let mut found: HashMap<String, RunningProcessInfo> = HashMap::new();
    for (pid, uid, names) in snapshot_proc_entries() {
        if uid != my_uid || pid == my_pid {
            continue;
        }
        let Some(name) = names.first() else {
            continue;
        };
        if is_protected(name) || found.contains_key(name) {
            continue;
        }
        found.insert(
            name.clone(),
            RunningProcessInfo {
                process_name: name.clone(),
                display_name: unix_common::display_name_from_process(name),
                window_title: String::new(),
            },
        );
    }
    let mut list: Vec<RunningProcessInfo> = found.into_values().collect();
    list.sort_by_key(|a| a.display_name.to_lowercase());
    list
}

fn hyprland_foreground_window() -> Option<ForegroundWindow> {
    let raw = hyprland_request("j/activewindow")?;
    let win: Value = serde_json::from_str(&raw).ok()?;
    let addr_str = win["address"].as_str()?;
    let handle = usize::from_str_radix(addr_str.trim_start_matches("0x"), 16).ok()?;
    let title = win["title"].as_str().unwrap_or("").to_string();
    let pid = win["pid"].as_u64().unwrap_or(0) as u32;
    let class = win["class"].as_str().unwrap_or("").to_lowercase();
    let process_name = if pid > 0 {
        proc_names_for_pid(pid)
            .into_iter()
            .next()
            .filter(|n| !n.is_empty())
            .unwrap_or(class)
    } else {
        class
    };
    if process_name.is_empty() || title.is_empty() {
        return None;
    }
    Some(ForegroundWindow {
        handle,
        process_name,
        title,
    })
}

pub struct LinuxGuardExecutor;

impl GuardExecutor for LinuxGuardExecutor {
    fn running_process_names(&self) -> HashSet<String> {
        get_running_process_names()
    }

    fn terminate_process_by_name(&mut self, process_name: &str) -> bool {
        terminate_process_by_name(process_name)
    }

    fn foreground_window(&self) -> Option<ForegroundWindow> {
        hyprland_foreground_window()
    }

    fn minimize_window(&mut self, handle: usize) {
        if handle != 0 && hyprland_socket_path().is_some() {
            let cmd =
                format!("dispatch movetoworkspacesilent special:minimized,address:0x{handle:x}");
            let _ = hyprland_request(&cmd);
        }
    }
}

pub fn set_window_opacity(_window: &Window, _opacity: f64) {
    // WebKitGTK visual opacity is applied through bridge::push_window_opacity so it works
    // identically across X11 and Wayland/Hyprland compositors.
}

pub fn start_window_drag(_window: &Window) {}

fn hyprland_window_and_work_area() -> Option<(PixelRect, WorkArea)> {
    let clients_raw = hyprland_request("j/clients")?;
    let monitors_raw = hyprland_request("j/monitors")?;
    let clients: Vec<Value> = serde_json::from_str(&clients_raw).ok()?;
    let monitors: Vec<Value> = serde_json::from_str(&monitors_raw).ok()?;
    let my_pid = std::process::id() as u64;
    let me = clients
        .iter()
        .find(|c| c["pid"].as_u64() == Some(my_pid) && c["title"].as_str() == Some("Focused"))?;
    let at = me["at"].as_array()?;
    let size = me["size"].as_array()?;
    let mon_id = me["monitor"].as_i64()?;
    let mon = monitors.iter().find(|m| m["id"].as_i64() == Some(mon_id))?;

    let scale = mon["scale"].as_f64().unwrap_or(1.0).max(0.5);
    let to_px = |v: f64| (v * scale).round() as i32;

    let rect = PixelRect {
        x: to_px(at.first()?.as_f64()?),
        y: to_px(at.get(1)?.as_f64()?),
        width: to_px(size.first()?.as_f64()?),
        height: to_px(size.get(1)?.as_f64()?),
    };

    let mx = to_px(mon["x"].as_f64().unwrap_or(0.0));
    let my = to_px(mon["y"].as_f64().unwrap_or(0.0));
    let mw = mon["width"].as_i64().unwrap_or(1920) as i32;
    let mh = mon["height"].as_i64().unwrap_or(1080) as i32;
    let reserved = mon["reserved"].as_array();
    let r_left = reserved
        .and_then(|a| a.first())
        .and_then(Value::as_f64)
        .map(to_px)
        .unwrap_or(0);
    let r_top = reserved
        .and_then(|a| a.get(1))
        .and_then(Value::as_f64)
        .map(to_px)
        .unwrap_or(0);
    let r_right = reserved
        .and_then(|a| a.get(2))
        .and_then(Value::as_f64)
        .map(to_px)
        .unwrap_or(0);
    let r_bottom = reserved
        .and_then(|a| a.get(3))
        .and_then(Value::as_f64)
        .map(to_px)
        .unwrap_or(0);

    let work = WorkArea {
        left: mx + r_left,
        top: my + r_top,
        right: mx + mw - r_right,
        bottom: my + mh - r_bottom,
    };
    Some((rect, work))
}

pub fn get_window_and_work_area(window: &Window) -> Option<(PixelRect, WorkArea)> {
    hyprland_window_and_work_area().or_else(|| unix_common::window_and_work_area_from_tao(window))
}

pub fn set_pinned(window: &Window, drawer: &Window, pinned: bool) {
    unix_common::set_pinned_tao(window, drawer, pinned);
}

pub fn set_maximized(window: &Window, maximized: bool) {
    unix_common::set_maximized_tao(window, maximized);
}

pub fn show_popup_at(
    drawer: &Window,
    x: i32,
    y: i32,
    physical_w: i32,
    physical_h: i32,
    topmost: bool,
) {
    if physical_w <= 0 || physical_h <= 0 {
        return;
    }
    drawer.set_inner_size(PhysicalSize::new(physical_w as u32, physical_h as u32));
    drawer.set_outer_position(PhysicalPosition::new(x, y));
    drawer.set_always_on_top(topmost);
    drawer.set_visible(true);

    if hyprland_socket_path().is_some() {
        let scale = drawer.scale_factor().max(0.5);
        let lx = (f64::from(x) / scale).round() as i32;
        let ly = (f64::from(y) / scale).round() as i32;
        let _ = hyprland_request(&format!(
            "dispatch movewindowpixel exact {lx} {ly},title:^Focused Drawer$"
        ));
    }
}

pub fn hide_popup(drawer: &Window) {
    unix_common::hide_popup_tao(drawer);
}

pub fn hide_to_tray(window: &Window) {
    unix_common::hide_to_tray_tao(window);
}

pub fn set_window_bounds(
    window: &Window,
    pos: Option<(i32, i32)>,
    physical_w: i32,
    physical_h: i32,
) {
    unix_common::set_window_bounds_tao(window, pos, physical_w, physical_h);
}

pub fn spawn_hotkey_thread(_proxy: EventLoopProxy<UserEvent>) {
    // Wayland disallows global key grabs from normal apps. Bind `focused --toggle`
    // in your compositor config (e.g. Hyprland/Omarchy) to toggle Focused from anywhere.
}

pub fn set_run_on_startup(enabled: bool) {
    let config_dir = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("HOME")
                .filter(|v| !v.is_empty())
                .map(|home| PathBuf::from(home).join(".config"))
        });
    let Some(config_dir) = config_dir else {
        return;
    };
    let desktop_path = config_dir.join("autostart").join("focused.desktop");
    if !enabled {
        let _ = std::fs::remove_file(desktop_path);
        return;
    }
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    if let Some(parent) = desktop_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let exec_escaped = exe.display().to_string().replace('"', "\\\"");
    let content = format!(
        "[Desktop Entry]\nType=Application\nName=Focused\nExec=\"{exec_escaped}\"\nTerminal=false\nX-GNOME-Autostart-enabled=true\n"
    );
    let _ = std::fs::write(desktop_path, content);
}

pub fn show_load_error(error: &str) {
    let msg = format!(
        "Focused left your data unchanged. Check file permissions or restore a valid backup, then reopen Focused.\n\n{error}"
    );
    eprintln!("Focused could not load your data:\n{msg}");
    let _ = Command::new("notify-send")
        .args(["Focused could not load your data", &msg])
        .spawn();
}

pub fn open_data_folder(file_path: &Path) {
    let target = file_path.parent().unwrap_or(file_path);
    let _ = Command::new("xdg-open").arg(target).spawn();
}

/// Syncs enabled site domains into `/etc/hosts` via `pkexec` (polkit).
pub fn sync_hosts_file(domains: &[String]) -> Result<String, String> {
    let safe_domains = sanitize_hosts_domains(domains);
    let existing = std::fs::read_to_string("/etc/hosts").unwrap_or_default();
    let final_content = build_unix_hosts_content(&existing, &safe_domains);

    let tmp_file = std::env::temp_dir().join(format!(
        "focused-hosts-{}.tmp",
        chrono::Utc::now().timestamp_millis()
    ));
    std::fs::write(&tmp_file, final_content).map_err(|e| e.to_string())?;

    let status = Command::new("pkexec")
        .args([
            "sh",
            "-c",
            "cp \"$1\" /etc/hosts && chmod 644 /etc/hosts",
            "focused-hosts",
        ])
        .arg(&tmp_file)
        .status();

    let _ = std::fs::remove_file(&tmp_file);

    match status {
        Ok(exit) if exit.success() => {
            let _ = Command::new("resolvectl").arg("flush-caches").status();
            if safe_domains.is_empty() {
                Ok("Cleared Focused blocks from /etc/hosts.".into())
            } else {
                Ok(format!(
                    "Synced {} domains to /etc/hosts.",
                    safe_domains.len()
                ))
            }
        }
        Ok(_) => Err(
            "Admin prompt cancelled or polkit unavailable. Tab Guard is still active with zero admin rights."
                .into(),
        ),
        Err(_) => Err(
            "Could not run pkexec to update /etc/hosts. Install polkit or sync /etc/hosts manually."
                .into(),
        ),
    }
}
