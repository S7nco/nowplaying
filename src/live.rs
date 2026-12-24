// Live updates: the current song and equalizer levels, sent to overlays

use crate::{audio, media};
use axum::Json;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::response::IntoResponse;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::broadcast;

// Everything the handlers share
#[derive(Clone)]
pub(crate) struct AppState {
    bands: audio::Bands,
    // messages for every connected overlay: song updates, spectrum levels, and the sound wave
    track_tx: broadcast::Sender<String>,
    spectrum_tx: broadcast::Sender<String>,
    wave_tx: broadcast::Sender<String>,
}

impl AppState {
    pub(crate) fn new(bands: audio::Bands) -> Self {
        AppState {
            bands,
            track_tx: broadcast::channel(16).0,
            spectrum_tx: broadcast::channel(16).0,
            wave_tx: broadcast::channel(16).0,
        }
    }
}

/// How often the app looks for a new song or a pause
const TRACK_TICK: Duration = Duration::from_secs(1);
/// How long one answer from Windows is reused. Well under TRACK_TICK, or a look reuses the answer from the look before
const TRACK_KEEP: Duration = Duration::from_millis(500);

/// Whether an answer this old can be reused
fn still_fresh(age: Duration) -> bool {
    age < TRACK_KEEP
}

static LAST_TRACK: OnceLock<Mutex<Option<(Instant, media::TrackInfo)>>> = OnceLock::new();

// The current song. Reads from Windows at most twice a second, however many ask.
async fn current_track() -> media::TrackInfo {
    let cache = LAST_TRACK.get_or_init(|| Mutex::new(None));
    if let Some((time, info)) = cache.lock().unwrap().as_ref()
        && still_fresh(time.elapsed())
    {
        return info.clone();
    }
    // the Windows calls wait for an answer, so run them off the main async threads
    let info = tokio::task::spawn_blocking(media::read_track)
        .await
        .unwrap();
    *cache.lock().unwrap() = Some((Instant::now(), info.clone()));
    info
}

/// GET /nowplaying: the current song as JSON (overlays use /ws, this is the fallback)
pub(crate) async fn nowplaying() -> Json<media::TrackInfo> {
    Json(current_track().await)
}

/// GET /spectrum: the latest equalizer band levels as JSON (fallback for /ws)
pub(crate) async fn spectrum(State(state): State<AppState>) -> Json<Value> {
    Json(levels_json(&state.bands.lock().unwrap()))
}

/// The levels as the overlay reads them: "levels" has the 8 bands, "wide" the 64 for themes with more bars.
/// Rounded, so the messages stay short
fn levels_json(levels: &audio::Levels) -> Value {
    let round = |v: &[f32]| -> Vec<f64> {
        v.iter()
            .map(|x| ((*x as f64) * 1000.0).round() / 1000.0)
            .collect()
    };
    json!({ "levels": round(&levels.bands), "wide": round(&levels.wide) })
}

/// GET /wave: the latest sound wave as JSON (fallback for /ws)
pub(crate) async fn wave(State(state): State<AppState>) -> Json<Value> {
    Json(wave_json(&state.bands.lock().unwrap().wave))
}

/// The sound wave as the overlay reads it. More decimals than the levels, as quiet music has a small wave
fn wave_json(wave: &[f32]) -> Value {
    let points: Vec<f64> = wave
        .iter()
        .map(|x| ((*x as f64) * 10000.0).round() / 10000.0)
        .collect();
    json!({ "type": "wave", "wave": points })
}

// =============================================================================
// Live updates: GET /ws (WebSocket)
// The server sends a message when the song changes, and a stream of spectrum
// levels to overlays that ask for them with /ws?spectrum=1, and of the sound
// wave with /ws?wave=1 (the overlay asks by itself, when its theme needs them)
// =============================================================================

#[derive(Deserialize)]
pub(crate) struct WsParams {
    spectrum: Option<u8>,
    wave: Option<u8>,
}

pub(crate) async fn ws_handler(
    ws: WebSocketUpgrade,
    Query(params): Query<WsParams>,
    State(state): State<AppState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| client_loop(socket, state, params))
}

// One connected overlay
async fn client_loop(mut socket: WebSocket, state: AppState, params: WsParams) {
    let want_spectrum = params.spectrum == Some(1);
    let want_wave = params.wave == Some(1);
    let mut track_rx = state.track_tx.subscribe();
    // only overlays that want the spectrum or the wave listen for it (a spare channel stands in for the rest)
    let listen = |wanted: bool, tx: &broadcast::Sender<String>| {
        if wanted {
            tx.subscribe()
        } else {
            broadcast::channel(1).1
        }
    };
    let mut spectrum_rx = listen(want_spectrum, &state.spectrum_tx);
    let mut wave_rx = listen(want_wave, &state.wave_tx);

    // show the current song straight away
    let first = json!({ "type": "nowplaying", "data": current_track().await }).to_string();
    if socket.send(Message::Text(first.into())).await.is_err() {
        return;
    }

    loop {
        // wait for the next thing to send (or for the overlay to go away)
        let outgoing: Option<String> = tokio::select! {
            msg = track_rx.recv() => match msg {
                Ok(text) => Some(text),
                Err(broadcast::error::RecvError::Lagged(_)) => None,
                Err(broadcast::error::RecvError::Closed) => break,
            },
            msg = spectrum_rx.recv(), if want_spectrum => match msg {
                Ok(text) => Some(text),
                Err(broadcast::error::RecvError::Lagged(_)) => None,
                Err(broadcast::error::RecvError::Closed) => break,
            },
            msg = wave_rx.recv(), if want_wave => match msg {
                Ok(text) => Some(text),
                Err(broadcast::error::RecvError::Lagged(_)) => None,
                Err(broadcast::error::RecvError::Closed) => break,
            },
            incoming = socket.recv() => match incoming {
                Some(Ok(Message::Close(_))) | Some(Err(_)) | None => break,
                Some(Ok(_)) => None,
            },
        };
        if let Some(text) = outgoing
            && socket.send(Message::Text(text.into())).await.is_err()
        {
            break;
        }
    }
}

// Background jobs that watch for changes and broadcast them
pub(crate) fn start_broadcasters(state: AppState) {
    // The song: look once a second, send only when something changed
    let track_tx = state.track_tx.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(TRACK_TICK);
        let mut last_key = Value::Null;
        let mut last_seen: Option<(f64, Instant, bool)> = None; // position, when, playing
        let mut last_sent: Option<Instant> = None;
        loop {
            tick.tick().await;
            if track_tx.receiver_count() == 0 {
                continue; // nobody is watching
            }
            let info = current_track().await;
            let value = serde_json::to_value(&info).unwrap();
            let position = value["position"].as_f64();
            let playing = value["playing"].as_bool().unwrap_or(false);

            // everything except the position (it changes every second)
            let mut key = value.clone();
            if let Some(obj) = key.as_object_mut() {
                obj.remove("position");
                obj.remove("percent");
            }

            // did the position jump, like when you skip around in a song?
            let jumped = match (position, last_seen) {
                (Some(p), Some((lp, when, was_playing))) => {
                    let expected = if was_playing {
                        lp + when.elapsed().as_secs_f64()
                    } else {
                        lp
                    };
                    (p - expected).abs() > 1.5
                }
                _ => false,
            };
            last_seen = position.map(|p| (p, Instant::now(), playing));

            // also resend every 10 seconds so the overlay stays in step
            let due = last_sent.is_none_or(|t| t.elapsed() >= Duration::from_secs(10));
            if key != last_key || jumped || due {
                let _ = track_tx.send(json!({ "type": "nowplaying", "data": value }).to_string());
                last_key = key;
                last_sent = Some(Instant::now());
            }
        }
    });

    // The spectrum: about 14 times a second, but only while an overlay is listening
    let spectrum_tx = state.spectrum_tx.clone();
    let bands = state.bands.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_millis(70));
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tick.tick().await;
            if spectrum_tx.receiver_count() == 0 {
                continue;
            }
            let mut message = levels_json(&bands.lock().unwrap());
            message["type"] = json!("spectrum");
            let _ = spectrum_tx.send(message.to_string());
        }
    });

    // The sound wave: about 30 times a second, but only while an overlay is listening
    let wave_tx = state.wave_tx.clone();
    let bands = state.bands.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_millis(33));
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tick.tick().await;
            if wave_tx.receiver_count() == 0 {
                continue;
            }
            let _ = wave_tx.send(wave_json(&bands.lock().unwrap().wave).to_string());
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    // 0.6.2: an answer was kept for a whole second, so about every other look reused the last one,
    // and a short gap between songs looked like a pause of 2 seconds
    #[test]
    fn every_look_reads_the_song_again() {
        // the age counts from the end of the last read, so at the next look it's a bit under TRACK_TICK
        let slow_read = Duration::from_millis(200);
        assert!(!still_fresh(TRACK_TICK - slow_read));
        // several overlays asking at about the same time still share one answer
        assert!(still_fresh(Duration::from_millis(100)));
    }
}
