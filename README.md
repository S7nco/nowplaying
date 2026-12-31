# Now Playing Overlay

A small Windows app that shows what's playing in **Apple Music** or **Spotify** as an overlay for your stream, in OBS or any program that can show a web page. Pick a theme, paste its address into OBS, and it follows your music.

**[Download the latest version](https://github.com/S7nco/nowplaying/releases/latest)**
(get the file named `NowPlaying-....zip` under **Assets**, not **Source Code**)

<img src="docs/gallery.png" alt="The Theme Gallery, with a big preview of the picked theme" width="800">

## Features

- Shows the song title, artist, album and cover, with a progress bar and optional times.
- Follows whichever player is playing. Besides Apple Music and Spotify, you can add other apps that show up in Windows' media controls (tested with Windows Media Player and YouTube in Firefox).
- An equalizer, a sound wave, and glows that move with your music.
- Can pop up only when the song changes, or hide while the music is paused.
- A Theme Gallery to see every theme running before you pick one.
- A Theme Editor to change colors, fonts, sizes and much more without writing any code.
- Themes are plain CSS files, so you can also [write your own](THEMES.md).
- Runs in the system tray, using about 15 MB of memory and almost no CPU. The app's window uses more while it's open.

## Requirements

- Windows 10 or 11
- The Apple Music app for Windows, or the Spotify desktop app
- OBS Studio, or another program that can show a web page
- Microsoft Edge WebView2, for the app's own window. Windows 11 has it, and so do most Windows 10 PCs. Without it, the pages open in your browser instead

## Quick Start

1. Download `NowPlaying-....zip` from the [latest release](https://github.com/S7nco/nowplaying/releases/latest) and unzip it anywhere.
2. Run `nowplaying.exe`. An icon appears in the system tray.
3. **Spotify only:** in Spotify's settings, turn on **Show desktop overlay when using media keys**. Spotify only tells Windows what it's playing when this is on.
4. Play a song.
5. Left-click the tray icon to open the Theme Gallery. Click a theme you like, then **Copy URL**.
6. In OBS, add a **Browser** source. Paste the address, and set the width and height to the size shown under the address in the gallery.

To skip the gallery, use `http://localhost:5000/overlay.html` with a width of 620 and a height of 180. That's the default theme.

<img src="docs/overlay-in-obs.png" alt="An overlay in an OBS scene" width="800">

**If Windows says it protected your PC:** the app isn't code-signed, so Windows may warn you. Choose **More info > Run anyway**. To avoid the warning, right-click the zip before unzipping it, choose **Properties**, tick **Unblock**, and click **OK**. The full source is in this repository.

**To check the download:** run `Get-FileHash NowPlaying-....zip` in PowerShell, and compare the result with the code in the `.sha256` file next to the zip on the release page. They should match.

## The App

Left-click the tray icon to open the app's window. The Gallery, Theme Editor and Settings are tabs at the top. Closing the window leaves the app running in the tray, and the window opens in the same place next time.

The pages also work in a browser, for example at `http://localhost:5000/gallery.html`.

> **Streaming?** The app's window is hidden from OBS, screenshots and screen sharing, so it won't show on your stream. You can change that in **Settings > Privacy**. Overlays always show.

### Theme Gallery

The big preview shows the theme you picked, running with your current song, or a sample when nothing is playing. Click any other theme to see it there. It gets smaller as you scroll down, and a click on it takes you back to the top.

- **Address and size:** next to the preview are the theme's address for OBS and the size to use. The address shows as dots until you click it or its eye, and **Copy URL** works either way. **1×**, **1.5×** and **2×** change both.
- **Buttons:** **Copy URL** copies the address, **Open** shows the overlay in your browser, and **Customize** opens the theme in the Theme Editor. To copy another theme's address without opening it first, hover over the theme and click the copy icon next to its star.
- **Sidebar:** search, or pick a list such as Favorites or Seasonal. Under **Includes** you can find themes with a certain feature, such as an equalizer. If you pick several, you see the themes that have all of them. The button at the top shrinks the sidebar to only icons.
- **Favorites:** click the star on a theme. Favorites come first in the gallery, and they're also in the tray menu.
- **Preview background:** the colored dots show the themes on a dark, black, white, green or checkered background, which helps with see-through themes.
- **Pause previews** freezes all the previews. **Replay popup** plays a popup theme's popup again.

You can link straight to a theme by putting its name at the end, like `http://localhost:5000/gallery.html#neon`.

### Theme Editor

Change a theme and watch the preview update: colors, fonts, sizes, shadows, borders, the equalizer and more. You only see the settings that the theme responds to. Your version is saved as a new theme, and the included themes stay as they are.

It also keeps drafts of unsaved work and earlier versions of your themes, and can import and export themes to share them.

**[How to use the Theme Editor](EDITOR.md)**

<img src="docs/editor.png" alt="The Theme Editor" width="800">

### Settings

Tune the equalizer to your music, add players, choose who can connect, start the app with Windows, and pick a light, dark or black look for the app. Changes are saved as you make them.

**[Every setting explained](SETTINGS.md)**

<img src="docs/settings.png" alt="The Settings page" width="800">

### The Tray Menu

Hover over the icon to see the current song. Right-click it for the menu:

<img src="docs/tray-menu.png" alt="The tray menu">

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
| Quit               | Closes the app                                                                                                                                                       |

**Open in Browser** and **Copy URL** list your favorites. Until you star a theme, they show the `tray_themes` list from [`config.toml`](SETTINGS.md#configtoml).

## Size and Scale

Every theme has its own size, and the browser source in OBS has to match it. If it's too small, the overlay gets cut off. The gallery shows the right size for each theme at **1×**, **1.5×** and **2×**, including the room its glows need.

Make an overlay bigger with its scale instead of stretching the source in OBS. The text is redrawn at the new size, so it stays sharp. For the default theme:

| Scale | Browser Source Size | Good For                            |
| ----- | ------------------- | ----------------------------------- |
| 1     | 620 x 180           | 1080p streams                       |
| 1.5   | 930 x 270           | 1440p, or a larger overlay on 1080p |
| 2     | 1240 x 360          | 4K                                  |

### Address Options

The gallery adds these for you. To type them yourself, start with `?` and put `&` between them, like `http://localhost:5000/overlay.html?theme=eq&scale=1.5`.

| Option  | What it does                                                                                                         | Example      |
| ------- | -------------------------------------------------------------------------------------------------------------------- | ------------ |
| `theme` | Picks a theme from any folder in `static/themes`                                                                     | `?theme=eq`  |
| `bg`    | Page background color, for testing in a browser. A normal browser shows black by default. OBS is always transparent. | `?bg=gray`   |
| `scale` | Makes the whole overlay bigger or smaller                                                                            | `?scale=1.5` |

## Your Own Themes and Fonts

The easiest way to make a theme is the [Theme Editor](EDITOR.md). To write one by hand, see [THEMES.md](THEMES.md), which lists everything a theme can change.

Themes live in `static\themes`:

| Folder          | What's in it                                                                       |
| --------------- | ---------------------------------------------------------------------------------- |
| `styles`        | Finished styles, such as Strip, Oscilloscope and Waveform                          |
| `game-inspired` | Themes inspired by games                                                           |
| `seasonal`      | Themes for the seasons and holidays                                                |
| `examples`      | Small themes that each show one feature, such as the equalizer, popup mode or time |
| `custom`        | Your own themes. Updates never touch this folder                                   |

- **Adding a theme:** use **File > Import** in the Theme Editor, or put the `.css` file in `custom`. The name can only have letters, numbers, `-` and `_`, like `my-theme.css`.
- **Adding a folder:** a new folder in `static\themes` gets its own list in the gallery. Its name follows the same rule.
- **Adding a font:** put the font file (`.ttf`, `.otf`, `.woff` or `.woff2`), or a whole unzipped font folder, in `static\fonts\custom`. It shows up at the end of **Text > Font** in the Theme Editor.
- **Seeing your changes:** refresh the gallery or the editor after adding something. In OBS, right-click the browser source and choose **Refresh the cache of current page**.
- **Two themes with the same name:** the one in `custom` is used first and the one in `examples` last. The other folders go in alphabetical order.

## OBS on Another PC

By default, only this PC can reach the app. To use the overlay on a second PC, or open the gallery on a phone:

1. Go to **Settings > Network** and choose **Other devices on my network too**.
2. Click **Restart Now**. If Windows asks about network access, allow **Private networks**.
3. Right-click the tray icon, choose a theme under **Copy Network URL**, and paste the address into OBS on the other PC.

The address looks like `http://192.168.1.21:5000/overlay.html`. Settings shows it too, as dots until you click it or its eye, so it isn't seen on your stream.

You can use this PC's name instead of the numbers, like `http://DESKTOP-ABC:5000/overlay.html`. If your network adds something to the name, like `desktop-abc.lan`, add it under **Other names for this PC** in Settings.

Other devices can only look: changing anything, and opening Settings, only works on the PC running the app.

## Updating

1. Quit the app from the tray menu.
2. Unzip the new release to the same place as before, so its `NowPlaying` folder lands on top of your old one.
3. Choose **Replace** when Windows asks.

Your settings, favorites, themes and fonts aren't in the zip, so they stay as they are.

**Moving to a new folder instead?** Copy these over from the old one: `config.toml`, `favorites.json`, `window.json`, `backups`, `static\themes\custom` and `static\fonts\custom`. If you use **Start with Windows**, turn it on again in Settings so it points to the new folder.

## Troubleshooting

- **The overlay is blank.** Check that a player is playing, and look at the first line of the tray menu to see what the app detects. A theme with **Hide when paused** on is also blank while the music is paused, and while Now Playing isn't running.
- **Spotify isn't detected.** Turn on **Show desktop overlay when using media keys** in Spotify, then restart Spotify. Make sure it's the desktop app: the web player shows up under your browser's name.
- **The equalizer doesn't move.** In **Settings > Players**, check that the process name matches the player in Task Manager (**Details** tab).
- **The equalizer is always full, or barely moves.** See [Tuning the equalizer](SETTINGS.md#tuning-the-equalizer).
- **The app's window is missing or black in OBS or a screenshot.** That's **Hide this window on stream**, in **Settings > Privacy**.
- **The port is already in use.** Another program is using port 5000. Change the port in **Settings > Network** and click **Restart Now**. If the app can't start, change `port` in [`config.toml`](SETTINGS.md#configtoml).
- **A new theme isn't showing.** Refresh the gallery. Check that the file name only has letters, numbers, `-` and `_`, and that Windows isn't hiding a second ending, like `mytheme.css.txt`. Skipped themes are listed in `nowplaying.log`.
- **The overlay doesn't load on another PC or phone.** Follow [OBS on Another PC](#obs-on-another-pc). `localhost` only works on the PC running the app.
- **Something else is wrong.** Choose **Open Log** in the tray menu. If the app closed by itself, look at `nowplaying.old.log` next to `nowplaying.exe` instead.

### Reporting Problems and Ideas

Open an [issue](https://github.com/S7nco/nowplaying/issues). For a problem, include your app version (shown in the tray menu), your Windows version, which player you use, and the contents of the log. Ideas are welcome there too.

The log doesn't include your Windows user name or what you listen to, but look through it before you post it.

## Privacy

Now Playing runs on your PC. It doesn't send anything to the internet: no statistics, no tracking and no update checks. The **Version** item in the tray menu only opens the releases page when you click it.

**What it reads**

- The song that's playing, from Windows' media controls: title, artist, album, cover and position. It's what Windows shows in its own volume popup.
- The sound of your music player only, for the equalizer. It's never saved or sent anywhere.

**What it saves**, next to `nowplaying.exe`

- `config.toml`: your settings
- `favorites.json`: your favorite themes
- `window.json`: the size and place of the app's window
- `backups`: earlier versions of your own themes, and drafts of unsaved changes
- `static\themes\custom`: the themes you save
- `static\cover.jpg`: the current song's cover, for the overlay
- `nowplaying.log` and `nowplaying.old.log`: what the app did

**Outside that folder**

- The pages remember a few choices in your browser, such as the page look and the preview background. The app's own window keeps them in `%LOCALAPPDATA%\io.github.s7nco.nowplaying`.
- **Start with Windows** adds a `NowPlaying` entry to your startup list in the registry. Turning it off removes it.

**Who can connect:** only this PC, unless you [allow other devices](#obs-on-another-pc). Other websites open in your browser can't read what you're playing or change anything, and themes can't contact other websites.

If your browser says a website wants to reach devices on your network, decline it unless you trust that site and expected it. Now Playing's own pages don't need that permission.

## Building from Source

You need [Rust](https://rustup.rs) 1.97 or newer. Then:

```
cargo build --release
```

The program is created at `target\release\nowplaying.exe`, and uses the `static` folder in the project. Its icon is orange, so you can tell it from a downloaded release, which has a blue one.

To make a release zip, run `package.ps1`. **Start with Windows** only works from an unzipped release, which has `static` next to the program.

## Credit and License

This project is licensed under the MIT License. See [LICENSE](LICENSE).

The fonts in `static/fonts` are licensed under the SIL Open Font License. Each font's license is in its own folder.

The themes in `static/themes/game-inspired` are original CSS made to echo the look of games. They aren't affiliated with or endorsed by any game or publisher, and they use no logos or artwork from those games.
