use crate::network::{has_network_url, network_host, overlay_url};
use crate::restart::{RESTART_REQUESTED, restart_app};
use crate::window::Leaving;
use crate::{audio, config, favorites, media, themes};
use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::menu::{CheckMenuItem, Menu, MenuId, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, RunEvent, Wry};

// ============================================================
// Constants and types
// ============================================================

// What a tray menu item does when clicked
#[derive(Clone)]
enum Action {
    Show(&'static str), // a page, in the app's window
    Open(String),       // an address, in the browser
    Copy(String),
    CopyNetwork(String), // a theme name: the URL is built with the current network address when clicked
    ToggleStartup,
    Restart,
    Quit,
}

/// What each menu item does, by its id. Shared with the click handler, because the favorites can change while the app runs
type Actions = Arc<Mutex<HashMap<MenuId, Action>>>;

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

/// "time-above" -> "Time Above", for showing theme names in the menu. EQ and CP2077 are short for
/// something, so they get only capitals (the gallery does the same, see themeLabel in gallery.js)
fn display_name(name: &str) -> String {
    name.replace(['-', '_'], " ")
        .split_whitespace()
        .map(|word| {
            let capitals = word.to_uppercase();
            let digits = capitals.strip_prefix("CP").unwrap_or_default();
            if capitals == "EQ" || digits.parse::<u32>().is_ok() {
                return capitals;
            }
            let mut chars = word.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// The running app, once it has started. Any thread can use it
static APP: OnceLock<AppHandle> = OnceLock::new();

/// The page the app's window shows, if it's open
pub fn page_shown() -> Option<&'static str> {
    crate::window::page(APP.get()?)
}

/// Closes the app, and takes its icon out of the tray
pub fn quit() {
    if let Some(app) = APP.get() {
        crate::window::save_place(app);
        crate::log("Now Playing is closing.");
        app.exit(0);
    }
}

/// Closes the app after an error, without leaving its icon behind in the tray
/// Call it after telling the user what happened
pub fn exit_with_error() -> ! {
    if let Some(app) = APP.get() {
        if std::thread::current().name() == Some("main") {
            app.cleanup_before_exit(); // removes the icon
        } else {
            // ask the main thread to close the app. If it doesn't, close anyway
            app.exit(1);
            std::thread::sleep(Duration::from_secs(5));
        }
    }
    std::process::exit(1)
}

// Adds one item per theme to a submenu
fn fill_submenu(
    app: &AppHandle,
    sub: &Submenu<Wry>,
    names: &[String],
    action: fn(&str) -> Action,
    actions: &mut HashMap<MenuId, Action>,
    items: &mut Vec<MenuItem<Wry>>,
) -> tauri::Result<()> {
    if names.is_empty() {
        let none = MenuItem::new(app, "(none)", false, None::<&str>)?; // greyed out
        sub.append(&none)?;
        items.push(none);
    }
    for name in names {
        let item = MenuItem::new(app, display_name(name), true, None::<&str>)?;
        sub.append(&item)?;
        actions.insert(item.id().clone(), action(name));
        items.push(item);
    }
    Ok(())
}

/// The submenus with the favorite themes. The network one is only there when other devices can connect
struct Favorites {
    open: Submenu<Wry>,
    copy: Submenu<Wry>,
    network: Option<Submenu<Wry>>,
    items: Vec<MenuItem<Wry>>,
}

impl Favorites {
    /// Fills (or refills) the submenus from the favorites list
    /// The list is picked in the gallery; only themes that are installed are shown.
    fn fill(&mut self, app: &AppHandle, actions: &Actions) -> tauri::Result<()> {
        let installed = themes::installed();
        let names: Vec<String> = favorites::get()
            .into_iter()
            .filter(|n| installed.contains(n))
            .collect();

        // forget the old items
        {
            let mut map = actions.lock().unwrap();
            for item in self.items.drain(..) {
                map.remove(item.id());
            }
        }
        for sub in [Some(&self.open), Some(&self.copy), self.network.as_ref()]
            .into_iter()
            .flatten()
        {
            while sub.remove_at(0)?.is_some() {}
        }

        // collected first: the menu's own thread may be waiting for the list of actions
        let mut added = HashMap::new();
        let mut fill =
            |sub, action| fill_submenu(app, sub, &names, action, &mut added, &mut self.items);
        fill(&self.open, |n| Action::Open(overlay_url("localhost", n)))?;
        fill(&self.copy, |n| Action::Copy(overlay_url("localhost", n)))?;
        if let Some(network) = &self.network {
            fill(network, |n| Action::CopyNetwork(n.to_string()))?;
        }
        actions.lock().unwrap().extend(added);
        Ok(())
    }
}

/// Makes the tray menu follow Windows' dark mode setting.
/// Uses unofficial uxtheme.dll functions, so it could stop working in a future Windows update.
fn enable_dark_menus() {
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    use windows::core::{PCSTR, w};

    unsafe {
        if let Ok(lib) = LoadLibraryW(w!("uxtheme.dll")) {
            // Unofficial ordinals: 135 = SetPreferredAppMode, 136 = FlushMenuThemes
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

/// Starts a background thread that reads the current song every 3 seconds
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

/// A menu item that does this when it's clicked
fn action_item(
    app: &AppHandle,
    text: &str,
    action: Action,
    actions: &Actions,
) -> tauri::Result<MenuItem<Wry>> {
    let item = MenuItem::new(app, text, true, None::<&str>)?;
    actions.lock().unwrap().insert(item.id().clone(), action);
    Ok(item)
}

fn copy_text(text: String) {
    if let Ok(mut clipboard) = arboard::Clipboard::new() {
        let _ = clipboard.set_text(text);
    }
}

/// Keeps the open window out of OBS and screenshots, or lets it show again
pub fn hide_window_from_stream(hide: bool) {
    if let Some(app) = APP.get() {
        crate::window::hide_from_stream(app, hide);
    }
}

/// Restarts or closes the app, after the Editor asked about unsaved changes
fn leave(leaving: Leaving) {
    if let Some(app) = APP.get() {
        crate::window::leave(app, leaving);
    }
}

/// Does what a clicked menu item is for
fn run_action(action: Action) {
    match action {
        Action::Show(page) => {
            if let Some(app) = APP.get() {
                crate::window::show(app, page);
            }
        }
        Action::Open(url) => {
            let _ = open::that(url);
        }
        Action::Copy(url) => copy_text(url),
        // look up the address now, in case it changed since the app started
        Action::CopyNetwork(theme) => match network_host() {
            Some(host) => copy_text(overlay_url(&host, &theme)),
            None => crate::show_message(
                "Couldn't find this PC's network address, so nothing was copied.\n\n\
                Check that this PC is connected to your network, then try again.",
                true,
            ),
        },
        Action::ToggleStartup => {
            let on = !crate::startup::status().enabled;
            if let Err(e) = crate::startup::set(on) {
                crate::show_message(&e, true);
            }
        }
        Action::Restart => match crate::settings::restart_problem() {
            Some(problem) => {
                crate::show_message(&format!("Now Playing didn't restart.\n\n{problem}"), true)
            }
            None => leave(Leaving::Restart),
        },
        Action::Quit => leave(Leaving::Quit),
    }
}

/// Left-click on the icon opens the Theme Gallery (right-click shows the menu)
/// A double-click arrives as two clicks, so ignore one within a second of the last.
fn open_on_left_click(event: TrayIconEvent, last_open: &Mutex<Option<Instant>>) {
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
        run_action(Action::Show("gallery"));
    }
}

/// Builds the tray icon and its menu
fn build_tray(app: &AppHandle, shared: Status) -> tauri::Result<()> {
    let status_item = MenuItem::new(app, "Starting...", false, None::<&str>)?; // false = greyed out
    let actions = Actions::default();

    // the favorites submenus: filled from the favorites list (picked in the gallery)
    // Copy Network URL: shown whenever other devices are allowed to connect, even if the network
    // isn't up yet (Start with Windows can be quicker than Wi-Fi). The address is looked up on click
    let network = has_network_url(&config::get().bind_address)
        .then(|| Submenu::new(app, "Copy Network URL", true))
        .transpose()?;
    let mut favorites_menu = Favorites {
        open: Submenu::new(app, "Open in Browser", true)?,
        copy: Submenu::new(app, "Copy URL", true)?,
        network,
        items: Vec::new(),
    };
    let seen_version = favorites::version();
    favorites_menu.fill(app, &actions)?;

    let item = |text: &str, action| action_item(app, text, action, &actions);
    let gallery = item("Theme Gallery", Action::Show("gallery"))?;
    let settings = item("Settings", Action::Show("settings"))?;

    // Start with Windows: a checkmark that follows the registry
    let on = crate::startup::status().enabled;
    let startup_item = CheckMenuItem::new(app, "Start with Windows", true, on, None::<&str>)?;
    actions
        .lock()
        .unwrap()
        .insert(startup_item.id().clone(), Action::ToggleStartup);

    // Opens nowplaying.log (the app runs from its own folder, so the log is there)
    let log_path = std::env::current_dir()
        .unwrap_or_default()
        .join("nowplaying.log");
    let open_log = item(
        "Open Log",
        Action::Open(log_path.to_string_lossy().into_owned()),
    )?;
    // the app's version (from Cargo.toml at build time); clicking it opens the releases page
    let version = item(
        &format!("Version {}", env!("CARGO_PKG_VERSION")),
        Action::Open(format!("{}/releases", env!("CARGO_PKG_REPOSITORY"))),
    )?;
    let restart = item("Restart", Action::Restart)?;
    let quit = item("Quit", Action::Quit)?;

    let menu = Menu::new(app)?;
    menu.append(&status_item)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append_items(&[&gallery, &settings])?;
    menu.append_items(&[&favorites_menu.open, &favorites_menu.copy])?;
    if let Some(network) = &favorites_menu.network {
        menu.append(network)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append_items(&[&startup_item, &open_log, &version, &restart, &quit])?;

    let clicked = actions.clone();
    let last_open = Mutex::new(None);
    let mut tray = TrayIconBuilder::with_id("tray")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("Now Playing Server")
        .on_menu_event(move |_, event| {
            let action = clicked.lock().unwrap().get(event.id()).cloned();
            if let Some(action) = action {
                run_action(action);
            }
        })
        .on_tray_icon_event(move |_, event| open_on_left_click(event, &last_open));
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone()); // the app's own icon, see build.rs
    }
    let tray = tray.build(app)?;

    let app = app.clone();
    std::thread::spawn(move || {
        let mut seen_version = seen_version;
        let mut last = (String::new(), String::new());
        loop {
            std::thread::sleep(Duration::from_secs(2));
            // The settings page asked for a Restart
            if RESTART_REQUESTED.swap(false, Ordering::Relaxed) {
                restart_app();
            }

            // now and then too, so it's also saved if the PC shuts down with the window open
            crate::window::save_place(&app);

            // Keep the checkmark right, including after a change on the settings page
            let _ = startup_item.set_checked(crate::startup::status().enabled);

            // the favorites changed in the gallery: refill the submenus
            let version = favorites::version();
            if version != seen_version {
                seen_version = version;
                let _ = favorites_menu.fill(&app, &actions);
            }

            let current = shared.lock().unwrap().clone();
            if current != last {
                let _ = status_item.set_text(menu_text(&current.0));
                let _ = tray.set_tooltip(Some(&current.1));
                last = current;
            }
        }
    });
    Ok(())
}

/// What Tauri needs to know about the app: tauri.conf.json, and the icon from build.rs
fn context() -> tauri::Context {
    tauri::generate_context!()
}

/// Starts the app with its tray icon. Never returns
pub fn run(shared: Status) {
    // Enable dark menus
    enable_dark_menus();

    tauri::Builder::default()
        .setup(move |app| {
            let _ = APP.set(app.handle().clone());
            build_tray(app.handle(), shared)?;
            if let Some(page) = crate::window::asked_for(std::env::args()) {
                crate::window::show(app.handle(), page);
            }
            Ok(())
        })
        .build(context())
        .expect("the app couldn't start")
        .run(|_, event| {
            // without a code, it's only the last window closing: the app stays in the tray
            if let RunEvent::ExitRequested {
                code: None, api, ..
            } = event
            {
                api.prevent_exit();
            }
        });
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

    // without it, the tray would show an empty space
    #[test]
    fn the_app_has_its_icon_inside() {
        assert!(context().default_window_icon().is_some());
    }

    // up to 0.6.7 these were "Vinyl Eq Bars" and "Cp2077 Radio"
    #[test]
    fn theme_names_read_well_in_the_menu() {
        for (name, shown) in [
            ("time-above", "Time Above"),
            ("vinyl-eq-bars", "Vinyl EQ Bars"),
            ("cp2077-radio", "CP2077 Radio"),
            ("Equal_cp-cpu", "Equal Cp Cpu"),
        ] {
            assert_eq!(display_name(name), shown);
        }
    }

    #[test]
    fn long_text_is_shortened_with_dots() {
        assert_eq!(truncate("short", 60), "short");
        let long = "x".repeat(100);
        let cut = truncate(&long, 60);
        assert!(cut.ends_with("...") && cut.chars().count() <= 63, "{cut}");
    }
}
