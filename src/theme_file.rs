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
    let (open, close) = scanner(text)?;
    // Success: new CSS text, STRING
    // Process the text between open and close braces
    let slice = &text[open..close];
    for (i, _) in code_chars(slice) {
        if slice[i..].starts_with(name) {
            // Replace the existing variable if found
            let after = slice[i + name.len()..].trim_start();
            if !after.starts_with(':') {
                continue;
            }
            let colon = i + slice[i..].find(':').unwrap();
            let colon_text = &slice[colon + 1..];
            let spaces = colon_text.len() - colon_text.trim_start().len();
            let start = colon + 1 + spaces;
            let rest = &slice[start..];
            let end = start + match rest.find(';') {
                Some(n) => n,
                None => rest.trim_end().len(),
            };
            let mut new_text = text.to_string();
            new_text.replace_range(open + start..open + end, value);
            return Ok(new_text);
        }
    }
    let mut new_text = text.to_string();
    let block = &text[open..close];
    // ensure the last line of the block ends with a semicolon
    let last = code_chars(block).into_iter().rev().find(|(_, c)| !c.is_whitespace());
    
    if block.contains("\n") {
        // multi-line: indentation + "name: value;" + line break
        let first = block.lines().skip(1).find(|line| !line.trim().is_empty());
        let indent = first.map(|line| &line[..line.len() - line.trim_start().len()]).unwrap_or("");
        let close_brace = text[..close].rfind('\n').map(|n| n + 1).unwrap_or(close);
        new_text.insert_str(close_brace, &format!("{}{}: {};{}", indent, name, value, line_end));
    } else {
        // one line: "name: value; " just before the }
        
        new_text.insert_str(close, &format!("{}: {}; ", name, value));
    }
    if let Some((pos, c)) = last && c != ';' && c != '{' {
        new_text.insert(open + pos + 1, ';');
    }
    Ok(new_text)
}

// Scanner
fn scanner(text: &str) -> Result <(usize, usize), &'static str> {
    // the situation, remembered between characters
    let mut found_root = false;
    let mut open_brace  = None;
    
    for (i, c) in code_chars(text) {
        // i = where the character is, c = the character
        if !found_root && text[i..].starts_with(":root") {
            found_root = true;
        } else if found_root && open_brace.is_none() && c == '{' {
            open_brace = Some(i);
        } else if let Some(start) = open_brace && c == '}' {
            return Ok((start, i));
        }
    }
    Err("No line found")
}

// Scanner helper function: returns the code if it is not inside comments or quotes
fn code_chars(text: &str) -> Vec<(usize, char)> {
    let mut code = Vec::new();
    let mut in_comment = false;
    let mut in_quotes: Option<char> = None;

    let selected_code = text.char_indices();
    for (i, c) in selected_code {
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
        } else {
            code.push((i, c));
        }
    }
    code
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

    // edit_line tests
    fn check_line(cases: &[(&str, &str, &str, &str)]) {
        for &(css, name, value, expected) in cases {
            assert_eq!(edit_line(css, name, value), Ok(expected.to_string()), "{css:?}, {name:?}, {value:?}");
        }
    }

    #[test]
    fn replace_value() {
        check_line(&[
            (":root { --a: 1px; }", "--a", "9px", ":root { --a: 9px; }"),
        ])
    }

    #[test]
    fn whole_name_only() {
        check_line(&[
            (":root { --a-size: 1px; --a: 2px; }", "--a", "9px", ":root { --a-size: 1px; --a: 9px; }"),
        ])
    }

    #[test]
    fn comment_after_value() {
        check_line(&[
            (":root { --a: 1px; /* comment */ }", "--a", "9px", ":root { --a: 9px; /* comment */ }"),
        ]);
    }

    #[test]
    fn commented_out() {
        check_line(&[
            (":root { /* --a: red; */ --a: 1px; }", "--a", "9px", ":root { /* --a: red; */ --a: 9px; }"),
        ]);
    }

    #[test]
    fn multi_line() {
        check_line(&[
            (":root {\n   --a: linear-gradient(\n   red,\n   blue);\n   --b: 1px;\n}", 
            "--a", "9px", 
            ":root {\n   --a: 9px;\n   --b: 1px;\n}"),
            (":root {\r\n   --a: 2px;\r\n   --b: 1px;\r\n}", "--a", "9px", 
            ":root {\r\n   --a: 9px;\r\n   --b: 1px;\r\n}")
        ])
    }

    #[test]
    fn no_semicolon_before_brace() {
        check_line(&[
            (":root { --a: 1px }", "--a", "9px", ":root { --a: 9px }"),
        ]);
    }

    #[test]
    fn add_variable() {
        check_line(&[
            (":root { --a: 1px; }", "--b", "9px", ":root { --a: 1px; --b: 9px; }"),
        ]);
    }

    #[test]
    fn add_multi_line() {
        check_line(&[
            (":root {\n   --a: 1px;\n}", "--b", "9px", ":root {\n   --a: 1px;\n   --b: 9px;\n}"),
            (":root {\r\n   --a: 1px;\r\n}", "--b", "9px", 
            ":root {\r\n   --a: 1px;\r\n   --b: 9px;\r\n}"),
        ]);
    }

    #[test]
    fn space_after_colon() {
        check_line(&[
            // no space
            (":root { --a:1px; }", "--a", "9px", ":root { --a:9px; }"),
            // one space
            (":root { --a: 1px; }", "--a", "9px", ":root { --a: 9px; }"),
            // multiple spaces
            (":root { --a:   1px; }", "--a", "9px", ":root { --a:   9px; }"),
        ]);
    }

    #[test]
    fn no_semicolon_after_value() {
        check_line(&[
            (":root { --a: 1px }", "--b", "9px", ":root { --a: 1px; --b: 9px; }"),
            // multi line
            (":root {\n   --a: 1px\n}", "--b", "9px", ":root {\n   --a: 1px;\n   --b: 9px;\n}"),
        ]);
    }

    #[test]
    fn indented_closing_brace() {
        check_line(&[
            (":root {\n   --a: 1px;\n   }", "--b", "9px", ":root {\n   --a: 1px;\n   --b: 9px;\n   }"),
        ])
    }
}