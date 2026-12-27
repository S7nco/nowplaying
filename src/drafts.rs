// Drafts: unsaved work in the Theme Editor, kept by its auto save in case the page or the PC closes.
// One per theme, in backups/<theme>.draft.json. The theme itself only changes when it's saved

use crate::themes;
use axum::extract::Path;
use axum::{Json, http::StatusCode, response::IntoResponse, response::Response};
use serde_json::{Value, json};
use std::io::Result;
use std::time::UNIX_EPOCH;

/// The editor sends a draft this many seconds after a change
const WAIT: u32 = 30;

fn file(theme: &str) -> String {
    format!("backups/{theme}.draft.json")
}

/// When the draft was made (in seconds since 1970), and its changes as the editor sent them
fn read(theme: &str) -> Option<(u64, String)> {
    if !themes::valid_name(theme) {
        return None;
    }
    let changes = std::fs::read_to_string(file(theme)).ok()?;
    let made = std::fs::metadata(file(theme)).ok()?.modified().ok()?;
    Some((made.duration_since(UNIX_EPOCH).ok()?.as_secs(), changes))
}

/// Keeps the changes as the theme's draft, instead of the one before. No changes removes it
fn write(theme: &str, changes: &str) -> Result<()> {
    if changes.is_empty() {
        remove(theme);
        return Ok(());
    }
    std::fs::create_dir_all("backups")?;
    crate::files::write_atomic(&file(theme), changes.as_bytes())
}

/// For a theme that was saved, deleted or restored. The caller must check that the name is valid
pub fn remove(theme: &str) {
    let _ = std::fs::remove_file(file(theme)); // most themes have none
}

/// Moves the draft along when its theme gets a new name
pub fn rename(old: &str, new: &str) {
    remove(new); // left from an older theme with that name
    let _ = std::fs::rename(file(old), file(new));
}

/// GET /drafts/{theme_name}: the draft, if there is one, and how long the editor waits
/// before it auto saves (0 when that's switched off in Settings)
pub async fn get_draft(Path(theme_name): Path<String>) -> Json<Value> {
    let (time, changes) = read(&theme_name).unzip();
    let wait = if crate::config::get().autosave {
        WAIT
    } else {
        0
    };
    Json(json!({ "wait": wait, "time": time, "changes": changes }))
}

/// PUT /drafts/{theme_name}: the changes as text, or nothing to remove the draft
pub async fn put_draft(Path(theme_name): Path<String>, changes: String) -> Response {
    if !themes::valid_name(&theme_name) {
        return (
            StatusCode::BAD_REQUEST,
            format!("\"{theme_name}\" is not a valid theme name."),
        )
            .into_response();
    }
    match write(&theme_name, &changes) {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_theme_has_one_draft_until_it_is_removed() {
        let (theme, renamed) = ("zz-test-draft", "zz-test-draft-renamed");
        let changes = |theme| read(theme).map(|(_, changes)| changes);
        write(theme, "first").unwrap();
        write(theme, "second").unwrap();
        let kept = changes(theme);
        // a draft isn't a copy to restore
        let copies = crate::backups::times(theme).len();
        let listed = crate::backups::all_themes().contains(&theme.to_string());

        write(renamed, "from an older theme").unwrap();
        rename(theme, renamed);
        let moved = (changes(theme), changes(renamed));
        write(renamed, "").unwrap();
        let gone = changes(renamed);
        // renaming a theme without a draft doesn't leave it an old one
        write(renamed, "from an older theme").unwrap();
        rename(theme, renamed);
        let none = changes(renamed);

        assert_eq!(kept.as_deref(), Some("second"));
        assert_eq!((copies, listed), (0, false));
        assert_eq!(moved, (None, Some("second".to_string())));
        assert_eq!(gone, None);
        assert_eq!(none, None);
        assert_eq!(changes("../config"), None);
    }
}
