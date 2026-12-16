// The editor's API, used by the theme editor

use crate::theme_file::{theme_delete, theme_exists, theme_write};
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

/// DELETE /themes/custom/{theme_name}
pub async fn delete_theme(
    axum::extract::Path(theme_name): axum::extract::Path<String>,
) -> Response {
    if !themes::valid_name(&theme_name) {
        return (StatusCode::BAD_REQUEST, "Invalid theme name").into_response();
    }
    if included_theme(&theme_name) {
        return (
            StatusCode::BAD_REQUEST,
            format!(
                "\"{}\" is an included theme. You can't delete it",
                theme_name
            ),
        )
            .into_response();
    }
    if !theme_exists(&theme_name) {
        return (
            StatusCode::NOT_FOUND,
            format!("No custom theme called \"{}\" exists", theme_name),
        )
            .into_response();
    }
    match theme_delete(&theme_name) {
        Ok(()) => {
            crate::favorites::set_one(&theme_name, false);
            Json(json!({ "deleted": theme_name })).into_response()
        }
        Err(message) => (StatusCode::INTERNAL_SERVER_ERROR, message).into_response(),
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

    // Deleting removes a file, so only an existing custom theme, by a valid name, may go
    #[test]
    fn delete_refuses_bad_included_and_missing_names() {
        let delete = |name: &str| {
            tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap()
                .block_on(async {
                    let response = delete_theme(axum::extract::Path(name.to_string())).await;
                    let status = response.status();
                    let body = axum::body::to_bytes(response.into_body(), 1000).await;
                    (status, String::from_utf8(body.unwrap().to_vec()).unwrap())
                })
        };
        // a path out of the custom folder
        let (status, body) = delete("../../config");
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        // an included theme, in any capitalization
        let (status, body) = delete("NEON");
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        assert!(body.contains("included"), "{body}");
        // a custom theme that doesn't exist: nothing to delete
        let (status, body) = delete("no-such-theme-for-tests");
        assert!(!status.is_success(), "{body}");
        assert!(body.contains("no-such-theme-for-tests"), "{body}");
    }
}
