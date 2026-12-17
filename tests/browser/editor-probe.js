// Runs on editor.html: uses the controls the way a person would, then records what the preview shows
(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const errors = [],
        blocked = [];
    window.addEventListener("error", e => errors.push(e.message));
    // the editor runs under the app's security rules here, so anything they'd block shows up
    document.addEventListener("securitypolicyviolation", e => blocked.push(e.violatedDirective));

    const ids = () => [...document.querySelectorAll(".control")].map(c => c.dataset.id);
    const ready = async () => {
        for (let i = 0; i < 300 && !ids().length; i++) await sleep(50);
        await sleep(300);
    };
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

    await ready();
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
    enter(box("title", "input.hex"), "ffb86b");
    r.hexWithoutHash = css("#title", "color");
    enter(box("title", "input.hex"), "banana");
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
    await sleep(800);
    r.warnsAfterCopy = leaving();
    r.copiedTheme = copied.startsWith("/*") && copied.includes("--overlay-width");
    r.copiedChanges = copied.slice(copied.indexOf("/* ===== Theme editor")).replace(/\s+/g, " ").trim();

    document.getElementById("reset").click();
    r.resetAll = title() === start;
    undo.click();
    r.resetAllCanBeUndone = css("#title", "fontSize");

    r.errors = errors.join("; ");
    r.blocked = blocked.join("; ");
    await fetch("/__result", { method: "POST", body: JSON.stringify(r) });
})();
