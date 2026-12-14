use crate::platform;
use crate::store;
use crate::tray;
use crate::UserEvent;
use focused::domain::geometry::{
    compute_mini_popup_bounds, preferred_mini_drawer_direction, MiniDrawerDirection,
};
use focused::domain::models::ViewMode;
use std::time::Duration as StdDuration;
use tao::dpi::{LogicalPosition, LogicalSize, PhysicalSize};
use tao::event_loop::{EventLoop, EventLoopProxy};
use tao::window::{Icon as TaoIcon, Window, WindowBuilder};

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

    pub fn hide_mini_drawer_now(&mut self, drawer: &Window) {
        self.mini_expanded = false;
        self.drawer_hide_gen = self.drawer_hide_gen.wrapping_add(1);
        platform::hide_popup(drawer);
    }

    pub fn finish_delayed_hide(&self, gen: u64, drawer: &Window) {
        if gen == self.drawer_hide_gen && !self.mini_expanded {
            platform::hide_popup(drawer);
        }
    }

    pub fn apply_mode(&mut self, window: &Window, drawer: &Window, next_mode: ViewMode) {
        let next_is_full = next_mode == ViewMode::Full;
        if !next_is_full {
            if window.is_maximized() {
                platform::set_maximized(window, false);
            }
            self.full_saved_size = window.inner_size();
        }

        self.hide_mini_drawer_now(drawer);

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
            // Shrinking to top-left ALWAYS stays inside the monitor -> SWP_NOMOVE on Windows (zero DWM tear!)
            None
        } else {
            platform::compute_top_left_safe_pos(window, target_w, target_h)
        };
        platform::set_window_bounds(window, target_pos, target_w, target_h);
    }

    /// Computes the current preferred mini-drawer direction (`Down` or `Up`) based on monitor space.
    pub fn current_mini_direction(&mut self, window: &Window) -> MiniDrawerDirection {
        let scale = window.scale_factor();
        let collapsed_h = (MINI_H_COLLAPSED * scale).round() as i32;
        let popup_h = (MINI_POPUP_H * scale).round() as i32;
        let overlap = (MINI_POPUP_OVERLAP * scale).round() as i32;
        let expanded_h = collapsed_h + (popup_h - overlap).max(0);
        let dir = platform::get_window_and_work_area(window)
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
        view_mode: ViewMode,
    ) -> Option<MiniDrawerDirection> {
        if !view_mode.is_compact() {
            return None;
        }
        let prev = self.last_mini_direction;
        let next = self.current_mini_direction(window);
        if next != prev {
            Some(next)
        } else {
            None
        }
    }

    /// Shows or hides the dedicated floating drawer popup window without ever moving or resizing
    /// the main compact pill window.
    pub fn apply_mini_expanded(
        &mut self,
        window: &Window,
        drawer: &Window,
        view_mode: ViewMode,
        always_on_top: bool,
        next_expanded: bool,
        proxy: &EventLoopProxy<UserEvent>,
    ) -> MiniDrawerDirection {
        if !view_mode.is_compact() || !window.is_visible() || window.is_minimized() {
            self.hide_mini_drawer_now(drawer);
            return MiniDrawerDirection::Down;
        }

        if next_expanded {
            let scale = window.scale_factor();
            let pw = (MINI_W * scale).round() as i32;
            let ph = (MINI_POPUP_H * scale).round() as i32;
            let overlap = (MINI_POPUP_OVERLAP * scale).round() as i32;

            let ((px, py), dir) =
                if let Some((pill_rect, work)) = platform::get_window_and_work_area(window) {
                    compute_mini_popup_bounds(pill_rect, work, pw, ph, overlap, WORK_AREA_PAD_PX)
                } else {
                    ((120, 120), MiniDrawerDirection::Down)
                };

            self.mini_expanded = true;
            self.drawer_hide_gen = self.drawer_hide_gen.wrapping_add(1);
            self.last_mini_direction = dir;

            platform::show_popup_at(drawer, px, py, pw, ph, always_on_top);
            return dir;
        }

        let dir = self.current_mini_direction(window);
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
) -> Window {
    let (w_rgba, iw, ih) = tray::generate_rgba_icon(init_locked);
    let window_icon = TaoIcon::from_rgba(w_rgba.clone(), iw, ih).ok();
    let taskbar_icon = TaoIcon::from_rgba(w_rgba, iw, ih).ok();
    let (init_w, init_h) = mode_dimensions(init_mode);

    let builder = WindowBuilder::new()
        .with_title("Focused")
        .with_decorations(false)
        .with_transparent(true)
        .with_resizable(true)
        .with_always_on_top(init_top)
        .with_inner_size(LogicalSize::new(init_w, init_h))
        .with_min_inner_size(LogicalSize::new(MINI_W, MINI_H_COLLAPSED))
        .with_window_icon(window_icon)
        .with_visible(false);

    let window = platform::configure_main_window_builder(builder, taskbar_icon)
        .build(event_loop)
        .expect("build window");

    let pos = initial_window_position(&window, init_w, init_mode);
    window.set_outer_position(pos);
    platform::set_window_opacity(&window, init_opacity);

    window
}

pub fn build_mini_drawer_window(
    owner: &Window,
    event_loop: &EventLoop<UserEvent>,
    init_top: bool,
    init_opacity: f64,
) -> Window {
    let builder = WindowBuilder::new()
        .with_title("Focused Drawer")
        .with_decorations(false)
        .with_transparent(true)
        .with_resizable(false)
        .with_always_on_top(init_top)
        .with_inner_size(LogicalSize::new(MINI_W, MINI_POPUP_H))
        .with_visible(false);

    let window = platform::configure_drawer_window_builder(builder, owner)
        .build(event_loop)
        .expect("build mini drawer window");

    platform::set_window_opacity(&window, init_opacity);

    window
}

pub fn show_and_focus(window: &Window) {
    window.set_visible(true);
    window.set_minimized(false);
    window.set_focus();
}

pub fn toggle_visibility(window: &Window) {
    if window.is_visible() && !window.is_minimized() {
        platform::hide_to_tray(window);
    } else {
        show_and_focus(window);
    }
}

pub fn spawn_hotkey_thread(proxy: EventLoopProxy<UserEvent>) {
    platform::spawn_hotkey_thread(proxy);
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
