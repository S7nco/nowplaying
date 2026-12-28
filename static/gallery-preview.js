// Theme gallery: the live previews on the cards, and the enlarged view.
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
    { root: document.body, rootMargin: `${MARGIN}px` }, // body is what scrolls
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
    box.replaceChildren(box.querySelector(".size"), ...readTags(frame).map(t => el("span", { className: "tag" }, t)));
}

// Measures the overlay and scales the frame so the overlay fits the card, centered
function layout(view) {
    const frame = view.querySelector("iframe");
    const overlay = frame?.contentDocument?.getElementById("overlay");
    if (!overlay) return;
    const r = overlay.getBoundingClientRect();
    if (!r.width || !r.height) return;

    // Size for the OBS browser source: the overlay plus the page's padding (--offset) on both sides
    // times the scale picked in the enlarged view (?scale= zooms the whole page)
    const s = Number(view.dataset.urlScale) || 1;
    const obsW = Math.ceil((r.width + r.left * 2) * s);
    const obsH = Math.ceil((r.height + r.top * 2) * s);
    view.dataset.obsSize = `${obsW}×${obsH}`;
    const sizeTag = view.parentElement.querySelector(".size");
    if (sizeTag) sizeTag.textContent = `${obsW}×${obsH}`;

    const inGrid = !view.dataset.maxH;
    const cardW = view.clientWidth;
    const maxH = inGrid ? CARD_H : Number(view.dataset.maxH); // the enlarged view sets its own limits
    const maxScale = Number(view.dataset.maxScale) || Infinity;
    const scale = Math.min((cardW - PAD * 2) / r.width, (maxH - PAD * 2) / r.height, maxScale);
    const h = inGrid ? CARD_H : Math.round(r.height * scale + PAD * 2);
    view.style.height = h + "px";
    const x = (cardW - r.width * scale) / 2 - r.left * scale;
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

// ====================================================
// Enlarged view: Click a preview to see that theme bigger
// ====================================================

const BIG_MAX_H = 520; // tallest the enlarged preview gets, in pixels
let bigDialog = null; // the open enlarged view, if any

function openBig(name, fromHistory = false) {
    const view = el("div", { className: "view" });
    view.dataset.theme = name;
    view.dataset.maxH = BIG_MAX_H;
    view.dataset.maxScale = 1; // never larger than real size

    // favorites star, kept in step with the card's
    const star = el("button", { className: "fav" });
    star.dataset.name = name;
    styleStar(star, favorites.has(name));
    star.addEventListener("click", () => toggleFavorite(name));

    // Replay popup: only shown for popup themes, once the preview has loaded
    const replayBtn = el("button", { className: "chip", hidden: true }, "↻ Replay popup");
    view.addEventListener(
        "preview-ready",
        e => {
            const win = e.detail.contentWindow;
            const isPopup =
                win.getComputedStyle(win.document.documentElement).getPropertyValue("--popup").trim() === "1";
            replayBtn.hidden = !isPopup;
            replayBtn.onclick = () => win.replayPopup?.();
        },
        { once: true },
    );

    // the URL to paste into OBS; click the box to select it all
    let scale = 1;
    const urlBox = el("input", { className: "big-url", type: "text", readOnly: true });
    urlBox.addEventListener("focus", () => urlBox.select());
    const openLink = el("a", { className: "open", target: "_blank", rel: "noopener" }, "Open");
    const copyBtn = el("button", { className: "copy primary" }, "Copy URL");
    copyBtn.addEventListener("click", () => copy(themeUrl(name, scale), copyBtn));

    // Scale: 1x, 1.5x, 2x. Updates the URL and the OBS size
    const scaleBtns = [1, 1.5, 2].map(s => {
        const b = el("button", { className: "chip" }, `${s}×`);
        b.addEventListener("click", () => setScale(s));
        return b;
    });
    function setScale(s) {
        scale = s;
        scaleBtns.forEach((b, i) => b.classList.toggle("on", [1, 1.5, 2][i] === s));
        urlBox.value = openLink.href = themeUrl(name, s);
        view.dataset.urlScale = s;
        layout(view);
    }

    // background swatches: a copy of the page's, sharing the same setting
    const swatches = document.querySelector(".toolbar .swatches").cloneNode(true);
    swatches.querySelectorAll(".sw").forEach(sw => sw.addEventListener("click", () => setPreviewBg(sw.dataset.bg)));

    const closeBtn = el("button", { className: "close", title: "Close (Esc)", autofocus: true }, "×");
    const dialog = el(
        "dialog",
        { className: "big" },
        el(
            "div",
            { className: "big-body" },
            el(
                "div",
                { className: "big-head" },
                el("h2", {}, themeLabel(name)),
                el("div", { className: "action" }, replayBtn, star, closeBtn),
            ),
            view,
            el(
                "div",
                { className: "tags" },
                el("span", { className: "tag size", title: "Width × Height for the OBS browser source" }),
            ),
            el(
                "div",
                { className: "big-foot" },
                urlBox,
                openLink,
                copyBtn,
                customizeLink(name),
                el("span", { className: "scale" }, ...scaleBtns),
                swatches,
            ),
        ),
    );

    closeBtn.addEventListener("click", () => dialog.close());
    // a click on the dimmed area around the box lands on the dialog itself
    dialog.addEventListener("click", e => {
        if (e.target === dialog) dialog.close();
    });
    // closing (Esc, ×, outside) removes it, which also stops its preview
    dialog.addEventListener("close", () => {
        dialog.remove();
        if (bigDialog === dialog) bigDialog = null;
        // closed with (Esc, ×, outside or back): leave its history entry too, so Back doesn't reopen it
        if (history.state?.big) history.back();
    });

    document.body.appendChild(dialog);
    setScale(1);
    // give it its own history entry (gallery.html#name), so the Back button closes it
    if (!fromHistory) history.pushState({ big: name }, "", "#" + name);
    bigDialog = dialog;
    dialog.showModal();
    loadView(view);
}

// Back closes the enlarged view; Forward opens it again
window.addEventListener("popstate", () => {
    if (bigDialog) bigDialog.close();
    const name = history.state?.big;
    if (name && allThemeNames().includes(name)) openBig(name, true);
});

// The installed theme with this name: the exact spelling first, then any capitalization
function findThemeName(name) {
    const all = allThemeNames();
    const lower = name.toLowerCase();
    return all.find(n => n === name) || all.find(n => n.toLowerCase() === lower);
}

// Opens the theme named in the address (gallery.html#name)
function openFromHash() {
    const name = findThemeName(location.hash.slice(1));
    if (!name) return;
    // drop the #name from this entry first, so closing the view stays on the gallery
    history.replaceState(null, "", location.pathname + location.search);
    openBig(name);
}

// The #name was changed while the gallery is open
window.addEventListener("hashchange", () => {
    if (history.state?.big) return; // Back or Forward to an enlarged view: popstate handles it
    if (bigDialog) {
        // wait for the open view to finish closing, so it can't close the new one
        bigDialog.addEventListener("close", openFromHash, { once: true });
        bigDialog.close();
    } else {
        openFromHash();
    }
});
