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
    if !update.overwrite && themes::device_name(&update.new_name) {
        return (
            StatusCode::BAD_REQUEST,
            format!(
                "\"{}\" is a reserved device name. Pick another name",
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

    // 0.4.1 let a new theme be called "con", which some PCs can't save
    #[test]
    fn device_names_are_refused_for_new_themes_only() {
        let save = |overwrite| {
            let update = ThemeUpdate {
                // no such theme, so nothing is ever written
                base: "no-such-theme".into(),
                new_name: "CON".into(),
                changes: Map::new(),
                overwrite,
            };
            tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap()
                .block_on(async {
                    let response = save_theme(Json(update)).await;
                    let body = axum::body::to_bytes(response.into_body(), 1000).await;
                    String::from_utf8(body.unwrap().to_vec()).unwrap()
                })
        };
        // Save As: refused because of the name
        assert!(save(false).contains("CON"), "{}", save(false));
        // Save on a theme that already has the name: gets past that check
        assert!(save(true).contains("no-such-theme"), "{}", save(true));
    }
}
