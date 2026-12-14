use crate::UserEvent;
use focused::domain::geometry::{PixelRect, WorkArea};
use std::fs::Permissions;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tao::dpi::{PhysicalPosition, PhysicalSize};
use tao::event_loop::EventLoopProxy;
use tao::window::Window;

static INSTANCE_LISTENER: OnceLock<Mutex<Option<UnixListener>>> = OnceLock::new();

pub fn local_today_key() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

pub fn atomic_replace_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::rename(src, dst)
}

pub fn app_url(mini_drawer: bool) -> &'static str {
    if mini_drawer {
        "focused://localhost/index.html?view=mini-drawer"
    } else {
        "focused://localhost/index.html"
    }
}

pub fn parse_cli_instance_command() -> &'static str {
    for arg in std::env::args().skip(1) {
        match arg.as_str() {
            "--toggle" | "-t" => return "toggle",
            "--compact" | "--mini" => return "compact",
            _ => {}
        }
    }
    "focus"
}

fn bind_private_socket(socket_path: &Path) -> std::io::Result<UnixListener> {
    if socket_path.exists() {
        let _ = std::fs::remove_file(socket_path);
    }
    if let Some(parent) = socket_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let listener = UnixListener::bind(socket_path)?;
    let _ = std::fs::set_permissions(socket_path, Permissions::from_mode(0o600));
    Ok(listener)
}

fn send_socket_command(socket_path: &Path, command: &str) -> bool {
    let Ok(mut stream) = UnixStream::connect(socket_path) else {
        return false;
    };
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
    if writeln!(stream, "{command}").is_ok() {
        let _ = stream.flush();
        true
    } else {
        false
    }
}

pub fn acquire_single_instance(socket_path: PathBuf) -> bool {
    let command = parse_cli_instance_command();
    if send_socket_command(&socket_path, command) {
        return false;
    }

    match bind_private_socket(&socket_path) {
        Ok(listener) => {
            let slot = INSTANCE_LISTENER.get_or_init(|| Mutex::new(None));
            if let Ok(mut guard) = slot.lock() {
                *guard = Some(listener);
            }
            true
        }
        Err(err) => {
            crate::store::log_error("single_instance", &err);
            // Allow launch rather than locking the user out if runtime dir is read-only.
            true
        }
    }
}

pub fn start_instance_listener(proxy: EventLoopProxy<UserEvent>) {
    let Some(slot) = INSTANCE_LISTENER.get() else {
        return;
    };
    let listener = slot.lock().ok().and_then(|mut guard| guard.take());
    let Some(listener) = listener else {
        return;
    };
    std::thread::spawn(move || {
        for incoming in listener.incoming() {
            let Ok(stream) = incoming else {
                continue;
            };
            let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
            let mut reader = BufReader::new(stream);
            let mut line = String::new();
            let _ = reader.read_line(&mut line);
            let event = match line.trim() {
                "toggle" => UserEvent::ToggleVisibility,
                "compact" => UserEvent::TrayToggleCompact,
                _ => UserEvent::ShowMainWindow,
            };
            if proxy.send_event(event).is_err() {
                break;
            }
        }
    });
}

pub fn send_sigterm(pid: u32) -> bool {
    if pid <= 1 || pid == std::process::id() || pid > i32::MAX as u32 {
        return false;
    }
    // SAFETY: `pid` is validated to be a positive process ID other than init/self, and `SIGTERM`
    // is a standard POSIX termination signal.
    unsafe { libc::kill(pid as libc::pid_t, libc::SIGTERM) == 0 }
}

pub fn display_name_from_process(proc_name: &str) -> String {
    let base = proc_name.trim_end_matches(".exe");
    let mut chars = base.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => proc_name.to_string(),
    }
}

pub fn window_and_work_area_from_tao(window: &Window) -> Option<(PixelRect, WorkArea)> {
    let pos = window.outer_position().ok()?;
    let size = window.inner_size();
    let monitor = window
        .current_monitor()
        .or_else(|| window.primary_monitor())?;
    let mpos = monitor.position();
    let msize = monitor.size();
    Some((
        PixelRect {
            x: pos.x,
            y: pos.y,
            width: size.width as i32,
            height: size.height as i32,
        },
        WorkArea {
            left: mpos.x,
            top: mpos.y,
            right: mpos.x + msize.width as i32,
            bottom: mpos.y + msize.height as i32,
        },
    ))
}

pub fn set_pinned_tao(window: &Window, drawer: &Window, pinned: bool) {
    window.set_always_on_top(pinned);
    drawer.set_always_on_top(pinned);
}

pub fn set_maximized_tao(window: &Window, maximized: bool) {
    window.set_maximized(maximized);
}

pub fn set_window_bounds_tao(
    window: &Window,
    pos: Option<(i32, i32)>,
    physical_w: i32,
    physical_h: i32,
) {
    if physical_w <= 0 || physical_h <= 0 {
        return;
    }
    window.set_inner_size(PhysicalSize::new(physical_w as u32, physical_h as u32));
    if let Some((x, y)) = pos {
        window.set_outer_position(PhysicalPosition::new(x, y));
    }
}

pub fn hide_popup_tao(drawer: &Window) {
    drawer.set_visible(false);
}

pub fn hide_to_tray_tao(window: &Window) {
    window.set_visible(false);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_unix_socket_enforces_0600_and_delivers_commands() {
        let dir = tempfile::tempdir().unwrap();
        let sock = dir.path().join("focused-test.sock");
        let listener = bind_private_socket(&sock).unwrap();
        let mode = std::fs::metadata(&sock).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);

        let reader_thread = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream);
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            line.trim().to_string()
        });

        assert!(send_socket_command(&sock, "toggle"));
        assert_eq!(reader_thread.join().unwrap(), "toggle");
    }
}
