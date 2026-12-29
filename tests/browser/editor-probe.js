// Runs on editor.html: uses the controls the way a person would, then records what the preview shows
(async () => {
    const errors = [],
        blocked = [];
    window.addEventListener("error", e => errors.push(e.message));

    // a check that breaks reports where, or the run would wait for this page until its time is up
    let mayBreak = false; // true around a theme an earlier version couldn't open: its error is only noted
    window.addEventListener("unhandledrejection", e => {
        if (mayBreak) errors.push(e.reason?.message ?? String(e.reason));
        else fetch("/__result", { method: "POST", body: "STOPPED: " + (e.reason?.stack ?? e.reason) });
    });

    // the editor runs under the app's security rules here, so anything they'd block shows up
    document.addEventListener("securitypolicyviolation", e => blocked.push(e.violatedDirective));

    const ids = () => [...document.querySelectorAll(".control")].map(c => c.dataset.id);

    // a part switched on or off finds the settings again, just after the change ("builtState" in editor.js)
    const rebuilt = () => until("the settings to be found again", () => controlState() === builtState);
    const frame = () => document.querySelector("#stage iframe");
    const css = (selector, property) =>
        frame().contentWindow.getComputedStyle(frame().contentDocument.querySelector(selector))[property];
    const box = (id, selector) => document.querySelector(`.control[data-id="${id}"] ${selector}`);
    const enter = (input, value) => {
        input.value = value;
        input.dispatchEvent(new Event("input"));
        input.dispatchEvent(new Event("change"));
    };
    const title = () => css("#title", "color") + " " + css("#title", "fontSize");
    const key = k => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, ctrlKey: true, bubbles: true }));
    const undo = document.getElementById("undo");

    await until("the first theme", () => shown, 60);
    const r = { controls: ids().join(" ") };
    r.sample = frame().contentDocument.querySelector("#title span").textContent;
    const start = title();

    // a whole drag is one step
    const slider = box("titleSize", "input[type=range]");
    for (const v of [20, 30, 40]) {
        slider.value = v;
        slider.dispatchEvent(new Event("input"));
    }
    slider.dispatchEvent(new Event("change"));
    r.dragged = css("#title", "fontSize");
    key("z");
    r.oneUndoTakesTheDragBack = title() === start && undo.disabled;
    key("y");
    r.redone = css("#title", "fontSize");

    enter(box("titleSize", "input[type=number]"), 90);
    r.typedBeyondSlider = css("#title", "fontSize");
    enter(box("titleSize", "input[type=number]"), 5000);
    r.typedTooBig = css("#title", "fontSize");
    enter(box("titleColor", "input.hex") ?? box("title", "input.hex"), "ffb86b");
    r.hexWithoutHash = css("#title", "color");
    enter(box("titleColor", "input.hex") ?? box("title", "input.hex"), "banana");
    r.notAColorKeeps = css("#title", "color");
    enter(box("background", "input[type=color]"), "#123456");
    r.pickedOnTransparent = css("#overlay", "backgroundColor");

    const leaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    r.warnsBeforeCopy = leaving();
    let copied = "";
    Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
            writeText: async text => {
                copied = text;
            },
        },
    });
    document.getElementById("copyCss").click();
    await until("the copy", () => document.getElementById("statusUpdate").textContent.startsWith("Copied"));
    r.warnsAfterCopy = leaving();
    r.copiedTheme = copied.startsWith("/*") && copied.includes("--overlay-width");
    r.copiedChanges = copied.slice(copied.indexOf("/* ===== Theme editor")).replace(/\s+/g, " ").trim();

    document.getElementById("reset").click();
    r.resetAll = title() === start;
    // Compare has nothing to show without changes
    const greyCompare = document.getElementById("compare");
    r.compareOffWithoutChanges = greyCompare?.disabled;
    if (greyCompare) {
        // a disabled button still gets pointer events: pressing it must not look pressed
        greyCompare.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        r.compareOffWithoutChanges += greyCompare.classList.contains("on") ? " / pressed" : " / not pressed";
        greyCompare.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    }
    undo.click();
    r.resetAllCanBeUndone = css("#title", "fontSize");
    r.compareOnWithChanges = document.getElementById("compare")?.disabled === false;

    // Export downloads the whole theme with the changes, named so it can't take an included theme's place
    if (document.getElementById("export")) {
        let exported = null;
        const realCreate = URL.createObjectURL;
        const realClick = HTMLAnchorElement.prototype.click;
        URL.createObjectURL = blob => {
            exported = { blob };
            return realCreate(blob);
        };
        // catches the download instead of saving a file
        HTMLAnchorElement.prototype.click = function () {
            if (exported) exported.name = this.download;
        };
        r.warnsBeforeExport = leaving();
        document.getElementById("export").click();
        await until("the export", () => exported?.name);
        URL.createObjectURL = realCreate;
        HTMLAnchorElement.prototype.click = realClick;
        const text = exported ? await exported.blob.text() : "";
        r.exported = [
            exported?.name,
            exported?.blob.type,
            text.startsWith("/*") && text.includes("--overlay-width") ? "whole theme" : "not the whole theme",
            text.includes("--title-size: 200px") ? "with the changes" : "without the changes",
            document.getElementById("statusUpdate").textContent,
        ].join(" / ");
        r.warnsAfterExport = leaving();
    }

    // Compare: while held, the preview shows the theme without the changes. Every way of letting go brings them back
    const compareButton = document.getElementById("compare");
    if (compareButton) {
        const send = (type, init) => {
            const Kind = type.startsWith("pointer") ? PointerEvent : type.startsWith("key") ? KeyboardEvent : Event;
            compareButton.dispatchEvent(new Kind(type, { bubbles: true, ...init }));
        };
        const steps = [];
        for (const [down, up, init] of [
            ["pointerdown", "pointerup"],
            ["pointerdown", "pointerleave"],
            ["pointerdown", "pointercancel"],
            ["keydown", "keyup", { key: " " }],
            ["pointerdown", "blur"],
        ]) {
            send(down, init);
            const held = css("#title", "fontSize") + (compareButton.classList.contains("on") ? " pressed" : "");
            send(up, init);
            steps.push(`${up}: ${held} -> ${css("#title", "fontSize")}`);
        }
        // another key, like Tab, doesn't start it
        send("keydown", { key: "Tab" });
        steps.push("Tab: " + css("#title", "fontSize"));
        r.compare = steps.join(", ");
        r.compareKeepsUndo = !undo.disabled;
    }

    // the File, Edit and Preview menus: each opens under its button, also when the page is scrolled
    const long = document.body.appendChild(document.createElement("div"));
    long.style.height = "3000px";
    const menus = [...document.querySelectorAll(".editor-bar > .menu")];
    const isOpen = menu => menu.matches(":popover-open");
    const under = [];
    for (const y of [0, 60]) {
        document.body.scrollTop = y;
        await nextFrame(); // scrolling closes the menus, so let it finish first
        for (const menu of menus) {
            const button = document.querySelector(`[popovertarget="${menu.id}"]`);
            button.click();
            const [b, m] = [button.getBoundingClientRect(), menu.getBoundingClientRect()];
            const gap = m.top - b.bottom;
            const placed = isOpen(menu) && Math.abs(m.left - b.left) < 2 && gap >= 0 && gap < 12;
            under.push(`${menu.id} at ${Math.round(document.body.scrollTop)}: ${placed ? "under" : "not under"}`);
            button.click();
            if (isOpen(menu)) under.push(menu.id + " didn't close");
        }
    }

    // and they close when the page scrolls, instead of staying behind
    menus[0]?.showPopover();
    document.body.scrollTop = 0;
    await nextFrame();
    r.menuScrolled = menus[0] && !isOpen(menus[0]) ? "closed" : "open";
    long.remove();
    r.menusUnder = under.join(", ");
    if (menus.length) {
        // picking an item closes its menu, and leaves the preview background alone
        const bg = document.body.dataset.bg;
        const pick = (menu, item) => {
            document.querySelector(`[popovertarget="${menu}"]`).click();
            document.querySelector(item).click();
            return `${isOpen(document.getElementById(menu)) ? "open" : "closed"} / ${document.body.dataset.bg}`;
        };
        r.menuItem = pick("editMenu", "#copyCss") === `closed / ${bg}`;
        // a background dot keeps its menu open, so several can be tried
        r.menuDot = pick("previewMenu", '.sw[data-bg="white"]') + " / " + localStorage.getItem("nowplaying-gallery-bg");
        const settings = document.getElementById("settingsLink");
        r.settingsLink = settings && !settings.hidden ? settings.getAttribute("href") : "(none)";
        document.getElementById("previewMenu").hidePopover();

        // File > Open: the list opens beside its item and keeps File open. Picking a theme closes both
        enter(box("titleSize", "input[type=number]"), 61); // a change not saved yet, so picking a theme asks first
        const [file, open] = ["fileMenu", "openMenu"].map(id => document.getElementById(id));
        const item = document.querySelector("[popovertarget=openMenu]");
        const both = () => [file, open].map(menu => (isOpen(menu) ? "open" : "closed")).join(" ");
        document.querySelector("[popovertarget=fileMenu]").click();
        item.click();
        const [i, m] = [item.getBoundingClientRect(), open.getBoundingClientRect()];
        const beside = m.left >= i.right && m.left - i.right < 12 && Math.abs(m.top - i.top) < 2;
        const list = open.querySelector("select");
        r.openMenu = [both(), beside ? "beside" : "not beside", list.options.length > 30 ? "themes" : "no themes"].join(
            " / ",
        );
        r.themeName =
            document.getElementById("themeName").textContent + " / " + document.getElementById("themeKind").textContent;
        list.value = "neon";
        list.selectedOptions[0]?.click();
        r.openPicked = [both(), document.getElementById("ask").open ? "asks" : "does not ask"].join(" / ");
        document.getElementById("askCancel").click();
    }

    // the artist and album have a size each, starting from the theme's own
    // opens a theme, and waits until its preview takes the last one's place ("shown" in editor.js)
    const opened = async name => {
        const last = shown;
        openTheme(name);
        // up to a minute, since GitHub's computers can be slow
        await until(`${name} to open`, () => shown !== last, 60);
        if (shown === last) throw new Error(`${name} didn't open within a minute`);
    };
    const sizes = () =>
        ["artistSize", "albumSize"].map(id => box(id, "input[type=number]")?.value ?? "none").join(" / ");
    await opened("sunset");
    r.sizesStart = sizes();
    const artist = box("artistSize", "input[type=number]");
    if (artist) enter(artist, 30);
    r.sizesApart = `${sizes()} / ${css("#artist", "fontSize")} ${css("#album", "fontSize")}`;
    // and only the artist's size goes into Copy CSS and Save, or saving would change the album too
    r.sizesSaved = changeBlock()
        .match(/--[\w-]+: [^;]+/g)
        ?.join(", ");
    await opened("editorial");
    r.sizesFixed = sizes();
    await opened("radio-tuner");
    r.sizesNoAlbum = sizes();

    // the cover and bar sliders start from the theme's own, and change the preview
    const shape = () =>
        ["coverCorners", "barThickness", "barCorners"]
            .map(id => box(id, "input[type=number]")?.value ?? "none")
            .join(" / ");
    await opened("default");
    r.shapeStart = shape();
    for (const [id, value] of [
        ["coverCorners", 20],
        ["barThickness", 12],
        ["barCorners", 5],
    ]) {
        const input = box(id, "input[type=number]");
        if (input) enter(input, value);
    }
    r.shapeChanged = ["#artwork borderTopLeftRadius", "#progress height", "#progress borderTopLeftRadius"]
        .map(s => css(...s.split(" ")))
        .join(" ");
    await opened("Halloween");
    r.shapePill = shape();
    await opened("vinyl");
    r.shapeVinyl = shape();
    await opened("cp2077-radio-pop");
    r.shapeNoCoverOrBar = shape();

    // the overlay's size, the gap and the time size start from the theme's own, and change the preview
    const panel = () =>
        ["overlayWidth", "overlayHeight", "gap", "timeSize"]
            .map(id => box(id, "input[type=number]")?.value ?? "none")
            .join(" / ");
    await opened("default");
    r.panelStart = panel();
    for (const [id, value] of [
        ["overlayWidth", 700],
        ["overlayHeight", 200],
        ["gap", 30],
        ["timeSize", 25],
    ]) {
        const input = box(id, "input[type=number]");
        if (input) enter(input, value);
    }
    r.panelChanged = ["#overlay width", "#overlay height", "#overlay columnGap", "#time fontSize"]
        .map(s => css(...s.split(" ")))
        .join(" ");
    r.panelObsSize = document.getElementById("size").textContent;
    await opened("ticker");
    r.panelTicker = panel();
    await opened("neon");
    r.panelNoTime = panel();

    // the title, artist and album each have a letter spacing, starting from the theme's own
    const spacing = () =>
        ["titleLetterSpacing", "artistLetterSpacing", "albumLetterSpacing"]
            .map(id => box(id, "input[type=number]")?.value ?? "none")
            .join(" / ");
    await opened("default");
    r.spacingStart = spacing();
    for (const [id, value] of [
        ["titleLetterSpacing", 3],
        ["artistLetterSpacing", 5],
        ["albumLetterSpacing", -1],
    ]) {
        const input = box(id, "input[type=number]");
        if (input) enter(input, value);
    }
    // each one changes only its own line, in the preview and in what's saved
    r.spacingChanged = ["#title", "#artist", "#album"].map(s => css(s, "letterSpacing")).join(" ");
    r.spacingSaved = changeBlock()
        .match(/--[\w-]+-spacing: [^;]+/g)
        ?.join(", ");
    await opened("destiny-card");
    r.spacingTheme = spacing();

    // the time has its own weight, spacing, opacity and color, starting from the theme's own
    const timeIds = ["timeSize", "timeWeight", "timeLetterSpacing", "timeOpacity", "timeColor"];
    const timeRow = id => box(id, "input[type=number]") ?? box(id, "select") ?? box(id, "input.hex");
    const times = () => timeIds.map(id => timeRow(id)?.value ?? "none").join(" / ");
    const timeLook = () => ["fontWeight", "letterSpacing", "opacity", "color"].map(p => css("#time", p)).join(" ");
    await opened("ticker");
    r.timeTicker = `${times()} | ${timeLook()}`;
    await opened("neon");
    r.timeNone = times();
    await opened("time");
    r.timeStart = `${times()} | ${timeLook()}`;
    [25, "700", 2, 40, "#ffb86b"].forEach((value, i) => {
        if (timeRow(timeIds[i])) enter(timeRow(timeIds[i]), value);
    });
    r.timeChanged = timeLook();
    r.timeSaved = changeBlock()
        .match(/--time-[\w-]+: [^;]+/g)
        ?.join(", ");

    // the title, artist and album each have a font weight, picked from a list, starting from the theme's own
    const weights = () =>
        ["titleWeight", "artistWeight", "albumWeight"].map(id => box(id, "select")?.value ?? "none").join(" / ");
    // the font list: the usual fonts, starting from the theme's own, which is added to the list when it isn't one of them
    const fonts = () => {
        const list = box("font", "select");
        return list ? `${list.value} / ${list.options.length} / ${list.options[0].value}` : "hidden";
    };
    await opened("default");
    r.fontStart = fonts();

    // one of the person's own, from static/fonts/custom (run.ps1 answers /fonts.css with "My Own Font")
    const ownFont = "My Own Font";
    const timesListed = [...(box("font", "select")?.options ?? [])].filter(o => o.value === ownFont).length;
    if (timesListed) enter(box("font", "select"), ownFont);
    const loaded = () =>
        [...frame().contentDocument.fonts].some(
            f => f.family.includes(ownFont) && f.status === "loaded" && css("#title", "fontFamily").includes(ownFont),
        );
    await until(ownFont, loaded);
    r.fontOwn = `listed ${timesListed} time, ${loaded() ? "loaded" : "not loaded"}, ${changeBlock().match(/--font: [^;]+/)?.[0] ?? "not saved"}`;
    document.getElementById("undo").click();

    r.weightStart = weights();
    r.weightNames = [...(box("titleWeight", "select")?.options ?? [])].map(o => o.textContent).join(", ");
    const heavy = box("titleWeight", "select");
    if (heavy) enter(heavy, "400");
    // only the title changes, in the preview and in what's saved
    r.weightChanged = ["#title", "#artist", "#album"].map(s => css(s, "fontWeight")).join(" ");
    r.weightSaved = changeBlock()
        .match(/--[\w-]+-weight: [^;]+/g)
        ?.join(", ");
    // a theme's --weight shows on all three; a weight the theme fixes on the artist hides that list
    await opened("cp2077-billboard");
    r.weightTheme = weights();
    r.fontTheme = fonts();

    // the title, artist and album each have capitals, picked from a list, starting from the theme's own
    const capitals = () =>
        ["titleTransform", "artistTransform", "albumTransform"]
            .map(id => box(id, "select")?.value ?? "hidden")
            .join(" / ");
    await opened("default");
    r.capsStart = capitals();
    const shout = box("artistTransform", "select");
    if (shout) enter(shout, "uppercase");
    // only the artist changes, in the preview and in what's saved
    r.capsChanged = ["#title", "#artist", "#album"].map(s => css(s, "textTransform")).join(" ");
    r.capsSaved = changeBlock()
        .match(/--[\w-]+-transform: [^;]+/g)
        ?.join(", ");
    await opened("editorial");
    r.capsTheme = capitals();

    // the text column's alignment, picked from a list, starting from the theme's own
    const aligned = () => box("textAlign", "select")?.value ?? "hidden";
    await opened("default");
    r.alignStart = aligned();
    const align = box("textAlign", "select");
    if (align) enter(align, "center");
    // every line in the column follows, and it's saved
    r.alignChanged = ["#title", "#artist", "#album"].map(s => css(s, "textAlign")).join(" ");
    r.alignSaved = changeBlock().match(/--text-align: [^;]+/)?.[0];
    await opened("sidebar");
    r.alignTheme = aligned();

    // the text and cover shadows: a color, then rows for opacity, X, Y and blur, starting from the theme's own
    const shadow = id => {
        const row = document.querySelector(`.control[data-id="${id}"]`);
        if (!row) return "hidden";
        const extras = [...document.querySelectorAll(`.control[data-id^="${id}-"] input[type=number]`)];
        return [row.querySelector("input[type=color]")?.value, ...extras.map(b => b.value)].join(" ");
    };
    const shadowBox = (id, name) => document.querySelector(`.control[data-id="${id}-${name}"] input[type=number]`);
    await opened("default");
    r.shadowStart = `${shadow("textShadow")} | ${shadow("coverShadow")}`;
    const blur = shadowBox("textShadow", "Shadow blur");
    if (blur) enter(blur, 10);
    const down = shadowBox("textShadow", "Shadow Y");
    if (down) enter(down, 4);
    // the other parts are kept, and the preview and what's saved follow
    r.shadowChanged = css("#title", "textShadow");
    r.shadowSaved = changeBlock().match(/--text-shadow: [^;]+/)?.[0];
    // all zeros is no shadow
    for (const name of ["Shadow X", "Shadow Y", "Shadow blur"]) {
        const input = shadowBox("textShadow", name);
        if (input) enter(input, 0);
    }
    r.shadowOff = `${css("#title", "textShadow")} | ${changeBlock().match(/--text-shadow: [^;]+/)?.[0]}`;
    await opened("neon");
    r.shadowNeon = `${shadow("textShadow")} | ${shadow("coverShadow")}`;
    await opened("cp2077-radio");
    r.shadowGlow = `${shadow("textShadow")} | ${shadow("coverShadow")}`;

    // the text shadow shows the theme's --text-shadow, which it changes, not a shadow the theme gives the title itself
    await opened("cp2077-billboard");
    r.shadowBody = shadow("textShadow");

    // a theme with two shadow layers: the controls show the first, with a note, and the second is kept
    const shadowNote = id => document.querySelector(`.control[data-id="${id}"] small`)?.textContent ?? "hidden";
    await opened("neon");
    r.layersStart = `${shadow("coverShadow")} | ${shadowNote("coverShadow")}`;
    const glow = shadowBox("coverShadow", "Shadow blur");
    if (glow) enter(glow, 10);
    r.layersChanged = changeBlock().match(/--artwork-shadow: [^;]+/)?.[0];
    // the first layer at 0 leaves only the second
    for (const name of ["Shadow X", "Shadow Y", "Shadow blur"]) {
        const input = shadowBox("coverShadow", name);
        if (input) enter(input, 0);
    }
    r.layersFirstOff = changeBlock().match(/--artwork-shadow: [^;]+/)?.[0];

    // a shadow's spread and inset are kept when another part changes, and a spread alone still counts as a shadow
    await opened("test-shadow");
    const insetBlur = shadowBox("coverShadow", "Shadow blur");
    if (insetBlur) enter(insetBlur, 12);
    r.spreadKept = changeBlock().match(/--artwork-shadow: [^;]+/)?.[0];
    r.spreadPreview = css("#artwork", "boxShadow");
    if (insetBlur) enter(insetBlur, 0);
    r.spreadAlone = changeBlock().match(/--artwork-shadow: [^;]+/)?.[0];

    // the panel and cover borders: a color, then rows for width and opacity, starting from the theme's own
    const borders = () => `${shadow("panelBorder")} | ${shadow("coverBorder")}`;
    await opened("default");
    r.borderStart = borders();
    const thick = shadowBox("panelBorder", "Border width");
    if (thick) enter(thick, 2);
    r.borderAdded = `${css("#overlay", "borderTopWidth")} ${css("#overlay", "borderTopStyle")} | ${changeBlock().match(/--border: [^;]+/)?.[0]}`;
    // a see-through border keeps its width and color when its opacity changes
    await opened("Halloween");
    r.borderTheme = borders();
    const solid = shadowBox("coverBorder", "Border opacity");
    if (solid) enter(solid, 100);
    r.borderSolid = changeBlock().match(/--artwork-border: [^;]+/)?.[0];
    const gone = shadowBox("panelBorder", "Border width");
    if (gone) enter(gone, 0);
    r.borderOff = `${css("#overlay", "borderTopStyle")} | ${changeBlock().match(/--border: [^;]+/)?.[0]}`;

    // each row of a border, shadow or background lights up, and resets, only for its own part
    const lit = ids =>
        ids
            .map(id =>
                document.querySelector(`.control[data-id="${id}"]`)?.classList.contains("changed") ? "lit" : "-",
            )
            .join(" ");
    const resetRow = id => document.querySelector(`.control[data-id="${id}"] .reset-one`)?.click();
    const borderRows = ["panelBorder", "panelBorder-Border width", "panelBorder-Border opacity"];
    await opened("default");
    const wide = shadowBox("panelBorder", "Border width");
    if (wide) enter(wide, 2);
    r.partWidth = lit(borderRows);
    resetRow("panelBorder-Border width");
    r.partWidthReset = `${lit(borderRows)} | ${changeBlock().match(/--border: [^;]+/)?.[0] ?? "not saved"}`;
    await opened("Halloween");
    const thicker = shadowBox("coverBorder", "Border width");
    if (thicker) enter(thicker, 5);
    const clear = shadowBox("coverBorder", "Border opacity");
    if (clear) enter(clear, 100);
    resetRow("coverBorder-Border opacity");
    r.partKept = `${lit(["coverBorder", "coverBorder-Border width", "coverBorder-Border opacity"])} | ${shadowBox("coverBorder", "Border opacity")?.value} | ${changeBlock().match(/--artwork-border: [^;]+/)?.[0]}`;
    await opened("default");
    const soft = shadowBox("textShadow", "Shadow blur");
    if (soft) enter(soft, 10);
    r.partShadow = lit([
        "textShadow",
        "textShadow-Shadow opacity",
        "textShadow-Shadow X",
        "textShadow-Shadow Y",
        "textShadow-Shadow blur",
    ]);
    await opened("default");
    const seeThrough = document.querySelector('.control[data-id="opacity"] input[type=number]');
    if (seeThrough) enter(seeThrough, 50);
    r.partBackground = lit(["background", "opacity"]);

    // the cover shadow has a spread, text shadows can't: a spread alone is an outline around the cover
    await opened("default");
    const spread = shadowBox("coverShadow", "Shadow spread");
    if (spread) enter(spread, 4);
    r.spreadSet = `${css("#artwork", "boxShadow")} | ${changeBlock().match(/--artwork-shadow: [^;]+/)?.[0]}`;
    r.spreadLit = lit(["coverShadow", "coverShadow-Shadow blur", "coverShadow-Shadow spread"]);
    r.spreadText = shadowBox("textShadow", "Shadow spread") ? "shown" : "none";
    resetRow("coverShadow-Shadow spread");
    r.spreadReset = `${spread?.value} | ${changeBlock().match(/--artwork-shadow: [^;]+/)?.[0] ?? "not saved"}`;

    // the cards of a list, like a shadow's layers. "id" is the row with the list's Add button
    const cardsOf = id => [
        ...(document
            .querySelector(`.control[data-id="${id}"]:not([hidden])`)
            ?.closest("details")
            .querySelectorAll(".item") ?? []),
    ];
    const cardNames = id =>
        cardsOf(id)
            .map(card => card.querySelector(".item-name").textContent)
            .join(", ");
    const pickCard = (id, i) => cardsOf(id)[i]?.querySelector(".item-name").click();
    // the picked card's button, or Add, by the start of its hint
    const cardButton = (id, name) =>
        [
            ...cardsOf(id).flatMap(card =>
                card.matches(".picked") ? [...card.querySelectorAll(".layer-button")] : [],
            ),
            document.querySelector(`.control[data-id="${id}"] .add-item`),
        ].find(b => b?.title.startsWith(name));

    // the shadow cards: the rows show, change, light up and reset the picked one
    const pickLayer = i => pickCard("coverShadow-Layer", i);

    const savedShadow = () => changeBlock().match(/--artwork-shadow: [^;]+/)?.[0] ?? "not saved";
    const blurLit = () => lit(["coverShadow-Shadow blur"]);
    await opened("default");
    r.layerNone = cardNames("coverShadow-Layer");
    await opened("neon");
    r.layerNames = cardNames("coverShadow-Layer");
    pickLayer(1);
    r.layerPicked = `${shadow("coverShadow")} | undo ${document.getElementById("undo").disabled ? "off" : "on"}`;
    const second = shadowBox("coverShadow", "Shadow blur");
    if (second) enter(second, 30);
    r.layerChanged = savedShadow();
    const onSecond = blurLit();
    pickLayer(0);
    r.layerLit = `${blurLit()} ${onSecond}`;
    pickLayer(1);
    resetRow("coverShadow-Shadow blur");
    r.layerReset = `${second?.value} | ${savedShadow()}`;

    // the layer buttons. Each row shows: which rows light up (Layer, blur), the picked layer's blur, and what's saved
    const layerButton = name => cardButton("coverShadow-Layer", name);
    const layerNow = () =>
        [
            lit(["coverShadow-Layer", "coverShadow-Shadow blur"]),
            shadowBox("coverShadow", "Shadow blur")?.value,
            savedShadow().replace("--artwork-shadow: ", ""),
        ].join(" | ");
    const undoOnce = () => document.getElementById("undo").click();
    await opened("neon");
    r.layerLimits = ["Move this shadow up", "Move this shadow down", "Remove"]
        .map(n => (layerButton(n)?.disabled ? "off" : "on"))
        .join(" ");
    layerButton("Add")?.click();
    r.layerAdded = layerNow();
    undoOnce();
    r.layerAddUndone = `${layerNow()} | ${cardsOf("coverShadow-Layer").length}`;
    layerButton("Duplicate")?.click();
    r.layerCopied = `${layerNow()} | ${cardsOf("coverShadow-Layer").length}`;
    undoOnce();
    pickLayer(1);
    layerButton("Move this shadow up")?.click();
    r.layerMoved = layerNow();
    const moved = shadowBox("coverShadow", "Shadow blur");
    if (moved) enter(moved, 30);
    r.layerMovedEdit = layerNow();
    resetRow("coverShadow-Layer");
    r.layerOrderReset = layerNow();
    await opened("neon");
    layerButton("Remove")?.click();
    r.layerRemoved = `${layerNow()} | remove ${layerButton("Remove")?.disabled ? "off" : "on"}`;
    resetRow("coverShadow-Layer");
    r.layerRemoveReset = `${layerNow()} | ${cardsOf("coverShadow-Layer").length}`;

    // switching a shadow off leaves it out of the preview and of what's saved, but keeps it in the list
    const layerNames = () => cardNames("coverShadow-Layer");
    await opened("neon");
    layerButton("Switch")?.click();
    r.layerOff = `${layerNow()} | ${layerNames()} | ${css("#artwork", "boxShadow")}`;
    layerButton("Switch")?.click();
    r.layerOn = `${layerNow()} | ${layerNames()}`;
    layerButton("Switch")?.click();
    pickLayer(1);
    layerButton("Switch")?.click();
    r.layerAllOff = savedShadow();
    resetRow("coverShadow-Layer");
    r.layerOffReset = `${layerNow()} | ${layerNames()}`;
    const layerFold = document.querySelector('.control[data-id="coverShadow-Layer"]')?.closest("details[name]");

    // a closed fold, or a part that isn't picked, has no sizes to measure
    if (layerFold) layerFold.open = true;
    [...document.querySelectorAll(".part-button")].find(b => b.textContent === "Cover")?.click();
    const layerParts = [...(layerFold?.querySelectorAll(".item.picked .layer-button") ?? [])].map(b =>
        b.getBoundingClientRect(),
    );
    r.layerButtonsFit = `${layerParts.length} buttons, ${new Set(layerParts.map(b => b.top)).size} line`;

    // gradient backgrounds: one color is a plain background, more make a gradient
    const fillBox = name =>
        document.querySelector(`.control[data-id="background-${name}"]:not([hidden]) input[type=number]`);
    const fillButton = name => cardButton("background-Gradient", name);
    const fillSaved = () =>
        changeBlock()
            .match(/--panel-bg: [^;]+/)?.[0]
            .replace("--panel-bg: ", "") ?? "not saved";
    const fillNow = () =>
        [
            cardNames("background-Gradient") || "hidden",
            box("background", "input[type=color]")?.value,
            fillBox("Color position")?.value ?? "no position",
            fillBox("Gradient angle")?.value ?? "no angle",
        ].join(" | ");
    const pickStop = i => {
        pickCard("background-Gradient", i);
    };
    await opened("cassette");
    r.fillStart = fillNow();
    pickStop(1);
    enter(box("background", "input[type=color]"), "#123456");
    r.fillPicked = `${fillNow()} | ${fillSaved()} | ${lit(["background", "opacity", "background-Color position", "background-Gradient angle"])}`;
    const turn = fillBox("Gradient angle");
    if (turn) enter(turn, 45);
    fillButton("Add")?.click();
    r.fillAdded = `${fillNow()} | ${fillSaved()}`;
    const place = fillBox("Color position");
    if (place) enter(place, 100);
    resetRow("background-Gradient");
    resetRow("background-Gradient angle");
    r.fillReset = `${fillNow()} | ${fillSaved()}`;
    // from a plain color to a gradient and back
    await opened("card");
    r.fillPlain = fillNow();
    fillButton("Add")?.click();
    r.fillMade = `${fillNow()} | ${fillSaved()}`;
    fillButton("Remove")?.click();
    r.fillBack = `${fillNow()} | ${fillSaved()}`;
    // glows on top are kept; a stop that fades out stays see-through when its color changes
    await opened("Halloween");
    pickStop(2);
    enter(box("background", "input[type=color]"), "#000001");
    r.fillOver = css("#overlay", "backgroundImage");
    await opened("destiny-strip");
    pickStop(2);
    enter(box("background", "input[type=color]"), "#ff0000");
    r.fillFade = fillSaved();
    // a round gradient can't be shown: as before, a color replaces it
    await opened("neon");
    r.fillRound = `${fillNow()} | ${document.querySelector('.control[data-id="background"] small')?.textContent}`;
    enter(box("background", "input[type=color]"), "#123456");
    r.fillRoundPicked = `${fillNow()} | ${fillSaved()}`;
    fillButton("Add")?.click();
    r.fillRoundAdded = fillNow();
    // every theme's gradient, written back unchanged, reads the same
    if (typeof readGradient === "function") {
        const read = () => JSON.stringify(readGradient(panelFill(frame().contentDocument)));
        const wrong = [];
        let same = 0;
        for (const name of [
            "cp2077-billboard",
            "destiny-card",
            "destiny-strip",
            "Halloween",
            "winter",
            "cassette",
            "gradient",
            "radio-tuner",
        ]) {
            await opened(name);
            const start = read();
            // as a change, since setting the same value again isn't one
            changes = { background: rows.get("background").original };
            applyAll();
            if (start !== "null" && fillSaved() !== "not saved" && read() === start) same++;
            else wrong.push(`${name}: ${start} -> ${read()}`);
        }
        r.fillKept = `${same} same ${wrong.join(" ; ")}`;
    }

    // cover filters: a kind and an amount, or several, applied in order
    const filterRow = id => document.querySelector(`.control[data-id="coverFilter${id}"]:not([hidden])`);
    const filterKind = () => filterRow("")?.querySelector("select");
    const filterAmount = () => filterRow("-Filter amount")?.querySelector("input[type=number]");
    const filterButton = name => cardButton("coverFilter-Filter", name);
    const filterLit = () =>
        [filterRow(""), filterRow("-Filter"), filterRow("-Filter amount")]
            .map(e => (e?.classList.contains("changed") ? "lit" : "-"))
            .join(" ");
    const filterNow = () =>
        [
            filterKind()?.selectedOptions[0]?.textContent,
            filterAmount()?.value ?? "no amount",
            cardNames("coverFilter-Filter") || "no list",
            filterLit(),
            changeBlock()
                .match(/--artwork-filter: [^;]+/)?.[0]
                .replace("--artwork-filter: ", "") ?? "not saved",
        ].join(" | ");
    const pickKind = kind => {
        if (filterKind()) enter(filterKind(), kind);
    };
    await opened("default");
    r.filterStart = filterNow();
    pickKind("brightness");
    r.filterPicked = `${filterNow()} | ${css("#artwork", "filter")}`;
    if (filterAmount()) enter(filterAmount(), 80);
    filterButton("Add")?.click();
    pickKind("hue-rotate");
    r.filterAdded = filterNow();
    filterButton("Apply this filter earlier")?.click();
    r.filterMoved = filterNow();
    filterButton("Switch")?.click();
    r.filterOff = filterNow();
    filterRow("-Filter")?.querySelector(".reset-one").click();
    filterRow("")?.querySelector(".reset-one").click();
    r.filterReset = filterNow();
    await opened("editorial");
    r.filterTheme = filterNow();
    if (filterAmount()) enter(filterAmount(), 50);
    r.filterThemeAmount = filterNow();
    await opened("test-filter");
    r.filterOther = filterNow();
    if (filterAmount()) enter(filterAmount(), 3);
    r.filterOtherKept = `${filterNow()} | ${css("#artwork", "filter")}`;

    // popup timing: only for popup themes, in seconds with tenths, with a button to play the popup again
    const timing = () =>
        ["popupCardShowTime", "popupShowTime"].map(id => box(id, "input[type=number]")?.value ?? "hidden").join(" / ");
    const replay = document.getElementById("replayPopup");
    await opened("default");
    r.popupPlain = `${timing()} | replay ${replay?.disabled ? "grayed out" : "on"}`;
    await opened("cp2077-radio-pop");
    r.popupStart = `${timing()} | replay ${replay?.disabled ? "grayed out" : "on"}`;
    const show = box("popupShowTime", "input[type=number]");
    if (show) enter(show, 3.7);
    r.popupSaved = `${show?.value} | ${changeBlock()
        .match(/--popup-[\w-]+: [^;]+/g)
        ?.join(", ")}`;
    // a typed 2.55 rounds to the nearest tenth, 2.6 (it used to give 2.5)
    if (show) enter(show, 2.55);
    r.popupRounded = `${show?.value} | ${changeBlock().match(/--popup-show-time: [^;]+/)?.[0]}`;
    const phase = () => frame().contentDocument.getElementById("overlay").dataset.phase;

    // one click plays it once (counted by wrapping the overlay's own function)
    let replays = 0;
    const win = frame().contentWindow;
    const play = win.replayPopup;
    win.replayPopup = () => {
        replays++;
        play?.();
    };

    replay?.click();
    const first = phase();
    await until("the popup to play", () => phase() !== first);
    r.popupReplay = `${first} then ${phase()}, played ${replays}x`;

    // a size the theme takes from its own variable changes that variable, so the rest of the theme follows
    const resize = async (name, id, value, selector) => {
        await opened(name);
        const input = box(id, "input[type=number]");
        const start = input?.value ?? "none";
        if (input) enter(input, value);
        const saved = changeBlock()
            .match(/--[\w-]+: [^;]+/g)
            ?.join(", ");
        return `${start} / ${css(selector, "width")} / ${saved}`;
    };
    r.ownWidth = await resize("cassette", "overlayWidth", 540, "#overlay");
    // cassette's screws are placed with --w: the right-hand ones must move with the width
    r.ownScrews = frame()
        .contentWindow.getComputedStyle(frame().contentDocument.documentElement)
        .getPropertyValue("--w")
        .trim();
    r.ownCover = await resize("vinyl-eq-bars", "cover", 200, "#artwork");

    // a chain of variables: the slider changes the last one, so the title indent that uses it follows
    r.chainCover = await resize("test-chain", "cover", 200, "#artwork");
    r.chainTitle = css("#title", "marginLeft");
    // variables that point back at themselves: no hang, and the cover's own variables are set
    r.loopCover = await resize("test-loop", "cover", 200, "#artwork");

    // a value the theme sets again inside @media (or @supports) gets a hint, since it can win over the saved change
    const sizeHints = () =>
        ["titleSize", "artistSize", "albumSize", "cover"].map(id => box(id, "small")?.textContent || "-").join(" / ");
    await opened("default");
    r.mediaHintsNone = sizeHints();
    await opened("test-media");
    r.mediaHints = sizeHints();

    // the artist and album opacity is shown in %, and set in CSS as 0 to 1
    const faded = () => box("secondaryOpacity", "input[type=number]")?.value ?? "none";
    await opened("default");
    r.percentStart = faded();
    const opacity = box("secondaryOpacity", "input[type=number]");
    r.percentSet = [30, 5, 100]
        .map(value => {
            if (opacity) enter(opacity, value);
            const saved = changeBlock().match(/--secondary-opacity: [^;]+/)?.[0];
            return `${value}: ${css("#artist", "opacity")} ${css("#album", "opacity")} ${css("#title", "opacity")} ${saved}`;
        })
        .join(" | ");
    await opened("Halloween");
    r.percentOwn = faded();
    await opened("editorial");
    r.percentSolid = faded();

    // the parts at the top: only the picked one's settings show, also on the next theme that has it
    const partButtons = () => [...document.querySelectorAll(".part-button")];
    const pickPart = name =>
        partButtons()
            .find(b => b.textContent === name)
            ?.click();
    // which part is picked, and the settings that can be seen
    const partNow = () => {
        const seen = [...document.querySelectorAll("#controls .control, #controls summary")].filter(e =>
            e.checkVisibility(),
        );
        const picked = partButtons().filter(b => b.matches(".on"));
        return `${picked.map(b => b.textContent).join(", ")}: ${seen.map(e => e.dataset.id ?? e.firstChild.textContent).join(", ")}`;
    };
    const closeFolds = async () => {
        document.querySelectorAll("#controls details[name]").forEach(d => (d.open = false));
        await until("the settings to close", () => openSetting === "");
    };
    await closeFolds();
    await opened("default");
    r.partNames = partButtons()
        .map(b => b.textContent)
        .join(", ");
    pickPart("Cover");
    r.partPicked = partNow();
    await opened("neon");
    r.partStays = partNow();

    // every theme has the Cover part now (its switch), so a popup theme's Popup part is the one another theme lacks
    await opened("cp2077-radio-pop");
    pickPart("Popup");
    await opened("default");
    r.partGone = partNow().split(":")[0];
    await opened("cp2077-radio-pop");
    r.partBack = partNow().split(":")[0];
    pickPart("Cover");
    await opened("default");

    // a dot on the parts and settings with changes, until they're undone
    const dots = () =>
        [...document.querySelectorAll(".part-button.changed, details.changed > summary")]
            .map(e => e.firstChild.textContent)
            .join(", ") || "none";
    enter(box("titleSize", "input[type=number]"), 50);
    r.dots = dots();
    const dotted = shadowBox("coverBorder", "Border width");
    if (dotted) enter(dotted, 3);
    r.dots += ` | ${dots()}`;
    undoOnce();
    undoOnce();
    r.dots += ` | ${dots()}`;

    // a setting with several rows is one line, and opening one closes the one that was open
    const folds = () => [...document.querySelectorAll("#controls details[name]")];
    const foldLine = id => document.querySelector(`.control[data-id="${id}"]`)?.closest("details[name]");
    const openFolds = () =>
        folds()
            .filter(d => d.open)
            .map(d => d.querySelector("summary").firstChild.textContent)
            .join(", ") || "none";
    r.lineNames = `${folds()
        .map(d => d.querySelector("summary").firstChild.textContent)
        .join(", ")} | open: ${openFolds()}`;

    // a value put back by hand, or an item added and removed again, isn't a change anymore
    const left = () => `${dots()} | ${document.getElementById("compare").disabled ? "no changes" : "changes"}`;
    await opened("default");
    const backTo = box("titleSize", "input[type=number]");
    const startSize = backTo.value;
    enter(backTo, 50);
    r.back = left();
    enter(backTo, startSize);
    r.back += ` / ${left()}`;
    await opened("card");
    fillButton("Add")?.click();
    const turned = fillBox("Gradient angle");
    if (turned) enter(turned, 45);
    fillButton("Remove")?.click();
    r.back += ` / ${left()}`;
    layerButton("Add")?.click();
    r.back += ` / ${left()}`;
    layerButton("Remove")?.click();
    r.back += ` / ${left()}`;
    // a round gradient's main color, picked, does replace it
    await opened("neon");
    enter(box("background", "input[type=color]"), box("background", "input[type=color]").value);
    r.back += ` / ${left()}`;
    await opened("default");

    // a theme without a shadow: the first one added takes the invisible one's place, and removing it is no change
    const shadowNow = () =>
        `${layerNames()}, remove ${layerButton("Remove")?.disabled ? "off" : "on"}, ${savedShadow()}, ${left()}`;
    r.firstShadow = shadowNow();
    layerButton("Add")?.click();
    r.firstShadow += ` / ${shadowNow()}`;
    layerButton("Add")?.click();
    layerButton("Remove")?.click();
    layerButton("Remove")?.click();
    r.firstShadow += ` / ${shadowNow()}`;

    // default's text has a shadow of its own: the added one is the second card, and its × takes it away again
    const textCards = () => `${cardNames("textShadow-Layer")}, ${left()}`;
    cardButton("textShadow-Layer", "Add")?.click();
    r.secondShadow = textCards();
    cardsOf("textShadow-Layer")[1]?.querySelector('[title^="Remove"]').click();
    r.secondShadow += ` / ${textCards()}`;

    // a copy is the same as the original, so removing either one is no change
    await opened("neon");
    layerButton("Duplicate")?.click();
    pickLayer(1);
    layerButton("Remove")?.click();
    r.firstShadow += ` / ${left()}`;
    await opened("default");

    // each closed line says what it's set to, and follows the changes
    const says = id => foldLine(id)?.querySelector(".fold-now")?.textContent;
    const allSay = () =>
        ["textShadow", "coverShadow", "coverBorder", "coverFilter", "background", "panelBorder"]
            .map(id => says(id) ?? "hidden")
            .join(", ");
    r.says = allSay();
    for (const name of ["neon", "editorial", "cassette"]) {
        await opened(name);
        r.says += ` | ${name}: ${allSay()}`;
    }
    await opened("neon");
    layerButton("Switch")?.click();
    const saysWidth = shadowBox("coverBorder", "Border width");
    if (saysWidth) enter(saysWidth, 7);
    enter(box("background", "input[type=color]"), "#123456");
    r.saysChanged = allSay();
    undoOnce();
    undoOnce();
    undoOnce();
    r.saysChanged += ` | undone: ${allSay()}`;
    await opened("default");

    // under its part's button, a setting's label leaves out the part's name
    const labels = selector => [...document.querySelectorAll(selector)].map(e => e.firstChild.textContent).join(", ");
    r.labels = ["titleSize", "secondaryOpacity", "barFill", "overlayWidth", "coverShadow", "coverFilter"]
        .map(id => box(id, ".label")?.firstChild.textContent)
        .join(", ");
    r.labels += ` | ${labels('.control[data-id^="coverShadow-"] .label')} | ${box("titleSize", "input")?.getAttribute("aria-label")}`;
    r.lineRows = [...(foldLine("coverBorder")?.querySelectorAll(".control") ?? [])].map(c => c.dataset.id).join(", ");
    foldLine("coverShadow")?.querySelector("summary").click();
    await until("the shadow's rows to open", () => openSetting === "coverShadow");
    r.lineOpened = openFolds();
    foldLine("coverBorder")?.querySelector("summary").click();
    await until("the border's rows to open", () => openSetting === "coverBorder");
    r.lineOpened += ` then ${openFolds()}`;
    // it's still open on the next theme, or after a save
    await opened("neon");
    r.lineOpened += ` | next theme: ${openFolds()}`;
    await closeFolds();

    // the picked card holds the rows, and the others only their name, Off and Remove, which work without picking them
    await opened("neon");
    const cardLook = () =>
        cardsOf("coverShadow-Layer")
            .map(card => {
                const shown = [...card.querySelectorAll(".layer-button")].filter(
                    b => getComputedStyle(b).display !== "none",
                );
                return `${card.querySelectorAll(".control").length} rows, ${shown.length} buttons`;
            })
            .join(" / ");
    r.cardRows = cardLook();
    pickLayer(1);
    r.cardRows += ` | ${cardLook()}`;
    cardsOf("coverShadow-Layer")[0]?.querySelector('[title^="Switch"]').click();
    r.cardOther = `${layerNow()} | ${layerNames()}`;
    // changing a row keeps it in place (or a drag would end), and a color shows on its card straight away
    const cardFold = foldLine("coverShadow");
    pickPart("Cover");
    if (cardFold) cardFold.open = true;
    const typedBlur = shadowBox("coverShadow", "Shadow blur");
    typedBlur.focus();
    enter(typedBlur, 25);
    const paint = box("coverShadow", "input[type=color]");
    paint.value = "#00ff00";
    paint.dispatchEvent(new Event("input"));
    const cardColor = cardsOf("coverShadow-Layer")[1]?.querySelector("i");
    r.cardLive = `${document.activeElement === typedBlur ? "focus kept" : "focus lost"} | ${cardColor && getComputedStyle(cardColor).backgroundColor}`;
    paint.dispatchEvent(new Event("change"));

    // shadows and borders take color codes too: a code with an opacity sets both, and other text is refused
    await opened("neon");
    const codeOf = id => box(id, "input.hex");
    const typeCodes = (id, name, opacity) => {
        const saved = () => changeBlock().match(new RegExp(`${name}: [^;]+`))?.[0] ?? "not saved";
        const steps = [codeOf(id)?.value];
        for (const code of ["ffb86b", "rgba(0, 255, 0, 0.5)", "banana"]) {
            if (codeOf(id)) enter(codeOf(id), code);
            steps.push(`${codeOf(id)?.value} ${shadowBox(id, opacity)?.value}% ${saved()}`);
        }
        undoOnce();
        steps.push(`${codeOf(id)?.value} ${box(id, "input[type=color]")?.value}`);
        return steps.join(" / ");
    };
    r.shadowCodes = typeCodes("coverShadow", "--artwork-shadow", "Shadow opacity");
    r.borderCodes = typeCodes("coverBorder", "--artwork-border", "Border opacity");
    const codeFold = foldLine("coverShadow");
    pickPart("Cover");
    if (codeFold) codeFold.open = true;
    r.codeWidth = Math.round(codeOf("coverShadow")?.getBoundingClientRect().width ?? 0);

    // colors in the newer formats, like oklch(), are read as what they look like, in a theme and in the code box
    const newBefore = errors.length;
    mayBreak = true;
    await opened("test-colors");
    mayBreak = false;
    const newColor = id => box(id, "input.hex")?.value ?? "missing";
    r.newColors = [
        ["text", "panelBorder", "coverBorder", "coverShadow", "background"].map(newColor).join(" "),
        `${shadowBox("coverShadow", "Shadow opacity")?.value}%`,
        `${cardsOf("coverShadow-Layer").length} shadows`,
        `${document.querySelectorAll("#stage iframe").length} preview`,
        `errors: ${errors.slice(newBefore).join("; ") || "none"}`,
    ].join(" | ");
    errors.length = newBefore;
    await opened("default");
    if (box("titleColor", "input.hex")) enter(box("titleColor", "input.hex"), "oklch(0.7 0.2 330)");
    r.newColorTyped = `${newColor("titleColor")} ${css("#title", "color")}`;

    // text the browser can't turn into a color, like var(), is refused (up to 0.6.0 it turned the color black)
    r.varTyped = ["var(--accent)", "color-mix(in srgb, var(--accent), red)", "light-dark(red, blue)"]
        .map(text => {
            if (box("titleColor", "input.hex")) enter(box("titleColor", "input.hex"), text);
            return `${newColor("titleColor")} ${css("#title", "color")} ${document.getElementById("statusUpdate").textContent ? "refused" : "taken"}`;
        })
        .join(" | ");

    // storage that's blocked still shows the controls
    const errorsBefore = errors.length;
    const [get, set] = [Storage.prototype.getItem, Storage.prototype.setItem];
    Storage.prototype.getItem = Storage.prototype.setItem = () => {
        throw new DOMException("blocked", "SecurityError");
    };
    await opened("default");
    pickPart("Title");
    r.storageBlocked = `${partNow()} | errors: ${errors.slice(errorsBefore).join("; ") || "none"}`;
    [Storage.prototype.getItem, Storage.prototype.setItem] = [get, set];
    errors.length = errorsBefore;

    // File > Open: the arrow keys only move the highlight (0.5.3 opened every theme they passed).
    // Enter opens the highlighted theme, and opening the list again highlights the open one
    await opened("default");
    const openList = document.getElementById("theme");
    const showOpen = () => {
        document.querySelector("[popovertarget=fileMenu]")?.click();
        document.querySelector("[popovertarget=openMenu]")?.click();
    };
    const closeMenus = () => document.getElementById("fileMenu")?.hidePopover();
    const shownTheme = () => document.getElementById("themeName")?.textContent;
    showOpen();
    openList.value = "neon";
    openList.dispatchEvent(new Event("change", { bubbles: true })); // what an arrow key sends
    await sleep(600);
    r.arrowOpens = shownTheme();
    const beforeEnter = shown;
    openList.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await until("Enter to open neon", () => shown !== beforeEnter);
    r.enterOpens = `${shownTheme()} / ${document.getElementById("fileMenu")?.matches(":popover-open") ? "menus open" : "menus closed"}`;
    showOpen();
    openList.value = "default";
    openList.dispatchEvent(new Event("change", { bubbles: true }));
    closeMenus();
    showOpen();
    r.highlightReset = `${openList.value} / ${shownTheme()}`;
    closeMenus();

    // hover, which a script can't do: every :hover rule gets a copy for a .fake-hover class, right after it
    for (const sheet of document.styleSheets) {
        let rules;
        try {
            rules = sheet.cssRules;
        } catch {
            continue;
        }
        for (let i = rules.length - 1; i >= 0; i--) {
            if (rules[i].selectorText?.includes(":hover"))
                sheet.insertRule(rules[i].cssText.replaceAll(":hover", ".fake-hover"), i + 1);
        }
    }
    const hoverChanges = node => {
        const before = getComputedStyle(node).backgroundColor;
        node.classList.add("fake-hover");
        const after = getComputedStyle(node).backgroundColor;
        node.classList.remove("fake-hover");
        return before === after ? "no change" : "changes";
    };

    // a grayed-out Delete doesn't react to the mouse (0.5.4 showed gallery.css's red hover)
    r.hoverGrayDelete = hoverChanges(document.getElementById("delete"));

    // the open theme in File > Open keeps the browser's own look (0.5.4 made it unreadable); the others get the hover
    const options = [...openList.options];

    // every number field's px or % is the same muted color (0.5.4's Background opacity % was white)
    await opened("default");
    const unitColor = id => getComputedStyle(box(id, ".number") ?? document.body).color;
    r.unitColors =
        unitColor("opacity") === unitColor("titleSize")
            ? "same"
            : `${unitColor("opacity")} vs ${unitColor("titleSize")}`;

    r.hoverOptions = `open: ${hoverChanges(options.find(o => o.selected))}, other: ${hoverChanges(options.find(o => !o.selected))}`;

    // a part switched on shows, with its settings found again; Undo takes it back. A switch is only offered
    // for a part the theme can show
    const timeShown = () => {
        const saved =
            changeBlock()
                .match(/--(show|time)-[\w-]+: \w+/g)
                ?.join(", ") ?? "not saved";
        const size = box("timeSize", "input[type=number]") ? "time size" : "no time size";
        return `${css("#time", "display")} / ${size} / ${saved}`;
    };
    // a row that isn't there (in a version before 0.6) is skipped
    const choose = (id, selector, value) => {
        const field = box(id, selector);
        if (field) enter(field, value);
    };
    await opened("default");
    pickPart("Time"); // as a person would, to reach the switch
    r.switchStart = timeShown();

    // the switch's longest choice ("As the theme has it") fits, with room for the arrow
    const fits = list => {
        if (!list) return "hidden";
        const pen = document.createElement("canvas").getContext("2d");
        pen.font = getComputedStyle(list).font;
        const widest = Math.max(...[...list.options].map(o => pen.measureText(o.textContent).width));
        return list.clientWidth >= widest + 30 ? "fits" : `cut off (${list.clientWidth}px for ${Math.ceil(widest)}px)`;
    };
    r.switchFits = fits(box("showTime", "select"));

    box("showTime", "select")?.focus();
    choose("showTime", "select", "1");
    await rebuilt();
    r.switchOn = `${timeShown()} / focus: ${document.activeElement === box("showTime", "select") ? "kept" : "lost"}`;

    // a setting changed while its part was on stays when the part goes back to the theme's
    choose("timeSize", "input[type=number]", 30);
    choose("showTime", "select", "auto");
    await rebuilt();
    r.switchKeeps = timeShown();
    undoOnce();
    undoOnce();
    undoOnce();
    await rebuilt();
    r.switchUndone = timeShown();
    choose("showCover", "select", "0");
    await rebuilt();
    r.switchOff = `${css("#artwork", "display")} / ${changeBlock()
        .match(/--show-[\w-]+: \w+/g)
        ?.join(", ")}`;
    r.eqSwitch = `default: ${box("showEq", "select") ? "offered" : "none"}`;
    await opened("eq");
    r.eqSwitch += `, eq: ${box("showEq", "select") ? "offered" : "none"}`;

    // a wide overlay fits inside the preview's frame, so none of it is cut off (0.6's strip was, at 900px)
    await opened("test-wide");
    const wideBox = frame().contentDocument.getElementById("overlay").getBoundingClientRect();
    r.wideFits = `${Math.round(wideBox.width)} wide: ${wideBox.right <= frame().clientWidth ? "fits" : `cut off at ${frame().clientWidth}`}`;

    // the equalizer's bars and look: offered when the theme shows the equalizer, and they change the preview
    const barsRows = () => ["eqBars", "eqSteps"].map(id => box(id, "select")?.value ?? "none").join(" / ");
    r.barsOffered = `test-wide: ${barsRows()}`;
    await opened("eq");
    r.barsOffered += `, eq: ${barsRows()}`;
    choose("eqBars", "select", "32");
    choose("eqSteps", "select", "0");
    await rebuilt();
    r.barsChanged = `${frame().contentDocument.querySelectorAll("#eq span").length} bars / ${barsRows()} / ${
        changeBlock()
            .match(/--eq-[\w-]+: \w+/g)
            ?.join(", ") ?? "not saved"
    }`;

    // the fall time: 1 second unless the theme sets it, and half of it makes the bars fall faster in the preview
    const fallBox = () => box("eqFall", "input[type=number]");
    r.eqFall = `eq: ${fallBox()?.value ?? "none"}`;
    if (fallBox()) enter(fallBox(), 0.5);
    for (const level of [1, 0])
        frame().contentWindow.applySpectrum(new Array(8).fill(level), new Array(64).fill(level));
    const barLeft = frame().contentDocument.querySelector("#eq span").style.getPropertyValue("--level");
    r.eqFall += `, picked: falls to ${barLeft}, ${changeBlock().match(/--eq-fall: [\w.]+/)?.[0] ?? "not saved"}`;
    await opened("vinyl-eq-bars");
    r.eqFall += `, vinyl-eq-bars: ${fallBox()?.value ?? "none"}`;
    await opened("default");
    r.eqFall += `, default: ${fallBox()?.value ?? "none"}`;
    await opened("test-bars");
    r.eqFall += `, test-bars: ${fallBox()?.value ?? "none"}`;
    await opened("eq");

    // the layout: picking the middle puts the bass there, with both sides alike
    const layout = () => box("eqMirror", "select")?.value ?? "none";
    r.eqMirror = `eq: ${layout()}`;
    choose("eqMirror", "select", "1");
    const rising = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
    frame().contentWindow.stopWithoutApp(); // the sample song's bars back to 0
    frame().contentWindow.applySpectrum(rising, new Array(64).fill(0));
    const heights = [...frame().contentDocument.querySelectorAll("#eq span")].map(s =>
        s.style.getPropertyValue("--level"),
    );
    r.eqMirror += `, picked: ${heights.join(" ")}, ${changeBlock().match(/--eq-mirror: \w+/)?.[0] ?? "not saved"}`;

    // the bars' width, gap and color: offered where the theme uses them, starting from the theme's own
    const barLook = () =>
        [box("eqBarWidth", "input[type=number]"), box("eqGap", "input[type=number]"), box("eqColor", "input.hex")]
            .map(field => field?.value ?? "none")
            .join(" ");
    r.eqLook = "";
    for (const name of [
        "eq",
        "sidebar",
        "ticker",
        "cp2077-radio",
        "cp2077-radio-pop",
        "strip",
        "default",
        "test-mirror",
    ]) {
        await opened(name);
        r.eqLook += `${name}: ${barLook()}, `;
    }
    await opened("eq");

    // the equalizer has a part of its own, with short labels, and its number boxes line up
    pickPart("Equalizer");
    const seenRows = [...document.querySelectorAll("#controls .control")].filter(e => e.checkVisibility());
    const boxes = seenRows.map(e => e.querySelector("input[type=number]")).filter(Boolean);
    const places = new Set(boxes.map(e => Math.round(e.getBoundingClientRect().left)));
    r.eqPart = `${partNow().split(":")[0]}: ${seenRows.map(e => e.querySelector(".label").firstChild.textContent).join(", ")} / ${
        places.size === 1 ? `${boxes.length} boxes in line` : `boxes at ${[...places].join(", ")}`
    }`;
    if (box("eqGap", "input[type=number]")) {
        enter(box("eqBarWidth", "input[type=number]"), 20);
        enter(box("eqGap", "input[type=number]"), 7);
        enter(box("eqColor", "input.hex"), "#ff0000");
    }
    const painted = frame().contentWindow.getComputedStyle(
        frame().contentDocument.querySelector("#eq span"),
        "::after",
    );
    r.eqLookPicked = `${css("#eq span", "width")} ${css("#eq", "columnGap")} ${painted.backgroundImage.includes("rgb(255, 0, 0)") ? "red" : "not red"} / ${
        changeBlock()
            .match(/--eq-[\w-]+: [#\w]+/g)
            ?.join(", ") ?? "not saved"
    }`;

    // the peak markers: offered where they can show, and drawn above the bars in their color
    const peaksRow = () => box("eqPeaks", "select")?.value ?? "none";
    const peaksOffered = [];
    for (const name of ["cp2077-radio", "default", "strip", "test-bars", "eq"]) {
        await opened(name);
        peaksOffered.push(`${name}: ${peaksRow()}`);
    }
    const marker = () =>
        frame().contentWindow.getComputedStyle(frame().contentDocument.querySelector("#eq span"), "::before");
    if (box("eqColor", "input.hex")) enter(box("eqColor", "input.hex"), "#ff0000");
    choose("eqPeaks", "select", "1");
    frame().contentWindow.applySpectrum(new Array(8).fill(1), new Array(64).fill(1));
    r.eqPeaks = `${peaksOffered.join(", ")}, picked: ${marker().height} at ${marker().bottom} ${marker().backgroundColor}, ${changeBlock().match(/--eq-peaks: \w+/)?.[0] ?? "not saved"}`;
    choose("eqPeaks", "select", "0");
    r.eqPeaks += `, off again: ${marker().content}`;

    // the sound wave has a part of its own: the line and the waveform each offer only what they use
    const waveRows = () =>
        ["showWave", "waveColor", "waveWidth", "waveHeight", "waveSteady", "waveSeconds", "waveBars", "waveMirror"]
            .map(id => (box(id, "select") ?? box(id, "input.hex") ?? box(id, "input[type=number]"))?.value ?? "-")
            .join(" ");
    // the included ones too (0.6.5 has none, so its test run skips them)
    const has = name => [...document.querySelectorAll("#theme option")].some(o => o.value === name);
    r.waveRows = [];
    for (const name of ["default", "test-wave", "test-waveform", "oscilloscope", "waveform"].filter(has)) {
        await opened(name);
        r.waveRows.push(`${name}: ${waveRows()}`);
    }
    r.waveRows = r.waveRows.join(", ");
    const waveSaved = () =>
        changeBlock()
            .match(/--(show-)?wave[\w-]*: [#\w.]+/g)
            ?.join(", ") ?? "not saved";
    await opened("test-wave");
    pickPart("Sound wave");
    r.wavePart = partNow();
    if (box("waveWidth", "input[type=number]")) {
        enter(box("waveColor", "input.hex"), "#00ff00");
        enter(box("waveWidth", "input[type=number]"), 2.5);
        enter(box("waveHeight", "input[type=number]"), 80);
        enter(box("waveSteady", "input[type=number]"), 50);
        r.wavePicked = `${css("#wave path", "stroke")} ${css("#wave path", "strokeWidth")} ${css("#wave", "height")} / ${waveSaved()}`;
        choose("showWave", "select", "0");
        await rebuilt();
        r.waveOff = css("#wave", "display");
        await opened("test-waveform");
        enter(box("waveSeconds", "input[type=number]"), 3);
        choose("waveBars", "select", "20");
        choose("waveMirror", "select", "0");
        const win = frame().contentWindow;
        const drawn = () => frame().contentDocument.querySelector("#wave path").getAttribute("d");
        win.showWave(new Array(256).fill(0));
        r.wavePicked += ` | ${drawn().split("M").length - 1} bars ending at ${drawn().split("V").pop()} / ${waveSaved()}`;
        choose("waveBars", "select", "0");
        win.showWave(new Array(256).fill(0));
        r.wavePicked += ` | solid: ${drawn().endsWith("Z")}`;
    }

    // hiding while paused is offered for every theme, starting from the theme's own
    const pausedRow = () => box("hidePaused", "select")?.value ?? "none";
    r.hidePaused = `eq: ${pausedRow()}`;
    choose("hidePaused", "select", "5");
    r.hidePaused += `, picked: ${changeBlock().match(/--hide-paused: \w+/)?.[0] ?? "not saved"}`;
    await opened("test-paused");
    r.hidePaused += `, test-paused: ${pausedRow()}`;

    // a switch the theme sets itself: "As the theme has it" leaves the theme's own (0.6.0 saved "auto" over it)
    await opened("test-parts");
    pickPart("Album");
    const album = () =>
        `${box("showAlbum", "select")?.value} ${css("#album", "display")} / ${changeBlock().match(/--show-album: \w+/)?.[0] ?? "not saved"}`;
    r.themeSwitch = `start: ${album()}`;
    choose("showAlbum", "select", "auto");
    await rebuilt();
    r.themeSwitch += ` | straight back: ${album()}`;
    choose("showAlbum", "select", "0");
    await rebuilt();
    r.themeSwitch += ` | no: ${album()}`;
    choose("showAlbum", "select", "auto");
    await rebuilt();
    r.themeSwitch += ` | theme's: ${album()}`;

    r.errors = errors.join("; ");
    r.blocked = blocked.join("; ");
    await sendResult(r);
})();
