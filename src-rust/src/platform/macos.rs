use crate::platform::{build_unix_hosts_content, sanitize_hosts_domains, unix_common};
use crate::UserEvent;
use focused::domain::geometry::{PixelRect, WorkArea};
use focused::domain::guard::GuardExecutor;
use focused::domain::models::RunningProcessInfo;
use focused::domain::validation::{is_protected, ForegroundWindow};
use std::collections::{HashMap, HashSet};
use std::fs::OpenOptions;
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use tao::dpi::{PhysicalPosition, PhysicalSize};
use tao::event_loop::{EventLoopBuilder, EventLoopProxy};
use tao::window::{Icon as TaoIcon, Window, WindowBuilder};
use uuid::Uuid;
use wry::{WebView, WebViewBuilder};

pub type GuardBackend = MacOsGuardExecutor;

pub fn new_guard_executor() -> GuardBackend {
    MacOsGuardExecutor
}

pub fn init_process() {}

pub fn configure_event_loop(_builder: &mut EventLoopBuilder<UserEvent>) {}

pub fn configure_main_window_builder(
    builder: WindowBuilder,
    _taskbar_icon: Option<TaoIcon>,
) -> WindowBuilder {
    builder
}

pub fn configure_drawer_window_builder(builder: WindowBuilder, _owner: &Window) -> WindowBuilder {
    builder
}

pub fn build_platform_webview<'a>(builder: WebViewBuilder<'a>, window: &'a Window) -> WebView {
    builder.build(window).expect("build webview")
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
    let base = std::env::var_os("HOME")
        .filter(|v| !v.is_empty())
        .map(|home| {
            PathBuf::from(home)
                .join("Library")
                .join("Application Support")
        })
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("lockin-app")
        .join("data")
        .join("lockin-data.json")
}

fn instance_socket_path() -> PathBuf {
    // macOS $TMPDIR is per-user (mode 0700) and short enough to stay within SUN_LEN (104 bytes).
    if let Some(tmp) = std::env::var_os("TMPDIR").filter(|v| !v.is_empty()) {
        return PathBuf::from(tmp).join("focused.sock");
    }
    std::env::temp_dir().join("focused.sock")
}

pub fn acquire_single_instance_or_focus() -> bool {
    unix_common::acquire_single_instance(instance_socket_path())
}

pub fn start_instance_listener(proxy: EventLoopProxy<UserEvent>) {
    unix_common::start_instance_listener(proxy);
}

fn snapshot_macos_processes() -> Vec<(u32, String)> {
    let Ok(output) = Command::new("ps").args(["-axo", "pid=,comm="]).output() else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut out = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.splitn(2, char::is_whitespace);
        let Some(pid_str) = parts.next() else {
            continue;
        };
        let Some(comm_raw) = parts.next() else {
            continue;
        };
        let Ok(pid) = pid_str.trim().parse::<u32>() else {
            continue;
        };
        let comm = Path::new(comm_raw.trim())
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(comm_raw.trim())
            .trim()
            .to_lowercase();
        if !comm.is_empty() {
            out.push((pid, comm));
        }
    }
    out
}

pub fn get_running_process_names() -> HashSet<String> {
    let mut set = HashSet::new();
    for (_pid, name) in snapshot_macos_processes() {
        if !name.ends_with(".exe") {
            set.insert(format!("{name}.exe"));
        }
        set.insert(name);
    }
    set
}

pub fn terminate_process_by_name(target: &str) -> bool {
    let trimmed = target.trim().to_lowercase();
    let stem = trimmed.trim_end_matches(".exe");
    if stem.is_empty() || is_protected(&trimmed) || is_protected(stem) {
        return false;
    }
    let my_pid = std::process::id();
    let mut killed_any = false;
    for (pid, name) in snapshot_macos_processes() {
        if pid == my_pid {
            continue;
        }
        if (name == stem || name == trimmed) && unix_common::send_sigterm(pid) {
            killed_any = true;
        }
    }
    killed_any
}

pub fn list_visible_apps() -> Vec<RunningProcessInfo> {
    let mut found: HashMap<String, RunningProcessInfo> = HashMap::new();
    let script = r#"tell application "System Events" to get name of every application process whose background only is false"#;
    if let Ok(output) = Command::new("osascript").args(["-e", script]).output() {
        if output.status.success() {
            let text = String::from_utf8_lossy(&output.stdout);
            for raw in text.split(',') {
                let name = raw.trim();
                if name.is_empty() {
                    continue;
                }
                let lower = name.to_lowercase();
                if is_protected(&lower) || found.contains_key(&lower) {
                    continue;
                }
                found.insert(
                    lower.clone(),
                    RunningProcessInfo {
                        process_name: lower,
                        display_name: name.to_string(),
                        window_title: String::new(),
                    },
                );
            }
        }
    }
    if found.is_empty() {
        let my_pid = std::process::id();
        for (pid, name) in snapshot_macos_processes() {
            if pid == my_pid || is_protected(&name) || found.contains_key(&name) {
                continue;
            }
            found.insert(
                name.clone(),
                RunningProcessInfo {
                    process_name: name.clone(),
                    display_name: unix_common::display_name_from_process(&name),
                    window_title: String::new(),
                },
            );
        }
    }
    let mut list: Vec<RunningProcessInfo> = found.into_values().collect();
    list.sort_by_key(|a| a.display_name.to_lowercase());
    list
}

fn frontmost_window_macos() -> Option<ForegroundWindow> {
    let script = r#"
tell application "System Events"
  set frontApp to first application process whose frontmost is true
  set appName to name of frontApp
  set appPid to unix id of frontApp
  set winTitle to ""
  try
    set winTitle to name of front window of frontApp
  end try
  return (appPid as text) & tab & appName & tab & winTitle
end tell
"#;
    let output = Command::new("osascript")
        .args(["-e", script])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut parts = text.trim_end_matches(['\r', '\n']).splitn(3, '\t');
    let pid = parts.next()?.trim().parse::<usize>().ok()?;
    let app_name = parts.next()?.trim().to_lowercase();
    let title = parts.next()?.trim().to_string();
    if app_name.is_empty() || title.is_empty() {
        return None;
    }
    Some(ForegroundWindow {
        handle: pid,
        process_name: app_name,
        title,
    })
}

pub struct MacOsGuardExecutor;

impl GuardExecutor for MacOsGuardExecutor {
    fn running_process_names(&self) -> HashSet<String> {
        get_running_process_names()
    }

    fn terminate_process_by_name(&mut self, process_name: &str) -> bool {
        terminate_process_by_name(process_name)
    }

    fn foreground_window(&self) -> Option<ForegroundWindow> {
        frontmost_window_macos()
    }

    fn minimize_window(&mut self, handle: usize) {
        if handle == 0 {
            return;
        }
        let script = format!(
            r#"tell application "System Events" to set visible of (first application process whose unix id is {handle}) to false"#
        );
        let _ = Command::new("osascript").args(["-e", &script]).status();
    }
}

pub fn set_window_opacity(_window: &Window, _opacity: f64) {}

pub fn start_window_drag(_window: &Window) {}

pub fn get_window_and_work_area(window: &Window) -> Option<(PixelRect, WorkArea)> {
    unix_common::window_and_work_area_from_tao(window)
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

pub fn spawn_hotkey_thread(_proxy: EventLoopProxy<UserEvent>) {}

pub fn set_run_on_startup(enabled: bool) {
    let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) else {
        return;
    };
    let plist_path = PathBuf::from(home)
        .join("Library")
        .join("LaunchAgents")
        .join("dev.christianw.focused.plist");
    if !enabled {
        let _ = std::fs::remove_file(plist_path);
        return;
    }
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    if let Some(parent) = plist_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let escaped = exe
        .display()
        .to_string()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    let content = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>dev.christianw.focused</string>
  <key>ProgramArguments</key>
  <array>
    <string>{escaped}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
"#
    );
    let _ = std::fs::write(plist_path, content);
}

pub fn show_load_error(error: &str) {
    let msg = format!(
        "Focused left your data unchanged. Check file permissions or restore a valid backup, then reopen Focused.\n\n{error}"
    );
    eprintln!("Focused could not load your data:\n{msg}");
    let escaped = msg.replace('\\', "\\\\").replace('"', "\\\"");
    let _ = Command::new("osascript")
        .args([
            "-e",
            &format!(
                r#"display alert "Focused could not load your data" message "{escaped}" as critical"#
            ),
        ])
        .status();
}

pub fn open_data_folder(file_path: &Path) {
    let _ = Command::new("open").arg("-R").arg(file_path).spawn();
}

/// Syncs enabled site domains into `/etc/hosts` via macOS administrator prompt using a private
/// 0600 staging file and an atomic swap inside `/etc`.
pub fn sync_hosts_file(domains: &[String]) -> Result<String, String> {
    let safe_domains = sanitize_hosts_domains(domains);
    let existing = std::fs::read_to_string("/etc/hosts").unwrap_or_default();
    let final_content = build_unix_hosts_content(&existing, &safe_domains);

    let staging_dir = crate::store::data_file_path()
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(std::env::temp_dir);
    let _ = std::fs::create_dir_all(&staging_dir);
    let tmp_file = staging_dir.join(format!("focused-hosts-{}.tmp", Uuid::new_v4()));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&tmp_file)
        .map_err(|e| e.to_string())?;
    file.write_all(final_content.as_bytes())
        .map_err(|e| e.to_string())?;
    drop(file);

    let tmp_escaped = tmp_file.display().to_string().replace('\'', "'\\''");
    let shell_cmd = format!(
        "t=$(mktemp /etc/.focused-hosts.XXXXXX) && cp '{tmp_escaped}' \"$t\" && chmod 644 \"$t\" && mv -f \"$t\" /etc/hosts && dscacheutil -flushcache && killall -HUP mDNSResponder"
    );
    let applescript = format!(
        "do shell script \"{}\" with administrator privileges",
        shell_cmd.replace('\\', "\\\\").replace('"', "\\\"")
    );

    let status = Command::new("osascript")
        .args(["-e", &applescript])
        .status();

    let _ = std::fs::remove_file(&tmp_file);

    match status {
        Ok(exit) if exit.success() => {
            if safe_domains.is_empty() {
                Ok("Cleared Focused blocks from /etc/hosts & flushed DNS.".into())
            } else {
                Ok(format!(
                    "Synced {} domains to /etc/hosts & flushed DNS.",
                    safe_domains.len()
                ))
            }
        }
        _ => {
            Err("Admin prompt cancelled. Tab Guard is still active with zero admin rights.".into())
        }
    }
}
