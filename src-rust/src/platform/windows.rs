use crate::UserEvent;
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
use std::path::{Path, PathBuf};
use std::process::Command;
use tao::event_loop::{EventLoopBuilder, EventLoopProxy};
use tao::platform::windows::{WindowBuilderExtWindows, WindowExtWindows};
use tao::window::{Icon as TaoIcon, Window, WindowBuilder};
use wry::{WebView, WebViewBuilder};

use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, BOOL, ERROR_ALREADY_EXISTS, HWND, INVALID_HANDLE_VALUE, LPARAM,
    RECT, SYSTEMTIME,
};
use windows_sys::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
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
    CreateMutexW, OpenProcess, TerminateProcess, PROCESS_TERMINATE,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    RegisterHotKey, ReleaseCapture, MOD_CONTROL, MOD_SHIFT,
};
use windows_sys::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowW, GetForegroundWindow, GetMessageW, GetWindowLongPtrW, GetWindowRect,
    GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible, PostMessageW, SetForegroundWindow,
    SetLayeredWindowAttributes, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE,
    HTCAPTION, HWND_NOTOPMOST, HWND_TOP, HWND_TOPMOST, LWA_ALPHA, MSG, SWP_ASYNCWINDOWPOS,
    SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOCOPYBITS, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
    SWP_SHOWWINDOW, SW_HIDE, SW_MAXIMIZE, SW_MINIMIZE, SW_RESTORE, WM_HOTKEY, WM_NCLBUTTONDOWN,
    WS_EX_LAYERED,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub type GuardBackend = Win32GuardExecutor;

pub fn new_guard_executor() -> GuardBackend {
    Win32GuardExecutor
}

fn hwnd_of(window: &Window) -> HWND {
    window.hwnd() as HWND
}

pub fn init_process() {
    set_app_user_model_id("Focused.Desktop.App");
}

pub fn start_instance_listener(_proxy: EventLoopProxy<UserEvent>) {}

pub fn configure_event_loop(_builder: &mut EventLoopBuilder<UserEvent>) {}

pub fn configure_main_window_builder(
    builder: WindowBuilder,
    taskbar_icon: Option<TaoIcon>,
) -> WindowBuilder {
    builder
        .with_undecorated_shadow(false)
        .with_taskbar_icon(taskbar_icon)
}

pub fn configure_drawer_window_builder(builder: WindowBuilder, owner: &Window) -> WindowBuilder {
    builder
        .with_owner_window(owner.hwnd())
        .with_undecorated_shadow(false)
        .with_skip_taskbar(true)
}

pub fn build_platform_webview<'a>(builder: WebViewBuilder<'a>, window: &'a Window) -> WebView {
    builder.build(window).expect("build webview")
}

pub fn app_url(mini_drawer: bool) -> &'static str {
    if mini_drawer {
        "http://focused.localhost/index.html?view=mini-drawer"
    } else {
        "http://focused.localhost/index.html"
    }
}

#[cfg_attr(test, allow(dead_code))]
pub fn data_file_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    // Keep legacy `lockin-app` AppData directory so existing installs preserve tasks & stats.
    base.join("lockin-app")
        .join("data")
        .join("lockin-data.json")
}

/// Use the native restore rectangle without reapplying Tao's cached styles.
/// Rewriting the frameless window styles can leave a caption outline on the pill.
pub fn set_maximized(window: &Window, maximized: bool) {
    let hwnd = hwnd_of(window);
    // SAFETY: The event loop owns this live main window.
    unsafe {
        ShowWindow(hwnd, if maximized { SW_MAXIMIZE } else { SW_RESTORE });
    }
}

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
fn set_app_user_model_id(app_id: &str) {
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

/// A second launch restores the existing window. During startup the mutex can
/// exist before its window does, so never terminate a process by filename.
pub fn acquire_single_instance_or_focus() -> bool {
    let name = to_wide("Local\\LockInNativeRustSingleInstance");
    // SAFETY: `name` is a valid null-terminated UTF-16 string. The OS automatically reclaims the
    // named mutex handle when the process exits, so leaking the handle for process lifetime is intentional.
    unsafe {
        let handle = CreateMutexW(std::ptr::null(), 1, name.as_ptr());
        if handle.is_null() {
            crate::store::log_error("single_instance", &std::io::Error::last_os_error());
            return false;
        }
        if GetLastError() != ERROR_ALREADY_EXISTS {
            return true;
        }
        CloseHandle(handle);
        let title = to_wide("Focused");
        let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
        if !hwnd.is_null() {
            ShowWindow(hwnd, SW_RESTORE);
            SetForegroundWindow(hwnd);
        }
        false
    }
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

pub fn set_window_opacity(window: &Window, opacity: f64) {
    let hwnd = hwnd_of(window);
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

pub fn start_window_drag(window: &Window) {
    let hwnd = hwnd_of(window);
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
fn get_window_rect_px(hwnd: HWND) -> Option<(i32, i32, i32, i32)> {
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
fn get_work_area_px(hwnd: HWND) -> Option<(i32, i32, i32, i32)> {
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

pub fn get_window_and_work_area(window: &Window) -> Option<(PixelRect, WorkArea)> {
    let hwnd = hwnd_of(window);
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

/// Tao reapplies cached visibility and extended styles on flag changes. The
/// drawer is shown natively, so a full style update hides it and can also
/// discard the opacity applied to WebView2. Only change the stacking order.
pub fn set_pinned(window: &Window, drawer: &Window, pinned: bool) {
    let order = if pinned { HWND_TOPMOST } else { HWND_NOTOPMOST };
    for target in [window, drawer] {
        // SAFETY: These borrowed windows own their HWNDs on this event-loop thread.
        let ok = unsafe {
            SetWindowPos(
                hwnd_of(target),
                order,
                0,
                0,
                0,
                0,
                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
            )
        };
        if ok == 0 {
            crate::store::log_error("set_pinned", &std::io::Error::last_os_error());
        }
    }
}

/// Positions and reveals a floating popup window without stealing focus from the active app.
pub fn show_popup_at(
    drawer: &Window,
    x: i32,
    y: i32,
    physical_w: i32,
    physical_h: i32,
    topmost: bool,
) {
    let hwnd = hwnd_of(drawer);
    if hwnd.is_null() || physical_w <= 0 || physical_h <= 0 {
        return;
    }
    let z_order = if topmost { HWND_TOPMOST } else { HWND_TOP };
    // SAFETY: The event loop owns this live popup. Apply show/hide in event order
    // so a late worker cannot reopen it after the main window was hidden.
    unsafe {
        SetWindowPos(
            hwnd,
            z_order,
            x,
            y,
            physical_w,
            physical_h,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }
}

pub fn hide_popup(drawer: &Window) {
    let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_HIDEWINDOW;
    // SAFETY: The event loop owns this live drawer window.
    unsafe {
        SetWindowPos(hwnd_of(drawer), std::ptr::null_mut(), 0, 0, 0, 0, flags);
    }
}

/// A second launch can call ShowWindow directly while Tao still considers the
/// main window hidden. In that case set_visible(false) skips the native call.
pub fn hide_to_tray(window: &Window) {
    window.set_visible(false);
    if window.is_visible() {
        // SAFETY: The borrowed Tao window owns this HWND for the entire call.
        unsafe {
            ShowWindow(hwnd_of(window), SW_HIDE);
        }
    }
}

/// Performs a single non-blocking Win32 bounds update on a helper thread via `SWP_ASYNCWINDOWPOS`.
/// All visual motion is performed on the GPU at native refresh rate (120/144Hz) inside our
/// transparent WebView2 canvas so there is zero OS-window resize stutter or `tao` re-entrancy.
pub fn set_window_bounds(
    window: &Window,
    pos: Option<(i32, i32)>,
    physical_w: i32,
    physical_h: i32,
) {
    let hwnd = hwnd_of(window);
    if hwnd.is_null() || physical_w <= 0 || physical_h <= 0 {
        return;
    }
    let hwnd_raw = hwnd as usize;
    std::thread::spawn(move || {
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
                hwnd_raw as HWND,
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

pub fn spawn_hotkey_thread(proxy: EventLoopProxy<UserEvent>) {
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

pub fn show_load_error(error: &str) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR};
    let title = to_wide("Focused could not load your data");
    let message = to_wide(&format!(
        "Focused left your data unchanged. Check file permissions or restore a valid backup, then reopen Focused.\n\n{error}"
    ));
    // SAFETY: Both buffers are null-terminated and live through the synchronous dialog.
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            message.as_ptr(),
            title.as_ptr(),
            MB_ICONERROR,
        );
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

#[cfg(test)]
mod window_smoke {
    use super::*;
    use crate::window::toggle_visibility;
    use tao::event_loop::EventLoopBuilder;
    use tao::platform::windows::{EventLoopBuilderExtWindows, WindowExtWindows};
    use tao::window::WindowBuilder;

    #[test]
    #[ignore = "opens and activates windows on an interactive Windows desktop"]
    fn hide_after_external_restore_and_toggle_without_focus() {
        let event_loop = EventLoopBuilder::new().with_any_thread(true).build();
        let window = WindowBuilder::new()
            .with_title("Focused visibility test")
            .with_decorations(false)
            .with_visible(false)
            .build(&event_loop)
            .unwrap();
        let hwnd = window.hwnd() as HWND;
        window.set_visible(true);
        hide_to_tray(&window);
        assert!(!window.is_visible());
        // SAFETY: Simulate the second process restoring this test's live HWND.
        unsafe {
            ShowWindow(hwnd, SW_RESTORE);
        }
        assert!(window.is_visible());
        hide_to_tray(&window);
        assert!(!window.is_visible(), "hide after relaunch");
        toggle_visibility(&window);
        assert!(window.is_visible());
        window.set_minimized(true);
        assert!(window.is_minimized());
        toggle_visibility(&window);
        assert!(!window.is_minimized());
        let _other = WindowBuilder::new().build(&event_loop).unwrap();
        toggle_visibility(&window);
        assert!(
            !window.is_visible(),
            "toggle while another window has focus"
        );
    }
}
