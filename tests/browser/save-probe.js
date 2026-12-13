// Runs on editor.html: saves themes the way a person would. run.ps1 plays the app's part (PUT /themes/custom)
(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const errors = [];
    window.addEventListener("error", e => errors.push(e.message));
    window.addEventListener("unhandledrejection", e => errors.push(String(e.reason)));
    window.confirm = () => true;

    const el = id => document.getElementById(id);
    const until = async test => { for (let i = 0; i < 200 && !test(); i++) await sleep(50); };
    const message = () => el("statusUpdate").hidden ? "(hidden)" : el("statusUpdate").textContent;
    const titleBox = () => document.querySelector('.control[data-id="titleSize"] input[type=number]');
    const leaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const setTitle = size => {
        titleBox().value = size;
        titleBox().dispatchEvent(new Event("input"));
        titleBox().dispatchEvent(new Event("change"));
    };
    // the theme is open once its controls are built
    const opened = async name => { await until(() => el("theme").value === name && titleBox()); await sleep(300); };

    // remember what the page sends, and what it's told
    const sent = [];
    let offline = false;
    let listFails = false;
    const realFetch = window.fetch;
    window.fetch = (url, options) => {
        if (listFails && url === "/themes.json") return Promise.reject(new TypeError("offline"));
        if (options?.method !== "PUT") return realFetch(url, options);
        if (offline) return Promise.reject(new TypeError("offline"));
        sent.push(JSON.parse(options.body));
        return realFetch(url, options);
    };
    const press = async (button, name) => {
        if (name !== undefined) el("newThemeName").value = name;
        el("statusUpdate").textContent = "";
        el(button).click();
        await until(() => el("statusUpdate").textContent);
        return message();
    };

    await opened("default");
    const r = { suggested: el("newThemeName").value, saveHiddenAtFirst: el("save").hidden };
    setTitle(40);

    // these three must not save anything, or lose the change
    r.emptyName = await press("saveAs", "   ");
    r.sentForEmptyName = sent.length;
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
    r.afterSaveAs = [el("theme").value, el("save").hidden ? "(hidden)" : el("save").textContent, el("newThemeName").value].join(" / ");
    r.warnsAfterSaving = leaving();

    // Save As again with the same name is refused; Save is what updates it
    setTitle(50);
    r.nameTaken = await press("saveAs", "custom-default");
    sent.length = 0;
    // Save must ignore the name box
    r.saved = await press("save", "some-other-name");
    await opened("custom-default");
    r.sentBySave = JSON.stringify(sent);

    // back on the included theme, the button says what it would replace
    el("theme").value = "default";
    el("theme").dispatchEvent(new Event("change"));
    await opened("default");
    r.includedWithSavedVersion = (el("save").hidden ? "(hidden)" : el("save").textContent) + " / " + el("newThemeName").value;

    // the theme is saved, but the app stops before the list can be reloaded
    listFails = true;
    await press("saveAs", "custom-default-1");
    await sleep(500);
    r.savedButNoList = message();

    r.errors = errors.join("; ");
    await realFetch("/__result", { method: "POST", body: JSON.stringify(r) });
})();