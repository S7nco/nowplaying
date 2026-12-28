// Theme gallery: the big preview. It stays at the top while the themes scroll, and gets smaller.
// Loaded after gallery-preview.js, before gallery.js

const BIG_KEY = "nowplaying-gallery-theme"; // the last theme picked, saved in this browser
const SMALL_H = 104; // as small as it gets, in pixels

const bigBar = document.getElementById("bigBar");
const big = document.getElementById("big");
const bigView = document.getElementById("bigView");
const bigInfo = document.getElementById("bigInfo");
const bigStar = document.getElementById("bigStar");
const bigUrl = document.getElementById("bigUrl");
const bigReplay = document.getElementById("bigReplay");
const bigOpen = document.getElementById("bigOpen");
const bigEdit = document.getElementById("bigEdit");
const bigCopy = document.getElementById("bigCopy");
const scaleButtons = document.querySelectorAll("#bigScale button");
let shownTheme = null; // the theme in the big preview

function showBig(name) {
    if (name === shownTheme) return;
    shownTheme = name;
    try {
        localStorage.setItem(BIG_KEY, name);
    } catch (e) {}

    bigBar.hidden = false;
    document.getElementById("bigName").textContent = themeLabel(name);
    bigStar.dataset.name = name;
    styleStar(bigStar, favorites.has(name));
    bigEdit.href = `editor.html#${encodeURIComponent(name)}`;
    bigReplay.hidden = true; // until the preview says it's a popup theme
    document.querySelectorAll(".card").forEach(markCard);

    unloadView(bigView);
    bigView.dataset.theme = name;
    loadView(bigView);
    setScale(1);
    fitBig(); // a longer name can take another line
}

// The card of the theme that's in the big preview gets a bright edge
function markCard(card) {
    card.classList.toggle("on", card.dataset.name === shownTheme);
}

// 1x, 1.5x or 2x: changes the address, and the size OBS needs
function setScale(scale) {
    scaleButtons.forEach(b => b.classList.toggle("on", Number(b.dataset.scale) === scale));
    bigUrl.value = bigOpen.href = themeUrl(shownTheme, scale);
    bigView.dataset.urlScale = scale;
    layout(bigView);
}

bigView.addEventListener("preview-ready", e => {
    const win = e.detail.contentWindow;
    const root = win.document.documentElement;
    bigReplay.hidden = win.getComputedStyle(root).getPropertyValue("--popup").trim() !== "1";
    bigReplay.onclick = () => win.replayPopup?.();
});

scaleButtons.forEach(b => b.addEventListener("click", () => setScale(Number(b.dataset.scale))));
bigStar.addEventListener("click", () => toggleFavorite(shownTheme));
bigUrl.addEventListener("focus", () => bigUrl.select());
bigCopy.addEventListener("click", () => copy(bigUrl.value, bigCopy));

// ====================================================
// Getting Smaller
// ====================================================

let fullH = 0; // its height with the page at the top
let smallBelow = 0; // under this height, the name and buttons go next to the preview

// Every pixel scrolled takes a pixel off its height. The space under it grows by the same pixel,
// so the themes scroll as usual, and don't jump
function shrinkBig() {
    const height = Math.max(SMALL_H, fullH - Math.max(0, document.body.scrollTop));
    big.classList.toggle("small", height < smallBelow);
    big.style.height = `${height}px`;
    bigBar.style.marginBottom = `${fullH - height}px`;
    layout(bigView);
}

// Measures its full height again: the window or the sidebar changed, or another theme's name
function fitBig() {
    big.classList.remove("small");
    big.style.height = "";
    bigBar.style.marginBottom = ""; // both, or the page is longer for a moment, and scrolls
    fullH = big.offsetHeight;
    smallBelow = bigInfo.offsetHeight + SMALL_H;
    shrinkBig();
}

document.body.addEventListener("scroll", shrinkBig);
new ResizeObserver(fitBig).observe(document.body);

// a click on the small one goes back to the top, where it's big
bigView.addEventListener("click", () => document.body.scrollTo({ top: 0, behavior: "smooth" }));

// ====================================================
// Which Theme
// ====================================================

// The installed theme with this name: the exact spelling first, then any capitalization
function findThemeName(name) {
    const all = allThemeNames();
    const lower = name.toLowerCase();
    return all.find(n => n === name) || all.find(n => n.toLowerCase() === lower);
}

// Shows the theme named in the address (gallery.html#name), and takes the name out of the address again
function openFromHash() {
    const name = findThemeName(location.hash.slice(1));
    if (!name) return;
    history.replaceState(null, "", location.pathname + location.search);
    showBig(name);
}
window.addEventListener("hashchange", openFromHash);

// When the page opens: the theme in the address, or else the last one picked
function openFirst() {
    openFromHash();
    if (shownTheme) return;
    let last = "";
    try {
        last = localStorage.getItem(BIG_KEY) || "";
    } catch (e) {}
    const name = findThemeName(last) || findThemeName("default") || allThemeNames()[0];
    if (name) showBig(name);
}
