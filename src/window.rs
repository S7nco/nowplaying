// The app's own window. It shows the same pages as the browser, from the app's server

use crate::config;
use std::net::TcpStream;
use std::time::Duration;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LABEL: &str = "main";
const PAGES: [&str; 3] = ["gallery", "editor", "settings"];

/// Shows a page, such as "settings", in the app's window. Opens the window if it isn't open yet
pub fn show(app: &AppHandle, page: &str) {
    let address = format!("http://localhost:{}/{page}.html", config::get().port);
    let Ok(url) = Url::parse(&address) else {
        return;
    };
    let app = app.clone();
    // on Windows, a window made while handling a click on the menu would freeze the app
    std::thread::spawn(move || {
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
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
        .title("Now Playing")
        .inner_size(1200.0, 800.0)
        .min_inner_size(480.0, 400.0)
        // shown once the page is there, so it doesn't flash white
        .visible(false)
        .on_page_load(|window, load| {
            if load.event() == PageLoadEvent::Finished && !window.is_visible().unwrap_or(true) {
                let _ = window.show();
                let _ = window.set_focus();
            }
        })
        // the window is for the app's own pages. Everything else opens in the browser
        .on_navigation(move |to| {
            let ours = to.origin() == home;
            if !ours {
                in_browser(to);
            }
            ours
        })
        .on_new_window(|to, _| {
            in_browser(&to);
            NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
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
}
