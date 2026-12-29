// Runs on editor.html?sound: the equalizer and the sound wave
(async () => {
    await until("the first theme", () => shown, 60);
    const r = {};
    await opened("test-wide");

    // the equalizer's bars and look: offered when the theme shows the equalizer, and they change the preview
    const barsRows = () => ["eqBars", "eqSteps"].map(id => box(id, "select")?.value ?? "none").join(" / ");
    r.barsOffered = `test-wide: ${barsRows()}`;
    await opened("eq");
    r.barsOffered += `, eq: ${barsRows()}`;
    choose("eqBars", "select", "32");
    choose("eqSteps", "select", "0");
    await rebuilt();
    r.barsChanged = `${preview().contentDocument.querySelectorAll("#eq span").length} bars / ${barsRows()} / ${
        changeBlock()
            .match(/--eq-[\w-]+: \w+/g)
            ?.join(", ") ?? "not saved"
    }`;

    // the fall time: 1 second unless the theme sets it, and half of it makes the bars fall faster in the preview
    const fallBox = () => box("eqFall", "input[type=number]");
    r.eqFall = `eq: ${fallBox()?.value ?? "none"}`;
    if (fallBox()) enter(fallBox(), 0.5);
    for (const level of [1, 0])
        preview().contentWindow.applySpectrum(new Array(8).fill(level), new Array(64).fill(level));
    const barLeft = preview().contentDocument.querySelector("#eq span").style.getPropertyValue("--level");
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
    preview().contentWindow.stopWithoutApp(); // the sample song's bars back to 0
    preview().contentWindow.applySpectrum(rising, new Array(64).fill(0));
    const heights = [...preview().contentDocument.querySelectorAll("#eq span")].map(s =>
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
    const painted = preview().contentWindow.getComputedStyle(
        preview().contentDocument.querySelector("#eq span"),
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
        preview().contentWindow.getComputedStyle(preview().contentDocument.querySelector("#eq span"), "::before");
    if (box("eqColor", "input.hex")) enter(box("eqColor", "input.hex"), "#ff0000");
    choose("eqPeaks", "select", "1");
    preview().contentWindow.applySpectrum(new Array(8).fill(1), new Array(64).fill(1));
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
        const win = preview().contentWindow;
        const drawn = () => preview().contentDocument.querySelector("#wave path").getAttribute("d");
        win.showWave(new Array(256).fill(0));
        r.wavePicked += ` | ${drawn().split("M").length - 1} bars ending at ${drawn().split("V").pop()} / ${waveSaved()}`;
        choose("waveBars", "select", "0");
        win.showWave(new Array(256).fill(0));
        r.wavePicked += ` | solid: ${drawn().endsWith("Z")}`;
    }

    await finish(r);
})();
