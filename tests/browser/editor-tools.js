// Shared by the editor-... files, which run on editor.html. run.ps1 loads it before each of them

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
const preview = () => document.querySelector("#stage iframe");
const css = (selector, property) =>
    preview().contentWindow.getComputedStyle(preview().contentDocument.querySelector(selector))[property];
const box = (id, selector) => document.querySelector(`.control[data-id="${id}"] ${selector}`);
const enter = (input, value) => {
    input.value = value;
    input.dispatchEvent(new Event("input"));
    input.dispatchEvent(new Event("change"));
};

// opens a theme, and waits until its preview takes the last one's place ("shown" in editor.js)
const opened = async name => {
    const last = shown;
    openTheme(name);
    // up to a minute, since GitHub's computers can be slow
    await until(`${name} to open`, () => shown !== last, 60);
    if (shown === last) throw new Error(`${name} didn't open within a minute`);
};

// a row that isn't there (in a version before 0.6) is skipped
const choose = (id, selector, value) => {
    const field = box(id, selector);
    if (field) enter(field, value);
};
const undoOnce = () => document.getElementById("undo").click();

// the number box of one part of a shadow or border
const shadowBox = (id, name) => document.querySelector(`.control[data-id="${id}-${name}"] input[type=number]`);

// which of these rows are lit up, as changed
const lit = ids =>
    ids
        .map(id => (document.querySelector(`.control[data-id="${id}"]`)?.classList.contains("changed") ? "lit" : "-"))
        .join(" ");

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
        ...cardsOf(id).flatMap(card => (card.matches(".picked") ? [...card.querySelectorAll(".layer-button")] : [])),
        document.querySelector(`.control[data-id="${id}"] .add-item`),
    ].find(b => b?.title.startsWith(name));

// the cover shadow's cards
const pickLayer = i => pickCard("coverShadow-Layer", i);
const layerButton = name => cardButton("coverShadow-Layer", name);
const layerNames = () => cardNames("coverShadow-Layer");
const savedShadow = () => changeBlock().match(/--artwork-shadow: [^;]+/)?.[0] ?? "not saved";
// which rows light up (Layer, blur), the picked layer's blur, and what's saved
const layerNow = () =>
    [
        lit(["coverShadow-Layer", "coverShadow-Shadow blur"]),
        shadowBox("coverShadow", "Shadow blur")?.value,
        savedShadow().replace("--artwork-shadow: ", ""),
    ].join(" | ");

// the background's gradient
const fillBox = name =>
    document.querySelector(`.control[data-id="background-${name}"]:not([hidden]) input[type=number]`);
const fillButton = name => cardButton("background-Gradient", name);

// the parts at the top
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

// ends the page: hands over what it found, with any errors
const finish = r => sendResult({ ...r, errors: errors.join("; "), blocked: blocked.join("; ") });
