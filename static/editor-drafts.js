// Auto save: while a theme has unsaved changes, the app keeps a draft of them (see drafts.rs), in case the page
// or the PC closes. Opening the theme again offers it. Saving puts the changes in the theme and removes the draft

let draftWait = 0; // seconds from a change to its draft. 0 when auto save is switched off in Settings
let draftTimer = 0;
let drafting = Promise.resolve(); // the draft being sent

const draftUrl = name => "/drafts/" + encodeURIComponent(name);

// The theme's draft, and how long to wait before making one. Nothing if the app doesn't answer, or on another device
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
    if (!draftWait || draftTimer) return;
    draftTimer = setTimeout(async () => {
        draftTimer = 0;
        const any = Object.keys(changes).length > 0; // Undo can take them all back
        const kept = await sendDraft(any ? JSON.stringify(changes) : "");
        if (kept || !any) return;
        showMessage("Couldn't auto save your changes. Is Now Playing running?");
        planDraft(); // tries again
    }, draftWait * 1000);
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
        if ($("ask").returnValue === "cancel") {
            sendDraft("");
        } else if (draftWait) {
            // the next draft would replace the one just kept
            cancelDraft();
            draftWait = 0;
            showMessage("Your draft is kept. Auto save is paused until you open this theme again.");
        }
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
