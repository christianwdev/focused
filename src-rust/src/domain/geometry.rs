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

/// Computes the screen position `(x, y)` and direction (`Down` or `Up`) for the floating
/// compact drawer popup window relative to the `344x64` pill window.
///
/// The pill window itself never moves or resizes, eliminating all DWM top-left swapchain flashes.
pub fn compute_mini_popup_bounds(
    pill: PixelRect,
    work: WorkArea,
    popup_w: i32,
    popup_h: i32,
    overlap: i32,
    pad: i32,
) -> ((i32, i32), MiniDrawerDirection) {
    let needed_height = pill.height + (popup_h - overlap).max(0);
    let dir = preferred_mini_drawer_direction(pill, work, pill.height, needed_height, pad);
    let max_x = (work.right - popup_w - pad).max(work.left + pad);
    let x = pill.x.clamp(work.left + pad, max_x);
    let max_y = (work.bottom - popup_h).max(work.top + pad);

    let y = match dir {
        MiniDrawerDirection::Up => (pill.y - popup_h + overlap).clamp(work.top + pad, max_y),
        MiniDrawerDirection::Down => (pill.y + pill.height - overlap).clamp(work.top + pad, max_y),
    };

    ((x, y), dir)
}
