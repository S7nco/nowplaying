// People's own fonts: the font files in static/fonts/custom, ready for any theme to use by name.
// The overlay loads them from /fonts.css, and the Theme Editor lists the names it finds there

use axum::http::header;
use axum::response::IntoResponse;
use std::path::Path;

const FOLDER: &str = "static/fonts/custom";

/// GET /fonts.css: an @font-face rule for each file. The browser only downloads the ones a theme uses
pub(crate) async fn get_fonts() -> impl IntoResponse {
    let mut files = Vec::new();
    find(Path::new(FOLDER), "", 3, &mut files);
    files.sort();
    let css: String = files.iter().filter_map(|file| rule(file)).collect();
    ([(header::CONTENT_TYPE, "text/css; charset=utf-8")], css)
}

/// The font files in a folder and the folders in it, since a downloaded font often comes in one of its own
fn find(folder: &Path, inside: &str, deeper: u32, files: &mut Vec<String>) {
    let Ok(dir) = std::fs::read_dir(folder) else {
        return;
    };
    for entry in dir.flatten() {
        let name = format!("{inside}{}", entry.file_name().to_string_lossy());
        if entry.file_type().is_ok_and(|t| t.is_dir()) {
            if deeper > 0 {
                find(&entry.path(), &format!("{name}/"), deeper - 1, files);
            }
        } else if is_font(&name) {
            files.push(name);
        }
    }
}

fn is_font(file: &str) -> bool {
    let ending = file
        .rsplit_once('.')
        .map(|(_, ending)| ending.to_lowercase());
    matches!(ending.as_deref(), Some("ttf" | "otf" | "woff" | "woff2"))
}

/// The @font-face rule for one file, or None if its name has nothing to call the font by
fn rule(file: &str) -> Option<String> {
    let name = file.rsplit('/').next()?.rsplit_once('.')?.0;
    let (family, weight, style) = describe(name);
    if family.is_empty() {
        return None;
    }
    // only plain characters stay as they are in the address, so no file name can break the rule
    let address: String = file
        .bytes()
        .map(|b| match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'/' => {
                char::from(b).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect();
    Some(format!(
        "@font-face {{ font-family: \"{family}\"; src: url(\"/fonts/custom/{address}\"); \
         font-weight: {weight}; font-style: {style}; font-display: swap; }}\n"
    ))
}

/// A font's name, weight and style from its file name: "Open_Sans-BoldItalic" is Open Sans, 700, italic.
/// Files of the same family get the same name, so the font weight settings pick between them
fn describe(name: &str) -> (String, &'static str, &'static str) {
    let mut parts: Vec<&str> = name.split('-').collect();
    let mut weight = "400";
    let mut style = "normal";
    // the last parts that are words for a weight or style. The first part is always the name
    while parts.len() > 1 {
        let part = parts[parts.len() - 1].to_lowercase();
        let word = part.trim_end_matches("italic").trim_end_matches("oblique");
        let Some(found) = weight_of(word) else {
            break;
        };
        if word != part {
            style = "italic";
        }
        if !word.is_empty() {
            weight = found;
        }
        parts.pop();
    }
    // letters, numbers, spaces and - only: the name goes into CSS and into theme files
    let family: String = parts
        .join("-")
        .chars()
        .map(|c| if c == '_' { ' ' } else { c })
        .filter(|c| c.is_alphanumeric() || *c == ' ' || *c == '-')
        .collect();
    (family.trim().to_string(), weight, style)
}

/// The weight a word in a file name stands for. A variable font has them all
fn weight_of(word: &str) -> Option<&'static str> {
    if word.starts_with("variablefont") {
        return Some("100 900");
    }
    Some(match word {
        "thin" => "100",
        "extralight" | "ultralight" => "200",
        "light" => "300",
        "" | "regular" | "normal" | "book" => "400",
        "medium" => "500",
        "semibold" | "demibold" => "600",
        "bold" => "700",
        "extrabold" | "ultrabold" => "800",
        "black" | "heavy" => "900",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_names_give_the_name_weight_and_style() {
        for (file, family, weight, style) in [
            ("VT323-Regular", "VT323", "400", "normal"),
            ("Open_Sans-BoldItalic", "Open Sans", "700", "italic"),
            ("Rajdhani-SemiBold", "Rajdhani", "600", "normal"),
            ("Inter-VariableFont_opsz,wght", "Inter", "100 900", "normal"),
            (
                "Inter-Italic-VariableFont_wght",
                "Inter",
                "100 900",
                "italic",
            ),
            ("My Font", "My Font", "400", "normal"),
            // not words for a weight, so they're part of the name
            ("PIXEL-LOVE", "PIXEL-LOVE", "400", "normal"),
            // the first part is the name, even when it's such a word
            ("Bold", "Bold", "400", "normal"),
            ("cool font (1)", "cool font 1", "400", "normal"),
        ] {
            let found = describe(file);
            assert_eq!(found, (family.to_string(), weight, style), "{file}");
        }
    }

    #[test]
    fn a_file_name_cannot_break_the_css() {
        let css = rule("My Fonts/a\"; } body { x (é).ttf").unwrap();
        assert!(css.contains("font-family: \"a  body  x é\";"), "{css}");
        assert!(
            css.contains("url(\"/fonts/custom/My%20Fonts/a%22%3B%20%7D%20body%20%7B%20x%20%28%C3%A9%29.ttf\")"),
            "{css}"
        );
        // nothing left to call it by
        assert_eq!(rule("(!).ttf"), None);
    }

    #[test]
    fn only_font_files_count() {
        for font in ["a.ttf", "a.OTF", "a.woff", "folder/a.woff2"] {
            assert!(is_font(font), "{font}");
        }
        for other in ["README.txt", "a.zip", "a.ttf.txt", "ttf"] {
            assert!(!is_font(other), "{other}");
        }
    }
}
