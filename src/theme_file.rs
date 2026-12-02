// Writing the custom theme file: changes only the settings asked for, keeping the file's formatting

use crate::themes;
use serde_json::{Map, Value};

/// Writes only the changed settings into the custom theme
pub(crate) fn theme_write(changes: &Map<String, Value>) -> std::io::Result<()> {
    //let text = existing_css( themes::ThemeFolder)?;
    //crate::files::write_atomic(themes::, out.as_bytes())
    todo!()
}

fn existing_css(path: &str) -> std::io::Result<String> {
    match std::fs::read_to_string(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        result => result,
    }
}

// Put a new setting's line at the end of the respective block
// if an existing variable is there then replace it
fn edit_line(text: &str, name: &str, value: &str) -> Result <String, &'static str> {
    let line_end = if text.contains("\r\n") { "\r\n" } else { "\n" };
    scanner(text);
    // Success: new CSS text, STRING
    // Error: &'static str or STRING
    todo!()
}

// Scanner
fn scanner(text: &str) -> Result <(usize, usize), &'static str> {
    // the situation, remembered between characters
    let mut in_comment = false;
    let mut in_quotes: Option<char> = None;
    let mut found_root = false;
    let mut open_brace  = None;
    
    let selected = text.char_indices();
    for (i, c) in selected {
        // i = where the character is, c = the character
        if in_comment {
            if text[i..].starts_with("*/") {
                in_comment = false;
            }
        } else if in_quotes.is_some() {
            if Some(c) == in_quotes {
                in_quotes = None;
            }
        } else if c == '"' || c == '\'' {
            in_quotes = Some(c);
        } else if text[i..].starts_with("/*") {
            in_comment = true;
            
        } else if !found_root && text[i..].starts_with(":root") {
            found_root = true;
        } else if found_root && open_brace.is_none() && c == '{' {
            open_brace = Some(i);
        } else if open_brace.is_some() && c == '}' {
            return Ok((open_brace.unwrap(), i));
        }
    }
    Err("No line found")
}

// Checks that "--title" is a valid variable name
fn valid_variable(var: &str) -> bool {
    !var.is_empty()
        && var.len() <= 64
        && var
            .strip_prefix("--")
                .is_some_and(|remain| !remain.is_empty() && 
                    remain.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
}

// Checks that "rgba(1, 2, 3, 0.5)" is a valid variable value
fn valid_value(val: &str) -> bool {
    !val.is_empty()
        && val.len() <= 300
        && !val.contains([';', '{', '}', '\n', '\r'])
        && !val.contains ("/*")
        && !val.contains ("*/")
}

// Code tests
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_valid_variable() {
        for ok in [
            "--progress",
            "--name",
            "--grad-b2",
            "--grad_b2",
            "--title",
        ] {
            assert!(valid_variable(ok), "{ok:?}");
        }
        for bad in [
            "",
            "--",
            "--a;b",
            "title-size",
            "--title size",
            "--title#color",
            "color--x",
            "color x",
            "#name",
        ] {
            assert!(!valid_variable(bad), "{bad:?}");
        }
    }

    #[test]
    fn test_valid_value() {
        for ok in [
            "36px",
            "#ffb86b",
            "\"Segoe UI\"",
            "rgba(1, 2, 3, 0.5)",
            "linear-gradient(180deg, #0a2a33 0%, #123f4b 50%, #6a4a30 88%, #b8601c 100%)",
        ] {
            assert!(valid_value(ok), "{ok}");
        }
        for bad in [
            "",
            "red; } body {",
            "a /* b",
            "a */ b",
            "a\nb",
            "a\rb",
        ] {
            assert!(!valid_value(bad), "{bad:?}");
        }
        // right at the limit: 300 chars fit, 301 don't
        assert!(valid_value(&"a".repeat(300)));
        assert!(!valid_value(&"a".repeat(301)));
    }

    // Each case; the CSS, and where its :root block's { and } are
    fn check_positions(cases: &[(&str, (usize, usize))]) {
        for &(css, expected) in cases {
            assert_eq!(scanner(css), Ok(expected), "{css:?}");
        }
    }

    #[test]
    fn finds_the_root_block() {
        check_positions(&[
            (":root { --a: 1px; }", (6, 18)),
            // a rule before :root is skipped
            ("#x { } :root { }", (13, 15)),
        ]);
    }

    #[test]
    fn skips_comments() {
        check_positions(&[
            (":root { /* } */ --a: 1px; }", (6, 26)),
        ]);
    }

    #[test]
    fn skips_quotes() {
        check_positions(&[
            (":root { --f: \"a } b\"; }", (6, 22)),
            // a ' inside "..." doesn't end the string
            (":root { --f: \"it's\"; --g: 1px; }", (6, 31)),
            // and a " inside '...' doesn't either
            (":root { --f: 'say \"}\" here'; }", (6, 29)),
        ]);
    }

    #[test]
    fn refuses_files_it_cant_read() {
        for bad in [
            // no :root block
            "#x { }",
            // never closed
            ":root { --a: 1px;",
        ] {
            assert!(scanner(bad).is_err(), "{bad:?}");
        }
    }
}