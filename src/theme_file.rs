// Writing the custom theme file: changes only the settings asked for, keeping the file's formatting

use crate::{backups, themes};
use serde_json::{Map, Value};

/// The longest value a setting can have: room for about 50 shadows
const MAX_VALUE: usize = 2000;

/// Writes only the changed settings into the custom theme
pub(crate) fn theme_write(
    base: &str,
    new_name: &str,
    changes: &Map<String, Value>,
) -> Result<(), String> {
    let mut text = theme_text(base)?;
    if scanner(&text)?.is_empty() {
        let line_end = if text.contains("\r\n") { "\r\n" } else { "\n" };
        if !text.ends_with('\n') {
            text.push_str(line_end);
        }
        text.push_str(&format!(":root {{{line_end}}}{line_end}"));
    }
    for (name, value) in changes {
        let value = value.as_str().ok_or("values must be text")?;
        if !valid_variable(name) {
            return Err(format!("\"{name}\" isn't a valid variable name"));
        } else if value.len() > MAX_VALUE {
            return Err(format!(
                "The value of {name} is too long to save. Try fewer shadows or filters."
            ));
        } else if !valid_value(value) {
            return Err(format!(
                "The value of {name} has something in it that can't be saved."
            ));
        }
        text = edit_line(&text, name, value).map_err(|e| e.to_string())?;
    }
    if !themes::valid_name(new_name) {
        return Err(format!("\"{new_name}\" is not a valid theme name"));
    }
    // starting again from another theme always keeps a copy: everything in the old one goes.
    // If the copy can't be made, the save still goes on: the new work matters more
    if theme_exists(new_name)
        && let Err(e) = backups::keep(new_name, base != new_name)
    {
        crate::log(&format!("Couldn't back up the theme {new_name}: {e}"));
    }
    let new_file = format!("static/themes/custom/{new_name}.css");
    crate::files::write_atomic(&new_file, text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(())
}

/// Looks in the folders given by themes::folders()
fn theme_text(name: &str) -> Result<String, String> {
    if !themes::valid_name(name) {
        return Err(format!("\"{name}\" isn't a valid theme name"));
    }

    for folder in themes::folders() {
        if themes::list(&folder).contains(&name.to_string()) {
            let path = format!("static/themes/{folder}/{name}.css");
            return std::fs::read_to_string(path).map_err(|e| e.to_string());
        }
    }
    Err(format!("No theme found with name \"{name}\""))
}

/// Looks inside the custom folder to see if the custom theme already exists
pub fn theme_exists(name: &str) -> bool {
    if !themes::valid_name(name) {
        return false;
    }
    std::path::Path::new(&format!("static/themes/custom/{name}.css")).exists()
}

/// Verifies that the theme name is valid, then keeps a copy and removes the file.
/// The caller must check that the theme isn't included and exists
pub fn theme_delete(name: &str) -> Result<(), String> {
    if !themes::valid_name(name) {
        return Err(format!("\"{name}\" isn't a valid theme name"));
    }
    backups::keep(name, true)
        .map_err(|e| format!("Couldn't keep a copy, so nothing was deleted: {e}"))?;
    let path = &format!("static/themes/custom/{name}.css");
    std::fs::remove_file(path).map_err(|e| e.to_string())
}

/// Moves the file to the new name. Replaces a file that already has the name, so the caller must check first
pub fn theme_rename(old_name: &str, new_name: &str) -> Result<(), String> {
    if !themes::valid_name(old_name) {
        return Err(format!("\"{old_name}\" isn't a valid theme name"));
    } else if !themes::valid_name(new_name) {
        return Err(format!("\"{new_name}\" isn't a valid theme name"));
    }
    std::fs::rename(
        format!("static/themes/custom/{old_name}.css"),
        format!("static/themes/custom/{new_name}.css"),
    )
    .map_err(|e| e.to_string())?;
    if let Err(e) = backups::rename(old_name, new_name) {
        crate::log(&format!("Couldn't move the backups of {old_name}: {e}"));
    }
    Ok(())
}

/// Writes a theme from someone's file, exactly as it is. The caller must check the name first
pub fn theme_import(name: &str, css: &str) -> Result<(), String> {
    let web_page = css.trim_start().starts_with('<');
    let has_rules = code_chars(css).iter().any(|&(_, c)| c == '{');
    if web_page || !has_rules || css.contains('\0') {
        return Err("That file isn't a theme: it has no CSS in it.".into());
    }
    scanner(css).map_err(|e| format!("{e}."))?; // or Save couldn't change it later
    let path = format!("static/themes/custom/{name}.css");
    crate::files::write_atomic(&path, css.as_bytes()).map_err(|e| e.to_string())
}

/// if an existing variable is there then replace it
/// Put a new setting's line at the end of the respective block
fn edit_line(text: &str, name: &str, value: &str) -> Result<String, &'static str> {
    let line_end = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let blocks = scanner(text)?;
    let mut found = None;
    // Process the text between open and close braces
    for &(open, close) in &blocks {
        let slice = &text[open..close];
        for (i, _) in code_chars(slice) {
            if slice[i..].starts_with(name) {
                let before = slice[..i].chars().next_back();
                if before.is_some_and(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
                    continue;
                }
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
                let end = start + value_end(rest)?;
                found = Some((open + start, open + end));
            }
        }
    }
    if let Some((start, end)) = found {
        let mut new_text = text.to_string();
        new_text.replace_range(start..end, value);
        return Ok(new_text);
    }
    let &(open, close) = blocks.last().ok_or("This theme has no :root block")?;
    let mut new_text = text.to_string();
    let block = &text[open..close];
    // ensure the last line of the block ends with a semicolon
    let last = code_chars(block)
        .into_iter()
        .rev()
        .find(|(_, c)| !c.is_whitespace());

    if block.contains("\n") {
        // multi-line: indentation + "name: value;" + line break
        let first = block.lines().skip(1).find(|line| !line.trim().is_empty());
        let indent = first
            .map(|line| &line[..line.len() - line.trim_start().len()])
            .unwrap_or("    ");
        let close_brace = text[..close].rfind('\n').map(|n| n + 1).unwrap_or(close);
        new_text.insert_str(
            close_brace,
            &format!("{}{}: {};{}", indent, name, value, line_end),
        );
    } else {
        // one line: "name: value; " just before the }

        new_text.insert_str(close, &format!("{}: {}; ", name, value));
    }
    if let Some((pos, c)) = last
        && c != ';'
        && c != '{'
    {
        new_text.insert(open + pos + 1, ';');
    }
    Ok(new_text)
}

/// Where a value ends: the first ; outside quotes, comments and brackets
fn value_end(rest: &str) -> Result<usize, &'static str> {
    let mut depth = 0;
    for (i, c) in code_chars(rest) {
        if c == '(' {
            depth += 1;
        } else if c == ')' {
            if depth == 0 {
                return Err("This theme's CSS has a ) without a (");
            }
            depth -= 1;
        } else if c == ';' && depth == 0 {
            return Ok(i);
        }
    }
    if depth == 0 {
        Ok(rest.trim_end().len())
    } else {
        Err("This theme's CSS has a ( that's never closed")
    }
}

/// Finds the :root blocks and returns their respective "{, }" positions
fn scanner(text: &str) -> Result<Vec<(usize, usize)>, &'static str> {
    // the situation, remembered between characters
    let mut found_root = false;
    let mut open_brace = None;
    let mut blocks = Vec::new();
    let mut depth = 0;

    for (i, c) in code_chars(text) {
        // i = where the character is, c = the character
        if c == '{' {
            depth += 1;
        } else if c == '}' {
            if depth == 0 {
                return Err("This theme's CSS has a } without a {");
            }
            depth -= 1;
        }

        if !found_root && text[i..].starts_with(":root") && depth == 0 {
            found_root = true;
        } else if found_root && open_brace.is_none() && c == '{' {
            open_brace = Some(i);
        } else if let Some(start) = open_brace
            && c == '}'
        {
            blocks.push((start, i));
            found_root = false;
            open_brace = None;
        }
    }
    if found_root {
        return Err("This theme's :root block is never closed");
    }
    Ok(blocks)
}

/// Scanner helper function: returns each character and its position if it is not inside comments or quotes
fn code_chars(text: &str) -> Vec<(usize, char)> {
    let mut code = Vec::new();
    let mut in_comment = false;
    let mut in_quotes: Option<char> = None;
    let mut skip_next = false;

    let selected_code = text.char_indices();
    for (i, c) in selected_code {
        if skip_next {
            skip_next = false;
            continue;
        }
        if in_comment {
            if text[i..].starts_with("*/") {
                in_comment = false;
                skip_next = true;
            }
        } else if in_quotes.is_some() {
            if c == '\\' {
                skip_next = true;
            }
            if Some(c) == in_quotes {
                in_quotes = None;
            }
        } else if c == '"' || c == '\'' {
            in_quotes = Some(c);
        } else if text[i..].starts_with("/*") {
            in_comment = true;
            skip_next = true;
        } else {
            code.push((i, c));
        }
    }
    code
}

/// Checks that "--title" is a valid variable name
fn valid_variable(var: &str) -> bool {
    !var.is_empty()
        && var.len() <= 64
        && var.strip_prefix("--").is_some_and(|remain| {
            !remain.is_empty()
                && remain
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        })
}

/// Checks that "rgba(1, 2, 3, 0.5)" is a valid variable value
fn valid_value(val: &str) -> bool {
    !val.is_empty()
        && val.len() <= MAX_VALUE
        && !val.contains([';', '{', '}', '\n', '\r', '\\'])
        && !val.contains("/*")
        && !val.contains("*/")
        && value_end(&format!("{val};")) == Ok(val.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    // a name from the address can't reach a file outside the custom folder
    #[test]
    fn delete_only_takes_valid_names() {
        for bad in ["../../config", "..\\..\\config", "a/b", ""] {
            let error = theme_delete(bad).unwrap_err();
            assert!(error.contains("valid theme name"), "{bad}: {error}");
        }
        assert!(theme_delete("no-such-theme-for-tests").is_err());
    }

    // a rename moves the file as it is, and neither name can leave the custom folder
    #[test]
    fn rename_moves_the_file_and_only_takes_valid_names() {
        for bad in ["../../config", "..\\..\\config", "a/b", ""] {
            let error = theme_rename(bad, "zz-test-moved").unwrap_err();
            assert!(error.contains("valid theme name"), "old {bad}: {error}");
            let error = theme_rename("zz-test-move", bad).unwrap_err();
            assert!(error.contains("valid theme name"), "new {bad}: {error}");
        }

        let from = "static/themes/custom/zz-test-move.css";
        let to = "static/themes/custom/zz-test-moved.css";
        std::fs::write(from, "/* moved */").unwrap();
        let result = theme_rename("zz-test-move", "zz-test-moved");
        let moved = std::fs::read_to_string(to);
        let old_left = std::path::Path::new(from).exists();
        // clean up before checking
        let _ = std::fs::remove_file(from);
        let _ = std::fs::remove_file(to);

        assert_eq!(result, Ok(()));
        assert_eq!(moved.unwrap(), "/* moved */");
        assert!(!old_left);
    }

    #[test]
    fn a_copy_is_kept_before_a_theme_is_replaced_or_deleted() {
        let name = "zz-test-backup-theme";
        let path = format!("static/themes/custom/{name}.css");
        let folder = format!("backups/{name}");
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::write(&path, ":root { --title-size: 1px; }").unwrap();
        let copies = || backups::times(name).len();
        let save = |base, size: &str| {
            let changes = Map::from_iter([("--title-size".to_string(), size.into())]);
            theme_write(base, name, &changes).unwrap();
            copies()
        };
        let made = [
            save(name, "2px"),      // the first save
            save(name, "3px"),      // right after it: no new copy
            save("default", "4px"), // starts again from another theme
        ];
        let deleted = theme_delete(name);
        let after_delete = copies();
        let newest = std::fs::read_to_string(format!("{folder}/{}.css", backups::times(name)[0]));
        // clean up before checking
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_dir_all(&folder);

        assert_eq!(made, [1, 1, 2]);
        assert_eq!(deleted, Ok(()));
        assert_eq!(after_delete, 3);
        assert!(newest.unwrap().contains("4px"));
    }

    #[test]
    fn test_valid_variable() {
        for ok in ["--progress", "--name", "--grad-b2", "--grad_b2", "--title"] {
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
            "url(\"a.png\")",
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
            "\"abc",
            "url(",
            "a)",
            "red\\",
        ] {
            assert!(!valid_value(bad), "{bad:?}");
        }
        // right at the limit: 2000 chars fit, 2001 don't
        assert!(valid_value(&"a".repeat(2000)));
        assert!(!valid_value(&"a".repeat(2001)));
        // ten shadow layers, which 300 chars couldn't hold
        assert!(valid_value(
            &["0px 4px 10px 2px rgba(255, 61, 242, 0.55)"; 10].join(", ")
        ));
    }

    // Each case; the CSS, and where each :root block's { and } are
    fn check_positions(cases: &[(&str, &[(usize, usize)])]) {
        for &(css, expected) in cases {
            assert_eq!(scanner(css), Ok(expected.to_vec()), "{css:?}");
        }
    }

    #[test]
    fn finds_the_root_blocks() {
        check_positions(&[
            (":root { --a: 1px; }", &[(6, 18)]),
            // a rule before :root is skipped
            ("#x { } :root { }", &[(13, 15)]),
            // two blocks, with another rule between them
            (":root { } #x { } :root { }", &[(6, 8), (23, 25)]),
            // none at all
            ("#x { }", &[]),
        ]);
    }

    #[test]
    fn skips_comments() {
        check_positions(&[
            (":root { /* } */ --a: 1px; }", &[(6, 26)]),
            // a commented-out block doesn't count
            ("/* :root { } */ :root { }", &[(22, 24)]),
            ("/* :root { } */ #x { }", &[]),
        ]);
    }

    #[test]
    fn skips_quotes() {
        check_positions(&[
            (":root { --f: \"a } b\"; }", &[(6, 22)]),
            // a ' inside "..." doesn't end the string
            (":root { --f: \"it's\"; --g: 1px; }", &[(6, 31)]),
            // and a " inside '...' doesn't either
            (":root { --f: 'say \"}\" here'; }", &[(6, 29)]),
        ]);
    }

    #[test]
    fn refuses_blocks_that_are_never_closed() {
        for bad in [
            ":root { --a: 1px;",
            // the first one is fine, the second isn't
            ":root { --a: 1px; } :root { --b: 2px;",
            // a } with no { before it
            ":root { --a: 1px; } }",
        ] {
            assert!(scanner(bad).is_err(), "{bad:?}");
        }
    }

    // edit_line tests
    fn check_line(cases: &[(&str, &str, &str, &str)]) {
        for &(css, name, value, expected) in cases {
            assert_eq!(
                edit_line(css, name, value),
                Ok(expected.to_string()),
                "{css:?}, {name:?}, {value:?}"
            );
        }
    }

    // 0.4.1 changed the first one, but in CSS the last one counts
    #[test]
    fn changes_the_last_place_a_setting_is_defined() {
        check_line(&[
            // a second :root block, like Copy CSS adds
            (
                ":root { --a: 1px; }\n#x { }\n:root { --a: 2px; }",
                "--a",
                "9px",
                ":root { --a: 1px; }\n#x { }\n:root { --a: 9px; }",
            ),
            // only in the first block
            (
                ":root { --a: 1px; }\n:root { --b: 2px; }",
                "--a",
                "9px",
                ":root { --a: 9px; }\n:root { --b: 2px; }",
            ),
            // twice in the same block
            (
                ":root { --a: 1px; --a: 2px; }",
                "--a",
                "9px",
                ":root { --a: 1px; --a: 9px; }",
            ),
        ]);
    }

    #[test]
    fn no_extra_semicolon_after_a_comment() {
        check_line(&[(
            ":root { --a: 1px; /* note */ }",
            "--b",
            "9px",
            ":root { --a: 1px; /* note */ --b: 9px; }",
        )]);
    }

    #[test]
    fn replace_value() {
        check_line(&[(":root { --a: 1px; }", "--a", "9px", ":root { --a: 9px; }")])
    }

    #[test]
    fn whole_name_only() {
        check_line(&[(
            ":root { --a-size: 1px; --a: 2px; }",
            "--a",
            "9px",
            ":root { --a-size: 1px; --a: 9px; }",
        )])
    }

    #[test]
    fn comment_after_value() {
        check_line(&[(
            ":root { --a: 1px; /* comment */ }",
            "--a",
            "9px",
            ":root { --a: 9px; /* comment */ }",
        )]);
    }

    #[test]
    fn commented_out() {
        check_line(&[(
            ":root { /* --a: red; */ --a: 1px; }",
            "--a",
            "9px",
            ":root { /* --a: red; */ --a: 9px; }",
        )]);
    }

    #[test]
    fn multi_line() {
        check_line(&[
            (
                ":root {\n   --a: linear-gradient(\n   red,\n   blue);\n   --b: 1px;\n}",
                "--a",
                "9px",
                ":root {\n   --a: 9px;\n   --b: 1px;\n}",
            ),
            (
                ":root {\r\n   --a: 2px;\r\n   --b: 1px;\r\n}",
                "--a",
                "9px",
                ":root {\r\n   --a: 9px;\r\n   --b: 1px;\r\n}",
            ),
        ])
    }

    #[test]
    fn no_semicolon_before_brace() {
        check_line(&[(":root { --a: 1px }", "--a", "9px", ":root { --a: 9px }")]);
    }

    #[test]
    fn add_variable() {
        check_line(&[(
            ":root { --a: 1px; }",
            "--b",
            "9px",
            ":root { --a: 1px; --b: 9px; }",
        )]);
    }

    #[test]
    fn add_multi_line() {
        check_line(&[
            (
                ":root {\n   --a: 1px;\n}",
                "--b",
                "9px",
                ":root {\n   --a: 1px;\n   --b: 9px;\n}",
            ),
            (
                ":root {\r\n   --a: 1px;\r\n}",
                "--b",
                "9px",
                ":root {\r\n   --a: 1px;\r\n   --b: 9px;\r\n}",
            ),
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
            (
                ":root { --a:   1px; }",
                "--a",
                "9px",
                ":root { --a:   9px; }",
            ),
        ]);
    }

    #[test]
    fn no_semicolon_after_value() {
        check_line(&[
            (
                ":root { --a: 1px }",
                "--b",
                "9px",
                ":root { --a: 1px; --b: 9px; }",
            ),
            // multi line
            (
                ":root {\n   --a: 1px\n}",
                "--b",
                "9px",
                ":root {\n   --a: 1px;\n   --b: 9px;\n}",
            ),
        ]);
    }

    #[test]
    fn indented_closing_brace() {
        check_line(&[(
            ":root {\n   --a: 1px;\n   }",
            "--b",
            "9px",
            ":root {\n   --a: 1px;\n   --b: 9px;\n   }",
        )])
    }

    // 0.4.2 changed or added the setting inside @media, where it may not apply
    #[test]
    fn a_root_inside_media_doesnt_count() {
        check_line(&[
            (
                ":root { --a: 1px; }\n@media print { :root { --a: 2px; } }",
                "--a",
                "9px",
                ":root { --a: 9px; }\n@media print { :root { --a: 2px; } }",
            ),
            (
                ":root { --a: 1px; }\n@media print { :root { --a: 2px; } }",
                "--b",
                "9px",
                ":root { --a: 1px; --b: 9px; }\n@media print { :root { --a: 2px; } }",
            ),
        ]);
    }

    // Reading and Writing whole Themes tests
    #[test]
    fn reads_a_theme_by_name() {
        assert!(theme_text("default").is_ok());
        // not a theme
        assert!(theme_text("no-such-theme").is_err());
        // not a safe name: must never be turned into a path
        assert!(theme_text("../config").is_err());
    }

    // the changes, the way the page sends them
    fn changes(json: serde_json::Value) -> Map<String, Value> {
        json.as_object().unwrap().clone()
    }

    #[test]
    fn saves_a_custom_theme() {
        let path = "static/themes/custom/zz-test-save.css";
        let result = theme_write(
            "default",
            "zz-test-save",
            &changes(serde_json::json!({ "--title-size": "40px" })),
        );
        let saved = std::fs::read_to_string(path);
        // clean up before checking
        let _ = std::fs::remove_file(path);

        assert_eq!(result, Ok(()));
        let saved = saved.unwrap();
        assert!(saved.contains("--title-size: 40px"), "{saved}");
        // everything else is the original theme
        let original = theme_text("default").unwrap();
        assert_eq!(saved.lines().count(), original.lines().count());
    }

    #[test]
    fn refuses_bad_saves_without_writing_anything() {
        let ok = changes(serde_json::json!({ "--title-size": "40px" }));
        for (base, new_name, changes, why) in [
            (
                "default",
                "../zz-test-escape",
                ok.clone(),
                "unsafe new name",
            ),
            (
                "no-such-theme",
                "zz-test-refused",
                ok.clone(),
                "base theme doesn't exist",
            ),
            (
                "default",
                "zz-test-refused",
                changes(serde_json::json!({ "title-size": "40px" })),
                "not a variable name",
            ),
            (
                "default",
                "zz-test-refused",
                changes(serde_json::json!({ "--title-size": "red } body {" })),
                "value breaks the file",
            ),
            (
                "default",
                "zz-test-refused",
                changes(serde_json::json!({ "--title-size": 40 })),
                "value isn't text",
            ),
        ] {
            assert!(theme_write(base, new_name, &changes).is_err(), "{why}");
        }
        assert!(!std::path::Path::new("static/themes/custom/zz-test-refused.css").exists());
        assert!(!std::path::Path::new("static/themes/zz-test-escape.css").exists());
    }

    // 0.5.6 put the whole value in the message, which is thousands of characters for a long list of shadows
    #[test]
    fn a_refused_value_is_named_by_its_setting() {
        let shadows = ["0px 4px 10px 2px rgba(255, 61, 242, 0.55)"; 60].join(", ");
        for (value, why) in [
            (shadows.as_str(), "too long"),
            ("red } body {", "can't be saved"),
        ] {
            let message = theme_write(
                "default",
                "zz-test-refused-value",
                &changes(serde_json::json!({ "--artwork-shadow": value })),
            )
            .unwrap_err();
            assert!(message.contains("--artwork-shadow"), "{message}");
            assert!(message.contains(why), "{message}");
            assert!(!message.contains(value), "{message}");
            // the editor shows it as it is
            assert!(message.ends_with('.'), "{message}");
        }
    }

    // 0.4.0: eq and time have no :root block, so saving them failed (time has one now)
    #[test]
    fn adds_root_if_missing() {
        let path = "static/themes/custom/zz-test-no-root.css";
        let result = theme_write(
            "eq",
            "zz-test-no-root",
            &changes(serde_json::json!({ "--title-size": "40px", "--text": "#ffffff" })),
        );
        let saved = std::fs::read_to_string(path);
        // clean up before checking
        let _ = std::fs::remove_file(path);

        assert_eq!(result, Ok(()));
        let saved = saved.unwrap();
        // the original theme comes first, unchanged
        let original = theme_text("eq").unwrap();
        assert!(saved.starts_with(&original), "{saved:?}");
        // then the new block, on its own lines and indented
        let added: Vec<&str> = saved[original.len()..].lines().map(str::trim_end).collect();
        assert!(added.contains(&":root {"), "{added:?}");
        assert!(added.contains(&"    --title-size: 40px;"), "{added:?}");
        assert!(added.contains(&"    --text: #ffffff;"), "{added:?}");
        // one kind of line break throughout
        if original.contains("\r\n") {
            assert_eq!(saved.matches('\n').count(), saved.matches("\r\n").count());
        }
    }

    // 0.4.1: a theme with :root only in a comment couldn't be saved
    #[test]
    fn a_root_in_a_comment_doesnt_count() {
        let base = "static/themes/custom/zz-test-comment-base.css";
        let path = "static/themes/custom/zz-test-comment.css";
        std::fs::write(base, "/* no :root here */\n#title { color: red; }\n").unwrap();
        let result = theme_write(
            "zz-test-comment-base",
            "zz-test-comment",
            &changes(serde_json::json!({ "--title-size": "40px" })),
        );
        let saved = std::fs::read_to_string(path);
        // clean up before checking
        let _ = std::fs::remove_file(base);
        let _ = std::fs::remove_file(path);

        assert_eq!(result, Ok(()));
        assert_eq!(
            saved.unwrap(),
            "/* no :root here */\n#title { color: red; }\n:root {\n    --title-size: 40px;\n}\n"
        );
    }

    #[test]
    fn wrong_variable_name() {
        check_line(&[(
            ":root { --a--b: 1px; --b: 2px; }",
            "--b",
            "5px",
            ":root { --a--b: 1px; --b: 5px; }",
        )]);
    }

    #[test]
    fn value_ends_at_the_right_semicolon() {
        check_line(&[
            (
                r#":root { --a: url("data:image/png;base64,AAA"); --b: 1px; }"#,
                "--a",
                "9px",
                ":root { --a: 9px; --b: 1px; }",
            ),
            (
                ":root { --a: url(data:image/png;base64,AAA); --b: 1px; }",
                "--a",
                "9px",
                ":root { --a: 9px; --b: 1px; }",
            ),
            (
                ":root { --a: 1px /* old; 2px */; --b: 1px; }",
                "--a",
                "9px",
                ":root { --a: 9px; --b: 1px; }",
            ),
            (
                r#":root { --a: "Segoe UI" }"#,
                "--a",
                "9px",
                ":root { --a: 9px }",
            ),
        ])
    }

    #[test]
    fn escaped_quotes_dont_end_the_string() {
        check_line(&[
            (
                r#":root { --a: "it\"s"; --b: 1px; }"#,
                "--a",
                "9px",
                ":root { --a: 9px; --b: 1px; }",
            ),
            (
                r#":root { --a: "x\"; y\"z"; --b: 1px; }"#,
                "--a",
                "9px",
                ":root { --a: 9px; --b: 1px; }",
            ),
            // the other kind of quote, and changing the setting next to it
            (
                r#":root { --b: 1px; --a: 'a\'b'; }"#,
                "--b",
                "9px",
                r#":root { --b: 9px; --a: 'a\'b'; }"#,
            ),
        ]);
    }

    #[test]
    fn refuses_a_value_with_unmatched_brackets() {
        for css in [
            ":root { --a: 1px); --b: 2px; --c: 3px; }",
            ":root { --a: url(x; --b: 2px; --c: 3px; }",
        ] {
            assert!(edit_line(css, "--a", "9px").is_err(), "{css:?}");
        }
    }
}
