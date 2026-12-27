// The editor's API, used by the theme editor

use crate::theme_file::{theme_delete, theme_exists, theme_import, theme_rename, theme_write};
use crate::{backups, drafts, themes};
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
                "\"{}\" is an included theme. Pick another name.",
                update.new_name
            ),
        )
            .into_response();
    }
    if !update.overwrite && themes::device_name(&update.new_name) {
        return (
            StatusCode::BAD_REQUEST,
            format!(
                "\"{}\" is a reserved device name. Pick another name.",
                update.new_name
            ),
        )
            .into_response();
    }
    if !update.overwrite && theme_exists(&update.new_name) {
        return (
            StatusCode::CONFLICT,
            format!(
                "A custom theme called \"{}\" already exists.",
                update.new_name
            ),
        )
            .into_response();
    }
    match theme_write(&update.base, &update.new_name, &update.changes) {
        Ok(()) => {
            // the work is in the theme now
            drafts::remove(&update.base);
            drafts::remove(&update.new_name);
            Json(json!({ "saved": update.new_name })).into_response()
        }
        Err(message) => (StatusCode::BAD_REQUEST, message).into_response(),
    }
}

/// POST /themes/custom/{theme_name}/delete
pub async fn delete_theme(
    axum::extract::Path(theme_name): axum::extract::Path<String>,
) -> Response {
    if let Some(refusal) = check_own_theme(&theme_name, "delete") {
        return refusal;
    }
    match theme_delete(&theme_name) {
        Ok(()) => {
            drafts::remove(&theme_name);
            crate::favorites::set_one(&theme_name, false);
            Json(json!({ "deleted": theme_name })).into_response()
        }
        Err(message) => (StatusCode::INTERNAL_SERVER_ERROR, message).into_response(),
    }
}

#[derive(Deserialize)]
pub(crate) struct RenameRequest {
    new_name: String,
}

/// POST /themes/custom/{theme_name}/rename
pub async fn rename_theme(
    axum::extract::Path(theme_name): axum::extract::Path<String>,
    Json(rename): Json<RenameRequest>,
) -> Response {
    if let Some(refusal) = check_own_theme(&theme_name, "rename") {
        return refusal;
    }
    if let Some(refusal) = check_new_name(&rename.new_name) {
        return refusal;
    }
    match theme_rename(&theme_name, &rename.new_name) {
        Ok(()) => {
            drafts::rename(&theme_name, &rename.new_name);
            if crate::favorites::get().contains(&theme_name) {
                // set the old name to false, the new name to true
                crate::favorites::set_one(&theme_name, false);
                crate::favorites::set_one(&rename.new_name, true);
            }
            Json(json!({ "renamed": rename.new_name })).into_response()
        }
        Err(message) => (StatusCode::INTERNAL_SERVER_ERROR, message).into_response(),
    }
}

/// POST /themes/custom/{theme_name}/import: the theme's CSS, as it is in the file
pub async fn import_theme(
    axum::extract::Path(theme_name): axum::extract::Path<String>,
    css: String,
) -> Response {
    if let Some(refusal) = check_new_name(&theme_name) {
        return refusal;
    }
    match theme_import(&theme_name, &css) {
        Ok(()) => {
            drafts::remove(&theme_name); // left from an older theme with that name
            Json(json!({ "imported": theme_name })).into_response()
        }
        Err(message) => (StatusCode::BAD_REQUEST, message).into_response(),
    }
}

/// GET /backups: the themes that have copies, with the time of each copy, the newest first
pub async fn get_backups() -> Json<Value> {
    let list = backups::all_themes()
        .into_iter()
        .map(|theme| json!({ "times": backups::times(&theme), "theme": theme }))
        .collect();
    Json(Value::Array(list))
}

#[derive(Deserialize)]
pub(crate) struct RestoreRequest {
    time: u64,
}

/// POST /backups/{theme_name}/restore
pub async fn restore_theme(
    axum::extract::Path(theme_name): axum::extract::Path<String>,
    Json(restore): Json<RestoreRequest>,
) -> Response {
    // an included theme can have the name by now, if it came with an update
    if !themes::valid_name(&theme_name) || included_theme(&theme_name) {
        return (
            StatusCode::BAD_REQUEST,
            format!("\"{theme_name}\" can't be the name of a custom theme."),
        )
            .into_response();
    }
    if !backups::times(&theme_name).contains(&restore.time) {
        return (
            StatusCode::NOT_FOUND,
            format!("That copy of \"{theme_name}\" isn't there anymore."),
        )
            .into_response();
    }
    match backups::restore(&theme_name, restore.time) {
        Ok(()) => {
            drafts::remove(&theme_name);
            Json(json!({ "restored": theme_name })).into_response()
        }
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

/// Is this the name of a theme that comes with the app? Capitals don't matter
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

/// Why this custom theme can't be deleted or renamed, as the answer to send back.
/// None if it can. `action` is "delete" or "rename", for the message
fn check_own_theme(name: &str, action: &str) -> Option<Response> {
    if !themes::valid_name(name) {
        return Some(
            (
                StatusCode::BAD_REQUEST,
                format!("\"{name}\" is not a valid theme name."),
            )
                .into_response(),
        );
    }
    if included_theme(name) {
        return Some(
            (
                StatusCode::BAD_REQUEST,
                format!("\"{}\" is an included theme. You can't {action} it.", name),
            )
                .into_response(),
        );
    }
    if !theme_exists(name) {
        return Some(
            (
                StatusCode::NOT_FOUND,
                format!("No custom theme called \"{}\" exists.", name),
            )
                .into_response(),
        );
    }
    None
}

/// Why a theme can't get this new name, as the answer to send back. None if it can
fn check_new_name(name: &str) -> Option<Response> {
    if !themes::valid_name(name) {
        return Some(
            (
                StatusCode::BAD_REQUEST,
                format!("\"{}\" is not a valid theme name.", name),
            )
                .into_response(),
        );
    }
    if included_theme(name) {
        return Some(
            (
                StatusCode::BAD_REQUEST,
                format!(
                    "\"{}\" is the name of an included theme. Pick another name.",
                    name
                ),
            )
                .into_response(),
        );
    }
    if themes::device_name(name) {
        return Some(
            (
                StatusCode::BAD_REQUEST,
                format!("\"{}\" is a reserved device name. Pick another name.", name),
            )
                .into_response(),
        );
    }
    if theme_exists(name) {
        return Some(
            (
                StatusCode::CONFLICT,
                format!("A custom theme called \"{}\" already exists.", name),
            )
                .into_response(),
        );
    }
    None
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

    // Renaming moves a file, and on Windows a move replaces whatever is there,
    // so every bad rename must be refused before any file is touched
    #[test]
    fn rename_refuses_bad_included_missing_device_and_taken_names() {
        let rename = |old: &str, new: &str| {
            tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap()
                .block_on(async {
                    let request = RenameRequest {
                        new_name: new.to_string(),
                    };
                    let response =
                        rename_theme(axum::extract::Path(old.to_string()), Json(request)).await;
                    let status = response.status();
                    let body = axum::body::to_bytes(response.into_body(), 1000).await;
                    (status, String::from_utf8(body.unwrap().to_vec()).unwrap())
                })
        };
        let a = "static/themes/custom/zz-test-rename-a.css";
        let b = "static/themes/custom/zz-test-rename-b.css";
        let c = "static/themes/custom/zz-test-rename-c.css";
        let con = "static/themes/custom/CON.css";
        std::fs::write(a, "/* a */").unwrap();
        std::fs::write(b, "/* b */").unwrap();

        let results = [
            ("bad old name", rename("../../config", "zz-test-rename-c")),
            (
                "bad new name",
                rename("zz-test-rename-a", "../zz-test-escape"),
            ),
            ("included old name", rename("NEON", "zz-test-rename-c")),
            ("included new name", rename("zz-test-rename-a", "Neon")),
            (
                "missing old theme",
                rename("no-such-theme-for-tests", "zz-test-rename-c"),
            ),
            ("device name", rename("zz-test-rename-a", "CON")),
            (
                "taken new name",
                rename("zz-test-rename-a", "zz-test-rename-b"),
            ),
        ];
        let a_text = std::fs::read_to_string(a);
        let b_text = std::fs::read_to_string(b);
        let c_made = std::path::Path::new(c).exists();
        let con_made = std::path::Path::new(con).exists();
        // clean up before checking
        for path in [a, b, c, con] {
            let _ = std::fs::remove_file(path);
        }

        for (why, (status, body)) in &results {
            assert!(status.is_client_error(), "{why}: {status} {body}");
        }
        assert_eq!(results[4].1.0, StatusCode::NOT_FOUND, "missing old theme");
        assert_eq!(results[6].1.0, StatusCode::CONFLICT, "taken new name");
        // both themes are exactly as they were, and nothing new was made
        assert_eq!(a_text.unwrap(), "/* a */");
        assert_eq!(b_text.unwrap(), "/* b */");
        assert!(!c_made && !con_made);
    }

    #[test]
    fn import_keeps_the_file_as_it_is_and_refuses_what_is_not_a_theme() {
        let import = |name: &str, css: &str| {
            let answer = import_theme(axum::extract::Path(name.to_string()), css.to_string());
            tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap()
                .block_on(answer)
                .status()
        };
        let name = "zz-test-import";
        let path = |name: &str| format!("static/themes/custom/{name}.css");
        let css = "/* mine */\r\n:root { --title-size: 20px }\r\n#title::before { content: \"}\" }";
        let made = import(name, css);
        let text = std::fs::read_to_string(path(name));
        let again = import(name, "body {}");
        let kept = std::fs::read_to_string(path(name));
        let _ = std::fs::remove_file(path(name));

        let bad = "zz-test-import-bad";
        let refused = [
            ("a bad name", import("not a name", css)),
            ("an included name", import("Neon", css)),
            ("a device name", import("CON", css)),
            ("an empty file", import(bad, "")),
            ("only a comment", import(bad, "/* { */")),
            ("a picture", import(bad, "PNG\0{}")),
            ("a web page", import(bad, "\n<style>:root {}</style>")),
            ("a block that's never closed", import(bad, ":root { ")),
        ];
        let bad_made = std::fs::remove_file(path(bad)).is_ok();

        assert_eq!(made, StatusCode::OK);
        assert_eq!(text.unwrap(), css);
        assert_eq!(again, StatusCode::CONFLICT);
        assert_eq!(kept.unwrap(), css);
        for (why, status) in refused {
            assert_eq!(status, StatusCode::BAD_REQUEST, "{why}");
        }
        assert!(!bad_made);
    }

    #[test]
    fn saving_or_deleting_a_theme_removes_its_draft() {
        let theme = "zz-test-draft-save";
        let path = format!("static/themes/custom/{theme}.css");
        let run = |answer: std::pin::Pin<Box<dyn Future<Output = Response>>>| {
            tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap()
                .block_on(answer)
                .status()
        };
        let draft = || {
            let put = drafts::put_draft(axum::extract::Path(theme.into()), "{}".into());
            assert_eq!(run(Box::pin(put)), StatusCode::NO_CONTENT);
        };
        let exists = || std::path::Path::new(&format!("backups/{theme}.draft.json")).exists();

        std::fs::write(&path, ":root {\n}\n").unwrap();
        draft();
        let before = exists();
        let saved = run(Box::pin(save_theme(Json(ThemeUpdate {
            base: theme.into(),
            new_name: theme.into(),
            changes: Map::new(),
            overwrite: true,
        }))));
        let after_save = exists();
        draft();
        let deleted = run(Box::pin(delete_theme(axum::extract::Path(theme.into()))));
        let after_delete = exists();
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_dir_all(format!("backups/{theme}"));

        assert_eq!((saved, deleted), (StatusCode::OK, StatusCode::OK));
        assert!(before && !after_save && !after_delete);
    }

    #[test]
    fn restore_refuses_bad_and_included_names_and_missing_copies() {
        for (name, expected) in [
            ("not a name", StatusCode::BAD_REQUEST),
            ("NEON", StatusCode::BAD_REQUEST),
            ("no-such-theme-for-tests", StatusCode::NOT_FOUND),
        ] {
            let answer = restore_theme(
                axum::extract::Path(name.to_string()),
                Json(RestoreRequest { time: 1 }),
            );
            let status = tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap()
                .block_on(answer)
                .status();
            assert_eq!(status, expected, "{name}");
        }
    }

    // The editor shows these messages as they are, so every refusal says which
    // theme it's about and ends with a period, whichever action was refused
    #[test]
    fn refusals_name_the_theme_and_end_with_a_period() {
        use axum::extract::Path;
        let mine = "static/themes/custom/zz-test-refusal.css";
        std::fs::write(mine, "/* mine */").unwrap();
        let rename = |old: &str, new: &str| {
            let request = RenameRequest {
                new_name: new.to_string(),
            };
            rename_theme(Path(old.to_string()), Json(request))
        };
        // only names that are refused, so Save never writes a file
        let save_as = |new: &str| {
            save_theme(Json(ThemeUpdate {
                base: "default".into(),
                new_name: new.into(),
                changes: Map::new(),
                overwrite: false,
            }))
        };

        let answers = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(async {
                let responses = [
                    (
                        "../../config",
                        delete_theme(Path("../../config".into())).await,
                    ),
                    ("NEON", delete_theme(Path("NEON".into())).await),
                    (
                        "no-such-theme",
                        delete_theme(Path("no-such-theme".into())).await,
                    ),
                    ("../../config", rename("../../config", "zz-test-x").await),
                    ("NEON", rename("NEON", "zz-test-x").await),
                    ("no-such-theme", rename("no-such-theme", "zz-test-x").await),
                    (
                        "../zz-escape",
                        rename("zz-test-refusal", "../zz-escape").await,
                    ),
                    ("Neon", rename("zz-test-refusal", "Neon").await),
                    ("CON", rename("zz-test-refusal", "CON").await),
                    (
                        "zz-test-refusal",
                        rename("zz-test-refusal", "zz-test-refusal").await,
                    ),
                    ("Neon", save_as("Neon").await),
                    ("CON", save_as("CON").await),
                    ("zz-test-refusal", save_as("zz-test-refusal").await),
                ];
                let mut answers = Vec::new();
                for (name, response) in responses {
                    let status = response.status();
                    let body = axum::body::to_bytes(response.into_body(), 1000).await;
                    answers.push((
                        name,
                        status,
                        String::from_utf8(body.unwrap().to_vec()).unwrap(),
                    ));
                }
                answers
            });
        // clean up before checking
        let _ = std::fs::remove_file(mine);

        for (name, status, body) in answers {
            assert!(status.is_client_error(), "{name}: {status} {body}");
            assert!(body.contains(&format!("\"{name}\"")), "{name}: {body}");
            assert!(body.ends_with('.'), "{name}: {body}");
        }
    }
}
