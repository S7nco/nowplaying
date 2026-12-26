// Theme editor (editor.html): the controls, and the lists they pick from. Loaded before editor.js

// ============================================================
// The controls
// "vars" are the variables a control sets. "read" finds the current value in the preview
// ============================================================
const style = (selector, property) => doc => doc.defaultView.getComputedStyle(doc.querySelector(selector))[property];
// a border as "width style color", e.g. "2px solid rgb(17, 17, 17)"
const border = selector => doc => {
    const cs = doc.defaultView.getComputedStyle(doc.querySelector(selector));
    return `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`;
};
// a variable straight from the theme's :root, for settings that change no style (like popup timing)
const variable = name => doc => doc.defaultView.getComputedStyle(doc.documentElement).getPropertyValue(name).trim();

// A part switched on or off with its --show- variable (see THEMES.md). "auto" leaves it as the theme has it.
// All three are tried, as a part the theme shows only looks different when hidden
const partSwitch = (id, group, label, about, name) => ({
    id,
    group,
    label,
    type: "choice",
    options: [
        ["auto", "As the theme has it"],
        ["1", "Yes"],
        ["0", "No"],
    ],
    trials: ["auto", "1", "0"],
    about,
    vars: [name],
    read: doc => variable(name)(doc) || "auto",
    asTheme: "auto", // the choice that means "as the theme has it": picking it takes the change away
});

// Whether the theme shows the equalizer, for the settings of its bars
const eqShown = doc => doc.defaultView.getComputedStyle(doc.getElementById("eq")).display !== "none";

// The color of the equalizer's bars: the theme's --eq-color, or else the color they're painted in
const eqColor = doc => {
    const bar = doc.querySelector("#eq span");
    const colorsOf = part => {
        const cs = doc.defaultView.getComputedStyle(bar, part);
        return `${cs.backgroundImage} ${cs.backgroundColor}`.match(new RegExp(COLOR, "g")) ?? []; // COLOR is in editor-values.js
    };
    const painted = ["::after", "::before", null].flatMap(colorsOf).find(color => readColor(color).alpha);
    // read from a hidden box, which turns any kind of color into a plain one
    const box = doc.createElement("div");
    box.style.display = "none";
    box.style.color = `var(--eq-color, ${painted ?? "white"})`;
    bar.parentElement.append(box);
    const color = doc.defaultView.getComputedStyle(box).color;
    box.remove();
    return color;
};

// Whether the theme shows the sound wave, and whether as a waveform (--wave-seconds) or as the line itself.
// cssNumber is the overlay's own, so a value it ignores counts as missing here too
const waveShown = doc => style("#wave", "display")(doc) !== "none";
const waveSeconds = doc => doc.defaultView.cssNumber("--wave-seconds", 0, 1, 60);

// The wave's height without the room a theme leaves around it, like waveform's for its round ends
const waveHeight = doc => {
    const cs = doc.defaultView.getComputedStyle(doc.getElementById("wave"));
    const room = cs.boxSizing === "border-box" ? parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) : 0;
    return `${parseFloat(cs.height) - room}px`;
};

// The parts of the overlay, in the order of their buttons
const GROUPS = [
    "Text",
    "Title",
    "Artist",
    "Album",
    "Time",
    "Cover",
    "Progress bar",
    "Equalizer",
    "Sound wave",
    "Panel",
    "Theme colors",
    "Popup",
];

// "min" and "max" are a size slider's range; "limits" is how far a typed number may go; "step" is 1 unless given
const CONTROLS = [
    // Text Group Variables ==================================================
    {
        id: "font",
        group: "Text",
        label: "Font",
        type: "font",
        about: "The font for all the text",
        vars: ["--font"],
        read: style("#title", "fontFamily"),
    },
    {
        id: "text",
        group: "Text",
        label: "Text color",
        type: "color",
        about: "Artist, album and other text",
        vars: ["--text"],
        read: style("#artist", "color"),
    },
    {
        id: "accent",
        group: "Text",
        label: "Accent color",
        hint: "Bar and highlights",
        type: "color",
        about: "The main highlight color. The progress bar and title use it unless they have their own",
        vars: ["--accent"],
        read: style("#progress-bar", "backgroundColor"),
    },
    {
        id: "secondaryOpacity",
        group: "Text",
        label: "Artist and album opacity",
        type: "percent",
        min: 0,
        max: 100,
        limits: [0, 100],
        about: "How see-through the album and artist are: 100% is solid",
        vars: ["--secondary-opacity"],
        read: style("#artist", "opacity"),
    },
    {
        id: "textAlign",
        group: "Text",
        label: "Text alignment",
        type: "choice",
        options: [
            ["left", "Left"],
            ["center", "Center"],
            ["right", "Right"],
        ],
        about: "Where the text is placed on the overlay",
        vars: ["--text-align"],
        read: style("#song-info", "textAlign"),
    },
    // Title Group Variables ==================================================
    partSwitch("showTitle", "Title", "Show the title", "Whether the title shows", "--show-title"),
    {
        id: "titleSize",
        group: "Title",
        label: "Title size",
        type: "size",
        min: 10,
        max: 72,
        limits: [1, 200],
        about: "How big the song title is",
        vars: ["--title-size"],
        read: style("#title", "fontSize"),
    },
    {
        id: "titleWeight",
        group: "Title",
        label: "Title font weight",
        type: "choice",
        options: [
            ["400", "Normal"],
            ["500", "Medium"],
            ["700", "Bold"],
        ],
        about: "How bold the title is",
        vars: ["--title-weight"],
        read: style("#title", "fontWeight"),
    },
    {
        id: "titleLetterSpacing",
        group: "Title",
        label: "Title letter spacing",
        type: "size",
        min: -2,
        max: 10,
        limits: [-20, 100],
        about: "How spaced apart the title letters are",
        vars: ["--title-spacing"],
        read: style("#title", "letterSpacing"),
    },
    {
        id: "titleTransform",
        group: "Title",
        label: "Title capitals",
        type: "choice",
        options: [
            ["none", "As written"],
            ["uppercase", "ALL CAPS"],
            ["lowercase", "all lowercase"],
            ["capitalize", "Each Word"],
        ],
        about: "Whether the title is in capitals",
        vars: ["--title-transform"],
        read: style("#title", "textTransform"),
    },
    {
        id: "titleColor",
        group: "Title",
        label: "Title color",
        type: "color",
        about: "The song title",
        vars: ["--title-color"],
        read: style("#title", "color"),
    },
    {
        id: "textShadow",
        group: "Text",
        label: "Text shadow",
        type: "shadow",
        about: "The shadow behind its text: its color, how far it falls and how soft it is",
        vars: ["--text-shadow"],
        read: style("body", "textShadow"),
    },
    // Artist Group Variables ==================================================
    partSwitch("showArtist", "Artist", "Show the artist", "Whether the artist shows", "--show-artist"),
    {
        id: "artistSize",
        group: "Artist",
        label: "Artist size",
        type: "size",
        min: 10,
        max: 72,
        limits: [1, 200],
        about: "How big the artist name is",
        vars: ["--artist-size"],
        read: style("#artist", "fontSize"),
    },
    {
        id: "artistWeight",
        group: "Artist",
        label: "Artist font weight",
        type: "choice",
        options: [
            ["400", "Normal"],
            ["500", "Medium"],
            ["700", "Bold"],
        ],
        about: "How bold the artist is",
        vars: ["--artist-weight"],
        read: style("#artist", "fontWeight"),
    },
    {
        id: "artistLetterSpacing",
        group: "Artist",
        label: "Artist letter spacing",
        type: "size",
        min: -2,
        max: 10,
        limits: [-20, 100],
        about: "How spaced apart the artist letters are",
        vars: ["--artist-spacing"],
        read: style("#artist", "letterSpacing"),
    },
    {
        id: "artistTransform",
        group: "Artist",
        label: "Artist capitals",
        type: "choice",
        options: [
            ["none", "As written"],
            ["uppercase", "ALL CAPS"],
            ["lowercase", "all lowercase"],
            ["capitalize", "Each Word"],
        ],
        about: "Whether the artist is in capitals",
        vars: ["--artist-transform"],
        read: style("#artist", "textTransform"),
    },
    // Album Group Variables ==================================================
    partSwitch("showAlbum", "Album", "Show the album", "Whether the album shows", "--show-album"),
    {
        id: "albumSize",
        group: "Album",
        label: "Album size",
        type: "size",
        min: 10,
        max: 72,
        limits: [1, 200],
        about: "How big the album is",
        vars: ["--album-size"],
        read: style("#album", "fontSize"),
    },
    {
        id: "albumWeight",
        group: "Album",
        label: "Album font weight",
        type: "choice",
        options: [
            ["400", "Normal"],
            ["500", "Medium"],
            ["700", "Bold"],
        ],
        about: "How bold the album is",
        vars: ["--album-weight"],
        read: style("#album", "fontWeight"),
    },
    {
        id: "albumLetterSpacing",
        group: "Album",
        label: "Album letter spacing",
        type: "size",
        min: -2,
        max: 10,
        limits: [-20, 100],
        about: "How spaced apart the album letters are",
        vars: ["--album-spacing"],
        read: style("#album", "letterSpacing"),
    },
    {
        id: "albumTransform",
        group: "Album",
        label: "Album capitals",
        type: "choice",
        options: [
            ["none", "As written"],
            ["uppercase", "ALL CAPS"],
            ["lowercase", "all lowercase"],
            ["capitalize", "Each Word"],
        ],
        about: "Whether the album is in capitals",
        vars: ["--album-transform"],
        read: style("#album", "textTransform"),
    },
    // Time Group Variables ==================================================
    partSwitch("showTime", "Time", "Show the time", "Whether the elapsed and total time show", "--show-time"),
    {
        id: "timeSize",
        group: "Time",
        label: "Time size",
        type: "size",
        min: 10,
        max: 72,
        limits: [1, 200],
        about: "How big the elapsed and total time is",
        vars: ["--time-size"],
        read: style("#time", "fontSize"),
    },
    {
        id: "timeWeight",
        group: "Time",
        label: "Time font weight",
        type: "choice",
        options: [
            ["400", "Normal"],
            ["500", "Medium"],
            ["700", "Bold"],
        ],
        about: "How bold the time is",
        vars: ["--time-weight"],
        read: style("#time", "fontWeight"),
    },
    {
        id: "timeLetterSpacing",
        group: "Time",
        label: "Time letter spacing",
        type: "size",
        min: -2,
        max: 10,
        limits: [-20, 100],
        about: "How spaced apart the time's numbers are",
        vars: ["--time-spacing"],
        read: style("#time", "letterSpacing"),
    },
    {
        id: "timeOpacity",
        group: "Time",
        label: "Time opacity",
        type: "percent",
        min: 0,
        max: 100,
        limits: [0, 100],
        about: "How see-through the time is: 100% is solid",
        vars: ["--time-opacity"],
        read: style("#time", "opacity"),
    },
    {
        id: "timeColor",
        group: "Time",
        label: "Time color",
        type: "color",
        about: "The elapsed and total time",
        vars: ["--time-color"],
        read: style("#time", "color"),
    },
    // Cover Group Variables ==================================================
    partSwitch("showCover", "Cover", "Show the cover", "Whether the cover shows", "--show-cover"),
    {
        id: "cover",
        group: "Cover",
        label: "Cover size",
        type: "size",
        min: 40,
        max: 300,
        limits: [10, 600],
        about: "The width and height of the cover",
        vars: ["--artwork-width", "--artwork-height"],
        read: style("#artwork", "width"),
    },
    {
        id: "coverCorners",
        group: "Cover",
        label: "Cover corners",
        type: "size",
        min: 0,
        max: 60,
        limits: [0, 300],
        about: "How round the cover's corners are",
        vars: ["--artwork-radius"],
        read: doc => {
            const cover = doc.querySelector("#artwork");
            const corner = doc.defaultView.getComputedStyle(cover).borderTopLeftRadius;
            if (corner.endsWith("%")) {
                return (parseFloat(corner) / 100) * cover.offsetWidth;
            }
            return corner;
        },
    },
    {
        id: "coverShadow",
        group: "Cover",
        label: "Cover shadow",
        type: "shadow",
        spread: true,
        about: "The shadow behind the cover: its color, how far it falls and how soft it is",
        vars: ["--artwork-shadow"],
        read: style("#artwork", "boxShadow"),
    },
    {
        id: "coverBorder",
        group: "Cover",
        label: "Cover border",
        type: "border",
        about: "Whether the cover has a border around it",
        vars: ["--artwork-border"],
        read: border("#artwork"),
    },
    {
        id: "coverFilter",
        group: "Cover",
        label: "Cover filter",
        type: "filter",
        about: "Changes how the cover looks, like blurred or black and white. Its shadow and border change with it",
        vars: ["--artwork-filter"],
        read: style("#artwork", "filter"),
    },
    // Progress Bar Group Variables ==================================================
    partSwitch("showBar", "Progress bar", "Show the bar", "Whether the progress bar shows", "--show-bar"),
    {
        id: "barFill",
        group: "Progress bar",
        label: "Bar fill",
        hint: "Played part",
        type: "color",
        about: "The played part of the progress bar",
        vars: ["--bar-color"],
        read: style("#progress-bar", "backgroundColor"),
    },
    {
        id: "barTrack",
        group: "Progress bar",
        label: "Bar track",
        hint: "Part still to play",
        type: "color",
        about: "The part of the progress bar still to play",
        vars: ["--track"],
        read: style("#progress", "backgroundColor"),
    },
    {
        id: "barThickness",
        group: "Progress bar",
        label: "Bar thickness",
        type: "size",
        min: 1,
        max: 20,
        limits: [1, 100],
        about: "How thick the progress bar is",
        vars: ["--bar-height"],
        read: style("#progress", "height"),
    },
    {
        id: "barCorners",
        group: "Progress bar",
        label: "Bar corners",
        type: "size",
        min: 0,
        max: 10,
        limits: [0, 999],
        about: "How round the progress bar's corners are",
        vars: ["--bar-radius"],
        read: style("#progress", "borderTopLeftRadius"),
    },
    // Panel Group Variables ==================================================
    {
        id: "background",
        group: "Panel",
        label: "Background",
        type: "fill",
        about: "The panel behind the cover and text",
        vars: ["--panel-bg"],
        read: doc => panelFill(doc), // panelFill is in editor-values.js, which loads after this file
    },
    {
        id: "radius",
        group: "Panel",
        label: "Corners",
        type: "size",
        min: 0,
        max: 60,
        limits: [0, 500],
        about: "How round the panel's corners are",
        vars: ["--radius"],
        read: style("#overlay", "borderTopLeftRadius"),
    },
    {
        id: "padding",
        group: "Panel",
        label: "Padding",
        type: "size",
        min: 0,
        max: 60,
        limits: [0, 200],
        about: "Space between the panel's edge and what's inside it",
        vars: ["--padding"],
        read: style("#overlay", "paddingTop"),
    },
    {
        id: "overlayWidth",
        group: "Panel",
        label: "Overlay width",
        type: "size",
        min: 100,
        max: 1200,
        limits: [50, 2000],
        about: "How wide the overlay is. Change the OBS source to match: the size is under the preview",
        vars: ["--overlay-width"],
        read: style("#overlay", "width"),
    },
    {
        id: "overlayHeight",
        group: "Panel",
        label: "Overlay height",
        type: "size",
        min: 40,
        max: 400,
        limits: [20, 1000],
        about: "How tall the overlay is. Change the OBS source to match: the size is under the preview",
        vars: ["--overlay-height"],
        read: style("#overlay", "height"),
    },
    {
        id: "gap",
        group: "Panel",
        label: "Gap",
        type: "size",
        min: 0,
        max: 60,
        limits: [0, 200],
        about: "Space between the cover and the text",
        vars: ["--gap"],
        read: style("#overlay", "columnGap"),
    },
    {
        id: "panelBorder",
        group: "Panel",
        label: "Overlay border",
        type: "border",
        about: "Whether the overlay has a border",
        vars: ["--border"],
        read: border("#overlay"),
    },
    {
        id: "hidePaused",
        group: "Panel",
        label: "Hide when paused",
        type: "choice",
        options: [
            ["off", "Never"],
            ["0", "Right away"],
            ["5", "After 5 seconds"],
            ["10", "After 10 seconds"],
            ["30", "After 30 seconds"],
            ["60", "After 1 minute"],
        ],
        about: "Whether the overlay hides while the music is paused or stopped. The previews always show it",
        vars: ["--hide-paused"],
        read: doc => variable("--hide-paused")(doc) || "off",
        when: () => true, // it changes nothing in the preview, so trying it out can't tell
    },
    // Equalizer Group Variables ==================================================
    {
        ...partSwitch("showEq", "Equalizer", "Show the equalizer", "Whether the equalizer shows", "--show-eq"),
        // only for themes that style the equalizer's bars: without that, it shows nothing
        when: doc =>
            [...(doc.getElementById("theme-link").sheet?.cssRules ?? [])].some(rule => rule.cssText.includes("#eq")),
    },
    {
        id: "eqBars",
        group: "Equalizer",
        label: "Equalizer bars",
        type: "choice",
        options: ["8", "16", "32", "48", "64", "96", "128"].map(n => [n, n]),
        about: "How many bars the equalizer has. With any other number than 8, they follow 64 finer bands",
        vars: ["--eq-bars"],
        read: doc => variable("--eq-bars")(doc) || "8",
        when: eqShown,
    },
    {
        id: "eqSteps",
        group: "Equalizer",
        label: "Equalizer look",
        type: "choice",
        options: [
            ["16", "Blocks"],
            ["0", "Smooth"],
        ],
        about: "Whether the bars move in blocks or smoothly",
        vars: ["--eq-steps"],
        read: doc => variable("--eq-steps")(doc) || "16",
        when: eqShown,
    },
    {
        id: "eqMirror",
        group: "Equalizer",
        label: "Equalizer layout",
        type: "choice",
        options: [
            ["0", "Bass on the left"],
            ["1", "Bass in the middle"],
        ],
        about: "Where the bass is. In the middle, the high notes are on both sides",
        vars: ["--eq-mirror"],
        read: doc => (variable("--eq-mirror")(doc) === "1" ? "1" : "0"),
        when: eqShown,
    },
    {
        id: "eqBarWidth",
        group: "Equalizer",
        label: "Equalizer bar width",
        type: "size",
        min: 1,
        max: 40,
        limits: [1, 200],
        about: "How wide each of the equalizer's bars is",
        vars: ["--eq-bar-width"],
        read: style("#eq span", "width"),
    },
    {
        id: "eqGap",
        group: "Equalizer",
        label: "Equalizer bar gap",
        type: "size",
        min: 0,
        max: 50,
        limits: [0, 100],
        about: "How wide apart the equalizer bars are",
        vars: ["--eq-gap"],
        read: style("#eq", "columnGap"),
    },
    {
        id: "eqColor",
        group: "Equalizer",
        label: "Equalizer color",
        type: "color",
        about: "The equalizer's bars",
        vars: ["--eq-color"],
        read: eqColor,
    },
    {
        id: "eqPeaks",
        group: "Equalizer",
        label: "Equalizer peaks",
        type: "choice",
        options: [
            ["0", "Off"],
            ["1", "On"],
        ],
        about: "A marker above each bar that shows how high it just was",
        vars: ["--eq-peaks"],
        read: doc => (variable("--eq-peaks")(doc) === "1" ? "1" : "0"),
        // a theme that cuts its bars to their height, like cp2077-radio, would cut the markers off too
        when: doc => eqShown(doc) && style("#eq span", "clipPath")(doc) === "none",
    },
    {
        id: "eqFall",
        group: "Equalizer",
        label: "Equalizer fall time",
        type: "seconds",
        fallback: 1,
        min: 0,
        max: 3,
        limits: [0, 10],
        about: "How long the bars take to fall after a beat. At 0 they drop at once",
        vars: ["--eq-fall"],
        read: variable("--eq-fall"),
        // the ring of bars around a record falls the same way
        when: doc => eqShown(doc) || !!doc.getElementById("ring"),
    },
    // Sound Wave Group Variables ==================================================
    {
        ...partSwitch("showWave", "Sound wave", "Show the sound wave", "Whether the sound wave shows", "--show-wave"),
        // only for themes that style the wave: in others it would land wherever there's room
        when: doc =>
            [...(doc.getElementById("theme-link").sheet?.cssRules ?? [])].some(rule => rule.cssText.includes("#wave")),
    },
    {
        id: "waveColor",
        group: "Sound wave",
        label: "Sound wave color",
        type: "color",
        about: "What color the sound wave is",
        vars: ["--wave-color"],
        read: style("#wave path", "stroke"),
    },
    {
        id: "waveWidth",
        group: "Sound wave",
        label: "Sound wave thickness",
        type: "size",
        min: 1,
        max: 20,
        limits: [0.5, 100],
        step: 0.5,
        about: "How thick the line is, or each bar of a waveform",
        vars: ["--wave-width"],
        read: style("#wave path", "strokeWidth"),
        when: waveShown,
    },
    {
        id: "waveHeight",
        group: "Sound wave",
        label: "Sound wave height",
        type: "size",
        min: 10,
        max: 200,
        limits: [1, 1000],
        about: "How tall the loudest moment is",
        vars: ["--wave-height"],
        read: waveHeight,
    },
    {
        id: "waveSteady",
        group: "Sound wave",
        label: "Sound wave steadiness",
        type: "percent",
        min: 0,
        max: 95,
        limits: [0, 95],
        about: "How calmly the line moves. Higher is calmer, but follows the music a little later",
        vars: ["--wave-steady"],
        read: doc => doc.defaultView.cssNumber("--wave-steady", 0, 0, 0.95),
        when: doc => waveShown(doc) && !waveSeconds(doc),
    },
    {
        id: "waveSeconds",
        group: "Sound wave",
        label: "Sound wave length",
        type: "seconds",
        fallback: 5,
        min: 1,
        max: 20,
        limits: [1, 60],
        about: "How many seconds of the song the waveform shows. More seconds scroll by more slowly",
        vars: ["--wave-seconds"],
        read: variable("--wave-seconds"),
        when: doc => waveShown(doc) && waveSeconds(doc) > 0,
    },
    {
        id: "waveBars",
        group: "Sound wave",
        label: "Sound wave bars",
        type: "choice",
        options: [["0", "One solid shape"], ...["20", "40", "60", "80", "100", "150", "200"].map(n => [n, n])],
        about: "How many bars the waveform has, or one solid shape without bars",
        vars: ["--wave-bars"],
        read: doc => String(Math.round(doc.defaultView.cssNumber("--wave-bars", 100, 0, 256))),
        when: doc => waveShown(doc) && waveSeconds(doc) > 0,
    },
    {
        id: "waveMirror",
        group: "Sound wave",
        label: "Sound wave layout",
        type: "choice",
        options: [
            ["1", "From the middle"],
            ["0", "From the bottom"],
        ],
        about: "Whether the waveform grows both ways from the middle, or up from the bottom",
        vars: ["--wave-mirror"],
        read: doc => (variable("--wave-mirror")(doc) === "0" ? "0" : "1"),
        when: doc => waveShown(doc) && waveSeconds(doc) > 0,
    },
    // Popup Group Variables ==================================================
    {
        id: "popupShowTime",
        group: "Popup",
        label: "Popup show time",
        type: "seconds",
        fallback: 7,
        min: 1,
        max: 20,
        limits: [0.1, 600],
        about: "How long the popup stays up after a song starts",
        vars: ["--popup-show-time"],
        read: variable("--popup-show-time"),
        when: doc => variable("--popup")(doc) === "1",
    },
    {
        id: "popupCardShowTime",
        group: "Popup",
        label: "Popup card show time",
        type: "seconds",
        fallback: 2.5,
        min: 1,
        max: 20,
        limits: [0.1, 600],
        about: "How long the album card shows before the song",
        vars: ["--popup-card-time"],
        read: variable("--popup-card-time"),
        when: doc => variable("--popup")(doc) === "1" && variable("--popup-card")(doc) !== "none",
    },
];

// The theme's own color settings, like the gradient theme's --grad-a: plain colors set in its :root.
// "text" is the theme's CSS file, for the comments that say what each one is
function themeColors(doc, text) {
    const ours = new Set(CONTROLS.flatMap(c => c.vars));
    const found = new Map();
    for (const rule of doc.getElementById("theme-link").sheet?.cssRules || []) {
        if (rule.selectorText !== ":root") continue;
        for (const name of rule.style) {
            const value = rule.style.getPropertyValue(name).trim();
            if (!name.startsWith("--") || ours.has(name) || value.includes("var(") || !CSS.supports("color", value))
                continue;
            // "--grad-b2" -> "Grad b2"
            const label = name
                .slice(2)
                .replace(/[-_]+/g, " ")
                .replace(/^./, c => c.toUpperCase());
            // "--ink: #1e2a6b;   /* ballpoint pen color for the text */" -> "Ballpoint pen color for the text"
            const said = text.match(new RegExp(`${name}\\s*:[^;\\n]*;[ \\t]*/\\*\\s*(.*?)\\s*\\*/`))?.[1];
            const about = said ? said.replace(/^./, c => c.toUpperCase()) : "";
            found.set(name, {
                id: "own" + name,
                group: "Theme colors",
                label,
                hint: about || name,
                about,
                type: "color",
                vars: [name],
                read: d => d.defaultView.getComputedStyle(d.documentElement).getPropertyValue(name),
                keepAlpha: readColor(value).alpha, // a see-through color stays as see-through
            });
        }
    }
    return [...found.values()];
}

// A size the theme takes from its own variable, like cassette's --overlay-width: var(--w).
// The slider then changes --w, so everything the theme draws from it follows
function ownVar(doc, name) {
    const valueOf = n => {
        let value = "";
        for (const rule of doc.getElementById("theme-link").sheet?.cssRules || []) {
            if (rule.selectorText === ":root") value = rule.style.getPropertyValue(n).trim() || value;
        }
        return value;
    };
    let current = name;
    const seen = new Set();
    while (true) {
        const next = valueOf(current).match(/^var\((--[\w-]+)\)$/)?.[1];
        if (!next) return current;
        if (seen.has(next)) return name;
        seen.add(current);
        current = next;
    }
}

// The variables a theme also sets inside @media, @supports or @container,
// where they can win over the editor's saved value
function conditionalVars(doc) {
    const found = new Set();
    const walk = (rules, inside) => {
        for (const rule of rules) {
            if (rule.selectorText === ":root") {
                if (inside) for (const name of rule.style) found.add(name);
            } else if (rule.cssRules) {
                walk(rule.cssRules, inside || "conditionText" in rule);
            }
        }
    };
    walk(doc.getElementById("theme-link").sheet?.cssRules || [], false);
    return found;
}

const FONTS = [
    "sans-serif",
    "serif",
    "monospace",
    "Segoe UI",
    "Arial",
    "Verdana",
    "Trebuchet MS",
    "Georgia",
    "Times New Roman",
    "Consolas",
    "Courier New",
    "Impact",
    "Comic Sans MS",
    "Segoe Print",
];

// Two different values per variable: if the preview looks different between them, the theme uses it
const TRIALS = {
    color: ["rgb(1, 2, 3)", "rgb(4, 5, 6)"],
    fill: ["rgb(1, 2, 3)", "rgb(4, 5, 6)"],
    filter: ["blur(1px)", "blur(3px)"],
    font: ["Courier New", "Impact"],
    size: ["11px", "47px"],
    percent: ["0", "1"],
    shadow: ["rgb(1, 2, 3) 1px 1px 1px", "rgb(4, 5, 6) 6px 6px 9px"],
    border: ["1px solid rgb(1, 2, 3)", "5px solid rgb(4, 5, 6)"],
};

// The cover's filters: the name to show, the unit, the end of the slider, and the amount one starts with
const FILTERS = {
    none: { label: "None" },
    blur: { label: "Blur", unit: "px", max: 20, start: 4 },
    brightness: { label: "Brightness", unit: "%", max: 200, start: 120 },
    contrast: { label: "Contrast", unit: "%", max: 200, start: 120 },
    saturate: { label: "Color strength", unit: "%", max: 200, start: 150 },
    grayscale: { label: "Black and white", unit: "%", max: 100, start: 100 },
    sepia: { label: "Sepia", unit: "%", max: 100, start: 60 },
    "hue-rotate": { label: "Shift colors", unit: "°", max: 360, start: 90 },
};
