// Remembers the window's size and place in window.json, next to the .exe

use serde::{Deserialize, Serialize};
use tauri::WebviewWindow;
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::UI::WindowsAndMessaging::*;

const FILE: &str = "window.json";

/// In pixels, over all monitors: 0, 0 is the top left of the main one, so others can be below zero
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
struct Place {
    left: i32,
    top: i32,
    width: i32,
    height: i32,
    /// The size and place are then those it goes back to
    maximized: bool,
}

/// Saves where the window is now
pub fn save(window: &WebviewWindow) {
    if !window.is_visible().unwrap_or(false) {
        return; // still loading, so it isn't in its place yet
    }
    let Some(place) = current(window) else {
        return;
    };
    if read() == Some(place) {
        return;
    }
    if let Ok(text) = serde_json::to_string_pretty(&place)
        && let Err(e) = crate::files::write_atomic(FILE, text.as_bytes())
    {
        crate::log(&format!("couldn't save {FILE}: {e}"));
    }
}

/// Puts the window back where it was. If that monitor is gone, only the size comes back
pub fn restore(window: &WebviewWindow) {
    let (Some(place), Some(hwnd)) = (read(), handle(window)) else {
        return;
    };
    let monitors: Vec<Place> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|monitor| Place {
            left: monitor.position().x,
            top: monitor.position().y,
            width: monitor.size().width as i32,
            height: monitor.size().height as i32,
            maximized: false,
        })
        .collect();
    let Place {
        left,
        top,
        width,
        height,
        maximized,
    } = place;
    let quiet = SWP_NOZORDER | SWP_NOACTIVATE;
    unsafe {
        if reachable(&place, &monitors) {
            // the place first: a monitor with another scale changes the size
            let _ = SetWindowPos(hwnd, None, left, top, 0, 0, quiet | SWP_NOSIZE);
        }
        let _ = SetWindowPos(hwnd, None, 0, 0, width, height, quiet | SWP_NOMOVE);
    }
    // not window.maximize(): on a window that isn't shown yet, that sometimes loses the normal size
    if maximized && let Some(mut info) = placement(hwnd) {
        info.showCmd = SW_SHOWMAXIMIZED.0 as u32;
        let _ = unsafe { SetWindowPlacement(hwnd, &info) };
    }
}

fn read() -> Option<Place> {
    let text = std::fs::read_to_string(FILE).ok()?;
    serde_json::from_str(&text).ok()
}

/// Whether enough of the title bar is on a monitor to grab it with the mouse
fn reachable(place: &Place, monitors: &[Place]) -> bool {
    monitors.iter().any(|monitor| {
        let from = place.left.max(monitor.left);
        let to = (place.left + place.width).min(monitor.left + monitor.width);
        let below = place.top - monitor.top;
        to - from >= 100 && below >= 0 && below < monitor.height - 50
    })
}

fn current(window: &WebviewWindow) -> Option<Place> {
    let hwnd = handle(window)?;
    let info = placement(hwnd)?;
    let shown_as = SHOW_WINDOW_CMD(info.showCmd as i32);
    let minimized = shown_as == SW_SHOWMINIMIZED;
    let maximized =
        shown_as == SW_SHOWMAXIMIZED || (minimized && info.flags.contains(WPF_RESTORETOMAXIMIZED));

    let mut rect = info.rcNormalPosition;
    if !minimized && !maximized {
        // Windows' normal place leaves out snapping to a side, so ask where it really is
        rect = RECT::default();
        unsafe { GetWindowRect(hwnd, &mut rect) }.ok()?;
    } else if let Ok(Some(monitor)) = window.current_monitor() {
        // that one is measured from the edge of a taskbar at the top or left, not from the monitor's
        let (free, all) = (monitor.work_area().position, monitor.position());
        rect.left += free.x - all.x;
        rect.right += free.x - all.x;
        rect.top += free.y - all.y;
        rect.bottom += free.y - all.y;
    }
    Some(Place {
        left: rect.left,
        top: rect.top,
        width: rect.right - rect.left,
        height: rect.bottom - rect.top,
        maximized,
    })
}

/// What Windows keeps about the window: its normal place, and whether it's maximized or minimized
fn placement(hwnd: HWND) -> Option<WINDOWPLACEMENT> {
    let mut info = WINDOWPLACEMENT {
        length: size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    unsafe { GetWindowPlacement(hwnd, &mut info) }.ok()?;
    Some(info)
}

/// Tauri uses another version of the windows library, so its handle has to be converted
fn handle(window: &WebviewWindow) -> Option<HWND> {
    window.hwnd().ok().map(|hwnd| HWND(hwnd.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(left: i32, top: i32, width: i32, height: i32) -> Place {
        Place {
            left,
            top,
            width,
            height,
            maximized: false,
        }
    }

    #[test]
    fn a_place_on_a_monitor_that_is_gone_is_not_used() {
        let main = at(0, 0, 3440, 1440);
        let left = at(-1440, -205, 1440, 2560);
        let on_the_left = at(-1300, 100, 1200, 800);
        assert!(reachable(&on_the_left, &[main, left]));
        assert!(!reachable(&on_the_left, &[main]));

        // partly over the edge is fine, as long as the title bar can be grabbed
        assert!(reachable(&at(3300, 200, 1200, 800), &[main]));
        assert!(!reachable(&at(3400, 200, 1200, 800), &[main]));
        assert!(!reachable(&at(200, 1420, 1200, 800), &[main]));
        assert!(!reachable(&at(200, -300, 1200, 800), &[main]));
    }
}
