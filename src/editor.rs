// The editor's API, used by the theme editor

use crate::theme_file::{theme_exists, theme_write};
use crate::themes;
use axum::{Json, http::StatusCode, response::IntoResponse, response::Response};
use serde::Deserialize;
use serde_json::{Map, Value, json};

#[derive(Deserialize)]
pub(crate) struct ThemeUpdate {
    base: String,
    new_name: String,
    changes: Map<String, Value>,
    #[serde(default)]
    overwrite: bool,
}

/// PUT /themes/custom
pub async fn save_theme(Json(update): Json<ThemeUpdate>) -> Response {
    if included_theme(&update.new_name) {
        return (
            StatusCode::BAD_REQUEST,
            format!(
                "\"{}\" is an included theme. Pick another name",
                update.new_name
            ),
        )
            .into_response();
    }
    if !update.overwrite && theme_exists(&update.new_name) {
        return (StatusCode::CONFLICT, "Theme already exists").into_response();
    }
    match theme_write(&update.base, &update.new_name, &update.changes) {
        Ok(()) => Json(json!({ "saved": update.new_name })).into_response(),
        Err(message) => (StatusCode::BAD_REQUEST, message).into_response(),
    }
}

fn included_theme(theme_name: &str) -> bool {
    for folder in themes::folders() {
        if folder == "custom" {
            continue;
        }
        if themes::list(&folder)
            .iter()
            .any(|t| t.eq_ignore_ascii_case(theme_name))
        {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn included_themes_cant_be_saved_over() {
        // themes that come with the app
        assert!(included_theme("neon"));
        assert!(included_theme("NEON"));
        assert!(included_theme("default"));
        // not a theme at all
        assert!(!included_theme("no-such-theme"));
    }
}
