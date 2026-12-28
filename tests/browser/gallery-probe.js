// Runs at the end of gallery.html: waits for the tag scan, then records what the gallery shows
(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const text = sel => [...document.querySelectorAll(sel)].map(e => e.textContent.trim().replace(/\s+/g, " "));
    const cards = sel => [...document.querySelectorAll(sel)].map(c => c.dataset.name).join(",");
    const errors = [];
    window.addEventListener("error", e => errors.push(e.message));

    // gallery.html#name: only record which theme opened
    if (location.hash) {
        // wait (up to 10 s) for the enlarged view, rather than a fixed time
        for (let i = 0; i < 200 && !document.querySelector("dialog.big h2"); i++) await sleep(50);
        await fetch("/__result", {
            method: "POST",
            body: JSON.stringify({ opened: document.querySelector("dialog.big h2")?.textContent || "(nothing)" }),
        });
        return;
    }

    for (let i = 0; i < 600 && !document.querySelector("#tagFilters .side-item"); i++) await sleep(100);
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
    const afterTitle = customTitle?.nextElementSibling;
    r.emptyCustom = afterTitle?.classList.contains("empty") ? afterTitle.textContent : "(no message)";

    const card = document.querySelector("#sections .card");
    r.customize = card.querySelector(".customize")?.getAttribute("href") === "editor.html#" + card.dataset.name;
    const link = document.getElementById("settingsLink");
    r.settingsLink = link && link.offsetWidth ? link.getAttribute("href") : "(none)";

    // the page scrolls under the top bar, and its buttons stay right below it
    document.body.scrollTop = 600;
    await sleep(100);
    const edge = (sel, side) => Math.round(document.querySelector(sel)?.getBoundingClientRect()[side]);
    r.topBar = `bar ${edge(".top-bar", "top")} to ${edge(".top-bar", "bottom")}, buttons from ${edge(".toolbar", "top")}, sidebar from ${edge(".sidebar", "top")}`;
    r.windowButtons = document.querySelectorAll(".window-buttons").length;
    document.body.scrollTop = 0;
    r.previewBg = `${document.body.dataset.bg} / ${document.querySelector(".sw.on")?.dataset.bg}`;

    // nothing playing: a preview shows the sample song, and a real one takes over (0.6.3 left the previews empty)
    const preview = () => document.querySelector("#sections .view iframe")?.contentWindow;
    for (let i = 0; i < 200 && !preview()?.overlayReady; i++) await sleep(50);
    const songShown = data => {
        preview().applyNowPlaying(data);
        const d = preview().document;
        const cover = d.getElementById("overlay").style.getPropertyValue("--cover");
        return `${d.querySelector("#title span").textContent || "(empty)"}, ${cover ? "a cover" : "no cover"}`;
    };
    const nothing = { title: null, artist: null, album: null, artwork: null, playing: false };
    const song = { ...nothing, title: "Real Song", position: 5, duration: 100, playing: true };
    r.sampleSong = [nothing, song, nothing].map(songShown).join(" / ");

    const search = async q => {
        const s = document.getElementById("search");
        s.value = q;
        s.dispatchEvent(new Event("input"));
        await sleep(500);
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
            await sleep(300);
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

    // Copy URL clicked twice quickly must go back to "Copy URL" (0.3.1 stayed on "Copied!")
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
    const copyButton = document.querySelector("#sections .copy");
    copyButton.click();
    await sleep(600);
    copyButton.click();
    // the second click starts a fresh 1.2 s, so "Copied!" must still show 0.9 s later
    // (0.3.2 kept the first click's timer by mistake and switched back 0.6 s early)
    await sleep(900);
    r.copyLabelSoonAfterSecondClick = copyButton.textContent;
    await sleep(1600);
    r.copyLabelAfterTwoClicks = copyButton.textContent;

    // Another device over plain http has no clipboard API: the copy has to happen inside the enlarged view,
    // because the page behind it can't take focus, and a copy that fails mustn't say "Copied!"
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    let focused = "(no copy attempted)";
    document.execCommand = () => {
        const e = document.activeElement;
        focused = (e ? e.tagName : "nothing") + (e && e.closest("dialog") ? " in the view" : " behind the view");
        return false; // as if the browser refused
    };
    document.querySelector("#sections .view").click();
    await sleep(500);
    const bigCopy = document.querySelector("dialog.big .copy");
    bigCopy.click();
    await sleep(100);
    r.copyFocusWithoutClipboard = focused;
    r.copyLabelWhenItFails = bigCopy.textContent;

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
    await fetch("/__result", { method: "POST", body: JSON.stringify(r) });
})();
