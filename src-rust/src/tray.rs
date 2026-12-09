use crate::store;
use crate::UserEvent;
use focused::domain::guard::is_guard_engaged;
use focused::domain::models::AppState;
use muda::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tao::event_loop::EventLoopProxy;
use tray_icon::{
    Icon as TrayIconImg, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent,
};

pub fn generate_rgba_icon(locked: bool) -> (Vec<u8>, u32, u32) {
    let size = 64u32;
    let mut buf = vec![0u8; (size * size * 4) as usize];
    let (rim_r, rim_g, rim_b) = if locked {
        (244u8, 63u8, 94u8)
    } else {
        (16u8, 185u8, 129u8)
    };
    let (chk_r, chk_g, chk_b) = if locked {
        (251u8, 113u8, 133u8)
    } else {
        (52u8, 211u8, 153u8)
    };

    for y in 0..size {
        for x in 0..size {
            let idx = ((y * size + x) * 4) as usize;
            let xf = x as f32;
            let yf = y as f32;
            let cx = (xf - 31.5).abs() - 17.5;
            let cy = (yf - 31.5).abs() - 17.5;
            let ox = cx.max(0.0);
            let oy = cy.max(0.0);
            let sdf = (ox * ox + oy * oy).sqrt() + cx.max(cy).min(0.0) - 12.5;
            if sdf <= 0.0 {
                let mut r = (22.0 - (yf / 64.0) * 10.0) as u8;
                let mut g = (28.0 - (yf / 64.0) * 12.0) as u8;
                let mut b = (42.0 - (yf / 64.0) * 16.0) as u8;
                if sdf > -2.0 {
                    r = rim_r;
                    g = rim_g;
                    b = rim_b;
                }
                let d1 = ((xf - 24.0) - (yf - 34.0)).abs() / std::f32::consts::SQRT_2;
                let seg1 = (19.0..=29.0).contains(&xf) && (29.0..=40.0).contains(&yf) && d1 < 3.0;
                let d2 = ((xf - 28.0) + (yf - 39.0)).abs() / std::f32::consts::SQRT_2;
                let seg2 = (27.0..=46.0).contains(&xf) && (21.0..=41.0).contains(&yf) && d2 < 3.0;
                if seg1 || seg2 {
                    r = chk_r;
                    g = chk_g;
                    b = chk_b;
                }
                buf[idx] = r;
                buf[idx + 1] = g;
                buf[idx + 2] = b;
                buf[idx + 3] = 255;
            }
        }
    }
    (buf, size, size)
}

fn format_short(secs: u64) -> String {
    let h = secs / 3600;
    let m = (secs % 3600) / 60;
    if h > 0 {
        format!("{h}h {m}m")
    } else {
        format!("{m}m")
    }
}

pub struct TrayController {
    tray: Option<TrayIcon>,
    icon_idle: Option<TrayIconImg>,
    icon_locked: Option<TrayIconImg>,
    last_sig: String,
}

impl TrayController {
    pub fn new() -> Self {
        let (idle_rgba, tw, th) = generate_rgba_icon(false);
        let (lock_rgba, _, _) = generate_rgba_icon(true);
        Self {
            tray: None,
            icon_idle: TrayIconImg::from_rgba(idle_rgba, tw, th).ok(),
            icon_locked: TrayIconImg::from_rgba(lock_rgba, tw, th).ok(),
            last_sig: String::new(),
        }
    }

    pub fn init(&mut self, proxy: EventLoopProxy<UserEvent>, state: &AppState) {
        if self.tray.is_some() {
            return;
        }
        let locked = is_guard_engaged(state);
        self.tray = build_tray(proxy, locked);
        self.update(state);
    }

    pub fn update(&mut self, state: &AppState) {
        let Some(ref tray_ref) = self.tray else {
            return;
        };
        let locked = is_guard_engaged(state);
        let today = store::today_key();
        let worked = state
            .daily_stats
            .get(&today)
            .map(|d| d.worked_seconds)
            .unwrap_or(0);
        let worked_lbl = format_short(worked);
        let status = if state.lockdown.is_active() {
            "LOCKDOWN"
        } else if state.timer.running {
            "Focusing"
        } else {
            "Idle"
        };
        let sig = format!("{locked}|{status}|{worked_lbl}");
        if sig == self.last_sig {
            return;
        }
        self.last_sig = sig;
        let icon = if locked {
            self.icon_locked.clone()
        } else {
            self.icon_idle.clone()
        };
        if let Some(img) = icon {
            let _ = tray_ref.set_icon(Some(img));
        }
        let _ = tray_ref.set_tooltip(Some(format!("Focused • {status} • Today: {worked_lbl}")));
    }
}

fn build_tray(proxy: EventLoopProxy<UserEvent>, locked: bool) -> Option<TrayIcon> {
    let menu = Menu::new();
    let item_show = MenuItem::new("Show / Hide Focused", true, None);
    let item_compact = MenuItem::new("Toggle Mini Pill", true, None);
    let item_top = MenuItem::new("Toggle Always on Top", true, None);
    let item_timer = MenuItem::new("Start / Pause Timer", true, None);
    let item_quit = MenuItem::new("Quit Focused", true, None);

    let id_show = item_show.id().0.clone();
    let id_compact = item_compact.id().0.clone();
    let id_top = item_top.id().0.clone();
    let id_timer = item_timer.id().0.clone();
    let id_quit = item_quit.id().0.clone();

    let _ = menu.append(&item_show);
    let _ = menu.append(&item_compact);
    let _ = menu.append(&item_top);
    let _ = menu.append(&PredefinedMenuItem::separator());
    let _ = menu.append(&item_timer);
    let _ = menu.append(&PredefinedMenuItem::separator());
    let _ = menu.append(&item_quit);

    let (rgba, w, h) = generate_rgba_icon(locked);
    let icon = TrayIconImg::from_rgba(rgba, w, h).ok()?;

    let tray = TrayIconBuilder::new()
        .with_id("focused-native-tray")
        .with_menu(Box::new(menu))
        .with_tooltip("Focused")
        .with_icon(icon)
        .build()
        .ok()?;

    let p1 = proxy.clone();
    TrayIconEvent::set_event_handler(Some(move |ev: TrayIconEvent| {
        if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } = ev
        {
            let _ = p1.send_event(UserEvent::TrayToggleVisible);
        }
    }));

    MenuEvent::set_event_handler(Some(move |ev: MenuEvent| {
        let id = ev.id.0;
        if id == id_show {
            let _ = proxy.send_event(UserEvent::TrayToggleVisible);
        } else if id == id_compact {
            let _ = proxy.send_event(UserEvent::TrayToggleCompact);
        } else if id == id_top {
            let _ = proxy.send_event(UserEvent::TrayToggleTop);
        } else if id == id_timer {
            let _ = proxy.send_event(UserEvent::TrayToggleTimer);
        } else if id == id_quit {
            let _ = proxy.send_event(UserEvent::TrayQuit);
        }
    }));

    Some(tray)
}
