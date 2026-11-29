// Writing config.toml: changes only the settings asked for, keeping the file's comments and layout

use crate::config::{self, Config};
use serde_json::{Map, Value};

/// Writes only the changed settings into config.toml. Everything else in the file stays exactly as it was.
pub(crate) fn write(changes: &Map<String, Value>) -> std::io::Result<()> {
    let text = existing_text(config::FILE)?;
    let mut doc: toml_edit::DocumentMut = text.parse().map_err(std::io::Error::other)?;
    let defaults = toml::Table::try_from(Config::default()).unwrap_or_default();
    let mut missing = Vec::new(); // settings not in the file yet: (name, "name = value")
    for (name, value) in changes {
        // numbers with decimals stay that way in the file ("-30.0", not "-30")
        let decimal = matches!(defaults.get(name), Some(toml::Value::Float(_)));
        let Some(new) = to_toml(value, decimal) else {
            continue;
        };
        match doc.get_mut(name).and_then(|item| item.as_value_mut()) {
            // keep the spacing and any comment after the value on that line
            Some(old) => {
                let decor = old.decor().clone();
                *old = new;
                *old.decor_mut() = decor;
            }
            None => missing.push((name.clone(), format!("{name} = {}", new.to_string().trim()))),
        }
    }
    let mut out = doc.to_string();
    for (name, line) in &missing {
        out = insert_line(&out, name, line);
    }
    // Make sure the result still reads back correctly before saving it
    out.parse::<toml::Table>().map_err(std::io::Error::other)?;
    crate::files::write_atomic(config::FILE, out.as_bytes())
}

/// What the file holds now: empty if there's no file yet. Any other problem stops the save, because
/// writing over a file that couldn't be read would lose every other setting in it
fn existing_text(path: &str) -> std::io::Result<String> {
    match std::fs::read_to_string(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        result => result,
    }
}

/// Puts a new setting's line right after the last "# name = ..." comment, so it lands next to its
/// explanation (and the examples stay as they are). No such comment: it goes at the end.
fn insert_line(text: &str, name: &str, line: &str) -> String {
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let is_comment_for = |l: &&str| {
        l.trim_start()
            .strip_prefix('#')
            .and_then(|rest| rest.trim_start().strip_prefix(name))
            .is_some_and(|rest| rest.trim_start().starts_with('='))
    };
    let mut lines: Vec<&str> = text.lines().collect();
    match lines.iter().rposition(is_comment_for) {
        Some(i) => lines.insert(i + 1, line),
        None => {
            if lines.last().is_some_and(|l| !l.trim().is_empty()) {
                lines.push("");
            }
            lines.push(line);
        }
    }
    lines.join(newline) + newline
}

fn to_toml(value: &Value, decimal: bool) -> Option<toml_edit::Value> {
    Some(match value {
        Value::Bool(b) => (*b).into(),
        Value::Number(n) if decimal => n.as_f64()?.into(),
        Value::Number(n) => n.as_i64()?.into(),
        Value::String(s) => s.as_str().into(),
        Value::Array(items) => items
            .iter()
            .filter_map(Value::as_str)
            .collect::<toml_edit::Array>()
            .into(),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // 0.3.4: a config.toml that couldn't be read was rewritten with only the changed setting
    #[test]
    fn only_a_missing_file_counts_as_empty() {
        assert_eq!(
            existing_text("no-such-file-for-this-test.toml").unwrap(),
            ""
        );
        assert!(existing_text("src").is_err()); // a folder can't be read as a file
    }

    #[test]
    fn new_setting_goes_under_its_example() {
        let text = "# port = 1234\nport_note = 1\n# bind_address = \"127.0.0.1\"\n# bind_address = \"0.0.0.0\"\n\neq_tilt_db = 3.0\n";
        let out = insert_line(text, "bind_address", "bind_address = \"0.0.0.0\"");
        assert_eq!(
            out,
            "# port = 1234\nport_note = 1\n# bind_address = \"127.0.0.1\"\n# bind_address = \"0.0.0.0\"\nbind_address = \"0.0.0.0\"\n\neq_tilt_db = 3.0\n"
        );
    }

    #[test]
    fn new_setting_without_an_example_goes_at_the_end() {
        assert_eq!(
            insert_line("port = 5000\n", "allowed_hosts", "allowed_hosts = []"),
            "port = 5000\n\nallowed_hosts = []\n"
        );
        assert_eq!(insert_line("", "port", "port = 5001"), "port = 5001\n");
    }

    #[test]
    fn similar_names_are_not_mistaken_for_the_example() {
        let out = insert_line("# port_extra = 1\nx = 1\n", "port", "port = 5001");
        assert!(out.ends_with("x = 1\n\nport = 5001\n"), "{out:?}");
    }

    #[test]
    fn windows_line_endings_are_kept() {
        let out = insert_line("# port = 1\r\nx = 1\r\n", "port", "port = 5001");
        assert_eq!(out, "# port = 1\r\nport = 5001\r\nx = 1\r\n");
    }
}
