use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MiniDrawerDirection {
    #[default]
    Down,
    Up,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PixelRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorkArea {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// Decides whether the compact mini-drawer should open downward (default) or upward
/// when there is insufficient room below the pill and more room above it.
pub fn preferred_mini_drawer_direction(
    window: PixelRect,
    work: WorkArea,
    collapsed_h: i32,
    expanded_h: i32,
    pad: i32,
) -> MiniDrawerDirection {
    let needed_extra = (expanded_h - collapsed_h).max(0);
    let room_below = (work.bottom - pad) - (window.y + collapsed_h);
    let room_above = window.y - (work.top + pad);

    if room_below < needed_extra && room_above > room_below {
        MiniDrawerDirection::Up
    } else {
        MiniDrawerDirection::Down
    }
}

/// Computes the target Win32 position and visual drawer direction when expanding or collapsing
/// the compact mini-checklist.
///
/// - Opening downward uses top-left anchoring (`None` / `SWP_NOMOVE` whenever it fits).
/// - Opening upward pins the bottom edge of the pill so the hero bar stays right under the cursor,
///   and collapsing an upward-opened drawer restores the collapsed height at that same bottom edge.
#[allow(clippy::too_many_arguments)]
pub fn compute_mini_drawer_bounds(
    window: PixelRect,
    work: WorkArea,
    target_w: i32,
    collapsed_h: i32,
    expanded_h: i32,
    expanding: bool,
    was_opened_up: bool,
    pad: i32,
) -> (Option<(i32, i32)>, MiniDrawerDirection) {
    let max_x = (work.right - target_w - pad).max(work.left + pad);
    let clamped_x = window.x.clamp(work.left + pad, max_x);

    if expanding {
        let dir = preferred_mini_drawer_direction(window, work, collapsed_h, expanded_h, pad);
        match dir {
            MiniDrawerDirection::Up => {
                // Keep the user's bottom edge pixel-locked even when parked flush against the taskbar.
                let bottom_y = (window.y + window.height).min(work.bottom);
                let max_y = (work.bottom - expanded_h).max(work.top + pad);
                let new_y = (bottom_y - expanded_h).clamp(work.top + pad, max_y);
                (Some((clamped_x, new_y)), MiniDrawerDirection::Up)
            }
            MiniDrawerDirection::Down => {
                let max_y = (work.bottom - expanded_h - pad).max(work.top + pad);
                let clamped_y = window.y.clamp(work.top + pad, max_y);
                let pos = if clamped_x == window.x && clamped_y == window.y {
                    None
                } else {
                    Some((clamped_x, clamped_y))
                };
                (pos, MiniDrawerDirection::Down)
            }
        }
    } else if was_opened_up {
        let bottom_y = (window.y + window.height).min(work.bottom);
        let max_y = (work.bottom - collapsed_h).max(work.top + pad);
        let new_y = (bottom_y - collapsed_h).clamp(work.top + pad, max_y);
        let next_rect = PixelRect {
            x: clamped_x,
            y: new_y,
            width: target_w,
            height: collapsed_h,
        };
        let next_dir =
            preferred_mini_drawer_direction(next_rect, work, collapsed_h, expanded_h, pad);
        (Some((clamped_x, new_y)), next_dir)
    } else {
        (None, MiniDrawerDirection::Down)
    }
}
