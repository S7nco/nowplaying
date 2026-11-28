use crate::{audio, config, favorites, media, themes};
use std::cell::RefCell;
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tray_icon::{
    Icon, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent,
    menu::{CheckMenuItem, Menu, MenuEvent, MenuId, MenuItem, PredefinedMenuItem, Submenu},
};
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, GetMessageW, MSG, PostQuitMessage, SetTimer, TranslateMessage, WM_TIMER,
};

// ============================================================
// Constants and types
// ============================================================

// What a tray menu item does when clicked
#[derive(Clone)]
enum Action {
    Open(String),
    Copy(String),
    CopyNetwork(String), // a theme name: the URL is built with the current network address when clicked
    ToggleStartup,
    Restart,
    Quit,
}

/// The status text shared between threads: (menu line, tooltip).
pub type Status = Arc<Mutex<(String, String)>>;

// ============================================================
// Small helpers
// ============================================================

/// Text for a menu item. Windows menus treat a single "&" as a keyboard shortcut marker and hide it,
/// so "Simon & Garfunkel" would show without it. "&&" shows as one "&".
fn menu_text(s: &str) -> String {
    s.replace('&', "&&")
}

/// Shortens text to 'max' characters, adding "..." if it was cut
fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        format!("{}...", s.chars().take(max - 1).collect::<String>())
    }
}

/// "time-above" -> "Time Above", for showing theme names in the menu
fn display_name(name: &str) -> String {
    name.replace(|c| c == '-' || c == '_', " ")
        .split_whitespace()
        .map(|word| {
            let mut chars = word.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Builds the overlay address for a theme, using the port from config.toml
pub(crate) fn overlay_url(host: &str, theme: &str) -> String {
    let port = config::get().port;
    if theme == "default" {
        format!("http://{host}:{port}/overlay.html")
    } else {
        format!("http://{host}:{port}/overlay.html?theme={theme}")
    }
}

/// Can other devices connect with this bind_address?
fn others_can_connect(bind: &str) -> bool {
    let bind = bind.trim();
    bind != "localhost" && !bind.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

/// The host part of the address other devices use, given bind_address and this PC's network address
fn host_for_others(bind: &str, lan: Option<Ipv4Addr>) -> Option<String> {
    let bind = bind.trim();
    if !others_can_connect(bind) {
        return None;
    }
    match bind {
        "0.0.0.0" => lan.map(|ip| ip.to_string()), // every network: use this PC's address
        "::" => None,                              // IPv6 only: there's no simple address to give
        other if other.contains(':') => Some(format!("[{other}]")), // an IPv6 address needs [ ] in a URL
        other => Some(other.to_string()), // a specific address was set: use it
    }
}

/// The address other devices use to reach the overlay, or None if only this PC can connect
/// (or this PC isn't on a network right now)
pub(crate) fn network_host() -> Option<String> {
    host_for_others(&config::get().bind_address, crate::network::lan_address())
}

/// Set by the settings page's Restart button (POST /restart). The message loop checks it every 2 seconds.
pub static RESTART_REQUESTED: AtomicBool = AtomicBool::new(false);

// The tray icon. It lives on the tray's thread, and only that thread can remove it
thread_local! {
    static TRAY: RefCell<Option<TrayIcon>> = const { RefCell::new(None) };
}

// Another thread hit an error it can't continue from. The message loop checks this every 2 seconds
static EXIT_REQUESTED: AtomicBool = AtomicBool::new(false);

/// Removes the tray icon (on the tray's own thread)
fn remove_icon() -> bool {
    let icon = TRAY.try_with(|tray| tray.try_borrow_mut().ok().and_then(|mut t| t.take()));
    matches!(icon, Ok(Some(_))) // dropping it here removes it from the tray
}

/// Closes the app after an error, without leaving its icon behind in the tray
/// Call it after telling the user what happened
pub fn exit_with_error() -> ! {
    if !remove_icon() {
        // Not the tray's thread: ask it to close the app. If it doesn't, close anyway
        EXIT_REQUESTED.store(true, Ordering::Relaxed);
        std::thread::sleep(Duration::from_secs(5));
    }
    std::process::exit(1)
}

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
fn restart_app() {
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

// Adds one item per theme to a submenu
fn fill_submenu(
    sub: &Submenu,
    names: &[String],
    action: fn(&str) -> Action,
    actions: &mut HashMap<MenuId, Action>,
    items: &mut Vec<MenuItem>,
) {
    if names.is_empty() {
        let none = MenuItem::new("(none)", false, None); // greyed out)
        sub.append(&none).unwrap();
        items.push(none);
    }
    for name in names {
        let item = MenuItem::new(display_name(&name), true, None);
        sub.append(&item).unwrap();
        actions.insert(item.id().clone(), action(name));
        items.push(item);
    }
}

// Fills (or refills) the two favorites submenus from the favorites list
// The list is picked in the gallery; only themese that are installed are shown.
fn rebuild_favorites(
    open_menu: &Submenu,
    copy_menu: &Submenu,
    net_menu: Option<&Submenu>, // only when other devices can connect
    actions: &Arc<Mutex<HashMap<MenuId, Action>>>,
    items: &mut Vec<MenuItem>,
) {
    let installed = themes::installed();
    let names: Vec<String> = favorites::get()
        .into_iter()
        .filter(|n| installed.contains(n))
        .collect();

    let mut map = actions.lock().unwrap();
    // forget the old items
    for item in items.iter() {
        map.remove(item.id());
    }
    items.clear();
    while open_menu.remove_at(0).is_some() {}
    while copy_menu.remove_at(0).is_some() {}

    if let Some(net) = net_menu {
        while net.remove_at(0).is_some() {}
    }

    fill_submenu(
        open_menu,
        &names,
        |n| Action::Open(overlay_url("localhost", n)),
        &mut map,
        items,
    );
    fill_submenu(
        copy_menu,
        &names,
        |n| Action::Copy(overlay_url("localhost", n)),
        &mut map,
        items,
    );
    if let Some(net) = net_menu {
        fill_submenu(
            net,
            &names,
            |n| Action::CopyNetwork(n.to_string()),
            &mut map,
            items,
        );
    }
}

/// Makes the tray menu follow Windows' dark mode setting.
/// Uses unoffical uxtheme.dll functions, so it could stop working in a future Windows update.
fn enable_dark_menus() {
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    use windows::core::{PCSTR, w};

    unsafe {
        if let Ok(lib) = LoadLibraryW(w!("uxtheme.dll")) {
            // Unoffical ordinals: 135 = SetPreferredAppMOde, 136 = FlushMenuThemes
            if let Some(f) = GetProcAddress(lib, PCSTR(135 as *const u8)) {
                let set_mode: extern "system" fn(i32) -> i32 = std::mem::transmute(f);
                set_mode(1); // 1 = follow system setting, 2 = always dark
            }
            if let Some(f) = GetProcAddress(lib, PCSTR(136 as *const u8)) {
                let flush: extern "system" fn() = std::mem::transmute(f);
                flush();
            }
        }
    }
}

/// Starts a backgound thread that reads the current song every 3 seconds
pub fn start_status_thread() -> Status {
    // Background thread that keeps the status text up to date
    let shared = std::sync::Arc::new(std::sync::Mutex::new((
        "Starting...".to_string(),
        "Now Playing Server:".to_string(),
    )));
    let writer = shared.clone();
    std::thread::spawn(move || {
        loop {
            let info = media::read_track();
            let text = match (&info.title, &info.artist) {
                (Some(t), a) => {
                    let state = if info.playing == Some(true) {
                        "Playing"
                    } else {
                        "Paused"
                    };
                    // "Title - Artist", or just the title when there's no artist
                    let song = match a {
                        Some(a) => format!("{t} - {a}"),
                        None => t.clone(),
                    };
                    (
                        truncate(&format!("{state}: {song}"), 60),
                        truncate(&format!("Now Playing Server\n{song}"), 120),
                    )
                }
                _ => {
                    let running = media::split_list(&config::get().process_name)
                        .iter()
                        .any(|name| audio::find_pid(name).is_some());
                    let msg = if running {
                        "No Song Detected"
                    } else {
                        "Application Not Running"
                    };
                    (msg.to_string(), format!("Now Playing Server\n{msg}"))
                }
            };
            *writer.lock().unwrap() = text;
            std::thread::sleep(Duration::from_secs(3));
        }
    });
    shared
}

/// Builds the tray icon and menu, then runs the Windows message loop forever.
pub fn run(shared: Status) {
    // Enable dark menus
    enable_dark_menus();

    // the tray icon and its menu live on the main thread
    let menu = Menu::new();
    let status_item = MenuItem::new("Starting...", false, None); // false = greyed out

    // shared with the click handler, because the favorites can change while the app runs
    let actions: Arc<Mutex<HashMap<MenuId, Action>>> = Arc::new(Mutex::new(HashMap::new()));

    // the two favorites submenus: filled from the favorites list (picked in the gallery)
    let open_menu = Submenu::new("Open in Browser", true);
    let copy_menu = Submenu::new("Copy URL", true);
    // Copy Network URL: shown whenever other devices are allowed to connect, even if the network
    // isn't up yet (Start with Windows can be quicker than Wi-Fi). The address is looked up on click
    let net_menu = others_can_connect(&config::get().bind_address)
        .then(|| Submenu::new("Copy Network URL", true));
    let mut fav_items: Vec<MenuItem> = Vec::new();
    let mut seen_version = favorites::version();
    rebuild_favorites(
        &open_menu,
        &copy_menu,
        net_menu.as_ref(),
        &actions,
        &mut fav_items,
    );

    // Opens the theme gallery page in the browser
    let gallery_url = format!("http://localhost:{}/gallery.html", config::get().port);
    let gallery = MenuItem::new("Theme Gallery", true, None);
    actions
        .lock()
        .unwrap()
        .insert(gallery.id().clone(), Action::Open(gallery_url.clone()));

    // Opens the settings page in the browser
    let settings = MenuItem::new("Settings", true, None);
    actions.lock().unwrap().insert(
        settings.id().clone(),
        Action::Open(format!(
            "http://localhost:{}/settings.html",
            config::get().port
        )),
    );

    // Start with Windows: a checkmark that follows the registry
    let startup_item = CheckMenuItem::new(
        "Start with Windows",
        true,
        crate::startup::status().enabled,
        None,
    );
    actions
        .lock()
        .unwrap()
        .insert(startup_item.id().clone(), Action::ToggleStartup);

    let restart = MenuItem::new("Restart", true, None);
    actions
        .lock()
        .unwrap()
        .insert(restart.id().clone(), Action::Restart);

    let quit = MenuItem::new("Quit", true, None);
    actions
        .lock()
        .unwrap()
        .insert(quit.id().clone(), Action::Quit);

    // the app's version (from Cargo.toml at build time); clicking it opens the releases page
    let version = MenuItem::new(format!("Version {}", env!("CARGO_PKG_VERSION")), true, None);
    actions.lock().unwrap().insert(
        version.id().clone(),
        Action::Open(format!("{}/releases", env!("CARGO_PKG_REPOSITORY"))),
    );

    // Opens nowplaying.log (the app runs from its own folder, so the log is there)
    let log_path = std::env::current_dir()
        .unwrap_or_default()
        .join("nowplaying.log");
    let open_log = MenuItem::new("Open Log", true, None);
    actions.lock().unwrap().insert(
        open_log.id().clone(),
        Action::Open(log_path.to_string_lossy().into_owned()),
    );

    menu.append(&status_item).unwrap();
    menu.append(&PredefinedMenuItem::separator()).unwrap();
    menu.append(&gallery).unwrap();
    menu.append(&settings).unwrap();
    menu.append(&open_menu).unwrap();
    menu.append(&copy_menu).unwrap();
    if let Some(net) = &net_menu {
        menu.append(net).unwrap();
    }
    menu.append(&PredefinedMenuItem::separator()).unwrap();
    menu.append(&startup_item).unwrap();
    menu.append(&open_log).unwrap();
    menu.append(&version).unwrap();
    menu.append(&restart).unwrap();
    menu.append(&quit).unwrap();

    let handler_actions = actions.clone();
    MenuEvent::set_event_handler(Some(Arc::new(move |event: MenuEvent| {
        let action = handler_actions.lock().unwrap().get(&event.id).cloned();
        match action {
            Some(Action::Open(url)) => {
                let _ = open::that(url);
            }
            Some(Action::Copy(url)) => {
                if let Ok(mut clipboard) = arboard::Clipboard::new() {
                    let _ = clipboard.set_text(url.clone());
                }
            }
            // look up the address now, in case it changed since the app started
            Some(Action::CopyNetwork(theme)) => match network_host() {
                Some(host) => {
                    if let Ok(mut clipboard) = arboard::Clipboard::new() {
                        let _ = clipboard.set_text(overlay_url(&host, &theme));
                    }
                }
                None => crate::show_message(
                    "Couldn't find this PC's network address, so nothing was copied.\n\n\
                    Check that this PC is connected to your network, then try again.",
                    true,
                ),
            },
            Some(Action::ToggleStartup) => {
                let on = !crate::startup::status().enabled;
                if let Err(e) = crate::startup::set(on) {
                    crate::show_message(&e, true);
                }
            }
            Some(Action::Restart) => match crate::settings::restart_problem() {
                Some(problem) => {
                    crate::show_message(&format!("Now Playing didn't restart.\n\n{problem}"), true)
                }
                None => restart_app(),
            },
            Some(Action::Quit) => unsafe { PostQuitMessage(0) },
            None => {}
        }
    })));

    // Left-click on the icon opens the Theme Gallery (right-click shows the menu)
    // A double-click arrives as two clicks, so ignore one within a second of the last.
    let last_open: Mutex<Option<Instant>> = Mutex::new(None);
    TrayIconEvent::set_event_handler(Some(move |event: TrayIconEvent| {
        if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } = event
        {
            let mut last = last_open.lock().unwrap();
            if last.is_some_and(|t| t.elapsed() < Duration::from_secs(1)) {
                return;
            }
            *last = Some(Instant::now());
            let _ = open::that(&gallery_url);
        }
    }));

    let icon = Icon::from_path("icon.ico", Some((32, 32))).unwrap();
    let tray = TrayIconBuilder::new()
        .with_menu(Box::new(menu))
        .with_menu_on_left_click(false) // Disable left-click menu
        .with_tooltip("Now Playing Server")
        .with_icon(icon)
        .build()
        .unwrap();
    TRAY.with(|t| *t.borrow_mut() = Some(tray));

    // the Windows message loop: keeps the tray icon alive and responsive
    unsafe {
        SetTimer(None, 1, 2000, None); // a WIM_TIMER message every 2 seconds
        let mut last = (String::new(), String::new());
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            if msg.message == WM_TIMER {
                // The server hit an error and asked to close (see exit_with_error)
                if EXIT_REQUESTED.load(Ordering::Relaxed) {
                    PostQuitMessage(0);
                }
                // The settings page asked for a Restart
                if RESTART_REQUESTED.swap(false, Ordering::Relaxed) {
                    restart_app();
                }

                // Keep the checkmark right, including after a change on the settings page
                startup_item.set_checked(crate::startup::status().enabled);

                // the favorites changed in the gallery: refill the two submenus
                let version = favorites::version();
                if version != seen_version {
                    seen_version = version;
                    rebuild_favorites(
                        &open_menu,
                        &copy_menu,
                        net_menu.as_ref(),
                        &actions,
                        &mut fav_items,
                    );
                }

                let current = shared.lock().unwrap().clone();
                if current != last {
                    status_item.set_text(menu_text(&current.0));
                    TRAY.with(|t| {
                        if let Some(tray) = t.borrow().as_ref() {
                            let _ = tray.set_tooltip(Some(&current.1));
                        }
                    });
                    last = current;
                }
            }
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        // The loop ended (Quit, Restart, or an error): remove the tray icon before the app closes
        remove_icon();
        if EXIT_REQUESTED.load(Ordering::Relaxed) {
            std::process::exit(1);
        }
        crate::log("quit");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // 0.3.2: "Simon & Garfunkel" showed in the tray as "Simon  Garfunkel"
    #[test]
    fn ampersands_show_in_the_menu() {
        assert_eq!(
            menu_text("Playing: Mrs. Robinson - Simon & Garfunkel"),
            "Playing: Mrs. Robinson - Simon && Garfunkel"
        );
        assert_eq!(menu_text("R&B && Soul"), "R&&B &&&& Soul");
        assert_eq!(menu_text("No Song Detected"), "No Song Detected");
    }

    #[test]
    fn long_text_is_shortened_with_dots() {
        assert_eq!(truncate("short", 60), "short");
        let long = "x".repeat(100);
        let cut = truncate(&long, 60);
        assert!(cut.ends_with("...") && cut.chars().count() <= 63, "{cut}");
    }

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

    // 0.3.3: Copy Network URL was missing if the network wasn't up when the app started
    #[test]
    fn copy_network_url_depends_on_the_setting_not_the_network() {
        for bind in ["127.0.0.1", " 127.0.0.1 ", "localhost", "::1"] {
            assert!(!others_can_connect(bind), "{bind:?}");
        }
        for bind in ["0.0.0.0", "192.168.1.20", "::"] {
            assert!(others_can_connect(bind), "{bind:?}");
        }
    }

    #[test]
    fn the_network_url_uses_the_right_host() {
        let lan = Some("192.168.1.20".parse().unwrap());
        let host = |bind, lan| host_for_others(bind, lan);
        assert_eq!(host("0.0.0.0", lan).as_deref(), Some("192.168.1.20"));
        assert_eq!(host("0.0.0.0", None), None);
        assert_eq!(host("127.0.0.1", lan), None);
        assert_eq!(host("10.0.0.5", lan).as_deref(), Some("10.0.0.5"));
        assert_eq!(host("fd00::5", lan).as_deref(), Some("[fd00::5]"));
        assert_eq!(host("::", lan), None); // 0.3.3 gave the broken "http://:::5000/..."
    }
}
