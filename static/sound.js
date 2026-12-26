// The overlay's equalizer, sound wave and ring of bars: everything that moves with the music (loaded before script.js)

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

const eqEl = document.getElementById("eq");
let eqBars = [...document.querySelectorAll("#eq span")]; // 8, or as many as the theme's --eq-bars
const waveEl = document.getElementById("wave");
const wavePath = waveEl.querySelector("path");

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
