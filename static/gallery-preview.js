// Theme gallery: the live previews, on the cards and in the big preview.
// Loaded before gallery.js, which holds the cards, favorites, filters and start-up

// Preview settings
const PAD = 12; // space around the overlay inside its card, in pixels
const CARD_H = 220; // the height of every preview in the gallery's grid, in pixels
const MARGIN = 200; // previews start loading this far before they scroll into view, and unload this far after
const LOAD_GAP = 120; // milliseconds before starting one preview and the next
let playing = true;

// ====================================================
// Play / Pause Toggle
// ====================================================

function applyPlaying(frame) {
    try {
        frame.contentWindow.setPreviewPaused?.(!playing);
    } catch (e) {}
}

function applyPlayingAll() {
    document.querySelectorAll(".view iframe").forEach(applyPlaying);
}

// ====================================================
// Loading Previews
// Only the previews near the screen are alive. Ones that scroll far away are
// removed (and brought back when you scroll to them), and they start one at a
// time so opening the page doesn't freeze it
// ====================================================

const loadQueue = [];
let pumping = false;

function pump() {
    if (pumping) return;
    pumping = true;
    const timer = setInterval(() => {
        const view = loadQueue.shift();
        if (!view) {
            clearInterval(timer);
            pumping = false;
            return;
        }
        if (view.isConnected) loadView(view);
    }, LOAD_GAP);
}

function loadView(view) {
    if (view.querySelector("iframe")) return;
    const frame = document.createElement("iframe");
    frame.src = `overlay.html?theme=${encodeURIComponent(view.dataset.theme)}&bg=transparent&preview=1`;
    frame.setAttribute("tabindex", "-1");
    view.appendChild(frame);
    view.querySelector(".ph")?.remove();
    whenReady(frame, view);
}

function unloadView(view) {
    const i = loadQueue.indexOf(view);
    if (i >= 0) loadQueue.splice(i, 1);
    const frame = view.querySelector("iframe");
    if (!frame) return;
    frame.remove();
    if (!view.querySelector(".ph")) {
        const ph = document.createElement("div");
        ph.className = "ph";
        ph.textContent = "Loading preview";
        view.appendChild(ph);
    }
}

const observer = new IntersectionObserver(
    entries => {
        entries.forEach(entry => {
            const view = entry.target;
            if (entry.isIntersecting) {
                if (!view.querySelector("iframe") && !loadQueue.includes(view)) {
                    loadQueue.push(view);
                    pump();
                }
            } else {
                unloadView(view);
            }
        });
    },
    // body is what scrolls. scrollMargin: the same, for the rows that scroll sideways
    { root: document.body, rootMargin: `${MARGIN}px`, scrollMargin: `${MARGIN}px` },
);

// Removes everything in a container and stops watching its previews
function clearViews(container) {
    container.querySelectorAll(".view").forEach(view => {
        observer.unobserve(view);
        unloadView(view);
    });
    container.innerHTML = "";
}

// Waits for the overlay inside the frame to start, then sizes the card around it
// and re-sizes it whenever the overlay's size changes (fonts loading, a new song's text)
function whenReady(frame, view) {
    frame.addEventListener(
        "load",
        () => {
            const win = frame.contentWindow;
            const ready = () => {
                if (!frame.isConnected) return;
                applyPlaying(frame);
                const overlay = win.document.getElementById("overlay");
                if (overlay) new win.ResizeObserver(() => layout(view)).observe(overlay);
                layout(view);
                showTags(frame, view);
                view.dispatchEvent(new CustomEvent("preview-ready", { detail: frame }));
            };
            if (win.overlayReady) ready();
            else win.addEventListener("overlay-ready", ready, { once: true });
        },
        { once: true },
    );
}

// Works out what a theme includes by asking the page inside the frame, so the list never goes stale
function readTags(frame) {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    // Does the theme show this element? (hidden elements are still in the DOM, but not visible)
    const shown = id => {
        const el = doc.getElementById(id);
        if (!el) return false;
        const wasHidden = el.hidden;
        el.hidden = false;
        const visible = win.getComputedStyle(el).display !== "none";
        el.hidden = wasHidden;
        return visible;
    };
    const setting = name => win.getComputedStyle(doc.documentElement).getPropertyValue(name).trim();

    const tags = [];
    if (setting("--popup") === "1") tags.push("popup");
    if (shown("eq")) tags.push("equalizer");
    if (shown("wave")) tags.push("sound wave");
    if (setting("--spectrum") === "1" || setting("--ring-bars")) tags.push("music reactive");
    if (shown("artwork")) tags.push("cover");
    if (shown("progress")) tags.push("progress bar");
    if (shown("time")) tags.push("time");
    if (shown("album")) tags.push("album");
    if (shown("line")) tags.push("one line");
    return tags;
}

function showTags(frame, view) {
    if (!frame.isConnected) return;
    const box = view.parentElement.querySelector(".tags");
    if (!box) return; // the big preview has none

    // almost every theme has a cover and a progress bar, so those are only in the sidebar's filters
    const tags = readTags(frame).filter(t => t !== "cover" && t !== "progress bar");
    box.replaceChildren(box.querySelector(".size"), ...tags.map(t => el("span", { className: "tag" }, t)));
}

// Measures the overlay and scales the frame so the overlay fits the card or the big preview, centered
function layout(view) {
    const frame = view.querySelector("iframe");
    const overlay = frame?.contentDocument?.getElementById("overlay");
    if (!overlay) return;
    const r = overlay.getBoundingClientRect();
    if (!r.width || !r.height) return;

    // Size for the OBS browser source: the overlay plus the page's padding (--offset) on both sides
    // times the scale picked in the big view (?scale= zooms the whole page)
    const s = Number(view.dataset.urlScale) || 1;
    const obsW = Math.ceil((r.width + r.left * 2) * s);
    const obsH = Math.ceil((r.height + r.top * 2) * s);
    const sizeTag = view.closest(".card, .big").querySelector(".size");
    if (sizeTag) sizeTag.textContent = `${obsW}×${obsH}`;

    // the big preview has its own height (gallery-big.js), and never shows a theme larger than its real size
    const isBig = view.id === "bigView";
    const w = view.clientWidth;
    const h = isBig ? view.clientHeight : CARD_H;
    const scale = Math.min((w - PAD * 2) / r.width, (h - PAD * 2) / r.height, isBig ? 1 : Infinity);
    if (!isBig) view.style.height = h + "px";
    const x = (w - r.width * scale) / 2 - r.left * scale;
    const y = (h - r.height * scale) / 2 - r.top * scale;
    frame.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
}

// the window can fire many resize events at once, so measure once per frame
let resizeFrame;
window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
        document.querySelectorAll(".view").forEach(layout);
    });
});
