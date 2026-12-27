# Now Playing Overlay

A small Windows app that shows what's playing in **Apple Music** or **Spotify** as an overlay for OBS or Twitch streams. It runs in the system tray,
serves the overlay as a local web page, and ships with themes, an audio equalizer, a progress bar, and a popup mode.

**[Download the latest version](https://github.com/S7nco/nowplaying/releases/latest)**
(get the file named `NowPlaying-....zip` under **Assets**, not **Source Code**)

<img src="docs/gallery.png" alt="Theme Gallery" width="800">

## Features

- Song title, artist, album, cover art, and a progress bar with optional elapsed / total time.
- Works with the Apple Music app for Windows and the Spotify desktop app, and follows whichever one is playing (when nothing is playing, it stays on the one you last used). Other apps that show up in Windows' media controls can be added in Settings (tested with Windows Media Player and YouTube in Firefox).
- Live equalizer with 8 to 256 bars, in blocks or smooth, with optional peak markers, and music-reactive glows, driven by the player's audio.
- Popup mode: appears when the song changes, then fades out.
- Can hide itself while the music is paused, and come back when it plays again (off unless you turn it on for a theme).
- A Theme Gallery to preview every theme, with search, folder and feature filters, favorites and test backgrounds. Click a theme to see it bigger, with the exact OBS size.
- A sound wave that moves with the music: a line like on an oscilloscope, or a waveform of the last few seconds.
- A Theme Editor to show or hide parts of the overlay and change a theme's colors, equalizer, gradients, fonts (your own too) and text style, sizes, shadows, borders, cover filters, and popup timing, see it as you go, hold Compare to see the original, and save, rename, import, export or delete your own themes. It keeps earlier versions of them, and drafts of unsaved work.
- A Settings page for the equalizer, players, network, starting with Windows and the page look, with no files to edit.
- Auto, Light, Dark and Black looks for the Gallery, Editor and Settings pages, picked in Settings (Auto follows Windows).
- Themes are plain CSS files. Examples are included, and you can make your own ([how to make a theme](THEMES.md)).
- Runs quietly in the system tray, with a status line showing the current song.
- Written in Rust. Uses a few MB of memory and almost no CPU.

## Requirements

- Windows 10 or 11
- Microsoft Edge WebView2 for the app's own window. Windows 11 has it, and so do most Windows 10 PCs. Without it, the pages open in your browser instead
- The Apple Music app for Windows, or the Spotify desktop app
- OBS Studio (or any program that can show a web page)

## Quick Start

1. Download `NowPlaying-...zip` from the [latest release](https://github.com/S7nco/nowplaying/releases/latest) and unzip it anywhere.
    - To check the download, compare `Get-FileHash NowPlaying-....zip` (in PowerShell) with the code in the `.sha256` file next to the zip on the release page. They should match.
2. Run `nowplaying.exe`. An icon appears in the system tray.
3. Start playing something in Apple Music or Spotify.
4. In OBS, add a Browser source with:
    - URL: `http://localhost:5000/overlay.html`
    - Width: 620, Height: 180

<img src="docs/overlay-in-obs.png" alt="Overlay in an OBS scene" width="800">

To try another theme, change the address, for example, `http://localhost:5000/overlay.html?theme=eq`. You can also right-click the tray icon and use **Open in Browser** or **Copy URL**.

Windows may warn you ("Windows protected your PC") because the app is not code-signed. Choose **More info > Run anyway**. To avoid the warning, right-click the zip before unzipping it, choose **Properties**, tick **Unblock**, and click **OK**. The full source is in this repository.

To start the app with Windows, turn on **Start with Windows** in the tray menu or in Settings.

### Updating

Quit the app from the tray, then unzip the new release to the same place as before, so its `NowPlaying` folder lands on top of your old one. Choose **Replace** when Windows asks. Your `config.toml`, `favorites.json`, custom themes and custom fonts are not in the zip, so they stay as they are.

If you unzip into a new folder instead, copy `config.toml`, `favorites.json`, `backups`, `static\themes\custom` and `static\fonts\custom` over from the old one. If you forget `favorites.json`, open the Theme Gallery once and it copies the stars saved in your browser back into the app.

If you use **Start with Windows** and move the app to a new folder, open Settings and turn it on again so it points to the new location.

### Spotify

In Spotify, open Settings and turn on **Show desktop overlay when using media keys**. Spotify only tells Windows what it is playing when this is on.

## Theme Gallery

Left-click the tray icon to see every theme running, or open `http://localhost:5000/gallery.html` in your browser. The previews show your current song, or a sample when nothing is playing.

- Search themes, filter by folder, and use the **Includes** row to find themes with specific features. Picking several shows only themes that have all of them
- Click **Open** to open a theme, or **Copy URL** to paste it into OBS
- Click a preview to enlarge it. The enlarged view shows the theme's OBS browser source size, its URL, and a scale control (1x, 1.5x, 2x) that updates both. Popup themes get a **Replay popup** button
- Each card shows the theme's OBS size (width x height), including any room it needs for glows
- Link straight to a theme with `gallery.html#name`, e.g. `http://localhost:5000/gallery.html#neon`
- Open the Settings page with the **Settings** button at the top (only shown on the PC running Now Playing)
- Click the star on a theme to add it to your **Favorites**, which appear at the top of the page
- Use the colored dots to preview themes on a dark, black, white, green, or checkered background (useful for transparent themes)
- Use **Pause previews** to freeze the previews
- Click **Customize** on a preview to open that theme in the **Theme Editor**

Your favorites also appear in the tray menu, under **Open in Browser** and **Copy URL**. They are saved in `favorites.json` next to the app. Until you star something, the tray uses the `tray_themes` list from `config.toml`.

<img src="docs/enlarged-view.png" alt="Enlarged View" width="800">

### Theme Editor

Change a theme and watch the preview update. It shows only the controls that theme responds to. Drag a slider, type an exact number or color code, and use **Undo**, **Redo** (Ctrl+Z, Ctrl+Y), ↺ beside a setting, or **Edit > Reset All**. Hold **Compare** to see the theme without your changes.

Pick a part of the overlay at the top: **Text**, **Title**, **Artist**, **Album**, **Time**, **Cover**, **Progress bar**, **Equalizer**, **Sound wave**, **Panel**, **Theme colors**, or **Popup**. Only the parts the theme uses are shown, and a dot marks the ones you've changed.

Most parts start with a **Show** switch, to hide that part of the overlay. When the equalizer is showing, **Equalizer** has its settings: how many bars (8 to 128), blocks or smooth, bass on the left or in the middle, bar width, gap and color, peak markers, and how fast the bars fall. In themes with one, **Sound wave** has its color, thickness and height, how calmly the line moves, and for a waveform how many seconds and bars it shows. **Hide when paused**, in **Panel**, hides the overlay while the music is paused or stopped, after the wait you pick. You see it in OBS, not in the preview.

Shadows, borders, filters and the background are one line each, showing what they're set to. Click a line to open it. Each shadow, filter and gradient color has its own card: click a card to edit it, or remove it with **×**. Shadows and filters can also be moved, or switched **Off** without losing their settings (ones that are off aren't saved).

Changing the overlay's width or height changes its OBS size too: the size to use is shown under the preview.

The tab at the top shows the theme you're editing, and whether it's **custom** (one of yours) or **included**.

- **File > Open:** picks another theme to edit.
- **Save** (Ctrl+S): updates the custom theme you're editing. On an included theme, Ctrl+S does **Save As** instead.
- **File > Save As** (Ctrl+Shift+S): asks for a theme name and keeps your changes as a new theme in `static\themes\custom`, and it appears in the gallery. If a name can't be used, the box says why as you type.
- **File > Rename:** gives one of your own themes a new name, saving your changes first. Update the `?theme=` part of the URL in OBS, or the source shows the plain style.
- **File > Restore:** brings back an earlier version of one of your own themes, or one you deleted. The app keeps a copy before you save over a theme (at most one every 10 minutes) and before you delete one, and holds on to the last 10 copies of each theme. Restoring keeps a copy of the version you have now too.
- **File > Import:** adds a theme from a `.css` file, such as one someone exported and shared. It asks for a name first, and it never replaces a theme you have.
- **File > Export:** downloads the theme, with your changes, as a `.css` file to keep or share.
- **File > Delete:** removes one of your own themes, after asking. OBS sources using it show the plain style. **File > Restore** can bring it back. Rename and Delete are grayed out for included themes.
- **Replace custom-neon:** what **Save** says when you open an included theme, such as Neon, that you already have a version of. It starts again from the original, so earlier changes to `custom-neon` are gone from it, but **File > Restore** has a copy. To build on them, open `custom-neon` instead.
- **Auto save:** about 30 seconds after a change, the app keeps a draft of everything you haven't saved, in case the page or the PC closes. The theme itself only changes when you save. The next time you open that theme, the editor asks whether to bring the draft back. You can switch it off in **Settings > Theme Editor**.
- The included themes can't be overwritten, and saving only works on the PC running the app.
- **Edit > Copy CSS:** copies the whole theme as text, with your changes at the end.
- **Preview:** changes the background behind the preview. Popup themes get **Replay popup** to play the popup again with your timing.

<img src="docs/editor.png" alt="Theme Editor" width="800">

## Settings

Right-click the tray icon and choose **Settings** to open them in the app's own window, or open `http://localhost:5000/settings.html` in your browser. Changes are saved to `config.toml` as you make them, and your comments in that file are kept.

- **Equalizer:** adjust the bars while watching them move to your music, both as 8 bars and as 64. **Lowest note** and **Highest note** choose which part of the music they cover
- **Players:** add or remove players. **Detected right now** lists the media apps Windows can see, each with an **Add** button
- **Browsers:** if you add one, such as Firefox, any video or audio it reports to Windows can show on the overlay, not just music, and the equalizer reacts to all of the browser's sound
- **Network:** choose who can connect, change the port, and add other names for this PC. If a change needs a restart, a **Restart Now** button appears
- **Privacy:** **Hide this window on stream** keeps the app's own window out of OBS, screenshots and screen sharing. It's on by default. The Windows file picker for Import and pages open in your browser can still be seen. This PC's network address and other names show as dots until you click them
- **Theme Editor:** switch off **Auto save drafts** if you don't want the editor to keep your unsaved changes
- **Startup:** start Now Playing when you sign in to Windows
- **Appearance:** choose how the Gallery, Editor and Settings pages look: Auto (follows Windows), Light, Dark, or Black, a true black page that's easier on OLED screens. This one is saved in your browser, not in `config.toml`

Settings can only be opened on the PC running Now Playing at `http://localhost:5000/settings.html`.

<img src="docs/settings.png" alt="Settings page" width="800">

## The tray menu

Left-click the tray icon to open the Theme Gallery in the app's own window. Closing the window leaves the app running, and it opens in the same place next time. Right-click the icon for the menu:

![Tray menu](docs/tray-menu.png)

| Item               | What it does                                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status line        | Shows the current song and whether it is playing or paused. Reads "No Song Detected" when a player is open but idle, and "Application Not Running" when none is open |
| Theme Gallery      | Opens the Theme Gallery                                                                                                                                              |
| Settings           | Opens the Settings page                                                                                                                                              |
| Open in Browser    | Opens the overlay in one of your favorite themes                                                                                                                     |
| Copy URL           | Copies the overlay address for one of your favorite themes                                                                                                           |
| Copy Network URL   | Only when `bind_address` lets other devices connect. Copies the overlay address with this PC's network address, for OBS on another computer                          |
| Start with Windows | Turns starting at sign-in on or off. A checkmark shows when it's on                                                                                                  |
| Open Log           | Opens `nowplaying.log`, which helps when something isn't working                                                                                                     |
| Version            | Shows which version you're running. Click it to see the releases page                                                                                                |
| Restart            | Restarts the app. Needed after changing the port or who can connect                                                                                                  |
| Quit               | Closes the app.                                                                                                                                                      |

Hover over the icon to see the current song.

## URL Options

Add these to the overlay address, for example `http://localhost:5000/overlay.html?theme=eq&scale=1.5`. Combine options with `&`.

| Option  | What it does                                                                                                         | Example      |
| ------- | -------------------------------------------------------------------------------------------------------------------- | ------------ |
| `theme` | Picks a theme from any folder in `static/themes`                                                                     | `?theme=eq`  |
| `bg`    | Page background color, for testing in a browser. A normal browser shows black by default. OBS is always transparent. | `?bg=gray`   |
| `scale` | Makes the whole overlay bigger or smaller                                                                            | `?scale=1.5` |

### Choosing a scale

At normal size, the default overlay is 620 x 180 pixels. When you change the scale, set the OBS browser source width and height to match, or the overlay will be cut off or leave empty space.

The easiest way to get the right size for any theme: open it in the Theme Gallery and click its preview. The enlarged view shows the exact browser source size at each scale.

| Scale | Browser Source Size | Good For                            |
| ----- | ------------------- | ----------------------------------- |
| 1     | 620 x 180           | 1080p streams                       |
| 1.5   | 930 x 270           | 1440p, or a larger overlay on 1080p |
| 2     | 1240 x 360          | 4K                                  |

Some themes use their own size (set with `--overlay-width` and `--overlay-height`). For those, multiply that theme's size by the scale. Using `scale` is sharper than stretching the source in OBS, because the text is redrawn at the new size.

Themes with glows may also add empty space around the overlay (`--offset`). Make the browser source bigger by that amount on each side, or the glow gets cut off.

## Themes

Themes are CSS files:

- `static/themes/examples/` holds the example themes. Each one shows off a single feature (equalizer, popup mode, time display, blurred cover background, artwork size, beat pulse, bass meter, and so on).
- `static/themes/styles/` holds finished styles, such as Strip: 64 smooth equalizer bars along the bottom of the screen, or Oscilloscope and Waveform, which draw the sound itself.
- `static/themes/game-inspired/` holds themes inspired by games.
- `static/themes/seasonal/` holds seasonal themes.
- `static/themes/custom/` is for your own themes. Name the file with letters, numbers, `-` and `_` only, e.g. `my-theme.css`.

Your own fonts go in `static/fonts/custom/`: put in font files (`.ttf`, `.otf`, `.woff` or `.woff2`) or a whole unzipped font folder, then refresh the Theme Editor. They're at the end of **Text > Font**.

To make a new group, add a folder in `static/themes/` (same naming rule as theme files, e.g. `retro-games`). It shows up in the Theme Gallery as its own section and filter after you refresh the page. No code changes needed.

If two themes have the same name, the first one found is used: custom first, examples last, and the other folders in alphabetical order. Every setting a theme can change, with its default, is listed in [THEMES.md](THEMES.md).

A new theme file shows up in the Theme Gallery after you refresh the page. Star it there to add it to the tray menu. Editing an existing theme only needs a page refresh (in OBS: right-click the browser source and choose **Refresh the cache of current page**).

## Configuration

Most settings can be changed on the [Settings](#settings) page. To edit them by hand, copy `config.example.toml` to `config.toml` (next to `nowplaying.exe`). Every setting is optional. Changes are picked up within a couple of seconds while the app runs. `port` and `bind_address` need a **Restart**.

| Setting            | Default                              | What it does                                                                                                                    |
| ------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `port`             | 5000                                 | Port the overlay server uses                                                                                                    |
| `bind_address`     | `"127.0.0.1"`                        | Who can connect: `"127.0.0.1"` is this PC only. `"0.0.0.0"` lets other devices on your network connect (see Network Note)       |
| `allowed_hosts`    | `[]`                                 | Extra names the overlay can be opened by from other devices. IP addresses and this PC's own name always work (see Network Note) |
| `process_name`     | `"AmpLibraryAgent.exe, Spotify.exe"` | The players' process names, used to capture audio for the equalizer                                                             |
| `app_id_match`     | `"applemusic, spotify"`              | Part of the player's Windows media ID, used to find the right player                                                            |
| `tray_themes`      | `["default"]`                        | Themes shown in the tray menu until you pick favorites in the gallery                                                           |
| `eq_floor_db`      | `-73.0`                              | Equalizer level shown as an empty bar (see below)                                                                               |
| `eq_ceil_db`       | `-27.0`                              | Equalizer level shown as a full bar (see below)                                                                                 |
| `eq_tilt_db`       | `3.0`                                | How much each higher band is boosted (see below)                                                                                |
| `eq_min_hz`        | `60.0`                               | Where the first bar starts, in Hz: 20 to 1000 (see below)                                                                       |
| `eq_max_hz`        | `12000.0`                            | Where the last bar ends, in Hz: 2000 to 20000 (see below)                                                                       |
| `autosave`         | `true`                               | Keep a draft of unsaved changes in the Theme Editor. `false` turns it off                                                       |
| `hide_from_stream` | `true`                               | Keep the app's own window out of OBS, screenshots and screen sharing. `false` shows it there                                    |

`process_name` and `app_id_match` take a comma-separated list, matched by position: the first entry in each belongs to the first player, the second to the second player, and so on. The overlay follows the player that is playing, and stays on the last one when nothing is.

## Tuning the equalizer

Different music and volume settings can make the bars look too full or too flat. The easiest way to tune them is the **Equalizer** section in Settings, where the bars move as you drag the sliders. You can also edit these values in `config.toml`. The bars depend on the volume inside the player app, not the Windows volume.

| What you see                                  | What to change                                            |
| --------------------------------------------- | --------------------------------------------------------- |
| Bars always at the top or bouncing at the max | Raise `eq_ceil_db` (less negative, e.g. `-27` to `-22`)   |
| Bars barely moving                            | Lower `eq_ceil_db` (more negative) or lower `eq_floor_db` |
| Bars stay up when the music is quiet          | Raise `eq_floor_db` (less negative)                       |
| Right-hand bars too weak compared to the left | Raise `eq_tilt_db`                                        |
| Left-hand bars too weak compared to the right | Lower `eq_tilt_db`                                        |
| First bar barely moving                       | Raise `eq_min_hz` (e.g. `60` to `80`)                     |
| Last bars barely moving                       | Lower `eq_max_hz` (e.g. `12000` to `8000`)                |

Change one value at a time, by about 5 for the floor and ceiling and by about 0.5 for the tilt. The range (`eq_min_hz` and `eq_max_hz`) also moves the bass level that makes some themes glow, so check those after changing it.

## Troubleshooting

- **The overlay is blank.** Check that a player is playing, and look at the tray status line to see what the app detects. A theme with **Hide when paused** on is blank while the music is paused and while Now Playing isn't running.
- **Spotify isn't detected.** In Spotify, turn on **Show desktop overlay when using media keys**, then restart Spotify. Make sure it's the desktop app, since the web player in a browser shows up under the browser's name.
- **The equalizer doesn't move.** In Settings > Players, check that the process name matches the player in Task Manager (Details tab).
- **The port is already in use.** Another program is using port 5000. Change the port in Settings > Network and click **Restart Now**. If the app can't start, change `port` in `config.toml`.
- **A new theme isn't showing.** Refresh the Theme Gallery page. Check the file name uses only letters, numbers, `-` and `_`, and that Windows isn't hiding the extension and naming it `mytheme.css.txt`. Skipped themes are listed in `nowplaying.log`.
- **The overlay doesn't load from another PC or phone.** In Settings > Network, choose **Other devices on my network too**, click **Restart Now**, and use the address shown there instead of `localhost`.
- **Something else is wrong.** Look at `nowplaying.log` next to the exe. If the app closed by itself, the previous run's log is in `nowplaying.old.log`.

## Reporting problems and ideas

Open an [issue](https://github.com/S7nco/nowplaying/issues) with your app version (shown in the tray menu; 0.2.0 and later), your Windows version, which player you use and the contents of `nowplaying.log` (tray menu -> **Open Log**). Feature ideas are welcome there too.

The log doesn't include your Windows user name or what you listen to, but have a look through it before posting.

## Privacy

Now Playing runs entirely on your PC. It doesn't send anything to the internet: no statistics, no tracking, and no update checks (the **Version** item in the tray menu only opens the releases page when you click it).

**What it reads**

- The song that's playing (title, artist, album, cover, position), from Windows' media controls, the same information Windows shows in its volume popup.
- The audio of your music player only, to drive the equalizer. It's analysed as it plays and never saved or sent anywhere.

**What it saves**, next to `nowplaying.exe`

- `config.toml`: your settings
- `favorites.json`: your favorite themes
- `window.json`: the size and place of the app's window
- `backups`: earlier versions of your own themes, for **File > Restore**, and drafts of changes you haven't saved
- `nowplaying.log` and `nowplaying.old.log`: what the app did. They don't contain your Windows user name or song titles, but check them before posting them anywhere.
- `static\cover.jpg`: the current song's cover, for the overlay
- **Start with Windows**, if you turn it on, adds a `NowPlaying` entry to your Windows startup list in the registry. Turning it off removes it.

The Theme Gallery also remembers your favorites and preview background in your browser. The Settings page saves your page look (Auto/Light/Dark/Black) in your browser too. The app's own window remembers these separately, in `%LOCALAPPDATA%\io.github.s7nco.nowplaying`.

**Who can connect.** By default, only this PC. Other websites open in your browser can't read what you're playing or change anything. With `bind_address = "0.0.0.0"`, other devices on your network can view the overlay and gallery, but only this PC can change anything or see the settings (see Network Note).

Themes can only load files from the app itself, so a theme can't contact other websites (see [THEMES.md](THEMES.md)).

If a website tries to reach Now Playing, your browser may ask whether to allow access to devices on your network. Unless you trust that site and expected the request, decline it. The Settings page and gallery don't need this permission.

## Network Note

By default the overlay server only accepts connections from the same PC, so nothing else on your network can reach it. If OBS runs on another computer (a second streaming PC), or you want to open the gallery from a phone, go to **Settings > Network**, choose **Other devices on my network too**, and click **Restart Now**. In `config.toml`, the same setting is:

```
bind_address = "0.0.0.0"
```

Settings then shows the address to use. You can also right-click the tray icon and use **Copy Network URL**, which copies the overlay address ready to paste into OBS on another computer. To type it yourself, run `ipconfig` in the terminal and look for **IPv4 Address** to find it, e.g. `http://192.168.1.21:5000/overlay.html`. Windows may ask to allow network access the first time: allow **Private networks**. The app does not send any data to the internet.

You can also use the PC's name instead of its address, e.g. `http://DESKTOP-ABC:5000/overlay.html`. If your network adds something to the name (like `desktop-abc.lan`), add it under **Other names for this PC** in Settings.

## Building from Source

You need [Rust](https://rustup.rs) 1.95 or newer (the libraries the app uses require it). Then:

```
cargo build --release
```

The program is created at `target\release\nowplaying.exe`. It needs the `static` folder, and finds it in the project folder. Its icon is orange, so you can tell it from a downloaded release, which has a blue one. **Start with Windows** only works from a packaged copy, which has `static` next to the exe. To make a release zip yourself, run `package.ps1`.

## Credit and License

Fonts included in `static/fonts` are licensed under the SIL Open Font License. Each font's license is in its own folder.

The themes in `static/themes/game-inspired` are original CSS made to echo the look of games. They are not affiliated with or endorsed by any game or publisher, and they use no logos or artwork from those games.

This project is licensed under the MIT License. See [LICENSE](LICENSE).
