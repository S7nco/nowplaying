use rustfft::{Fft, FftPlanner, num_complex::Complex};
use std::collections::VecDeque;
use std::error::Error;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use sysinfo::{ProcessRefreshKind, RefreshKind, System};
use wasapi::*;

pub const THREAD_NAME: &str = "audio";
const BANDS: usize = 8;
const FFT_SIZE: usize = 2048;
const SAMPLE_RATE: f32 = 48000.0;
const MIN_HZ: f32 = 60.0;
const MAX_HZ: f32 = 12000.0;

pub type Bands = Arc<Mutex<Vec<f32>>>;

pub fn find_pid(name: &str) -> Option<u32> {
    let refreshes = RefreshKind::nothing().with_processes(ProcessRefreshKind::nothing());
    let Ok(system) = System::new_with_specifics(refreshes) else {
        return None;
    };
    let matches: Vec<_> = system
        .processes()
        .values()
        .filter(|p| p.name().to_string_lossy().eq_ignore_ascii_case(name))
        .collect();
    // the top-level one: its parent isn't another copy of the same program
    let root = matches
        .iter()
        .filter(|p| {
            !p.parent()
                .is_some_and(|pp| matches.iter().any(|m| m.pid() == pp))
        })
        .max_by_key(|p| p.start_time());
    root.or(matches.first()).map(|p| p.pid().as_u32())
}

/// Which entry in process_name to capture: the active player, or the last entry if the list got shorter
/// Used both to start a capture and to check it, so the two can't disagree
fn player_index(active: usize, players: usize) -> usize {
    active.min(players.saturating_sub(1))
}

/// Runs forever on its own thread. Captures the active player's audio,
/// and if that fails, waits 2 seconds and tries again,
/// or 15 seconds if it crashed (main.rs's panic hook leaves this thread running)
pub fn start(bands: Bands) {
    std::thread::Builder::new()
        .name(THREAD_NAME.into())
        .spawn(move || {
            // Find out which player is active before the first capture, so it doesn't start on the wrong one
            let _ = crate::media::read_track();
            // what was last logged, so a capture that keeps failing doesn't fill the log
            let mut last_pid = None;
            let mut last_error = None;
            loop {
                let names = crate::media::split_list(&crate::config::get().process_name);
                let index = player_index(
                    crate::media::ACTIVE_APP.load(Ordering::Relaxed),
                    names.len(),
                );
                let mut wait = Duration::from_secs(2);
                if let Some(pid) = names.get(index).and_then(|n| find_pid(n)) {
                    if last_pid != Some(pid) {
                        crate::log(&format!("Capturing audio from process {pid}"));
                        last_pid = Some(pid);
                        last_error = None;
                    }
                    match std::panic::catch_unwind(|| capture_loop(pid, index, &bands)) {
                        // the player changed: switch to it straight away
                        Ok(Ok(())) => {
                            last_error = None;
                            wait = Duration::ZERO;
                        }
                        Ok(Err(e)) => {
                            let text = e.to_string();
                            if last_error.as_ref() != Some(&text) {
                                crate::log(&format!("Capture stopped: {text}"));
                                last_error = Some(text);
                            }
                        }
                        Err(_) => {
                            crate::log("Audio capture crashed, trying again");
                            wait = Duration::from_secs(15);
                        }
                    }
                }
                *bands.lock().unwrap_or_else(|e| e.into_inner()) = vec![0.0; BANDS];
                thread::sleep(wait);
            }
        })
        .expect("The audio thread could not start");
}

fn capture_loop(pid: u32, index: usize, bands: &Bands) -> Result<(), Box<dyn Error>> {
    initialize_mta().ok()?;

    // 32-bit float, 48000 Hz, 2 channels (stereo)
    let format = WaveFormat::new(32, 32, SampleType::Float, 48000, 2, None);
    let mut client = AudioClient::new_application_loopback_client(pid, true)?;
    let mode = StreamMode::EventsShared {
        autoconvert: true,
        buffer_duration_hns: 0,
    };
    client.initialize_client(&format, Direction::Capture, mode, None)?;
    let h_event = client.set_get_eventhandle()?;
    let capture = client.get_audiocaptureclient()?;
    client.start_stream()?;

    // Prepare the FFT once: the planner, the window shape, and its scaling
    let fft = FftPlanner::<f32>::new().plan_fft_forward(FFT_SIZE);
    let window: Vec<f32> = (0..FFT_SIZE)
        .map(|i| {
            0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (FFT_SIZE as f32 - 1.0)).cos()
        })
        .collect();
    let win_scale = 2.0 / window.iter().sum::<f32>();

    let mut queue: VecDeque<u8> = VecDeque::new();
    let mut mono: Vec<f32> = Vec::new();
    let mut last_player_check = Instant::now();
    let mut last_process_check = Instant::now();

    loop {
        if capture.get_next_packet_size()?.unwrap_or(0) > 0 {
            capture.read_from_device_to_deque(&mut queue)?;
        }

        // Stereo pairs (left, right) -> one mono sample
        for frame in queue.make_contiguous().as_chunks::<8>().0 {
            let l = f32::from_le_bytes([frame[0], frame[1], frame[2], frame[3]]);
            let r = f32::from_le_bytes([frame[4], frame[5], frame[6], frame[7]]);
            mono.push((l + r) / 2.0);
        }
        queue.clear();

        // Enough samples for one FFT: analyse them, then start collecting again
        if mono.len() >= FFT_SIZE * 2 {
            let start = mono.len() - FFT_SIZE;
            let result = compute_bands(&mono[start..], &fft, &window, win_scale);
            *bands.lock().unwrap() = result;
            mono.clear();
        }

        // If nothing arrives for a while (paused), show silence
        if h_event.wait_for_event(1000).is_err() {
            *bands.lock().unwrap() = vec![0.0; BANDS];
            mono.clear();
        }
        // Every 250 ms, not on every buffer (~10ms): has another player become active,
        // or was this one closed? Reading the config and the names that often is wasted work.
        // The process check is inside, so it can use the same names
        if last_player_check.elapsed() >= Duration::from_millis(250) {
            last_player_check = Instant::now();
            let names = crate::media::split_list(&crate::config::get().process_name);
            let active = player_index(
                crate::media::ACTIVE_APP.load(Ordering::Relaxed),
                names.len(),
            );
            if active != index {
                crate::log("Active player changed, switching the audio capture");
                return Ok(());
            }
            // The player was closed or restarted
            if last_process_check.elapsed() >= Duration::from_secs(3) {
                last_process_check = Instant::now();
                if names.get(index).and_then(|n| find_pid(n)) != Some(pid) {
                    crate::log("Player process changed, reconnecting");
                    return Ok(());
                }
            }
        }
    }
}

#[allow(non_snake_case)]
fn compute_bands(
    samples: &[f32],
    fft: &Arc<dyn Fft<f32>>,
    window: &[f32],
    win_scale: f32,
) -> Vec<f32> {
    let cfg = crate::config::get();
    let (DB_FLOOR, DB_CEIL, TILT_DB_PER_BAND) = (cfg.eq_floor_db, cfg.eq_ceil_db, cfg.eq_tilt_db);
    let range = (DB_CEIL - DB_FLOOR).max(1.0); // guards against a bad config (ceil <= floor)
    let mut input: Vec<Complex<f32>> = samples
        .iter()
        .zip(window)
        .map(|(s, w)| Complex::new(s * w, 0.0))
        .collect();
    fft.process(&mut input);

    let mags: Vec<f32> = input[..FFT_SIZE / 2]
        .iter()
        .map(|c| c.norm() * win_scale)
        .collect();

    // 8 bands spaced evenly on a log scale between MIN_HZ and MAX_HZ
    let ratio = (MAX_HZ / MIN_HZ).powf(1.0 / BANDS as f32);
    let bin_hz = SAMPLE_RATE / FFT_SIZE as f32;

    let mut out = Vec::with_capacity(BANDS);
    for b in 0..BANDS {
        let lo_hz = MIN_HZ * ratio.powi(b as i32);
        let hi_hz = lo_hz * ratio;
        let lo = (lo_hz / bin_hz).floor() as usize;
        let hi = ((hi_hz / bin_hz).ceil() as usize)
            .min(mags.len())
            .max(lo + 1)
            .min(mags.len());
        let slice = &mags[lo..hi];
        let avg = slice.iter().sum::<f32>() / slice.len() as f32;

        let db = 20.0 * (avg + 1e-9).log10() + TILT_DB_PER_BAND * b as f32;
        out.push(((db - DB_FLOOR) / range).clamp(0.0, 1.0));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_active_player_is_captured() {
        assert_eq!(player_index(0, 3), 0);
        assert_eq!(player_index(2, 3), 2);
    }

    // 0.3.2: removing the last active player made the capture start with one entry and check against another,
    // so it reconnected (and logged it) every 5 seconds forever
    #[test]
    fn a_shorter_list_uses_its_last_entry_both_when_starting_and_checking() {
        assert_eq!(player_index(2, 2), 1);
        assert_eq!(player_index(5, 1), 0);
        assert_eq!(player_index(3, 0), 0);
    }
}
