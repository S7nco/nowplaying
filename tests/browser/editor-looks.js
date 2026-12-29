// Runs on editor.html?looks: shadows, borders, gradients and filters
(async () => {
    await until("the first theme", () => shown, 60);
    const r = {};

    // the text and cover shadows: a color, then rows for opacity, X, Y and blur, starting from the theme's own
    const shadow = id => {
        const row = document.querySelector(`.control[data-id="${id}"]`);
        if (!row) return "hidden";
        const extras = [...document.querySelectorAll(`.control[data-id^="${id}-"] input[type=number]`)];
        return [row.querySelector("input[type=color]")?.value, ...extras.map(b => b.value)].join(" ");
    };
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

    // the shadow cards: the rows show, change, light up and reset the picked one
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
        const read = () => JSON.stringify(readGradient(panelFill(preview().contentDocument)));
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

    await finish(r);
})();
