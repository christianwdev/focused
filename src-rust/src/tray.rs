use crate::store;
use crate::UserEvent;
use focused::domain::guard::is_guard_engaged;
use focused::domain::models::AppState;
use muda::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tao::event_loop::EventLoopProxy;
use tray_icon::{
    Icon as TrayIconImg, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent,
};

fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

fn sd_round_box(px: f32, py: f32, bx: f32, by: f32, r: f32) -> f32 {
    let qx = px.abs() - bx + r;
    let qy = py.abs() - by + r;
    qx.max(0.0).hypot(qy.max(0.0)) + qx.max(qy).min(0.0) - r
}

fn sd_segment(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let pax = px - ax;
    let pay = py - ay;
    let bax = bx - ax;
    let bay = by - ay;
    let h = ((pax * bax + pay * bay) / (bax * bax + bay * bay)).clamp(0.0, 1.0);
    (pax - bax * h).hypot(pay - bay * h)
}

fn sample_icon_pixel(u: f32, v: f32, locked: bool, aa: f32) -> [f32; 4] {
    let box_d = sd_round_box(u, v, 0.90, 0.90, 0.42);
    let outer_alpha = 1.0 - smoothstep(-aa, aa, box_d);
    if outer_alpha <= 0.001 {
        return [0.0; 4];
    }

    let (acc_top, acc_bot, check_tint) = if locked {
        (
            [251.0f32, 113.0, 133.0],
            [225.0f32, 29.0, 72.0],
            [255.0f32, 228.0, 232.0],
        )
    } else {
        (
            [56.0f32, 232.0, 181.0],
            [16.0f32, 185.0, 129.0],
            [220.0f32, 252.0, 240.0],
        )
    };

    let grad_t = ((v + 0.90) / 1.80).clamp(0.0, 1.0);
    let mut r = mix(24.0, 10.0, grad_t);
    let mut g = mix(28.0, 12.0, grad_t);
    let mut b = mix(38.0, 18.0, grad_t);

    // Subtle top ambient sheen
    let glow_dist = (u * 0.90).hypot((v + 0.65) * 1.15);
    let sheen = (-glow_dist * glow_dist * 2.2).exp() * 0.24;
    r = mix(r, acc_top[0], sheen);
    g = mix(g, acc_top[1], sheen);
    b = mix(b, acc_top[2], sheen);

    // Crisp hairline inner rim
    let rim_width = 0.034f32.max(aa * 1.4);
    let rim_mask = smoothstep(-rim_width - aa, -rim_width + aa, box_d);
    let top_hi = (1.0 - (v + 0.90) / 1.20).clamp(0.0, 1.0);
    let rim_opacity = mix(0.32, 0.55, top_hi);
    r = mix(
        r,
        mix(acc_bot[0] * 0.65, 255.0, top_hi * 0.42),
        rim_mask * rim_opacity,
    );
    g = mix(
        g,
        mix(acc_bot[1] * 0.65, 255.0, top_hi * 0.42),
        rim_mask * rim_opacity,
    );
    b = mix(
        b,
        mix(acc_bot[2] * 0.65, 255.0, top_hi * 0.42),
        rim_mask * rim_opacity,
    );

    // Precision focus ring with soft glow
    let ring_dist = (u.hypot(v) - 0.53).abs() - 0.082;
    let ring_glow = (-ring_dist.max(0.0) * 7.5).exp() * 0.22;
    r = mix(r, acc_top[0], ring_glow);
    g = mix(g, acc_top[1], ring_glow);
    b = mix(b, acc_top[2], ring_glow);

    let ring_mask = 1.0 - smoothstep(-aa, aa, ring_dist);
    if ring_mask > 0.0 {
        let rt = ((u + v + 1.2) / 2.4).clamp(0.0, 1.0);
        r = mix(r, mix(acc_top[0], acc_bot[0], rt), ring_mask);
        g = mix(g, mix(acc_top[1], acc_bot[1], rt), ring_mask);
        b = mix(b, mix(acc_top[2], acc_bot[2], rt), ring_mask);
    }

    // Smooth rounded-cap checkmark centered inside the ring
    let seg1 = sd_segment(u, v, -0.23, 0.02, -0.05, 0.20);
    let seg2 = sd_segment(u, v, -0.05, 0.20, 0.26, -0.17);
    let chk_mask = 1.0 - smoothstep(-aa, aa, seg1.min(seg2) - 0.082);
    if chk_mask > 0.0 {
        let ct = ((v + 0.25) / 0.50).clamp(0.0, 1.0);
        r = mix(r, mix(255.0, check_tint[0], ct), chk_mask);
        g = mix(g, mix(255.0, check_tint[1], ct), chk_mask);
        b = mix(b, mix(255.0, check_tint[2], ct), chk_mask);
    }

    [r, g, b, outer_alpha * 255.0]
}

/// Renders an anti-aliased (4x4 supersampled) RGBA icon matching `assets/focused.ico`.
pub fn generate_rgba_icon(locked: bool) -> (Vec<u8>, u32, u32) {
    let size = 64u32;
    let samples = 4u32;
    let aa = 1.6 / size as f32;
    let mut buf = vec![0u8; (size * size * 4) as usize];

    for y in 0..size {
        for x in 0..size {
            let mut r_acc = 0.0f32;
            let mut g_acc = 0.0f32;
            let mut b_acc = 0.0f32;
            let mut a_acc = 0.0f32;
            for sy in 0..samples {
                for sx in 0..samples {
                    let u =
                        ((x as f32 + (sx as f32 + 0.5) / samples as f32) / size as f32) * 2.0 - 1.0;
                    let v =
                        ((y as f32 + (sy as f32 + 0.5) / samples as f32) / size as f32) * 2.0 - 1.0;
                    let [r, g, b, a] = sample_icon_pixel(u, v, locked, aa);
                    let w = a / 255.0;
                    r_acc += r * w;
                    g_acc += g * w;
                    b_acc += b * w;
                    a_acc += a;
                }
            }
            let a = a_acc / (samples * samples) as f32;
            if a > 0.5 {
                let idx = ((y * size + x) * 4) as usize;
                let inv = 255.0 / a_acc;
                buf[idx] = (r_acc * inv).round().clamp(0.0, 255.0) as u8;
                buf[idx + 1] = (g_acc * inv).round().clamp(0.0, 255.0) as u8;
                buf[idx + 2] = (b_acc * inv).round().clamp(0.0, 255.0) as u8;
                buf[idx + 3] = a.round().clamp(0.0, 255.0) as u8;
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
        .with_menu_on_left_click(false)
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
