// Theme files: which names are allowed, and listing the .css files in each folder

use axum::Json;
use std::collections::HashSet;
use std::sync::Mutex;

/// Every folder in static/themes, in the order the overlay searches them:
/// custom first, examples last, the rest alphabetical order
pub fn folders() -> Vec<String> {
    let Ok(dir) = std::fs::read_dir("static/themes") else {
        return Vec::new();
    };
    let mut names: Vec<String> = dir
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|name| {
            let ok = valid_name(name);
            if !ok {
                log_skipped("theme folder", name);
            }
            ok
        })
        .collect();
    let rank = |name: &str| match name {
        "custom" => 0,
        "examples" => 2,
        _ => 1,
    };
    names.sort_by(|a, b| rank(a).cmp(&rank(b)).then_with(|| a.cmp(b)));
    names
}

/// Letters, numbers, - and _ only (the overlay strips anything else from ?theme=)
pub fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

// Names Windows keeps for devices, so a file can't always have them
pub fn device_name(name: &str) -> bool {
    let com_name = name.to_lowercase();
    let possible_names = [
        "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
        "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    ];
    possible_names.contains(&com_name.as_str())
}

// Files and folders already reported as skipped, so the log gets each one once
static REPORTED: Mutex<Option<HashSet<String>>> = Mutex::new(None);

fn log_skipped(what: &str, name: &str) {
    let mut reported = REPORTED.lock().unwrap();
    if reported
        .get_or_insert_with(HashSet::new)
        .insert(format!("{what} {name}"))
    {
        crate::log(&format!(
            "Skipped {what} \"{name}\": use only letters, numbers, - and _ in the name"
        ));
    }
}

/// Theme names (file names without .css) in one folder, sorted. Bad names are skipped and logged.
pub fn list(folder: &str) -> Vec<String> {
    let mut names = Vec::new();
    let Ok(dir) = std::fs::read_dir(format!("static/themes/{folder}")) else {
        return names;
    };
    for entry in dir.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("css") {
            continue;
        }
        let Some(name) = path.file_stem().map(|s| s.to_string_lossy().into_owned()) else {
            continue;
        };
        if valid_name(&name) {
            names.push(name);
        } else {
            log_skipped("theme", &format!("{folder}/{name}.css"));
        }
    }
    sort_names(&mut names);
    names
}

/// Alphabetical, ignoring capitals (the gallery's byName uses the same order)
pub fn sort_names(names: &mut [String]) {
    names.sort_by_key(|n| n.to_lowercase());
}

/// Every installed theme name, from all folders
pub fn installed() -> Vec<String> {
    folders().iter().flat_map(|f| list(f)).collect()
}

// GET /themes.json: [{ name, themes }, ...] in the order the overlay searches them
#[derive(serde::Serialize)]
pub(crate) struct ThemeFolder {
    name: String,
    themes: Vec<String>,
}

pub(crate) async fn get_themes() -> Json<Vec<ThemeFolder>> {
    Json(
        folders()
            .into_iter()
            .map(|name| ThemeFolder {
                themes: list(&name),
                name,
            })
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn theme_names_use_only_safe_characters() {
        for ok in [
            "default",
            "my-theme",
            "my_theme",
            "Halloween",
            "cp2077-radio-pop",
        ] {
            assert!(valid_name(ok), "{ok}");
        }
        for bad in [
            "",
            "my theme",
            "neon.v2",
            "../config",
            "a/b",
            "a\\b",
            "<x>",
            &"a".repeat(65),
        ] {
            assert!(!valid_name(bad), "{bad:?}");
        }
    }

    #[test]
    fn windows_device_names_are_found() {
        for device in [
            "con", "CON", "prn", "aux", "nul", "com1", "Com9", "lpt1", "LPT9",
        ] {
            assert!(device_name(device), "{device}");
        }
        for fine in [
            "neon", "console", "com", "com0", "com10", "lpt", "my-con", "nul-1",
        ] {
            assert!(!device_name(fine), "{fine}");
        }
        // a theme already saved with one of these names must stay in the list
        assert!(valid_name("con"));
    }

    // 0.3.0 sorted capitals first, so Halloween came before cassette (fixed in 0.3.1)
    #[test]
    fn names_sort_alphabetically_ignoring_capitals() {
        let mut names: Vec<String> = ["winter", "Halloween", "cassette", "blurred"]
            .map(String::from)
            .to_vec();
        sort_names(&mut names);
        assert_eq!(names, ["blurred", "cassette", "Halloween", "winter"]);
    }
}
