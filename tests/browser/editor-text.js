// Runs on editor.html?text: sizes, spacing, fonts, the time and the popup's timing
(async () => {
    await until("the first theme", () => shown, 60);
    const r = {};

    // the artist and album have a size each, starting from the theme's own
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
        [...preview().contentDocument.fonts].some(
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
    const phase = () => preview().contentDocument.getElementById("overlay").dataset.phase;

    // one click plays it once (counted by wrapping the overlay's own function)
    let replays = 0;
    const win = preview().contentWindow;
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
    r.ownScrews = preview()
        .contentWindow.getComputedStyle(preview().contentDocument.documentElement)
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

    await finish(r);
})();
