// Theme gallery page script (gallery.html)

const LABELS = name =>
    name
        .split(/[-_]/)
        .map(w => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
let themes = [];

// Gallery shows examples first and custom last
function galleryOrder() {
    const rank = n => (n === "examples" ? 0 : n === "custom" ? 2 : 1);
    return [...themes].sort((a, b) => rank(a.name) - rank(b.name));
}

function addFolderChips() {
    const row = document.querySelector(".filters");
    for (const f of galleryOrder()) {
        const chip = document.createElement("button");
        chip.className = "chip";
        chip.dataset.filter = f.name;
        chip.textContent = LABELS(f.name);

        const n = document.createElement("span");
        n.className = "n";
        n.textContent = f.themes.length;
        chip.appendChild(n);

        row.append(chip);
    }
}

let filter = "all";

// ====================================================
// Favorites (saved in this browser)
// ====================================================

const FAV_KEY = "nowplaying-favorites";
let favorites = new Set();
try {
    favorites = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || "[]"));
} catch (e) {}

// Adds or removes one theme on the server, then shows the server's full list,
// which also picks up anything another gallery tab changed
function saveFavorite(name, on) {
    try {
        localStorage.setItem(FAV_KEY, JSON.stringify([...favorites]));
    } catch (e) {}
    fetch("/favorites/" + encodeURIComponent(name), { method: on ? "PUT" : "DELETE" })
        .then(r => (r.ok ? r.json() : Promise.reject()))
        .then(applyServerFavorites)
        .catch(() => refreshFavorites()); // refused (e.g. from another device): show the server's list again
}

// Replaces this tab's favorites with the server's list and redraws the stars
function applyServerFavorites(list) {
    favorites = new Set(list);
    try {
        localStorage.setItem(FAV_KEY, JSON.stringify(list));
    } catch (e) {}
    document.querySelectorAll(".fav").forEach(b => styleStar(b, favorites.has(b.dataset.name)));
    renderFavorites();
    updateCount();
}

function saveFavorites() {
    try {
        localStorage.setItem(FAV_KEY, JSON.stringify([...favorites]));
    } catch (e) {}
    fetch("/favorites", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify([...favorites]),
    }).catch(() => {});
}

async function loadFavorites() {
    try {
        const res = await fetch("/favorites", { cache: "no-store" });
        const state = await res.json();
        if (state.saved) {
            // there is a saved favorites.json: the server's list is the truth
            favorites = new Set(state.list);
            try {
                localStorage.setItem(FAV_KEY, JSON.stringify(state.list));
            } catch (e) {}
        } else if (favorites.size > 0) {
            // no saved file (fresh folder): this browser's stars go up to the server
            saveFavorites();
        } else {
            // nothing anywhere: show the default list from config.toml
            favorites = new Set(state.list);
        }
    } catch {}
}

// Coming back to this tab or window: pick up stars changed in another tab or browser
async function refreshFavorites() {
    try {
        const res = await fetch("/favorites", { cache: "no-store" });
        const state = await res.json();
        if (!state.saved) return; // nothing saved yet: keep what this tab shows
        const same = state.list.length === favorites.size && state.list.every(n => favorites.has(n));
        if (!same) applyServerFavorites(state.list);
    } catch {}
}
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshFavorites();
});
window.addEventListener("focus", refreshFavorites);

function styleStar(button, on) {
    button.classList.toggle("on", on);
    button.textContent = on ? "★" : "☆";
    button.title = on ? "Remove from favorites" : "Add to favorites";
}

function toggleFavorite(name) {
    const on = !favorites.has(name);
    if (on) favorites.add(name);
    else favorites.delete(name);
    saveFavorite(name, on);
    // update every star for this theme (its card, the favorites copy, the enlarged view)
    document.querySelectorAll(".fav").forEach(b => {
        if (b.dataset.name === name) styleStar(b, favorites.has(name));
    });
    renderFavorites();
    updateCount();
}

function themeUrl(name, scale = 1) {
    const url = `${location.origin}/overlay.html?theme=${encodeURIComponent(name)}`;
    return scale === 1 ? url : `${url}&scale=${scale}`;
}

// Copies text and says on the button whether it worked
function copy(text, button) {
    const show = (label, worked) => {
        // remember the real label once, so quick clicks can't make "Copied!" stick
        if (!button.dataset.label) button.dataset.label = button.textContent;
        clearTimeout(button.copyTimer);
        button.textContent = label;
        button.classList.toggle("done", worked);
        button.classList.toggle("failed", !worked);
        button.copyTimer = setTimeout(
            () => {
                button.textContent = button.dataset.label;
                button.classList.remove("done", "failed");
            },
            worked ? 1200 : 2500,
        );
    };
    const finish = worked => {
        show(worked ? "Copied!" : "Couldn't copy", worked);
        // in the enlarged view, select the address so it can be copied with Ctrl+C
        if (!worked) button.closest("dialog")?.querySelector(".big-url")?.select();
    };
    if (navigator.clipboard) {
        navigator.clipboard
            .writeText(text)
            .then(() => finish(true))
            .catch(() => finish(fallbackCopy(text, button)));
    } else {
        finish(fallbackCopy(text, button)); // plain http from another device has no clipboard API
    }
}

// The older way to copy. Returns whether it worked
function fallbackCopy(text, button) {
    const box = document.createElement("textarea");
    box.value = text;
    box.readOnly = true;
    box.className = "copy-box";
    // inside the enlarged view, the box must be in the view: the page behind it can't take focus while it's open
    (button.closest("dialog") || document.body).appendChild(box);
    box.focus();
    box.select();
    let worked = false;
    try {
        worked = document.execCommand("copy");
    } catch {
        /* refused */
    }
    box.remove();
    return worked;
}

// ====================================================
// Cards and Sections
// ====================================================

// Makes an element: el("a", { className: "open", href: "/" }, "Open")
// Props are set as properties; children can be elements or text
function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

// "vinyl-eq-bars" -> "Vinyl Eq Bars"
function themeLabel(name) {
    return name.replace(/[-_]/g, " ").replace(/\b\w/g, c => c.toUpperCase());
}

// Opens the theme in the editor (editor.html#name)
function customizeLink(name) {
    return el("a", { className: "open customize", href: `editor.html#${encodeURIComponent(name)}` }, "Customize");
}

function makeCard(name) {
    const view = el("div", { className: "view" }, el("div", { className: "ph" }, "Loading preview"));
    view.dataset.theme = name;
    view.addEventListener("click", () => openBig(name));

    // Keyboard: Tab reaches the preview, Enter or Space opens it bigger
    view.tabIndex = 0;
    view.setAttribute("role", "button");
    view.setAttribute("aria-label", `Enlarge ${themeLabel(name)}`);
    view.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault(); // Space would otherwise scroll the page
            openBig(name);
        }
    });

    const star = el("button", { className: "fav" });
    styleStar(star, favorites.has(name));
    star.dataset.name = name;
    star.addEventListener("click", () => toggleFavorite(name));

    const copyBtn = el("button", { className: "copy primary" }, "Copy URL");
    copyBtn.addEventListener("click", () => copy(themeUrl(name), copyBtn));

    const label = themeLabel(name);

    const size = el("span", { className: "tag size", title: "Width × Height for the OBS browser source" });

    const card = el(
        "div",
        { className: "card" },
        view,
        el(
            "div",
            { className: "row" },
            el("span", { className: "name" }, label),
            el(
                "div",
                { className: "action" },
                star,
                el("a", { className: "open", href: themeUrl(name), target: "_blank", rel: "noopener" }, "Open"),
                copyBtn,
            ),
        ),
        el("div", { className: "tags" }, size),
        customizeLink(name),
    );
    card.dataset.name = name;

    observer.observe(view);
    return card;
}

function allThemeNames() {
    return themes.flatMap(f => f.themes);
}

// Alphabetical, ignoring capitals (the same order as the tray menu)
function byName(a, b) {
    const x = a.toLowerCase(),
        y = b.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
}

function searchQuery() {
    return document.getElementById("search").value.trim().toLowerCase();
}

// ======================================
// Tag Filters
// ======================================

const themeTags = new Map(); // theme name -> its tags, filled in by scanTags
const activeTags = new Set(); // the tag chips that are on
const tagBar = document.getElementById("tagFilters");

// "radio-tuner" and "Radio Tuner" both become "radio tuner", so a search can use either
function searchable(text) {
    return text
        .toLowerCase()
        .replace(/[-_\s]+/g, " ")
        .trim();
}

// Does this theme fit the search box and every selected tag?
function matches(name) {
    if (!searchable(name).includes(searchable(searchQuery()))) return false;
    const tags = themeTags.get(name) || [];
    return [...activeTags].every(t => tags.includes(t));
}

// Loads one theme off-screen and reads its tags. A theme that doesn't start in time gets none
function scanTheme(name) {
    return new Promise(resolve => {
        const frame = el("iframe", { className: "scan-frame", tabIndex: -1 });
        frame.setAttribute("aria-hidden", "true");
        frame.src = `overlay.html?theme=${encodeURIComponent(name)}&bg=transparent&preview=1`;
        const finish = () => {
            clearTimeout(timer);
            let tags = [];
            try {
                tags = readTags(frame);
            } catch {}
            frame.remove();
            resolve(tags);
        };
        const timer = setTimeout(finish, 4000);
        frame.addEventListener(
            "load",
            () => {
                const win = frame.contentWindow;
                if (win.overlayReady) finish();
                else win.addEventListener("overlay-ready", finish, { once: true });
            },
            { once: true },
        );
        document.body.appendChild(frame);
    });
}

// One theme at a time, so the page stays responsive
async function scanTags() {
    const names = [...new Set(allThemeNames())];
    for (let i = 0; i < names.length; i++) {
        tagBar.replaceChildren(
            el("span", { className: "tag-status" }, `Checking themes for filters: ${i + 1} of ${names.length}`),
        );
        themeTags.set(names[i], await scanTheme(names[i]));
    }
    showTagChips();
}

function showTagChips() {
    const counts = new Map();
    for (const tags of themeTags.values()) {
        tags.forEach(t => counts.set(t, (counts.get(t) || 0) + 1));
    }

    const clear = el("button", { className: "chip", hidden: true }, "Clear");
    const chips = [...counts.keys()].sort().map(tag => {
        const chip = el("button", { className: "chip" }, tag, el("span", { className: "n" }, counts.get(tag)));
        chip.setAttribute("aria-pressed", "false");
        chip.addEventListener("click", () => {
            if (activeTags.has(tag)) activeTags.delete(tag);
            else activeTags.add(tag);
            chip.classList.toggle("on", activeTags.has(tag));
            chip.setAttribute("aria-pressed", activeTags.has(tag));
            clear.hidden = activeTags.size === 0;
            render();
        });
        return chip;
    });

    clear.addEventListener("click", () => {
        activeTags.clear();
        chips.forEach(chip => {
            chip.classList.remove("on");
            chip.setAttribute("aria-pressed", "false");
        });
        clear.hidden = true;
        render();
    });
    tagBar.replaceChildren(...chips, clear);
}

// The Favorites section at the top. Cards that are already there stay as they are,
// so adding or removing one doesn't reload the others.
function renderFavorites(rebuild = false) {
    const box = document.getElementById("favorites");
    const known = allThemeNames();
    const wanted =
        filter === "all" || filter === "favorites"
            ? [...favorites].filter(n => known.includes(n) && matches(n)).sort(byName)
            : [];

    if (rebuild || wanted.length === 0) clearViews(box);

    if (wanted.length === 0) {
        if (filter === "favorites") {
            const note = document.createElement("div");
            note.className = "empty";
            note.textContent =
                favorites.size === 0 ? "No favorites yet. Click the ☆ on a theme to add it here." : "No themes found.";
            box.appendChild(note);
        }
        return;
    }

    box.querySelector(".empty")?.remove();
    let grid = box.querySelector(".grid");
    if (!grid) {
        const title = document.createElement("h2");
        box.appendChild(title);
        grid = document.createElement("div");
        grid.className = "grid";
        box.appendChild(grid);
    }
    box.querySelector("h2").textContent = `★ Favorites (${wanted.length})`;

    // take out the ones that are no longer favorites
    [...grid.children].forEach(card => {
        if (!wanted.includes(card.dataset.name)) {
            clearViews(card);
            card.remove();
        }
    });

    // add the new ones in alphabetical order
    wanted.forEach((name, i) => {
        const has = [...grid.children].some(card => card.dataset.name === name);
        if (!has) grid.insertBefore(makeCard(name), grid.children[i] || null);
    });
}

function updateCount() {
    const el = document.getElementById("count");
    if (filter === "favorites") {
        const n = document.querySelectorAll("#favorites .card").length;
        el.textContent = `Showing ${n} favorite ${n === 1 ? "theme" : "themes"}.`;
        return;
    }
    const total = allThemeNames().length;
    const shown = document.querySelectorAll("#sections .card").length;
    el.textContent = `Showing ${shown} of ${total} themes.`;
}

function render() {
    const query = searchQuery();
    const sections = document.getElementById("sections");
    clearViews(sections);

    for (const folder of galleryOrder()) {
        const group = folder.name;
        if (filter !== "all" && filter !== group) continue;
        const names = folder.themes.filter(n => matches(n));
        if (names.length === 0 && (query || activeTags.size > 0)) continue;

        const title = document.createElement("h2");
        title.textContent = `${LABELS(group)} (${names.length})`;
        sections.appendChild(title);

        if (names.length === 0) {
            const note = document.createElement("div");
            note.className = "empty";
            note.textContent =
                group === "custom"
                    ? "No custom themes yet. Open a theme in the Editor and use Save As."
                    : "No themes in this folder yet.";
            sections.appendChild(note);
            continue;
        }

        const grid = document.createElement("div");
        grid.className = "grid";
        names.forEach(name => grid.appendChild(makeCard(name)));
        sections.appendChild(grid);
    }
    // A search or filter that matches nothing: say so instead of leaving the page blank
    if (filter !== "favorites" && (query || activeTags.size > 0) && !sections.querySelector(".card")) {
        sections.appendChild(el("div", { className: "empty" }, "No themes match your search or filters."));
    }
    renderFavorites(true);
    updateCount();
}

let searchTimer;
document.getElementById("search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 300);
});
document.querySelector(".filters").addEventListener("click", e => {
    const chip = e.target.closest(".chip[data-filter]");
    if (!chip) return;
    document.querySelectorAll(".chip[data-filter]").forEach(c => c.classList.remove("on"));
    chip.classList.add("on");
    filter = chip.dataset.filter;
    render();
});
document.getElementById("playToggle").addEventListener("click", e => {
    playing = !playing;
    e.target.classList.toggle("paused", !playing);
    e.target.textContent = playing ? "Playing" : "Paused";
    applyPlayingAll();
});

// =======================================
// Preview Background
// =======================================
const BG_KEY = "nowplaying-gallery-bg";

function setPreviewBg(name) {
    document.body.dataset.bg = name;
    document.querySelectorAll(".sw").forEach(c => c.classList.toggle("on", c.dataset.bg === name));
    try {
        localStorage.setItem(BG_KEY, name);
    } catch (e) {}
}

document.querySelectorAll(".sw").forEach(chip => chip.addEventListener("click", () => setPreviewBg(chip.dataset.bg)));

let savedBg = "dark";
try {
    savedBg = localStorage.getItem(BG_KEY) || "dark";
} catch (e) {}
setPreviewBg(savedBg);

// =================================
// Settings Link
// =================================
// Settings only opens on the PC running Now Playing, by these names, so only offer it then
if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
    document.getElementById("settingsLink").hidden = false;
}

fetch("/themes.json")
    .then(r => r.json())
    .then(data => {
        themes = data;
        addFolderChips();
    })
    .then(loadFavorites)
    .then(() => {
        render();
        setTimeout(scanTags, 1500); // after the first previews have had a chance to load
        openFromHash(); // gallery.html#name opens that theme
    })
    .catch(() => {
        document.getElementById("count").textContent = "Couldn't load the theme list. Is Now Playing running?";
    });
