// The editor's API, used by the theme editor

use crate::theme_file::{theme_exists, theme_write};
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
    if !update.overwrite && theme_exists(&update.new_name) {
        return (StatusCode::CONFLICT, "Theme already exists").into_response();
    }
    match theme_write(&update.base, &update.new_name, &update.changes) {
        Ok(()) => Json(json!({ "saved": update.new_name })).into_response(),
        Err(message) => (StatusCode::BAD_REQUEST, message).into_response(),
    }
}
