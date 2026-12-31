// Shared by the gallery, editor and settings pages. Each page loads it before its own script.

// Makes an element: el("a", { className: "open", href: "/" }, "Open")
// Props are set as properties; children can be elements or text
function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

// =================================
// Page Look
// =================================
// Auto, Light, Dark or Black, picked on the Settings page and saved in this browser. Auto follows Windows
const LOOK_KEY = "nowplaying-look";
const systemLight = matchMedia("(prefers-color-scheme: light)");

function savedLook() {
    try {
        const look = localStorage.getItem(LOOK_KEY);
        return ["light", "dark", "black"].includes(look) ? look : "auto";
    } catch (e) {
        return "auto";
    }
}

// gallery.css colors the page by data-look on <html>: light, dark or black
function applyLook() {
    const look = savedLook();
    document.documentElement.dataset.look = look === "auto" ? (systemLight.matches ? "light" : "dark") : look;
}

applyLook();
// Windows switching between light and dark, or the look picked in another tab
systemLight.addEventListener("change", applyLook);
addEventListener("storage", e => {
    if (e.key === LOOK_KEY) applyLook();
});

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
// Scroll Bars
// =================================
// Only seen while something scrolls, or with the mouse at the page's right edge (gallery.css draws them)
const scrollTimers = new Map();

function showScrollBar(area) {
    area.dataset.scrolling = "";
    clearTimeout(scrollTimers.get(area));
    scrollTimers.set(
        area,
        setTimeout(() => delete area.dataset.scrolling, 1000),
    );
}

// "true": also hears the lists that scroll by themselves, like File > Open's
addEventListener("scroll", e => showScrollBar(e.target === document ? document.body : e.target), true);
addEventListener("pointermove", e => {
    if (e.clientX > innerWidth - 20) showScrollBar(document.body);
});

// =================================
// Covered Addresses
// =================================
// Dots until the box or its eye is clicked, and again after, so they aren't seen on stream (.covered in gallery.css)
document.querySelectorAll(".covered").forEach(box => {
    const input = box.querySelector("input");
    const eye = el("button", { type: "button", title: "Show or cover the address", tabIndex: -1 });
    eye.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />' +
        '<circle cx="12" cy="12" r="3" /><path class="slash" d="M4 20L20 4" /></svg>';
    eye.addEventListener("mousedown", e => e.preventDefault()); // or the box would lose the focus before the click
    eye.addEventListener("click", () => {
        if (document.activeElement === input) {
            input.blur();
        } else {
            input.focus();
        }
    });
    input.addEventListener("focus", () => input.select());
    input.addEventListener("blur", () => input.setSelectionRange(0, 0));
    box.append(eye);
});

// =================================
// Window Buttons
// =================================
// The app's window has no title bar, so the top bar gets its buttons. Browsers don't have chrome.webview.
// These addresses don't exist: window.rs catches them, and does what they say
if (window.chrome?.webview) {
    const button = (title, icon, onclick) => el("button", { title, onclick }, icon);
    const minimize = button("Minimize", "\uE921", () => open("/window/minimize"));
    const maximize = button("Maximize", "\uE922", () => open("/window/maximize"));
    // leaves the page, so the Editor can ask about unsaved changes
    const close = button("Close", "\uE8BB", () => (location.href = "/leave/close"));
    document.querySelector(".top-bar").append(el("div", { className: "window-buttons" }, minimize, maximize, close));

    // one pixel less counts too: that's left free for a taskbar that hides itself
    const showState = () => {
        const maximized = outerWidth >= screen.availWidth - 1 && outerHeight >= screen.availHeight - 1;
        maximize.textContent = maximized ? "\uE923" : "\uE922";
        maximize.title = maximized ? "Restore" : "Maximize";
    };
    addEventListener("resize", showState);
    showState();
}

// =================================
// Settings Link
// =================================

const settingsLink = document.getElementById("settingsLink");

// Settings only opens on the PC running Now Playing, by these names, so only offer it then
if (settingsLink && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
    settingsLink.hidden = false;
}
