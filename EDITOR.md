# The Theme Editor

Change a theme and watch the preview update, with no code to write. Open it with the **Theme Editor** tab, or with **Customize** on a theme in the gallery.

<img src="docs/editor.png" alt="The Theme Editor" width="800">

Back to the [README](README.md). To write a theme by hand instead, see [THEMES.md](THEMES.md).

## Making Your First Theme

1. Choose **File > Open** and pick a theme that's close to what you want.
2. Pick a part at the top, such as **Title**, and change its settings.
3. Choose **File > Save As** and give your theme a name.
4. Find it in the gallery under **Custom**, and copy its address into OBS.

Saving only works on the PC running the app.

## Changing a Theme

The buttons at the top are the parts of the overlay: **Text**, **Title**, **Artist**, **Album**, **Time**, **Cover**, **Progress bar**, **Equalizer**, **Sound wave**, **Panel**, **Theme colors** and **Popup**. You only see the parts and settings that the theme uses. A dot marks the parts you've changed.

- **Exact values:** drag a slider, or type a number or color code.
- **Going back:** use **Undo** (Ctrl+Z) and **Redo** (Ctrl+Y). **↺** beside a setting resets only that one, and **Edit > Reset All** resets everything.
- **Comparing:** hold **Compare** to see the theme without your changes.
- **Hiding a part:** most parts start with a **Show** switch.
- **Size in OBS:** changing the overlay's width or height changes the size to use in OBS. It's shown under the preview.

### Shadows, Borders, Filters and Backgrounds

Each of these is one line that shows what it's set to. Click the line to open it.

Inside, every shadow, filter and gradient color has its own card. Click a card to edit it, or **×** to remove it. Shadows and filters can also be moved, or switched **Off** without losing their settings. Ones that are off aren't saved with the theme.

### Equalizer

These show up when the theme has its equalizer on:

- How many bars, from 8 to 128, and whether they're blocks or smooth
- Whether the bass is on the left or in the middle
- The bars' width, gap and color
- Peak markers, and how fast the bars fall

How loud the music has to be to fill the bars isn't part of a theme. That's in [Settings](SETTINGS.md#tuning-the-equalizer), for all themes at once.

### Sound Wave

For themes with a sound wave: its color, thickness and height, and how calmly the line moves. A waveform also has how many seconds and bars it shows.

### Hide When Paused

This is in **Panel**. It hides the overlay while the music is paused or stopped, after the wait you pick. You see it in OBS, not in the preview.

### Your Own Fonts

Put a font file (`.ttf`, `.otf`, `.woff` or `.woff2`), or a whole unzipped font folder, in `static\fonts\custom`, and refresh the editor. Your fonts are at the end of **Text > Font**.

## Saving

The tab at the top shows which theme you're editing, and whether it's **custom** (one of yours) or **included**. Included themes can't be overwritten.

- **Save** (Ctrl+S) updates your own theme. On an included theme, Ctrl+S does **Save As** instead.
- **File > Save As** (Ctrl+Shift+S) keeps your changes as a new theme. If a name can't be used, the box says why as you type.
- **Replace custom-neon** is what **Save** says when you open an included theme, here Neon, that you already have your own version of. It starts again from the original, so your earlier changes aren't in it. To build on those, open `custom-neon` instead. If you replaced it by accident, **File > Restore** has a copy.

### Drafts

About 30 seconds after a change, the editor keeps a draft of everything you haven't saved, in case the page or the PC closes. The next time you open that theme, it asks whether to bring the draft back. The theme itself only changes when you save.

You can switch this off in **Settings > Theme Editor**.

### Earlier Versions

**File > Restore** brings back an earlier version of one of your themes, or a theme you deleted.

The app keeps a copy before you save over a theme, at most one every 10 minutes, and before you delete one. It holds on to the last 10 copies of each theme. Restoring also keeps a copy of the version you have now.

## Renaming and Deleting

These only work on your own themes, so they're grayed out for included ones.

- **File > Rename** gives the theme a new name, and saves your changes first. Update the address in OBS afterwards, or the source shows the plain style.
- **File > Delete** removes the theme, after asking. OBS sources that use it show the plain style. **File > Restore** can bring it back.

## Sharing Themes

- **File > Export** downloads the theme, with your changes, as a `.css` file.
- **File > Import** adds a theme from a `.css` file. It asks for a name first, and never replaces a theme you have.
- **Edit > Copy CSS** copies the whole theme as text, with your changes at the end.

## The Preview

The preview shows your current song, or a sample when nothing is playing. The **Preview** menu changes the background behind it. For popup themes, it also has **Replay popup**, which plays the popup again with your timing.
