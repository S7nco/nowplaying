// Theme editor page script (editor.html)
// The preview is the real overlay in a frame. Changes are set as CSS variables on it,
// and "Copy CSS" gives the theme with those variables added at the end

// ============================================================
// State: the changes made, and the history for Undo and Redo
// ============================================================
let themes = [];
let controls = CONTROLS; // this theme's: the standard ones and its own colors
let theme = ""; // the theme being edited
let changes = {}; // control id -> value, only for what was changed
let comparing = false; // true while Compare is held: the preview shows the theme without the changes
let past = [];
let future = [];
let copied = true; // false once there are changes that weren't copied or saved
let frame = null;
let shown = null; // the preview on screen; frame is the newest, which may still be loading
let themeText = ""; // the theme's CSS file, for the comments beside its own colors
let builtState = ""; // what decided which controls show, when they were made (see controlState)
let keptRows = new Set(); // controls that only show because they were changed: their part is switched off
const rows = new Map(); // control id -> its row on the page
const parts = new Map(); // the part's name -> its button at the top and the section with its settings
let openPart = GROUPS[0]; // the part and the setting that were opened last, to show them again on the next theme
let openSetting = "";
let newItems = Date.now(); // counts up for each list item (shadow layer) added, so its id is new, also beside a draft's

const $ = id => document.getElementById(id);
const capital = text => text.replace(/^./, c => c.toUpperCase());

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// One step that Undo can take back. "before" is what the changes were before it
function record(before) {
    if (same(before, changes)) return;
    past.push(before);
    future = [];
    copied = false;
    updateButtons();
    planDraft();
}

function goTo(state) {
    changes = state;
    copied = false;
    $("output").hidden = true;
    applyAll();
    showValues();
    updateButtons();
    planDraft();
}

function undo() {
    if (!past.length) return;
    future.push(changes);
    goTo(past.pop());
}

function redo() {
    if (!future.length) return;
    past.push(changes);
    goTo(future.pop());
}

function updateButtons() {
    $("undo").disabled = !past.length;
    $("redo").disabled = !future.length;
    $("reset").disabled = !Object.keys(changes).length;
    $("compare").disabled = !Object.keys(changes).length;
    rows.forEach((row, id) => {
        const changed = part => {
            if (!(id in changes)) return false;
            // no part (a simple control), or a gradient that a picked color replaced: the whole control counts
            if (!part || row.gradient) return true;
            return !same(row.partOf(changes[id], part), row.partOf(row.original, part));
        };
        row.classList.toggle("changed", changed(row.partName));
        row.extras?.forEach(extra => extra.classList.toggle("changed", changed(extra.partName)));
        if (!row.fold) return;
        row.fold?.classList.toggle("changed", id in changes);
        // a gradient the controls can't show has no colors to count
        const gradient = row.gradient && !(id in changes);
        row.now.textContent = gradient ? "Gradient" : inShort(row.type, changes[id] ?? row.original);
    });
    // a dot on the parts with changes, since only one part shows at a time
    parts.forEach(({ button }, name) => {
        const changed = controls.some(c => c.group === name && c.id in changes);
        button.classList.toggle("changed", changed);
    });
}

const unsaved = () => !copied && Object.keys(changes).length > 0;

function showMessage(text) {
    $("statusUpdate").textContent = text;
    $("statusUpdate").hidden = !text;
}

function saveTarget(name) {
    const customNames = themes.find(t => t.name === "custom")?.themes || [];
    if (customNames.includes(name)) return name;
    if (customNames.includes("custom-" + name)) return "custom-" + name;
    return null;
}

// ============================================================
// The changes, shown on the preview
// ============================================================
// The variables, set on the preview
function applyAll() {
    const root = frame?.contentDocument?.documentElement;
    const shown = comparing ? {} : changes;
    if (!root) return;
    for (const control of controls) {
        for (const name of control.vars) {
            if (control.id in shown) root.style.setProperty(name, cssValue(control, shown[control.id]));
            else root.style.removeProperty(name);
        }
    }
    frame.contentWindow.applyParts?.();
    if (!comparing) rebuildIfSwitched();
    frame.contentWindow.remeasureMarquees?.();
    fit();
}

// What decides which controls show: the parts switched on and off, and the controls kept only for their change
function controlState() {
    return `${partsNow()} / ${[...keptRows].filter(id => id in changes).join(", ")}`;
}

// A part switched on or off changes which settings work, so they're found again: just after the change,
// not in the middle of it. Not while Compare is held, as letting go brings the same parts back
function rebuildIfSwitched() {
    const mine = frame;
    if (mine !== shown || controlState() === builtState) return;
    setTimeout(() => {
        if (frame === mine && shown === mine && controlState() !== builtState) buildControls(themeText);
    });
}

// The parts the preview has switched on and off
function partsNow() {
    const overlay = frame.contentDocument.getElementById("overlay");
    return `${overlay.dataset.show ?? ""} | ${overlay.dataset.hide ?? ""}`;
}

// ============================================================
// Which controls does the theme respond to?
// ============================================================
const BOX = [
    "width",
    "height",
    "padding-top",
    "padding-left",
    "background-color",
    "background-image",
    "border-top-left-radius",
    "border-top-width",
    "border-top-color",
    "box-shadow",
    "filter",
    "opacity",
    "fill",
    "stroke",
];
const TEXT = [
    "color",
    "font-family",
    "font-size",
    "letter-spacing",
    "font-weight",
    "text-transform",
    "text-align",
    "text-shadow",
];

function snapshot(doc) {
    const out = [];
    for (const node of [doc.documentElement, doc.body, ...doc.body.querySelectorAll("*")]) {
        if (
            node.tagName === "SCRIPT" ||
            (node !== doc.documentElement && !node.checkVisibility({ visibilityProperty: true }))
        )
            continue;
        const hasText = [...node.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
        for (const pseudo of [null, "::before", "::after"]) {
            const cs = doc.defaultView.getComputedStyle(node, pseudo);
            if (pseudo && (cs.content === "none" || cs.content === "normal" || cs.display === "none")) continue;
            const props = (pseudo ? cs.content !== '""' : hasText) ? [...BOX, ...TEXT] : BOX;
            out.push(props.map(p => cs.getPropertyValue(p)).join("|"));
        }
    }
    return out.join("\n");
}

function workingControls(doc, list) {
    const sheet = doc.styleSheets[0];
    // nothing may move or fade while comparing
    const at = sheet.insertRule(
        "*, *::before, *::after { animation: none !important; transition: none !important }",
        sheet.cssRules.length,
    );
    const root = doc.documentElement;

    // a part switched on or off only shows once the overlay has looked at its switches again
    const switched = name => name.startsWith("--show-") && doc.defaultView.applyParts?.();

    // whether the preview looks different between the control's trial values
    const tried = control =>
        control.vars.some(name => {
            const trials =
                control.trials ??
                (control.type === "choice"
                    ? control.options.slice(0, 2).map(([value]) => value)
                    : TRIALS[control.type]);
            // a switch that was changed is back as it was after its trials, for the settings tried after it
            const was = root.style.getPropertyValue(name);
            const looks = trials.map(value => {
                root.style.setProperty(name, value);
                switched(name);
                return snapshot(doc);
            });
            if (was) root.style.setProperty(name, was);
            else root.style.removeProperty(name);
            switched(name);
            return looks.some(look => look !== looks[0]);
        });

    keptRows = new Set();
    const works = list.filter(control => {
        const working = control.when ? control.when(doc) : tried(control);
        // a setting that was changed stays, even if its part was switched off since
        if (!working && control.id in changes) keptRows.add(control.id);
        return working || control.id in changes;
    });
    sheet.deleteRule(at);
    return works;
}

// ================================================================
// The controls on the page
// ================================================================

// Each control shows the changed value, or the theme's own
function showValues() {
    rows.forEach((row, id) => row.show(id in changes ? changes[id] : row.original));
}

// Shows one part's settings, and hides the others
function showPart(name) {
    parts.forEach(({ button, section }, part) => {
        button.classList.toggle("on", part === name);
        button.setAttribute("aria-pressed", part === name);
        section.hidden = part !== name;
    });
}

// Makes the controls for the theme in the preview. Runs when a theme opens, and again when a part is switched on or off
function buildControls(text) {
    const doc = frame.contentDocument;
    themeText = text;

    // the theme as it is, with only the parts switched on or off as changed: what's tried to see which settings
    // work. applyAll puts the other changes back at the end
    for (const control of controls) {
        for (const name of control.vars)
            if (!name.startsWith("--show-")) doc.documentElement.style.removeProperty(name);
    }

    // the theme's own values are already known for the rows there were (a switched part would change some)
    const known = new Map(rows);
    const focused = document.activeElement?.closest(".control")?.dataset.id;
    const later = conditionalVars(doc);
    rows.clear();
    $("controls").replaceChildren();
    $("controls").inert = false;
    const all = [...CONTROLS, ...themeColors(doc, text)]
        .map(c => (c.type !== "size" ? c : { ...c, vars: [...new Set(c.vars.map(name => ownVar(doc, name)))] }))
        .map(c =>
            c.vars.some(name => later.has(name)) ? { ...c, hint: "The theme also sets this at some sizes" } : c,
        );
    controls = workingControls(doc, all)
        // by part, with the settings that open to several rows last
        .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || severalRows(a) - severalRows(b))
        // a see-through color, like the bar track's, stays as see-through when changed
        .map(c =>
            c.type !== "color" || c.alpha ? c : { ...c, keepAlpha: c.keepAlpha ?? (readColor(c.read(doc)).alpha || 1) },
        );
    $("replayPopup").disabled = variable("--popup")(doc) !== "1";
    parts.clear();
    const bar = el("div", { className: "parts" });
    $("controls").append(bar);
    for (const control of controls) {
        const name = control.group;
        if (!parts.has(name)) {
            const button = el("button", { className: "part-button" }, name);
            button.addEventListener("click", () => {
                openPart = name;
                showPart(name);
            });
            const section = el("div");
            parts.set(name, { button, section });
            bar.append(button);
            $("controls").append(section);
        }
        const { section } = parts.get(name);
        const row = makeRow(control);
        const before = known.get(control.id);
        row.original = before ? before.original : themeValue(control);
        if (control.type === "fill") {
            const css = control.read(doc);
            row.gradient = before ? before.gradient : css.image.includes("gradient") && !readGradient(css);
        }
        rows.set(control.id, row);
        if (row.extras) {
            row.type = control.type;
            row.now = el("span", { className: "fold-now" });
            const fold = el(
                "details",
                { name: "setting", open: control.id === openSetting },
                el(
                    "summary",
                    { className: "fold-name", title: note(control.about, control.vars) },
                    shortLabel(control),
                    row.now,
                ),
            );
            fold.addEventListener("toggle", () => {
                if (fold.open) openSetting = control.id;
                else if (openSetting === control.id) openSetting = "";
            });
            fold.append(...(row.inFold ?? [row, ...row.extras]));
            row.fold = fold;
            section.append(fold);
        } else {
            section.append(row);
        }
    }
    // a theme without that part shows its first one
    showPart(parts.has(openPart) ? openPart : controls[0]?.group);
    showValues();
    updateButtons();
    applyAll();
    builtState = controlState();
    // the switch just changed (or another setting) keeps the focus
    if (focused) rows.get(focused)?.querySelector("select, input")?.focus();
}

// ===============================================================
// Preview
// ===============================================================

// Scales the frame so the whole overlay fits the stage, never larger than real size
function fit() {
    const overlay = frame?.contentDocument?.getElementById("overlay");
    if (!overlay) return;
    const r = overlay.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const stage = $("stage");
    const scale = Math.min((stage.clientWidth - 24) / r.width, (stage.clientHeight - 24) / r.height, 1);
    const x = (stage.clientWidth - r.width * scale) / 2 - r.left * scale;
    const y = (stage.clientHeight - r.height * scale) / 2 - r.top * scale;
    frame.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    $("size").textContent = `OBS size: ${Math.ceil(r.width + r.left * 2)}×${Math.ceil(r.height + r.top * 2)}`;
}

function openTheme(name) {
    theme = name;
    const target = saveTarget(name);
    changes = {};
    past = [];
    future = [];
    copied = true;
    cancelDraft();
    rows.clear();
    $("controls").inert = true;
    $("output").hidden = true;
    $("theme").value = name;
    $("themeName").textContent = name;
    $("themeKind").textContent = target === name ? "custom" : "included";
    $("save").hidden = !target;
    $("save").textContent = target === name ? "Save" : `Replace ${target}`;
    $("delete").disabled = target !== name;
    $("rename").disabled = target !== name;
    history.replaceState(null, "", "#" + name);
    updateButtons();

    // the theme's file, for the comments beside its settings (empty if it can't be read)
    const cssText = fetch(themeHref(name), { cache: "no-store" })
        .then(r => (r.ok ? r.text() : ""))
        .catch(() => "");
    const draft = readDraft(name);

    if (frame && frame !== shown) frame.remove();
    const mine = (frame = el("iframe", {
        src: `overlay.html?theme=${encodeURIComponent(name)}&bg=transparent&preview=1`,
    }));
    mine.style.visibility = "hidden";
    mine.addEventListener(
        "load",
        () => {
            const win = mine.contentWindow;
            const ready = () => {
                // give the cover and fonts a moment, then see what the theme responds to
                setTimeout(async () => {
                    const text = await cssText;
                    const { wait = 0, time, changes: kept } = await draft;
                    if (frame !== mine) return; // another theme was picked meanwhile
                    // check against the full sample, as a live stream has no progress bar to find
                    // Your own song comes back with the next update
                    draftWait = wait;
                    win.applyNowPlaying({}); // no song, so the overlay shows its sample
                    buildControls(text);
                    shown?.remove();
                    shown = mine;
                    mine.style.visibility = "";
                    new win.ResizeObserver(fit).observe(win.document.getElementById("overlay"));
                    fit();
                    if (kept) offerDraft(time, kept);
                }, 500);
            };
            if (win.overlayReady) ready();
            else win.addEventListener("overlay-ready", ready, { once: true });
        },
        { once: true },
    );
    $("stage").append(mine);
}

// ============================================================
// Copy CSS and Save: the theme, with the changes in one marked block at the end
// ============================================================
function changeBlock() {
    const lines = [];
    for (const control of controls) {
        if (!(control.id in changes)) continue;
        for (const name of control.vars) lines.push(`    ${name}: ${cssValue(control, changes[control.id])};`);
    }
    return `/* ===== Theme editor changes ===== */\n:root {\n${lines.join("\n")}\n}\n/* ===== End of editor changes ===== */\n`;
}

function themeHref(name) {
    const folder = themes.find(f => f.themes.includes(name)).name;
    return `themes/${folder}/${name}.css`;
}

async function themeCss() {
    const res = await fetch(themeHref(theme), { cache: "no-store" });
    if (!res.ok) throw new Error("couldn't read the theme");
    const base = (await res.text()).trimEnd();
    return Object.keys(changes).length ? `${base}\n\n${changeBlock()}` : base + "\n";
}

async function copyCss() {
    let text;
    try {
        text = await themeCss();
    } catch (e) {
        showMessage("Couldn't read the theme. Is Now Playing running?");
        return;
    }
    const box = $("output");
    box.value = text;
    box.hidden = false;
    let worked = false;
    try {
        await navigator.clipboard.writeText(text);
        worked = true;
    } catch (e) {
        box.select(); // another device over plain http has no clipboard API
        worked = document.execCommand("copy");
    }
    if (worked) copied = true;
    showMessage(worked ? "Copied to the clipboard." : "Couldn't copy. Select the text below and press Ctrl+C.");
}

// Export: downloads the theme as a .css file, with the changes at the end.
async function exportTheme() {
    let text;
    try {
        text = await themeCss();
    } catch (e) {
        showMessage("Couldn't read the theme. Is Now Playing running?");
        return;
    }
    const fileName = (saveTarget(theme) === theme ? theme : "custom-" + theme) + ".css";
    const file = new Blob([text], { type: "text/css" });
    const link = el("a", { href: URL.createObjectURL(file), download: fileName });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    showMessage(`Exported ${fileName}.`);
    copied = true;
}

function suggestName(name) {
    const customNames = themes.find(t => t.name === "custom")?.themes || [];
    const base = customNames.includes(name) ? name : "custom-" + name;
    let newName = base;
    let i = 1;
    while (customNames.includes(newName)) {
        newName = `${base}-${i++}`;
    }
    return newName;
}

// Why a new theme can't have this name, or "" if it can. The app checks again when it saves (editor.rs)
function nameProblem(name) {
    if (!name) return ""; // OK asks for one
    if (!/^[A-Za-z0-9_-]+$/.test(name)) return "Use only letters, numbers, - and _.";
    if (name.length > 64) return "Use 64 characters or fewer.";
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) return "Windows keeps this name for itself.";
    const folder = themes.find(f => f.themes.some(t => t.toLowerCase() === name.toLowerCase()));
    if (!folder) return "";
    return folder.name === "custom" ? "You already have a theme with this name." : "An included theme has this name.";
}

async function saveTheme(name, overwrite) {
    // a draft sent now could arrive after the save, and stay
    cancelDraft();
    await drafting;
    const values = {};
    for (const control of controls) {
        if (!(control.id in changes)) continue;
        for (const variable of control.vars) {
            values[variable] = cssValue(control, changes[control.id]);
        }
    }
    let saved = false;
    try {
        const res = await fetch("/themes/custom", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ base: theme, new_name: name, overwrite: overwrite, changes: values }),
        });
        if (res.ok) {
            saved = true;
            showMessage(`Saved. You're now editing ${name}.`);
            copied = true;
            await loadThemes();
            openTheme(name);
        } else if (res.status === 409) {
            showMessage("A theme with that name already exists.");
        } else {
            const message = await res.text();
            showMessage(`Couldn't save the theme. ${message}`);
        }
    } catch {
        showMessage(
            saved
                ? "Saved, but the theme list couldn't be reloaded. Refresh the page."
                : "Couldn't reach Now Playing. Is it running?",
        );
    }
    if (!saved) planDraft();
    return saved;
}

async function saveAs() {
    if (!(await ask("Save as a new theme named:", "Save", suggestName(theme), nameProblem))) return;
    const name = $("askName").value.trim();
    if (!name) {
        showMessage("Enter a name for the new theme.");
        return;
    }
    await saveTheme(name, false);
}

async function save() {
    const name = saveTarget(theme);
    await saveTheme(name, true);
}

// ============================================================
// Delete Theme
// ============================================================
async function deleteTheme() {
    const name = theme;
    if (
        !(await ask(
            `Delete the theme "${name}"? File > Restore can bring it back. OBS sources using it will show the plain style.`,
            "Delete",
        ))
    )
        return;
    let deleted = false;
    try {
        const res = await fetch("/themes/custom/" + encodeURIComponent(name) + "/delete", { method: "POST" });
        if (res.ok || res.status === 404) {
            deleted = true;
            showMessage(`Deleted ${name}.`);
            await loadThemes();
            const all = themes.flatMap(f => f.themes);
            openTheme(all.find(t => t === "default") || all[0]);
        } else {
            const message = await res.text();
            showMessage(`Couldn't delete the theme. ${message}`);
        }
    } catch {
        showMessage(
            deleted
                ? "Deleted, but the theme list couldn't be reloaded. Refresh the page."
                : "Couldn't reach Now Playing. Is it running?",
        );
    }
}

// ============================================================
// Rename saved theme
// ============================================================
async function renameTheme() {
    const oldName = theme;
    let renamed = false;
    // its own name is no problem: that changes nothing
    const problem = name => (name.toLowerCase() === oldName.toLowerCase() ? "" : nameProblem(name));
    if (!(await ask(`Rename "${oldName}" to:`, "Rename", oldName, problem))) return;
    const newName = $("askName").value.trim();
    if (!newName || newName === oldName) return;
    // Windows sees "Blue" and "blue" as the same file name, so a rename that only changes capitals can't work
    if (newName.toLowerCase() === oldName.toLowerCase()) {
        showMessage("Only the capitals changed. Windows treats those as the same name, so pick a different name.");
        return;
    }
    const hadChanges = Object.keys(changes).length > 0;
    if (hadChanges && !(await saveTheme(oldName, true))) return;
    try {
        const res = await fetch("/themes/custom/" + encodeURIComponent(oldName) + "/rename", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ new_name: newName }),
        });
        if (res.ok) {
            renamed = true;
            showMessage(
                hadChanges
                    ? `Saved your changes and renamed ${oldName} to ${newName}.`
                    : `Renamed ${oldName} to ${newName}.`,
            );
            await loadThemes();
            openTheme(newName);
        } else {
            const message = await res.text();
            showMessage(`Couldn't rename the theme. ${message}`);
        }
    } catch {
        showMessage(
            renamed
                ? "Renamed, but the theme list couldn't be reloaded. Refresh the page."
                : "Couldn't reach Now Playing. Is it running?",
        );
    }
}

// ============================================================
// Restore: brings back a copy from before a save or a delete (see backups.rs)
// ============================================================
// "today, 4:13 PM", "yesterday, 9:05 AM", or with the date: "Dec 11, 2026, 8:40 AM"
function timeText(time) {
    const at = new Date(time * 1000);
    const clock = at.toLocaleTimeString([], { timeStyle: "short" });
    const day = new Date(); // today
    if (at.toDateString() === day.toDateString()) return `today, ${clock}`;
    day.setDate(day.getDate() - 1);
    if (at.toDateString() === day.toDateString()) return `yesterday, ${clock}`;
    return at.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

const isCustom = name =>
    themes.some(f => f.name === "custom" && f.themes.some(t => t.toLowerCase() === name.toLowerCase()));

// Fills File > Restore: the copies of the theme that's open first, then the other themes'
async function listBackups() {
    const line = text => el("option", { disabled: true }, text);
    let groups;
    try {
        const res = await fetch("/backups", { cache: "no-store" });
        const all = await res.json();
        all.sort((a, b) => (b.theme === theme) - (a.theme === theme));
        groups = all.map(({ theme: name, times }) =>
            el(
                "optgroup",
                { label: isCustom(name) ? name : `Deleted: ${name}` },
                ...times.map(time => el("option", { value: `${name}/${time}` }, capital(timeText(time)))),
            ),
        );
        if (!all.length) groups = [line("No copies yet")];
    } catch {
        groups = [line("Couldn't load the copies")];
    }
    $("backup").replaceChildren(...groups);
    // as tall as its lines, up to 12. With 1 it would turn into a dropdown
    $("backup").size = Math.min(12, Math.max(2, $("backup").querySelectorAll("*").length));
    $("backup").value = ""; // nothing picked yet
}

async function restoreTheme() {
    const [name, time] = $("backup").value.split("/");
    $("backup").value = "";
    if (!time) return;
    const kept = isCustom(name) ? " The version you have now is kept as a copy." : "";
    const lost = unsaved() ? " Your unsaved changes will be lost." : "";
    if (!(await ask(`Bring back "${name}" from ${timeText(time)}?${kept}${lost}`, "Restore"))) return;
    let restored = false;
    try {
        const res = await fetch("/backups/" + encodeURIComponent(name) + "/restore", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ time: Number(time) }),
        });
        if (res.ok) {
            restored = true;
            showMessage(`Restored ${name} from ${timeText(time)}.`);
            await loadThemes();
            const all = themes.flatMap(f => f.themes);
            openTheme(all.find(t => t.toLowerCase() === name.toLowerCase()));
        } else {
            const message = await res.text();
            showMessage(`Couldn't restore the theme. ${message}`);
        }
    } catch {
        showMessage(
            restored
                ? "Restored, but the theme list couldn't be reloaded. Refresh the page."
                : "Couldn't reach Now Playing. Is it running?",
        );
    }
}

// ============================================================
// Import: adds a theme from a .css file, such as one from Export
// ============================================================
// A free name like the file's: "My Theme (1).css" gives My-Theme-1
function importName(fileName) {
    const base =
        fileName
            .replace(/\.css$/i, "")
            .replace(/[^A-Za-z0-9_-]+/g, "-") // what a name can't have
            .replace(/^-+|-+$/g, "")
            .slice(0, 60) || "imported";
    let newFile = base;
    let i = 1;
    while (nameProblem(newFile)) {
        newFile = `${base}-${i++}`;
    }
    return newFile;
}

async function importTheme() {
    const file = $("importFile").files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
        showMessage("Couldn't import the theme. The file is larger than 5 MB.");
        return;
    }
    const lost = unsaved() ? "Your unsaved changes will be lost. " : "";
    if (!(await ask(`${lost}Import as a new theme named:`, "Import", importName(file.name), nameProblem))) return;
    const name = $("askName").value.trim();
    let imported = false;
    try {
        const css = await file.text();
        const res = await fetch("/themes/custom/" + encodeURIComponent(name) + "/import", {
            method: "POST",
            body: css,
        });
        if (res.ok) {
            imported = true;
            showMessage(`Imported ${name}.`);
            await loadThemes();
            openTheme(name);
        } else {
            const message = await res.text();
            showMessage(`Couldn't import the theme. ${message}`);
        }
    } catch {
        showMessage(
            imported
                ? "Imported, but the theme list couldn't be reloaded. Refresh the page."
                : "Couldn't reach Now Playing. Is it running?",
        );
    }
}

// ==============================
// Dialog Box
// ==============================
// Asks a question in the page's own dialog. True for OK, false for Cancel or Esc.
// With a name, it also shows a text box that starts with it, and "problem" says what's wrong with a typed one
function ask(question, okLabel, name, problem) {
    const dialog = $("ask");
    const naming = name !== undefined;
    dialog.returnValue = "";
    $("askText").textContent = question;
    $("askOk").textContent = okLabel;
    $("askCancel").textContent = "Cancel";
    const danger = okLabel === "Delete";
    $("askOk").classList.toggle("danger", danger);
    $("askOk").classList.toggle("primary", !danger);
    $("askName").hidden = !naming;
    $("askName").required = naming;
    $("askName").disabled = !naming;
    if (naming) $("askName").value = name;
    const check = () => {
        const wrong = naming ? problem($("askName").value.trim()) : "";
        $("askProblem").textContent = wrong;
        $("askOk").disabled = wrong !== "";
    };
    $("askName").oninput = check;
    check();
    return new Promise(resolve => {
        dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true });
        dialog.showModal();
        if (naming) $("askName").select();
        else $("askCancel").focus();
    });
}

// ==============================
// Refresh theme list
// ==============================
async function loadThemes() {
    const res = await fetch("/themes.json", { cache: "no-store" });
    themes = await res.json();
    $("theme").replaceChildren();
    for (const folder of themes) {
        $("theme").append(
            el("optgroup", { label: folder.name }, ...folder.themes.map(t => el("option", { value: t }, t))),
        );
    }
}

// ==============================
// Start
// ==============================
$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);
$("reset").addEventListener("click", () => {
    const was = changes;
    changes = {};
    record(was);
    applyAll();
    showValues();
    updateButtons();
});
$("copyCss").addEventListener("click", copyCss);
$("saveAs").addEventListener("click", saveAs);
$("save").addEventListener("click", save);
$("delete").addEventListener("click", deleteTheme);
$("rename").addEventListener("click", renameTheme);
$("askCancel").addEventListener("click", () => $("ask").close("cancel")); // Esc closes it with ""
$("export").addEventListener("click", exportTheme);
$("import").addEventListener("click", () => {
    $("importFile").value = ""; // so the same file can be picked again
    $("importFile").click();
});
$("importFile").addEventListener("change", importTheme);

// Compare: while held, the preview shows the theme without the changes
function compare(on) {
    if (on && $("compare").disabled) return;
    if (comparing === on) return;
    comparing = on;
    $("compare").classList.toggle("on", on);
    applyAll();
}

// File > Open and Restore: the arrow keys only move the highlight. A click or Enter picks it
async function pickTheme() {
    if ($("theme").value === theme) return;
    if (unsaved() && !(await ask("Leave this theme? Your changes haven't been saved.", "Leave"))) {
        $("theme").value = theme;
        return;
    }
    openTheme($("theme").value);
}
for (const [id, pick] of [
    ["theme", pickTheme],
    ["backup", restoreTheme],
]) {
    $(id).addEventListener("click", pick);
    $(id).addEventListener("keydown", e => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        $("fileMenu").hidePopover();
        pick();
    });
}
// opening File > Open again highlights the theme that's open, not one arrowed to and left
$("openMenu").addEventListener("beforetoggle", e => {
    if (e.newState === "open") $("theme").value = theme;
});
$("restoreMenu").addEventListener("beforetoggle", e => {
    if (e.newState === "open") listBackups();
});

$("compare").addEventListener("pointerdown", () => compare(true));
$("compare").addEventListener("keydown", e => {
    if (e.key === " " || e.key === "Enter") compare(true);
});
for (const type of ["pointerup", "pointerleave", "pointercancel", "keyup", "blur"])
    $("compare").addEventListener(type, () => compare(false));

// The File, Edit and Preview menus: open under their button, and close when an item is picked
document.querySelectorAll(".menu").forEach(menu => {
    const button = document.querySelector(`[popovertarget="${menu.id}"]`);

    menu.addEventListener("beforetoggle", e => {
        if (e.newState !== "open") return;
        const r = button.getBoundingClientRect();
        const inside = button.closest(".menu"); // a menu in a menu opens beside its item
        menu.style.left = (inside ? r.right + 4 : r.left) + "px";
        menu.style.top = (inside ? r.top : r.bottom + 4) + "px";
    });
    menu.addEventListener("click", e => {
        if (!e.target.closest(".sw, [popovertarget]")) {
            menu.hidePopover?.();
        }
    });
});

// the menus don't move along when the page scrolls, so they close
document.body.addEventListener("scroll", () => {
    document.querySelectorAll(".menu:popover-open").forEach(menu => menu.hidePopover());
});

// plays the popup again in the preview (the menu closes itself, like any item)
$("replayPopup").addEventListener("click", () => frame.contentWindow.replayPopup?.());

document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if ($("ask").open || e.repeat) return;
        document.activeElement.blur();
        document.querySelectorAll(".menu:popover-open").forEach(menu => menu.hidePopover());
        if (saveTarget(theme) === theme && !e.shiftKey) save();
        else saveAs();
        return;
    }
    if ($("ask").open) return;
    if (!e.ctrlKey && !e.metaKey) return;
    if (e.target.dataset?.typing) return; // a box being typed in undoes its own typing
    const key = e.key.toLowerCase();
    if (key === "z" && !e.shiftKey) undo();
    else if (key === "y" || (key === "z" && e.shiftKey)) redo();
    else return;
    e.preventDefault();
});

// closing or leaving with changes that weren't copied or saved
window.addEventListener("beforeunload", e => {
    if (unsaved()) e.preventDefault();
});

window.addEventListener("resize", fit);

loadThemes()
    .then(() => {
        const all = themes.flatMap(f => f.themes);
        const asked = decodeURIComponent(location.hash.slice(1)).toLowerCase(); // editor.html#name
        openTheme(all.find(t => t.toLowerCase() === asked) || all.find(t => t === "default") || all[0]);
    })
    .catch(() => {
        showMessage("Couldn't load the theme list. Is Now Playing running?");
    });
