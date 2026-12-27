// Copies of people's own themes, made before a save or a delete changes them.
// They are in backups/<theme>/<time>.css, where the time is in seconds since 1970

use std::io::Result;
use std::time::{SystemTime, UNIX_EPOCH};

/// The most copies of one theme
const KEEP: usize = 10;
/// Saving again within this many seconds of the newest copy doesn't make another one,
/// or a few quick saves would push out the version from before them.
/// It's the auto save time from Settings, or this when auto save is off
const GAP: u64 = 10 * 60;

fn folder(theme: &str) -> String {
    format!("backups/{theme}")
}

fn file(theme: &str, time: u64) -> String {
    format!("backups/{theme}/{time}.css")
}

fn own_theme(theme: &str) -> String {
    format!("static/themes/custom/{theme}.css")
}

/// The themes that have copies, also deleted ones
pub fn all_themes() -> Vec<String> {
    let Ok(dir) = std::fs::read_dir("backups") else {
        return Vec::new(); // no copies yet
    };
    let mut names: Vec<String> = dir
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| crate::themes::valid_name(name) && !times(name).is_empty())
        .collect();
    crate::themes::sort_names(&mut names);
    names
}

/// When this theme's copies were made, the newest first
pub fn times(theme: &str) -> Vec<u64> {
    let Ok(dir) = std::fs::read_dir(folder(theme)) else {
        return Vec::new(); // no copies yet
    };
    let mut times: Vec<u64> = dir
        .flatten()
        .filter_map(|entry| {
            entry
                .file_name()
                .to_str()?
                .strip_suffix(".css")?
                .parse()
                .ok()
        })
        .collect();
    times.sort_unstable();
    times.reverse();
    times
}

/// Copies a custom theme as it is now. With `always`, also when the newest copy is recent.
/// The caller must check that the name is valid
pub fn keep(theme: &str, always: bool) -> Result<()> {
    let css = std::fs::read(own_theme(theme))?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    let gap = match crate::config::get().autosave_minutes {
        _ if always => 0,
        0 => GAP,
        minutes => u64::from(minutes) * 60,
    };
    keep_at(theme, &css, now.unwrap_or_default().as_secs(), gap)
}

fn keep_at(theme: &str, css: &[u8], now: u64, gap: u64) -> Result<()> {
    let newest = times(theme).first().copied().unwrap_or(0);
    // either way round, in case the PC's clock was set back
    if now.abs_diff(newest) < gap {
        return Ok(());
    }

    // a version that already has a copy doesn't need another, like after going back and forth with Restore
    let same = |time: &u64| std::fs::read(file(theme, *time)).is_ok_and(|old| old == css);
    if let Some(old) = times(theme).into_iter().find(same) {
        // it's the latest version again, so it goes to the top of the list
        if old != newest {
            std::fs::rename(file(theme, old), file(theme, now.max(newest + 1)))?;
        }
        return Ok(());
    }

    std::fs::create_dir_all(folder(theme))?;
    // two copies in the same second would have the same name
    let time = now.max(newest + 1);
    crate::files::write_atomic(&file(theme, time), css)?;
    for old in times(theme).into_iter().skip(KEEP) {
        std::fs::remove_file(file(theme, old))?;
    }
    Ok(())
}

/// Brings a copy back, after keeping the theme as it is now (if it wasn't deleted).
/// The caller must check that the name is valid
pub fn restore(theme: &str, time: u64) -> Result<()> {
    let css = std::fs::read(file(theme, time))?;
    if std::path::Path::new(&own_theme(theme)).exists() {
        keep(theme, true)?;
    }
    crate::files::write_atomic(&own_theme(theme), &css)
}

/// Moves a theme's copies along when it gets a new name
pub fn rename(old: &str, new: &str) -> Result<()> {
    let times = times(old);
    if times.is_empty() {
        return Ok(());
    }
    std::fs::create_dir_all(folder(new))?;
    for time in times {
        std::fs::rename(file(old, time), file(new, time))?;
    }
    std::fs::remove_dir(folder(old))
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: u64 = 1_800_000_000;

    fn clean_up(themes: &[&str]) {
        for theme in themes {
            let _ = std::fs::remove_dir_all(folder(theme));
        }
    }

    #[test]
    fn quick_saves_keep_the_version_from_before_them() {
        let theme = "zz-test-backup-gap";
        clean_up(&[theme]);
        let keep = |css: &str, after, gap| {
            keep_at(theme, css.as_bytes(), START + after, gap).unwrap();
            times(theme).len()
        };
        let made = [
            keep("yesterday", 0, GAP),
            keep("a", 60, GAP),      // too soon
            keep("b", GAP - 1, GAP), // still
            keep("c", GAP, GAP),     // long enough
            keep("d", GAP + 1, 0),   // a delete doesn't wait
            keep("e", GAP + 1, 0),   // not even in the same second
        ];
        let oldest = std::fs::read_to_string(file(theme, START));
        clean_up(&[theme]);
        assert_eq!(made, [1, 1, 1, 2, 3, 4]);
        assert_eq!(oldest.unwrap(), "yesterday");
    }

    #[test]
    fn a_clock_set_back_does_not_stop_the_copies() {
        let theme = "zz-test-backup-clock";
        clean_up(&[theme]);
        keep_at(theme, b"a", START, GAP).unwrap();
        keep_at(theme, b"b", START - 24 * 60 * 60, GAP).unwrap();
        let made = times(theme).len();
        clean_up(&[theme]);
        assert_eq!(made, 2);
    }

    #[test]
    fn only_the_newest_copies_stay() {
        let theme = "zz-test-backup-many";
        clean_up(&[theme]);
        for i in 0..KEEP as u64 + 3 {
            keep_at(theme, i.to_string().as_bytes(), START + i * GAP, GAP).unwrap();
        }
        let left = times(theme);
        clean_up(&[theme]);
        assert_eq!(left.len(), KEEP);
        assert_eq!(left[0], START + (KEEP as u64 + 2) * GAP);
        assert_eq!(left[KEEP - 1], START + 3 * GAP);
    }

    #[test]
    fn a_copy_comes_back_and_the_version_before_it_is_kept() {
        let theme = "zz-test-backup-restore";
        clean_up(&[theme]);
        let read = || std::fs::read_to_string(own_theme(theme)).unwrap();
        keep_at(theme, b"old", START, 0).unwrap();
        let missing = restore(theme, START + 1).is_err();

        // a deleted theme: only the copy is left
        restore(theme, START).unwrap();
        let deleted = (read(), times(theme).len());
        // one that has changed since
        std::fs::write(own_theme(theme), "new").unwrap();
        restore(theme, START).unwrap();
        let changed = (read(), times(theme).len());
        // and back to the newer version: both already have a copy
        restore(theme, times(theme)[0]).unwrap();
        let back = (read(), times(theme).len());
        let listed = all_themes().contains(&theme.to_string());
        let _ = std::fs::remove_file(own_theme(theme));
        clean_up(&[theme]);

        assert!(missing);
        assert_eq!(deleted, ("old".to_string(), 1));
        assert_eq!(changed, ("old".to_string(), 2));
        assert_eq!(back, ("new".to_string(), 2));
        assert!(listed);
    }

    // 0.6.7: a copy that was already there stayed where it was in the list
    #[test]
    fn after_a_delete_the_newest_copy_is_the_deleted_version() {
        let theme = "zz-test-backup-top";
        clean_up(&[theme]);
        keep_at(theme, b"one", START, 0).unwrap(); // saved over with two
        keep_at(theme, b"two", START + 60, 0).unwrap(); // one is restored
        keep_at(theme, b"one", START + 120, 0).unwrap(); // and deleted
        let copies = times(theme);
        let top = std::fs::read_to_string(file(theme, copies[0]));
        clean_up(&[theme]);
        assert_eq!(top.unwrap(), "one");
        assert_eq!(copies, [START + 120, START + 60]);
    }

    #[test]
    fn copies_move_along_with_a_renamed_theme() {
        let (old, new) = ("zz-test-backup-old", "zz-test-backup-new");
        clean_up(&[old, new]);
        rename(old, new).unwrap(); // nothing to move is fine
        keep_at(old, b"a", START, GAP).unwrap();
        keep_at(old, b"b", START + GAP, GAP).unwrap();
        rename(old, new).unwrap();
        let (left, moved) = (times(old), times(new));
        clean_up(&[old, new]);
        assert!(left.is_empty(), "{left:?}");
        assert_eq!(moved, [START + GAP, START]);
    }
}
