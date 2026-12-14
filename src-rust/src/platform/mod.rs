#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use windows::*;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
pub use linux::*;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use macos::*;

#[cfg(unix)]
pub(crate) mod unix_common;

use focused::domain::geometry::{PixelRect, WorkArea};
use focused::domain::validation::is_safe_hosts_domain;
use serde_json::Value;
use std::collections::BTreeSet;
use tao::window::Window;

pub const HOSTS_START_MARKER: &str = "# >>> LOCKIN-SITE-BLOCK-START";
pub const HOSTS_END_MARKER: &str = "# <<< LOCKIN-SITE-BLOCK-END";

/// Filters and deduplicates domains using [`is_safe_hosts_domain`] in deterministic sorted order.
pub fn sanitize_hosts_domains(domains: &[String]) -> Vec<String> {
    domains
        .iter()
        .map(|d| d.trim().to_lowercase())
        .filter(|d| is_safe_hosts_domain(d))
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect()
}

/// Replaces or removes the Focused managed block in a Unix `/etc/hosts` file while preserving
/// every other line intact.
#[cfg_attr(windows, allow(dead_code))]
pub fn build_unix_hosts_content(existing: &str, domains: &[String]) -> String {
    let safe_domains = sanitize_hosts_domains(domains);
    let mut kept_lines: Vec<&str> = Vec::new();
    let mut in_block = false;
    for line in existing.lines() {
        let trimmed = line.trim();
        if trimmed == HOSTS_START_MARKER {
            in_block = true;
            continue;
        }
        if in_block {
            if trimmed == HOSTS_END_MARKER {
                in_block = false;
            }
            continue;
        }
        kept_lines.push(line);
    }

    while kept_lines.last().is_some_and(|l| l.trim().is_empty()) {
        kept_lines.pop();
    }

    let mut out = kept_lines.join("\n");
    if !safe_domains.is_empty() {
        if !out.is_empty() {
            out.push_str("\n\n");
        }
        out.push_str(HOSTS_START_MARKER);
        out.push('\n');
        for domain in &safe_domains {
            out.push_str("0.0.0.0 ");
            out.push_str(domain);
            out.push('\n');
            out.push_str(":: ");
            out.push_str(domain);
            out.push('\n');
        }
        out.push_str(HOSTS_END_MARKER);
    }
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

/// Parses Hyprland `j/activewindow` JSON into `(handle, pid, class, title)`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn parse_hyprland_active_window_json(raw: &str) -> Option<(usize, u32, String, String)> {
    let win: Value = serde_json::from_str(raw).ok()?;
    let addr_str = win["address"].as_str()?;
    let handle = usize::from_str_radix(addr_str.trim_start_matches("0x"), 16).ok()?;
    let title = win["title"].as_str().unwrap_or("").to_string();
    let pid = win["pid"].as_u64().unwrap_or(0) as u32;
    let class = win["class"].as_str().unwrap_or("").to_lowercase();
    Some((handle, pid, class, title))
}

/// Parses Hyprland `j/clients` + `j/monitors` JSON into physical `(PixelRect, WorkArea)` for the
/// Focused window, accounting for fractional scaling, rotated monitors, and Waybar reserved zones.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn parse_hyprland_window_and_work_area_json(
    clients_raw: &str,
    monitors_raw: &str,
    my_pid: u64,
) -> Option<(PixelRect, WorkArea)> {
    let clients: Vec<Value> = serde_json::from_str(clients_raw).ok()?;
    let monitors: Vec<Value> = serde_json::from_str(monitors_raw).ok()?;
    let me = clients
        .iter()
        .find(|c| c["pid"].as_u64() == Some(my_pid) && c["title"].as_str() == Some("Focused"))?;
    let at = me["at"].as_array()?;
    let size = me["size"].as_array()?;
    let mon_id = me["monitor"].as_i64()?;
    let mon = monitors.iter().find(|m| m["id"].as_i64() == Some(mon_id))?;

    let scale = mon["scale"].as_f64().unwrap_or(1.0).max(0.5);
    let to_px = |v: f64| (v * scale).round() as i32;

    let rect = PixelRect {
        x: to_px(at.first()?.as_f64()?),
        y: to_px(at.get(1)?.as_f64()?),
        width: to_px(size.first()?.as_f64()?),
        height: to_px(size.get(1)?.as_f64()?),
    };

    let mx = to_px(mon["x"].as_f64().unwrap_or(0.0));
    let my = to_px(mon["y"].as_f64().unwrap_or(0.0));
    let raw_w = mon["width"].as_i64().unwrap_or(1920) as i32;
    let raw_h = mon["height"].as_i64().unwrap_or(1080) as i32;
    let transform = mon["transform"].as_i64().unwrap_or(0);
    let (mw, mh) = if matches!(transform, 1 | 3 | 5 | 7) {
        (raw_h, raw_w)
    } else {
        (raw_w, raw_h)
    };
    let reserved = mon["reserved"].as_array();
    let r_left = reserved
        .and_then(|a| a.first())
        .and_then(Value::as_f64)
        .map(to_px)
        .unwrap_or(0);
    let r_top = reserved
        .and_then(|a| a.get(1))
        .and_then(Value::as_f64)
        .map(to_px)
        .unwrap_or(0);
    let r_right = reserved
        .and_then(|a| a.get(2))
        .and_then(Value::as_f64)
        .map(to_px)
        .unwrap_or(0);
    let r_bottom = reserved
        .and_then(|a| a.get(3))
        .and_then(Value::as_f64)
        .map(to_px)
        .unwrap_or(0);

    let work = WorkArea {
        left: mx + r_left,
        top: my + r_top,
        right: mx + mw - r_right,
        bottom: my + mh - r_bottom,
    };
    Some((rect, work))
}

/// Computes a top-left-anchored, work-area-safe position ONLY if moving is required to keep
/// the resized window inside the monitor work area.
/// Returns `None` whenever `(cur_x, cur_y)` already fits — keeping Windows DWM's
/// top-left DirectComposition swapchain origin locked so there is ZERO 1-frame jump/clip glitch.
pub fn compute_top_left_safe_pos(
    window: &Window,
    target_w: i32,
    target_h: i32,
) -> Option<(i32, i32)> {
    let (rect, work) = get_window_and_work_area(window)?;
    compute_top_left_safe_pos_from_rects(rect, work, target_w, target_h)
}

pub fn compute_top_left_safe_pos_from_rects(
    rect: PixelRect,
    work: WorkArea,
    target_w: i32,
    target_h: i32,
) -> Option<(i32, i32)> {
    let pad = 8;
    let max_x = (work.right - target_w - pad).max(work.left + pad);
    let max_y = (work.bottom - target_h - pad).max(work.top + pad);
    let clamped_x = rect.x.clamp(work.left + pad, max_x);
    let clamped_y = rect.y.clamp(work.top + pad, max_y);

    if clamped_x == rect.x && clamped_y == rect.y {
        None
    } else {
        Some((clamped_x, clamped_y))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unix_hosts_builder_preserves_existing_and_filters_unsafe_domains() {
        let base = "127.0.0.1 localhost\n::1 localhost\n";
        let applied = build_unix_hosts_content(
            base,
            &[
                "x.com".into(),
                "evil.com\n127.0.0.1 bank.com".into(),
                "www.x.com".into(),
                "#comment".into(),
            ],
        );
        assert!(applied.starts_with("127.0.0.1 localhost\n::1 localhost\n\n"));
        assert!(applied.contains(HOSTS_START_MARKER));
        assert!(applied.contains("0.0.0.0 x.com\n:: x.com\n"));
        assert!(applied.contains("0.0.0.0 www.x.com\n:: www.x.com\n"));
        assert!(!applied.contains("bank.com"));
        assert!(!applied.contains("#comment"));
        assert!(applied.ends_with(&format!("{HOSTS_END_MARKER}\n")));

        // Re-applying is idempotent and clearing restores original content.
        let reapplied = build_unix_hosts_content(&applied, &["x.com".into(), "www.x.com".into()]);
        assert_eq!(reapplied, applied);

        let cleared = build_unix_hosts_content(&applied, &[]);
        assert_eq!(cleared, base);
    }

    #[test]
    fn top_left_safe_pos_keeps_in_bounds_windows_unmoved() {
        let work = WorkArea {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1040,
        };
        let inside = PixelRect {
            x: 100,
            y: 100,
            width: 344,
            height: 64,
        };
        assert_eq!(
            compute_top_left_safe_pos_from_rects(inside, work, 420, 680),
            None
        );

        let near_edge = PixelRect {
            x: 1600,
            y: 900,
            width: 344,
            height: 64,
        };
        assert_eq!(
            compute_top_left_safe_pos_from_rects(near_edge, work, 420, 680),
            Some((1492, 352))
        );
    }

    #[test]
    fn hyprland_json_parsers_handle_active_window_scaling_and_rotation() {
        let active =
            r#"{"address":"0x55a1b2c3d4e0","pid":4242,"class":"Chromium","title":"Home / X"}"#;
        let (handle, pid, class, title) = parse_hyprland_active_window_json(active).unwrap();
        assert_eq!(handle, 0x55a1_b2c3_d4e0);
        assert_eq!(pid, 4242);
        assert_eq!(class, "chromium");
        assert_eq!(title, "Home / X");

        let clients =
            r#"[{"pid":9001,"title":"Focused","at":[100,40],"size":[344,64],"monitor":1}]"#;
        let monitors = r#"[{"id":1,"x":0,"y":0,"width":2560,"height":1440,"scale":1.25,"transform":1,"reserved":[0,32,0,0]}]"#;
        let (rect, work) =
            parse_hyprland_window_and_work_area_json(clients, monitors, 9001).unwrap();
        assert_eq!(
            rect,
            PixelRect {
                x: 125,
                y: 50,
                width: 430,
                height: 80,
            }
        );
        // Transform 1 swaps 2560x1440 -> 1440x2560 and subtracts 32*1.25 = 40px top Waybar reserve.
        assert_eq!(
            work,
            WorkArea {
                left: 0,
                top: 40,
                right: 1440,
                bottom: 2560,
            }
        );
    }
}
