// The settings API, used by the settings page:
//  GET /settings what config.toml says, and whether a Restart is waiting
//  PUT /settings change some settings, e.g. {"eq_ceil_db": -40}
// Changes are checked, written into config.toml (keeping its comments and layout), then used straight away

use crate::config::{self, Config};
use crate::config_file::write;
use axum::{Json, http::StatusCode, response::IntoResponse, response::Response};
use serde_json::{Map, Value, json};

/// Setting name -> what's wrong with it
type Errors = Map<String, Value>;

/// GET /settings
pub async fn get_settings() -> Json<Value> {
    Json(state())
}

/// PUT /settings: answers with the new state, or 400 and {"errors": {"setting": "what's wrong"}}
pub async fn put_settings(Json(changes): Json<Map<String, Value>>) -> Response {
    match apply(&changes) {
        Ok(()) => Json(state()).into_response(),
        Err(errors) => (StatusCode::BAD_REQUEST, Json(json!({ "errors": errors }))).into_response(),
    }
}

/// What config.toml says now. If it has an error, the running settings are shown with the error
fn state() -> Value {
    let running = config::get();
    let (settings, unknown, error) = match config::read_file() {
        Ok((cfg, unknown)) => (cfg, unknown, None),
        Err(e) => ((*running).clone(), Vec::new(), Some(for_page(&e))),
    };
    let restart_needed =
        settings.port != running.port || settings.bind_address != running.bind_address;
    json!({
        "settings": settings,
        "defaults": Config::default(),
        "restart_needed": restart_needed,
        "unknown": unknown,
        "problems": problems(&settings),
        "error": error,
        // What other devices open, or null when only this PC can connect (uses the running settings)
        "network_url": crate::network::network_host().map(|h| crate::network::overlay_url(&h, "default")),
    })
}

/// An error in config.toml, for the page. The whole one repeats what's in the file, which can be this PC's
/// address or name, and the page can be on stream. The log has the whole one
fn for_page(error: &str) -> String {
    error
        .lines()
        .filter(|line| !line.contains(" |")) // the broken line, and the ^ under it
        .map(|line| {
            // 'invalid type: string "my-pc.lan", expected a sequence', or 'floating point `192.168`'
            let quote = if line.contains("floating point `") {
                '`'
            } else {
                '"'
            };
            match (line.find(quote), line.rfind(quote)) {
                (Some(from), Some(to)) if from < to => {
                    format!("{}{quote}...{quote}{}", &line[..from], &line[to + 1..])
                }
                _ => line.to_string(),
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn one_error(name: &str, message: impl Into<String>) -> Errors {
    let mut errors = Errors::new();
    errors.insert(name.into(), Value::String(message.into()));
    errors
}

/// Checks the changes, writes them into config.toml, and uses them. Nothing is saved if anything is wrong.
fn apply(changes: &Map<String, Value>) -> Result<(), Errors> {
    // Start from what config.toml says now, with the changes on top
    let (current, _) = config::read_file().map_err(|e| {
        one_error(
            "config.toml",
            format!("config.toml has an error; fix it first: {}", for_page(&e)),
        )
    })?;
    let mut merged = serde_json::to_value(&current).unwrap_or_default();
    let mut errors = Errors::new();
    for (name, value) in changes {
        match merged.get_mut(name) {
            Some(slot) => *slot = value.clone(),
            None => {
                errors.insert(name.clone(), "Unknown setting".into());
            }
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }

    // The right kind of value (a number, text, a list), then sensible values
    let candidate: Config =
        serde_json::from_value(merged).map_err(|e| one_error("settings", e.to_string()))?;
    check(&candidate, &mut errors);
    if !errors.is_empty() {
        return Err(errors);
    }

    // A new port or address must really work, or the next Restart would close the app
    if (changes.contains_key("port") || changes.contains_key("bind_address"))
        && let Some((name, message)) = network_problem(candidate.port, &candidate.bind_address)
    {
        return Err(one_error(name, message));
    }

    write(changes)
        .map_err(|e| one_error("config.toml", format!("couldn't save config.toml: {e}")))?;
    // Use them now. (The file watcher also notices, a moment later, but finds nothing new)
    config::reload().map_err(|e| one_error("config.toml", for_page(&e)))
}

/// What's wrong with these values, one line each: for values typed in config.toml by hand,
/// which are shown on the settings page and logged
pub(crate) fn problems(c: &Config) -> Vec<String> {
    let mut errors = Errors::new();
    check(c, &mut errors);
    errors
        .iter()
        .map(|(name, message)| format!("{name}: {}", message.as_str().unwrap_or_default()))
        .collect()
}

/// Values that would break things, with a message the settings page can show next to the setting
fn check(c: &Config, errors: &mut Errors) {
    let mut bad = |name: &str, message: &str| {
        errors.insert(name.into(), message.into());
    };
    if c.port == 0 {
        bad("port", "Must be between 1 and 65535");
    }
    let bind = c.bind_address.trim();
    if bind != c.bind_address {
        bad("bind_address", "Remove the spaces around the address");
    } else if bind == "::" {
        bad(
            "bind_address",
            "\"::\" isn't supported. Use 0.0.0.0 to let other devices connect",
        );
    } else if bind != "localhost" && bind.parse::<std::net::IpAddr>().is_err() {
        bad(
            "bind_address",
            "Must be an IP address, like 127.0.0.1 (this PC only) or 0.0.0.0 (other devices too)",
        )
    }
    if !(-150.0..=0.0).contains(&c.eq_floor_db) {
        bad("eq_floor_db", "Must be between -150 and 0");
    }
    if !(-150.0..=0.0).contains(&c.eq_ceil_db) {
        bad("eq_ceil_db", "Must be between -150 and 0");
    } else if c.eq_ceil_db <= c.eq_floor_db {
        bad("eq_ceil_db", "Ceiling must be higher than the floor");
    }
    if !(-10.0..=10.0).contains(&c.eq_tilt_db) {
        bad("eq_tilt_db", "Must be between -10 and 10");
    }
    // audio.rs keeps to these limits too. They can't cross, so the first bar is always the lowest
    if !(20.0..=1000.0).contains(&c.eq_min_hz) {
        bad("eq_min_hz", "Must be between 20 and 1000");
    }
    if !(2000.0..=20000.0).contains(&c.eq_max_hz) {
        bad("eq_max_hz", "Must be between 2000 and 20000");
    }
    let players = crate::media::split_list(&c.process_name).len();
    if crate::media::split_list(&c.app_id_match).len() != players {
        bad(
            "app_id_match",
            "Needs one entry for each process_name entry, in the same order",
        );
    }
    if c.tray_themes.iter().any(|t| !crate::themes::valid_name(t)) {
        bad(
            "tray_themes",
            "Theme names use only letters, numbers, - and _",
        );
    }
    if c.allowed_hosts.iter().any(|h| h.contains('*')) {
        bad(
            "allowed_hosts",
            "Wildcards aren't supported; list each name",
        );
    }
}

/// Ports browsers refuse to open, even when the app can listen on them (the "bad ports" in the Fetch standard)
const BROWSER_BLOCKED_PORTS: &[u16] = &[
    1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102,
    103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465,
    512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993,
    995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
    6669, 6679, 6697, 10080,
];

/// Why the app couldn't run on this port and address: (setting name, message). None = it can
fn network_problem(port: u16, bind: &str) -> Option<(&'static str, String)> {
    let running = config::get();
    if port == running.port && bind == running.bind_address {
        return None; // what the app is using right now
    }
    if BROWSER_BLOCKED_PORTS.contains(&port) {
        return Some((
            "port",
            format!("Browsers and OBS refuse to open port {port}. Try another, like 5001."),
        ));
    }
    // This app already holds its own port, so for that one only the address can be tested
    let test_port = if port == running.port { 0 } else { port };
    let error = std::net::TcpListener::bind((bind, test_port)).err()?;
    Some(match error.kind() {
        std::io::ErrorKind::AddrInUse => (
            "port",
            format!("Port {port} is already used by another program. Try another."),
        ),
        std::io::ErrorKind::PermissionDenied => (
            "port",
            format!("Windows has reserved port {port}. Try another, like 5001."),
        ),
        std::io::ErrorKind::AddrNotAvailable => (
            "bind_address",
            "The address in config.toml isn't one of this PC's.".into(),
        ),
        _ => (
            "bind_address",
            format!("Can't use the address in config.toml with port {port}: {error}"),
        ),
    })
}

/// Why a Restart would fail, checked first so it can't close the app and leave nothing running
pub fn restart_problem() -> Option<String> {
    match config::read_file() {
        Ok((file, _)) => network_problem(file.port, &file.bind_address).map(|(_, message)| message),
        Err(e) => Some(format!(
            "config.toml has an error. Fix it first: {}",
            for_page(&e)
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Config {
        Config::default()
    }

    #[test]
    fn sensible_settings_pass() {
        let mut errors = Errors::new();
        check(&sample(), &mut errors);
        assert!(errors.is_empty(), "{errors:?}");
    }

    /// A setting's name, and a change that should be refused
    type Case = (&'static str, Box<dyn Fn(&mut Config)>);
    #[test]
    fn bad_settings_are_refused_with_a_message() {
        let cases: Vec<Case> = vec![
            ("port", Box::new(|c| c.port = 0)),
            (
                "bind_address",
                Box::new(|c| c.bind_address = "nonsense".into()),
            ),
            ("eq_floor_db", Box::new(|c| c.eq_floor_db = -200.0)),
            (
                "eq_ceil_db",
                Box::new(|c| {
                    c.eq_floor_db = -35.0;
                    c.eq_ceil_db = -40.0;
                }),
            ),
            ("eq_tilt_db", Box::new(|c| c.eq_tilt_db = 20.0)),
            ("eq_min_hz", Box::new(|c| c.eq_min_hz = 5.0)),
            ("eq_max_hz", Box::new(|c| c.eq_max_hz = 30000.0)),
            (
                "app_id_match",
                Box::new(|c| c.app_id_match = "applemusic".into()),
            ),
            (
                "tray_themes",
                Box::new(|c| c.tray_themes = vec!["my theme".into()]),
            ),
            (
                "allowed_hosts",
                Box::new(|c| c.allowed_hosts = vec!["*.lan".into()]),
            ),
        ];
        for (name, change) in cases {
            let mut c = sample();
            change(&mut c);
            let mut errors = Errors::new();
            check(&c, &mut errors);
            assert!(
                errors.contains_key(name),
                "{name} should be refused, got {errors:?}"
            );
        }
    }

    // 0.3.4: values typed into config.toml by hand were never checked
    #[test]
    fn hand_typed_values_are_reported() {
        let mut c = sample();
        assert!(problems(&c).is_empty());
        c.bind_address = " 0.0.0.0".into();
        assert_eq!(
            problems(&c),
            ["bind_address: Remove the spaces around the address"]
        );
        c.bind_address = "::".into();
        assert!(problems(&c)[0].starts_with("bind_address: \"::\""));
    }

    #[test]
    fn ceiling_message_is_plain_english() {
        let mut c = sample();
        c.eq_floor_db = -35.0;
        c.eq_ceil_db = -40.0;
        let mut errors = Errors::new();
        check(&c, &mut errors);
        assert_eq!(
            errors["eq_ceil_db"],
            "Ceiling must be higher than the floor"
        );
    }

    // 0.3.0: a port in use made Restart close the app (fixed in 0.3.1)
    #[test]
    fn ports_that_cannot_work_are_refused() {
        let held = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let used = held.local_addr().unwrap().port();
        assert_eq!(
            network_problem(used, "127.0.0.1").map(|p| p.0),
            Some("port")
        );
        assert_eq!(
            network_problem(6000, "127.0.0.1").map(|p| p.0),
            Some("port")
        );
        assert_eq!(
            network_problem(10080, "127.0.0.1").map(|p| p.0),
            Some("port")
        );
        assert_eq!(
            network_problem(5002, "203.0.113.5").map(|p| p.0),
            Some("bind_address")
        );
        assert_eq!(
            network_problem(5002, " 127.0.0.1").map(|p| p.0),
            Some("bind_address")
        );
    }

    #[test]
    fn ports_that_work_are_allowed() {
        let free = std::net::TcpListener::bind(("127.0.0.1", 0))
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        assert_eq!(network_problem(free, "127.0.0.1"), None);
        // the app's own port and address, even while it's running and holding them
        let running = config::get();
        assert_eq!(network_problem(running.port, &running.bind_address), None);
        // only the address changes: the app's own port mustn't count as "in use"
        let _held = std::net::TcpListener::bind(("127.0.0.1", running.port));
        assert_eq!(network_problem(running.port, "0.0.0.0"), None);
    }

    // 0.7.0: the page showed the whole line, also when it had this PC's address or name in it
    #[test]
    fn config_errors_on_the_page_leave_out_the_address() {
        for text in [
            "bind_address = \"192.168.1.21",
            "bind_address = 192.168.1.21",
            "bind_address \"192.168.1.21\"",
            "allowed_hosts = \"192.168.1.21\"",
            "allowed_hosts = [192.168]", // up to 0.7.1 this one still showed
        ] {
            let whole = toml::from_str::<Config>(text).err().unwrap().to_string();
            assert!(whole.contains("192.168"), "{whole}");
            let shown = for_page(&whole);
            assert!(!shown.contains("192"), "{shown}");
            // still says where, and what's wrong
            assert!(shown.starts_with("TOML parse error at line 1, column "));
            assert_eq!(shown.lines().count(), 2, "{shown}");
        }
        let (_, message) = network_problem(5002, "203.0.113.5").unwrap();
        assert!(!message.contains("203"), "{message}");
    }
}
