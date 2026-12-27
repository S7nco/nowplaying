// Auto save: while a theme has unsaved changes, the app keeps a draft of them (see drafts.rs), in case the page
// or the PC closes. Opening the theme again offers it. Saving puts the changes in the theme and removes the draft

let autosave = 0; // minutes between auto saves, from Settings. 0 is off
let draftTimer = 0;
let drafting = Promise.resolve(); // the draft being sent

const draftUrl = name => "/drafts/" + encodeURIComponent(name);

// The theme's draft, and how often to auto save. Nothing if the app doesn't answer, or on another device
async function readDraft(name) {
    try {
        const res = await fetch(draftUrl(name), { cache: "no-store" });
        return res.ok ? await res.json() : {};
    } catch {
        return {};
    }
}

// Sends the open theme's changes as text, or nothing to remove its draft. True if it worked
function sendDraft(text) {
    drafting = fetch(draftUrl(theme), { method: "PUT", body: text }).then(
        res => res.ok,
        () => false,
    );
    return drafting;
}

// After a change: auto saves once the time is up, with everything changed until then
function planDraft() {
    if (!autosave || draftTimer) return;
    draftTimer = setTimeout(async () => {
        draftTimer = 0;
        const any = Object.keys(changes).length > 0; // Undo can take them all back
        const kept = await sendDraft(any ? JSON.stringify(changes) : "");
        if (!any) return;
        if (kept) {
            showMessage("Auto saved a draft. Use Save to put your changes in the theme.");
        } else {
            showMessage("Couldn't auto save your changes. Is Now Playing running?");
            planDraft();
        }
    }, autosave * 60000);
}

function cancelDraft() {
    clearTimeout(draftTimer);
    draftTimer = 0;
}

// Asks whether to bring back the draft of the theme that just opened. Esc keeps it for the next time
async function offerDraft(time, text) {
    const mine = frame;
    if ($("ask").open) await new Promise(done => $("ask").addEventListener("close", done, { once: true }));
    if (frame !== mine) return; // another theme was opened meanwhile
    const answer = ask(`Bring back your unsaved changes to "${theme}" from ${timeText(time)}?`, "Bring Back");
    $("askCancel").textContent = "Discard";
    $("askOk").focus(); // not on Discard, or Enter would throw the work away
    if (!(await answer)) {
        if ($("ask").returnValue === "cancel") sendDraft("");
        return;
    }
    const before = changes;
    try {
        changes = JSON.parse(text);
        applyAll();
        buildControls(themeText);
    } catch {
        // cut off, or with a value that can't be shown: the theme as it is, with all its settings
        changes = before;
        applyAll();
        buildControls(themeText);
        showMessage("Couldn't bring back the draft, because its file is damaged. Discard removes it.");
        return;
    }
    past.push(before);
    copied = false;
    // settings the theme no longer has, if its file was changed since
    for (const id of Object.keys(changes)) if (!rows.has(id)) delete changes[id];
    updateButtons();
}
