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
}
