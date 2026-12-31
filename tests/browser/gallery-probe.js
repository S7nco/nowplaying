// Runs at the end of gallery.html: waits for the tag scan, then records what the gallery shows
(async () => {
    const text = sel => [...document.querySelectorAll(sel)].map(e => e.textContent.trim().replace(/\s+/g, " "));
    const cards = sel => [...document.querySelectorAll(sel)].map(c => c.dataset.name).join(",");
    const errors = [];
    window.addEventListener("error", e => errors.push(e.message));

    // gallery.html#name: only record which theme opened
    if (location.hash) {
        // up to 0.6.8 the big preview was a dialog
        const opened = () => document.querySelector("dialog.big h2, #bigName")?.textContent;
        await until("the big preview", opened);
        await sendResult({ opened: opened() || "(nothing)" });
        return;
    }

    await until("the tag filters", () => document.querySelector("#tagFilters .side-item"), 60);
    const r = {
        folderChips: text("#lists button, .filters button").join(" | "),
        tagChips: text("#tagFilters button").join(" | "),
        count: document.getElementById("count").textContent,
        favorites: cards("#favorites .card"),
        sections: text("#sections h2").join(" | "),
        cardOrder: cards("#sections .card"),
    };

    // The test copy has no custom themes, like a fresh install: that section must say how to make one
    // (0.4.2 said "No results found.", though nothing was searched)
    const customTitle = [...document.querySelectorAll("#sections h2")].find(h => h.textContent.startsWith("Custom"));
    const afterTitle = (customTitle?.closest(".head") ?? customTitle)?.nextElementSibling;
    r.emptyCustom = afterTitle?.classList.contains("empty") ? afterTitle.textContent : "(no message)";

    const card = document.querySelector("#sections .card");
    // what's on a card. Open and Customize are only in the big preview (since 0.7.2)
    r.cardButtons = [...card.querySelectorAll("button, a")].map(b => b.title).join(", ");
    const bigTheme = document.querySelector(".card.on")?.dataset.name;
    r.customize = document.getElementById("bigEdit")?.getAttribute("href") === "editor.html#" + bigTheme;
    const link = document.getElementById("settingsLink");
    r.settingsLink = link && link.offsetWidth ? link.getAttribute("href") : "(none)";

    // the page scrolls under the top bar, and the big preview stays right below it
    document.body.scrollTop = 600;
    await nextFrame();
    const edge = (sel, side) => Math.round(document.querySelector(sel)?.getBoundingClientRect()[side]);
    r.topBar = `bar ${edge(".top-bar", "top")} to ${edge(".top-bar", "bottom")}, preview from ${edge(".toolbar, .big-bar", "top")}, sidebar from ${edge(".sidebar", "top")}`;
    r.windowButtons = document.querySelectorAll(".window-buttons").length;
    document.body.scrollTop = 0;
    r.previewBg = `${document.body.dataset.bg} / ${document.querySelector(".sw.on")?.dataset.bg}`;

    // nothing playing: a preview shows the sample song, and a real one takes over (0.6.3 left the previews empty)
    const preview = () => document.querySelector("#sections .view iframe")?.contentWindow;
    await until("the first preview", () => preview()?.overlayReady);
    const songShown = data => {
        preview().applyNowPlaying(data);
        const d = preview().document;
        const cover = d.getElementById("overlay").style.getPropertyValue("--cover");
        return `${d.querySelector("#title span").textContent || "(empty)"}, ${cover ? "a cover" : "no cover"}`;
    };
    const nothing = { title: null, artist: null, album: null, artwork: null, playing: false };
    const song = { ...nothing, title: "Real Song", position: 5, duration: 100, playing: true };
    r.sampleSong = [nothing, song, nothing].map(songShown).join(" / ");

    // every preview near the screen has loaded, and its card has its tags
    const previewsLoaded = async () => {
        await nextFrame(); // the page first has to see which ones are near
        const frames = () => [...document.querySelectorAll(".view iframe")];
        await until("the previews", () => !loadQueue.length && frames().every(f => f.style.transform));
    };

    const search = async q => {
        const s = document.getElementById("search");
        const before = document.querySelector("#sections > *");
        s.value = q;
        s.dispatchEvent(new Event("input"));
        await until(`the search for "${q}"`, () => !before.isConnected); // it makes the whole list again
        return document.querySelectorAll("#sections .card").length;
    };
    r.searchNeon = await search("neon");

    // The card says "Radio Tuner", so that must find it (0.3.1 only matched the file name radio-tuner)
    r.searchShownName = await search("radio tuner");
    r.searchFileName = await search("radio-tuner");

    // Nothing matches: the page must say so (0.3.1 showed a blank page)
    await search("zzzz");
    r.noResultsMessage = document.querySelector("#sections .empty")?.textContent || "(blank page)";
    await search("");

    // releases up to 0.6.8 have no sidebar
    if (document.querySelector(".sidebar")) {
        // the sidebar: each line shows as many themes as its number says, and its filters can be cleared
        const line = name => [...document.querySelectorAll(".side-item")].find(i => i.title === name);
        const cardsShown = () => document.querySelectorAll("#sections .card").length;
        const right = [];
        for (const name of ["Styles", "cover", "Clear", "All themes"]) {
            const said = line(name).querySelector(".n").textContent;
            line(name).click();
            right.push(
                `${name}: ${name === "cover" ? "fewer" : said === "" || cardsShown() === Number(said) ? "right" : cardsShown()}`,
            );
            if (name === "cover" && cardsShown() >= Number(line("Styles").querySelector(".n").textContent))
                right.push("not fewer");
        }
        r.sideLists = right.join(", ") + ` / on: ${text(".side-item.on .text").join()}`;

        // only icons: the names hide, the cards get the room, the search button brings the search back, and it's remembered
        const side = () => {
            const wide = document.querySelector(".sidebar").offsetWidth;
            const names = line("Styles").querySelector(".text").offsetWidth ? "names" : "icons";
            return `${wide} ${names} page from ${document.body.getBoundingClientRect().left} saved ${localStorage.getItem("nowplaying-gallery-side")}`;
        };
        const sides = [side()];
        await previewsLoaded();
        document.getElementById("sideToggle").click();
        sides.push(side());
        r.sideTitles = [...document.querySelectorAll(".sidebar button")].every(b => b.title);
        const fits = [...document.querySelectorAll("#sections .view iframe")].filter(f => f.style.transform);
        r.sideCards = fits.every(f => {
            const [card, overlay] = [f.parentElement, f.contentDocument.getElementById("overlay")];
            const scale = Number(f.style.transform.match(/scale\(([\d.]+)\)/)[1]);
            return overlay.getBoundingClientRect().width * scale <= card.clientWidth - 23;
        });
        document.getElementById("sideSearch").click();
        sides.push(side() + ` in ${document.activeElement.id}`);
        r.side = sides.join(" / ");
    }

    // the copy icon clicked twice quickly must go back to the icon, which has no text (0.3.1 stayed on "Copied!")
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
    const copyButton = document.querySelector("#sections .copy");
    copyButton.click();
    await sleep(600);
    copyButton.click();
    // the second click starts a fresh 1.2 s, so "Copied!" must still show 0.9 s later
    // (0.3.2 kept the first click's timer by mistake and switched back 0.6 s early)
    await sleep(900);
    r.copyLabelSoonAfterSecondClick = copyButton.textContent;
    await until("the copy icon", () => copyButton.textContent !== "Copied!");
    r.copyLabelAfterTwoClicks = copyButton.textContent || "the icon";

    // the big preview shrinks as the page scrolls, pixel for pixel, and the themes below it never jump
    if (document.getElementById("bigBar")) {
        const shape = [];
        const fromTop = () => document.getElementById("count").getBoundingClientRect().top + document.body.scrollTop;
        const start = [edge("#big", "height"), fromTop()];
        for (const y of [0, 100, 1000, 100, 0]) {
            document.body.scrollTop = y;
            await nextFrame();
            const lost = start[0] - edge("#big", "height");
            const size = lost === y ? "same" : edge("#big", "height");
            const jump = Math.round(fromTop() - start[1]);
            shape.push(
                `${y}: ${size}${big.classList.contains("small") ? " small" : ""}${jump ? ` jumped ${jump}` : ""}`,
            );
        }
        r.bigShrinks = shape.join(", ");

        // the address is dots until its eye is clicked, and again after a second click
        const seen = () =>
            (getComputedStyle(bigUrl).webkitTextSecurity === "none" ? "shown" : "dots") +
            (bigUrl.selectionStart < bigUrl.selectionEnd ? " and selected" : "");
        const covered = [seen()];
        for (let i = 0; i < 2; i++) {
            document.querySelector(".big .covered button")?.click();
            covered.push(seen());
        }
        r.bigAddress = covered.join(", ");

        // a click on a card shows that theme and stays where you are; a click on the small preview goes to the top
        const card = [...document.querySelectorAll("#sections .card")].find(c => c.dataset.name === "popup");
        const replay = () => (bigReplay.offsetWidth ? "replay" : "no replay");
        const first = `${shownTheme}: ${replay()}`;
        card.scrollIntoView({ block: "end" });
        await previewsLoaded(); // the cards above it grow when their tags appear
        const cardTop = () => Math.round(card.getBoundingClientRect().top);
        const before = cardTop();
        card.querySelector(".view").click();
        await previewsLoaded();
        const picked = [
            first,
            document.getElementById("bigName").textContent,
            new URL(bigUrl.value).search,
            card.classList.contains("on") ? "marked" : "not marked",
            cardTop() === before ? "stayed" : `moved from ${before} to ${cardTop()}`,
            localStorage.getItem("nowplaying-gallery-theme"),
        ];
        document.querySelector('[data-scale="2"]').click();
        const twice = document.querySelector("#big .size").textContent;
        document.querySelector('[data-scale="1"]').click();
        const once = document.querySelector("#big .size").textContent;
        const [w1, h1, w2, h2] = `${once}×${twice}`.split("×").map(Number);
        picked.push(Math.abs(w2 - w1 * 2) <= 1 && Math.abs(h2 - h1 * 2) <= 1 ? "2x is double" : `${once} to ${twice}`);
        bigView.click();
        await until("the page to go to the top", () => document.body.scrollTop === 0);
        await until("the Replay button", () => replay() === "replay"); // hidden until it's big again
        picked.push(`back to ${document.body.scrollTop}: ${replay()}`);
        r.bigPicked = picked.join(", ");
    }

    // the first page has a row for each list. The arrows move it, "See all" opens it as a grid, and a search shows grids
    if (document.querySelector(".shelf")) {
        const kinds = () =>
            [...document.querySelectorAll(".head")].map(head => {
                const title = head.querySelector("h2").textContent.replace(/^\W+/, "");
                return title + (head.nextElementSibling.matches(".shelf") ? " row" : "");
            });
        const rows = [kinds().join(", ")];
        const shelf = [...document.querySelectorAll("#sections .shelf")].find(s => s.children.length > 10);
        const [all, back, next] = shelf.previousElementSibling.querySelectorAll("button");
        const ends = () => `${back.disabled ? "start" : ""}${next.disabled ? "end" : ""}` || "middle";
        rows.push(ends());
        next.click();
        const moved = () => shelf.scrollLeft >= shelf.clientWidth * 0.6 && ends() !== "start";
        await until("the row to scroll", moved);
        rows.push(ends());
        shelf.scrollLeft = 99999;
        await until("the end of the row", () => next.disabled);
        rows.push(ends());
        const last = shelf.lastElementChild;
        await until("the last preview in the row", () => last.querySelector("iframe"));
        rows.push(last.querySelector("iframe") ? "last one loads" : "last one never loads");
        rows.push(document.querySelector("#favorites .see-all").offsetWidth ? "favorites: buttons" : "favorites fit");
        document.body.scrollTop = 900;
        await nextFrame();
        all.click();
        await nextFrame();
        const place = edge("#sections .head", "top") >= edge(".big-bar", "bottom") ? "below" : "behind";
        rows.push(`see all: ${kinds().join()} / ${text(".side-item.on .text").join()}, ${place} the preview`);
        await search("neon");
        document.querySelector('.side-item[title="All themes"]').click();
        rows.push(document.querySelector(".shelf") ? "search: rows" : "search: grids");
        await search("");
        document.body.scrollTop = 0;
        r.rows = rows.join(" | ");
        await previewsLoaded();
        const tags = text("#sections .kinds").flatMap(kinds => kinds.split(" · ").filter(Boolean));
        const sizes = [...document.querySelectorAll("#sections .size")].filter(s => s.textContent); // loaded ones
        const right = e => Math.round(e.getBoundingClientRect().right);
        r.cardSize = sizes.length > 0 && sizes.every(s => /^\d+×\d+$/.test(s.textContent)) ? "sizes" : "no sizes";
        r.cardSize += ` ${sizes.every(s => right(s) === right(s.closest(".card")) - 13) ? "on the right" : "not on the right"}`;
        r.cardTags = `${tags.length > 0 ? "some" : "no"} tags, ${tags.filter(t => t === "cover" || t === "progress bar").length} of those`;
    }

    // Another device over plain http has no clipboard API: the older way to copy needs the focus,
    // and a copy that fails mustn't say "Copied!"
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    let focused = "(no copy attempted)";
    document.execCommand = () => {
        const e = document.activeElement;
        focused = e ? e.tagName : "nothing";
        return false; // as if the browser refused
    };
    document.querySelector("#sections .view").click();
    const copyBig = document.querySelector(".big .copy");
    copyBig.click();
    r.copyFocusWithoutClipboard = focused;
    r.copyLabelWhenItFails = copyBig.textContent;

    // theme names on the cards, and the button that says what it does (up to 0.6.7 it said Playing or Paused)
    r.names = ["vinyl-eq-bars", "cp2077-radio", "time-above", "equalizer_cpu"].map(themeLabel).join(", ");
    const toggle = document.getElementById("playToggle");
    const said = [toggle.textContent];
    for (let i = 0; i < 2; i++) {
        toggle.click();
        said.push(toggle.textContent);
    }
    r.playToggle = said.join(" / ");

    r.errors = errors.join("; ");
    await sendResult(r);
})();
