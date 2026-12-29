# Making a theme

A theme is one CSS file. The overlay page (style.css) provides the layout, and a theme changes the look by setting CSS variables, and optionally by adding its own CSS rules.

## Theme Editor

The easiest way to make a theme, with no CSS needed.

- Open the Theme Editor (_/editor.html_), pick a theme to start from, and change its color, sizes and more while you watch the preview. See [how to use the Theme Editor](EDITOR.md).
- **Save As** keeps it as your own theme in `static/themes/custom`.

The rest of this guide is for writing or editing a theme's CSS by hand.

## Writing a theme by hand

- Put your theme in _static/themes/custom/_ (your own themes), or see the ones in _static/themes/examples/_, _static/themes/styles/_, _static/themes/game-inspired/_ and _static/themes/seasonal/_. Any new folder in _static/themes/_ also works and gets its own section in the Theme Gallery.
- Use it by adding _?theme=NAME_ to the overlay URL, for example _http://localhost:5000/overlay.html?theme=neon_. The name is the file name without the _.css_, and can use only letters, numbers, `-` and `_` (no spaces or extra dots).
- If two themes have the same name, the first one found is used, custom first, examples last, and the other folders in alphabetical order.
- Open the Theme Gallery (_/gallery.html_) to preview it. Refresh the page after adding or editing a theme.
- If a theme sets a size from its own variable, like `--overlay-width: var(--w);`, the Theme Editor's slider changes `--w` instead, so everything else built from `--w` moves with it (Cassette's screws, for example). Only share a variable between sizes that should change together: with `--gap: var(--pad);`, the Gap slider would change the padding too.

Every variable has a fallback, so a theme only needs to set the ones it wants to change.

## Variables

Set these in _:root { ... }_ in your theme file.

### Text

| Variable              | Default             | What it does                                                 |
| --------------------- | ------------------- | ------------------------------------------------------------ |
| `--font`              | `sans-serif`        | Font family for all text                                     |
| `--text`              | `white`             | Text color                                                   |
| `--text-shadow`       | `1px 1px 3px black` | Shadow behind the text, see _Shadows and Glows_ for settings |
| `--text-size`         | `20px`              | Default size of artist and album                             |
| `--text-align`        | `left`              | Text alignment                                               |
| `--weight`            | `700`               | Font weight                                                  |
| `--secondary-opacity` | `0.85`              | Opacity of artist and album                                  |

### Title, Artist, and Album

| Variable             | Default                | What it does                                        |
| -------------------- | ---------------------- | --------------------------------------------------- |
| `--title-color`      | `--accent`, or `white` | Title Color                                         |
| `--title-size`       | `32px`                 | Title Size                                          |
| `--title-transform`  | `none`                 | For example _uppercase_                             |
| `--title-spacing`    | `normal`               | Letter spacing                                      |
| `--title-weight`     | `--weight`             | Font weight                                         |
| `--artist-size`      | `--text-size`          | Artist size                                         |
| `--artist-transform` | `none`                 | For example _uppercase_                             |
| `--artist-spacing`   | `normal`               | Letter spacing                                      |
| `--artist-weight`    | `--weight`             | Font weight                                         |
| `--album-size`       | `--text-size`          | Album size                                          |
| `--album-transform`  | `none`                 | For example _uppercase_                             |
| `--album-spacing`    | `normal`               | Letter spacing                                      |
| `--album-weight`     | `--weight`             | Font weight                                         |
| `--marquee-speed`    | `40`                   | Scrolling speed for long text, in pixels per second |
| `--marquee-pause`    | `2`                    | Seconds to wait before each scroll                  |

Long text scrolls on its own when it doesn't fit.

### Panel

| Variable           | Default                  | What it does                                                                                                                                                                                               |
| ------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--overlay-width`  | `620px`                  | Width of the overlay                                                                                                                                                                                       |
| `--overlay-height` | `180px`                  | Height of the overlay                                                                                                                                                                                      |
| `--panel-bg`       | `rgba(10, 10, 10, 0.85)` | Background (a color or a gradient)                                                                                                                                                                         |
| `--padding`        | `12px`                   | Space inside the panel                                                                                                                                                                                     |
| `--gap`            | `12px`                   | Space between the cover and the text                                                                                                                                                                       |
| `--border`         | `none`                   | For example _2px solid white_                                                                                                                                                                              |
| `--radius`         | `0`                      | Corner radius                                                                                                                                                                                              |
| `--clip`           | `none`                   | A _clip-path_ for odd shapes                                                                                                                                                                               |
| `--offset`         | `0px`                    | Empty space around the overlay on every side, so glows and shadows aren't cut off at the edge of the page. The OBS source needs to be bigger than the overlay by twice this amount in width and in height. |

### Artwork

| Variable           | Default | What it does                                             |
| ------------------ | ------- | -------------------------------------------------------- |
| `--artwork-width`  | `160px` | Cover width                                              |
| `--artwork-height` | `160px` | Cover height                                             |
| `--artwork-radius` | `8px`   | Use _50%_ for a circle                                   |
| `--artwork-shadow` | `none`  | Shadow or glow around the cover                          |
| `--artwork-border` | `none`  | Border around the cover                                  |
| `--artwork-filter` | `none`  | Filters on the cover, like `blur(4px)` or `grayscale(1)` |

### Progress Bar and Time

| Variable         | Default                    | What it does                                               |
| ---------------- | -------------------------- | ---------------------------------------------------------- |
| `--accent`       | `white`                    | Main color, used by the title and bar when they aren't set |
| `--bar-color`    | `--accent`                 | Color of the filled part                                   |
| `--track`        | `rgba(255, 255, 255, 0.3)` | Color of the empty part                                    |
| `--bar-height`   | `8px`                      | Bar thickness                                              |
| `--bar-radius`   | `0`                        | Bar corner radius                                          |
| `--time-size`    | `18px`                     | Size of the time text                                      |
| `--time-color`   | `--text`                   | Color of the time text                                     |
| `--time-weight`  | `normal`                   | Font weight of the time text                               |
| `--time-spacing` | `normal`                   | Letter spacing of the time text                            |
| `--time-opacity` | `1`                        | Opacity of the time text                                   |

### Popup Mode

A popup theme stays hidden and shows up only when the song changes.

| Variable            | Default | What it does                                                                                                      |
| ------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `--popup`           | `off`   | Set to _1_ to turn popup mode on                                                                                  |
| `--popup-card`      | `album` | The first card: _album_ shows the album name, _none_ skips it, or any text in quotes, for example _"NOW PLAYING"_ |
| `--popup-card-time` | `2.5`   | Seconds the first card is shown                                                                                   |
| `--popup-show-time` | `7`     | Seconds the title and artist show                                                                                 |

The album card is skipped when the player sends no album, so the popup goes straight to the title and artist. For a single named after the song, the card shows the original album name, for example "_Song - Single_".

### Hiding When Paused

| Variable        | Default | What it does                                                                                 |
| --------------- | ------- | -------------------------------------------------------------------------------------------- |
| `--hide-paused` | `off`   | Seconds to wait after the music is paused or stopped before the overlay hides, _0_ to _3600_ |

The overlay comes back when the music plays again. It always waits at least 1.5 seconds, so it doesn't blink between songs. An overlay that opens while the music is paused stays hidden from the start, and one that hears nothing from the app for 20 seconds counts the music as stopped. Previews in the Theme Gallery and the Theme Editor never hide.

### Music Reaction

| Variable      | Default | What it does                                                                                                                            |
| ------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `--spectrum`  | `off`   | Set to _1_ to ask for the music levels, so the theme can use _--energy_ (see below)                                                     |
| `--ring-bars` | `off`   | Set to a number, for example _48_, to add a ring of that many bars around a record (for themes that use it)                             |
| `--eq-bars`   | `8`     | How many equalizer bars, 1 to 256 (a number outside that gives 8). With more than 8, the bars follow 64 finer bands, spread across them |
| `--eq-steps`  | `16`    | How many blocks each bar snaps to, for the LED look. _0_ makes the bars smooth                                                          |
| `--eq-mirror` | `off`   | Set to _1_ to put the bass in the middle, with the high notes on both sides                                                             |
| `--eq-fall`   | `1`     | About how many seconds the bars take to fall after a beat, 0 to 10. _0_ drops them at once. The ring of bars uses it too                |
| `--eq-peaks`  | `off`   | Set to _1_ for a marker above each bar that shows how high it just was. _--eq-peak-color_ sets its color                                |

The included themes with an equalizer also take these. A theme you write uses them only where you put them in its CSS, for example _#eq { gap: var(--eq-gap, 4px); }_:

| Variable         | What it does                                                                  |
| ---------------- | ----------------------------------------------------------------------------- |
| `--eq-bar-width` | How wide each bar is. In _strip_ the bars fill the width, so it has no effect |
| `--eq-gap`       | The space between the bars                                                    |
| `--eq-color`     | The color of the bars. Without it, they use `--accent`                        |

The equalizer (_#eq_) turns the music levels on by itself when a theme shows it.

### Sound Wave

A theme shows the sound wave with _#wave { display: block; }_. It's a line that moves with the sound, like in _oscilloscope_, or a waveform of the last seconds, like in _waveform_. The loudest moment of the last few seconds fills its height, whatever the player's volume.

| Variable         | Default    | What it does                                                                                                            |
| ---------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| `--wave-color`   | `--accent` | Color of the line or the bars                                                                                           |
| `--wave-width`   | `2px`      | How thick the line or each bar is                                                                                       |
| `--wave-height`  | `60px`     | How tall the loudest moment is                                                                                          |
| `--wave-steady`  | `0`        | How calmly the line moves, 0 to 0.95. Higher is calmer, but follows the music a little later. A waveform doesn't use it |
| `--wave-seconds` | `off`      | Set to a number of seconds, 1 to 60, to show a waveform of that much of the song instead of the line                    |
| `--wave-bars`    | `100`      | How many bars the waveform has, 1 to 256. _0_ draws one solid shape                                                     |
| `--wave-mirror`  | `on`       | Set to _0_ to let the waveform grow up from the bottom, instead of both ways from the middle                            |

### Showing and Hiding Parts

Each one is _1_ to show the part or _0_ to hide it. Left out, the part stays as the theme has it.

| Variable        | Part                                                                            |
| --------------- | ------------------------------------------------------------------------------- |
| `--show-cover`  | The cover                                                                       |
| `--show-title`  | The title                                                                       |
| `--show-artist` | The artist                                                                      |
| `--show-album`  | The album                                                                       |
| `--show-bar`    | The progress bar                                                                |
| `--show-time`   | The times                                                                       |
| `--show-eq`     | The equalizer. It only shows something in themes that style its bars, like _eq_ |
| `--show-wave`   | The sound wave. In a theme that doesn't place it, it lands beside the text      |

A part the theme hides, shown with _1_, gets a plain layout: the times sit at both ends of a row, and the equalizer's bars side by side. A theme that shows the title and artist on one line (_#line_, like _ticker_) shows them twice if you switch the title or artist on.

## Values the overlay sets for you

Don't set these in a theme. Read them in your CSS.

| Name                          | What it is                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `--energy`                    | Bass level, 0 to 1. Good for glows and pulses: `box-shadow: 0 0 calc(10px + var(--energy) * 30px) red;`                        |
| `--progress`                  | How far into the song, 0 to 1                                                                                                  |
| `--cover`                     | The cover as an image, for example _background-image: var(--cover);_ (good for blurred backgrounds)                            |
| `--level`                     | Height of each equalizer bar, 0 to 1                                                                                           |
| `--peak`                      | Height of each bar's peak marker, 0 to 1 (only with _--eq-peaks: 1_)                                                           |
| `data-playing` on `#overlay`  | _1_ while playing, _0_ while paused                                                                                            |
| `data-live="1"` on `#overlay` | The song has no end time (live radio, streams). The progress bar and times are hidden by default                               |
| `data-skip` on `#overlay`     | Present for a moment right after the song changes                                                                              |
| `data-phase` on `#overlay`    | _visible_ normally. For popup themes it goes through _station_ (the first card), _track_ (the title and artist), and _hidden_. |

Example: _#overlay[data-playing="0"] #title { opacity: 0.5; }_ dims the title while paused.

## Elements you can style

Besides the variables, you can write normal CSS for these.

| Element                                 | What it is                                                                                                                        |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `#overlay`                              | The whole panel (_::before_ and _::after_ are free for extra shapes)                                                              |
| `#artwork`                              | The cover                                                                                                                         |
| `#song-info`                            | The text column (_::before_ and _::after_ are free too)                                                                           |
| `#title`, `#artist`, `#album`           | The text lines                                                                                                                    |
| `#line`                                 | Title and artist on one line (hidden unless a theme shows it)                                                                     |
| `#progress`, `#progress-bar`            | The bar and its fill                                                                                                              |
| `#time`, `#time-elapsed`, `#time-total` | The times (hidden unless a theme shows it)                                                                                        |
| `#eq`                                   | The equalizer (hidden unless a theme shows it)                                                                                    |
| `#ring`, `#ring i`                      | The ring of bars, when `--ring-bars` is set                                                                                       |
| `--a`, `--v` on `#ring i`               | Each ring bar's angle, and its level (0 to 1)                                                                                     |
| `#label`, `#station`                    | `#label` holds "NOW PLAYING", and `#station` the popup's first card. Both are hidden by default                                   |
| `#extra-1` to `#extra-8`                | Eight spare, empty elements for drawing shapes. Each one also has _::before_ and _::after_, so you can draw up to 24 more shapes. |

Hidden elements stay hidden until your theme shows them, for example _#time { display: block; }_ or _--show-time: 1_

### Drawing with the spare elements

The `#extra-N` elements are hidden by default. To use one, show it and place it yourself:

_#extra-1 { display: block; position: absolute; left: 20px; top: 20px; width: 100px; height: 60px; background: red; }_

Their positions are measured from the top left corner of `#overlay`. A _::before_ or _::after_ on any element needs _content: ""_ or it won't appear.

## Shadows and Glows

Shadows are used in three places: `--text-shadow` (the text), `--artwork-shadow` (the cover), and any _box-shadow_ you write in your own rules (the panel, the bar, the spare elements).

### Text Shadow

A text shadow has four parts, in this order:

| Part     | What it does                                                        |
| -------- | ------------------------------------------------------------------- |
| x offset | Moves the shadow sideways. Positive is right, negative is left      |
| y offset | Moves the shadow up or down. Positive is down, negative is up       |
| blur     | How soft the edge is. _0_ is a hard edge, bigger is softer          |
| color    | The color, including transparency, for example _rgba(0, 0, 0, 0.6)_ |

Example: _--text-shadow: 1px 1px 3px black;_

### Box Shadow and Artwork Shadow

A box shadow has one more part, which goes after the blur:

| Part   | What it does                                                             |
| ------ | ------------------------------------------------------------------------ |
| spread | Makes the shadow bigger (positive) or smaller (negative) than the box    |
| inset  | Put this word first to draw the shadow inside the box instead of outside |

Example: _--artwork-shadow: 0 4px 12px 2px rgba(0, 0, 0, 0.5);_

### Glows

A glow is a shadow with no offset, so it spreads evenly in every direction: _0 0 12px cyan_. A bigger blur gives a softer, wider glow.

### Several shadows at once

Separate shadows with commas. The first one is drawn on top. A bright, tight shadow with wider ones behind it makes a neon look:

_--text-shadow: 0 0 4px #fff, 0 0 12px #0ff, 0 0 28px #0ff;_

### Glows that follow the music

The overlay sets _--energy_ (0 to 1, the bass level) when the theme asks for the music levels with _--spectrum: 1_. A theme that shows the equalizer gets them anyway. Use it to make a glow pulse:

`:root { --spectrum: 1; } #overlay { box-shadow: 0 0 calc(10px + var(--energy) * 30px) red; }`

The _pulse_ and _bass_ examples in _static/themes/examples/_ show two more ways to use it.

### Things to watch for

- **Glows outside the overlay are cut off.** See _--offset_ and the _Tips_ section.
- **Text glows can be clipped.** The title, artist, and album boxes hide anything outside them so long text can scroll. A large text glow gets cut off at the box edges. Add vertical padding and cancel it with a negative margin, for example _#title, #artist, #album { padding: 8px 0; margin: -8px 0; }_. Use vertical padding only, because horizontal padding changes when the text starts to scroll.
- **A _clip-path_ cuts shadows too.** A shadow is drawn outside the shape, so anything with _--clip_ or _clip-path_ won't show its shadow.
- **A soft gradient is cheaper than a blur.** _radial-gradient(closest-side, cyan, transparent)_ on a spare element makes a glow that costs much less CPU than a big blur or shadow.

## Tips

- **Cut-off glows**. Anything drawn outside the overlay is cut off at the edge of the page. Set _--offset_ to give it room, and make the OBS browser source bigger by twice that amount in width and in height.
- **Heavy effects**. Big blurs and many animated layers use CPU in OBS. A gradient looks the same as blur for glows and costs far less.
- **Cover backgrounds in Firefox**. A theme that uses both `var(--cover)` and `var(--progress)` can flicker in Firefox. It's fine in OBS, which uses a different browser engine. To stop it, add `@property --progress { syntax: "<number>"; inherits: false; initial-value: 0; }`, and put `--progress: inherit;` on each element inside `#overlay` that uses it.
- **Test backgrounds**. The gallery has color swatches (dark, black, white, green, checker) to check transparent themes.
- **Fonts**. Put font files in _static/fonts/custom_ and use them by name, for example _--font: "Open Sans";_. The name is the file's, without the weight: _Open_Sans-Bold.ttf_ is _Open Sans_. The Theme Editor lists them too. Someone you share the theme with needs the same font files.
- **Sharing**. A theme is one file, so you can share it by sending the _.css_ file.

## Using themes from other people

Now Playing only lets themes load files from the app itself, so a theme can't contact other websites. Images and fonts from `http://` or `https://` addresses won't load. Put them in `static/fonts` or another folder under `static`, and link to them with a path like `/fonts/MyFont/MyFont-Bold.ttf`.
