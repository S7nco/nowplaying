// The Theme Editor's rows: a label, a field, its number and the reset button (loaded before editor.js).
// Colors, shadows, borders, filters and gradients get several rows

// a shadow with no place, blur or size can't be seen. A theme without a shadow has one of these, to start from
const noShadow = ({ x, y, blur, spread }) => !x && !y && !blur && !spread;

// What a closed line says its setting is, like "2 shadows"
function inShort(type, value) {
    const count = (list, one) => (list.length ? `${list.length} ${one}${list.length > 1 ? "s" : ""}` : "None");
    if (type === "border") return value.width ? value.width + "px" : "None";
    if (type === "shadow")
        return count(
            value.layers.filter(l => !l.off && !noShadow(l)),
            "shadow",
        );
    if (type === "filter") {
        const on = value.filters.filter(f => !f.off && f.kind !== "none");
        return on.length === 1 ? (FILTERS[on[0].kind]?.label ?? "Other") : count(on, "filter");
    }
    const [first, ...more] = value.stops;
    if (more.length) return count(value.stops, "color");
    return first.alpha ? first.color : "None";
}

// "#ffb86b", "ffb86b", "#fb8", "rgb(...)", "orange" -> { color, alpha }, or null if it isn't a color
function typedColor(text) {
    let css = text.trim();
    if (/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(css)) css = "#" + css;
    if (!CSS.supports("color", css) || /^(inherit|initial|unset|revert|currentcolor)/i.test(css)) return null;
    // var() and a few others count as colors above, but have none of their own: the canvas ignores them and keeps the gradient
    painter.fillStyle = painter.createLinearGradient(0, 0, 0, 0);
    painter.fillStyle = css;
    if (typeof painter.fillStyle !== "string") return null;
    return readColor(css);
}

// The hover note on a label: "How round the panel's corners are (--radius)"
function note(about, vars) {
    const names = `(${vars.join(", ")})`;
    return about ? `${about} ${names}` : names;
}

// An input with a name for screen readers, or a select (its props are set on it)
function input(type, label, props = {}) {
    const node = el(type === "select" ? "select" : "input", type === "select" ? props : { type, ...props });
    node.setAttribute("aria-label", label);
    return node;
}

// a box being typed in keeps its own Ctrl+Z until the value is taken (Enter, or leaving it)
function typing(box) {
    box.addEventListener("input", () => {
        box.dataset.typing = "1";
    });
    box.addEventListener("change", () => {
        delete box.dataset.typing;
    });
}

// A row: label, the field, its number, and ↺. The background gets a second row for its opacity
function makeRow(control) {
    let before = null; // the changes when a drag or typing started, so it's all one step
    const row = el("div", { className: "control" });
    row.dataset.id = control.id;
    const hint = el("small", {}, control.hint || "");
    const current = () => (control.id in changes ? changes[control.id] : row.original);

    // Whether a value is the theme's own again, so it isn't a change anymore. A background with one color left still has
    // an angle that no longer does anything, so backgrounds compare what would be saved
    const isTheme = value => {
        if (row.gradient) return false; // its main color looks the same, but would replace the gradient
        if (value === control.asTheme) return true;
        if (control.type === "fill") return cssValue(control, value) === cssValue(control, row.original);
        return same(value, row.original);
    };

    const set = value => {
        before ??= { ...changes };
        const { [control.id]: removed, ...rest } = changes;
        changes = isTheme(value) ? rest : { ...changes, [control.id]: value };
        applyAll();
        updateButtons();
    };

    const done = () => {
        if (before) record(before);
        before = null;
        $("output").hidden = true;
    };

    // drag or pick: shows straight away, and becomes one Undo step when let go
    const listen = (input, onValue) => {
        input.addEventListener("input", () => onValue());
        input.addEventListener("change", () => {
            onValue();
            done();
        });
    };

    const resetButton = part => {
        const button = el(
            "button",
            { className: "reset-one", title: "Back to the theme's " + control.label.toLowerCase() },
            "↺",
        );
        button.addEventListener("click", () => {
            const was = { ...changes };
            const { [control.id]: removed, ...rest } = changes;
            if (part && control.id in changes && !row.gradient) {
                // only this part goes back to the theme's; once every part is back, the control isn't changed at all
                const back = row.withPart(changes[control.id], part, row.partOf(row.original, part));
                changes = same(back, row.original) ? rest : { ...changes, [control.id]: back };
            } else {
                changes = rest;
            }
            record(was);
            applyAll();
            showValues();
            updateButtons();
        });
        return button;
    };

    // A slider with a box to type the exact number in. Typing may go past the slider, up to "limits". "step" is 1 unless given (0.1 for seconds)
    const numberField = (label, unit, min, max, [low, high], onValue, step = 1) => {
        const snap = n => Number((Math.round(n / step + 1e-9) * step).toFixed(2));
        const slider = input("range", label, { min, max, step });
        const box = input(
            "number",
            `${label} in ${{ "%": "percent", s: "seconds", "°": "degrees" }[unit] ?? "pixels"}`,
            {
                min: low,
                max: high,
                step,
            },
        );
        let last = 0;
        const take = n => {
            last = n;
            onValue(n);
        };
        typing(box);
        listen(slider, () => {
            box.value = slider.value;
            take(Number(slider.value));
        });
        // while typing, only values that make sense are shown ("3" on the way to "38" is fine)
        box.addEventListener("input", () => {
            const n = snap(Number(box.value));
            if (box.value !== "" && n >= low && n <= high) {
                slider.value = n;
                take(n);
            }
        });
        box.addEventListener("change", () => {
            if (box.value === "") {
                box.value = last; // emptied: keep what it was
            } else {
                const n = Math.min(high, Math.max(low, snap(Number(box.value))));
                box.value = slider.value = n;
                take(n);
            }
            done();
        });
        return {
            slider,
            side: el("span", { className: "number side" }, box, el("span", { className: "unit" }, unit)),
            show: n => {
                last = n;
                slider.value = n;
                box.value = n;
            },
        };
    };

    // A color button with a box next to it for the color's code. "onColor" gets the color, and how see-through it is
    // when a typed code says so (without that, the opacity should stay as it is)
    const colorField = onColor => {
        const swatch = input("color", control.label);
        const hex = input("text", control.label + " code", { className: "hex", spellcheck: false, maxLength: 40 });
        hex.title = "A hex code like #ffb86b, or any CSS color";
        const show = color => (swatch.value = hex.value = color);
        listen(swatch, () => {
            show(swatch.value);
            onColor(swatch.value);
        });
        typing(hex);
        hex.addEventListener("change", () => {
            const typed = typedColor(hex.value);
            if (typed) {
                show(typed.color);
                onColor(typed.color, typed.alpha < 1 ? typed.alpha : undefined);
                done();
            } else {
                hex.value = swatch.value; // the color it still has
                showMessage("That isn't a color. Try a code like #ffb86b.");
            }
        });
        hex.addEventListener("input", () => showMessage(""));
        hex.addEventListener("keydown", e => {
            if (e.key === "Enter") hex.select();
        });
        return { hex, show, field: el("span", { className: "color" }, swatch, hex) };
    };

    // a row under the control for one more part of it, like the background's opacity
    const extraRow = (label, about, number, part) => {
        const extra = el(
            "div",
            { className: "control" },
            // "Shadow blur" is just "Blur" inside its setting
            el("span", { className: "label", title: note(about, control.vars) }, capital(label.split(" ").pop())),
            number.slider,
            number.side,
            resetButton(part),
        );
        extra.dataset.id = control.id + "-" + label;
        extra.partName = part;
        return extra;
    };

    // what the field of each type of control needs from this row
    const kit = {
        control,
        row,
        hint,
        set,
        done,
        listen,
        current,
        resetButton,
        numberField,
        colorField,
        extraRow,
    };
    const { field, side = el("span"), show } = (ROW_TYPES[control.type] ?? colorRow)(kit);
    side.classList.add("side");

    row.append(
        el(
            "span",
            { className: "label", title: note(control.about, control.vars) },
            FIRST_ROW[control.type] ?? shortLabel(control),
            hint,
        ),
        field,
        side,
        resetButton(row.partName),
    );
    row.show = show;
    row.original = null;
    return row;
}

// For a control whose value holds a list, like a shadow's layers: a card for each item with its own buttons, and
// one button to add an item. The rows sit inside the picked card, and show and change that item.
//   key: the list's name in the value       one: what an item is called      nameOf: the text on a card
//   add: the Add button's hint and action   move: the hints for ↑ and ↓      copy: whether items can be duplicated
//   kit: what makeRow gives the field of its row
function itemList(kit, key, { one, nameOf, add, move, copy, blank }) {
    const { row, set, done, current, resetButton } = kit;
    let picked = "0"; // the id of the picked item
    // where that item is now (the first one, if Undo or a reset took it away)
    const at = value => {
        const place = value[key].findIndex(item => item.id === picked);
        return Math.max(0, place);
    };
    // a copy of the value with parts of the picked item replaced
    const edit = (value, part) => ({
        ...value,
        [key]: value[key].map((item, i) => (i === at(value) ? { ...item, ...part } : item)),
    });

    const insert = (items, i, item) => {
        picked = "new" + ++newItems;
        items.splice(i, 0, { ...item, id: picked, off: false });
    };
    const swap = (items, i, j) => ([items[i], items[j]] = [items[j], items[i]]);
    const remove = (items, i) => {
        const [gone] = items.splice(i, 1);
        if (!items.length) items.push(row.original[key][0]); // back to the theme's blank one
        if (gone.id === picked) picked = items[Math.min(i, items.length - 1)].id;
    };
    // a button that changes the list: "act" gets a copy of the list and the place of its card's item ("id"),
    // or of the picked one
    const button = (className, text, title, act, id) => {
        const node = el("button", { className, title }, text);
        node.setAttribute("aria-label", title);
        node.addEventListener("click", () => {
            const items = [...current()[key]];
            act(items, id ? items.findIndex(item => item.id === id) : at(current()));
            // the theme's own list again, like after removing the original of a copy: not a change
            const back = same(bare(items), bare(row.original[key]));
            set({ ...current(), [key]: back ? row.original[key] : items });
            done();
            row.show(current());
            node.focus(); // a card that moves loses it
        });
        return node;
    };

    // the only item can be removed too, when the theme has none and this one isn't blank already
    const canEmpty = item => blank?.(row.original[key][0]) && !blank(item);
    const bare = items => items.map(({ id, ...rest }) => rest);

    // the buttons on each card: the text, the hint, what it does, and when it's grayed out
    const tools = [
        move && ["↑", move[0], (items, i) => swap(items, i, i - 1), i => i === 0],
        move && ["↓", move[1], (items, i) => swap(items, i, i + 1), (i, last) => i === last],
        copy && ["⧉", `Duplicate this ${one}`, (items, i) => insert(items, i, items[i])],
        move && [
            "Off",
            `Switch this ${one} off or on (one that's off isn't saved)`,
            (items, i) => (items[i] = { ...items[i], off: !items[i].off }),
        ],
        ["×", `Remove this ${one}`, remove, (i, last, item) => last === 0 && !canEmpty(item)],
    ].filter(Boolean);
    const makeCard = id => {
        const swatch = el("i");
        const text = el("span");
        const name = el("button", { className: "item-name" }, swatch, text);
        name.addEventListener("click", () => {
            picked = id;
            row.show(current());
            updateButtons();
        });
        const buttons = tools.map(([sign, title, act]) => {
            const always = sign === "Off" || sign === "×"; // the others only show on the picked card
            return button(always ? "layer-button" : "layer-button picked-only", sign, title, act, id);
        });
        const box = el("div", { className: "item" }, el("div", { className: "item-head" }, name, ...buttons));
        return { box, swatch, text, name, buttons };
    };

    const made = new Map(); // the cards by their item's id
    const inside = el("div", { className: "item-rows" }, row);
    const cards = el("div", { className: "items" });
    const showCards = value => {
        const place = at(value);
        const last = value[key].length - 1;
        const boxes = value[key].map((item, i) => {
            if (!made.has(item.id)) made.set(item.id, makeCard(item.id));
            const { box, swatch, text, name, buttons } = made.get(item.id);
            text.textContent = nameOf(item, i, last) + (item.off ? " (off)" : "");
            swatch.hidden = !item.color;
            swatch.style.background = item.color ?? "";
            box.classList.toggle("picked", i === place);
            box.classList.toggle("off", item.off);
            name.setAttribute("aria-expanded", i === place);
            buttons.forEach((node, n) => {
                const [sign, , , grayed] = tools[n];
                node.disabled = !!grayed?.(i, last, item);
                if (sign !== "Off") return;
                node.classList.toggle("on", item.off);
                node.setAttribute("aria-pressed", item.off);
            });
            return box;
        });
        // only when something moved: taking a slider out of the page would end the drag it's in
        if (boxes.length !== cards.children.length || boxes.some((box, i) => box !== cards.children[i]))
            cards.replaceChildren(...boxes);
        if (inside.parentElement !== boxes[place]) boxes[place].append(inside);
        return { item: value[key][place], last };
    };

    const addButton = button("add-item", `+ Add a ${one}`, add[0], add[1]);
    const listRow = el("div", { className: "control" }, addButton, resetButton(key));
    listRow.partName = key;

    // each row is one part of the picked item. The list's own row is which items there are, in which order
    row.partName = "color";
    row.partOf = (value, part) => {
        if (part === key) return value[key].map(({ id, off }) => ({ id, off }));
        if (part in value) return value[part]; // of the whole value, like a gradient's angle
        const mine = current()[key][at(current())];
        // the same item in "value". The theme doesn't have an added one, so that has nothing to go back to
        return (value[key].find(item => item.id === mine.id) ?? mine)[part];
    };
    row.withPart = (value, part, now) => {
        if (part !== key) return part in value ? { ...value, [part]: now } : edit(value, { [part]: now });
        // the theme's items in its order, keeping what was changed in the ones still there
        const find = (list, id) => list.find(item => item.id === id);
        const items = now.map(({ id, off }) => ({
            ...(find(value[key], id) ?? find(row.original[key], id)),
            off,
        }));
        return { ...value, [key]: items };
    };

    return {
        row: listRow,
        addButton,
        insert,
        item: value => value[key][at(value)],
        change: part => {
            set(edit(current(), part));
            showCards(current());
        },
        // puts these rows inside the picked card, and gives what goes in the fold. "after" is for the whole value
        place: (rows, after = []) => {
            inside.append(...rows);
            row.inFold = [cards, listRow, ...after];
            row.extras = [listRow, ...rows, ...after];
        },
        // updates the cards, and gives the picked item and the last one's place
        show: showCards,
    };
}

// ================================================================
// The field of each type of control: what the row shows, and how it shows a value
// ================================================================
// Each gets what it needs from makeRow's kit. Colors (and a theme's own colors) use colorRow
const ROW_TYPES = {
    font: selectRow,
    choice: selectRow,
    size: numberRow,
    percent: numberRow,
    seconds: numberRow,
    shadow: shadowRow,
    border: borderRow,
    filter: filterRow,
    fill: colorRow,
};

// The usual fonts, then the ones the preview has loaded: people's own (static/fonts/custom) and the theme's
function fontNames() {
    const own = [...frame.contentDocument.fonts].map(font => font.family.replace(/["']/g, ""));
    own.sort();
    const all = [...FONTS, ...own];
    return [...new Set(all)];
}

// A font or a choice: a list to pick from. A value the list doesn't have (from the theme) is added to it
function selectRow({ control, current, listen, set }) {
    const options = control.type === "font" ? fontNames().map(f => [f, f]) : control.options;
    const list = input("select", control.label);
    list.append(...options.map(([value, label]) => el("option", { value }, label)));
    const show = value => {
        if (![...list.options].some(o => o.value === value)) list.append(el("option", { value }, value));
        list.value = value;
    };
    listen(list, () => {
        set(list.value);
        show(current()); // "As the theme has it" turns into what the theme has, like Yes
    });
    return { field: list, show };
}

// Sizes, percents and seconds: a slider with a box for the number
function numberRow({ control, set, numberField }) {
    const unit = control.type === "percent" ? "%" : control.type === "size" ? "px" : "s";
    const number = numberField(
        control.label,
        unit,
        control.min,
        control.max,
        control.limits,
        set,
        control.step ?? (control.type === "seconds" ? 0.1 : 1),
    );
    return { field: number.slider, side: number.side, show: number.show };
}

// A shadow: a card for each layer, with its color, opacity, place and blur
function shadowRow(kit) {
    const { control, current, numberField, colorField, extraRow } = kit;
    const fresh = { color: "#000000", alpha: 0.6, x: 0, y: 4, blur: 10, spread: 0, inset: false };
    const list = itemList(kit, "layers", {
        one: "shadow",
        nameOf: (l, i) => `Shadow ${i + 1}`,
        add: [
            "Add a shadow under the others",
            layers => {
                if (layers.length === 1 && noShadow(layers[0])) layers.pop();
                list.insert(layers, layers.length, fresh);
            },
        ],
        blank: noShadow,
        move: ["Move this shadow up", "Move this shadow down"],
        copy: true,
    });
    const { change } = list;
    const paint = colorField((color, alpha) => {
        change(alpha === undefined ? { color } : { color, alpha });
        show(current());
    });
    const opacity = numberField(`${control.label} opacity`, "%", 0, 100, [0, 100], n => change({ alpha: n / 100 }));
    const x = numberField(`${control.label} X`, "px", -20, 20, [-200, 200], n => change({ x: n }));
    const y = numberField(`${control.label} Y`, "px", -20, 20, [-200, 200], n => change({ y: n }));
    const blur = numberField(`${control.label} Blur`, "px", 0, 40, [0, 200], n => change({ blur: n }));
    const spread = control.spread
        ? numberField(`${control.label} Spread`, "px", -20, 20, [-200, 200], n => change({ spread: n }))
        : null;
    list.row.dataset.id = control.id + "-Layer";
    list.place([
        extraRow("Shadow opacity", "How see-through the shadow is", opacity, "alpha"),
        extraRow("Shadow X", "How far right the shadow sits (left if below 0)", x, "x"),
        extraRow("Shadow Y", "How far down the shadow sits (up if below 0)", y, "y"),
        extraRow("Shadow blur", "How soft the shadow's edge is", blur, "blur"),
        ...(spread
            ? [
                  extraRow(
                      "Shadow spread",
                      "How much bigger the shadow is than the cover (smaller if below 0)",
                      spread,
                      "spread",
                  ),
              ]
            : []),
    ]);
    const show = value => {
        const { item } = list.show(value);
        paint.show(item.color);
        opacity.show(Math.round(item.alpha * 100));
        x.show(item.x);
        y.show(item.y);
        blur.show(item.blur);
        spread?.show(item.spread);
    };
    return { field: paint.field, show };
}

// A border: its color, width and opacity
function borderRow({ control, row, set, current, numberField, colorField, extraRow }) {
    const change = part => set({ ...current(), ...part });
    const paint = colorField((color, alpha) => {
        change(alpha === undefined ? { color } : { color, alpha });
        show(current());
    });
    const width = numberField(`${control.label} width`, "px", 0, 20, [0, 100], n => change({ width: n }));
    const opacity = numberField(`${control.label} opacity`, "%", 0, 100, [0, 100], n => change({ alpha: n / 100 }));
    row.extras = [
        extraRow("Border width", "How thick the border is (0 is none)", width, "width"),
        extraRow("Border opacity", "How see-through the border is", opacity, "alpha"),
    ];
    row.partName = "color";
    row.partOf = (value, key) => value[key];
    row.withPart = (value, key, part) => ({ ...value, [key]: part });
    // in the same frame as a shadow's rows
    row.inFold = [el("div", { className: "item picked" }, el("div", { className: "item-rows" }, row, ...row.extras))];
    const show = value => {
        paint.show(value.color);
        width.show(value.width);
        opacity.show(Math.round(value.alpha * 100));
    };
    return { field: paint.field, show };
}

// The cover's filters: a card for each, with its kind and amount
function filterRow(kit) {
    const { control, row, listen, current, numberField, extraRow } = kit;
    const nameOf = kind => FILTERS[kind]?.label ?? "Other";
    const fresh = { kind: "brightness", amount: FILTERS.brightness.start, css: "" };
    const list = itemList(kit, "filters", {
        one: "filter",
        nameOf: ({ kind }, i) => `${i + 1}. ${nameOf(kind)}`,
        add: ["Add a filter, applied after the others", filters => list.insert(filters, filters.length, fresh)],
        move: ["Apply this filter earlier", "Apply this filter later"],
    });
    const kinds = input("select", control.label);
    listen(kinds, () => {
        list.change({ kind: kinds.value, amount: FILTERS[kinds.value]?.start ?? 0 });
        show(current());
    });
    const amount = n => list.change({ amount: n });
    const amounts = {
        "%": numberField("Filter amount", "%", 0, 200, [0, 1000], amount),
        px: numberField("Filter amount", "px", 0, 20, [0, 200], amount),
        "°": numberField("Filter amount", "°", 0, 360, [-360, 360], amount),
    };
    // one row per unit; only the one the picked filter uses is shown
    const amountRows = Object.entries(amounts).map(([unit, number]) => {
        const extra = extraRow("Filter amount", "How strong the filter is", number, "amount");
        extra.unit = unit;
        return extra;
    });
    list.row.dataset.id = control.id + "-Filter";
    list.place(amountRows);

    // the kind and its amount belong together: another kind has no amount to go back to, and resetting the kind
    // brings its amount along
    row.partName = "kind";
    const { partOf, withPart } = row;
    row.partOf = (value, part) => {
        const mine = list.item(current());
        return part === "amount" && partOf(value, "kind") !== mine.kind ? mine.amount : partOf(value, part);
    };
    row.withPart = (value, part, now) => {
        const back = withPart(value, part, now);
        return part === "kind" ? withPart(back, "amount", partOf(row.original, "amount")) : back;
    };
    const show = value => {
        const { item, last } = list.show(value);
        const listed = Object.keys(FILTERS);
        if (item.kind === "other") listed.push("other");
        kinds.replaceChildren(...listed.map(kind => el("option", { value: kind }, nameOf(kind))));
        kinds.value = item.kind;
        const { unit, max } = FILTERS[item.kind] ?? {};
        amountRows.forEach(extra => (extra.hidden = extra.unit !== unit));
        if (unit) {
            amounts[unit].slider.max = max;
            amounts[unit].show(item.amount);
        }
        list.row.hidden = !last && item.kind === "none";
    };
    return { field: kinds, show };
}

// A color, or a background ("fill") that can also be a gradient
function colorRow(kit) {
    const { control, row, hint, set, current, numberField, colorField, extraRow } = kit;
    // the background can be a gradient: a list of colors, each with its own opacity and place
    const addStop = (items, i) => {
        if (items.length === 1) {
            // from this color to a lighter or darker one
            const [only] = items;
            const light = parseInt(only.color.slice(3, 5), 16) > 127; // green is the most of how bright it looks
            const other = mixColors(only, { color: light ? "#000000" : "#ffffff", alpha: only.alpha }, 0.4);
            items[0] = { ...only, at: 0 };
            stops.insert(items, 1, { ...other, alpha: only.alpha || 1, at: 100 });
            return;
        }
        // halfway to the next color (or from the one before, for the last), so the gradient looks the same at first
        const order = [...items].sort((a, b) => a.at - b.at);
        const n = Math.min(order.indexOf(items[i]), order.length - 2);
        const [a, b] = [order[n], order[n + 1]];
        stops.insert(items, items.indexOf(b), { ...mixColors(a, b), at: Math.round((a.at + b.at) / 2) });
    };
    const stops =
        control.type === "fill"
            ? itemList(kit, "stops", {
                  one: "color",
                  nameOf: ({ at }, i, last) => (last ? `Color ${i + 1} (${Math.round(at)}%)` : "One color"),
                  add: ["Add a color to make a gradient", addStop],
              })
            : null;
    let opacity, position, angle;
    if (stops) {
        opacity = numberField("Background opacity", "%", 0, 100, [0, 100], n => stops.change({ alpha: n / 100 }));
        position = numberField("Color position", "%", 0, 100, [-100, 200], n => stops.change({ at: n }));
        angle = numberField("Gradient angle", "°", 0, 360, [0, 360], n => set({ ...current(), angle: n }));
        stops.row.dataset.id = control.id + "-Gradient";
        const opacityRow = extraRow(
            "Background opacity",
            "How see-through the background is: 0% is invisible, 100% is solid",
            opacity,
            "alpha",
        );
        opacityRow.dataset.id = "opacity";
        const positionRow = extraRow("Color position", "Where in the gradient this color sits", position, "at");
        const angleRow = extraRow("Gradient angle", "0° goes up, 90° right, 180° down, 270° left", angle, "angle");
        positionRow.gradientOnly = angleRow.gradientOnly = true;
        stops.place([opacityRow, positionRow], [angleRow]);
    }
    const paint = colorField((color, a) => {
        if (stops) {
            const value = current();
            const kept = stops.item(value).alpha;
            // a color picked for a background that's see-through would show nothing: make it solid
            const alpha = a ?? (value.stops.length > 1 ? kept : kept || 1);
            opacity.show(Math.round(alpha * 100));
            stops.change({ color, alpha });
        } else {
            set(color);
        }
        showGradient(false);
    });
    // a gradient the controls can't show: its main color in the swatch, and a note that a color replaces it
    const { hex } = paint;
    const showGradient = on => {
        hex.placeholder = on ? "gradient" : "";
        if (on) hex.value = "";
        hint.textContent = on ? "A gradient. Picking a color replaces it" : control.hint || "";
        row.extras?.forEach(extra => (extra.hidden = on || (!!extra.gradientOnly && current().stops.length < 2)));
    };
    const show = value => {
        if (stops) {
            const { item, last } = stops.show(value);
            paint.show(item.color);
            opacity.show(Math.round(item.alpha * 100));
            position.show(Math.round(item.at));
            angle.show(value.angle);
            stops.addButton.disabled = last >= 3;
        } else {
            paint.show(value);
        }
        showGradient(!(control.id in changes) && !!row.gradient);
    };
    return { field: paint.field, show };
}

// the settings that open to several rows, and the label of their first one
const FIRST_ROW = { shadow: "Color", border: "Color", fill: "Color", filter: "Kind" };
const severalRows = control => control.type in FIRST_ROW;

// Under the Cover button, "Cover size" is just "Size", and "Show the cover" just "Show".
// The hints and screen readers keep the full label
const LABEL_START = { "Progress bar": "Bar ", Panel: "Overlay " };
function shortLabel({ label, group }) {
    if (label.startsWith("Show the ")) return "Show";
    const start = LABEL_START[group] ?? group + " ";
    return label.startsWith(start) ? capital(label.slice(start.length)) : label;
}
