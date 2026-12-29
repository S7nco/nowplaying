# Settings

Open Settings with the **Settings** tab, or right-click the tray icon and choose **Settings**. Changes are saved to `config.toml` as you make them, and your own comments in that file are kept.

<img src="docs/settings.png" alt="The Settings page" width="800">

Settings only open on the PC running Now Playing. In a browser, they're at `http://localhost:5000/settings.html`.

Back to the [README](README.md).

## The Settings Page

- **Equalizer:** adjust the bars while watching them move to your music, both as 8 bars and as 64. See [Tuning the equalizer](#tuning-the-equalizer).
- **Players:** add or remove players. **Detected right now** lists the media apps Windows can see, each with an **Add** button. If you add a browser, such as Firefox, the overlay can show any video or audio it plays, not just music, and the equalizer reacts to all of the browser's sound.
- **Network:** choose who can connect, change the port, and add other names for this PC. If a change needs a restart, a **Restart Now** button appears. See [OBS on Another PC](README.md#obs-on-another-pc).
- **Privacy:** **Hide this window on stream** keeps the app's own window out of OBS, screenshots and screen sharing. It's on by default. It can't hide the Windows file picker for **Import**, or pages open in your browser.
- **Theme Editor:** switch off **Auto save drafts** if you don't want the editor to keep your unsaved changes.
- **Startup:** start Now Playing when you sign in to Windows.
- **Appearance:** choose how the app's pages look: Auto (follows Windows), Light, Dark, or Black, which is easier on OLED screens. This is saved in your browser, not in `config.toml`.

This PC's network address and other names show as dots until you click them, so they aren't seen on your stream. To hide the address, click the eye again or click anywhere on the page.

## Tuning the Equalizer

If the bars look too full or too flat, play some music and change these in **Settings > Equalizer**. The bars follow the volume inside the player app, not the Windows volume.

| What you see                                  | What to change                                   |
| --------------------------------------------- | ------------------------------------------------ |
| Bars always at the top or bouncing at the max | Raise **Ceiling** (closer to 0, e.g. -27 to -22) |
| Bars barely moving                            | Lower **Ceiling** (e.g. -27 to -32) or **Floor** |
| Bars stay up when the music is quiet          | Raise **Floor** (closer to 0)                    |
| Right-hand bars too weak compared to the left | Raise **Tilt**                                   |
| Left-hand bars too weak compared to the right | Lower **Tilt**                                   |
| First bar barely moving                       | Raise **Lowest note** (e.g. 60 to 80)            |
| Last bars barely moving                       | Lower **Highest note** (e.g. 12000 to 8000)      |

Change one at a time: about 5 for the ceiling and floor, and about 0.5 for the tilt. The lowest and highest note also change how some themes glow with the bass, so check those afterwards.

## config.toml

You don't need this file if you use the Settings page. To edit settings by hand, copy `config.example.toml` to `config.toml`, next to `nowplaying.exe`. Every setting is optional.

Changes are picked up within a couple of seconds. Only `port` and `bind_address` need a **Restart** from the tray menu.

| Setting            | Default                              | What it does                                                                                                                                                        |
| ------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `port`             | 5000                                 | Port the overlay server uses                                                                                                                                        |
| `bind_address`     | `"127.0.0.1"`                        | Who can connect: `"127.0.0.1"` is this PC only. `"0.0.0.0"` lets other devices on your network connect (see [OBS on Another PC](README.md#obs-on-another-pc))       |
| `allowed_hosts`    | `[]`                                 | Extra names the overlay can be opened by from other devices. IP addresses and this PC's own name always work (see [OBS on Another PC](README.md#obs-on-another-pc)) |
| `process_name`     | `"AmpLibraryAgent.exe, Spotify.exe"` | The players' process names, used to capture audio for the equalizer                                                                                                 |
| `app_id_match`     | `"applemusic, spotify"`              | Part of the player's Windows media ID, used to find the right player                                                                                                |
| `tray_themes`      | `["default"]`                        | Themes shown in the tray menu until you pick favorites in the gallery                                                                                               |
| `eq_floor_db`      | `-73.0`                              | Equalizer level shown as an empty bar (**Floor** in Settings)                                                                                                       |
| `eq_ceil_db`       | `-27.0`                              | Equalizer level shown as a full bar (**Ceiling** in Settings)                                                                                                       |
| `eq_tilt_db`       | `3.0`                                | How much each higher band is boosted (**Tilt** in Settings)                                                                                                         |
| `eq_min_hz`        | `60.0`                               | Where the first bar starts, in Hz: 20 to 1000 (**Lowest note** in Settings)                                                                                         |
| `eq_max_hz`        | `12000.0`                            | Where the last bar ends, in Hz: 2000 to 20000 (**Highest note** in Settings)                                                                                        |
| `autosave`         | `true`                               | Keep a draft of unsaved changes in the Theme Editor. `false` turns it off                                                                                           |
| `hide_from_stream` | `true`                               | Keep the app's own window out of OBS, screenshots and screen sharing. `false` shows it there                                                                        |

`process_name` and `app_id_match` are lists with commas between the players, in the same order: the first entry in each belongs to the first player, the second to the second player, and so on.
