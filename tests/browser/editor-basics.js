// Runs on editor.html?basics: Undo, Copy CSS, Export, Compare, the menus and File > Open
(async () => {
    const title = () => css("#title", "color") + " " + css("#title", "fontSize");
    const key = k => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, ctrlKey: true, bubbles: true }));
    const undo = document.getElementById("undo");

    await until("the first theme", () => shown, 60);
    const r = { controls: ids().join(" ") };
    r.sample = preview().contentDocument.querySelector("#title span").textContent;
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
    enter(box("titleColor", "input.hex") ?? box("title", "input.hex"), "ffb86b");
    r.hexWithoutHash = css("#title", "color");
    enter(box("titleColor", "input.hex") ?? box("title", "input.hex"), "banana");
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
    await until("the copy", () => document.getElementById("statusUpdate").textContent.startsWith("Copied"));
    r.warnsAfterCopy = leaving();
    r.copiedTheme = copied.startsWith("/*") && copied.includes("--overlay-width");
    r.copiedChanges = copied.slice(copied.indexOf("/* ===== Theme editor")).replace(/\s+/g, " ").trim();

    document.getElementById("reset").click();
    r.resetAll = title() === start;
    // Compare has nothing to show without changes
    const greyCompare = document.getElementById("compare");
    r.compareOffWithoutChanges = greyCompare?.disabled;
    if (greyCompare) {
        // a disabled button still gets pointer events: pressing it must not look pressed
        greyCompare.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        r.compareOffWithoutChanges += greyCompare.classList.contains("on") ? " / pressed" : " / not pressed";
        greyCompare.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    }
    undo.click();
    r.resetAllCanBeUndone = css("#title", "fontSize");
    r.compareOnWithChanges = document.getElementById("compare")?.disabled === false;

    // Export downloads the whole theme with the changes, named so it can't take an included theme's place
    if (document.getElementById("export")) {
        let exported = null;
        const realCreate = URL.createObjectURL;
        const realClick = HTMLAnchorElement.prototype.click;
        URL.createObjectURL = blob => {
            exported = { blob };
            return realCreate(blob);
        };
        // catches the download instead of saving a file
        HTMLAnchorElement.prototype.click = function () {
            if (exported) exported.name = this.download;
        };
        r.warnsBeforeExport = leaving();
        document.getElementById("export").click();
        await until("the export", () => exported?.name);
        URL.createObjectURL = realCreate;
        HTMLAnchorElement.prototype.click = realClick;
        const text = exported ? await exported.blob.text() : "";
        r.exported = [
            exported?.name,
            exported?.blob.type,
            text.startsWith("/*") && text.includes("--overlay-width") ? "whole theme" : "not the whole theme",
            text.includes("--title-size: 200px") ? "with the changes" : "without the changes",
            document.getElementById("statusUpdate").textContent,
        ].join(" / ");
        r.warnsAfterExport = leaving();
    }

    // Compare: while held, the preview shows the theme without the changes. Every way of letting go brings them back
    const compareButton = document.getElementById("compare");
    if (compareButton) {
        const send = (type, init) => {
            const Kind = type.startsWith("pointer") ? PointerEvent : type.startsWith("key") ? KeyboardEvent : Event;
            compareButton.dispatchEvent(new Kind(type, { bubbles: true, ...init }));
        };
        const steps = [];
        for (const [down, up, init] of [
            ["pointerdown", "pointerup"],
            ["pointerdown", "pointerleave"],
            ["pointerdown", "pointercancel"],
            ["keydown", "keyup", { key: " " }],
            ["pointerdown", "blur"],
        ]) {
            send(down, init);
            const held = css("#title", "fontSize") + (compareButton.classList.contains("on") ? " pressed" : "");
            send(up, init);
            steps.push(`${up}: ${held} -> ${css("#title", "fontSize")}`);
        }
        // another key, like Tab, doesn't start it
        send("keydown", { key: "Tab" });
        steps.push("Tab: " + css("#title", "fontSize"));
        r.compare = steps.join(", ");
        r.compareKeepsUndo = !undo.disabled;
    }

    // the File, Edit and Preview menus: each opens under its button, also when the page is scrolled
    const long = document.body.appendChild(document.createElement("div"));
    long.style.height = "3000px";
    const menus = [...document.querySelectorAll(".editor-bar > .menu")];
    const isOpen = menu => menu.matches(":popover-open");
    const under = [];
    for (const y of [0, 60]) {
        document.body.scrollTop = y;
        await nextFrame(); // scrolling closes the menus, so let it finish first
        for (const menu of menus) {
            const button = document.querySelector(`[popovertarget="${menu.id}"]`);
            button.click();
            const [b, m] = [button.getBoundingClientRect(), menu.getBoundingClientRect()];
            const gap = m.top - b.bottom;
            const placed = isOpen(menu) && Math.abs(m.left - b.left) < 2 && gap >= 0 && gap < 12;
            under.push(`${menu.id} at ${Math.round(document.body.scrollTop)}: ${placed ? "under" : "not under"}`);
            button.click();
            if (isOpen(menu)) under.push(menu.id + " didn't close");
        }
    }

    // and they close when the page scrolls, instead of staying behind
    menus[0]?.showPopover();
    document.body.scrollTop = 0;
    await nextFrame();
    r.menuScrolled = menus[0] && !isOpen(menus[0]) ? "closed" : "open";
    long.remove();
    r.menusUnder = under.join(", ");
    if (menus.length) {
        // picking an item closes its menu, and leaves the preview background alone
        const bg = document.body.dataset.bg;
        const pick = (menu, item) => {
            document.querySelector(`[popovertarget="${menu}"]`).click();
            document.querySelector(item).click();
            return `${isOpen(document.getElementById(menu)) ? "open" : "closed"} / ${document.body.dataset.bg}`;
        };
        r.menuItem = pick("editMenu", "#copyCss") === `closed / ${bg}`;
        // a background dot keeps its menu open, so several can be tried
        r.menuDot = pick("previewMenu", '.sw[data-bg="white"]') + " / " + localStorage.getItem("nowplaying-gallery-bg");
        const settings = document.getElementById("settingsLink");
        r.settingsLink = settings && !settings.hidden ? settings.getAttribute("href") : "(none)";
        document.getElementById("previewMenu").hidePopover();

        // File > Open: the list opens beside its item and keeps File open. Picking a theme closes both
        enter(box("titleSize", "input[type=number]"), 61); // a change not saved yet, so picking a theme asks first
        const [file, open] = ["fileMenu", "openMenu"].map(id => document.getElementById(id));
        const item = document.querySelector("[popovertarget=openMenu]");
        const both = () => [file, open].map(menu => (isOpen(menu) ? "open" : "closed")).join(" ");
        document.querySelector("[popovertarget=fileMenu]").click();
        item.click();
        const [i, m] = [item.getBoundingClientRect(), open.getBoundingClientRect()];
        const beside = m.left >= i.right && m.left - i.right < 12 && Math.abs(m.top - i.top) < 2;
        const list = open.querySelector("select");
        r.openMenu = [both(), beside ? "beside" : "not beside", list.options.length > 30 ? "themes" : "no themes"].join(
            " / ",
        );
        r.themeName =
            document.getElementById("themeName").textContent + " / " + document.getElementById("themeKind").textContent;
        list.value = "neon";
        list.selectedOptions[0]?.click();
        r.openPicked = [both(), document.getElementById("ask").open ? "asks" : "does not ask"].join(" / ");
        document.getElementById("askCancel").click();
    }

    // File > Open: the arrow keys only move the highlight (0.5.3 opened every theme they passed).
    // Enter opens the highlighted theme, and opening the list again highlights the open one
    await opened("default");
    const openList = document.getElementById("theme");
    const showOpen = () => {
        document.querySelector("[popovertarget=fileMenu]")?.click();
        document.querySelector("[popovertarget=openMenu]")?.click();
    };
    const closeMenus = () => document.getElementById("fileMenu")?.hidePopover();
    const shownTheme = () => document.getElementById("themeName")?.textContent;
    showOpen();
    openList.value = "neon";
    openList.dispatchEvent(new Event("change", { bubbles: true })); // what an arrow key sends
    await sleep(600);
    r.arrowOpens = shownTheme();
    const beforeEnter = shown;
    openList.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await until("Enter to open neon", () => shown !== beforeEnter);
    r.enterOpens = `${shownTheme()} / ${document.getElementById("fileMenu")?.matches(":popover-open") ? "menus open" : "menus closed"}`;
    showOpen();
    openList.value = "default";
    openList.dispatchEvent(new Event("change", { bubbles: true }));
    closeMenus();
    showOpen();
    r.highlightReset = `${openList.value} / ${shownTheme()}`;
    closeMenus();

    // hover, which a script can't do: every :hover rule gets a copy for a .fake-hover class, right after it
    for (const sheet of document.styleSheets) {
        let rules;
        try {
            rules = sheet.cssRules;
        } catch {
            continue;
        }
        for (let i = rules.length - 1; i >= 0; i--) {
            if (rules[i].selectorText?.includes(":hover"))
                sheet.insertRule(rules[i].cssText.replaceAll(":hover", ".fake-hover"), i + 1);
        }
    }
    const hoverChanges = node => {
        const before = getComputedStyle(node).backgroundColor;
        node.classList.add("fake-hover");
        const after = getComputedStyle(node).backgroundColor;
        node.classList.remove("fake-hover");
        return before === after ? "no change" : "changes";
    };

    // a grayed-out Delete doesn't react to the mouse (0.5.4 showed gallery.css's red hover)
    r.hoverGrayDelete = hoverChanges(document.getElementById("delete"));

    // the open theme in File > Open keeps the browser's own look (0.5.4 made it unreadable); the others get the hover
    const options = [...openList.options];

    // every number field's px or % is the same muted color (0.5.4's Background opacity % was white)
    await opened("default");
    const unitColor = id => getComputedStyle(box(id, ".number") ?? document.body).color;
    r.unitColors =
        unitColor("opacity") === unitColor("titleSize")
            ? "same"
            : `${unitColor("opacity")} vs ${unitColor("titleSize")}`;

    r.hoverOptions = `open: ${hoverChanges(options.find(o => o.selected))}, other: ${hoverChanges(options.find(o => !o.selected))}`;

    await finish(r);
})();
