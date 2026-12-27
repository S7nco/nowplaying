use crate::favorites::{add_favorite, get_favorites, put_favorites, remove_favorite};
use crate::live::{AppState, nowplaying, spectrum, start_broadcasters, wave, ws_handler};
use crate::media::detected_players;
use crate::restart::restart;
use crate::themes::get_themes;
use crate::{audio, config, log};
use axum::http::{HeaderValue, header};
use axum::{Router, routing::get};
use std::sync::{Arc, Mutex};
use tower_http::{services::ServeDir, set_header::SetResponseHeaderLayer};

// ============================================================
// Web server: routes and startup
// ============================================================

/// Starts the audio capture, then the HTTP server, and handles incoming requests
pub async fn run() {
    let bands: audio::Bands = Arc::new(Mutex::new(audio::Levels::silent()));
    audio::start(bands.clone());

    let state = AppState::new(bands);
    start_broadcasters(state.clone());

    let app = router(state);

    // if the port can't be bound, log the error and exit
    let port = config::get().port;
    let addr = format!("{}:{port}", config::get().bind_address);
    let listener = match tokio::net::TcpListener::bind(&addr).await {
        Ok(l) => l,
        Err(e) => {
            log(&format!("Could not start server on {addr}: {e}"));
            let bind = &config::get().bind_address;
            let why = match e.kind() {
                std::io::ErrorKind::AddrInUse => format!(
                    "Port {port} is already used by another program.\n\n\
                    Change port in config.toml to a free one (for example 5001), then start Now Playing again."
                ),
                std::io::ErrorKind::PermissionDenied => format!(
                    "Windows has reserved port {port} (this can happen with Hyper-V, WSL or Docker).\n\n\
                    Change port in config.toml (for example 5001), then start Now Playing again."
                ),
                std::io::ErrorKind::AddrNotAvailable => format!(
                    "bind_address \"{bind}\" isn't an address of this PC.\n\n\
                    In config.toml, use \"127.0.0.1\" (this PC only) or \"0.0.0.0\" (other devices too)."
                ),
                _ => format!(
                    "The overlay server couldn't start on {addr}:\n{e}\n\n\
                    Check port and bind_address in config.toml."
                ),
            };
            crate::show_message(&format!("Now Playing couldn't start.\n\n{why}"), true);
            crate::tray::exit_with_error();
        }
    };
    log(&format!(
        "Server running on http://localhost:{port} (listening on {addr})"
    ));
    // "localhost" means both 127.0.0.1 and ::1 on Windows, and browsers try ::1 first.
    // Listening only on 127.0.0.1 made every new connection wait ~2s for ::1 to fail. ::1 is this PC only.
    if config::get()
        .bind_address
        .trim()
        .parse::<std::net::Ipv4Addr>()
        .is_ok()
    {
        match tokio::net::TcpListener::bind(format!("[::1]:{port}")).await {
            Ok(listener6) => {
                let app6 = app
                    .clone()
                    .into_make_service_with_connect_info::<std::net::SocketAddr>();
                tokio::spawn(async move {
                    if let Err(e) = axum::serve(listener6, app6).await {
                        log(&format!("Server on [::1] stopped: {e}"));
                    }
                });
                log(&format!("Also listening on [::1]:{port}"));
            }
            // e.g. IPv6 turned off on this PC: everything still works through 127.0.0.1, just slower to connect
            Err(e) => log(&format!("Couldn't also listen on [::1]:{port}: {e}")),
        }
    }
    if let Err(e) = axum::serve(
        listener,
        app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .await
    {
        log(&format!("Server stopped: {e}"));
        crate::show_message(
            &format!(
                "Now Playing's overlay server stopped unexpectedly:\n{e}\n\n\
                Start Now Playing again. The details are in nowplaying.log."
            ),
            true,
        );
        crate::tray::exit_with_error();
    }
}

/// All the app's addresses, and the checks every request passes. Separate from run() so tests can use it
pub(crate) fn router(state: AppState) -> Router {
    Router::new()
        // the app's address on its own opens the gallery
        .route(
            "/",
            get(|| async { axum::response::Redirect::temporary("/gallery.html") }),
        )
        // the app's own addresses, each with the function that answers it.
        // Any address not listed here is looked up as a file in static (see fallback_service below)
        .route("/nowplaying", get(nowplaying))
        .route("/spectrum", get(spectrum))
        .route("/wave", get(wave))
        .route("/themes.json", get(get_themes))
        .route("/fonts.css", get(crate::fonts::get_fonts))
        .route("/ws", get(ws_handler))
        .route("/favorites", get(get_favorites).put(put_favorites))
        .route(
            "/favorites/{name}",
            axum::routing::put(add_favorite).delete(remove_favorite),
        )
        .route("/version", get(|| async { env!("CARGO_PKG_VERSION") }))
        .route(
            "/settings",
            get(crate::settings::get_settings).put(crate::settings::put_settings),
        )
        .route(
            "/themes/custom",
            axum::routing::put(crate::editor::save_theme),
        )
        .route("/players/detected", get(detected_players))
        .route("/restart", axum::routing::post(restart))
        .route(
            "/startup",
            get(crate::startup::get_startup).put(crate::startup::put_startup),
        )
        .route(
            "/themes/custom/{theme_name}/delete",
            axum::routing::post(crate::editor::delete_theme),
        )
        .route(
            "/themes/custom/{theme_name}/rename",
            axum::routing::post(crate::editor::rename_theme),
        )
        .route(
            "/themes/custom/{theme_name}/import",
            // room for a theme with its own pictures or fonts inside (editor.js has the same limit)
            axum::routing::post(crate::editor::import_theme)
                .layer(axum::extract::DefaultBodyLimit::max(5 * 1024 * 1024)),
        )
        .route("/backups", get(crate::editor::get_backups))
        .route(
            "/backups/{theme_name}/restore",
            axum::routing::post(crate::editor::restore_theme),
        )
        .route(
            "/drafts/{theme_name}",
            get(crate::drafts::get_draft).put(crate::drafts::put_draft),
        )
        .with_state(state)
        // Serve static files from the "static" directory.
        .fallback_service(ServeDir::new("static"))
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-cache"),
        ))
        // browsers must use the file type the server says, never guess it from the content
        .layer(SetResponseHeaderLayer::overriding(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        // every request passes the security checks first (see guard.rs)
        .layer(axum::middleware::from_fn(crate::guard::guard))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::extract::ConnectInfo;
    use axum::http::{Request, StatusCode};
    use tower::ServiceExt;

    // 0.5.0's first delete route (/themes/custom/{name}) also caught the theme files,
    // so every custom theme answered 405 and showed as the plain style
    #[test]
    fn theme_files_are_served_and_theme_actions_have_their_own_addresses() {
        let file = "static/themes/custom/zz-test-served.css";
        std::fs::write(file, ":root { --zz-test: 1; }").unwrap();
        let status = |path: &str| {
            let state = AppState::new(Arc::new(Mutex::new(audio::Levels::silent())));
            // as a browser on this PC would ask (the guard checks both)
            let request = Request::get(path)
                .header(header::HOST, "localhost:5000")
                .extension(ConnectInfo(std::net::SocketAddr::from((
                    [127, 0, 0, 1],
                    50000,
                ))))
                .body(Body::empty())
                .unwrap();
            tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap()
                .block_on(router(state).oneshot(request))
                .unwrap()
                .status()
        };
        let custom = status("/themes/custom/zz-test-served.css");
        let included = status("/themes/examples/default.css");
        // these exist, but only for POST: a typo in their address would give 404 instead
        let delete = status("/themes/custom/zz-test-served/delete");
        let rename = status("/themes/custom/zz-test-served/rename");
        // clean up before checking
        let _ = std::fs::remove_file(file);

        // a person's own font, with a space in its name, at the address /fonts.css gives it
        let font = "static/fonts/custom/zz test.ttf";
        std::fs::write(font, "").unwrap();
        let own_font = status("/fonts/custom/zz%20test.ttf");
        let _ = std::fs::remove_file(font);
        assert_eq!(own_font, StatusCode::OK, "own font file");
        assert_eq!(custom, StatusCode::OK, "custom theme file");
        assert_eq!(included, StatusCode::OK, "included theme file");
        assert_eq!(delete, StatusCode::METHOD_NOT_ALLOWED, "delete address");
        assert_eq!(rename, StatusCode::METHOD_NOT_ALLOWED, "rename address");

        // the pages, and what they ask for
        for page in [
            "/gallery.html",
            "/editor.html",
            "/settings.html",
            "/overlay.html",
            "/themes.json",
            "/fonts.css",
            "/backups",
            "/drafts/default",
            // what an overlay asks for until its live connection is open
            "/spectrum",
            "/wave",
        ] {
            assert_eq!(status(page), StatusCode::OK, "{page}");
        }
        // the app's address on its own still leads to the gallery
        assert_eq!(status("/"), StatusCode::TEMPORARY_REDIRECT, "/");
    }

    // Themes that don't draw the sound wave or the equalizer mustn't get 30 messages a second for nothing
    #[test]
    fn only_overlays_that_ask_get_the_wave_and_the_spectrum() {
        use std::io::{Read, Write};
        // what an overlay asking for this address hears in half a second
        let hears = |address: &'static str| {
            tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap()
                .block_on(async move {
                    let state = AppState::new(Arc::new(Mutex::new(audio::Levels::silent())));
                    start_broadcasters(state.clone());
                    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
                    let addr = listener.local_addr().unwrap();
                    let app =
                        router(state).into_make_service_with_connect_info::<std::net::SocketAddr>();
                    tokio::spawn(async move { axum::serve(listener, app).await });
                    tokio::task::spawn_blocking(move || {
                        let mut socket = std::net::TcpStream::connect(addr).unwrap();
                        write!(
                            socket,
                            "GET {address} HTTP/1.1\r\nHost: localhost:{}\r\nConnection: Upgrade\r\n\
                            Upgrade: websocket\r\nSec-WebSocket-Version: 13\r\n\
                            Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n",
                            addr.port()
                        )
                        .unwrap();
                        socket
                            .set_read_timeout(Some(std::time::Duration::from_millis(100)))
                            .unwrap();
                        let mut heard = Vec::new();
                        let started = std::time::Instant::now();
                        while started.elapsed().as_millis() < 500 {
                            let mut some = [0; 4096];
                            if let Ok(n) = socket.read(&mut some) {
                                heard.extend_from_slice(&some[..n]);
                            }
                        }
                        String::from_utf8_lossy(&heard).into_owned()
                    })
                    .await
                    .unwrap()
                })
        };
        for (address, spectrum, wave) in [
            ("/ws", false, false),
            ("/ws?spectrum=1", true, false),
            ("/ws?wave=1", false, true),
            ("/ws?spectrum=1&wave=1", true, true),
        ] {
            let heard = hears(address);
            assert!(heard.starts_with("HTTP/1.1 101"), "{address}: {heard}");
            assert_eq!(
                heard.contains(r#""type":"spectrum""#),
                spectrum,
                "{address}"
            );
            assert_eq!(heard.contains(r#""type":"wave""#), wave, "{address}");
        }
    }
}
