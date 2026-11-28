// Restart: starts a new copy of the app, then closes this one

use axum::http::StatusCode;
use axum::response::IntoResponse;
use std::sync::atomic::AtomicBool;
use std::time::Duration;
use windows::Win32::UI::WindowsAndMessaging::PostQuitMessage;

/// Set by the settings page's Restart button (POST /restart). The message loop checks it every 2 seconds.
pub static RESTART_REQUESTED: AtomicBool = AtomicBool::new(false);

// How long a new copy must keep running before this one closes. The new copy waits about 3 seconds
// for this one to go (see main), so this has to be well under that
const NEW_COPY_SETTLE: Duration = Duration::from_millis(500);

/// Starts a new copy and checks it's still running a moment later
fn start_new_copy(mut command: std::process::Command, settle: Duration) -> Result<(), String> {
    let mut child = command
        .spawn()
        .map_err(|e| format!("Windows couldn't start the new copy: {e}"))?;
    std::thread::sleep(settle);
    match child.try_wait() {
        Ok(Some(status)) => Err(format!("The new copy closed right away ({status}).")),
        _ => Ok(()),
    }
}

/// Starts a new copy (same folder, so static/ and config.toml are found), then closes this one.
/// If the copy doesn't start, this one keeps running, so you're never left without the app.
/// Must run on the tray's thread: PostQuitMessage ends the message loop of the thread that calls it
pub(crate) fn restart_app() {
    let started = std::env::current_exe()
        .map_err(|e| e.to_string())
        .and_then(|exe| {
            let mut command = std::process::Command::new(exe);
            command.arg("--restarted");
            start_new_copy(command, NEW_COPY_SETTLE)
        });
    match started {
        // End the message loop instead of exiting on the spot, so the tray icon is properly removed
        Ok(()) => unsafe { PostQuitMessage(0) },
        Err(why) => {
            crate::log(&format!("restart failed, still running: {why}"));
            crate::show_message(
                &format!("Now Playing didn't restart, so it's still running. \n\n{why}"),
                true,
            );
        }
    }
}

/// POST /restart: the settings page's Restart button, after a port or network change.
/// Only from this PC (guard.rs refuses changes from other devices).
pub(crate) async fn restart() -> axum::response::Response {
    if let Some(problem) = crate::settings::restart_problem() {
        return (StatusCode::CONFLICT, problem).into_response();
    }
    crate::log("restart requested from the settings page");
    crate::restart::RESTART_REQUESTED.store(true, std::sync::atomic::Ordering::Relaxed);
    StatusCode::NO_CONTENT.into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    // 0.3.3: Restart closed the app even when the new copy never started
    #[test]
    fn a_new_copy_that_cannot_start_is_reported() {
        let missing = std::process::Command::new("no-such-program-for-this-test.exe");
        assert!(start_new_copy(missing, Duration::ZERO).is_err());
    }

    #[test]
    fn a_new_copy_that_closes_right_away_is_reported() {
        let mut quits = std::process::Command::new("cmd");
        quits.args(["/C", "exit 1"]);
        assert!(start_new_copy(quits, Duration::from_secs(2)).is_err());
    }

    #[test]
    fn a_new_copy_that_keeps_running_is_accepted() {
        // "pause" waits for a key press; it ends when the test lets go of its input
        let mut stays = std::process::Command::new("cmd");
        stays
            .args(["/C", "pause"])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null());
        assert!(start_new_copy(stays, Duration::from_millis(500)).is_ok());
    }
}
