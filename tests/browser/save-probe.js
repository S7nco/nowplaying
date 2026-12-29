// Runs on editor.html: saves themes the way a person would. run.ps1 plays the app's part (PUT /themes/custom, POST /themes/custom/name/delete, POST /themes/custom/name/rename)
(async () => {
    const errors = [];
    window.addEventListener("error", e => errors.push(e.message));
    window.addEventListener("unhandledrejection", e => errors.push(String(e.reason)));
    // the browser's own boxes ignore light and dark mode and may be blocked in OBS, so the editor mustn't use them
    window.confirm = window.prompt = () => {
        errors.push("the browser's own box was used");
        return null;
    };

    const el = id => document.getElementById(id);
    // Answers the page's dialog as soon as it opens, by pressing its real buttons, and remembers how it looked
    const pressOk = () => el("askOk").click();
    const pressCancel = () => el("askCancel").click();
    let reply = pressOk;
    let looked = null;
    let answered = 0; // how many questions have been answered
    const realShowModal = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function () {
        realShowModal.call(this);
        this.addEventListener("close", () => answered++, { once: true });
        setTimeout(() => {
            looked = {
                question: el("askText").textContent,
                button: el("askOk").textContent + (el("askOk").classList.contains("danger") ? " (danger)" : ""),
                box: el("askName").hidden ? "no box" : el("askName").value,
                focus: document.activeElement.id,
            };
            reply();
        }, 0);
    };

    // does something that opens the dialog, and waits until it's answered and the page went on
    const asks = async act => {
        const before = answered;
        looked = null;
        act();
        await until("a question and its answer", () => answered > before);
    };
    const message = () => (el("statusUpdate").hidden ? "(hidden)" : el("statusUpdate").textContent);
    const titleBox = () => document.querySelector('.control[data-id="titleSize"] input[type=number]');
    const leaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const setTitle = size => {
        titleBox().value = size;
        titleBox().dispatchEvent(new Event("input"));
        titleBox().dispatchEvent(new Event("change"));
    };

    // waits for a theme that was opened after the last one. Each has a preview of its own ("shown" in editor.js),
    // so the old one, still on screen while the next one loads, doesn't count
    let lastShown = null;
    const opened = async name => {
        await until(`${name} to open`, () => shown !== lastShown && shown === frame && el("theme").value === name);
        lastShown = shown;
    };
    const previews = () => [...document.querySelectorAll("#stage iframe")];
    const visible = () => previews().filter(f => f.style.visibility !== "hidden").length;

    // remember what the page sends, and what it's told
    const sent = [];
    const deletes = [];
    const restores = [];
    // saves and renames in the order they're sent
    const log = [];
    let offline = false;
    let listFails = false;
    let alreadyGone = false;
    // plays the app's part for the drafts (drafts.rs). Auto save is off until its own checks
    const drafts = { wait: 0, kept: {}, sent: [] };
    const realFetch = window.fetch;

    window.fetch = (url, options) => {
        if (url.startsWith("/drafts/")) {
            const name = url.slice("/drafts/".length);
            if (options?.method === "PUT") {
                drafts.sent.push(name + " " + options.body);
                drafts.kept[name] = options.body || null;
                return Promise.resolve(new Response(null, { status: 204 }));
            }
            const changes = drafts.kept[name] ?? null;
            return Promise.resolve(Response.json({ wait: drafts.wait, time: changes && 1699000000, changes }));
        }
        if (listFails && url === "/themes.json") return Promise.reject(new TypeError("offline"));
        if (options?.method === "POST" && url.endsWith("/rename")) {
            log.push("rename " + url + " " + options.body);
            return realFetch(url, options);
        }
        if (options?.method === "POST" && url.endsWith("/restore")) restores.push(url + " " + options.body);
        if (options?.method === "POST" && url.endsWith("/delete")) {
            deletes.push(url);
            // as if another tab deleted it first
            if (alreadyGone)
                return Promise.resolve(new Response("No custom theme called that exists", { status: 404 }));
            return realFetch(url, options);
        }
        if (options?.method !== "PUT") return realFetch(url, options);
        if (offline) return Promise.reject(new TypeError("offline"));
        sent.push(JSON.parse(options.body));
        log.push("save " + JSON.parse(options.body).new_name);
        return realFetch(url, options);
    };

    // the answer for the next dialog: a name to type and OK, or null for Cancel
    const answer = text => {
        reply = () => {
            if (text === null) return pressCancel();
            el("askName").value = text;
            pressOk();
            if (el("ask").open) pressCancel(); // an empty name keeps it open
        };
    };

    // presses a button; Save As and Rename get "name" typed into their dialog
    const press = async (button, name) => {
        if (name !== undefined) answer(name);
        el("statusUpdate").textContent = "";
        el(button).click();
        await until(`a message after ${button}`, () => el("statusUpdate").textContent);
        reply = pressOk;
        return message();
    };

    // the name Save As would suggest, without saving
    const suggestion = async () => {
        reply = pressCancel;
        await asks(() => el("saveAs").click());
        reply = pressOk;
        return looked?.box;
    };

    // Ctrl+S, as a person would press it, on "target" (the page, or the box being typed in)
    const ctrlS = (options = {}, target = document.body) => {
        const e = new KeyboardEvent("keydown", {
            key: "s",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
            ...options,
        });
        target.dispatchEvent(e);
        return e.defaultPrevented;
    };

    await opened("default");
    const r = { saveHiddenAtFirst: el("save").hidden };
    setTitle(40);

    // these three must not save anything, or lose the change
    // an empty name, or only spaces, keeps the box open to fix it (0.5.3 closed it)
    r.emptyName = [];
    for (const typed of ["", "   "]) {
        reply = () => {
            el("askName").value = typed;
            pressOk();
            r.emptyName.push(el("ask").open ? "still open" : "closed");
            if (el("ask").open) pressCancel();
        };
        await asks(() => el("saveAs").click());
    }

    // a name that can't be used says why while it's typed, and OK waits for a better one (0.6.3 closed the box first)
    const typedNames = names => () => {
        r.typedNames ??= [];
        for (const typed of names) {
            el("askName").value = typed;
            el("askName").dispatchEvent(new Event("input"));
            const why = el("askProblem")?.checkVisibility() ? el("askProblem").textContent : "fine";
            r.typedNames.push(`${typed.slice(0, 12)}: ${why}${el("askOk").disabled ? " (no OK)" : ""}`);
        }
        pressCancel();
    };
    reply = typedNames(["my theme", "a".repeat(65), "a".repeat(64), "CON", "Neon", "com10", "my-theme_2", ""]);
    await asks(() => el("saveAs").click());
    reply = pressOk;
    r.emptyName = r.emptyName.join(" / ");
    r.sentForEmptyName = sent.length;

    // Save As asks in the page's own dialog, starting with a free name
    r.suggested = looked?.box;
    r.saveAsAsks = [looked?.question, looked?.button, looked?.focus].join(" / ");
    reply = pressCancel;
    await asks(() => el("saveAs").click());
    reply = pressOk;
    r.saveAsCancelled = sent.length + " / " + el("theme").value;
    r.includedName = await press("saveAs", "neon");
    offline = true;
    r.offline = await press("saveAs", "custom-default");
    offline = false;
    r.changeKept = el("theme").value + " " + titleBox().value + " " + leaving();

    // Save As: a new theme, and the editor switches to it
    sent.length = 0;
    r.savedAs = await press("saveAs", "custom-default");
    await opened("custom-default");
    r.sentBySaveAs = JSON.stringify(sent);

    // the preview really loads the saved theme's own file (0.5.0's first delete route answered 405 for it)
    const themeLink = document.querySelector("#stage iframe").contentDocument.getElementById("theme-link");
    r.customCssLoaded = (themeLink.sheet?.cssRules.length ? "" : "no rules from ") + themeLink.getAttribute("href");
    r.afterSaveAs = [
        el("theme").value,
        el("save").hidden ? "(hidden)" : el("save").textContent,
        await suggestion(),
    ].join(" / ");
    r.warnsAfterSaving = leaving();

    // Export on your own theme keeps its name
    const realClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
        r.exportedOwn = this.download;
    };
    el("export").click();
    await until("the export", () => r.exportedOwn);
    HTMLAnchorElement.prototype.click = realClick;

    // Save As again with the same name is refused; Save is what updates it
    setTitle(50);
    r.nameTaken = await press("saveAs", "custom-default");
    sent.length = 0;
    r.saved = await press("save");
    await opened("custom-default");
    r.sentBySave = JSON.stringify(sent);

    // Ctrl+S on your own theme saves it, with a half-typed value taken first, and no question
    sent.length = 0;
    looked = null;
    titleBox().focus();
    titleBox().value = 52;
    titleBox().dispatchEvent(new Event("input"));
    el("statusUpdate").textContent = "";
    r.ctrlSStopsBrowser = ctrlS({}, titleBox());
    await until("a message after Ctrl+S", () => el("statusUpdate").textContent);
    await opened("custom-default");
    r.ctrlSOwn = JSON.stringify(sent) + " / " + (looked ? "asked" : "no question");

    // Ctrl+S with File > Open showing closes the menus (0.5.3 saved and left them open)
    setTitle(53);
    document.querySelector("[popovertarget=fileMenu]")?.click();
    document.querySelector("[popovertarget=openMenu]")?.click();
    const menusBefore = document.querySelectorAll(".menu:popover-open").length;
    el("statusUpdate").textContent = "";
    ctrlS();
    r.ctrlSClosesMenus = `${menusBefore} open -> ${document.querySelectorAll(".menu:popover-open").length} open`;
    await until("a message after Ctrl+S in a menu", () => el("statusUpdate").textContent);
    await opened("custom-default");

    // held down, or with a question open: nothing more is saved
    sent.length = 0;
    ctrlS({ repeat: true });
    reply = () => {
        r.ctrlSInDialogStopsBrowser = ctrlS({}, el("askName"));
        pressCancel();
    };
    await asks(() => el("rename").click());
    reply = pressOk;
    r.ctrlSRepeatOrDialog = sent.length;

    // Ctrl+Shift+S is Save As
    reply = pressCancel;
    await asks(() => ctrlS({ shiftKey: true }));
    reply = pressOk;
    r.ctrlShiftS = (looked?.question || "no question") + " / " + sent.length;

    // back on the included theme, the button says what it would replace
    el("theme").value = "default";
    el("theme").click();
    await opened("default");
    r.includedWithSavedVersion =
        (el("save").hidden ? "(hidden)" : el("save").textContent) + " / " + (await suggestion());

    // Ctrl+S on an included theme is Save As, never "Replace custom-default"
    sent.length = 0;
    reply = pressCancel;
    await asks(() => ctrlS());
    reply = pressOk;
    r.ctrlSIncluded = (looked?.question || "no question") + " / " + sent.length;

    // the theme is saved, but the app stops before the list can be reloaded
    listFails = true;
    await press("saveAs", "custom-default-1");
    await until("the message about the list", () => message().startsWith("Saved, but"));
    r.savedButNoList = message();

    listFails = false;

    // Switching themes keeps the old view until the new one is ready (0.5.0's editor went blank for a second)
    const choose = name => {
        el("theme").value = name;
        el("theme").click();
    };
    choose("neon");
    await sleep(50);
    const during = [el("controls").children.length > 0, el("controls").inert, previews().length, visible()].join(" / ");
    await opened("neon");
    r.switching = during + " | " + [el("controls").inert, previews().length, visible()].join(" / ");

    // picking another theme before the last one is ready leaves no hidden preview behind
    choose("default");
    await sleep(50);
    choose("neon");
    await opened("neon");
    r.quickSwitch = [previews().length, visible()].join(" / ");

    // Delete: only on custom themes
    const pick = async name => {
        choose(name);
        await opened(name);
    };
    await pick("default");
    r.deleteHiddenOnIncluded = el("delete").disabled && !el("delete").hidden;
    await pick("custom-default");
    r.deleteShownOnCustom = !el("delete").disabled;

    // Leaving with unsaved changes asks first. Cancel stays on the theme and keeps them, OK leaves
    setTitle(46);
    reply = pressCancel;
    await asks(() => choose("neon"));
    r.leaveCancelled = [looked?.button, el("theme").value, titleBox().value].join(" / ");
    reply = pressOk;
    await pick("default");
    r.left = el("theme").value + " / " + leaving();

    // spaces typed into Save As and then cancelled don't stop the next question's OK (0.5.4's Leave and Delete did nothing)
    reply = () => {
        el("askName").value = "   ";
        pressOk();
        pressCancel();
    };
    await asks(() => el("saveAs").click());
    setTitle(47);
    reply = () => {
        pressOk();
        r.okAfterSpaces = el("ask").open ? "OK did nothing" : "left";
        if (el("ask").open) pressCancel();
    };
    await asks(() => choose("neon"));
    reply = pressOk;
    if (r.okAfterSpaces === "left") await opened("neon");
    await pick("custom-default");

    // Cancel: nothing is sent, the theme stays open. The last answer was OK, which must not count again
    reply = pressCancel;
    await asks(() => el("delete").click());
    reply = pressOk;
    r.deleteCancelled = el("theme").value + " / " + deletes.length;
    r.deleteAsks = [looked?.question.includes('"custom-default"'), looked?.button, looked?.box, looked?.focus].join(
        " / ",
    );

    // already deleted somewhere else (404): treated as gone, and the editor moves on
    alreadyGone = true;
    r.alreadyGone = await press("delete");
    await opened("default");
    alreadyGone = false;
    r.alreadyGone += " / " + el("theme").value;

    // a real delete: the theme leaves the list and default opens
    deletes.length = 0;
    await pick("custom-default");
    r.deleted = await press("delete");
    await opened("default");
    const listed = [...el("theme").options].some(o => o.value === "custom-default");
    r.afterDelete = [el("theme").value, listed ? "still listed" : "gone", deletes.join(",")].join(" / ");

    // deleted, but the app stops before the list can be reloaded
    await pick("custom-default-1");
    listFails = true;
    r.deletedButNoList = await press("delete");
    listFails = false;

    // File > Restore: a copy of any theme, also a deleted one
    await pick("default");
    const openCopies = async () => {
        el("backup").replaceChildren();
        document.querySelector("[popovertarget=fileMenu]").click();
        document.querySelector("[popovertarget=restoreMenu]").click();
        await until("the list of copies", () => el("backup").options.length);
    };
    const pickCopy = async value => {
        el("backup").value = value;
        await asks(() => el("backup").click());
    };

    // the list is as tall as its lines: with no copies, 2 themes with 3 copies, and more than fit
    const copyRows = [];
    const appFetch = window.fetch;
    const copiesOf = (theme, count) => ({ theme, times: Array(count).fill(1699000000) });
    for (const all of [[], [copiesOf("a", 2), copiesOf("b", 1)], [copiesOf("a", 20)]]) {
        window.fetch = () => Promise.resolve(Response.json(all));
        await listBackups();
        copyRows.push(el("backup").size);
    }
    window.fetch = appFetch;
    r.copyRows = copyRows.join(" / ");

    await openCopies();
    const groups = [...el("backup").children].map(group => `${group.label}: ${group.children.length}`);
    const dated = [...el("backup").options].every(option => /2023/.test(option.textContent));
    const daysAgo = days => new Date().setDate(new Date().getDate() - days) / 1000;
    r.copyDays = [0, 1, 2].map(days => timeText(daysAgo(days)).replace(/, .*/, "")).join(" / ");
    r.copyDays = r.copyDays.replace(/[^/]*$/, last => (/\d/.test(last) ? " a date" : last));
    r.copies = [groups.join(", "), dated ? "dated" : "no dates", el("backup").value || "nothing picked"].join(" / ");
    setTitle(41);
    reply = pressCancel;
    await pickCopy("gone-theme/1699000000");
    r.restoreAsks = [
        looked.question.includes('"gone-theme"') ? "names it" : looked.question,
        looked.question.includes("unsaved changes will be lost") ? "warns" : "no warning",
        looked.button,
        el("theme").value + " " + titleBox().value,
        restores.length,
    ].join(" / ");
    reply = pressOk;
    await openCopies();
    await pickCopy("gone-theme/1699000000");
    await opened("gone-theme");
    r.restored = [message(), el("theme").value, restores.join(",")].join(" / ");

    // now it's the open theme, so its copies come first, and what it is now would be kept
    await openCopies();
    r.restored += " / first: " + el("backup").children[0].label;
    reply = pressCancel;
    await pickCopy("gone-theme/1699000000");
    r.restored += looked.question.includes("is kept as a copy") ? " / keeps a copy" : " / keeps nothing";
    reply = pressOk;

    // Rename: only on custom themes
    await pick("default");
    r.renameHiddenOnIncluded = el("rename").disabled && !el("rename").hidden;
    await press("saveAs", "taken-name");
    await opened("taken-name");
    await press("saveAs", "rename-me");
    await opened("rename-me");
    r.renameShownOnCustom = !el("rename").disabled;

    // Cancel, an empty name or the same name: nothing is sent
    log.length = 0;
    for (const text of [null, "   ", "rename-me"]) {
        answer(text);
        await asks(() => el("rename").click());
    }
    r.renameCancelled = [el("theme").value, looked?.box, log.length].join(" / ");
    r.renameAsks = [looked?.button, looked?.focus].join(" / ");
    reply = typedNames(["taken-name", "Taken-Name", "rename-me", "new name"]);
    await asks(() => el("rename").click());
    reply = typedNames(["Rename-Me"]);
    await asks(() => el("saveAs").click());
    reply = pressOk;
    r.typedNames = r.typedNames.join(" | ");

    // only the capitals changed: Windows sees the same file name, so nothing is sent (0.5.0's first rename said "already exists")
    r.renameCapitals = [await press("rename", "Rename-Me"), log.length, el("theme").value].join(" / ");

    // a name that's taken: refused, and the theme stays open
    r.renameTaken = (await press("rename", "taken-name")) + " / " + el("theme").value;

    // the changes can't be saved first: nothing is renamed, and they're kept
    setTitle(44);

    // Ctrl+Z in the dialog must not undo the theme changes behind it
    reply = () => {
        el("askName").dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
        pressCancel();
    };
    await asks(() => el("rename").click());
    r.undoInDialog = titleBox().value;
    log.length = 0;
    offline = true;
    r.renameSaveFailed = [await press("rename", "renamed"), log.length, el("theme").value, leaving()].join(" / ");
    offline = false;

    // Copy CSS stops the leaving warning, but the changes still aren't in the file (0.5.0's first rename skipped the save then)
    navigator.clipboard.writeText = async () => {};
    await press("copyCss");
    r.warnsAfterCopy = leaving();

    // the changes are saved first, then the theme moves and opens under its new name
    log.length = 0;
    el("statusUpdate").textContent = "";
    answer("renamed");
    el("rename").click();

    // "enamed", not "Renamed": the message may start with "Saved your changes and renamed"
    await until("the rename", () => message().includes("enamed"));
    await opened("renamed");
    const oldListed = [...el("theme").options].some(o => o.value === "rename-me");
    r.renamed = [message(), el("theme").value, oldListed ? "old still listed" : "old gone", leaving()].join(" / ");
    r.renameLog = log.join(" | ");

    // renamed, but the app stops before the list can be reloaded
    listFails = true;
    answer("renamed-again");
    el("statusUpdate").textContent = "";
    el("rename").click();
    await until("the rename without a list", () => message().startsWith("Renamed"));
    r.renamedButNoList = message();
    listFails = false;

    // Auto save: off so far, so nothing was sent
    r.draftsWhenOff = drafts.sent.length;
    drafts.wait = 0.3; // seconds
    await pick("neon");
    await pick("default");
    const themeSize = titleBox().value;
    el("statusUpdate").textContent = "";

    // two quick changes make one draft, and taking them back removes it
    setTitle(33);
    setTitle(34);
    await until("the draft", () => drafts.sent.length);
    await sleep(400);
    r.draftSent = [drafts.sent.splice(0).join(" + "), message()].join(" / ");
    el("undo").click();
    el("undo").click();
    await until("the draft to be removed", () => drafts.sent.length);
    r.draftUndone = JSON.stringify(drafts.sent.splice(0));

    // left with a draft, it's offered the next time. Esc keeps it, Bring Back uses it, Discard removes it
    setTitle(35);
    await until("the draft with 35", () => drafts.sent.length);
    const reopen = async press => {
        reply = pressOk;
        await pick("neon");
        let cancel = "";
        reply = () => {
            cancel = el("askCancel").textContent;
            press();
        };
        drafts.sent.length = 0;
        await asks(() => choose("default"));
        await opened("default");
        reply = pressOk;
        return [titleBox().value === themeSize ? "the theme's" : titleBox().value, cancel, drafts.sent.length].join(
            " ",
        );
    };
    const escaped = await reopen(() => el("ask").close());
    r.draftAsks = [looked.question.replace(/from .*2023.*\?/, "from (date)?"), looked.button, looked.focus].join(" / ");

    // a change after Esc doesn't write over the kept draft, and Undo doesn't remove it (up to 0.6.8 both did)
    const paused = message();
    setTitle(39);
    await sleep(400);
    el("undo").click();
    await sleep(400);
    r.draftAfterEsc = [paused, drafts.sent.length, drafts.kept.default].join(" / ");

    // a setting the theme no longer has is left out
    drafts.kept.default = JSON.stringify({ ...JSON.parse(drafts.kept.default), noLongerThere: 1 });
    const brought = (await reopen(pressOk)) + (leaving() ? " unsaved" : " saved");
    setTitle(36);
    await until("the draft with 36", () => drafts.sent.length);
    const next = drafts.sent.at(-1);
    el("undo").click();
    el("undo").click();
    const undone = titleBox().value === themeSize ? "undone" : titleBox().value;
    setTitle(37);
    await until("the draft with 37", () => drafts.kept.default.includes("37"));
    const discarded = await reopen(pressCancel);
    r.draftOffered = [escaped, brought, next, undone, discarded, drafts.kept.default ?? "removed"].join(" | ");

    // a save before the time is up: no draft is made afterwards
    drafts.sent.length = 0;
    setTitle(38);
    await press("saveAs", "saved-in-time");
    await opened("saved-in-time");
    await sleep(400);
    r.draftAfterSave = drafts.sent.length;

    // a damaged draft: cut off, or with a value that can't be shown (0.6.7 gave only a script error, and lost rows)
    const rowCount = () => document.querySelectorAll(".control").length;
    await pick("default");
    const allRows = rowCount();
    r.draftDamaged = [];
    for (const damaged of ['{"titleSize":3', '{"titleSize":30,"coverShadow":{}}']) {
        drafts.kept.default = damaged;
        el("statusUpdate").textContent = "";
        const after = await reopen(pressOk);
        r.draftDamaged.push(
            [after, message(), rowCount() === allRows ? "all rows" : rowCount(), leaving()].join(" / "),
        );
    }
    r.draftDamaged = r.draftDamaged.join(" | ");
    drafts.kept = {};

    // Import: a file picked in File > Import
    drafts.wait = 0;
    const pickFile = (name, text) => {
        const files = new DataTransfer();
        files.items.add(new File([text], name));
        el("importFile").files = files.files;
        el("importFile").dispatchEvent(new Event("change"));
    };
    const suggested = [];
    for (const name of ["My Theme (1).css", "neon.css", "Saved-In-Time.css", "\u00e9.css", "con.CSS", "a".repeat(80)]) {
        reply = pressCancel;
        await asks(() => pickFile(name, ":root {}"));
        suggested.push(looked.box.length > 50 ? `${looked.box.length} long` : looked.box);
    }
    r.importNames = suggested.join(", ");
    let asksForFile = "asks for nothing";
    el("importFile").click = () => (asksForFile = "asks for a file");
    el("import").click();
    setTitle(39);
    const importing = async (name, text) => {
        el("statusUpdate").textContent = "";
        pickFile(name, text);
        await until(`a message after importing ${name}`, () => el("statusUpdate").textContent);
        return message();
    };
    reply = pressOk;
    const added = await importing("my import.css", ":root {\n    --title-size: 31px;\n}\n");
    await opened("my-import");
    const asked = `${looked.question} / ${looked.button}`;
    r.imported = [asked, added, el("theme").value, titleBox().value, asksForFile].join(" / ");
    const notCss = await importing("notes.css", "just some text");
    const large = await importing("large.css", " ".repeat(5 * 1024 * 1024 + 1));
    r.importRefused = [notCss, large, el("theme").value].join(" / ");

    r.errors = errors.join("; ");
    await sendResult(r);
})();
