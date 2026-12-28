// Theme gallery: the sidebar's icons and buttons, and showing only the icons.
// Loaded before gallery.js, which fills the lists

// Drawn for this app: 24 by 24, lines only. The folders and tags are here by their own names
const ICONS = {
    menu: "M4 7h16M4 12h16M4 17h16",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4",
    clear: "M6 6l12 12M18 6L6 18",

    all: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
    favorites: "M12 4l2.5 5.2 5.7.8-4.1 4 1 5.7L12 17l-5.1 2.7 1-5.7-4.1-4 5.7-.8z",
    folder: "M3 6h6l2 2h10v11H3z",
    examples: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
    "game-inspired":
        "M7 8h10a4 4 0 0 1 4 4.5l-.5 3a2.3 2.3 0 0 1-4 1L15 15H9l-1.5 1.5a2.3 2.3 0 0 1-4-1l-.5-3A4 4 0 0 1 7 8z" +
        "M8 10.5v3M6.5 12h3M15.5 11h.01M17.5 13h.01",
    seasonal: "M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5",
    styles:
        "M12 4a8 8 0 1 0 0 16h1a1.7 1.7 0 0 0 1.2-2.9 1.7 1.7 0 0 1 1.2-2.9H17a3 3 0 0 0 3-3C20 7 16.4 4 12 4z" +
        "M8 11h.01M11 8h.01M15 8.5h.01",
    custom: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",

    album: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
    cover: "M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 8h.01",
    equalizer: "M4 12v7M8 7v12M12 10v9M16 5v14M20 11v8",
    "music reactive":
        "M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
    "one line": "M3 8h18v8H3zM7 12h10",
    popup: "M4 5h16v11h-9l-4 4v-4H4z",
    "progress bar": "M3 12h7M14 12h7M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
    "sound wave": "M3 12c2-8 4-8 6 0s4 8 6 0 4-8 6 0",
    time: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
};

// A folder someone made themselves gets the plain folder
function icon(name) {
    const make = tag => document.createElementNS("http://www.w3.org/2000/svg", tag);
    const svg = make("svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = make("path");
    path.setAttribute("d", ICONS[name] || ICONS.folder);
    svg.append(path);
    return svg;
}

// One line in the sidebar: an icon, its name, and how many themes it has. The title is for when only the icon shows
function sideItem(name, text, count, onclick) {
    return el(
        "button",
        { className: "side-item", title: text, onclick },
        icon(name),
        el("span", { className: "text" }, text),
        el("span", { className: "n" }, count),
    );
}

function setOn(item, on) {
    item.classList.toggle("on", on);
    item.setAttribute("aria-pressed", on);
}

// ====================================================
// Only Icons
// ====================================================

const SIDE_KEY = "nowplaying-gallery-side"; // "icons" or "full", saved in this browser
const narrow = matchMedia("(max-width: 760px)"); // no room for the names next to the themes
const sideToggle = document.getElementById("sideToggle");
const sideSearch = document.getElementById("sideSearch");

function savedSide() {
    try {
        return localStorage.getItem(SIDE_KEY);
    } catch (e) {
        return null;
    }
}

function showSide(icons) {
    document.documentElement.dataset.side = icons ? "icons" : "full";
    sideToggle.title = icons ? "Show the names" : "Show only icons";
    sideToggle.setAttribute("aria-expanded", !icons);
    document.querySelectorAll(".view").forEach(layout); // the cards got wider or narrower
}

function toggleSide() {
    const icons = document.documentElement.dataset.side !== "icons";
    showSide(icons);
    if (narrow.matches) return; // opened for a moment in a small window: that's not a choice to keep
    try {
        localStorage.setItem(SIDE_KEY, icons ? "icons" : "full");
    } catch (e) {}
}

sideToggle.append(icon("menu"));
sideToggle.addEventListener("click", toggleSide);
sideSearch.append(icon("search"));
sideSearch.addEventListener("click", () => {
    toggleSide();
    document.getElementById("search").focus();
});

const fitSide = () => showSide(narrow.matches || savedSide() === "icons");
narrow.addEventListener("change", fitSide);
fitSide();
