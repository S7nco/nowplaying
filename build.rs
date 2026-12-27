fn main() {
    // GitHub builds the releases, so a build made anywhere else gets the dev icon
    println!("cargo:rerun-if-env-changed=GITHUB_ACTIONS");
    println!("cargo:rerun-if-changed=icon.ico");
    println!("cargo:rerun-if-changed=icon-dev.ico");
    let released = std::env::var("GITHUB_ACTIONS").is_ok();
    let icon = if released { "icon.ico" } else { "icon-dev.ico" };

    let windows = tauri_build::WindowsAttributes::new().window_icon_path(icon);
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows)).unwrap();
}
