use crate::store;
use crate::tray;
use crate::win32;
use crate::UserEvent;
use focused::domain::models::ViewMode;
use std::time::Duration as StdDuration;
use tao::dpi::{LogicalPosition, LogicalSize, PhysicalSize};
use tao::event_loop::{EventLoop, EventLoopProxy};
use tao::platform::windows::{WindowBuilderExtWindows, WindowExtWindows};
use tao::window::{Icon as TaoIcon, Window, WindowBuilder};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, MOD_CONTROL, MOD_SHIFT};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};

const FULL_DEFAULT_W: f64 = 420.0;
const FULL_DEFAULT_H: f64 = 680.0;
const MINI_W: f64 = 344.0;
const MINI_H_COLLAPSED: f64 = 64.0;
const MINI_H_EXPANDED: f64 = 220.0;

pub struct WindowGeometry {
    full_saved_size: PhysicalSize<u32>,
    mini_expanded: bool,
}

impl WindowGeometry {
    pub fn new() -> Self {
        Self {
            full_saved_size: PhysicalSize::new(0, 0),
            mini_expanded: false,
        }
    }

    pub fn apply_mode(&mut self, window: &Window, hwnd: HWND, next_mode: ViewMode) {
        let next_is_full = next_mode == ViewMode::Full;
        if !next_is_full {
            self.full_saved_size = window.inner_size();
        }

        let scale = window.scale_factor();
        let (target_w, target_h) = if !next_is_full {
            self.mini_expanded = false;
            (
                (MINI_W * scale).round() as i32,
                (MINI_H_COLLAPSED * scale).round() as i32,
            )
        } else if self.full_saved_size.width >= 340 && self.full_saved_size.height >= 420 {
            (
                self.full_saved_size.width as i32,
                self.full_saved_size.height as i32,
            )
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

    pub fn apply_mini_expanded(
        &mut self,
        window: &Window,
        hwnd: HWND,
        view_mode: ViewMode,
        next_expanded: bool,
    ) {
        if view_mode.is_compact() && next_expanded != self.mini_expanded {
            self.mini_expanded = next_expanded;
            let h = if self.mini_expanded {
                MINI_H_EXPANDED
            } else {
                MINI_H_COLLAPSED
            };
            let scale = window.scale_factor();
            let pw = (MINI_W * scale).round() as i32;
            let ph = (h * scale).round() as i32;
            let target_pos = if self.mini_expanded {
                win32::compute_top_left_safe_pos(hwnd, pw, ph)
            } else {
                None
            };
            win32::set_window_bounds_async(hwnd, target_pos, pw, ph);
        } else {
            self.mini_expanded = next_expanded;
        }
    }
}

pub fn install_panic_hook() {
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
}

pub fn build_main_window(
    event_loop: &EventLoop<UserEvent>,
    init_mode: ViewMode,
    init_top: bool,
    init_opacity: f64,
    init_locked: bool,
) -> (Window, HWND) {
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
        .build(event_loop)
        .expect("build window");

    let pos = initial_window_position(&window, init_w, init_mode);
    window.set_outer_position(pos);

    let hwnd = window.hwnd() as HWND;
    win32::set_window_opacity(hwnd, init_opacity);

    (window, hwnd)
}

pub fn toggle_visibility(window: &Window) {
    if window.is_visible() && window.is_focused() {
        window.set_visible(false);
    } else {
        window.set_visible(true);
        window.set_minimized(false);
        window.set_focus();
    }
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

pub fn spawn_ticker_thread(proxy: EventLoopProxy<UserEvent>) {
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

fn mode_dimensions(mode: ViewMode) -> (f64, f64) {
    match mode {
        ViewMode::Pill => (MINI_W, MINI_H_COLLAPSED),
        ViewMode::Full => (FULL_DEFAULT_W, FULL_DEFAULT_H),
    }
}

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
