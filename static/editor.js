// Theme editor page script (editor.html)
// The preview is the real overlay in a frame. Changes are set as CSS variables on it,
// and "Copy CSS" gives the theme with those variables added at the end

// ============================================================
// State: the changes made, and the history for Undo and Redo
// ============================================================
let themes = [];
let controls = CONTROLS; // this theme's: the standard ones and its own colors
let theme = ""; // the theme being edited
let changes = {}; // control id -> value, only for what was changed
let comparing = false; // true while Compare is held: the preview shows the theme without the changes
let past = [];
let future = [];
let copied = true; // false once there are changes that weren't copied or saved
let frame = null;
let shown = null; // the preview on screen; frame is the newest, which may still be loading
let themeText = ""; // the theme's CSS file, for the comments beside its own colors
let builtState = ""; // what decided which controls show, when they were made (see controlState)
let keptRows = new Set(); // controls that only show because they were changed: their part is switched off
const rows = new Map(); // control id -> its row on the page
const parts = new Map(); // the part's name -> its button at the top and the section with its settings
let openPart = GROUPS[0]; // the part and the setting that were opened last, to show them again on the next theme
let openSetting = "";
let newItems = 0; // how many list items (shadow layers) were added, so each gets its own id

const $ = id => document.getElementById(id);
const capital = text => text.replace(/^./, c => c.toUpperCase());

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// One step that Undo can take back. "before" is what the changes were before it
function record(before) {
    if (same(before, changes)) return;
    past.push(before);
    future = [];
    copied = false;
    updateButtons();
}

function goTo(state) {
    changes = state;
    copied = false;
    $("output").hidden = true;
    applyAll();
    showValues();
    updateButtons();
}

function undo() {
    if (!past.length) return;
    future.push(changes);
    goTo(past.pop());
}

function redo() {
    if (!future.length) return;
    past.push(changes);
    goTo(future.pop());
}

// a shadow with no place, blur or size can't be seen. A theme without a shadow has one of these, to start from
const noShadow = ({ x, y, blur, spread }) => !x && !y && !blur && !spread;

// What a closed line says its setting is, like "2 shadows"
function inShort(type, value) {
    const count = (list, one) => (list.length ? `${list.length} ${one}${list.length > 1 ? "s" : ""}` : "None");
    if (type === "border") return value.width ? value.width + "px" : "None";
    if (type === "shadow")
        return count(
            value.layers.filter(l => !l.off && !noShadow(l)),
            "shadow",
        );
    if (type === "filter") {
        const on = value.filters.filter(f => !f.off && f.kind !== "none");
        return on.length === 1 ? (FILTERS[on[0].kind]?.label ?? "Other") : count(on, "filter");
    }
    const [first, ...more] = value.stops;
    if (more.length) return count(value.stops, "color");
    return first.alpha ? first.color : "None";
}

function updateButtons() {
    $("undo").disabled = !past.length;
    $("redo").disabled = !future.length;
    $("reset").disabled = !Object.keys(changes).length;
    $("compare").disabled = !Object.keys(changes).length;
    rows.forEach((row, id) => {
        const changed = part => {
            if (!(id in changes)) return false;
            // no part (a simple control), or a gradient that a picked color replaced: the whole control counts
            if (!part || row.gradient) return true;
            return !same(row.partOf(changes[id], part), row.partOf(row.original, part));
        };
        row.classList.toggle("changed", changed(row.partName));
        row.extras?.forEach(extra => extra.classList.toggle("changed", changed(extra.partName)));
        if (!row.fold) return;
        row.fold?.classList.toggle("changed", id in changes);
        // a gradient the controls can't show has no colors to count
        const gradient = row.gradient && !(id in changes);
        row.now.textContent = gradient ? "Gradient" : inShort(row.type, changes[id] ?? row.original);
    });
    // a dot on the parts with changes, since only one part shows at a time
    parts.forEach(({ button }, name) => {
        const changed = controls.some(c => c.group === name && c.id in changes);
        button.classList.toggle("changed", changed);
    });
}

const unsaved = () => !copied && Object.keys(changes).length > 0;

function showMessage(text) {
    $("statusUpdate").textContent = text;
    $("statusUpdate").hidden = !text;
}

function saveTarget(name) {
    const customNames = themes.find(t => t.name === "custom")?.themes || [];
    if (customNames.includes(name)) return name;
    if (customNames.includes("custom-" + name)) return "custom-" + name;
    return null;
}

// ============================================================
// Values: what a control's value means in CSS
// ============================================================
function cssValue(control, value) {
    if (control.type === "size") return value + "px";
    if (control.type === "font") return /^(sans-serif|serif|monospace)$/.test(value) ? value : `"${value}"`;
    if (control.type === "percent") return String(value / 100);
    if (control.type === "choice") return value;
    if (control.type === "shadow") {
        const one = ({ color, alpha, x, y, blur, spread, inset, off }) => {
            if (off) return "";
            if (!x && !y && !blur && !spread) return "";
            // text shadows can't have a spread, so it's only written when there is one
            const size = `${x}px ${y}px ${blur}px${spread ? ` ${spread}px` : ""}`;
            return `${inset ? "inset " : ""}${size} ${cssValue({ alpha: true }, { color, alpha })}`;
        };
        return value.layers.map(one).filter(Boolean).join(", ") || "none";
    }
    if (control.type === "border") {
        const { width, style, color, alpha } = value;
        if (!width) return "none";
        return `${width}px ${style === "none" ? "solid" : style} ${cssValue({ alpha: true }, { color, alpha })}`;
    }
    if (control.type === "seconds") return value + "s";
    if (control.type === "filter") {
        const one = ({ kind, amount, css, off }) => {
            if (off || kind === "none") return "";
            const unit = FILTERS[kind]?.unit;
            return unit ? `${kind}(${amount}${unit === "°" ? "deg" : unit})` : css;
        };
        return value.filters.map(one).filter(Boolean).join(" ") || "none";
    }
    if (control.type === "fill") {
        // in the order they're placed, since CSS doesn't take a stop that sits before the one in front of it
        const stops = [...value.stops].sort((a, b) => a.at - b.at);
        const colors = stops.map(stop => cssValue({ alpha: true }, stop));
        const base =
            stops.length > 1
                ? `linear-gradient(${value.angle}deg, ${colors.map((c, i) => `${c} ${stops[i].at}%`).join(", ")})`
                : colors[0];
        return value.over ? `${value.over}, ${base}` : base;
    }
    const alpha = control.alpha ? value.alpha : (control.keepAlpha ?? 1);
    const hex = control.alpha ? value.color : value;
    if (alpha === 1) return hex;
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

// Any CSS color -> { color: "#rrggbb", alpha: 0 to 1 }
const painter = document.createElement("canvas").getContext("2d");
function readColor(css) {
    painter.fillStyle = "rgba(0, 0, 0, 0)";
    painter.fillStyle = css;
    if (painter.fillStyle.startsWith("#")) return { color: painter.fillStyle, alpha: 1 };
    let [r, g, b, a] = painter.fillStyle.match(/[\d.]+/g).map(Number);
    // the newer kinds, like oklch(), keep their own numbers: paint one pixel without the opacity, and look at that
    if (!painter.fillStyle.startsWith("rgb")) {
        const opacity = / \/ ([\d.]+)\)$/;
        a = Number(painter.fillStyle.match(opacity)?.[1] ?? 1);
        painter.fillStyle = painter.fillStyle.replace(opacity, ")");
        painter.fillRect(0, 0, 1, 1);
        [r, g, b] = painter.getImageData(0, 0, 1, 1).data;
    }
    return {
        color: "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join(""),
        alpha: a,
    };
}

// A color as the browser gives it back: rgb(), or a newer kind (color-mix() comes back as one of these)
const COLOR = /(?:rgba?|oklch|oklab|lch|lab|color)\([^)]*\)/;

// What --panel-bg alone draws: its color, and its gradients as an image. Read from a hidden box that uses only the
// variable, since a theme can draw more on the panel itself, like cassette's texture. That must not be saved as part of it
function panelFill(doc) {
    const overlay = doc.getElementById("overlay");
    const box = doc.createElement("div");
    box.style.display = "none";
    box.style.background = "var(--panel-bg)";
    overlay.append(box);
    // a theme that doesn't set it gets the overlay's own color
    const from = doc.defaultView.getComputedStyle(variable("--panel-bg")(doc) ? box : overlay);
    const fill = { color: from.backgroundColor, image: from.backgroundImage };
    box.remove();
    return fill;
}

// A color between two others: "t" is how far from the first (0) to the second (1)
function mixColors(a, b, t = 0.5) {
    const channel = ({ color }, i) => parseInt(color.slice(1 + i * 2, 3 + i * 2), 16);
    const between = (from, to) => from + (to - from) * t;
    const mixed = [0, 1, 2].map(i => Math.round(between(channel(a, i), channel(b, i))));
    return {
        color: "#" + mixed.map(v => v.toString(16).padStart(2, "0")).join(""),
        alpha: Math.round(between(a.alpha, b.alpha) * 100) / 100,
    };
}

// Splits a CSS list at its commas (or spaces), but not at the ones inside brackets
function splitList(css, between = ",") {
    const parts = [""];
    let depth = 0;
    for (const c of css) {
        if (c === "(") depth++;
        if (c === ")") depth--;
        if (c === between && !depth) parts.push("");
        else parts[parts.length - 1] += c;
    }
    return parts.map(part => part.trim());
}

// A background's linear gradient as { stops, angle, over }, where "over" is the glows and textures on top of it.
// Null for one the controls can't show, like a round gradient
function readGradient({ color, image }) {
    const layers = splitList(image);
    // a file's address comes out complete, with this PC's port, which must not end up in a theme
    if (image.includes("url(")) return null;
    const plain = readColor(color);
    if (plain.alpha) return { stops: [{ ...plain, at: 0, id: "0", off: false }], angle: 90, over: image };
    const inside = layers.pop().match(/^linear-gradient\((.*)\)$/)?.[1];
    if (!inside) return null;
    const parts = splitList(inside);
    let angle = 180;
    const sides = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270 };
    if (parts[0] in sides) angle = sides[parts.shift()];
    else if (/^-?[\d.]+deg$/.test(parts[0])) angle = ((Math.round(parseFloat(parts.shift())) % 360) + 360) % 360;
    const found = parts.map(part => part.match(/^(rgba?\([^)]*\))(?: (-?[\d.]+)%)?$/));
    if (found.length < 2 || found.includes(null)) return null;
    const at = found.map(match => (match[2] === undefined ? null : Number(match[2])));
    at[0] ??= 0;
    at[at.length - 1] ??= 100;
    // the ones without a place are spread evenly between their neighbors, and none sits before the one in front of it
    for (let i = 1; i < at.length; i++) {
        if (at[i] === null) {
            const next = at.findIndex((place, j) => j > i && place !== null);
            at[i] = at[i - 1] + (at[next] - at[i - 1]) / (next - i + 1);
        }
        at[i] = Math.max(at[i], at[i - 1]);
    }
    const stops = found.map((match, i) => ({ ...readColor(match[1]), at: at[i], id: String(i), off: false }));
    return { stops, angle, over: layers.join(", ") };
}

// What the theme itself uses, before any changes
function themeValue(control) {
    const css = control.read(frame.contentDocument);
    if (control.type === "size") {
        const step = control.step ?? 1;
        return Math.round(parseFloat(css) / step) * step || 0;
    }
    if (control.type === "font") return css.split(",")[0].replace(/["']/g, "").trim();
    if (control.type === "percent") return Math.round(parseFloat(css) * 100);
    if (control.type === "choice") return css;
    if (control.type === "shadow") {
        const layers = css
            .split(/,(?![^(]*\))/)
            .map(layer => {
                const found = layer.match(COLOR);
                if (!found) return null;
                const first = layer.slice(found.index + found[0].length);
                const [x = 0, y = 0, blur = 0, spread = 0] = (first.match(/-?[\d.]+px/g) || []).map(n =>
                    Math.round(parseFloat(n)),
                );
                return { ...readColor(found[0]), x, y, blur, spread, inset: /\binset\b/.test(layer) };
            })
            .filter(Boolean);
        if (!layers.length) layers.push({ color: "#000000", alpha: 0.6, x: 0, y: 0, blur: 0, spread: 0, inset: false });
        // the id tells the layers apart when they are moved, added or removed
        return { layers: layers.map((l, i) => ({ ...l, id: String(i), off: false })) };
    }
    if (control.type === "border") {
        const found = css.match(COLOR);
        const width = Math.round(parseFloat(css));
        const style = css.split(" ")[1];
        return { ...readColor(found[0]), width, style };
    }
    if (control.type === "seconds") {
        const seconds = parseFloat(css);
        const [low, high] = control.limits;
        // a value the overlay ignores (missing, or out of range) shows as the one it uses instead. 0 can be a real one
        return seconds >= low && seconds <= high ? seconds : control.fallback;
    }
    if (control.type === "filter") {
        const filters = splitList(css, " ").map((part, i) => {
            const [, kind, number] = part.match(/^([\w-]+)\((-?[\d.]+)(?:px|deg)?\)$/) || [];
            const unit = FILTERS[kind]?.unit;
            const item = { id: String(i), off: false };
            if (part === "none") return { ...item, kind: "none", amount: 0, css: "" };
            // one the controls don't have, like drop-shadow, is kept as it's written
            if (!unit) return { ...item, kind: "other", amount: 0, css: part };
            const amount = Math.round(number * (unit === "%" ? 100 : 1) * 100) / 100;
            return { ...item, kind, amount, css: "" };
        });
        return { filters };
    }

    if (control.type === "fill") {
        const solid = color => ({ stops: [{ ...color, at: 0, id: "0", off: false }], angle: 90, over: "" });
        if (!css.image.includes("gradient")) return solid(readColor(css.color));
        const gradient = readGradient(css);
        if (gradient) return gradient;
        // one the controls can't show: start from its main color. The last layer is the base (earlier ones are
        // highlights and textures on top), and its first fairly solid color is the main one
        const base = css.image.slice(css.image.lastIndexOf("gradient("));
        const colors = (base.match(new RegExp(COLOR, "g")) || []).map(readColor);
        const main = colors.find(c => c.alpha > 0.5) || colors[0] || { color: "#000000" };
        return solid({ color: main.color, alpha: 1 });
    }
    return readColor(css).color;
}

// The variables, set on the preview
function applyAll() {
    const root = frame?.contentDocument?.documentElement;
    const shown = comparing ? {} : changes;
    if (!root) return;
    for (const control of controls) {
        for (const name of control.vars) {
            if (control.id in shown) root.style.setProperty(name, cssValue(control, shown[control.id]));
            else root.style.removeProperty(name);
        }
    }
    frame.contentWindow.applyParts?.();
    if (!comparing) rebuildIfSwitched();
    frame.contentWindow.remeasureMarquees?.();
    fit();
}

// What decides which controls show: the parts switched on and off, and the controls kept only for their change
function controlState() {
    return `${partsNow()} / ${[...keptRows].filter(id => id in changes).join(", ")}`;
}

// A part switched on or off changes which settings work, so they're found again: just after the change,
// not in the middle of it. Not while Compare is held, as letting go brings the same parts back
function rebuildIfSwitched() {
    const mine = frame;
    if (mine !== shown || controlState() === builtState) return;
    setTimeout(() => {
        if (frame === mine && shown === mine && controlState() !== builtState) buildControls(themeText);
    });
}

// The parts the preview has switched on and off
function partsNow() {
    const overlay = frame.contentDocument.getElementById("overlay");
    return `${overlay.dataset.show ?? ""} | ${overlay.dataset.hide ?? ""}`;
}

// ============================================================
// Which controls does the theme respond to?
// ============================================================
const BOX = [
    "width",
    "height",
    "padding-top",
    "padding-left",
    "background-color",
    "background-image",
    "border-top-left-radius",
    "border-top-width",
    "border-top-color",
    "box-shadow",
    "filter",
    "opacity",
    "fill",
    "stroke",
];
const TEXT = [
    "color",
    "font-family",
    "font-size",
    "letter-spacing",
    "font-weight",
    "text-transform",
    "text-align",
    "text-shadow",
];

function snapshot(doc) {
    const out = [];
    for (const node of [doc.documentElement, doc.body, ...doc.body.querySelectorAll("*")]) {
        if (
            node.tagName === "SCRIPT" ||
            (node !== doc.documentElement && !node.checkVisibility({ visibilityProperty: true }))
        )
            continue;
        const hasText = [...node.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
        for (const pseudo of [null, "::before", "::after"]) {
            const cs = doc.defaultView.getComputedStyle(node, pseudo);
            if (pseudo && (cs.content === "none" || cs.content === "normal" || cs.display === "none")) continue;
            const props = (pseudo ? cs.content !== '""' : hasText) ? [...BOX, ...TEXT] : BOX;
            out.push(props.map(p => cs.getPropertyValue(p)).join("|"));
        }
    }
    return out.join("\n");
}

function workingControls(doc, list) {
    const sheet = doc.styleSheets[0];
    // nothing may move or fade while comparing
    const at = sheet.insertRule(
        "*, *::before, *::after { animation: none !important; transition: none !important }",
        sheet.cssRules.length,
    );
    const root = doc.documentElement;

    // a part switched on or off only shows once the overlay has looked at its switches again
    const switched = name => name.startsWith("--show-") && doc.defaultView.applyParts?.();

    // whether the preview looks different between the control's trial values
    const tried = control =>
        control.vars.some(name => {
            const trials =
                control.trials ??
                (control.type === "choice"
                    ? control.options.slice(0, 2).map(([value]) => value)
                    : TRIALS[control.type]);
            // a switch that was changed is back as it was after its trials, for the settings tried after it
            const was = root.style.getPropertyValue(name);
            const looks = trials.map(value => {
                root.style.setProperty(name, value);
                switched(name);
                return snapshot(doc);
            });
            if (was) root.style.setProperty(name, was);
            else root.style.removeProperty(name);
            switched(name);
            return looks.some(look => look !== looks[0]);
        });

    keptRows = new Set();
    const works = list.filter(control => {
        const working = control.when ? control.when(doc) : tried(control);
        // a setting that was changed stays, even if its part was switched off since
        if (!working && control.id in changes) keptRows.add(control.id);
        return working || control.id in changes;
    });
    sheet.deleteRule(at);
    return works;
}

// ================================================================
// The controls on the page
// ================================================================

// "#ffb86b", "ffb86b", "#fb8", "rgb(...)", "orange" -> { color, alpha }, or null if it isn't a color
function typedColor(text) {
    let css = text.trim();
    if (/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(css)) css = "#" + css;
    if (!CSS.supports("color", css) || /^(inherit|initial|unset|revert|currentcolor)/i.test(css)) return null;
    // var() and a few others count as colors above, but have none of their own: the canvas ignores them and keeps the gradient
    painter.fillStyle = painter.createLinearGradient(0, 0, 0, 0);
    painter.fillStyle = css;
    if (typeof painter.fillStyle !== "string") return null;
    return readColor(css);
}

// The hover note on a label: "How round the panel's corners are (--radius)"
function note(about, vars) {
    const names = `(${vars.join(", ")})`;
    return about ? `${about} ${names}` : names;
}

// An input with a name for screen readers, or a select (its props are set on it)
function input(type, label, props = {}) {
    const node = el(type === "select" ? "select" : "input", type === "select" ? props : { type, ...props });
    node.setAttribute("aria-label", label);
    return node;
}

// a box being typed in keeps its own Ctrl+Z until the value is taken (Enter, or leaving it)
function typing(box) {
    box.addEventListener("input", () => {
        box.dataset.typing = "1";
    });
    box.addEventListener("change", () => {
        delete box.dataset.typing;
    });
}

// A row: label, the field, its number, and ↺. The background gets a second row for its opacity
function makeRow(control) {
    let before = null; // the changes when a drag or typing started, so it's all one step
    const row = el("div", { className: "control" });
    row.dataset.id = control.id;
    const hint = el("small", {}, control.hint || "");
    const current = () => (control.id in changes ? changes[control.id] : row.original);

    // Whether a value is the theme's own again, so it isn't a change anymore. A background with one color left still has
    // an angle that no longer does anything, so backgrounds compare what would be saved
    const isTheme = value => {
        if (row.gradient) return false; // its main color looks the same, but would replace the gradient
        if (value === control.asTheme) return true;
        if (control.type === "fill") return cssValue(control, value) === cssValue(control, row.original);
        return same(value, row.original);
    };

    const set = value => {
        before ??= { ...changes };
        const { [control.id]: removed, ...rest } = changes;
        changes = isTheme(value) ? rest : { ...changes, [control.id]: value };
        applyAll();
        updateButtons();
    };

    const done = () => {
        if (before) record(before);
        before = null;
        $("output").hidden = true;
    };

    // drag or pick: shows straight away, and becomes one Undo step when let go
    const listen = (input, onValue) => {
        input.addEventListener("input", () => onValue());
        input.addEventListener("change", () => {
            onValue();
            done();
        });
    };

    const resetButton = part => {
        const button = el(
            "button",
            { className: "reset-one", title: "Back to the theme's " + control.label.toLowerCase() },
            "↺",
        );
        button.addEventListener("click", () => {
            const was = { ...changes };
            const { [control.id]: removed, ...rest } = changes;
            if (part && control.id in changes && !row.gradient) {
                // only this part goes back to the theme's; once every part is back, the control isn't changed at all
                const back = row.withPart(changes[control.id], part, row.partOf(row.original, part));
                changes = same(back, row.original) ? rest : { ...changes, [control.id]: back };
            } else {
                changes = rest;
            }
            record(was);
            applyAll();
            showValues();
            updateButtons();
        });
        return button;
    };

    // A slider with a box to type the exact number in. Typing may go past the slider, up to "limits". "step" is 1 unless given (0.1 for seconds)
    const numberField = (label, unit, min, max, [low, high], onValue, step = 1) => {
        const snap = n => Number((Math.round(n / step + 1e-9) * step).toFixed(2));
        const slider = input("range", label, { min, max, step });
        const box = input(
            "number",
            `${label} in ${{ "%": "percent", s: "seconds", "°": "degrees" }[unit] ?? "pixels"}`,
            {
                min: low,
                max: high,
                step,
            },
        );
        let last = 0;
        const take = n => {
            last = n;
            onValue(n);
        };
        typing(box);
        listen(slider, () => {
            box.value = slider.value;
            take(Number(slider.value));
        });
        // while typing, only values that make sense are shown ("3" on the way to "38" is fine)
        box.addEventListener("input", () => {
            const n = snap(Number(box.value));
            if (box.value !== "" && n >= low && n <= high) {
                slider.value = n;
                take(n);
            }
        });
        box.addEventListener("change", () => {
            if (box.value === "") {
                box.value = last; // emptied: keep what it was
            } else {
                const n = Math.min(high, Math.max(low, snap(Number(box.value))));
                box.value = slider.value = n;
                take(n);
            }
            done();
        });
        return {
            slider,
            side: el("span", { className: "number side" }, box, el("span", { className: "unit" }, unit)),
            show: n => {
                last = n;
                slider.value = n;
                box.value = n;
            },
        };
    };

    // A color button with a box next to it for the color's code. "onColor" gets the color, and how see-through it is
    // when a typed code says so (without that, the opacity should stay as it is)
    const colorField = onColor => {
        const swatch = input("color", control.label);
        const hex = input("text", control.label + " code", { className: "hex", spellcheck: false, maxLength: 40 });
        hex.title = "A hex code like #ffb86b, or any CSS color";
        const show = color => (swatch.value = hex.value = color);
        listen(swatch, () => {
            show(swatch.value);
            onColor(swatch.value);
        });
        typing(hex);
        hex.addEventListener("change", () => {
            const typed = typedColor(hex.value);
            if (typed) {
                show(typed.color);
                onColor(typed.color, typed.alpha < 1 ? typed.alpha : undefined);
                done();
            } else {
                hex.value = swatch.value; // the color it still has
                showMessage("That isn't a color. Try a code like #ffb86b.");
            }
        });
        hex.addEventListener("input", () => showMessage(""));
        hex.addEventListener("keydown", e => {
            if (e.key === "Enter") hex.select();
        });
        return { hex, show, field: el("span", { className: "color" }, swatch, hex) };
    };

    // a row under the control for one more part of it, like the background's opacity
    const extraRow = (label, about, number, part) => {
        const extra = el(
            "div",
            { className: "control" },
            // "Shadow blur" is just "Blur" inside its setting
            el("span", { className: "label", title: note(about, control.vars) }, capital(label.split(" ").pop())),
            number.slider,
            number.side,
            resetButton(part),
        );
        extra.dataset.id = control.id + "-" + label;
        extra.partName = part;
        return extra;
    };

    // what the field of each type of control needs from this row
    const kit = {
        control,
        row,
        hint,
        set,
        done,
        listen,
        current,
        resetButton,
        numberField,
        colorField,
        extraRow,
    };
    const { field, side = el("span"), show } = (ROW_TYPES[control.type] ?? colorRow)(kit);
    side.classList.add("side");

    row.append(
        el(
            "span",
            { className: "label", title: note(control.about, control.vars) },
            FIRST_ROW[control.type] ?? shortLabel(control),
            hint,
        ),
        field,
        side,
        resetButton(row.partName),
    );
    row.show = show;
    row.original = null;
    return row;
}

// For a control whose value holds a list, like a shadow's layers: a card for each item with its own buttons, and
// one button to add an item. The rows sit inside the picked card, and show and change that item.
//   key: the list's name in the value       one: what an item is called      nameOf: the text on a card
//   add: the Add button's hint and action   move: the hints for ↑ and ↓      copy: whether items can be duplicated
//   kit: what makeRow gives the field of its row
function itemList(kit, key, { one, nameOf, add, move, copy, blank }) {
    const { row, set, done, current, resetButton } = kit;
    let picked = "0"; // the id of the picked item
    // where that item is now (the first one, if Undo or a reset took it away)
    const at = value => {
        const place = value[key].findIndex(item => item.id === picked);
        return Math.max(0, place);
    };
    // a copy of the value with parts of the picked item replaced
    const edit = (value, part) => ({
        ...value,
        [key]: value[key].map((item, i) => (i === at(value) ? { ...item, ...part } : item)),
    });

    const insert = (items, i, item) => {
        picked = "new" + ++newItems;
        items.splice(i, 0, { ...item, id: picked, off: false });
    };
    const swap = (items, i, j) => ([items[i], items[j]] = [items[j], items[i]]);
    const remove = (items, i) => {
        const [gone] = items.splice(i, 1);
        if (!items.length) items.push(row.original[key][0]); // back to the theme's blank one
        if (gone.id === picked) picked = items[Math.min(i, items.length - 1)].id;
    };
    // a button that changes the list: "act" gets a copy of the list and the place of its card's item ("id"),
    // or of the picked one
    const button = (className, text, title, act, id) => {
        const node = el("button", { className, title }, text);
        node.setAttribute("aria-label", title);
        node.addEventListener("click", () => {
            const items = [...current()[key]];
            act(items, id ? items.findIndex(item => item.id === id) : at(current()));
            // the theme's own list again, like after removing the original of a copy: not a change
            const back = same(bare(items), bare(row.original[key]));
            set({ ...current(), [key]: back ? row.original[key] : items });
            done();
            row.show(current());
            node.focus(); // a card that moves loses it
        });
        return node;
    };

    // the only item can be removed too, when the theme has none and this one isn't blank already
    const canEmpty = item => blank?.(row.original[key][0]) && !blank(item);
    const bare = items => items.map(({ id, ...rest }) => rest);

    // the buttons on each card: the text, the hint, what it does, and when it's grayed out
    const tools = [
        move && ["↑", move[0], (items, i) => swap(items, i, i - 1), i => i === 0],
        move && ["↓", move[1], (items, i) => swap(items, i, i + 1), (i, last) => i === last],
        copy && ["⧉", `Duplicate this ${one}`, (items, i) => insert(items, i, items[i])],
        move && [
            "Off",
            `Switch this ${one} off or on (one that's off isn't saved)`,
            (items, i) => (items[i] = { ...items[i], off: !items[i].off }),
        ],
        ["×", `Remove this ${one}`, remove, (i, last, item) => last === 0 && !canEmpty(item)],
    ].filter(Boolean);
    const makeCard = id => {
        const swatch = el("i");
        const text = el("span");
        const name = el("button", { className: "item-name" }, swatch, text);
        name.addEventListener("click", () => {
            picked = id;
            row.show(current());
            updateButtons();
        });
        const buttons = tools.map(([sign, title, act]) => {
            const always = sign === "Off" || sign === "×"; // the others only show on the picked card
            return button(always ? "layer-button" : "layer-button picked-only", sign, title, act, id);
        });
        const box = el("div", { className: "item" }, el("div", { className: "item-head" }, name, ...buttons));
        return { box, swatch, text, name, buttons };
    };

    const made = new Map(); // the cards by their item's id
    const inside = el("div", { className: "item-rows" }, row);
    const cards = el("div", { className: "items" });
    const showCards = value => {
        const place = at(value);
        const last = value[key].length - 1;
        const boxes = value[key].map((item, i) => {
            if (!made.has(item.id)) made.set(item.id, makeCard(item.id));
            const { box, swatch, text, name, buttons } = made.get(item.id);
            text.textContent = nameOf(item, i, last) + (item.off ? " (off)" : "");
            swatch.hidden = !item.color;
            swatch.style.background = item.color ?? "";
            box.classList.toggle("picked", i === place);
            box.classList.toggle("off", item.off);
            name.setAttribute("aria-expanded", i === place);
            buttons.forEach((node, n) => {
                const [sign, , , grayed] = tools[n];
                node.disabled = !!grayed?.(i, last, item);
                if (sign !== "Off") return;
                node.classList.toggle("on", item.off);
                node.setAttribute("aria-pressed", item.off);
            });
            return box;
        });
        // only when something moved: taking a slider out of the page would end the drag it's in
        if (boxes.length !== cards.children.length || boxes.some((box, i) => box !== cards.children[i]))
            cards.replaceChildren(...boxes);
        if (inside.parentElement !== boxes[place]) boxes[place].append(inside);
        return { item: value[key][place], last };
    };

    const addButton = button("add-item", `+ Add a ${one}`, add[0], add[1]);
    const listRow = el("div", { className: "control" }, addButton, resetButton(key));
    listRow.partName = key;

    // each row is one part of the picked item. The list's own row is which items there are, in which order
    row.partName = "color";
    row.partOf = (value, part) => {
        if (part === key) return value[key].map(({ id, off }) => ({ id, off }));
        if (part in value) return value[part]; // of the whole value, like a gradient's angle
        const mine = current()[key][at(current())];
        // the same item in "value". The theme doesn't have an added one, so that has nothing to go back to
        return (value[key].find(item => item.id === mine.id) ?? mine)[part];
    };
    row.withPart = (value, part, now) => {
        if (part !== key) return part in value ? { ...value, [part]: now } : edit(value, { [part]: now });
        // the theme's items in its order, keeping what was changed in the ones still there
        const find = (list, id) => list.find(item => item.id === id);
        const items = now.map(({ id, off }) => ({
            ...(find(value[key], id) ?? find(row.original[key], id)),
            off,
        }));
        return { ...value, [key]: items };
    };

    return {
        row: listRow,
        addButton,
        insert,
        item: value => value[key][at(value)],
        change: part => {
            set(edit(current(), part));
            showCards(current());
        },
        // puts these rows inside the picked card, and gives what goes in the fold. "after" is for the whole value
        place: (rows, after = []) => {
            inside.append(...rows);
            row.inFold = [cards, listRow, ...after];
            row.extras = [listRow, ...rows, ...after];
        },
        // updates the cards, and gives the picked item and the last one's place
        show: showCards,
    };
}

// ================================================================
// The field of each type of control: what the row shows, and how it shows a value
// ================================================================
// Each gets what it needs from makeRow's kit. Colors (and a theme's own colors) use colorRow
const ROW_TYPES = {
    font: selectRow,
    choice: selectRow,
    size: numberRow,
    percent: numberRow,
    seconds: numberRow,
    shadow: shadowRow,
    border: borderRow,
    filter: filterRow,
    fill: colorRow,
};

// The usual fonts, then the ones the preview has loaded: people's own (static/fonts/custom) and the theme's
function fontNames() {
    const own = [...frame.contentDocument.fonts].map(font => font.family.replace(/["']/g, ""));
    own.sort();
    const all = [...FONTS, ...own];
    return [...new Set(all)];
}

// A font or a choice: a list to pick from. A value the list doesn't have (from the theme) is added to it
function selectRow({ control, current, listen, set }) {
    const options = control.type === "font" ? fontNames().map(f => [f, f]) : control.options;
    const list = input("select", control.label);
    list.append(...options.map(([value, label]) => el("option", { value }, label)));
    const show = value => {
        if (![...list.options].some(o => o.value === value)) list.append(el("option", { value }, value));
        list.value = value;
    };
    listen(list, () => {
        set(list.value);
        show(current()); // "As the theme has it" turns into what the theme has, like Yes
    });
    return { field: list, show };
}

// Sizes, percents and seconds: a slider with a box for the number
function numberRow({ control, set, numberField }) {
    const unit = control.type === "percent" ? "%" : control.type === "size" ? "px" : "s";
    const number = numberField(
        control.label,
        unit,
        control.min,
        control.max,
        control.limits,
        set,
        control.step ?? (control.type === "seconds" ? 0.1 : 1),
    );
    return { field: number.slider, side: number.side, show: number.show };
}

// A shadow: a card for each layer, with its color, opacity, place and blur
function shadowRow(kit) {
    const { control, current, numberField, colorField, extraRow } = kit;
    const fresh = { color: "#000000", alpha: 0.6, x: 0, y: 4, blur: 10, spread: 0, inset: false };
    const list = itemList(kit, "layers", {
        one: "shadow",
        nameOf: (l, i) => `Shadow ${i + 1}`,
        add: [
            "Add a shadow under the others",
            layers => {
                if (layers.length === 1 && noShadow(layers[0])) layers.pop();
                list.insert(layers, layers.length, fresh);
            },
        ],
        blank: noShadow,
        move: ["Move this shadow up", "Move this shadow down"],
        copy: true,
    });
    const { change } = list;
    const paint = colorField((color, alpha) => {
        change(alpha === undefined ? { color } : { color, alpha });
        show(current());
    });
    const opacity = numberField(`${control.label} opacity`, "%", 0, 100, [0, 100], n => change({ alpha: n / 100 }));
    const x = numberField(`${control.label} X`, "px", -20, 20, [-200, 200], n => change({ x: n }));
    const y = numberField(`${control.label} Y`, "px", -20, 20, [-200, 200], n => change({ y: n }));
    const blur = numberField(`${control.label} Blur`, "px", 0, 40, [0, 200], n => change({ blur: n }));
    const spread = control.spread
        ? numberField(`${control.label} Spread`, "px", -20, 20, [-200, 200], n => change({ spread: n }))
        : null;
    list.row.dataset.id = control.id + "-Layer";
    list.place([
        extraRow("Shadow opacity", "How see-through the shadow is", opacity, "alpha"),
        extraRow("Shadow X", "How far right the shadow sits (left if below 0)", x, "x"),
        extraRow("Shadow Y", "How far down the shadow sits (up if below 0)", y, "y"),
        extraRow("Shadow blur", "How soft the shadow's edge is", blur, "blur"),
        ...(spread
            ? [
                  extraRow(
                      "Shadow spread",
                      "How much bigger the shadow is than the cover (smaller if below 0)",
                      spread,
                      "spread",
                  ),
              ]
            : []),
    ]);
    const show = value => {
        const { item } = list.show(value);
        paint.show(item.color);
        opacity.show(Math.round(item.alpha * 100));
        x.show(item.x);
        y.show(item.y);
        blur.show(item.blur);
        spread?.show(item.spread);
    };
    return { field: paint.field, show };
}

// A border: its color, width and opacity
function borderRow({ control, row, set, current, numberField, colorField, extraRow }) {
    const change = part => set({ ...current(), ...part });
    const paint = colorField((color, alpha) => {
        change(alpha === undefined ? { color } : { color, alpha });
        show(current());
    });
    const width = numberField(`${control.label} width`, "px", 0, 20, [0, 100], n => change({ width: n }));
    const opacity = numberField(`${control.label} opacity`, "%", 0, 100, [0, 100], n => change({ alpha: n / 100 }));
    row.extras = [
        extraRow("Border width", "How thick the border is (0 is none)", width, "width"),
        extraRow("Border opacity", "How see-through the border is", opacity, "alpha"),
    ];
    row.partName = "color";
    row.partOf = (value, key) => value[key];
    row.withPart = (value, key, part) => ({ ...value, [key]: part });
    // in the same frame as a shadow's rows
    row.inFold = [el("div", { className: "item picked" }, el("div", { className: "item-rows" }, row, ...row.extras))];
    const show = value => {
        paint.show(value.color);
        width.show(value.width);
        opacity.show(Math.round(value.alpha * 100));
    };
    return { field: paint.field, show };
}

// The cover's filters: a card for each, with its kind and amount
function filterRow(kit) {
    const { control, row, listen, current, numberField, extraRow } = kit;
    const nameOf = kind => FILTERS[kind]?.label ?? "Other";
    const fresh = { kind: "brightness", amount: FILTERS.brightness.start, css: "" };
    const list = itemList(kit, "filters", {
        one: "filter",
        nameOf: ({ kind }, i) => `${i + 1}. ${nameOf(kind)}`,
        add: ["Add a filter, applied after the others", filters => list.insert(filters, filters.length, fresh)],
        move: ["Apply this filter earlier", "Apply this filter later"],
    });
    const kinds = input("select", control.label);
    listen(kinds, () => {
        list.change({ kind: kinds.value, amount: FILTERS[kinds.value]?.start ?? 0 });
        show(current());
    });
    const amount = n => list.change({ amount: n });
    const amounts = {
        "%": numberField("Filter amount", "%", 0, 200, [0, 1000], amount),
        px: numberField("Filter amount", "px", 0, 20, [0, 200], amount),
        "°": numberField("Filter amount", "°", 0, 360, [-360, 360], amount),
    };
    // one row per unit; only the one the picked filter uses is shown
    const amountRows = Object.entries(amounts).map(([unit, number]) => {
        const extra = extraRow("Filter amount", "How strong the filter is", number, "amount");
        extra.unit = unit;
        return extra;
    });
    list.row.dataset.id = control.id + "-Filter";
    list.place(amountRows);

    // the kind and its amount belong together: another kind has no amount to go back to, and resetting the kind
    // brings its amount along
    row.partName = "kind";
    const { partOf, withPart } = row;
    row.partOf = (value, part) => {
        const mine = list.item(current());
        return part === "amount" && partOf(value, "kind") !== mine.kind ? mine.amount : partOf(value, part);
    };
    row.withPart = (value, part, now) => {
        const back = withPart(value, part, now);
        return part === "kind" ? withPart(back, "amount", partOf(row.original, "amount")) : back;
    };
    const show = value => {
        const { item, last } = list.show(value);
        const listed = Object.keys(FILTERS);
        if (item.kind === "other") listed.push("other");
        kinds.replaceChildren(...listed.map(kind => el("option", { value: kind }, nameOf(kind))));
        kinds.value = item.kind;
        const { unit, max } = FILTERS[item.kind] ?? {};
        amountRows.forEach(extra => (extra.hidden = extra.unit !== unit));
        if (unit) {
            amounts[unit].slider.max = max;
            amounts[unit].show(item.amount);
        }
        list.row.hidden = !last && item.kind === "none";
    };
    return { field: kinds, show };
}

// A color, or a background ("fill") that can also be a gradient
function colorRow(kit) {
    const { control, row, hint, set, current, numberField, colorField, extraRow } = kit;
    // the background can be a gradient: a list of colors, each with its own opacity and place
    const addStop = (items, i) => {
        if (items.length === 1) {
            // from this color to a lighter or darker one
            const [only] = items;
            const light = parseInt(only.color.slice(3, 5), 16) > 127; // green is the most of how bright it looks
            const other = mixColors(only, { color: light ? "#000000" : "#ffffff", alpha: only.alpha }, 0.4);
            items[0] = { ...only, at: 0 };
            stops.insert(items, 1, { ...other, alpha: only.alpha || 1, at: 100 });
            return;
        }
        // halfway to the next color (or from the one before, for the last), so the gradient looks the same at first
        const order = [...items].sort((a, b) => a.at - b.at);
        const n = Math.min(order.indexOf(items[i]), order.length - 2);
        const [a, b] = [order[n], order[n + 1]];
        stops.insert(items, items.indexOf(b), { ...mixColors(a, b), at: Math.round((a.at + b.at) / 2) });
    };
    const stops =
        control.type === "fill"
            ? itemList(kit, "stops", {
                  one: "color",
                  nameOf: ({ at }, i, last) => (last ? `Color ${i + 1} (${Math.round(at)}%)` : "One color"),
                  add: ["Add a color to make a gradient", addStop],
              })
            : null;
    let opacity, position, angle;
    if (stops) {
        opacity = numberField("Background opacity", "%", 0, 100, [0, 100], n => stops.change({ alpha: n / 100 }));
        position = numberField("Color position", "%", 0, 100, [-100, 200], n => stops.change({ at: n }));
        angle = numberField("Gradient angle", "°", 0, 360, [0, 360], n => set({ ...current(), angle: n }));
        stops.row.dataset.id = control.id + "-Gradient";
        const opacityRow = extraRow(
            "Background opacity",
            "How see-through the background is: 0% is invisible, 100% is solid",
            opacity,
            "alpha",
        );
        opacityRow.dataset.id = "opacity";
        const positionRow = extraRow("Color position", "Where in the gradient this color sits", position, "at");
        const angleRow = extraRow("Gradient angle", "0° goes up, 90° right, 180° down, 270° left", angle, "angle");
        positionRow.gradientOnly = angleRow.gradientOnly = true;
        stops.place([opacityRow, positionRow], [angleRow]);
    }
    const paint = colorField((color, a) => {
        if (stops) {
            const value = current();
            const kept = stops.item(value).alpha;
            // a color picked for a background that's see-through would show nothing: make it solid
            const alpha = a ?? (value.stops.length > 1 ? kept : kept || 1);
            opacity.show(Math.round(alpha * 100));
            stops.change({ color, alpha });
        } else {
            set(color);
        }
        showGradient(false);
    });
    // a gradient the controls can't show: its main color in the swatch, and a note that a color replaces it
    const { hex } = paint;
    const showGradient = on => {
        hex.placeholder = on ? "gradient" : "";
        if (on) hex.value = "";
        hint.textContent = on ? "A gradient. Picking a color replaces it" : control.hint || "";
        row.extras?.forEach(extra => (extra.hidden = on || (!!extra.gradientOnly && current().stops.length < 2)));
    };
    const show = value => {
        if (stops) {
            const { item, last } = stops.show(value);
            paint.show(item.color);
            opacity.show(Math.round(item.alpha * 100));
            position.show(Math.round(item.at));
            angle.show(value.angle);
            stops.addButton.disabled = last >= 3;
        } else {
            paint.show(value);
        }
        showGradient(!(control.id in changes) && !!row.gradient);
    };
    return { field: paint.field, show };
}

// Each control shows the changed value, or the theme's own
function showValues() {
    rows.forEach((row, id) => row.show(id in changes ? changes[id] : row.original));
}

// Shows one part's settings, and hides the others
function showPart(name) {
    parts.forEach(({ button, section }, part) => {
        button.classList.toggle("on", part === name);
        button.setAttribute("aria-pressed", part === name);
        section.hidden = part !== name;
    });
}

// the settings that open to several rows, and the label of their first one
const FIRST_ROW = { shadow: "Color", border: "Color", fill: "Color", filter: "Kind" };
const severalRows = control => control.type in FIRST_ROW;

// Under the Cover button, "Cover size" is just "Size". The hints and screen readers keep the full label
const LABEL_START = { "Progress bar": "Bar ", Panel: "Overlay " };
function shortLabel({ label, group }) {
    const start = LABEL_START[group] ?? group + " ";
    return label.startsWith(start) ? capital(label.slice(start.length)) : label;
}

// Makes the controls for the theme in the preview. Runs when a theme opens, and again when a part is switched on or off
function buildControls(text) {
    const doc = frame.contentDocument;
    themeText = text;

    // the theme as it is, with only the parts switched on or off as changed: what's tried to see which settings
    // work. applyAll puts the other changes back at the end
    for (const control of controls) {
        for (const name of control.vars)
            if (!name.startsWith("--show-")) doc.documentElement.style.removeProperty(name);
    }

    // the theme's own values are already known for the rows there were (a switched part would change some)
    const known = new Map(rows);
    const focused = document.activeElement?.closest(".control")?.dataset.id;
    const later = conditionalVars(doc);
    rows.clear();
    $("controls").replaceChildren();
    $("controls").inert = false;
    const all = [...CONTROLS, ...themeColors(doc, text)]
        .map(c => (c.type !== "size" ? c : { ...c, vars: [...new Set(c.vars.map(name => ownVar(doc, name)))] }))
        .map(c =>
            c.vars.some(name => later.has(name)) ? { ...c, hint: "The theme also sets this at some sizes" } : c,
        );
    controls = workingControls(doc, all)
        // by part, with the settings that open to several rows last
        .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || severalRows(a) - severalRows(b))
        // a see-through color, like the bar track's, stays as see-through when changed
        .map(c =>
            c.type !== "color" || c.alpha ? c : { ...c, keepAlpha: c.keepAlpha ?? (readColor(c.read(doc)).alpha || 1) },
        );
    $("replayPopup").disabled = variable("--popup")(doc) !== "1";
    parts.clear();
    const bar = el("div", { className: "parts" });
    $("controls").append(bar);
    for (const control of controls) {
        const name = control.group;
        if (!parts.has(name)) {
            const button = el("button", { className: "part-button" }, name);
            button.addEventListener("click", () => {
                openPart = name;
                showPart(name);
            });
            const section = el("div");
            parts.set(name, { button, section });
            bar.append(button);
            $("controls").append(section);
        }
        const { section } = parts.get(name);
        const row = makeRow(control);
        const before = known.get(control.id);
        row.original = before ? before.original : themeValue(control);
        if (control.type === "fill") {
            const css = control.read(doc);
            row.gradient = before ? before.gradient : css.image.includes("gradient") && !readGradient(css);
        }
        rows.set(control.id, row);
        if (row.extras) {
            row.type = control.type;
            row.now = el("span", { className: "fold-now" });
            const fold = el(
                "details",
                { name: "setting", open: control.id === openSetting },
                el(
                    "summary",
                    { className: "fold-name", title: note(control.about, control.vars) },
                    shortLabel(control),
                    row.now,
                ),
            );
            fold.addEventListener("toggle", () => {
                if (fold.open) openSetting = control.id;
                else if (openSetting === control.id) openSetting = "";
            });
            fold.append(...(row.inFold ?? [row, ...row.extras]));
            row.fold = fold;
            section.append(fold);
        } else {
            section.append(row);
        }
    }
    // a theme without that part shows its first one
    showPart(parts.has(openPart) ? openPart : controls[0]?.group);
    showValues();
    updateButtons();
    applyAll();
    builtState = controlState();
    // the switch just changed (or another setting) keeps the focus
    if (focused) rows.get(focused)?.querySelector("select, input")?.focus();
}

// ===============================================================
// Preview
// ===============================================================

// Scales the frame so the whole overlay fits the stage, never larger than real size
function fit() {
    const overlay = frame?.contentDocument?.getElementById("overlay");
    if (!overlay) return;
    const r = overlay.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const stage = $("stage");
    const scale = Math.min((stage.clientWidth - 24) / r.width, (stage.clientHeight - 24) / r.height, 1);
    const x = (stage.clientWidth - r.width * scale) / 2 - r.left * scale;
    const y = (stage.clientHeight - r.height * scale) / 2 - r.top * scale;
    frame.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    $("size").textContent = `OBS size: ${Math.ceil(r.width + r.left * 2)}×${Math.ceil(r.height + r.top * 2)}`;
}

function openTheme(name) {
    theme = name;
    const target = saveTarget(name);
    changes = {};
    past = [];
    future = [];
    copied = true;
    rows.clear();
    $("controls").inert = true;
    $("output").hidden = true;
    $("theme").value = name;
    $("themeName").textContent = name;
    $("themeKind").textContent = target === name ? "custom" : "included";
    $("save").hidden = !target;
    $("save").textContent = target === name ? "Save" : `Replace ${target}`;
    $("delete").disabled = target !== name;
    $("rename").disabled = target !== name;
    history.replaceState(null, "", "#" + name);
    updateButtons();

    // the theme's file, for the comments beside its settings (empty if it can't be read)
    const cssText = fetch(themeHref(name), { cache: "no-store" })
        .then(r => (r.ok ? r.text() : ""))
        .catch(() => "");

    if (frame && frame !== shown) frame.remove();
    const mine = (frame = el("iframe", {
        src: `overlay.html?theme=${encodeURIComponent(name)}&bg=transparent&preview=1`,
    }));
    mine.style.visibility = "hidden";
    mine.addEventListener(
        "load",
        () => {
            const win = mine.contentWindow;
            const ready = () => {
                // give the cover and fonts a moment, then see what the theme responds to
                setTimeout(async () => {
                    const text = await cssText;
                    if (frame !== mine) return; // another theme was picked meanwhile
                    // check against the full sample, as a live stream has no progress bar to find
                    // Your own song comes back with the next update
                    win.applyNowPlaying({}); // no song, so the overlay shows its sample
                    buildControls(text);
                    shown?.remove();
                    shown = mine;
                    mine.style.visibility = "";
                    new win.ResizeObserver(fit).observe(win.document.getElementById("overlay"));
                    fit();
                }, 500);
            };
            if (win.overlayReady) ready();
            else win.addEventListener("overlay-ready", ready, { once: true });
        },
        { once: true },
    );
    $("stage").append(mine);
}

// ============================================================
// Copy CSS and Save: the theme, with the changes in one marked block at the end
// ============================================================
function changeBlock() {
    const lines = [];
    for (const control of controls) {
        if (!(control.id in changes)) continue;
        for (const name of control.vars) lines.push(`    ${name}: ${cssValue(control, changes[control.id])};`);
    }
    return `/* ===== Theme editor changes ===== */\n:root {\n${lines.join("\n")}\n}\n/* ===== End of editor changes ===== */\n`;
}

function themeHref(name) {
    const folder = themes.find(f => f.themes.includes(name)).name;
    return `themes/${folder}/${name}.css`;
}

async function themeCss() {
    const res = await fetch(themeHref(theme), { cache: "no-store" });
    if (!res.ok) throw new Error("couldn't read the theme");
    const base = (await res.text()).trimEnd();
    return Object.keys(changes).length ? `${base}\n\n${changeBlock()}` : base + "\n";
}

async function copyCss() {
    let text;
    try {
        text = await themeCss();
    } catch (e) {
        showMessage("Couldn't read the theme. Is Now Playing running?");
        return;
    }
    const box = $("output");
    box.value = text;
    box.hidden = false;
    let worked = false;
    try {
        await navigator.clipboard.writeText(text);
        worked = true;
    } catch (e) {
        box.select(); // another device over plain http has no clipboard API
        worked = document.execCommand("copy");
    }
    if (worked) copied = true;
    showMessage(worked ? "Copied to the clipboard." : "Couldn't copy. Select the text below and press Ctrl+C.");
}

// Export: downloads the theme as a .css file, with the changes at the end.
async function exportTheme() {
    let text;
    try {
        text = await themeCss();
    } catch (e) {
        showMessage("Couldn't read the theme. Is Now Playing running?");
        return;
    }
    const fileName = (saveTarget(theme) === theme ? theme : "custom-" + theme) + ".css";
    const file = new Blob([text], { type: "text/css" });
    const link = el("a", { href: URL.createObjectURL(file), download: fileName });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    showMessage(`Exported ${fileName}.`);
    copied = true;
}

function suggestName(name) {
    const customNames = themes.find(t => t.name === "custom")?.themes || [];
    const base = customNames.includes(name) ? name : "custom-" + name;
    let newName = base;
    let i = 1;
    while (customNames.includes(newName)) {
        newName = `${base}-${i++}`;
    }
    return newName;
}

// Why a new theme can't have this name, or "" if it can. The app checks again when it saves (editor.rs)
function nameProblem(name) {
    if (!name) return ""; // OK asks for one
    if (!/^[A-Za-z0-9_-]+$/.test(name)) return "Use only letters, numbers, - and _.";
    if (name.length > 64) return "Use 64 characters or fewer.";
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) return "Windows keeps this name for itself.";
    const folder = themes.find(f => f.themes.some(t => t.toLowerCase() === name.toLowerCase()));
    if (!folder) return "";
    return folder.name === "custom" ? "You already have a theme with this name." : "An included theme has this name.";
}

async function saveTheme(name, overwrite) {
    const values = {};
    for (const control of controls) {
        if (!(control.id in changes)) continue;
        for (const variable of control.vars) {
            values[variable] = cssValue(control, changes[control.id]);
        }
    }
    let saved = false;
    try {
        const res = await fetch("/themes/custom", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ base: theme, new_name: name, overwrite: overwrite, changes: values }),
        });
        if (res.ok) {
            saved = true;
            showMessage(`Saved. You're now editing ${name}.`);
            copied = true;
            await loadThemes();
            openTheme(name);
        } else if (res.status === 409) {
            showMessage("A theme with that name already exists.");
        } else {
            const message = await res.text();
            showMessage(`Couldn't save the theme. ${message}`);
        }
    } catch {
        showMessage(
            saved
                ? "Saved, but the theme list couldn't be reloaded. Refresh the page."
                : "Couldn't reach Now Playing. Is it running?",
        );
    }
    return saved;
}

async function saveAs() {
    if (!(await ask("Save as a new theme named:", "Save", suggestName(theme), nameProblem))) return;
    const name = $("askName").value.trim();
    if (!name) {
        showMessage("Enter a name for the new theme.");
        return;
    }
    await saveTheme(name, false);
}

async function save() {
    const name = saveTarget(theme);
    await saveTheme(name, true);
}

// ============================================================
// Delete Theme
// ============================================================
async function deleteTheme() {
    const name = theme;
    if (
        !(await ask(
            `Delete the theme "${name}"? This can't be undone. OBS sources using it will show the plain style.`,
            "Delete",
        ))
    )
        return;
    let deleted = false;
    try {
        const res = await fetch("/themes/custom/" + encodeURIComponent(name) + "/delete", { method: "POST" });
        if (res.ok || res.status === 404) {
            deleted = true;
            showMessage(`Deleted ${name}.`);
            await loadThemes();
            const all = themes.flatMap(f => f.themes);
            openTheme(all.find(t => t === "default") || all[0]);
        } else {
            const message = await res.text();
            showMessage(`Couldn't delete the theme. ${message}`);
        }
    } catch {
        showMessage(
            deleted
                ? "Deleted, but the theme list couldn't be reloaded. Refresh the page."
                : "Couldn't reach Now Playing. Is it running?",
        );
    }
}

// ============================================================
// Rename saved theme
// ============================================================
async function renameTheme() {
    const oldName = theme;
    let renamed = false;
    // its own name is no problem: that changes nothing
    const problem = name => (name.toLowerCase() === oldName.toLowerCase() ? "" : nameProblem(name));
    if (!(await ask(`Rename "${oldName}" to:`, "Rename", oldName, problem))) return;
    const newName = $("askName").value.trim();
    if (!newName || newName === oldName) return;
    // Windows sees "Blue" and "blue" as the same file name, so a rename that only changes capitals can't work
    if (newName.toLowerCase() === oldName.toLowerCase()) {
        showMessage("Only the capitals changed. Windows treats those as the same name, so pick a different name.");
        return;
    }
    const hadChanges = Object.keys(changes).length > 0;
    if (hadChanges && !(await saveTheme(oldName, true))) return;
    try {
        const res = await fetch("/themes/custom/" + encodeURIComponent(oldName) + "/rename", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ new_name: newName }),
        });
        if (res.ok) {
            renamed = true;
            showMessage(
                hadChanges
                    ? `Saved your changes and renamed ${oldName} to ${newName}.`
                    : `Renamed ${oldName} to ${newName}.`,
            );
            await loadThemes();
            openTheme(newName);
        } else {
            const message = await res.text();
            showMessage(`Couldn't rename the theme. ${message}`);
        }
    } catch {
        showMessage(
            renamed
                ? "Renamed, but the theme list couldn't be reloaded. Refresh the page."
                : "Couldn't reach Now Playing. Is it running?",
        );
    }
}

// ==============================
// Dialog Box
// ==============================
// Asks a question in the page's own dialog. True for OK, false for Cancel or Esc.
// With a name, it also shows a text box that starts with it, and "problem" says what's wrong with a typed one
function ask(question, okLabel, name, problem) {
    const dialog = $("ask");
    const naming = name !== undefined;
    dialog.returnValue = "";
    $("askText").textContent = question;
    $("askOk").textContent = okLabel;
    const danger = okLabel === "Delete";
    $("askOk").classList.toggle("danger", danger);
    $("askOk").classList.toggle("primary", !danger);
    $("askName").hidden = !naming;
    $("askName").required = naming;
    $("askName").disabled = !naming;
    if (naming) $("askName").value = name;
    const check = () => {
        const wrong = naming ? problem($("askName").value.trim()) : "";
        $("askProblem").textContent = wrong;
        $("askOk").disabled = wrong !== "";
    };
    $("askName").oninput = check;
    check();
    return new Promise(resolve => {
        dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true });
        dialog.showModal();
        if (naming) $("askName").select();
        else $("askCancel").focus();
    });
}

// ==============================
// Refresh theme list
// ==============================
async function loadThemes() {
    const res = await fetch("/themes.json", { cache: "no-store" });
    themes = await res.json();
    $("theme").replaceChildren();
    for (const folder of themes) {
        $("theme").append(
            el("optgroup", { label: folder.name }, ...folder.themes.map(t => el("option", { value: t }, t))),
        );
    }
}

// ==============================
// Start
// ==============================
$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);
$("reset").addEventListener("click", () => {
    const was = changes;
    changes = {};
    record(was);
    applyAll();
    showValues();
    updateButtons();
});
$("copyCss").addEventListener("click", copyCss);
$("saveAs").addEventListener("click", saveAs);
$("save").addEventListener("click", save);
$("delete").addEventListener("click", deleteTheme);
$("rename").addEventListener("click", renameTheme);
$("askCancel").addEventListener("click", () => $("ask").close());
$("export").addEventListener("click", exportTheme);

// Compare: while held, the preview shows the theme without the changes
function compare(on) {
    if (on && $("compare").disabled) return;
    if (comparing === on) return;
    comparing = on;
    $("compare").classList.toggle("on", on);
    applyAll();
}

// File > Open: the arrow keys only move the highlight. A click or Enter opens the theme
async function pickTheme() {
    if ($("theme").value === theme) return;
    if (unsaved() && !(await ask("Leave this theme? Your changes haven't been saved.", "Leave"))) {
        $("theme").value = theme;
        return;
    }
    openTheme($("theme").value);
}
$("theme").addEventListener("click", pickTheme);
$("theme").addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    $("fileMenu").hidePopover();
    pickTheme();
});
// opening File > Open again highlights the theme that's open, not one arrowed to and left
$("openMenu").addEventListener("beforetoggle", e => {
    if (e.newState === "open") $("theme").value = theme;
});

$("compare").addEventListener("pointerdown", () => compare(true));
$("compare").addEventListener("keydown", e => {
    if (e.key === " " || e.key === "Enter") compare(true);
});
for (const type of ["pointerup", "pointerleave", "pointercancel", "keyup", "blur"])
    $("compare").addEventListener(type, () => compare(false));

// The File, Edit and Preview menus: open under their button, and close when an item is picked
document.querySelectorAll(".menu").forEach(menu => {
    const button = document.querySelector(`[popovertarget="${menu.id}"]`);

    menu.addEventListener("beforetoggle", e => {
        if (e.newState !== "open") return;
        const r = button.getBoundingClientRect();
        const inside = button.closest(".menu"); // a menu in a menu opens beside its item
        menu.style.left = (inside ? r.right + 4 : r.left) + scrollX + "px";
        menu.style.top = (inside ? r.top : r.bottom + 4) + scrollY + "px";
    });
    menu.addEventListener("click", e => {
        if (!e.target.closest(".sw, [popovertarget]")) {
            menu.hidePopover?.();
        }
    });
});

// plays the popup again in the preview (the menu closes itself, like any item)
$("replayPopup").addEventListener("click", () => frame.contentWindow.replayPopup?.());

document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if ($("ask").open || e.repeat) return;
        document.activeElement.blur();
        document.querySelectorAll(".menu:popover-open").forEach(menu => menu.hidePopover());
        if (saveTarget(theme) === theme && !e.shiftKey) save();
        else saveAs();
        return;
    }
    if ($("ask").open) return;
    if (!e.ctrlKey && !e.metaKey) return;
    if (e.target.dataset?.typing) return; // a box being typed in undoes its own typing
    const key = e.key.toLowerCase();
    if (key === "z" && !e.shiftKey) undo();
    else if (key === "y" || (key === "z" && e.shiftKey)) redo();
    else return;
    e.preventDefault();
});

// closing or leaving with changes that weren't copied or saved
window.addEventListener("beforeunload", e => {
    if (unsaved()) e.preventDefault();
});

window.addEventListener("resize", fit);

loadThemes()
    .then(() => {
        const all = themes.flatMap(f => f.themes);
        const asked = decodeURIComponent(location.hash.slice(1)).toLowerCase(); // editor.html#name
        openTheme(all.find(t => t.toLowerCase() === asked) || all.find(t => t === "default") || all[0]);
    })
    .catch(() => {
        showMessage("Couldn't load the theme list. Is Now Playing running?");
    });
