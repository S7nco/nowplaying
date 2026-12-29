// The app's own window. It shows the same pages as the browser, from the app's server

use crate::config;
use std::net::TcpStream;
use std::sync::Mutex;
use std::time::Duration;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

const LABEL: &str = "main";
const PAGES: [&str; 3] = ["gallery", "editor", "settings"];

/// Held while the window opens, so another click waits for it instead of opening a second one
static OPENING: Mutex<()> = Mutex::new(());

/// Shows a page, such as "settings", in the app's window. Opens the window if it isn't open yet
pub fn show(app: &AppHandle, page: &str) {
    let address = format!("http://localhost:{}/{page}.html", config::get().port);
    let Ok(url) = Url::parse(&address) else {
        return;
    };
    let app = app.clone();
    // on Windows, a window made while handling a click on the menu would freeze the app
    std::thread::spawn(move || {
        let _wait = OPENING.lock().unwrap();
        let shown = match app.get_webview_window(LABEL) {
            Some(window) => bring_back(&window, url),
            None => open(&app, url),
        };
        if let Err(why) = shown {
            crate::log(&format!("the window didn't open: {why}"));
            let _ = open::that(address); // the browser still works
        }
    });
}

/// The page the window shows, if it's open
pub fn page(app: &AppHandle) -> Option<&'static str> {
    page_of(&app.get_webview_window(LABEL)?.url().ok()?)
}

/// Remembers where the window is, if it's open
pub fn save_place(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        crate::place::save(&window);
    }
}

/// Keeps the window out of OBS, screenshots and screen sharing, or lets it show again
pub fn hide_from_stream(app: &AppHandle, hide: bool) {
    if let Some(window) = app.get_webview_window(LABEL)
        && let Err(e) = window.set_content_protected(hide)
    {
        crate::log(&format!(
            "couldn't change whether the window shows on stream: {e}"
        ));
    }
}

/// What to do once the Editor's page can be left
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Leaving {
    CloseWindow,
    Restart,
    Quit,
}

impl Leaving {
    /// The address the page is sent to. It doesn't exist: on_navigation stops it and does this instead
    fn path(self) -> &'static str {
        match self {
            Leaving::CloseWindow => "/leave/close",
            Leaving::Restart => "/leave/restart",
            Leaving::Quit => "/leave/quit",
        }
    }

    fn from_path(path: &str) -> Option<Leaving> {
        [Leaving::CloseWindow, Leaving::Restart, Leaving::Quit]
            .into_iter()
            .find(|leaving| leaving.path() == path)
    }

    fn go(self, app: &AppHandle) {
        match self {
            Leaving::CloseWindow => {
                if let Some(window) = app.get_webview_window(LABEL) {
                    crate::place::save(&window);
                    let _ = window.destroy();
                }
            }
            Leaving::Restart => crate::restart::restart_app(),
            Leaving::Quit => crate::tray::quit(),
        }
    }
}

/// Closes the window, or the app. If the window shows the Editor, its page is left first, so it can
/// ask about unsaved changes. Staying there cancels it
pub fn leave(app: &AppHandle, leaving: Leaving) {
    let app = app.clone();
    std::thread::spawn(move || {
        if page(&app) == Some("editor")
            && let Some(window) = app.get_webview_window(LABEL)
        {
            let _ = window.unminimize(); // or the question would be out of sight
            let _ = window.set_focus();
            let asked = window.url().and_then(|mut url| {
                url.set_path(leaving.path());
                window.navigate(url)
            });
            if asked.is_ok() {
                return;
            }
        }
        leaving.go(&app);
    });
}

/// The page in an address: "settings" for http://localhost:5000/settings.html
fn page_of(url: &Url) -> Option<&'static str> {
    let name = url.path().strip_prefix('/')?.strip_suffix(".html")?;
    PAGES.into_iter().find(|page| *page == name)
}

/// After a Restart, the page to open again: the old copy passes it on, like "--show=settings"
pub fn asked_for(mut args: impl Iterator<Item = String>) -> Option<&'static str> {
    let name = args.find_map(|arg| arg.strip_prefix("--show=").map(str::to_string))?;
    PAGES.into_iter().find(|page| *page == name)
}

fn bring_back(window: &WebviewWindow, url: Url) -> tauri::Result<()> {
    if page_of(&window.url()?) != page_of(&url) {
        window.navigate(url)?;
    }
    window.unminimize()?;
    window.set_focus()
}

fn open(app: &AppHandle, url: Url) -> tauri::Result<()> {
    // right after a start, the server may need a moment
    for _ in 0..50 {
        if TcpStream::connect(("127.0.0.1", config::get().port)).is_ok() {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let home = url.origin();
    let ours = home.clone();
    let handle = app.clone();
    let for_buttons = app.clone();
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
        .title("Now Playing")
        .inner_size(1200.0, 800.0)
        .min_inner_size(480.0, 400.0)
        .decorations(false)
        .content_protected(config::get().hide_from_stream)
        // shown once the page is there, so it doesn't flash white
        .visible(false)
        .on_page_load(|window, load| {
            if load.event() == PageLoadEvent::Finished && !window.is_visible().unwrap_or(true) {
                crate::place::restore(&window);
                let _ = window.show();
                let _ = window.set_focus();
            }
        })
        // the window is for the app's own pages. Everything else opens in the browser
        .on_navigation(move |to| {
            let ours = to.origin() == home;
            if !ours {
                in_browser(to);
            } else if let Some(leaving) = Leaving::from_path(to.path()) {
                let app = handle.clone();
                std::thread::spawn(move || leaving.go(&app));
                return false;
            }
            ours
        })
        .on_new_window(move |to, _| {
            if to.origin() == ours && to.path().starts_with("/window/") {
                press(&for_buttons, to.path());
            } else {
                in_browser(&to);
            }
            NewWindowResponse::Deny
        })
        .build()?;
    let app = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            leave(&app, Leaving::CloseWindow);
        }
    });
    Ok(())
}

/// The minimize and maximize buttons in the page's top bar. Close leaves the page instead, see Leaving
fn press(app: &AppHandle, button: &str) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let _ = match button {
        "/window/minimize" => window.minimize(),
        "/window/maximize" => {
            if window.is_maximized().unwrap_or(false) {
                window.unmaximize()
            } else {
                window.maximize()
            }
        }
        _ => Ok(()),
    };
}

/// Opens a link in the browser. Only web pages: Windows would also start programs this way
fn in_browser(to: &Url) {
    if matches!(to.scheme(), "http" | "https") {
        let _ = open::that(to.as_str());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_restart_opens_the_same_page_again() {
        let page = |address: &str| page_of(&Url::parse(address).unwrap());
        assert_eq!(
            page("http://localhost:5000/settings.html"),
            Some("settings")
        );
        assert_eq!(
            page("http://localhost:5000/editor.html#neon"),
            Some("editor")
        );
        assert_eq!(page("http://localhost:5000/overlay.html?theme=neon"), None);

        let asked = |args: &[&str]| asked_for(args.iter().map(|a| a.to_string()));
        assert_eq!(
            asked(&["nowplaying.exe", "--restarted", "--show=settings"]),
            Some("settings")
        );
        assert_eq!(asked(&["nowplaying.exe", "--restarted"]), None);
        assert_eq!(asked(&["nowplaying.exe", "--show=//other.site"]), None);
    }

    #[test]
    fn leaving_the_editor_ends_up_where_it_was_asked_to() {
        for leaving in [Leaving::CloseWindow, Leaving::Restart, Leaving::Quit] {
            assert_eq!(Leaving::from_path(leaving.path()), Some(leaving));
        }
        assert_eq!(Leaving::from_path("/gallery.html"), None);
    }
}
