// ============================================================
// Logging
// ============================================================

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

/// The most one run of the app writes to nowplaying.log. A bug that logs over and over
/// can't fill the disk: the log stops, with a note saying so, until the next start.
const LOG_LIMIT: u64 = 5 * 1024 * 1024;

/// How much of the log is used, and whether the "limit reached" note has been written
struct Budget {
    limit: u64,
    used: AtomicU64,
    full: AtomicBool,
}

#[derive(Debug, PartialEq)]
enum Take {
    Write,     // room for this line
    WriteNote, // the first line that doesn't fit: write the "limit reached" note instead
    Skip,      // the note is already written
}

impl Budget {
    const fn new(limit: u64) -> Self {
        Budget {
            limit,
            used: AtomicU64::new(0),
            full: AtomicBool::new(false),
        }
    }

    fn take(&self, bytes: u64) -> Take {
        let used = self.used.fetch_add(bytes, Ordering::Relaxed) + bytes;
        if used <= self.limit {
            Take::Write
        } else if !self.full.swap(true, Ordering::Relaxed) {
            Take::WriteNote
        } else {
            Take::Skip
        }
    }
}

static BUDGET: Budget = Budget::new(LOG_LIMIT);

/// Appends a line to nowplaying.log
pub fn log(msg: &str) {
    use std::io::Write;
    use windows::Win32::System::SystemInformation::GetLocalTime;

    let t = unsafe { GetLocalTime() };
    let stamp = format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
        t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond
    );
    let line = match BUDGET.take(stamp.len() as u64 + msg.len() as u64 + 2) {
        Take::Write => format!("{stamp} {msg}"),
        Take::WriteNote => format!(
            "{stamp} The log reached 5 MB, so nothing more is written until Now Playing starts again"
        ),
        Take::Skip => return,
    };
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open("nowplaying.log")
    {
        let _ = writeln!(f, "{line}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_log_stops_at_its_limit_with_one_note() {
        let budget = Budget::new(100);
        assert_eq!(budget.take(60), Take::Write);
        assert_eq!(budget.take(40), Take::Write); // exactly full
        assert_eq!(budget.take(1), Take::WriteNote);
        assert_eq!(budget.take(1), Take::Skip);
        assert_eq!(budget.take(50), Take::Skip);
    }
}
