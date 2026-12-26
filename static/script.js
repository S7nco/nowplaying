// ============================================================
// Now Playing Overlay
// Sections: Settings, Page Elements, State, Theme Loading,
//           Helpers, Progress Bar, Data Polling, Marquee Text,
//           Equalizer, Sound Wave, Live Updates, Ring of Bars,
//           Popup mode, Start
//
// ============================================================

// ============================================================
// Settings
// ============================================================

// The options in the address, e.g. ?theme=neon&scale=1.5
const params = new URLSearchParams(window.location.search);

// Where the server lives (works from OBS, a browser, or another device)
const API = location.protocol.startsWith("http") ? location.origin : "http://localhost:5000";

// Theme from the URL (?theme=name), defaulting to "default". Letters, numbers, _ and - only.
const theme = (params.get("theme") || "default").replace(/[^a-z0-9_-]/gi, "");

// Gallery preview (?preview=1): popup themes stay visible, and the gallery controls play/pause
const PREVIEW = params.get("preview") === "1";

// How often things update, in milliseconds
const NOWPLAYING_POLL_MS = 5000;
const PROGRESS_TICK_MS = 200;
const SPECTRUM_POLL_MS = 70; // about 14 updates per second

// The app sends the song at least every 10 seconds. Nothing for this long: it has closed or crashed
const LOST_MS = 20000;

// Shortest wait before a paused overlay hides, in seconds. The app looks at the player once a second, so a gap
// between two songs can look like a pause for that long
const PAUSED_MIN_WAIT = 1.5;

// Progress bar: seconds of disagreement before we trust the server's position
const RESYNC_THRESHOLD = 2.5;

// The song previews show when nothing is playing
const SAMPLE_COVER =
    "data:image/svg+xml," +
    encodeURIComponent(
        "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><rect width='300' height='300' fill='#4d6aa8'/>" +
            "<circle cx='150' cy='150' r='90' fill='#f5c542'/></svg>",
    );
const SAMPLE = {
    title: "Sample Song Title",
    artist: "Sample Artist",
    album: "Sample Album",
    artwork: SAMPLE_COVER,
    position: 75,
    duration: 210,
    playing: true,
};

// Scrolling text
const MARQUEE_SPEED = 40; // default pixels per second
const MARQUEE_PAUSE = 2; // default seconds to wait before each scroll
const MARQUEE_GAP = "\u00A0\u00A0\u00A0\u2022\u00A0\u00A0\u00A0"; // " • " between the two copies

// Equalizer
const SEGMENTS = 16; // blocks in a bar, unless the theme sets --eq-steps (must match the theme's CSS)
const EQ_MAX_BARS = 256; // the most bars --eq-bars can ask for
const EQ_FALL = 0.85; // how much of its height a bar keeps at each update, for a fall of about a second
const PEAK_WAIT = 8; // updates a peak marker stays up for: a bit over half a second
const PEAK_DROP = 0.04; // how far it sinks at each update after that: from the top in about 2 seconds

// Sound wave
const WAVE_POINTS = 256; // as many as the app sends (audio.rs)
const WAVE_KEEP = 0.99; // how much of the loudest moment is kept at each update: half of it is gone in about 2 seconds
const WAVE_QUIET = 0.005; // sound quieter than this isn't magnified any further, or silence would show as noise
const WAVE_BARS = 100; // bars in a waveform, unless the theme sets --wave-bars
const WAVE_BREAK = 200; // milliseconds without sound data that still count as time passing: a waveform waits out the rest

// ============================================================
// Page Elements
// ============================================================

const overlayEl = document.getElementById("overlay");
const themeLink = document.getElementById("theme-link");
const artworkEl = document.getElementById("artwork");
const stationEl = document.getElementById("station");
const eqEl = document.getElementById("eq");
let eqBars = [...document.querySelectorAll("#eq span")]; // 8, or as many as the theme's --eq-bars
const waveEl = document.getElementById("wave");
const wavePath = waveEl.querySelector("path");
const progressEl = document.getElementById("progress-bar");
const elapsedEl = document.getElementById("time-elapsed"); // may not exist in every theme
const totalEl = document.getElementById("time-total"); // may not exist in every theme

// ============================================================
// State
// ============================================================

// Progress Bar Estimation
let lastKnownPosition = 0;
let lastKnownDuration = 0;
let lastSyncTime = Date.now();
let isPlaying = false;
let lastTrack = null;

// Last cover shown, so the blurred background only updates when the cover changes
let lastCover = "";

// The 8 levels, smoothed (for --energy and the ring), and the bars' own heights
const eqLevels = new Array(eqBars.length).fill(0);
let barLevels = new Array(eqBars.length).fill(0);
let eqSteps = SEGMENTS;
let eqFall = EQ_FALL;
let eqMirror = false; // bass in the middle, high notes on both sides
let eqPeaks = false; // a marker above each bar
let barPeaks = eqBars.map(() => ({ at: 0, wait: 0 })); // how high each marker is, and how many updates it still waits

// Does this theme want audio levels? (decided once the theme has loaded)
let useSpectrum = false;
let energy = 0;

// Does it show the sound wave? And how loud the loudest moment of the last seconds was
let useWave = false;
let waveHigh = 0;
let waveSteady = 0; // --wave-steady: how much of the last picture stays in the next one, so the line is calmer
let waveShown = new Array(WAVE_POINTS).fill(0); // the points as last drawn

// A waveform (--wave-seconds) shows how loud the last seconds were, instead of the wave itself
let waveSeconds = 0; // 0: the wave itself
let waveSolid = false; // one shape instead of bars
let waveMirror = true;
let waveBars = []; // how high each bar is, 0 to 1, the newest last
let waveClock = 0; // milliseconds of sound so far
let waveTime = 0; // when the last sound data came
let waveSample = false; // was it the sample song's?

// Does this theme read --progress? (decided once the theme has loaded)
let useProgress = false;
let useEnergy = false;

// Pending popup timers
let popupTimers = [];

// Pending wait before a paused overlay hides
let pausedTimer = null;

// Runs out when the app hasn't sent anything for LOST_MS
let lostTimer = null;

// The latest song data (the gallery's Replay popup button uses it)
let lastData = null;

// "1" or "0" for data-playing: in a gallery preview the Play/Pause button decides, otherwise the player does
function playingAttr() {
    if (PREVIEW) return window.__previewPaused ? "0" : "1";
    return isPlaying ? "1" : "0";
}

// The gallery's "Replay popup" button calls this: hide, then run the popup like a song change
window.replayPopup = () => {
    if (!popupConfig().enabled || !lastData) return;
    popupTimers.forEach(clearTimeout);
    popupTimers = [];
    overlayEl.dataset.phase = "hidden"; // start hidden, so the entrance animation plays
    popupTimers.push(
        setTimeout(() => showPopup(cardTextFor(cleanAlbum(lastData.album), lastData.title, lastData.album)), 600),
    );
};

// The gallery's Play/Pause button calls this
window.setPreviewPaused = paused => {
    window.__previewPaused = paused;
    overlayEl.dataset.playing = playingAttr();
};

// ============================================================
// Theme Loading
// ============================================================
// Asks for the theme list until the server answers (during an app restart it's gone for a few seconds)
// waiting a little longer each time, up to 5s
async function fetchThemeFolders() {
    let delay = 1000;
    while (true) {
        try {
            const res = await fetch(`${API}/themes.json`, { cache: "no-store" });
            if (res.ok) return await res.json();
        } catch (e) {}
        await new Promise(resolve => setTimeout(resolve, delay));
        delay = Math.min(delay + 1000, 5000);
    }
}

async function loadTheme(name) {
    const folders = await fetchThemeFolders();
    const all = folders.flatMap(f => f.themes.map(theme => ({ folder: f.name, theme })));
    // the exact spelling first, then any capitalization (?theme=halloween finds Halloween.css)
    const lower = name.toLowerCase();
    const found = all.find(t => t.theme === name) || all.find(t => t.theme.toLowerCase() === lower);
    if (!found) {
        start();
        return;
    } // not found: a bad theme name still starts the page

    const href = `themes/${found.folder}/${found.theme}.css`;
    let tries = 0;
    themeLink.addEventListener("load", start, { once: true });
    themeLink.addEventListener("error", () => {
        tries++;
        if (tries >= 5) {
            start();
            return;
        } // the file really can't be loaded: use the base style
        // a new address, because setting the same one again wouldn't load it again
        setTimeout(() => {
            themeLink.href = `${href}?retry=${tries}`;
        }, 1000);
    });
    themeLink.href = href;
}

// Optional page background from the URL (?bg=black). Black in a browser, none inside OBS.
function applyBackground() {
    const bg = params.get("bg") || (window.obsstudio ? null : "black");
    if (bg && CSS.supports("color", bg)) document.body.style.background = bg;
}

// Optional size from the URL (?scale=1.5)
function applyScale() {
    const scale = parseFloat(params.get("scale"));
    if (scale > 0 && scale <= 5) document.body.style.zoom = scale;
}

// ============================================================
// Helpers
// ============================================================

// Cleans "Single or EP" from the end of album names
function cleanAlbum(album) {
    return album ? album.replace(/\s+-\s+(Single|EP)$/i, "") : "";
}

// 83 -> "1:23"
function formatTime(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor(s / 60) % 60;
    const sec = String(s % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

// Text for the popup's album card: empty if the album just repeats the song title
function cardTextFor(album, title, rawAlbum) {
    if (!album) return "";
    // a single named after the song: show "Song - Single" instead of repeating the title
    if (album.toLowerCase() === (title || "").toLowerCase()) return rawAlbum || "";
    return album;
}

// Reads a CSS variable from the theme (used for popup settings)
function cssSetting(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// A number from the theme, or the fallback if it's missing or outside a sensible range (like 1e999)
function cssNumber(name, fallback, min, max) {
    const value = parseFloat(cssSetting(name));
    return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

// Does the theme's CSS use var(name)? If that can't be told, assume it does
function themeReads(name) {
    if (!themeLink.sheet) return false; // no theme loaded
    const use = new RegExp(`var\\(\\s*${name}(?![\\w-])`);
    try {
        return [...themeLink.sheet.cssRules].some(rule => rule instanceof CSSImportRule || use.test(rule.cssText));
    } catch (e) {
        return true;
    }
}

// Sets a CSS variable / text only when it changed, so the browser skips needless work
function setVar(el, name, value) {
    if (el.style.getPropertyValue(name) !== String(value)) el.style.setProperty(name, value);
}
function setText(el, text) {
    if (el.textContent !== text) el.textContent = text;
}

// ============================================================
// Progress Bar
// ============================================================

// The server only reports the position every few seconds, so we estimate the in between
function estimatedPosition() {
    if (!isPlaying) return lastKnownPosition;
    return lastKnownPosition + (Date.now() - lastSyncTime) / 1000;
}

// Takes the server's latest data and re-anchors the estimate when needed
function syncProgress(data) {
    // Nothing playing: no song at all
    if (!data.title) {
        lastKnownDuration = 0;
        lastTrack = null;
        isPlaying = false;
        overlayEl.dataset.playing = playingAttr();
        delete overlayEl.dataset.live;
        progressEl.style.width = "0%";
        return;
    }

    const trackKey = data.title + "|" + data.artist;
    const trackChanged = trackKey !== lastTrack;
    const playing = data.playing === true;
    const stateChanged = trackChanged || playing !== isPlaying;

    // Live radio and streams have no end time: no progress bar, but still playing and still popping up
    const live = data.position == null || !(data.duration > 0);
    if (live) {
        lastKnownDuration = 0;
    } else {
        // Only re-anchor on a new song, a play/pause change, or when the drift is too large
        const drift = data.position - estimatedPosition();
        if (stateChanged || Math.abs(drift) > RESYNC_THRESHOLD) {
            lastKnownPosition = data.position;
            lastSyncTime = Date.now();
        }
        lastKnownDuration = data.duration;
    }
    lastTrack = trackKey;
    isPlaying = playing;
    overlayEl.dataset.playing = playingAttr();
    overlayEl.dataset.live = live ? "1" : "0";

    if (trackChanged) {
        overlayEl.dataset.skip = "1";
        setTimeout(() => delete overlayEl.dataset.skip, 450);
    }
    if (trackChanged && popupConfig().enabled && !PREVIEW) {
        showPopup(cardTextFor(cleanAlbum(data.album), data.title, data.album));
    }
}

// Redraws the bar and the time text from the estimated position
function tickProgressBar() {
    if (window.__previewPaused) return;
    if (lastKnownDuration > 0) {
        const position = Math.min(lastKnownDuration, estimatedPosition());
        const progress = Math.min(100, (position / lastKnownDuration) * 100);
        progressEl.style.width = progress + "%";
        // only for themes that read it: in Firefox, changing it makes a var(--cover) background flicker
        if (useProgress) setVar(overlayEl, "--progress", (progress / 100).toFixed(3));
        if (elapsedEl) setText(elapsedEl, formatTime(position));
        if (totalEl) setText(totalEl, formatTime(lastKnownDuration));
    } else {
        if (useProgress) setVar(overlayEl, "--progress", "0");
        if (elapsedEl) setText(elapsedEl, "0:00");
        if (totalEl) setText(totalEl, "0:00");
        progressEl.style.width = "0%";
    }
}

// ============================================================
// Data Polling
// ============================================================

// Sets the artwork image and the blurred variable (--cover)
function updateArtwork(data) {
    artworkEl.hidden = !data.artwork;
    if (!data.artwork) {
        // No cover for this song: don't leave the last one behind blurred themes
        if (lastCover) {
            lastCover = "";
            overlayEl.style.removeProperty("--cover");
            artworkEl.removeAttribute("src");
        }
        return;
    }

    const src = data.artwork.startsWith("/") ? API + data.artwork : data.artwork;

    // Skip loading the image if the theme hides the artwork
    if (getComputedStyle(artworkEl).display !== "none") artworkEl.src = src;

    // Themes can use var(--cover) for a blurred background
    if (src !== lastCover) {
        lastCover = src;
        overlayEl.style.setProperty("--cover", `url("${src}")`);
    }
}

// Whether this is a preview showing the sample song
const sampleShown = () => lastData?.artwork === SAMPLE_COVER;

function applyNowPlaying(data) {
    if (!data.title && PREVIEW) {
        // the app says "nothing playing" every 10 seconds: the sample goes on from where it is, and starts over at its end
        const position = sampleShown() ? estimatedPosition() % SAMPLE.duration : SAMPLE.position;
        data = { ...SAMPLE, position };
    }
    lastData = data;
    setMarquee("title", data.title);
    setMarquee("artist", data.artist);
    setMarquee("album", cleanAlbum(data.album));
    setMarquee("line", [data.title, data.artist].filter(Boolean).join(" - "));
    updateArtwork(data);
    syncProgress(data);
    hideWhenPaused();
    if (PREVIEW) return;
    clearTimeout(lostTimer);
    lostTimer = setTimeout(stopWithoutApp, LOST_MS);
}

// The app is gone: count the music as stopped, until it sends something again
function stopWithoutApp() {
    lastKnownPosition = estimatedPosition(); // the progress bar stops where it is
    isPlaying = false;
    overlayEl.dataset.playing = playingAttr();
    // the equalizer would stay frozen as it was
    eqLevels.fill(0);
    barLevels.fill(0);
    resetPeaks();
    energy = 0;
    applySpectrum(new Array(eqLevels.length).fill(0));
    resetWave();
    applyWave(new Array(WAVE_POINTS).fill(0));
    hideWhenPaused();
}

// Fetches the current song and updates the whole overlay
function updateNowPlaying() {
    if (socketOpen) return;
    fetch(`${API}/nowplaying`)
        .then(response => response.json())
        .then(applyNowPlaying)
        .catch(console.error);
}

// ============================================================
// Marquee text (scrolls when the text is too long for its box)
// ============================================================
function setMarquee(id, text) {
    const el = document.getElementById(id);
    const span = el.firstElementChild;
    text = text ?? "";

    if (span.dataset.text === text) return; // unchanged: don't restart the animation
    span.dataset.text = text;

    span.getAnimations().forEach(a => a.cancel());
    el.classList.remove("scrolling");
    span.textContent = text;

    if (span.offsetWidth > el.clientWidth) {
        // Too long for the box
        span.textContent = text + MARQUEE_GAP + text + MARQUEE_GAP;

        // Theme settings: use them only if they're sensible numbers, otherwise the defaults
        const speed = cssNumber("--marquee-speed", MARQUEE_SPEED, 0.1, 10000);
        const pause = cssNumber("--marquee-pause", MARQUEE_PAUSE, 0, 600);
        const scroll = span.offsetWidth / 2 / speed;
        const total = scroll + pause;
        span.animate(
            [
                { transform: "translateX(0)" },
                { transform: "translateX(0)", offset: pause / total },
                { transform: "translateX(-50%)" },
            ],
            { duration: total * 1000, iterations: Infinity },
        );

        el.classList.add("scrolling");
    }
}

// Re-measure the scrolling text whenever a font finishes loading
function remeasureMarquees() {
    document.querySelectorAll(".marquee").forEach(el => {
        const span = el.firstElementChild;
        const text = span.dataset.text;
        if (text === undefined) return;
        delete span.dataset.text;
        setMarquee(el.id, text);
    });
}

// Restarts the scroll animation from the beginning
function restartMarquees() {
    document.querySelectorAll(".marquee.scrolling").forEach(el => {
        el.firstElementChild.getAnimations().forEach(a => {
            a.currentTime = 0;
        });
    });
}

// ============================================================
// Equalizer
// ============================================================

// Rise instantly, fall gradually, so bars don't flicker
function smooth(was, target) {
    return target > was ? target : was * eqFall + target * (1 - eqFall);
}

// Levels spread over this many bars. Fewer bars than levels: each shows the highest of its share, so
// none of the music is left out. More: each takes the level at its place, between the two nearest
function spread(from, count) {
    if (!from.length) return new Array(count).fill(0);
    if (count < from.length) {
        const share = from.length / count;
        return Array.from({ length: count }, (_, i) => {
            const start = Math.floor(i * share);
            const end = Math.ceil((i + 1) * share);
            return Math.max(...from.slice(start, end));
        });
    }
    return Array.from({ length: count }, (_, i) => {
        const pos = count === 1 ? 0 : (i / (count - 1)) * (from.length - 1);
        const lo = Math.floor(pos);
        const hi = Math.min(lo + 1, from.length - 1);
        return from[lo] + (from[hi] - from[lo]) * (pos - lo);
    });
}

// The level each bar should have. Mirrored bars only need half as many: each side shows the same ones
function barTargets(levels, wide) {
    const count = eqMirror ? Math.ceil(eqBars.length / 2) : eqBars.length;
    // fewer than 8 bars come from the 8 levels, more from the 64
    const each = count === levels.length ? levels : spread(count < levels.length ? levels : wide, count);
    if (!eqMirror) return each;
    const middle = (eqBars.length - 1) / 2;
    return eqBars.map((_, i) => each[Math.floor(Math.abs(i - middle))]);
}

function resetPeaks() {
    barPeaks = eqBars.map(() => ({ at: 0, wait: 0 }));
}

// The marker goes up with the bar, waits there, then sinks until it meets the bar again
function movePeak(peak, level) {
    if (level >= peak.at) {
        peak.at = level;
        peak.wait = PEAK_WAIT;
    } else if (peak.wait > 0) {
        peak.wait -= 1;
    } else {
        peak.at = Math.max(level, peak.at - PEAK_DROP);
    }
}

// levels: the 8 bands. wide: the 64, for themes with more bars
function applySpectrum(levels, wide = []) {
    levels.forEach((target, i) => (eqLevels[i] = smooth(eqLevels[i], target)));
    // snap to whole blocks for the blocky LED look, or keep it smooth with --eq-steps: 0
    const snap = level => (eqSteps ? Math.round(level * eqSteps) / eqSteps : Number(level.toFixed(3)));
    barTargets(levels, wide).forEach((target, i) => {
        barLevels[i] = smooth(barLevels[i], target);
        setVar(eqBars[i], "--level", snap(barLevels[i]));
        if (!eqPeaks) return;
        movePeak(barPeaks[i], barLevels[i]);
        setVar(eqBars[i], "--peak", snap(barPeaks[i].at));
    });
    // bass level (0 to 1) for themes that react to the music, e.g. a glow
    const raw = Math.max(levels[0], levels[1], levels[2]);
    const punch = Math.pow(raw, 1.8);
    energy = punch > energy ? punch : energy * 0.55 + punch * 0.45;
    // only for themes that read it, so the browser skips needless work
    if (useEnergy) setVar(overlayEl, "--energy", energy.toFixed(2));
    updateRing();
}

// Made-up levels for the sample song: a beat in the bass, and slow waves over all of it
function sampleSpectrum() {
    const t = Date.now() / 1000;
    const beat = 1 - ((t * 2) % 1); // twice a second, from 1 down to 0
    // x: 0 for the lowest note, 1 for the highest
    const level = x => {
        const wave = 0.5 + 0.5 * Math.sin(t * 1.7 + x * 9) * Math.sin(t * 2.3 - x * 5);
        return 0.2 + 0.4 * wave * (1 - 0.4 * x) + 0.35 * beat * (1 - x) ** 2;
    };
    const bars = count => Array.from({ length: count }, (_, i) => level(i / (count - 1)));
    return { levels: bars(8), wide: bars(64) };
}

// The levels the app sent, or made-up ones while a preview shows the sample song
function showSpectrum(data) {
    const { levels, wide } = sampleShown() ? sampleSpectrum() : data;
    applySpectrum(levels, wide);
}

function updateSpectrum() {
    // skip the request if the theme doesn't include the equalizer
    if (!useSpectrum) return;
    if (window.__previewPaused) return;
    if (socketOpen) return;

    fetch(`${API}/spectrum`)
        .then(response => response.json())
        .then(showSpectrum)
        .catch(() => {}); // ignore errors while the server restarts
}

// ============================================================
// Sound wave (themes turn it on with #wave { display: block })
// ============================================================

// Draws the wave: 256 points, from -1 to 1. One as loud as `high` fills the height
function drawWave(points, high) {
    const scale = -1 / Math.max(high, WAVE_QUIET); // minus, because in a picture up is less
    wavePath.setAttribute("d", "M" + points.map((point, i) => `${i},${(point * scale).toFixed(3)}`).join("L"));
}

// How loud the sound is depends on the player's volume, so the loudest moment of the last seconds fills the height
function applyWave(points) {
    if (!waveSeconds) points = steadyWave(points);
    const loudest = Math.max(...points.map(Math.abs));
    waveHigh = Math.max(loudest, waveHigh * WAVE_KEEP);
    if (waveSeconds) {
        // a bar keeps the height it comes in with, or all of them would grow and shrink together
        addBar(loudest / Math.max(waveHigh, WAVE_QUIET));
        drawWaveform();
    } else {
        drawWave(points, waveHigh);
    }
}

// The new points, mixed with the last picture
function steadyWave(points) {
    waveShown = waveShown.map((was, i) => was * waveSteady + points[i] * (1 - waveSteady));
    return waveShown;
}

// Forgets how loud it was
function resetWave() {
    waveHigh = 0;
    waveBars.fill(0);
    waveShown.fill(0);
}

// Reads the theme's wave settings, and starts the waveform over when the number of bars changed
function buildWave() {
    waveSteady = cssNumber("--wave-steady", 0, 0, 0.95);
    waveSeconds = cssNumber("--wave-seconds", 0, 1, 60);
    waveMirror = cssSetting("--wave-mirror") !== "0";
    const count = Math.round(cssNumber("--wave-bars", WAVE_BARS, 0, WAVE_POINTS));
    waveSolid = count === 0;
    waveEl.toggleAttribute("data-solid", waveSeconds > 0 && waveSolid);
    // one more than it shows: the oldest slides out while the newest comes in
    const size = (count || WAVE_POINTS) + 1;
    if (waveBars.length !== size) waveBars = new Array(size).fill(0);
}

// How many bars the waveform has moved so far. The part after the point is how far it is on its way to the next
const waveMoved = () => (waveClock / (waveSeconds * 1000)) * (waveBars.length - 1);

// Moves the waveform on by the time that passed, and gives the newest bar this height
function addBar(height) {
    const before = Math.floor(waveMoved());
    const now = performance.now();
    waveClock += Math.min(now - waveTime, WAVE_BREAK);
    waveTime = now;
    for (let i = Math.floor(waveMoved()) - before; i > 0; i--) {
        waveBars.shift();
        waveBars.push(height);
    }
    waveBars.push(Math.max(waveBars.pop(), height));
}

// Draws the waveform: the newest bar on the right
function drawWaveform() {
    const last = waveBars.length - 1;
    const bars = waveBars.map((height, i) => {
        const x = WAVE_POINTS - 1 - ((last - i + (waveMoved() % 1)) / last) * (WAVE_POINTS - 1);
        // from the middle both ways (-1 is the top, 1 the bottom), or from the bottom up
        const [top, bottom] = waveMirror ? [-height, height] : [1 - 2 * height, 1];
        return { x: x.toFixed(2), top: top.toFixed(3), bottom: bottom.toFixed(3) };
    });
    const shown = bars.filter(bar => bar.x >= 0);
    const tops = shown.map(bar => `${bar.x},${bar.top}`);
    const bottoms = shown.map(bar => `${bar.x},${bar.bottom}`).reverse();
    const path = waveSolid
        ? `M${[...tops, ...bottoms].join("L")}Z`
        : shown.map(bar => `M${bar.x},${bar.top}V${bar.bottom}`).join("");
    wavePath.setAttribute("d", path);
}

// A made-up wave for the sample song: three notes together, on the same beat as sampleSpectrum
function sampleWave() {
    const t = Date.now() / 1000;
    const beat = 1 - ((t * 2) % 1);
    const swell = 0.7 + 0.3 * Math.sin(t * 1.3); // louder and quieter, so a waveform isn't the same all along
    return Array.from({ length: WAVE_POINTS }, (_, i) => {
        const x = (i / WAVE_POINTS) * 2 * Math.PI;
        const notes = 0.5 * Math.sin(x * 3) + 0.3 * Math.sin(x * 7 + t * 3) + 0.2 * Math.sin(x * 13 - t * 5);
        return notes * (0.4 + 0.6 * beat) * swell;
    });
}

// The wave the app sent, or a made-up one while a preview shows the sample song. Real music starts over after that,
// or it would start out as a flat line: the sample is much louder
function showWave(points) {
    if (waveSample !== sampleShown()) {
        waveSample = sampleShown();
        resetWave();
    }
    applyWave(waveSample ? sampleWave() : points);
}

// Until the live connection is open, which can take Firefox half a minute after the app restarts
function updateWave() {
    if (!useWave) return;
    if (window.__previewPaused) return;
    if (socketOpen) return;

    fetch(`${API}/wave`)
        .then(response => response.json())
        .then(data => showWave(data.wave))
        .catch(() => {}); // ignore errors while the server restarts
}

// ============================================================
// Live updates from the app
// ============================================================
let socket = null;
let socketOpen = false;

function connectSocket() {
    const asks = [useSpectrum && "spectrum=1", useWave && "wave=1"].filter(Boolean).join("&");
    socket = new WebSocket(API.replace(/^http/, "ws") + "/ws" + (asks && "?" + asks));
    socket.onopen = () => {
        socketOpen = true;
    };
    socket.onmessage = event => {
        const msg = JSON.parse(event.data);
        if (msg.type === "nowplaying") {
            applyNowPlaying(msg.data);
        } else if (msg.type === "spectrum" && !window.__previewPaused) {
            showSpectrum(msg);
        } else if (msg.type === "wave" && !window.__previewPaused) {
            showWave(msg.wave);
        }
    };
    socket.onclose = () => {
        socketOpen = false;
        setTimeout(connectSocket, 2000);
    };
    socket.onerror = () => socket.close();
}

// ============================================================
// Ring of bars around the record (themes opt in with --ring-bars: 48)
// ============================================================
let ringBars = [];

function buildRing() {
    const n = parseInt(cssSetting("--ring-bars"));
    if (!n) return;
    const ring = document.createElement("div");
    ring.id = "ring";
    for (let i = 0; i < n; i++) {
        const bar = document.createElement("i");
        bar.style.setProperty("--a", (360 / n) * i + "deg");
        ring.appendChild(bar);
        ringBars.push(bar);
    }
    overlayEl.appendChild(ring);
}

function updateRing() {
    const n = ringBars.length;
    ringBars.forEach((bar, i) => {
        const t = Math.abs((i / n) * 2 - 1);
        const pos = t * (eqLevels.length - 1);
        const lo = Math.floor(pos);
        const hi = Math.min(lo + 1, eqLevels.length - 1);
        const v = eqLevels[lo] + (eqLevels[hi] - eqLevels[lo]) * (pos - lo);
        setVar(bar, "--v", v.toFixed(2));
    });
}

// ============================================================
// Popup Mode (set by the theme's CSS variables: --popup, --popup-card, ...)
// ============================================================

function popupConfig() {
    return {
        enabled: cssSetting("--popup") === "1",
        card: cssSetting("--popup-card") || "album",
        cardMs: cssNumber("--popup-card-time", 2.5, 0.1, 600) * 1000,
        showMs: cssNumber("--popup-show-time", 7, 0.1, 600) * 1000,
    };
}

// Phases: "station" (album card) -> "track" (song info) -> "hidden"
function showPopup(albumText) {
    const cfg = popupConfig();
    popupTimers.forEach(clearTimeout);
    popupTimers = [];

    let cardText = "";
    if (cfg.card === "album") cardText = albumText || "";
    else if (cfg.card !== "none") cardText = cfg.card.replace(/^["']|["']$/g, ""); // strip quotes
    stationEl.textContent = cardText; // textContent, not innerHTML

    const cardMs = cardText ? cfg.cardMs : 0;
    overlayEl.dataset.phase = cardText ? "station" : "track";

    popupTimers.push(
        setTimeout(() => {
            overlayEl.dataset.phase = "track";
            restartMarquees();
        }, cardMs),
    );
    popupTimers.push(
        setTimeout(() => {
            overlayEl.dataset.phase = "hidden";
        }, cardMs + cfg.showMs),
    );

    // a gallery preview comes back after the popup ends, so it doesn't stay blank
    if (PREVIEW)
        popupTimers.push(
            setTimeout(
                () => {
                    overlayEl.dataset.phase = "track";
                },
                cardMs + cfg.showMs + 1200,
            ),
        );
}

// ============================================================
// Hide when paused: the theme's --hide-paused is how many seconds to wait first
// ============================================================

// The seconds to wait, or -1 for never. Previews never hide
function pausedWait() {
    return PREVIEW ? -1 : cssNumber("--hide-paused", -1, 0, 3600);
}

// Runs with every update from the server, so a wait that has already started is left to finish
function hideWhenPaused() {
    const wait = pausedWait();
    if (isPlaying || wait < 0) {
        clearTimeout(pausedTimer);
        pausedTimer = null;
        delete document.body.dataset.away;
        return;
    }
    pausedTimer ??= setTimeout(
        () => {
            document.body.dataset.away = "1";
        },
        Math.max(wait, PAUSED_MIN_WAIT) * 1000,
    );
}

// ============================================================
// Equalizer bars: 8 unless the theme sets --eq-bars, in blocks unless it sets --eq-steps: 0,
// and falling in about a second unless it sets --eq-fall. --eq-mirror: 1 puts the bass in the middle,
// and --eq-peaks: 1 adds a marker above each bar (drawn in style.css)
// ============================================================

// Runs at the start, and again when the editor changes a setting
function buildBars() {
    eqSteps = Math.round(cssNumber("--eq-steps", SEGMENTS, 0, 100));
    // twice the seconds keeps twice as long, and 0 keeps nothing: the bar drops at once
    eqFall = EQ_FALL ** (1 / cssNumber("--eq-fall", 1, 0, 10));
    eqMirror = cssSetting("--eq-mirror") === "1";
    const count = Math.round(cssNumber("--eq-bars", 8, 1, EQ_MAX_BARS));
    eqPeaks = cssSetting("--eq-peaks") === "1";
    overlayEl.toggleAttribute("data-peaks", eqPeaks);
    if (count === eqBars.length) return;

    eqEl.replaceChildren(...Array.from({ length: count }, () => document.createElement("span")));
    eqBars = [...eqEl.children];
    barLevels = new Array(count).fill(0);
    resetPeaks();
}

// ============================================================
// Parts switched on or off: --show-cover: 1 shows the cover, 0 hides it, and so on
// ============================================================
const PARTS = {
    cover: "artwork",
    title: "title",
    artist: "artist",
    album: "album",
    bar: "progress",
    time: "time",
    eq: "eq",
    wave: "wave",
};

// Lists the switched parts in data-show and data-hide, for style.css. "Show" is only for a part the theme hides,
// so one it already shows keeps its own layout. Runs at the start, and again when the editor changes a switch
function applyParts() {
    buildBars();
    buildWave();
    delete overlayEl.dataset.show;
    delete overlayEl.dataset.hide;
    const show = [];
    const hide = [];
    for (const [part, id] of Object.entries(PARTS)) {
        const setting = cssSetting(`--show-${part}`);
        const node = document.getElementById(id);
        // as the theme has it, whether or not this song has a cover
        const hidden = node.hidden;
        node.hidden = false;
        if (setting === "0") hide.push(part);
        else if (setting === "1" && getComputedStyle(node).display === "none") show.push(part);
        node.hidden = hidden;
    }
    if (show.length) overlayEl.dataset.show = show.join(" ");
    if (hide.length) overlayEl.dataset.hide = hide.join(" ");

    // the equalizer (or a theme asking with --spectrum) needs the music levels. Once the socket is open,
    // closing it makes it connect again and ask for them
    if (!useSpectrum && (getComputedStyle(eqEl).display !== "none" || cssSetting("--spectrum") === "1")) {
        useSpectrum = true;
        buildRing();
        socket?.close();
    }

    // the same for the sound wave
    if (!useWave && getComputedStyle(waveEl).display !== "none") {
        useWave = true;
        socket?.close();
    }
}
window.applyParts = applyParts;

// ============================================================
// Start
// ============================================================

// Runs once the theme has loaded (or failed to load)
function start() {
    applyParts();
    useProgress = themeReads("--progress");
    useEnergy = themeReads("--energy");
    // a theme that hides when paused starts hidden, until the app says that music is playing
    if (pausedWait() >= 0) document.body.dataset.away = "start";
    overlayEl.dataset.phase = PREVIEW ? "track" : popupConfig().enabled ? "hidden" : "visible"; // always set a phase
    setInterval(updateNowPlaying, NOWPLAYING_POLL_MS);
    setInterval(tickProgressBar, PROGRESS_TICK_MS);
    setInterval(updateSpectrum, SPECTRUM_POLL_MS);
    setInterval(updateWave, SPECTRUM_POLL_MS);
    updateNowPlaying();
    connectSocket();
    // Tell the gallery (if this is a preview) that the theme is applied
    window.overlayReady = true;
    window.dispatchEvent(new Event("overlay-ready"));
}

// Re-measure scrolling text whenever a font finishes loading
document.fonts.addEventListener("loadingdone", remeasureMarquees);
document.fonts.ready.then(remeasureMarquees);

applyBackground();
applyScale();
loadTheme(theme);
