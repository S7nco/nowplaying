fn main() {
    // GitHub builds the releases, so a build made anywhere else gets the dev icon
    println!("cargo:rerun-if-env-changed=GITHUB_ACTIONS");
    println!("cargo:rerun-if-changed=icon.ico");
    println!("cargo:rerun-if-changed=icon-dev.ico");
    let released = std::env::var("GITHUB_ACTIONS").is_ok();
    let icon = if released { "icon.ico" } else { "icon-dev.ico" };

    if std::env::var("CARGO_CFG_TARGET_OS").unwrap() == "windows" {
        let mut res = winresource::WindowsResource::new();
        res.set_icon(icon);
        res.compile().unwrap();
    }
}
