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
// For themes with many bars: more bands, from a longer FFT (5.9 Hz steps instead of 23), so the
// narrow bass bands each get their own sound instead of sharing one
const WIDE_BANDS: usize = 64;
const WIDE_FFT_SIZE: usize = 8192;
const SAMPLE_RATE: f32 = 48000.0;
// The sound wave, for themes that draw it as a line: the last 1/47 of a second, in 256 points
const WAVE_SIZE: usize = 1024;
const WAVE_POINTS: usize = 256;

/// The latest levels, 0 to 1: 8 bands for the usual equalizer, and 64 for themes with more bars.
/// `wave` is the sound wave itself, -1 to 1
#[derive(Clone)]
pub struct Levels {
    pub bands: Vec<f32>,
    pub wide: Vec<f32>,
    pub wave: Vec<f32>,
}

impl Levels {
    pub fn silent() -> Self {
        Levels {
            bands: vec![0.0; BANDS],
            wide: vec![0.0; WIDE_BANDS],
            wave: vec![0.0; WAVE_POINTS],
        }
    }
}

pub type Bands = Arc<Mutex<Levels>>;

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
                *bands.lock().unwrap_or_else(|e| e.into_inner()) = Levels::silent();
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

    // Prepare both FFTs once
    let narrow = Analyser::new(FFT_SIZE);
    let wide = Analyser::new(WIDE_FFT_SIZE);

    let mut queue: VecDeque<u8> = VecDeque::new();
    // the latest samples (up to the longer FFT's size), and how many came since the last analysis
    let mut mono: Vec<f32> = Vec::new();
    let mut fresh = 0;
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
            fresh += 1;
        }
        queue.clear();

        // The sound wave: every time (about 100 times a second), so an overlay always gets the newest
        if let Some(start) = mono.len().checked_sub(WAVE_SIZE * 2) {
            bands.lock().unwrap().wave = wave(&mono[start..]);
        }

        // Enough new samples: analyse the latest ones (as often as before: every 4096 samples, ~85 ms)
        if fresh >= FFT_SIZE * 2 {
            let cfg = crate::config::get();
            let eight = narrow.bands(&mono[mono.len() - FFT_SIZE..], BANDS, &cfg);
            // silent for the first moment, until there are enough samples
            let many = match mono.len().checked_sub(WIDE_FFT_SIZE) {
                Some(start) => wide.bands(&mono[start..], WIDE_BANDS, &cfg),
                None => vec![0.0; WIDE_BANDS],
            };
            let mut levels = bands.lock().unwrap();
            levels.bands = eight;
            levels.wide = many;
            fresh = 0;
            // keep only what the longer FFT needs
            let extra = mono.len().saturating_sub(WIDE_FFT_SIZE);
            mono.drain(..extra);
        }

        // If nothing arrives for a while (paused), show silence
        if h_event.wait_for_event(1000).is_err() {
            *bands.lock().unwrap() = Levels::silent();
            mono.clear();
            fresh = 0;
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

/// The sound wave as WAVE_POINTS heights. `samples` are the latest WAVE_SIZE * 2.
/// It starts where the sound rises through the middle, so a steady note stands still instead of jumping around
fn wave(samples: &[f32]) -> Vec<f32> {
    let last = samples.len() - WAVE_SIZE; // the newest place with enough samples after it
    let start = (1..=last)
        .rev()
        .find(|&i| samples[i - 1] < 0.0 && samples[i] >= 0.0)
        .unwrap_or(last);
    samples[start..start + WAVE_SIZE]
        .chunks(WAVE_SIZE / WAVE_POINTS)
        .map(|few| few.iter().sum::<f32>() / few.len() as f32)
        .collect()
}

/// One FFT size, prepared once: the FFT, its window shape, and its scaling
struct Analyser {
    fft: Arc<dyn Fft<f32>>,
    window: Vec<f32>,
    scale: f32,
}

impl Analyser {
    fn new(size: usize) -> Self {
        let window: Vec<f32> = (0..size)
            .map(|i| {
                0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (size as f32 - 1.0)).cos()
            })
            .collect();
        // A longer FFT spreads music over more, smaller steps, so each reads quieter (half as loud at
        // 4 times the size). Making up for it keeps the many bars as high as the 8 for the same song
        let scale = 2.0 / window.iter().sum::<f32>() * (size as f32 / FFT_SIZE as f32).sqrt();
        Analyser {
            fft: FftPlanner::<f32>::new().plan_fft_forward(size),
            window,
            scale,
        }
    }

    /// The levels of `count` bands, spaced evenly on a log scale between eq_min_hz and eq_max_hz.
    /// `samples` must be as long as the FFT
    fn bands(&self, samples: &[f32], count: usize, cfg: &crate::config::Config) -> Vec<f32> {
        let range = (cfg.eq_ceil_db - cfg.eq_floor_db).max(1.0); // guards against a bad config (ceil <= floor)
        // the tilt is per band of 8, so it's the same from bass to treble however many bands there are
        let tilt = cfg.eq_tilt_db * BANDS as f32 / count as f32;
        let mut input: Vec<Complex<f32>> = samples
            .iter()
            .zip(&self.window)
            .map(|(s, w)| Complex::new(s * w, 0.0))
            .collect();
        self.fft.process(&mut input);

        let mags: Vec<f32> = input[..samples.len() / 2]
            .iter()
            .map(|c| c.norm() * self.scale)
            .collect();

        // the same limits as in settings.rs: a value typed by hand can be anything
        let min_hz = cfg.eq_min_hz.clamp(20.0, 1000.0);
        let max_hz = cfg.eq_max_hz.clamp(2000.0, 20000.0);
        let ratio = (max_hz / min_hz).powf(1.0 / count as f32);
        let bin_hz = SAMPLE_RATE / samples.len() as f32;

        let mut out = Vec::with_capacity(count);
        for b in 0..count {
            let lo_hz = min_hz * ratio.powi(b as i32);
            let hi_hz = lo_hz * ratio;
            // never step 0: that's no note, only how far the sound is off center
            let lo = ((lo_hz / bin_hz).floor() as usize).max(1);
            let hi = ((hi_hz / bin_hz).ceil() as usize)
                .min(mags.len())
                .max(lo + 1)
                .min(mags.len());
            let slice = &mags[lo..hi];
            let avg = slice.iter().sum::<f32>() / slice.len() as f32;

            let db = 20.0 * (avg + 1e-9).log10() + tilt * b as f32;
            out.push(((db - cfg.eq_floor_db) / range).clamp(0.0, 1.0));
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // a test sound: a sine wave of this pitch and loudness
    fn tone(hz: f32, amp: f32, len: usize) -> Vec<f32> {
        (0..len)
            .map(|i| amp * (2.0 * std::f32::consts::PI * hz * i as f32 / SAMPLE_RATE).sin())
            .collect()
    }

    #[test]
    fn the_8_bands_are_as_before_the_many_bars() {
        // bass, mids and treble together; the numbers were read before the 64 bands were added
        let sound: Vec<f32> = tone(100.0, 0.01, FFT_SIZE)
            .iter()
            .zip(tone(1000.0, 0.002, FFT_SIZE))
            .zip(tone(5000.0, 0.0005, FFT_SIZE))
            .map(|((a, b), c)| a + b + c)
            .collect();
        let levels =
            Analyser::new(FFT_SIZE).bands(&sound, BANDS, &crate::config::Config::default());
        let before = [0.5579861, 0.5491049, 0.0, 0.0, 0.1437547, 0.0, 0.0, 0.0];
        for (now, was) in levels.iter().zip(before) {
            assert!((now - was).abs() < 1e-4, "{levels:?}");
        }
    }

    #[test]
    fn a_note_lights_its_own_place_of_the_64_even_in_the_bass() {
        let wide = Analyser::new(WIDE_FFT_SIZE);
        let cfg = crate::config::Config::default();
        let loudest = |hz: f32| {
            let levels = wide.bands(&tone(hz, 0.01, WIDE_FFT_SIZE), WIDE_BANDS, &cfg);
            (0..WIDE_BANDS)
                .max_by(|&a, &b| levels[a].total_cmp(&levels[b]))
                .unwrap()
        };
        // the band each note falls in: 64 steps on a log scale from eq_min_hz to eq_max_hz. A note can
        // light the bar beside it a little more, when it sits between two of the FFT's steps
        let (min, max) = (cfg.eq_min_hz, cfg.eq_max_hz);
        let band = |hz: f32| ((hz / min).ln() / (max / min).ln() * WIDE_BANDS as f32) as usize;
        for hz in [70.0, 90.0, 1000.0, 8000.0] {
            assert!(
                loudest(hz).abs_diff(band(hz)) <= 1,
                "{hz} Hz: bar {}, not {}",
                loudest(hz),
                band(hz)
            );
        }
        // two bass notes 20 Hz apart get bars of their own (with the 8 bands' FFT they'd share one step)
        assert!(loudest(90.0) - loudest(70.0) >= 2);
    }

    #[test]
    fn the_range_decides_which_bar_a_note_lights() {
        let loudest = |hz: f32, min: f32, max: f32| {
            let cfg = crate::config::Config {
                eq_min_hz: min,
                eq_max_hz: max,
                ..Default::default()
            };
            let levels = Analyser::new(FFT_SIZE).bands(&tone(hz, 0.01, FFT_SIZE), BANDS, &cfg);
            (0..BANDS)
                .max_by(|&a, &b| levels[a].total_cmp(&levels[b]))
                .unwrap()
        };
        assert_eq!(loudest(1000.0, 60.0, 12000.0), 4);
        assert_eq!(loudest(1000.0, 60.0, 2000.0), 6); // nearer the top of a lower range
        assert_eq!(loudest(1000.0, 800.0, 12000.0), 0); // the first bar, when the range starts there
    }

    #[test]
    fn a_range_that_makes_no_sense_does_not_stop_the_equalizer() {
        for (min, max) in [
            (90000.0, 5.0),
            (0.0, 0.0),
            (-60.0, f32::INFINITY),
            (f32::NAN, f32::NAN),
        ] {
            let cfg = crate::config::Config {
                eq_min_hz: min,
                eq_max_hz: max,
                ..Default::default()
            };
            for (size, count) in [(FFT_SIZE, BANDS), (WIDE_FFT_SIZE, WIDE_BANDS)] {
                let levels = Analyser::new(size).bands(&tone(1000.0, 0.01, size), count, &cfg);
                assert_eq!(levels.len(), count);
                assert!(
                    levels.iter().all(|l| (0.0..=1.0).contains(l)),
                    "{min} to {max}: {levels:?}"
                );
            }
        }
    }

    #[test]
    fn the_64_bands_are_about_as_high_as_the_8_for_the_same_music() {
        // noise is spread over every pitch, like most music: each of the 64 should read about
        // like the one of the 8 it's part of
        let mut seed = 1u32;
        let noise: Vec<f32> = (0..WIDE_FFT_SIZE)
            .map(|_| {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                (seed >> 8) as f32 / (1u32 << 24) as f32 * 0.02 - 0.01
            })
            .collect();
        let cfg = crate::config::Config::default();
        let eight = Analyser::new(FFT_SIZE).bands(&noise[WIDE_FFT_SIZE - FFT_SIZE..], BANDS, &cfg);
        let many = Analyser::new(WIDE_FFT_SIZE).bands(&noise, WIDE_BANDS, &cfg);
        let average = |v: &[f32]| v.iter().sum::<f32>() / v.len() as f32;
        // the middle bands: the lowest of the 64 are narrower than one step even at 8192
        let (a, b) = (average(&eight[2..6]), average(&many[16..48]));
        assert!(
            (a - b).abs() < 0.1,
            "8 bands: {eight:?}\n64 bands: {many:?}"
        );
    }

    #[test]
    fn a_steady_note_stands_still_in_the_wave() {
        let sound = tone(200.0, 0.5, WAVE_SIZE * 4);
        let first = wave(&sound[..WAVE_SIZE * 2]);
        assert_eq!(first.len(), WAVE_POINTS);
        // it starts in the middle, going up, and is as high as the sound
        assert!(first[0].abs() < 0.05 && first[1] > first[0], "{first:?}");
        let highest = first.iter().copied().fold(0.0, f32::max);
        assert!((highest - 0.5).abs() < 0.01, "{highest}");
        // the same picture whenever it's taken
        for later in [100, 333, 1024] {
            let next = wave(&sound[later..later + WAVE_SIZE * 2]);
            for (a, b) in first.iter().zip(&next) {
                assert!((a - b).abs() < 0.05, "{later} samples later: {a} and {b}");
            }
        }
    }

    #[test]
    fn silence_is_a_flat_wave() {
        assert_eq!(wave(&[0.0; WAVE_SIZE * 2]), Levels::silent().wave);
    }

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
