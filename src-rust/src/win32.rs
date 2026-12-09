use focused::domain::geometry::{PixelRect, WorkArea};
use focused::domain::guard::GuardExecutor;
use focused::domain::models::RunningProcessInfo;
use focused::domain::validation::{
    is_protected, is_safe_hosts_domain, normalize_process_name, ForegroundWindow,
};
use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;

use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, BOOL, ERROR_ALREADY_EXISTS, HWND, INVALID_HANDLE_VALUE, LPARAM,
    RECT, SYSTEMTIME,
};
use windows_sys::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE, DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_DONOTROUND,
};
use windows_sys::Win32::Graphics::Gdi::{
    CreateRectRgn, DeleteObject, GetMonitorInfoW, MonitorFromWindow, SetWindowRgn, MONITORINFO,
    MONITOR_DEFAULTTONEAREST,
};
use windows_sys::Win32::Storage::FileSystem::{
    MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY_CURRENT_USER, KEY_SET_VALUE,
    REG_SZ,
};
use windows_sys::Win32::System::SystemInformation::GetLocalTime;
use windows_sys::Win32::System::Threading::{
    CreateMutexW, GetCurrentProcessId, OpenProcess, TerminateProcess, PROCESS_TERMINATE,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, ReleaseCapture, VK_LBUTTON,
};
use windows_sys::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowW, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
    GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible, PostMessageW, SetForegroundWindow,
    SetLayeredWindowAttributes, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE,
    HTCAPTION, LWA_ALPHA, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOCOPYBITS, SWP_NOMOVE,
    SWP_NOZORDER, SW_MINIMIZE, SW_RESTORE, SW_SHOW, WM_NCLBUTTONDOWN, WS_EX_LAYERED,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn from_wide(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

/// Sets the Windows AppUserModelID so Taskbar grouping and OS metadata identify the app as Focused.
pub fn set_app_user_model_id(app_id: &str) {
    let wide = to_wide(app_id);
    // SAFETY: `wide` is a valid null-terminated UTF-16 string that outlives the call.
    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(wide.as_ptr());
    }
}

/// Returns today's local calendar date as `YYYY-MM-DD` using Win32 `GetLocalTime`.
/// Avoids `chrono::Local` (`windows-link` `raw-dylib` `kernel32.dll`), whose generated import
/// archive collides with `parking_lot_core`'s `kernel32.dll` `raw-dylib` on `windows-gnu`.
pub fn local_today_key() -> String {
    // SAFETY: `GetLocalTime` populates all fields of a valid stack-allocated `SYSTEMTIME`.
    let st = unsafe {
        let mut st: SYSTEMTIME = std::mem::zeroed();
        GetLocalTime(&mut st);
        st
    };
    format!("{:04}-{:02}-{:02}", st.wYear, st.wMonth, st.wDay)
}

/// Atomically replaces `dst` with `src` on Windows (`MOVEFILE_REPLACE_EXISTING`).
pub fn atomic_replace_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    let src_w = to_wide(&src.to_string_lossy());
    let dst_w = to_wide(&dst.to_string_lossy());
    // SAFETY: `src_w` and `dst_w` are valid null-terminated UTF-16 buffers that outlive the call.
    let ok = unsafe {
        MoveFileExW(
            src_w.as_ptr(),
            dst_w.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if ok != 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

/// Ensures only one Focused instance runs on the active desktop.
/// If an instance is already visible/reachable on this desktop, focuses it.
/// If a stale/unreachable instance holds the mutex with no window on this desktop, replaces it cleanly.
pub fn acquire_single_instance_or_focus() -> bool {
    let name = to_wide("Local\\LockInNativeRustSingleInstance");
    // SAFETY: `name` is a valid null-terminated UTF-16 string. The OS automatically reclaims the
    // named mutex handle when the process exits, so leaking the handle for process lifetime is intentional.
    unsafe {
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
            // No reachable Focused window on this desktop — clean up any stale instance.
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
    }
    true
}

/// Ultra-fast native Win32 process snapshot (<0.5ms, zero process spawning).
pub fn snapshot_processes() -> HashMap<u32, String> {
    let mut map = HashMap::new();
    // SAFETY: `CreateToolhelp32Snapshot`, `Process32FirstW`, `Process32NextW`, and `CloseHandle`
    // are called with properly sized `PROCESSENTRY32W` and valid snapshot handle; the handle is
    // always closed before returning.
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
            // SAFETY: `OpenProcess` returns either null or a valid process handle with
            // `PROCESS_TERMINATE` rights, which is closed immediately after `TerminateProcess`.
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
    // SAFETY: Win32 `EnumWindows` invokes this callback synchronously on the calling thread with
    // `lparam` pointing to the stack-allocated `EnumCtx` in `list_visible_apps`.
    unsafe {
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut title_buf = [0u16; 256];
        let len = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
        if len <= 0 {
            return 1;
        }
        let title = String::from_utf16_lossy(&title_buf[..len as usize])
            .trim()
            .to_string();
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
    }
    1
}

pub fn list_visible_apps() -> Vec<RunningProcessInfo> {
    let mut ctx = EnumCtx {
        procs: snapshot_processes(),
        found: HashMap::new(),
    };
    // SAFETY: `EnumWindows` executes `enum_windows_cb` synchronously before returning, so `&mut ctx`
    // remains uniquely borrowed and valid for the entire enumeration.
    unsafe {
        EnumWindows(Some(enum_windows_cb), &mut ctx as *mut EnumCtx as LPARAM);
    }
    let mut list: Vec<RunningProcessInfo> = ctx.found.into_values().collect();
    list.sort_by_key(|a| a.display_name.to_lowercase());
    list
}

pub fn get_foreground_window_info() -> Option<ForegroundWindow> {
    // SAFETY: `GetForegroundWindow`, `GetWindowTextW`, and `GetWindowThreadProcessId` are invoked
    // on a non-null HWND with a stack-allocated UTF-16 buffer of known length.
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
        Some(ForegroundWindow {
            handle: hwnd as usize,
            process_name,
            title,
        })
    }
}

pub fn minimize_hwnd(hwnd: HWND) {
    if !hwnd.is_null() {
        // SAFETY: `hwnd` is checked non-null; `ShowWindow` safely validates window handles internally.
        unsafe {
            ShowWindow(hwnd, SW_MINIMIZE);
        }
    }
}

/// Native Win32 implementation of [`GuardExecutor`].
pub struct Win32GuardExecutor;

impl GuardExecutor for Win32GuardExecutor {
    fn running_process_names(&self) -> HashSet<String> {
        get_running_process_names()
    }

    fn terminate_process_by_name(&mut self, process_name: &str) -> bool {
        terminate_process_by_name(process_name)
    }

    fn foreground_window(&self) -> Option<ForegroundWindow> {
        get_foreground_window_info()
    }

    fn minimize_window(&mut self, handle: usize) {
        minimize_hwnd(handle as HWND);
    }
}

pub fn set_window_opacity(hwnd: HWND, opacity: f64) {
    if hwnd.is_null() {
        return;
    }
    let clamped = opacity.clamp(0.75, 1.0);
    // SAFETY: `hwnd` is our own live top-level window handle; toggling `WS_EX_LAYERED` and setting
    // alpha via `SetLayeredWindowAttributes` are standard Win32 extended-style operations.
    unsafe {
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
    if !hwnd.is_null() {
        // SAFETY: `hwnd` is our own live window handle; posting `WM_NCLBUTTONDOWN` with `HTCAPTION`
        // initiates native DWM dragging without blocking the message loop.
        unsafe {
            ReleaseCapture();
            PostMessageW(hwnd, WM_NCLBUTTONDOWN, HTCAPTION as usize, 0);
        }
    }
}

/// Returns the current physical window rect `(x, y, width, height)`.
pub fn get_window_rect_px(hwnd: HWND) -> Option<(i32, i32, i32, i32)> {
    if hwnd.is_null() {
        return None;
    }
    // SAFETY: `rc` is a zero-initialized stack `RECT` passed mutably to `GetWindowRect`.
    unsafe {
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
    if hwnd.is_null() {
        return None;
    }
    // SAFETY: `MONITORINFO` has `cbSize` properly initialized before calling `GetMonitorInfoW`.
    unsafe {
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

pub fn get_window_and_work_area(hwnd: HWND) -> Option<(PixelRect, WorkArea)> {
    let (x, y, width, height) = get_window_rect_px(hwnd)?;
    let (left, top, right, bottom) = get_work_area_px(hwnd)?;
    Some((
        PixelRect {
            x,
            y,
            width,
            height,
        },
        WorkArea {
            left,
            top,
            right,
            bottom,
        },
    ))
}

/// Computes a top-left-anchored, taskbar-safe position ONLY if moving is required to keep
/// the resized window inside the monitor work area.
/// Returns `None` (`SWP_NOMOVE`) whenever `(cur_x, cur_y)` already fits — keeping Windows DWM's
/// top-left DirectComposition swapchain origin locked so there is ZERO 1-frame jump/clip glitch.
pub fn compute_top_left_safe_pos(hwnd: HWND, target_w: i32, target_h: i32) -> Option<(i32, i32)> {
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

/// Returns true while the primary mouse button is physically pressed (e.g. during a window drag).
pub fn is_left_mouse_button_down() -> bool {
    // SAFETY: `GetAsyncKeyState` is a stateless Win32 input query.
    unsafe { (GetAsyncKeyState(i32::from(VK_LBUTTON)) as u16 & 0x8000) != 0 }
}

/// Disables Windows 11's automatic 1px DWM accent border and system corner rounding so
/// custom CSS-rounded transparent surfaces and `SetWindowRgn` clips never show a system border.
pub fn disable_dwm_border_and_rounding(hwnd: HWND) {
    if hwnd.is_null() {
        return;
    }
    let no_round = DWMWCP_DONOTROUND as u32;
    let no_border = DWMWA_COLOR_NONE;
    // SAFETY: `hwnd` is our own live window handle and both attribute pointers reference valid
    // stack `u32` values matching the 4-byte size passed to `DwmSetWindowAttribute`.
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE as u32,
            (&no_round as *const u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR as u32,
            (&no_border as *const u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );
    }
}

/// Restricts the window's visible and mouse hit-test area to the given physical client rectangle.
/// Pixels outside the rect pass mouse events straight through to underlying windows.
pub fn set_window_clip_rect(hwnd: HWND, left: i32, top: i32, right: i32, bottom: i32) {
    if hwnd.is_null() || right <= left || bottom <= top {
        return;
    }
    // SAFETY: `CreateRectRgn` returns a valid `HRGN` (or null). Per Win32 contract, if
    // `SetWindowRgn` returns non-zero the OS takes ownership of the region; otherwise we delete it.
    unsafe {
        let rgn = CreateRectRgn(left, top, right, bottom);
        if !rgn.is_null() && SetWindowRgn(hwnd, rgn, 1) == 0 {
            DeleteObject(rgn);
        }
    }
    disable_dwm_border_and_rounding(hwnd);
}

/// Clears any window clip region so the entire window rectangle renders and receives input.
pub fn clear_window_clip_rect(hwnd: HWND) {
    if hwnd.is_null() {
        return;
    }
    // SAFETY: Passing a null `HRGN` to `SetWindowRgn` resets the window to its full rectangle.
    unsafe {
        SetWindowRgn(hwnd, std::ptr::null_mut(), 1);
    }
    disable_dwm_border_and_rounding(hwnd);
}

/// Performs a non-blocking Win32 bounds update on a helper thread via `SWP_ASYNCWINDOWPOS`,
/// optionally applying a `SetWindowRgn` clip immediately beforehand so off-anchor surfaces
/// cannot flash at the new top-left during vertical repositions.
pub fn set_window_bounds_with_clip_async(
    hwnd: HWND,
    pos: Option<(i32, i32)>,
    physical_w: i32,
    physical_h: i32,
    clip_before: Option<(i32, i32, i32, i32)>,
) {
    if hwnd.is_null() || physical_w <= 0 || physical_h <= 0 {
        return;
    }
    let hwnd_raw = hwnd as usize;
    std::thread::spawn(move || {
        let target_hwnd = hwnd_raw as HWND;
        if let Some((l, t, r, b)) = clip_before {
            set_window_clip_rect(target_hwnd, l, t, r, b);
        }
        let mut flags = SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
        let (x, y) = match pos {
            Some((px, py)) => {
                flags |= SWP_NOCOPYBITS;
                (px, py)
            }
            None => {
                flags |= SWP_NOMOVE;
                (0, 0)
            }
        };
        // SAFETY: `SetWindowPos` with `SWP_ASYNCWINDOWPOS` is thread-safe across threads on
        // Windows and validates the HWND internally.
        unsafe {
            SetWindowPos(
                target_hwnd,
                std::ptr::null_mut(),
                x,
                y,
                physical_w,
                physical_h,
                flags,
            );
        }
    });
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
    set_window_bounds_with_clip_async(hwnd, pos, physical_w, physical_h, None);
}

pub fn set_run_on_startup(enabled: bool) {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let exe_str = format!("\"{}\"", exe.display());
    let subkey = to_wide("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    let value_name = to_wide("Focused");
    let legacy_name = to_wide("LockIn");

    // SAFETY: All registry key/value buffers are valid null-terminated UTF-16 slices that outlive
    // the Win32 registry calls, and `hkey` is always closed when `RegOpenKeyExW` succeeds.
    unsafe {
        let mut hkey = std::ptr::null_mut();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            0,
            KEY_SET_VALUE,
            &mut hkey,
        ) == 0
        {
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
    let _ = Command::new("explorer.exe").raw_arg(arg).spawn();
}

/// Syncs enabled site domains into `C:\Windows\System32\drivers\etc\hosts` via standard UAC prompt.
pub fn sync_hosts_file(domains: &[String]) -> Result<String, String> {
    let safe_domains: Vec<String> = domains
        .iter()
        .map(|d| d.trim().to_lowercase())
        .filter(|d| is_safe_hosts_domain(d))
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
                Err(
                    "Admin prompt cancelled. Tab Guard is still active with zero admin rights."
                        .into(),
                )
            }
        }
    }
}
