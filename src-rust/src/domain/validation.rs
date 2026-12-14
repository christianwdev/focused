use crate::domain::models::GuardedSite;

/// Critical system, shell, compositor, runtime, and anti-cheat processes that Focused MUST NEVER
/// accept as a block target or terminate.
pub const PROTECTED_PROCESSES: &[&str] = &[
    "system",
    "registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "services.exe",
    "lsass.exe",
    "svchost.exe",
    "winlogon.exe",
    "dwm.exe",
    "explorer.exe",
    "taskhostw.exe",
    "sihost.exe",
    "ctfmon.exe",
    "shellexperiencehost.exe",
    "startmenuexperiencehost.exe",
    "searchhost.exe",
    "runtimebroker.exe",
    "fontdrvhost.exe",
    "audiodg.exe",
    "spoolsv.exe",
    "taskmgr.exe",
    "cmd.exe",
    "powershell.exe",
    "pwsh.exe",
    "conhost.exe",
    "windowsterminal.exe",
    "focused.exe",
    "lockin.exe",
    "msedgewebview2.exe",
    // Riot Vanguard & live match protection — NEVER touch these!
    "vgc.exe",
    "vgtray.exe",
    "vgk.sys",
    "valorant-win64-shipping.exe",
    "league of legends.exe",
    // Linux / Wayland / Hyprland / X11 core system & desktop processes
    "init",
    "systemd",
    "systemd-journald",
    "systemd-logind",
    "systemd-udevd",
    "dbus-daemon",
    "dbus-broker",
    "polkitd",
    "pipewire",
    "wireplumber",
    "hyprland",
    "waybar",
    "sway",
    "kwin_wayland",
    "kwin_x11",
    "gnome-shell",
    "mutter",
    "xorg",
    "xwayland",
    "sshd",
    "login",
    "sudo",
    "su",
    "sh",
    "bash",
    "zsh",
    "fish",
    "kitty",
    "alacritty",
    "ghostty",
    "foot",
    "wezterm-gui",
    "focused",
    "webkitwebprocess",
    "webkitnetworkprocess",
    // macOS core system processes
    "launchd",
    "kernel_task",
    "windowserver",
    "loginwindow",
    "dock",
    "finder",
    "systemuiserver",
    "cfprefsd",
    "coreaudiod",
];

pub const BROWSER_PROCESSES: &[&str] = &[
    "chrome.exe",
    "msedge.exe",
    "brave.exe",
    "firefox.exe",
    "opera.exe",
    "opera_gx.exe",
    "vivaldi.exe",
    "arc.exe",
    "zen.exe",
    "waterfox.exe",
    "thorium.exe",
    "chromium.exe",
    // Linux & macOS browser process names / window classes
    "chrome",
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "msedge",
    "microsoft-edge",
    "microsoft edge",
    "brave",
    "brave-browser",
    "firefox",
    "firefox-esr",
    "librewolf",
    "opera",
    "opera_gx",
    "vivaldi",
    "vivaldi-bin",
    "arc",
    "zen",
    "zen-bin",
    "waterfox",
    "thorium",
    "safari",
    "helium",
];

const RIOT_LAUNCHER_PROCESSES: &[&str] = &[
    "riotclientux.exe",
    "riotclientservices.exe",
    "leagueclientux.exe",
    "leagueclient.exe",
];

const RIOT_ACTIVE_MATCH_PROCESSES: &[&str] =
    &["valorant-win64-shipping.exe", "league of legends.exe"];

/// Built-in active-match safety exclusions enforced regardless of how a rule was created.
#[must_use]
pub fn builtin_skip_if_running(process_name: &str) -> &'static [&'static str] {
    let lower = process_name.trim().to_lowercase();
    if RIOT_LAUNCHER_PROCESSES.contains(&lower.as_str()) {
        RIOT_ACTIVE_MATCH_PROCESSES
    } else {
        &[]
    }
}

#[must_use]
pub fn is_protected(proc_name: &str) -> bool {
    let lower = proc_name.trim().to_lowercase();
    if PROTECTED_PROCESSES.contains(&lower.as_str()) {
        return true;
    }
    lower
        .strip_suffix(".exe")
        .is_some_and(|stem| PROTECTED_PROCESSES.contains(&stem))
}

#[must_use]
pub fn normalize_process_name(raw: &str) -> String {
    let trimmed = raw
        .trim()
        .trim_matches(|c| c == '"' || c == '\'')
        .trim()
        .to_lowercase();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.ends_with(".exe") {
        trimmed
    } else {
        format!("{trimmed}.exe")
    }
}

pub fn validate_process_name(raw: &str) -> Result<String, String> {
    let norm = normalize_process_name(raw);
    if norm.len() < 5 || norm.len() > 85 {
        return Err("Enter a valid app process name like discord or steam.".into());
    }
    let stem = norm.strip_suffix(".exe").unwrap_or("");
    if stem.is_empty() || stem.starts_with('.') || stem.ends_with('.') {
        return Err("Enter a valid app process name like discord or steam.".into());
    }
    let valid_chars = norm
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '));
    if !valid_chars || !norm.ends_with(".exe") {
        return Err("Enter a valid app process name like discord or steam.".into());
    }
    // Check both normalized and un-suffixed forms (e.g. "system" / "vgk.sys" / "hyprland") against protection.
    let raw_trimmed = raw
        .trim()
        .trim_matches(|c| c == '"' || c == '\'')
        .trim()
        .to_lowercase();
    if is_protected(&norm) || is_protected(&raw_trimmed) {
        return Err(format!("{norm} is protected and cannot be locked."));
    }
    Ok(norm)
}

/// Validates a domain name and returns `(canonical_domain, [canonical, www.canonical])`.
///
/// Guarantees the output is a safe ASCII hostname with no whitespace, control characters,
/// comment markers (`#`), or path separators so it can never inject arbitrary lines into
/// the Windows `hosts` file.
pub fn validate_domain(raw: &str) -> Result<(String, Vec<String>), String> {
    let cleaned = raw
        .trim()
        .to_lowercase()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_start_matches("www.")
        .split('/')
        .next()
        .unwrap_or("")
        .split('?')
        .next()
        .unwrap_or("")
        .split('#')
        .next()
        .unwrap_or("")
        .trim()
        .to_string();

    if !is_safe_hosts_domain(&cleaned) {
        return Err("Enter a valid domain like x.com, youtube.com, or reddit.com.".into());
    }
    let variants = vec![cleaned.clone(), format!("www.{cleaned}")];
    Ok((cleaned, variants))
}

#[must_use]
pub fn is_safe_hosts_domain(domain: &str) -> bool {
    if domain.len() < 4 || domain.len() > 253 || !domain.contains('.') {
        return false;
    }
    if domain.starts_with('.') || domain.ends_with('.') || domain.contains("..") {
        return false;
    }
    domain.split('.').all(|label| {
        !label.is_empty()
            && label.len() <= 63
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    })
}

/// Platform-agnostic foreground window info used by Browser Tab Guard.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ForegroundWindow {
    pub handle: usize,
    pub process_name: String,
    pub title: String,
}

#[must_use]
pub fn is_browser_process(process_name: &str) -> bool {
    let lower = process_name.trim().to_lowercase();
    if BROWSER_PROCESSES.contains(&lower.as_str()) {
        return true;
    }
    lower
        .strip_suffix(".exe")
        .is_some_and(|stem| BROWSER_PROCESSES.contains(&stem))
}

#[must_use]
pub fn match_blocked_site<'a>(
    fg: &ForegroundWindow,
    sites: &'a [GuardedSite],
) -> Option<&'a GuardedSite> {
    if !is_browser_process(&fg.process_name) {
        return None;
    }
    let title_lower = fg.title.to_lowercase();
    for site in sites {
        for kw in &site.title_keywords {
            let needle = kw.trim().to_lowercase();
            if !needle.is_empty() && title_lower.contains(&needle) {
                return Some(site);
            }
        }
    }
    None
}
