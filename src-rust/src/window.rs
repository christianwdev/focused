use crate::store;
use crate::tray;
use crate::win32;
use crate::UserEvent;
use focused::domain::geometry::{
    compute_mini_popup_bounds, preferred_mini_drawer_direction, MiniDrawerDirection,
};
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
const MINI_POPUP_H: f64 = 168.0;
const MINI_POPUP_OVERLAP: f64 = 4.0;
const WORK_AREA_PAD_PX: i32 = 8;
const DRAWER_HIDE_DELAY_MS: u64 = 175;

pub struct WindowGeometry {
    full_saved_size: PhysicalSize<u32>,
    mini_expanded: bool,
    drawer_hide_gen: u64,
    last_mini_direction: MiniDrawerDirection,
}

impl WindowGeometry {
    pub fn new() -> Self {
        Self {
            full_saved_size: PhysicalSize::new(0, 0),
            mini_expanded: false,
            drawer_hide_gen: 0,
            last_mini_direction: MiniDrawerDirection::Down,
        }
    }

    pub fn is_mini_expanded(&self) -> bool {
        self.mini_expanded
    }

    pub fn hide_mini_drawer_now(&mut self, drawer_hwnd: HWND) {
        self.mini_expanded = false;
        self.drawer_hide_gen = self.drawer_hide_gen.wrapping_add(1);
        win32::hide_popup(drawer_hwnd);
    }

    pub fn finish_delayed_hide(&self, gen: u64, drawer_hwnd: HWND) {
        if gen == self.drawer_hide_gen && !self.mini_expanded {
            win32::hide_popup(drawer_hwnd);
        }
    }

    pub fn apply_mode(
        &mut self,
        window: &Window,
        hwnd: HWND,
        drawer_hwnd: HWND,
        next_mode: ViewMode,
    ) {
        let next_is_full = next_mode == ViewMode::Full;
        if !next_is_full {
            if window.is_maximized() {
                win32::set_maximized(hwnd, false);
            }
            self.full_saved_size = window.inner_size();
        }

        self.hide_mini_drawer_now(drawer_hwnd);

        let scale = window.scale_factor();
        let (target_w, target_h) = if !next_is_full {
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

    /// Computes the current preferred mini-drawer direction (`Down` or `Up`) based on monitor space.
    pub fn current_mini_direction(&mut self, window: &Window, hwnd: HWND) -> MiniDrawerDirection {
        let scale = window.scale_factor();
        let collapsed_h = (MINI_H_COLLAPSED * scale).round() as i32;
        let popup_h = (MINI_POPUP_H * scale).round() as i32;
        let overlap = (MINI_POPUP_OVERLAP * scale).round() as i32;
        let expanded_h = collapsed_h + (popup_h - overlap).max(0);
        let dir = win32::get_window_and_work_area(hwnd)
            .map(|(rect, work)| {
                preferred_mini_drawer_direction(
                    rect,
                    work,
                    collapsed_h,
                    expanded_h,
                    WORK_AREA_PAD_PX,
                )
            })
            .unwrap_or(MiniDrawerDirection::Down);

        self.last_mini_direction = dir;
        dir
    }

    /// Returns `Some(new_dir)` only when moving the pill crosses the upward/downward flip threshold.
    pub fn sync_moved_mini_direction(
        &mut self,
        window: &Window,
        hwnd: HWND,
        view_mode: ViewMode,
    ) -> Option<MiniDrawerDirection> {
        if !view_mode.is_compact() {
            return None;
        }
        let prev = self.last_mini_direction;
        let next = self.current_mini_direction(window, hwnd);
        if next != prev {
            Some(next)
        } else {
            None
        }
    }

    /// Shows or hides the dedicated floating drawer popup window without ever moving or resizing
    /// the main compact pill window.
    #[allow(clippy::too_many_arguments)]
    pub fn apply_mini_expanded(
        &mut self,
        window: &Window,
        hwnd: HWND,
        drawer_hwnd: HWND,
        view_mode: ViewMode,
        always_on_top: bool,
        next_expanded: bool,
        proxy: &EventLoopProxy<UserEvent>,
    ) -> MiniDrawerDirection {
        if !view_mode.is_compact() || !window.is_visible() || window.is_minimized() {
            self.hide_mini_drawer_now(drawer_hwnd);
            return MiniDrawerDirection::Down;
        }

        if next_expanded {
            let scale = window.scale_factor();
            let pw = (MINI_W * scale).round() as i32;
            let ph = (MINI_POPUP_H * scale).round() as i32;
            let overlap = (MINI_POPUP_OVERLAP * scale).round() as i32;

            let ((px, py), dir) =
                if let Some((pill_rect, work)) = win32::get_window_and_work_area(hwnd) {
                    compute_mini_popup_bounds(pill_rect, work, pw, ph, overlap, WORK_AREA_PAD_PX)
                } else {
                    ((120, 120), MiniDrawerDirection::Down)
                };

            self.mini_expanded = true;
            self.drawer_hide_gen = self.drawer_hide_gen.wrapping_add(1);
            self.last_mini_direction = dir;

            win32::show_popup_at(drawer_hwnd, px, py, pw, ph, always_on_top);
            return dir;
        }

        let dir = self.current_mini_direction(window, hwnd);
        if self.mini_expanded {
            self.mini_expanded = false;
            self.drawer_hide_gen = self.drawer_hide_gen.wrapping_add(1);
            let gen = self.drawer_hide_gen;
            let p = proxy.clone();
            std::thread::spawn(move || {
                std::thread::sleep(StdDuration::from_millis(DRAWER_HIDE_DELAY_MS));
                let _ = p.send_event(UserEvent::HideMiniDrawer(gen));
            });
        }
        dir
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

    let window = WindowBuilder::new()
        .with_title("Focused")
        .with_decorations(false)
        .with_transparent(true)
        .with_undecorated_shadow(false)
        .with_resizable(true)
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

pub fn build_mini_drawer_window(
    owner: &Window,
    event_loop: &EventLoop<UserEvent>,
    init_top: bool,
    init_opacity: f64,
) -> (Window, HWND) {
    let window = WindowBuilder::new()
        .with_title("Focused Drawer")
        .with_owner_window(owner.hwnd())
        .with_decorations(false)
        .with_transparent(true)
        .with_undecorated_shadow(false)
        .with_resizable(false)
        .with_skip_taskbar(true)
        .with_always_on_top(init_top)
        .with_inner_size(LogicalSize::new(MINI_W, MINI_POPUP_H))
        .with_visible(false)
        .build(event_loop)
        .expect("build mini drawer window");

    let hwnd = window.hwnd() as HWND;
    win32::set_window_opacity(hwnd, init_opacity);

    (window, hwnd)
}

pub fn toggle_visibility(window: &Window) {
    if window.is_visible() && !window.is_minimized() {
        win32::hide_to_tray(window);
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
