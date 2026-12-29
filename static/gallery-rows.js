// Theme gallery: the lists of themes. On the first page each one is a row that scrolls sideways,
// and "See all" opens it as a grid. Loaded before gallery.js

// The first page: all themes, with no search and no filters
function isHome() {
    return filter === "all" && searchQuery() === "" && activeTags.size === 0;
}

// A title and its cards, as a row or a grid
function makeList(name, title, cards) {
    const head = el("div", { className: "head" }, el("h2", {}, title));
    const grid = el("div", { className: "grid" }, ...cards);
    if (isHome()) {
        grid.classList.add("shelf");
        head.append(...shelfButtons(name, grid));
    }
    return [head, grid];
}

// "See all" and the arrows. They're only there when the row has more themes than fit
function shelfButtons(name, shelf) {
    const all = el("button", { className: "see-all", onclick: () => pickList(name) }, "See all");
    const back = el("button", { className: "arrow", title: "Back", onclick: () => slide(shelf, -1) }, "‹");
    const next = el("button", { className: "arrow", title: "More", onclick: () => slide(shelf, 1) }, "›");

    shelf.showButtons = () => {
        const more = shelf.scrollWidth - shelf.clientWidth; // how far it can scroll
        all.hidden = back.hidden = next.hidden = more < 1;
        back.disabled = shelf.scrollLeft < 1;
        next.disabled = shelf.scrollLeft > more - 1;
    };
    shelf.addEventListener("scroll", shelf.showButtons);
    new ResizeObserver(shelf.showButtons).observe(shelf);
    return [all, back, next];
}

// Moves a row by almost its own width, so the last card you saw is still there. direction: 1 is right, -1 is left
function slide(shelf, direction) {
    shelf.scrollBy({ left: shelf.clientWidth * 0.8 * direction, behavior: "smooth" });
}
