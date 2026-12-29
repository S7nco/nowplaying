// Runs on editor.html?parts: the parts at the top, their settings and cards, and the switches
(async () => {
    await until("the first theme", () => shown, 60);
    const r = {};

    // the parts at the top: only the picked one's settings show, also on the next theme that has it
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
    const wideBox = preview().contentDocument.getElementById("overlay").getBoundingClientRect();
    r.wideFits = `${Math.round(wideBox.width)} wide: ${wideBox.right <= preview().clientWidth ? "fits" : `cut off at ${preview().clientWidth}`}`;

    await opened("eq");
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

    await finish(r);
})();
