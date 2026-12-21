// Shared by the gallery, editor and settings pages. Each page loads it before its own script.

// Makes an element: el("a", { className: "open", href: "/" }, "Open")
// Props are set as properties; children can be elements or text
function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

// =================================
// Preview Background
// =================================
// The color behind the previews (the .sw dots). The gallery and the editor share the choice
const BG_KEY = "nowplaying-gallery-bg";

function setPreviewBg(name) {
    document.body.dataset.bg = name;
    document.querySelectorAll(".sw").forEach(sw => sw.classList.toggle("on", sw.dataset.bg === name));
    try {
        localStorage.setItem(BG_KEY, name);
    } catch (e) {}
}

// only on pages with previews: the settings page keeps its own background
if (document.querySelector(".sw")) {
    document.querySelectorAll(".sw").forEach(sw => sw.addEventListener("click", () => setPreviewBg(sw.dataset.bg)));
    let savedBg = "dark";
    try {
        savedBg = localStorage.getItem(BG_KEY) || "dark";
    } catch (e) {}
    setPreviewBg(savedBg);
}

// =================================
// Settings Link
// =================================

const settingsLink = document.getElementById("settingsLink");

// Settings only opens on the PC running Now Playing, by these names, so only offer it then
if (settingsLink && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
    settingsLink.hidden = false;
}
