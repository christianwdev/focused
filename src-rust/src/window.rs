use crate::store;
use crate::tray;
use crate::win32;
use crate::UserEvent;
use focused::domain::geometry::{
    compute_mini_drawer_bounds, preferred_mini_drawer_direction, MiniDrawerDirection, PixelRect,
    WorkArea,
};
use focused::domain::models::ViewMode;
use std::time::{Duration as StdDuration, Instant};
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
const WORK_AREA_PAD_PX: i32 = 8;
const MINI_SETTLE_DELAY_MS: u64 = 160;
const PROGRAMMATIC_MOVE_GUARD_MS: u64 = 240;

pub struct WindowGeometry {
    full_saved_size: PhysicalSize<u32>,
    mini_expanded: bool,
    mini_opened_up: bool,
    up_canvas_active: bool,
    last_mini_direction: MiniDrawerDirection,
    last_move_at: Option<Instant>,
    settle_pending: bool,
    programmatic_move_until: Option<Instant>,
}

impl WindowGeometry {
    pub fn new() -> Self {
        Self {
            full_saved_size: PhysicalSize::new(0, 0),
            mini_expanded: false,
            mini_opened_up: false,
            up_canvas_active: false,
            last_mini_direction: MiniDrawerDirection::Down,
            last_move_at: None,
            settle_pending: false,
            programmatic_move_until: None,
        }
    }

    fn mini_metrics(window: &Window) -> (i32, i32, i32) {
        let scale = window.scale_factor();
        (
            (MINI_W * scale).round() as i32,
            (MINI_H_COLLAPSED * scale).round() as i32,
            (MINI_H_EXPANDED * scale).round() as i32,
        )
    }

    fn visible_pill_and_work(
        &self,
        hwnd: HWND,
        collapsed_h: i32,
        expanded_h: i32,
    ) -> Option<(PixelRect, WorkArea)> {
        let (rect, work) = win32::get_window_and_work_area(hwnd)?;
        if self.up_canvas_active {
            let offset = (expanded_h - collapsed_h).max(0);
            Some((
                PixelRect {
                    x: rect.x,
                    y: rect.y + offset,
                    width: rect.width,
                    height: collapsed_h,
                },
                work,
            ))
        } else {
            Some((
                PixelRect {
                    height: collapsed_h,
                    ..rect
                },
                work,
            ))
        }
    }

    fn arm_programmatic_guard(&mut self) {
        self.programmatic_move_until =
            Some(Instant::now() + StdDuration::from_millis(PROGRAMMATIC_MOVE_GUARD_MS));
    }

    fn schedule_settle(&mut self, proxy: &EventLoopProxy<UserEvent>) {
        self.last_move_at = Some(Instant::now());
        if self.settle_pending {
            return;
        }
        self.settle_pending = true;
        let p = proxy.clone();
        std::thread::spawn(move || {
            std::thread::sleep(StdDuration::from_millis(MINI_SETTLE_DELAY_MS));
            let _ = p.send_event(UserEvent::SettleMiniCanvas);
        });
    }

    pub fn apply_mode(
        &mut self,
        window: &Window,
        hwnd: HWND,
        next_mode: ViewMode,
        proxy: &EventLoopProxy<UserEvent>,
    ) {
        let next_is_full = next_mode == ViewMode::Full;
        if !next_is_full {
            self.full_saved_size = window.inner_size();
        }

        win32::clear_window_clip_rect(hwnd);
        self.up_canvas_active = false;
        self.mini_expanded = false;
        self.mini_opened_up = false;
        self.arm_programmatic_guard();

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

        if !next_is_full {
            self.schedule_settle(proxy);
        }
    }

    /// Computes the current preferred mini-drawer direction (`Down` or `Up`) based on monitor space.
    pub fn current_mini_direction(&mut self, window: &Window, hwnd: HWND) -> MiniDrawerDirection {
        if self.mini_expanded {
            return if self.mini_opened_up {
                MiniDrawerDirection::Up
            } else {
                MiniDrawerDirection::Down
            };
        }

        let (_, collapsed_h, expanded_h) = Self::mini_metrics(window);
        let dir = self
            .visible_pill_and_work(hwnd, collapsed_h, expanded_h)
            .map(|(pill_rect, work)| {
                preferred_mini_drawer_direction(
                    pill_rect,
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

    /// Returns `Some(new_dir)` only when moving the collapsed pill crosses the flip threshold,
    /// and schedules a debounced settle to pre-stage/exit the bottom-anchored upward canvas.
    pub fn sync_moved_mini_direction(
        &mut self,
        window: &Window,
        hwnd: HWND,
        view_mode: ViewMode,
        proxy: &EventLoopProxy<UserEvent>,
    ) -> Option<MiniDrawerDirection> {
        if !view_mode.is_compact() || self.mini_expanded {
            return None;
        }
        if self
            .programmatic_move_until
            .is_some_and(|until| Instant::now() < until)
        {
            return None;
        }

        let (_, collapsed_h, _) = Self::mini_metrics(window);
        if !self.up_canvas_active {
            if let Some((_, _, _, cur_h)) = win32::get_window_rect_px(hwnd) {
                if cur_h > collapsed_h + 4 {
                    return None;
                }
            }
        }

        self.schedule_settle(proxy);

        let prev = self.last_mini_direction;
        let next = self.current_mini_direction(window, hwnd);
        if next != prev {
            Some(next)
        } else {
            None
        }
    }

    /// Runs once dragging settles in compact mode:
    /// - In the bottom `Up` zone, pre-stages a `344x220` bottom-anchored canvas clipped to the
    ///   bottom `64px` via `SetWindowRgn`, so opening & closing upward never moves the HWND or
    ///   causes a 1-frame DWM jump/blink.
    /// - Back in the `Down` zone, exits the clipped canvas cleanly back to `344x64`.
    pub fn settle_mini_canvas(
        &mut self,
        window: &Window,
        hwnd: HWND,
        view_mode: ViewMode,
        proxy: &EventLoopProxy<UserEvent>,
    ) -> Option<MiniDrawerDirection> {
        self.settle_pending = false;
        if !view_mode.is_compact() || self.mini_expanded {
            return None;
        }

        if win32::is_left_mouse_button_down() {
            self.schedule_settle(proxy);
            return None;
        }

        if let Some(last) = self.last_move_at {
            if Instant::now().duration_since(last)
                < StdDuration::from_millis(MINI_SETTLE_DELAY_MS.saturating_sub(20))
            {
                self.schedule_settle(proxy);
                return None;
            }
        }

        let (pw, collapsed_h, expanded_h) = Self::mini_metrics(window);
        let (pill_rect, work) = self.visible_pill_and_work(hwnd, collapsed_h, expanded_h)?;
        let dir = preferred_mini_drawer_direction(
            pill_rect,
            work,
            collapsed_h,
            expanded_h,
            WORK_AREA_PAD_PX,
        );
        let changed_dir = dir != self.last_mini_direction;
        self.last_mini_direction = dir;

        if dir == MiniDrawerDirection::Up && !self.up_canvas_active {
            let bottom_y = (pill_rect.y + collapsed_h).min(work.bottom);
            let max_x = (work.right - pw - WORK_AREA_PAD_PX).max(work.left + WORK_AREA_PAD_PX);
            let clamped_x = pill_rect.x.clamp(work.left + WORK_AREA_PAD_PX, max_x);
            let max_y = (work.bottom - expanded_h).max(work.top + WORK_AREA_PAD_PX);
            let new_y = (bottom_y - expanded_h).clamp(work.top + WORK_AREA_PAD_PX, max_y);
            let clip_top = (expanded_h - collapsed_h).max(0);

            self.up_canvas_active = true;
            self.arm_programmatic_guard();
            win32::set_window_bounds_with_clip_async(
                hwnd,
                Some((clamped_x, new_y)),
                pw,
                expanded_h,
                Some((0, clip_top, pw, expanded_h)),
            );
        } else if dir == MiniDrawerDirection::Down && self.up_canvas_active {
            let max_x = (work.right - pw - WORK_AREA_PAD_PX).max(work.left + WORK_AREA_PAD_PX);
            let clamped_x = pill_rect.x.clamp(work.left + WORK_AREA_PAD_PX, max_x);
            let max_y = (work.bottom - collapsed_h).max(work.top + WORK_AREA_PAD_PX);
            let clamped_y = pill_rect.y.clamp(work.top + WORK_AREA_PAD_PX, max_y);

            self.up_canvas_active = false;
            self.arm_programmatic_guard();
            win32::clear_window_clip_rect(hwnd);
            win32::set_window_bounds_async(hwnd, Some((clamped_x, clamped_y)), pw, collapsed_h);
        }

        if changed_dir {
            Some(dir)
        } else {
            None
        }
    }

    pub fn apply_mini_expanded(
        &mut self,
        window: &Window,
        hwnd: HWND,
        view_mode: ViewMode,
        next_expanded: bool,
    ) -> MiniDrawerDirection {
        if !view_mode.is_compact() {
            self.mini_expanded = next_expanded;
            self.mini_opened_up = false;
            return MiniDrawerDirection::Down;
        }

        if next_expanded == self.mini_expanded {
            return self.current_mini_direction(window, hwnd);
        }

        let (pw, collapsed_h, expanded_h) = Self::mini_metrics(window);

        // Fast zero-move path: bottom-anchored `344x220` canvas is already live — just toggle
        // `SetWindowRgn` so opening & closing upward has ZERO HWND move and ZERO DWM flash!
        if self.up_canvas_active {
            if next_expanded {
                self.mini_expanded = true;
                self.mini_opened_up = true;
                self.last_mini_direction = MiniDrawerDirection::Up;
                win32::clear_window_clip_rect(hwnd);
                return MiniDrawerDirection::Up;
            }

            self.mini_expanded = false;
            self.mini_opened_up = false;

            if let Some((pill_rect, work)) =
                self.visible_pill_and_work(hwnd, collapsed_h, expanded_h)
            {
                let next_dir = preferred_mini_drawer_direction(
                    pill_rect,
                    work,
                    collapsed_h,
                    expanded_h,
                    WORK_AREA_PAD_PX,
                );
                self.last_mini_direction = next_dir;

                if next_dir == MiniDrawerDirection::Down {
                    let max_x =
                        (work.right - pw - WORK_AREA_PAD_PX).max(work.left + WORK_AREA_PAD_PX);
                    let clamped_x = pill_rect.x.clamp(work.left + WORK_AREA_PAD_PX, max_x);
                    let max_y = (work.bottom - collapsed_h).max(work.top + WORK_AREA_PAD_PX);
                    let clamped_y = pill_rect.y.clamp(work.top + WORK_AREA_PAD_PX, max_y);

                    self.up_canvas_active = false;
                    self.arm_programmatic_guard();
                    win32::clear_window_clip_rect(hwnd);
                    win32::set_window_bounds_async(
                        hwnd,
                        Some((clamped_x, clamped_y)),
                        pw,
                        collapsed_h,
                    );
                    return MiniDrawerDirection::Down;
                }
            }

            let clip_top = (expanded_h - collapsed_h).max(0);
            win32::set_window_clip_rect(hwnd, 0, clip_top, pw, expanded_h);
            return MiniDrawerDirection::Up;
        }

        let ph = if next_expanded {
            expanded_h
        } else {
            collapsed_h
        };

        let (target_pos, direction) =
            if let Some((rect, work)) = win32::get_window_and_work_area(hwnd) {
                compute_mini_drawer_bounds(
                    rect,
                    work,
                    pw,
                    collapsed_h,
                    expanded_h,
                    next_expanded,
                    self.mini_opened_up,
                    WORK_AREA_PAD_PX,
                )
            } else {
                let fallback_pos = if next_expanded {
                    win32::compute_top_left_safe_pos(hwnd, pw, ph)
                } else {
                    None
                };
                (fallback_pos, MiniDrawerDirection::Down)
            };

        self.mini_expanded = next_expanded;
        self.mini_opened_up = next_expanded && direction == MiniDrawerDirection::Up;
        if self.mini_opened_up {
            // Stay in bottom-anchored `up_canvas` after this first expansion so closing & future
            // opens use the zero-move `SetWindowRgn` path!
            self.up_canvas_active = true;
        }
        self.last_mini_direction = direction;
        self.arm_programmatic_guard();

        win32::set_window_bounds_async(hwnd, target_pos, pw, ph);
        direction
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
    win32::disable_dwm_border_and_rounding(hwnd);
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
