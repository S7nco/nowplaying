use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::sync::{Arc, OnceLock, RwLock};
use std::time::Duration;

#[derive(Deserialize, Serialize, PartialEq, Clone)]
#[serde(default)]
pub struct Config {
    pub port: u16,
    pub process_name: String,
    pub app_id_match: String,
    pub eq_floor_db: f32,           // level shown as an empty bar
    pub eq_ceil_db: f32,            // level shown as a full bar
    pub eq_tilt_db: f32,            // boost for higher bands, per band
    pub eq_min_hz: f32,             // where the first bar starts
    pub eq_max_hz: f32,             // where the last bar ends
    pub autosave: bool,             // whether the editor keeps a draft of unsaved changes
    pub hide_from_stream: bool,     // keeps the app's own window out of OBS and screenshots
    pub tray_themes: Vec<String>,   // themes listed in the tray menu (the gallery shows all)
    pub bind_address: String, // who can connect: "0.0.0.0" = any device on your network, "127.0.0.1" = only your own machine
    pub allowed_hosts: Vec<String>, // extra names the overlay may be opened by (this PC's own name always works)
}

// The port/bind_address from config.toml already reported as "needs a restart", so it's said once, not on every save
static RESTART_NOTED: Mutex<Option<(u16, String)>> = Mutex::new(None);

// The current settings. A reload swaps in a new copy; code still using the old one finishes safely
static CONFIG: OnceLock<RwLock<Arc<Config>>> = OnceLock::new();
pub const FILE: &str = "config.toml";
/// Only in 0.6.7, so it isn't reported as unknown
const OLD_AUTOSAVE: &str = "autosave_minutes";

fn slot() -> &'static RwLock<Arc<Config>> {
    CONFIG.get_or_init(|| {
        let cfg = match read_file() {
            Ok((cfg, unknown)) => {
                warn_unknown(&unknown);
                warn_problems(&cfg);
                cfg
            }
            Err(e) => {
                crate::log(&format!("config.toml error, using defaults: {e}"));
                Config::default()
            }
        };
        RwLock::new(Arc::new(cfg))
    })
}

impl Default for Config {
    fn default() -> Self {
        Config {
            port: 5000,
            process_name: "AmpLibraryAgent.exe, Spotify.exe".into(),
            app_id_match: "applemusic, spotify".into(),
            eq_floor_db: -73.0,
            eq_ceil_db: -27.0,
            eq_tilt_db: 3.0,
            eq_min_hz: 60.0,
            eq_max_hz: 12000.0,
            autosave: true,
            hide_from_stream: true,
            tray_themes: vec!["default".into()],
            bind_address: "127.0.0.1".into(),
            allowed_hosts: Vec::new(),
        }
    }
}

// The current settings. Use it and let it go; don't keep it for long, or it will miss changes
pub fn get() -> Arc<Config> {
    slot().read().unwrap().clone()
}

// Reads config.toml. No file means all defaults; a broken file will result in an error
pub fn read_file() -> Result<(Config, Vec<String>), String> {
    match std::fs::read_to_string(FILE) {
        Ok(text) => {
            let cfg = parse(&text)?;
            Ok((cfg, unknown_settings(&text)))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok((Config::default(), Vec::new())),
        Err(e) => Err(format!("Couldn't read config.toml: {e}")),
    }
}

fn parse(text: &str) -> Result<Config, String> {
    let mut cfg: Config = toml::from_str(text).map_err(|e| e.to_string())?;
    cfg.bind_address = cfg.bind_address.trim().to_string();

    // 0.6.7 had a time instead, where 0 was off: that stays off until it's switched on
    let file: toml::Table = toml::from_str(text).map_err(|e| e.to_string())?;
    let was_off = file.get(OLD_AUTOSAVE).and_then(|v| v.as_integer()) == Some(0);
    if was_off && !file.contains_key("autosave") {
        cfg.autosave = false;
    }
    Ok(cfg)
}

// Logs settings in config.toml the app doesn't know (usually a typo, like "eq_floor_dgb").
fn unknown_settings(text: &str) -> Vec<String> {
    let (Ok(file), Ok(known)) = (
        text.parse::<toml::Table>(),
        toml::Table::try_from(Config::default()),
    ) else {
        return Vec::new();
    };
    file.keys()
        .filter(|name| !known.contains_key(*name) && *name != OLD_AUTOSAVE)
        .cloned()
        .collect()
}

// The unknown settings already in the log. config.toml is read again on every save (once by the settings page and once by the file watcher)
static WARNED: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// The names that weren't in the last warning
fn newly_unknown(already: &[String], now: &[String]) -> Vec<String> {
    now.iter()
        .filter(|n| !already.contains(n))
        .cloned()
        .collect()
}

// They'd otherwise be ignored silently, and the real setting would quietly use its default
// Each misspelled name is logged when it appears, not again while it stays in the file
fn warn_unknown(names: &[String]) {
    let mut warned = WARNED.lock().unwrap();
    let new = newly_unknown(&warned, names);
    *warned = names.to_vec();
    drop(warned);
    for name in &new {
        crate::log(&format!(
            "config.toml: unknown setting \"{name}\" is ignored. Check its spelling against config.example.toml"
        ));
    }
}

// The problems already in the log, so each is logged once, not again on every save
static PROBLEMS_WARNED: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Logs values that won't work as written (checked by settings.rs). They're still used as they are
fn warn_problems(cfg: &Config) {
    let now = crate::settings::problems(cfg);
    let mut warned = PROBLEMS_WARNED.lock().unwrap();
    for problem in newly_unknown(&warned, &now) {
        crate::log(&format!("config.toml: {problem}"));
    }
    *warned = now;
}

/// The settings that differ, for the log. Numbers are shown; text and lists can hold private names
fn changed_settings(old: &Config, new: &Config) -> Vec<String> {
    let (Ok(old), Ok(new)) = (toml::Table::try_from(old), toml::Table::try_from(new)) else {
        return Vec::new();
    };
    new.iter()
        .filter(|(name, value)| old.get(name.as_str()) != Some(value))
        .map(|(name, value)| match value {
            toml::Value::Integer(n) => format!("{name}={n}"),
            toml::Value::Float(n) => format!("{name}={}", *n as f32),
            _ => name.clone(),
        })
        .collect()
}

// Reads config.toml again and uses it from now. If it has an error, current settings stay
pub fn reload() -> Result<(), String> {
    let (mut new, unknown) = read_file()?;
    warn_unknown(&unknown);
    warn_problems(&new);
    let old = get();
    let wanted = (new.port, new.bind_address.clone());
    let mut noted = RESTART_NOTED.lock().unwrap();
    if new.port != old.port || new.bind_address != old.bind_address {
        if noted.as_ref() != Some(&wanted) {
            crate::log(
                "config: port or bind_address changed; this takes effect after a Restart (tray menu)",
            );
            *noted = Some(wanted);
        }
        new.port = old.port;
        new.bind_address = old.bind_address.clone();
    } else {
        *noted = None;
    }
    drop(noted);

    if new == *old {
        return Ok(()); // saved without changes: nothing to do
    }
    crate::log(&format!(
        "config reloaded: {}",
        changed_settings(&old, &new).join(", ")
    ));
    crate::tray::hide_window_from_stream(new.hide_from_stream);
    *slot().write().unwrap() = Arc::new(new);
    Ok(())
}

// Reloads config.toml whenever it changes (checked every 2 seconds)
pub fn watch() {
    std::thread::spawn(|| {
        let modified = || std::fs::metadata(FILE).and_then(|m| m.modified()).ok();
        let mut last = modified();
        loop {
            std::thread::sleep(Duration::from_secs(2));
            let now = modified();
            if now != last {
                last = now;
                if let Err(e) = reload() {
                    crate::log(&format!(
                        "config.toml error, keeping the current settings: {e}"
                    ));
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    // 0.3.2: a misspelled setting was logged twice on every save
    #[test]
    fn a_misspelled_setting_is_logged_once_until_it_changes() {
        assert_eq!(newly_unknown(&[], &names(&["prot"])), names(&["prot"]));
        // saved again with the same typo: nothing new
        assert!(newly_unknown(&names(&["prot"]), &names(&["prot"])).is_empty());
        // a second typo appears: only that one
        assert_eq!(
            newly_unknown(&names(&["prot"]), &names(&["prot", "eq_tlt_db"])),
            names(&["eq_tlt_db"])
        );
        // fixed, then made again: logged again
        assert_eq!(newly_unknown(&[], &names(&["prot"])), names(&["prot"]));
    }

    // 0.3.4: the reload log line showed only the equalizer values, even when players changed
    #[test]
    fn the_reload_log_names_what_changed() {
        let old = Config::default();
        let mut new = old.clone();
        new.eq_tilt_db = 2.5;
        new.eq_ceil_db = -30.0;
        new.app_id_match = "spotify".into();
        assert_eq!(
            changed_settings(&old, &new),
            ["app_id_match", "eq_ceil_db=-30", "eq_tilt_db=2.5"]
        );
    }

    // 0.4.1: a space typed next to the address stopped the server from starting
    #[test]
    fn spaces_around_the_address_are_ignored() {
        for text in [
            "bind_address = \" 0.0.0.0\"",
            "bind_address = \"0.0.0.0 \"",
            "bind_address = \"0.0.0.0\"",
        ] {
            let cfg = parse(text).ok().unwrap();
            assert_eq!(cfg.bind_address, "0.0.0.0", "{text}");
            assert!(crate::settings::problems(&cfg).is_empty(), "{text}");
        }
        // a file with an error is still refused
        assert!(parse("port = \"abc\"").is_err());
    }

    // 0.6.7 had autosave_minutes, with 0 for off
    #[test]
    fn auto_save_switched_off_in_0_6_7_stays_off() {
        for (text, on) in [
            ("", true),
            ("autosave_minutes = 0", false),
            ("autosave_minutes = 5", true),
            ("autosave_minutes = 0\nautosave = true", true),
            ("autosave = false\nautosave_minutes = 5", false),
        ] {
            assert_eq!(parse(text).ok().unwrap().autosave, on, "{text}");
            assert!(unknown_settings(text).is_empty(), "{text}");
        }
    }

    #[test]
    fn misspelled_settings_are_found() {
        assert_eq!(
            unknown_settings("port = 5000\nprot = 5001\n"),
            names(&["prot"])
        );
        assert!(unknown_settings("port = 5000\neq_tilt_db = 3.0\n").is_empty());
    }
}
