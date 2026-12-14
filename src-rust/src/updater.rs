//! The worker can download and verify an installer, but only the desktop event
//! loop can authorize a restart. Dropping the pipe cancels a pending update.
use crate::{agent_api::AgentApi, UserEvent};
use focused::domain::models::AppState;
use std::io::Write;
use std::process::ChildStdin;
use tao::event_loop::EventLoopProxy;

#[cfg(windows)]
use std::io::{BufRead, BufReader, Read};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
use std::process::{Command, Stdio};
#[cfg(windows)]
use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

const UNAVAILABLE: &str = "Could not start the updater. Check your system settings and try again.";
#[cfg(windows)]
const DOWNLOAD: &str = "Download failed. Check your connection and try again.";
const VERIFY: &str = "Could not verify this installer. Check for updates again.";

fn version(s: &str) -> Option<[u32; 3]> {
    let mut parts = s.split('.');
    let mut values = [0; 3];
    for value in &mut values {
        let part = parts.next()?;
        if part.len() > 6 || !part.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        *value = part.parse().ok()?;
    }
    parts.next().is_none().then_some(values)
}

fn check_session(state: &AppState, api: &AgentApi) -> Result<(), &'static str> {
    if state.lockdown.is_active() {
        return Err("Wait for Lockdown to end before updating.");
    }
    if state.timer.running {
        return Err("Pause your timer before updating.");
    }
    if api.editing.is_some() {
        return Err("Finish editing the open task before updating.");
    }
    if api.is_running() {
        return Err("Turn off the local task API before updating. Restarting ends its session.");
    }
    Ok(())
}

pub fn start(
    tag: String,
    req_id: u64,
    proxy: EventLoopProxy<UserEvent>,
    state: &AppState,
    api: &AgentApi,
) -> Result<(), &'static str> {
    check_session(state, api)?;
    let next = tag.strip_prefix('v').and_then(version).ok_or(VERIFY)?;
    if next <= version(env!("CARGO_PKG_VERSION")).ok_or(VERIFY)? {
        return Err(VERIFY);
    }
    std::thread::Builder::new()
        .name("focused-update".into())
        .spawn(move || {
            let result = prepare(&tag);
            let _ = proxy.send_event(UserEvent::UpdatePrepared { req_id, result });
        })
        .map(|_| ())
        .map_err(|_| UNAVAILABLE)
}

#[cfg(windows)]
fn prepare(tag: &str) -> Result<ChildStdin, &'static str> {
    // Run fixed, embedded code. No renderer-supplied commands, paths or URLs.
    let root = std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or(UNAVAILABLE)?);
    let mut helper = Command::new(root.join(r"System32\WindowsPowerShell\v1.0\powershell.exe"))
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            include_str!("update.ps1"),
        ])
        .env("FOCUSED_UPDATE_TAG", tag)
        .env("FOCUSED_UPDATE_PID", std::process::id().to_string())
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| UNAVAILABLE)?;
    let mut response = String::new();
    BufReader::new(helper.stdout.take().ok_or(UNAVAILABLE)?)
        .take(128)
        .read_line(&mut response)
        .map_err(|_| UNAVAILABLE)?;
    match response.trim() {
        "READY" => helper.stdin.take().ok_or(UNAVAILABLE),
        "DOWNLOAD" => Err(DOWNLOAD),
        "VERIFY" => Err(VERIFY),
        "CHANGED" => Err("The latest release changed. Check for updates again."),
        "LOCATION" => Err("Run Focused from its installed location to update."),
        _ => Err(UNAVAILABLE),
    }
}

#[cfg(not(windows))]
fn prepare(_tag: &str) -> Result<ChildStdin, &'static str> {
    Err("Automatic updates are currently available on Windows. Update Focused from GitHub Releases or your package manager.")
}

pub fn approve(
    mut pipe: impl Write,
    state: &AppState,
    api: &AgentApi,
    save: impl FnOnce(&AppState) -> bool,
) -> Result<(), &'static str> {
    // A timer or Lockdown may have started during the download.
    check_session(state, api)?;
    if !save(state) {
        return Err("Could not save your work. Free up disk space and try again.");
    }
    pipe.write_all(b"INSTALL\n").map_err(|_| UNAVAILABLE)
}

#[cfg(test)]
mod tests {
    use super::*;
    use focused::domain::ipc::{AgentApiAction, IpcEnvelope};
    use focused::domain::state::default_state;

    #[test]
    fn only_stable_version_numbers_are_accepted() {
        assert!(version("2.10.0") > version("2.9.9"));
        for invalid in [
            "",
            "2",
            "2.4",
            "2.4.1.0",
            "v2.3.2",
            "2.4.0-rc1",
            "2.4.+1",
            "2.4.0/../",
        ] {
            assert_eq!(version(invalid), None);
        }
    }

    #[test]
    fn renderer_cannot_supply_an_installer_location() {
        let request = serde_json::json!({
            "id": 1, "method": "app:install-update",
            "args": { "version": "v3.0.0", "url": "https://example.com/other.exe" }
        });
        assert!(serde_json::from_value::<IpcEnvelope>(request).is_err());
    }

    #[test]
    fn only_an_idle_saved_session_can_authorize_a_restart() {
        let mut state = default_state(chrono::Utc::now(), "2026-12-12");
        let mut api = AgentApi::new(0, |_| {});
        let mut pipe = Vec::new();
        assert!(approve(&mut pipe, &state, &api, |_| false).is_err());
        state.lockdown.activate("2026-12-13".into(), 60, true);
        assert!(approve(&mut pipe, &state, &api, |_| true).is_err());
        state.lockdown.deactivate();
        state.timer.running = true;
        assert!(approve(&mut pipe, &state, &api, |_| true).is_err());
        state.timer.running = false;
        api.editing = Some("draft".into());
        assert!(approve(&mut pipe, &state, &api, |_| true).is_err());
        api.editing = None;
        let shared = std::sync::Arc::new(std::sync::Mutex::new(state.clone()));
        api.control(AgentApiAction::Enable, &shared);
        assert!(api.is_running());
        assert!(approve(&mut pipe, &state, &api, |_| true).is_err());
        api.control(AgentApiAction::Disable, &shared);
        assert!(pipe.is_empty());
        approve(&mut pipe, &state, &api, |_| true).unwrap();
        assert_eq!(pipe, b"INSTALL\n");
    }
}
