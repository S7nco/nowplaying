// Runs before settings.js: records what the page shows and what it saves
window.__puts = [];
window.__asked = []; // every address the page asks for, to see what runs while the tab is hidden
const realFetch = window.fetch;
window.fetch = (url, options = {}) => {
    if (options.method === "PUT") __puts.push(String(url) + " " + options.body);
    __asked.push(new URL(String(url), location.href).pathname);
    return realFetch(url, options);
};
// A stand-in for the levels connection: opens straight away, and closes a moment after close(),
// like a real one, so a socket closed late can be noticed
window.__sockets = [];
window.WebSocket = class {
    constructor() {
        this.state = "connecting";
        __sockets.push(this);
        setTimeout(() => {
            if (this.state === "connecting") {
                this.state = "open";
                this.onopen && this.onopen();
            }
        }, 0);
    }
    close() {
        if (this.state === "closed" || this.state === "closing") return;
        this.state = "closing";
        setTimeout(() => {
            this.state = "closed";
            this.onclose && this.onclose();
        }, 50);
    }
};
const openSockets = () => __sockets.filter(s => s.state === "open" || s.state === "connecting").length;
// The tab's visibility, which the probe switches
let fakeHidden = false;
Object.defineProperty(document, "hidden", { configurable: true, get: () => fakeHidden });
Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => (fakeHidden ? "hidden" : "visible"),
});
const setHidden = hidden => {
    fakeHidden = hidden;
    document.dispatchEvent(new Event("visibilitychange"));
};
const probeErrors = [];
window.addEventListener("error", e => probeErrors.push(e.message));

(async () => {
    // wait until the page shows what it loaded: the port, or the notice when it's refused
    const text = id => document.getElementById(id)?.textContent.trim();
    const loaded = () => document.getElementById("port")?.value || text("notice");
    await until("the port or the notice", loaded);
    // Opened from another device: the server refuses the settings, so only record what's shown
    if (location.search.includes("refused")) {
        await sendResult({
            notice: document.getElementById("notice").textContent,
            panelsShown: [...document.querySelectorAll(".panel")].filter(p => !p.hidden).length,
            errors: probeErrors.join("; "),
        });
        return;
    }

    // Hidden tab: nothing is asked for and the levels connection is closed,
    // then everything comes back when the tab is shown again
    if (location.search.includes("hidden")) {
        const count = (list, path) => list.filter(p => p === path).length;
        const r = {};
        setHidden(true);
        __asked.length = 0;
        const madeBefore = __sockets.length;
        await sleep(5500); // longer than every timer on the page
        r.whileHidden = `asked: ${__asked.join(",") || "nothing"} / open sockets: ${openSockets()} / new sockets: ${__sockets.length - madeBefore}`;

        __asked.length = 0;
        setHidden(false); // it asks right away. After a wait, its timers would have asked too
        r.shownAgain = `open sockets: ${openSockets()} / settings: ${count(__asked, "/settings") > 0} / detected: ${count(__asked, "/players/detected") > 0}`;

        // hidden and shown again before the old connection has finished closing
        await until("the levels connection", () => __sockets.at(-1).state === "open");
        setHidden(true);
        setHidden(false);
        __asked.length = 0; // what the switch itself asks for is fine; only what follows counts
        await sleep(2500); // past the 2-second reconnect
        r.quickSwitch = `open sockets: ${openSockets()} / levels asked: ${count(__asked, "/spectrum")}`;
        r.errors = probeErrors.join("; ");
        await sendResult(r);
        return;
    }

    // the detected players come from a request of their own
    await until("the detected players", () => text("detected"));

    const val = id => document.getElementById(id)?.value;
    const r = {
        sliders: ["eq_floor_db", "eq_ceil_db", "eq_tilt_db"]
            .map(id => val(id) + " " + document.getElementById(id).nextElementSibling.textContent)
            .join(" | "),
        range: ["eq_min_hz", "eq_max_hz"]
            .map(id => document.getElementById(id)?.nextElementSibling.textContent)
            .join(" to "),
        players: [...document.querySelectorAll(".player")]
            .map(p => [...p.querySelectorAll("input")].map(i => i.value).join("="))
            .join(", "),
        bind: [...document.querySelectorAll("input[name=bind]")]
            .map(i => (i.checked ? "[x]" : "[ ]") + (i.value || "custom"))
            .join(" "),
        port: val("port"),
        hosts: [...document.querySelectorAll(".host input")].map(i => i.value).join(","),
        restartBox: !document.getElementById("restart-box").hidden,
        startup: document.getElementById("startup").checked,
        notice: document.getElementById("notice").hidden ? "" : document.getElementById("notice").textContent,
        detected: document.getElementById("detected").textContent.trim(),
        pageBg: document.body.dataset.bg || "(none)",
        sharedEl: typeof el,
    };

    // Move two sliders quickly: both must be saved (0.3.0 saved only the last one)
    const move = (id, v) => {
        const i = document.getElementById(id);
        i.value = v;
        i.dispatchEvent(new Event("input"));
    };
    move("eq_ceil_db", -20);
    await sleep(50);
    move("eq_floor_db", -90);

    // wait for each state rather than a fixed time, so a slow machine doesn't fail it
    const status = () => document.getElementById("eq-status").textContent;
    await until("the sliders to save", () => status() === "Saved");
    r.twoSlidersSaved = __puts.splice(0).join(" ; ");
    r.statusAfterSave = status();

    // "Saved" goes 2 s after it shows: give it up to 4 s
    await until("Saved to go away", () => !status(), 4);
    r.statusLater = status();

    // the equalizer's range is saved like the other sliders (0.6.2 had no sliders for it)
    if (val("eq_min_hz")) {
        move("eq_min_hz", 40);
        await until("the range to save", () => status() === "Saved");
        r.rangeSaved = __puts.splice(0).join(" ; ");
    }

    // the auto save switch
    const autosave = document.getElementById("autosave");
    if (autosave) {
        const before = autosave.checked ? "on" : "off";
        autosave.click();
        r.autosave = `${before} / ${__puts.splice(0).join(" ; ")}`;
        await until("the auto save switch to save", () => text("autosave-status") === "Saved");
    }

    // the switch that hides the window on stream
    const hide = document.getElementById("hide-from-stream");
    if (hide) {
        const before = hide.checked ? "on" : "off";
        hide.click();
        r.hide = `${before} / ${__puts.splice(0).join(" ; ")}`;
        await until("the hide from stream switch to save", () => text("hide-from-stream-status") === "Saved");
    }

    // clicks the eye beside an address twice: what it shows before, between and after
    const coveredByEye = input => {
        const look = () => (getComputedStyle(input).webkitTextSecurity === "none" ? "shown" : "dots");
        const seen = [look()];
        for (let i = 0; i < 2; i++) {
            input.nextElementSibling.click();
            seen.push(look());
        }
        return seen.join(" ");
    };

    // private addresses and names: covered, shown while clicked, covered again
    const address = document.querySelector("#network-url .covered input");
    if (address) {
        const cover = node => getComputedStyle(node).webkitTextSecurity;
        const clicked = node => {
            const seen = [cover(node)];
            node.focus();
            seen.push(cover(node));
            node.blur();
            seen.push(cover(node));
            return seen.join(" ");
        };
        const empty = addHostRow();
        r.eye = coveredByEye(address);
        r.secrets = `address: ${clicked(address)} / name: ${clicked(document.querySelector(".host input"))} / new name: ${cover(empty.querySelector("input"))}`;
        empty.remove();
    }

    // the page's scroll bar: slim, and only seen for a moment after scrolling
    if (typeof showScrollBar === "function") {
        const bar = () => {
            const { scrollbarWidth, scrollbarColor } = getComputedStyle(document.body);
            return scrollbarWidth + (/^rgba\(0, 0, 0, 0\)/.test(scrollbarColor) ? " hidden" : " seen");
        };
        const seen = [bar()];
        document.body.dispatchEvent(new Event("scroll"));
        seen.push(bar());
        await until("the scroll bar to hide", () => bar() === seen[0]);
        seen.push(bar());
        r.scrollBar = seen.join(", ");
    }

    // the 8 and the 64 bars each show their own levels (0.6.2 showed only the 8)
    const levelsNow = {
        type: "spectrum",
        levels: new Array(8).fill(0.25),
        wide: Array.from({ length: 64 }, (_, i) => i / 63),
    };
    __sockets.at(-1).onmessage({ data: JSON.stringify(levelsNow) });
    r.bars = ["bars", "many-bars"]
        .map(id => [...document.querySelectorAll(`#${id} span`)].map(b => b.style.height))
        .map(heights => `${heights.length}: ${heights[0]} to ${heights.at(-1)}`)
        .join(" / ");

    // the page look starts on Auto; picking Black turns the page black and keeps it for the other pages
    const looks = () =>
        [...document.querySelectorAll("input[name=look]")].map(i => (i.checked ? "[x]" : "[ ]") + i.value).join(" ");
    r.lookStart = looks();
    document.querySelector("input[name=look][value=black]")?.click();
    let stored = null;
    try {
        stored = localStorage.getItem("nowplaying-look");
    } catch (e) {}
    r.lookPicked = `${looks()} / ${document.documentElement.dataset.look} / saved: ${stored} / ${getComputedStyle(document.body).backgroundColor}`;

    r.errors = probeErrors.join("; ");
    await sendResult(r);
})();
