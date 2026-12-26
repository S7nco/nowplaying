// What a control's value means in CSS, and the theme's CSS read back as values (loaded before editor.js)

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
