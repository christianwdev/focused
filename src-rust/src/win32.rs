use crate::models::{GuardedSite, RunningProcessInfo};
use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::process::Command;
use std::os::windows::process::CommandExt;

use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, BOOL, ERROR_ALREADY_EXISTS, HWND, INVALID_HANDLE_VALUE, LPARAM, RECT,
};
use windows_sys::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY_CURRENT_USER, KEY_SET_VALUE, REG_SZ,
};
use windows_sys::Win32::System::Threading::{
    CreateMutexW, GetCurrentProcessId, OpenProcess, TerminateProcess, PROCESS_TERMINATE,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowW, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
    GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible, PostMessageW, SetForegroundWindow,
    SetLayeredWindowAttributes, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE,
    HTCAPTION, LWA_ALPHA, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOZORDER,
    SW_MINIMIZE, SW_RESTORE, SW_SHOW, WM_NCLBUTTONDOWN, WS_EX_LAYERED,
};

const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const PROTECTED_PROCESSES: &[&str] = &[
    "system",
    "registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "services.exe",
    "lsass.exe",
    "svchost.exe",
    "winlogon.exe",
    "dwm.exe",
    "explorer.exe",
    "taskhostw.exe",
    "sihost.exe",
    "ctfmon.exe",
    "shellexperiencehost.exe",
    "startmenuexperiencehost.exe",
    "searchhost.exe",
    "runtimebroker.exe",
    "fontdrvhost.exe",
    "audiodg.exe",
    "spoolsv.exe",
    "taskmgr.exe",
    "cmd.exe",
    "powershell.exe",
    "pwsh.exe",
    "conhost.exe",
    "windowsterminal.exe",
    "focused.exe",
    "lockin.exe",
    "msedgewebview2.exe",
    // Riot Vanguard & live match protection — NEVER touch these!
    "vgc.exe",
    "vgtray.exe",
    "vgk.sys",
    "valorant-win64-shipping.exe",
    "league of legends.exe",
];

const BROWSER_PROCESSES: &[&str] = &[
    "chrome.exe",
    "msedge.exe",
    "brave.exe",
    "firefox.exe",
    "opera.exe",
    "opera_gx.exe",
    "vivaldi.exe",
    "arc.exe",
    "zen.exe",
    "waterfox.exe",
    "thorium.exe",
    "chromium.exe",
];

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
}

fn from_wide(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

pub fn is_protected(proc_name: &str) -> bool {
    let lower = proc_name.to_lowercase();
    PROTECTED_PROCESSES.iter().any(|p| *p == lower)
}

pub fn normalize_process_name(raw: &str) -> String {
    let trimmed = raw.trim().trim_matches('"').trim_matches('\'').to_lowercase();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.ends_with(".exe") {
        trimmed
    } else {
        format!("{trimmed}.exe")
    }
}

pub fn validate_process_name(raw: &str) -> Result<String, String> {
    let norm = normalize_process_name(raw);
    if norm.len() < 5 || norm.len() > 85 {
        return Err("Enter a valid Windows executable like discord.exe or steam.exe.".into());
    }
    let valid_chars = norm
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '));
    if !valid_chars || !norm.ends_with(".exe") {
        return Err("Enter a valid Windows executable like discord.exe or steam.exe.".into());
    }
    if is_protected(&norm) {
        return Err(format!("{norm} is protected and cannot be locked."));
    }
    Ok(norm)
}

pub fn validate_domain(raw: &str) -> Result<(String, Vec<String>), String> {
    let cleaned = raw
        .trim()
        .to_lowercase()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_start_matches("www.")
        .split('/')
        .next()
        .unwrap_or("")
        .split('?')
        .next()
        .unwrap_or("")
        .trim()
        .to_string();

    if cleaned.len() < 4
        || !cleaned.contains('.')
        || !cleaned
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
    {
        return Err("Enter a valid domain like x.com, youtube.com, or reddit.com.".into());
    }
    let variants = vec![cleaned.clone(), format!("www.{cleaned}")];
    Ok((cleaned, variants))
}

/// Ensures only one Focused instance runs on the active desktop.
/// If an instance is already visible/reachable on this desktop, focuses it.
/// If a stale/unreachable instance holds the mutex with no window on this desktop, replaces it cleanly.
pub fn acquire_single_instance_or_focus() -> bool {
    unsafe {
        let name = to_wide("Local\\LockInNativeRustSingleInstance");
        let _handle = CreateMutexW(std::ptr::null(), 1, name.as_ptr());
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let title = to_wide("Focused");
            let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
            if !hwnd.is_null() {
                ShowWindow(hwnd, SW_RESTORE);
                ShowWindow(hwnd, SW_SHOW);
                SetForegroundWindow(hwnd);
                return false;
            }
            // No reachable Focused window on this desktop — kill any stale Focused.exe / LockIn.exe and launch fresh
            let my_pid = GetCurrentProcessId();
            for (pid, pname) in snapshot_processes() {
                if pid != my_pid && (pname == "focused.exe" || pname == "lockin.exe") {
                    let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
                    if !h.is_null() {
                        TerminateProcess(h, 0);
                        CloseHandle(h);
                    }
                }
            }
        }
        true
    }
}

/// Ultra-fast native Win32 process snapshot (<0.5ms, zero process spawning).
pub fn snapshot_processes() -> HashMap<u32, String> {
    let mut map = HashMap::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return map;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(snap, &mut entry) != 0 {
            loop {
                let name = from_wide(&entry.szExeFile).to_lowercase();
                if !name.is_empty() {
                    map.insert(entry.th32ProcessID, name);
                }
                if Process32NextW(snap, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);
    }
    map
}

pub fn get_running_process_names() -> HashSet<String> {
    snapshot_processes().into_values().collect()
}

pub fn terminate_process_by_name(target: &str) -> bool {
    let norm = normalize_process_name(target);
    if is_protected(&norm) {
        return false;
    }
    let procs = snapshot_processes();
    let mut killed_any = false;
    for (pid, name) in procs {
        if name == norm {
            unsafe {
                let handle = OpenProcess(PROCESS_TERMINATE, 0, pid);
                if !handle.is_null() {
                    if TerminateProcess(handle, 1) != 0 {
                        killed_any = true;
                    }
                    CloseHandle(handle);
                }
            }
        }
    }
    killed_any
}

struct EnumCtx {
    procs: HashMap<u32, String>,
    found: HashMap<String, RunningProcessInfo>,
}

unsafe extern "system" fn enum_windows_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
    if IsWindowVisible(hwnd) == 0 {
        return 1;
    }
    let mut title_buf = [0u16; 256];
    let len = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
    if len <= 0 {
        return 1;
    }
    let title = String::from_utf16_lossy(&title_buf[..len as usize]).trim().to_string();
    if title.is_empty() {
        return 1;
    }
    let mut pid: u32 = 0;
    GetWindowThreadProcessId(hwnd, &mut pid);
    let ctx = &mut *(lparam as *mut EnumCtx);
    if let Some(pname) = ctx.procs.get(&pid) {
        if !is_protected(pname) && !ctx.found.contains_key(pname) {
            let base = pname.trim_end_matches(".exe");
            let mut chars = base.chars();
            let display = match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => pname.clone(),
            };
            ctx.found.insert(
                pname.clone(),
                RunningProcessInfo {
                    process_name: pname.clone(),
                    display_name: display,
                    window_title: title.chars().take(72).collect(),
                },
            );
        }
    }
    1
}

pub fn list_visible_apps() -> Vec<RunningProcessInfo> {
    let mut ctx = EnumCtx {
        procs: snapshot_processes(),
        found: HashMap::new(),
    };
    unsafe {
        EnumWindows(Some(enum_windows_cb), &mut ctx as *mut EnumCtx as LPARAM);
    }
    let mut list: Vec<RunningProcessInfo> = ctx.found.into_values().collect();
    list.sort_by(|a, b| a.display_name.to_lowercase().cmp(&b.display_name.to_lowercase()));
    list
}

pub struct ForegroundInfo {
    pub hwnd: HWND,
    pub process_name: String,
    pub title: String,
}

pub fn get_foreground_window_info() -> Option<ForegroundInfo> {
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut title_buf = [0u16; 512];
        let len = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
        if len <= 0 {
            return None;
        }
        let title = String::from_utf16_lossy(&title_buf[..len as usize]);
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return None;
        }
        let procs = snapshot_processes();
        let process_name = procs.get(&pid)?.clone();
        Some(ForegroundInfo {
            hwnd,
            process_name,
            title,
        })
    }
}

pub fn match_blocked_site<'a>(
    fg: &ForegroundInfo,
    sites: &'a [GuardedSite],
) -> Option<&'a GuardedSite> {
    if !BROWSER_PROCESSES.iter().any(|b| *b == fg.process_name) {
        return None;
    }
    let title_lower = fg.title.to_lowercase();
    for site in sites {
        for kw in &site.title_keywords {
            let needle = kw.trim().to_lowercase();
            if !needle.is_empty() && title_lower.contains(&needle) {
                return Some(site);
            }
        }
    }
    None
}

pub fn minimize_hwnd(hwnd: HWND) {
    unsafe {
        if !hwnd.is_null() {
            ShowWindow(hwnd, SW_MINIMIZE);
        }
    }
}

pub fn set_window_opacity(hwnd: HWND, opacity: f64) {
    unsafe {
        if hwnd.is_null() {
            return;
        }
        let clamped = opacity.clamp(0.75, 1.0);
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if clamped >= 0.995 {
            // IMPORTANT: Keep WS_EX_LAYERED OFF at 100% opacity so WebView2 DirectComposition never freezes!
            if (ex_style & (WS_EX_LAYERED as isize)) != 0 {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style & !(WS_EX_LAYERED as isize));
            }
        } else {
            let alpha = (clamped * 255.0).round() as u8;
            if (ex_style & (WS_EX_LAYERED as isize)) == 0 {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style | (WS_EX_LAYERED as isize));
            }
            SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA);
        }
    }
}

pub fn start_window_drag(hwnd: HWND) {
    unsafe {
        if !hwnd.is_null() {
            ReleaseCapture();
            PostMessageW(hwnd, WM_NCLBUTTONDOWN, HTCAPTION as usize, 0);
        }
    }
}

/// Returns the current physical window rect `(x, y, width, height)`.
pub fn get_window_rect_px(hwnd: HWND) -> Option<(i32, i32, i32, i32)> {
    unsafe {
        if hwnd.is_null() {
            return None;
        }
        let mut rc: RECT = std::mem::zeroed();
        if GetWindowRect(hwnd, &mut rc) != 0 {
            Some((rc.left, rc.top, rc.right - rc.left, rc.bottom - rc.top))
        } else {
            None
        }
    }
}

/// Returns the taskbar-safe work area `(left, top, right, bottom)` of the monitor nearest `hwnd`.
pub fn get_work_area_px(hwnd: HWND) -> Option<(i32, i32, i32, i32)> {
    unsafe {
        if hwnd.is_null() {
            return None;
        }
        let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        if hmon.is_null() {
            return None;
        }
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(hmon, &mut info) != 0 {
            let r = info.rcWork;
            Some((r.left, r.top, r.right, r.bottom))
        } else {
            None
        }
    }
}

/// Computes a top-left-anchored, taskbar-safe position ONLY if moving is required to keep
/// the resized window inside the monitor work area.
/// Returns `None` (`SWP_NOMOVE`) whenever `(cur_x, cur_y)` already fits — keeping Windows DWM's
/// top-left DirectComposition swapchain origin locked so there is ZERO 1-frame jump/clip glitch!
pub fn compute_top_left_safe_pos(
    hwnd: HWND,
    target_w: i32,
    target_h: i32,
) -> Option<(i32, i32)> {
    let (cur_x, cur_y, _cur_w, _cur_h) = get_window_rect_px(hwnd)?;
    let (wl, wt, wr, wb) = get_work_area_px(hwnd)?;

    let pad = 8;
    let max_x = (wr - target_w - pad).max(wl + pad);
    let max_y = (wb - target_h - pad).max(wt + pad);
    let clamped_x = cur_x.clamp(wl + pad, max_x);
    let clamped_y = cur_y.clamp(wt + pad, max_y);

    if clamped_x == cur_x && clamped_y == cur_y {
        None
    } else {
        Some((clamped_x, clamped_y))
    }
}

/// Performs a single non-blocking Win32 bounds update on a helper thread via `SWP_ASYNCWINDOWPOS`.
/// All visual motion is performed on the GPU at native refresh rate (120/144Hz) inside our
/// transparent WebView2 canvas so there is zero OS-window resize stutter or `tao` re-entrancy.
pub fn set_window_bounds_async(
    hwnd: HWND,
    pos: Option<(i32, i32)>,
    physical_w: i32,
    physical_h: i32,
) {
    if hwnd.is_null() || physical_w <= 0 || physical_h <= 0 {
        return;
    }
    let hwnd_raw = hwnd as usize;
    std::thread::spawn(move || unsafe {
        let mut flags = SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
        let (x, y) = match pos {
            Some((px, py)) => (px, py),
            None => {
                flags |= SWP_NOMOVE;
                (0, 0)
            }
        };
        SetWindowPos(
            hwnd_raw as HWND,
            std::ptr::null_mut(),
            x,
            y,
            physical_w,
            physical_h,
            flags,
        );
    });
}

pub fn set_run_on_startup(enabled: bool) {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let exe_str = format!("\"{}\"", exe.display());
    let subkey = to_wide("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    let value_name = to_wide("Focused");
    let legacy_name = to_wide("LockIn");

    unsafe {
        let mut hkey = std::ptr::null_mut();
        if RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_SET_VALUE, &mut hkey) == 0 {
            RegDeleteValueW(hkey, legacy_name.as_ptr());
            if enabled {
                let data = to_wide(&exe_str);
                let byte_len = (data.len() * 2) as u32;
                RegSetValueExW(
                    hkey,
                    value_name.as_ptr(),
                    0,
                    REG_SZ,
                    data.as_ptr() as *const u8,
                    byte_len,
                );
            } else {
                RegDeleteValueW(hkey, value_name.as_ptr());
            }
            RegCloseKey(hkey);
        }
    }
}

pub fn open_data_folder(file_path: &Path) {
    let arg = format!("/select,\"{}\"", file_path.display());
    let _ = Command::new("explorer.exe")
        .raw_arg(arg)
        .spawn();
}

/// Syncs enabled site domains into C:\Windows\System32\drivers\etc\hosts via standard UAC prompt.
pub fn sync_hosts_file(domains: &[String]) -> Result<String, String> {
    let safe_domains: Vec<String> = domains
        .iter()
        .map(|d| d.trim().to_lowercase())
        .filter(|d| !d.is_empty() && d.contains('.') && d.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-'))
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();

    let tmp_dir = std::env::temp_dir();
    let stamp = chrono::Utc::now().timestamp_millis();
    let domains_file = tmp_dir.join(format!("lockin-domains-{stamp}.txt"));
    let script_file = tmp_dir.join(format!("lockin-hosts-{stamp}.ps1"));
    let status_file = tmp_dir.join(format!("lockin-status-{stamp}.txt"));

    let ps_script = r#"
param([string]$DomainsPath, [string]$StatusPath)
$ErrorActionPreference = 'Stop'
try {
  $hostsPath = "$env:SystemRoot\System32\drivers\etc\hosts"
  $startMarker = '# >>> LOCKIN-SITE-BLOCK-START'
  $endMarker = '# <<< LOCKIN-SITE-BLOCK-END'
  $existing = if (Test-Path $hostsPath) { Get-Content -Path $hostsPath -Raw -Encoding UTF8 } else { '' }
  $pattern = '(?ms)\r?\n?' + [regex]::Escape($startMarker) + '.*?' + [regex]::Escape($endMarker) + '\r?\n?'
  $cleaned = ([regex]::Replace($existing, $pattern, '')).TrimEnd()
  $domains = if (Test-Path $DomainsPath) { @(Get-Content -Path $DomainsPath | Where-Object { $_.Trim().Length -gt 0 }) } else { @() }
  if ($domains.Count -gt 0) {
    $lines = New-Object System.Collections.Generic.List[string]
    $lines.Add('')
    $lines.Add($startMarker)
    foreach ($d in $domains) {
      $lines.Add("0.0.0.0 $d")
      $lines.Add(":: $d")
    }
    $lines.Add($endMarker)
    $finalContent = $cleaned + ($lines -join "`r`n") + "`r`n"
  } else {
    $finalContent = $cleaned + "`r`n"
  }
  [System.IO.File]::WriteAllText($hostsPath, $finalContent, [System.Text.UTF8Encoding]::new($false))
  ipconfig /flushdns | Out-Null
  [System.IO.File]::WriteAllText($StatusPath, 'OK', [System.Text.UTF8Encoding]::new($false))
} catch {
  [System.IO.File]::WriteAllText($StatusPath, ('ERR:' + $_.Exception.Message), [System.Text.UTF8Encoding]::new($false))
  exit 1
}
"#;

    std::fs::write(&domains_file, safe_domains.join("\n")).map_err(|e| e.to_string())?;
    std::fs::write(&script_file, ps_script).map_err(|e| e.to_string())?;

    let launcher = format!(
        "$p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File','{}','-DomainsPath','{}','-StatusPath','{}'); exit $p.ExitCode",
        script_file.display().to_string().replace('\'', "''"),
        domains_file.display().to_string().replace('\'', "''"),
        status_file.display().to_string().replace('\'', "''")
    );

    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &launcher])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let status_text = std::fs::read_to_string(&status_file).unwrap_or_default();
    let _ = std::fs::remove_file(&domains_file);
    let _ = std::fs::remove_file(&script_file);
    let _ = std::fs::remove_file(&status_file);

    match output {
        Ok(out) if out.status.success() && status_text.trim() == "OK" => {
            if safe_domains.is_empty() {
                Ok("Cleared Focused blocks from Windows hosts & flushed DNS.".into())
            } else {
                Ok(format!(
                    "Synced {} domains to Windows hosts & flushed DNS.",
                    safe_domains.len()
                ))
            }
        }
        _ => {
            if let Some(err) = status_text.strip_prefix("ERR:") {
                Err(err.to_string())
            } else {
                Err("Admin prompt cancelled. Tab Guard is still active with zero admin rights.".into())
            }
        }
    }
}
