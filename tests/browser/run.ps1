# Browser checks for the overlay, gallery, settings page and theme editor.
#
#   powershell -ExecutionPolicy Bypass -File tests\browser\run.ps1
#
# 1. Checks: things that must always be true (every theme starts with no script errors, fixed bugs stay fixed).
#    Any failure makes the script exit with 1.
# 2. Comparison: runs the last release and your current files side by side with the same song data,
#    and lists every difference. Read them: each one should be a change you meant to make.
#
# It uses Microsoft Edge in the background and a small fake server, so Now Playing doesn't need to be
# running and nothing in config.toml, favorites.json or the registry is touched.

param(
    [string]$Baseline,          # the release to compare with (default: the latest tag that isn't this commit)
    [switch]$FailOnDifferences, # also exit with 1 if anything differs from the baseline
    [switch]$ChecksOnly,        # skip the comparison, so only your current files run (GitHub uses this)
    [switch]$LikeGitHub         # the same, the way GitHub's PCs run it: no scroll animations, 3 pages at once
)
if ($LikeGitHub) { $ChecksOnly = $true }
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$probes = $PSScriptRoot

# ---------- the two versions to run ----------
if (-not $Baseline -and -not $ChecksOnly) {
    # When this commit is itself a release, compare with the one before it
    $from = if (git -C $repo tag --points-at HEAD) { "HEAD^" } else { "HEAD" }
    $Baseline = git -C $repo describe --tags --abbrev=0 $from
    if (-not $Baseline) { throw "No earlier release tag found. Pass one with -Baseline v0.3.1" }
}
# Folders left by earlier runs that were stopped or crashed. Only ones untouched for an hour:
# another run (CI, or a second window) may still be using a newer one
Get-ChildItem ([IO.Path]::GetTempPath()) -Directory -Filter "nowplaying-browser-tests-*" |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddHours(-1) } |
    ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
$work = Join-Path ([IO.Path]::GetTempPath()) ("nowplaying-browser-tests-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory $work | Out-Null
if (-not $ChecksOnly) {
    $tar = Join-Path $work "baseline.tar"
    git -C $repo archive -o $tar $Baseline static
    New-Item -ItemType Directory "$work\baseline" | Out-Null
    tar -xf $tar -C "$work\baseline"
}
# Your current files: everything git tracks or would add (with your uncommitted edits), but not ignored files
# like your private custom themes, which never ship
foreach ($file in git -C $repo ls-files --cached --others --exclude-standard static) {
    $from = Join-Path $repo $file
    if (-not (Test-Path -LiteralPath $from -PathType Leaf)) { continue }   # deleted but not committed yet
    $to = Join-Path "$work\current" $file
    New-Item -ItemType Directory (Split-Path $to) -Force | Out-Null
    Copy-Item -LiteralPath $from $to
}
$roots = @{ baseline = "$work\baseline\static"; current = "$work\current\static" }

$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw "Microsoft Edge wasn't found" }

# ---------- the fake server ----------
$settingsState = '{"settings":{"port":5000,"process_name":"AmpLibraryAgent.exe, spotify.exe","app_id_match":"applemusic, spotify","eq_floor_db":-82.0,"eq_ceil_db":-27.0,"eq_tilt_db":3.0,"eq_min_hz":60.0,"eq_max_hz":12000.0,"autosave":true,"hide_from_stream":true,"tray_themes":["default"],"bind_address":"127.0.0.1","allowed_hosts":["desktop-abc.lan"]},"defaults":{"port":5000,"eq_floor_db":-73.0,"eq_ceil_db":-27.0,"eq_tilt_db":3.0,"eq_min_hz":60.0,"eq_max_hz":12000.0},"restart_needed":false,"unknown":[],"problems":["app_id_match: test problem"],"error":null,"network_url":"http://192.168.1.20:5000/overlay.html"}'
$png = [Convert]::FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/AAwAFAQH/ijAFJQAAAABJRU5ErkJggg==")
$types = @{ ".css" = "text/css"; ".js" = "text/javascript"; ".ttf" = "font/ttf"; ".html" = "text/html"; ".ico" = "image/x-icon"; ".png" = "image/png"; ".jpg" = "image/jpeg" }


function Send-Bytes($c, $code, $type, [byte[]]$bytes) {
    $c.Response.StatusCode = $code
    if ($type) { $c.Response.ContentType = $type }
    $c.Response.ContentLength64 = $bytes.Length
    try { $c.Response.OutputStream.Write($bytes, 0, $bytes.Length); $c.Response.Close() } catch {}
}
function Send-Text($c, $code, $type, $text) { Send-Bytes $c $code $type ([Text.Encoding]::UTF8.GetBytes($text)) }

# The same list the app's /themes.json gives: custom first, examples last, names alphabetical ignoring capitals
function Get-ThemeList($root) {
    $rank = @{ "custom" = 0; "examples" = 2 }
    $folders = Get-ChildItem "$root\themes" -Directory | Sort-Object @{ e = { if ($rank.ContainsKey($_.Name)) { $rank[$_.Name] } else { 1 } } }, Name
    $list = foreach ($d in $folders) {
        [pscustomobject]@{ name = $d.Name; themes = @(Get-ChildItem $d.FullName -Filter *.css | ForEach-Object BaseName | Sort-Object { $_.ToLower() }) }
    }
    ConvertTo-Json @($list) -Depth 4 -Compress
}

# ---------- the pages ----------
# Each page gets its own Edge and its own small server on its own port, so several can run at the same time.
# The page that saves, renames and deletes gets its own copy of the files too, so the others never see its changes.
function New-Page($key, $version, $path, [int]$failThemeList = 0, [switch]$refuseSettings, [switch]$liveStream, [switch]$saving, [switch]$testThemes, [string]$colorScheme) {
    [pscustomobject]@{
        key = $key; version = $version; path = $path; failThemeList = $failThemeList; refuseSettings = [bool]$refuseSettings
        liveStream = [bool]$liveStream; saving = [bool]$saving; testThemes = [bool]$testThemes; colorScheme = $colorScheme
        root = $null; themeList = $null; listCalls = 0; result = $null; listener = $null; pending = $null; edge = $null; deadline = $null
    }
}

function Start-Page($pg) {
    $pg.root = $roots[$pg.version]
    if ($pg.saving) {
        $copy = Join-Path $work ("files-" + [guid]::NewGuid().ToString("N"))
        Copy-Item -LiteralPath $pg.root $copy -Recurse
        $pg.root = $copy
    }

    # the editor and overlay checks get the test themes in tests\browser\themes as custom themes, in a copy of their own so the gallery never lists them
    if ($pg.testThemes) {
        $copy = Join-Path $work ("files-" + [guid]::NewGuid().ToString("N"))
        Copy-Item -LiteralPath $pg.root $copy -Recurse
        New-Item -ItemType Directory "$copy\themes\custom" -Force | Out-Null
        Copy-Item "$probes\themes\*.css" "$copy\themes\custom"
        $pg.root = $copy
    }
    $pg.themeList = Get-ThemeList $pg.root

    # a free port. Another program can take it just before the server starts, so then it tries the next one
    for ($try = 1; $true; $try++) {
        $probe = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0); $probe.Start(); $port = $probe.LocalEndpoint.Port; $probe.Stop()
        $pg.listener = New-Object Net.HttpListener
        $pg.listener.Prefixes.Add("http://localhost:$port/")
        try { $pg.listener.Start(); break } catch { if ($try -ge 10) { throw } }
    }
    $pg.pending = $pg.listener.GetContextAsync()
    $edgeProfile = Join-Path $work ("edge-" + [guid]::NewGuid().ToString("N"))
    $edgeArgs = @("--headless=new", "--disable-gpu", "--no-first-run", "--log-level=3", "--window-size=1400,1000", "--user-data-dir=`"$edgeProfile`"")
    if ($LikeGitHub) { $edgeArgs += "--disable-smooth-scrolling" }
    # the system setting pages see as prefers-color-scheme (0 is dark, 1 is light)
    if ($pg.colorScheme) { $edgeArgs += "--blink-settings=preferredColorScheme=$(if ($pg.colorScheme -eq 'light') { 1 } else { 0 })" }

    # Edge's own log messages go to files, so they don't clutter the results
    $pg.edge = Start-Process $edge -PassThru -WindowStyle Hidden -RedirectStandardOutput "$edgeProfile.out.log" -RedirectStandardError "$edgeProfile.err.log" `
        -ArgumentList ($edgeArgs + "http://localhost:$port$($pg.path)")
    $pg.deadline = (Get-Date).AddSeconds(360)
}

function Stop-Page($pg) {
    if ($pg.edge) { Stop-Process -Id $pg.edge.Id -Force -ErrorAction SilentlyContinue }
    if ($pg.listener) { $pg.listener.Stop() }
}

# Answers one request from a page, like the app would
function Invoke-Request($pg, $c) {
    $root = $pg.root
    $p = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath)
    $page = { param($file, $inject, $where) ([IO.File]::ReadAllText((Join-Path $root $file))).Replace($where, $inject) }
    switch -Regex ($p) {
        # with the app's security rules (see guard.rs), so the editor can't rely on anything they block
        '^/editor\.html$' {
            $c.Response.Headers.Add("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-src 'self'")
            $editorProbe = if ($pg.saving) { "save-probe.js" } else { "editor-probe.js" }
            Send-Text $c 200 "text/html" (& $page "editor.html" "<script src=`"/__probe/probe-tools.js`"></script><script src=`"/__probe/$editorProbe`"></script></body>" '</body>'); break
        }
        '^/__probe/(.+)$' { Send-Bytes $c 200 $types[[IO.Path]::GetExtension($Matches[1])] ([IO.File]::ReadAllBytes((Join-Path $probes $Matches[1]))); break }
        '^/overlay\.html$' { 
            # the editor's preview gets real song updates; the overlay checks get the stand-in, which blocks them
            $inEditor = "$($c.Request.UrlReferrer)" -like "*/editor.html*"
            $stub = if ($inEditor) { '<head>' } else { '<head><script src="/__probe/overlay-stub.js"></script>' }
            Send-Text $c 200 "text/html" (& $page "overlay.html" $stub '<head>'); break
        }
        '^/gallery\.html$' { Send-Text $c 200 "text/html" (& $page "gallery.html" '<script src="/__probe/probe-tools.js"></script><script src="/__probe/gallery-probe.js"></script></body>' '</body>'); break }
        '^/settings\.html$' { Send-Text $c 200 "text/html" (& $page "settings.html" '<script src="/__probe/probe-tools.js"></script><script src="/__probe/settings-probe.js"></script><script src="settings.js">' '<script src="settings.js">'); break }
        '^/themes\.json$' { $pg.listCalls++; if ($pg.listCalls -le $pg.failThemeList) { Send-Text $c 500 "text/plain" "test failure" } else { Send-Text $c 200 "application/json" $pg.themeList }; break }
        '^/nowplaying$' { 
            # a live stream: no length (so no progress bar) and no cover
            $song = if ($pg.liveStream) { '{"title":"Live Stream","artist":"Streamer","album":null,"artwork":null,"position":2950,"duration":0,"playing":true}' } else { '{"title":null}' }
            Send-Text $c 200 "application/json" $song; break 
        }
        # one of the app's own fonts, as if someone had put it in static\fonts\custom
        '^/fonts\.css$' { Send-Text $c 200 "text/css" '@font-face { font-family: "My Own Font"; src: url("/fonts/Silkscreen/Silkscreen-Regular.ttf"); }'; break }
        '^/spectrum$' { Send-Text $c 200 "application/json" '{"levels":[0,0,0,0,0,0,0,0]}'; break }
        # renaming a custom theme: the same answers as the app (see editor.rs), in this run's temporary copy
        '^/themes/custom/([^/]+)/rename$' {
            $name = $Matches[1]
            $newName = ((New-Object IO.StreamReader($c.Request.InputStream)).ReadToEnd() | ConvertFrom-Json).new_name
            $file = "$root\themes\custom\$name.css"
            $newFile = "$root\themes\custom\$newName.css"
            $included = { param($n) Get-ChildItem "$root\themes" -Recurse -Filter *.css | Where-Object { $_.BaseName -eq $n -and $_.Directory.Name -ne "custom" } }
            if ($c.Request.HttpMethod -ne "POST") { Send-Text $c 405 "text/plain" "" }
            elseif ($name -notmatch '^[A-Za-z0-9_-]{1,64}$' -or $newName -notmatch '^[A-Za-z0-9_-]{1,64}$') { Send-Text $c 400 "text/plain" "Invalid theme name" }
            elseif (& $included $name) { Send-Text $c 400 "text/plain" "`"$name`" is an included theme. You can't rename it" }
            elseif (& $included $newName) { Send-Text $c 400 "text/plain" "`"$newName`" is the name of an included theme" }
            elseif (-not (Test-Path -LiteralPath $file)) { Send-Text $c 404 "text/plain" "No custom theme called `"$name`" exists" }
            elseif ($newName -match '^(con|prn|aux|nul|com[1-9]|lpt[1-9])$') { Send-Text $c 400 "text/plain" "`"$newName`" is a reserved device name" }
            elseif (Test-Path -LiteralPath $newFile) { Send-Text $c 409 "text/plain" "A custom theme called `"$newName`" already exists" }
            else {
                Move-Item -LiteralPath $file $newFile
                $pg.themeList = Get-ThemeList $root
                Send-Text $c 200 "application/json" "{`"renamed`":`"$newName`"}"
            }
            break
        }
        # deleting a custom theme: the same answers as the app (see editor.rs), in this run's temporary copy.
        # Only .../delete: the theme files themselves (themes/custom/name.css) must still be served (0.5.0's first delete route blocked them)
        '^/themes/custom/([^/]+)/delete$' {
            $name = $Matches[1]
            $file = "$root\themes\custom\$name.css"
            if ($c.Request.HttpMethod -ne "POST") { Send-Text $c 405 "text/plain" "" }
            elseif ($name -notmatch '^[A-Za-z0-9_-]{1,64}$') { Send-Text $c 400 "text/plain" "Invalid theme name" }
            elseif (Get-ChildItem "$root\themes" -Recurse -Filter *.css | Where-Object { $_.BaseName -eq $name -and $_.Directory.Name -ne "custom" }) {
                Send-Text $c 400 "text/plain" "`"$name`" is an included theme. You can't delete it"
            }
            elseif (-not (Test-Path -LiteralPath $file)) { Send-Text $c 404 "text/plain" "No custom theme called `"$name`" exists" }
            else {
                Remove-Item -LiteralPath $file
                $pg.themeList = Get-ThemeList $root
                Send-Text $c 200 "application/json" "{`"deleted`":`"$name`"}"
            }
            break
        }
        # importing a theme: the file's text goes into this run's temporary copy as it is
        '^/themes/custom/([^/]+)/import$' {
            $name = $Matches[1]
            $css = (New-Object IO.StreamReader($c.Request.InputStream)).ReadToEnd()
            if ($css -notmatch "{") { Send-Text $c 400 "text/plain" "That file isn't a theme: it has no CSS in it."; break }
            [IO.File]::WriteAllText("$root\themes\custom\$name.css", $css)
            $pg.themeList = Get-ThemeList $root
            Send-Text $c 200 "application/json" "{`"imported`":`"$name`"}"; break
        }
        # copies to restore: of a theme in the list and a deleted one. Restoring gives the default theme's CSS
        '^/backups$' { Send-Text $c 200 "application/json" '[{"theme":"custom-default-1","times":[1700086400,1700000000]},{"theme":"gone-theme","times":[1699000000]}]'; break }
        '^/backups/([^/]+)/restore$' {
            $name = $Matches[1]
            Copy-Item "$root\themes\examples\default.css" "$root\themes\custom\$name.css" -Force
            $pg.themeList = Get-ThemeList $root
            Send-Text $c 200 "application/json" "{`"restored`":`"$name`"}"; break
        }
        # saving a theme: the same answers as the app (see editor.rs), but into this run's temporary copy
        '^/themes/custom$' {
            $save = (New-Object IO.StreamReader($c.Request.InputStream)).ReadToEnd() | ConvertFrom-Json
            $file = "$root\themes\custom\$($save.new_name).css"
            $all = @(Get-ChildItem "$root\themes" -Recurse -Filter *.css)
            if ($all | Where-Object { $_.BaseName -eq $save.new_name -and $_.Directory.Name -ne "custom" }) {
                Send-Text $c 400 "text/plain" "`"$($save.new_name)`" is an included theme. Pick another name"
            }
            elseif ((Test-Path -LiteralPath $file) -and -not $save.overwrite) {
                Send-Text $c 409 "text/plain" "Theme already exists"
            }
            else {
                $base = [IO.File]::ReadAllText(($all | Where-Object BaseName -eq $save.base | Select-Object -First 1).FullName)
                New-Item -ItemType Directory (Split-Path $file) -Force | Out-Null
                [IO.File]::WriteAllText($file, $base)
                $pg.themeList = Get-ThemeList $root
                Send-Text $c 200 "application/json" "{`"saved`":`"$($save.new_name)`"}"
            }
            break
        }
        '^/favorites' { Send-Text $c 200 "application/json" $(if ($p -eq "/favorites" -and $c.Request.HttpMethod -eq "GET") { '{"saved":true,"list":["neon","Halloween","blurred"]}' } else { '["neon","Halloween","blurred"]' }); break }
        '^/settings$' { if ($pg.refuseSettings) { Send-Text $c 403 "text/plain" "Settings are only available on the PC running Now Playing" } else { Send-Text $c 200 "application/json" $settingsState }; break }
        '^/players/detected$' { Send-Text $c 200 "application/json" '[{"id":"AppleInc.AppleMusicWin_x!App","playing":true,"known":true}]'; break }
        '^/startup$' { Send-Text $c 200 "application/json" '{"enabled":true,"other_copy":false,"blocked":false,"can_enable":true}'; break }
        '^/cover-' { Send-Bytes $c 200 "image/png" $png; break }
        # for the syntax check: the pages (the app's and the test pages) and the test scripts
        '^/__files$' {
            $list = @{
                pages   = @(Get-ChildItem $root -Filter *.html | ForEach-Object { "/$($_.Name)" }) + @(Get-ChildItem $probes -Filter *.html | Where-Object Name -ne "syntax-probe.html" | ForEach-Object { "/__probe/$($_.Name)" })
                scripts = @(Get-ChildItem $probes -Filter *.js | ForEach-Object { "/__probe/$($_.Name)" })
            }
            Send-Text $c 200 "application/json" ($list | ConvertTo-Json -Compress); break
        }
        '^/__result$' { $pg.result = (New-Object IO.StreamReader($c.Request.InputStream)).ReadToEnd(); Send-Text $c 204 $null ""; break }
        default {
            $file = [IO.Path]::GetFullPath((Join-Path $root ($p.TrimStart("/").Replace("/", "\"))))
            if ($file.StartsWith($root) -and (Test-Path -LiteralPath $file -PathType Leaf)) { Send-Bytes $c 200 $types[[IO.Path]::GetExtension($file)] ([IO.File]::ReadAllBytes($file)) }
            else { Send-Text $c 404 "text/plain" "" }
        }
    }
}

# Runs the pages, a few at a time (longest first), until each has posted its result to /__result
function Invoke-Pages($pages, [int]$atOnce) {
    $waiting = [Collections.Generic.Queue[object]]::new([object[]]$pages)
    $running = [Collections.Generic.List[object]]::new()
    try {
        while ($waiting.Count -or $running.Count) {
            while ($running.Count -lt $atOnce -and $waiting.Count) {
                $pg = $waiting.Dequeue()
                Start-Page $pg
                $running.Add($pg)
            }
            [void][Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]@($running | ForEach-Object pending), 250)
            foreach ($pg in @($running)) {
                while (-not $pg.result -and $pg.pending.IsCompleted) {
                    $c = $pg.pending.Result
                    $pg.pending = $pg.listener.GetContextAsync()
                    Invoke-Request $pg $c
                }
                if ("$($pg.result)".StartsWith("STOPPED")) { throw "$($pg.version) $($pg.path) $($pg.result)" }
                if ($pg.result) {
                    Stop-Page $pg
                    [void]$running.Remove($pg)
                }
                elseif ((Get-Date) -gt $pg.deadline) { throw "$($pg.version) $($pg.path) didn't finish within 6 minutes" }
            }
        }
    }
    finally {
        foreach ($pg in $running) { Stop-Page $pg }
    }
}

# ---------- first: can every script run? ----------
# A script with a typo, or a name declared twice, would leave its page waiting the full 6 minutes with
# no hint why. So they're all read first, which takes a few seconds, and any mistake is shown straight away
$syntax = New-Page syntax current "/__probe/syntax-probe.html"
Invoke-Pages @($syntax) 1
$problems = @(($syntax.result | ConvertFrom-Json).problems)
if ($problems) {
    Write-Host "These scripts can't run, so the checks would wait 6 minutes for them:" -ForegroundColor Red
    $problems | ForEach-Object { Write-Host "  $_" }
    exit 1
}

Write-Host $(if ($ChecksOnly) { "Checking your current files..." } else { "Comparing $Baseline with your current files..." })
# The baseline's results only change when the release or these test files do, so they are saved
# and reused. Delete the folder (or set NOWPLAYING_TEST_CACHE somewhere else) to start fresh.
$cacheDir = if ($env:NOWPLAYING_TEST_CACHE) { $env:NOWPLAYING_TEST_CACHE } else { Join-Path $env:LOCALAPPDATA "nowplaying-browser-tests" }
$testFiles = @(Get-ChildItem $probes -File -Recurse | Sort-Object FullName | ForEach-Object { "$($_.FullName.Substring($probes.Length)):$((Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash)" })
$testHash = (Get-FileHash -InputStream ([IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($testFiles -join "`n"))) -Algorithm SHA256).Hash.Substring(0, 16)
# named by commit, not the name: HEAD, or a tag that was moved, can point somewhere else next time
$commit = if (-not $ChecksOnly) { git -C $repo rev-parse "$Baseline^{commit}" }
$cacheFile = Join-Path $cacheDir (("baseline-$commit-$testHash.json") -replace '[^\w.\-]', '_')
$hasSettings = Test-Path (Join-Path $roots.baseline "settings.html")
$hasEditor = Test-Path (Join-Path $roots.baseline "editor.html")
$runs = @{}
$pages = @()
$overlayParts = 4
foreach ($v in $(if ($ChecksOnly) { "current" } else { "baseline", "current" })) {
    if ($v -eq "baseline" -and (Test-Path -LiteralPath $cacheFile)) {
        try {
            $runs[$v] = Get-Content -LiteralPath $cacheFile -Raw | ConvertFrom-Json
            Write-Host "  baseline: using the results saved from an earlier run"
            continue
        }
        catch {
            Write-Host "  baseline: the saved results couldn't be read, running it again"
        }
    }
    $runs[$v] = @{}
    # the 32 themes take longest, so they're checked in parts that run side by side
    foreach ($n in 1..$overlayParts) { $pages += New-Page "overlay $n" $v "/__probe/overlay-probe.html?part=$n/$overlayParts" -testThemes }
    $pages += New-Page gallery $v "/gallery.html"
    $pages += New-Page galleryHash $v "/gallery.html#HALLOWEEN"
    if ($v -eq "current" -or $hasSettings) { $pages += New-Page settings $v "/settings.html" }
    if ($v -eq "current" -or $hasEditor) { $pages += New-Page editor $v "/editor.html" -testThemes}
    if ($v -eq "current") {
        $pages += New-Page editorLive $v "/editor.html" -liveStream -testThemes
        $pages += New-Page saving $v "/editor.html" -saving
        $pages += New-Page refused $v "/settings.html?refused" -refuseSettings
        $pages += New-Page hidden $v "/settings.html?hidden"
        $pages += New-Page retry $v "/__probe/retry-probe.html" 2
        $pages += New-Page light $v "/__probe/colors-probe.html" -colorScheme light
        $pages += New-Page dark $v "/__probe/colors-probe.html" -colorScheme dark
        # a look picked on the Settings page, on a PC set to the other one
        $pages += New-Page pickedDark $v "/__probe/colors-probe.html?look=dark" -colorScheme light
        $pages += New-Page pickedLight $v "/__probe/colors-probe.html?look=light" -colorScheme dark
        $pages += New-Page black $v "/__probe/colors-probe.html?look=black" -colorScheme light
         # a saved look the app doesn't know (edited by hand) counts as Auto
        $pages += New-Page oddLook $v "/__probe/colors-probe.html?look=pink" -colorScheme light
    }
    $names = @($pages | Where-Object version -eq $v | ForEach-Object key) -join ", "
    Write-Host "  $v`: $names"
}

# The slowest pages start first, so the run takes about as long as the slowest one
$slow = @{ saving = 0; hidden = 1; gallery = 2; settings = 3 }
$pages = @($pages | Sort-Object { if ($_.key -like "overlay *") { 0 } elseif ($slow.ContainsKey($_.key)) { 1 + $slow[$_.key] } else { 9 } }, { [array]::IndexOf($pages, $_) })
$atOnce = if ($LikeGitHub) { 3 } else { [Math]::Max(2, [Math]::Min(6, [Environment]::ProcessorCount - 1)) }
$clock = [Diagnostics.Stopwatch]::StartNew()
Invoke-Pages $pages $atOnce
Write-Host ("  {0} pages, {1} at a time, in {2:n0} s" -f $pages.Count, $atOnce, $clock.Elapsed.TotalSeconds)
foreach ($pg in $pages) {
    $result = $pg.result | ConvertFrom-Json
    $runs[$pg.version][$pg.key] = $result
    foreach ($what in $result.gaveUp) { Write-Host "  $($pg.version) $($pg.key) gave up waiting for $what" -ForegroundColor Yellow }
}

# the overlay parts back into one result, themes in their usual order
foreach ($v in @($runs.Keys)) {
    if ($runs[$v] -isnot [hashtable]) { continue }   # saved from an earlier run: already one
    $themes = [ordered]@{}; $energy = [ordered]@{}; $partsShown = [ordered]@{}; $barsShown = [ordered]@{};
    $themeNames = $runs[$v]["overlay 1"].themeNames
    $whenPaused = @($runs[$v]["overlay 1"].whenPaused) -join " | "
    $leftOut = @($runs[$v]["overlay 1"].leftOut) -join ", "
    $sampleSong = @($runs[$v]["overlay 1"].sampleSong) -join ", "
    $soundWave = @($runs[$v]["overlay 1"].soundWave) -join " | "
    $waveform = @($runs[$v]["overlay 1"].waveform) -join " | "
    foreach ($n in 1..$overlayParts) {
        $one = $runs[$v]["overlay $n"]
        foreach ($row in $one.themes.PSObject.Properties) { $themes[$row.Name] = $row.Value }
        foreach ($row in $one.energyVars.PSObject.Properties) { $energy[$row.Name] = $row.Value }
        foreach ($row in $one.partsShown.PSObject.Properties) { $partsShown[$row.Name] = $row.Value }
        foreach ($row in $one.barsShown.PSObject.Properties) { $barsShown[$row.Name] = $row.Value }
        $runs[$v].Remove("overlay $n")
    }
    $runs[$v].overlay = [pscustomobject]@{ themes = [pscustomobject]$themes; energyVars = [pscustomobject]$energy; themeNames = $themeNames; partsShown = [pscustomobject]$partsShown; barsShown = [pscustomobject]$barsShown; whenPaused = $whenPaused; leftOut = $leftOut; sampleSong = $sampleSong; soundWave = $soundWave; waveform = $waveform }
}
if ($runs.baseline -is [hashtable]) {
    try {
        New-Item -ItemType Directory $cacheDir -Force | Out-Null
        $runs.baseline | ConvertTo-Json -Depth 10 -Compress | Set-Content -LiteralPath $cacheFile -Encoding UTF8
    }
    catch {
        Write-Host "  (couldn't save the baseline results: $($_.Exception.Message))"
    }
}

# Edge's helper processes close a moment after the browser is stopped, and hold its files until then
$edgeLeft = { @(Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe'" | Where-Object { $_.CommandLine -like "*$work*" }) }
for ($i = 0; $i -lt 30 -and (& $edgeLeft).Count; $i++) { Start-Sleep -Milliseconds 100 }
& $edgeLeft | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
for ($i = 0; $i -lt 20 -and (Test-Path -LiteralPath $work); $i++) {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $work) { Start-Sleep -Milliseconds 250 }
}
if (Test-Path -LiteralPath $work) { Write-Host "  (couldn't delete $work yet; a later run will)" }

# ---------- 1. checks: must always be true ----------
$now = $runs.current
$failures = @()
function Test-Check($name, $ok, $detail) {
    if ($ok) { Write-Host "  ok    $name" } else { Write-Host "  FAIL  $name : $detail" -ForegroundColor Red; $script:failures += $name }
}
$themeRows = @($now.overlay.themes.PSObject.Properties)
$every = { param($scenario, $test) @($themeRows | Where-Object { -not (& $test $_.Value.$scenario) } | ForEach-Object Name) }
Write-Host ""
Write-Host "Checks"
$bad = & $every "s1 normal" { param($s) $s.ready }
Test-Check "every theme starts ($($themeRows.Count) themes)" ($bad.Count -eq 0) ($bad -join ", ")
$bad = @($themeRows | Where-Object { $row = $_.Value; @($row.PSObject.Properties | Where-Object { $_.Value.errors }).Count } | ForEach-Object Name)
Test-Check "no script errors in any theme or situation" ($bad.Count -eq 0) ($bad -join ", ")
$bad = & $every "s0 before any data" { param($s) -not (@($s.title, $s.artist, $s.album) -match '^(Title|Artist|Album)$') }
Test-Check "no placeholder text before the first song (0.3.0 showed Title/Artist/Album)" ($bad.Count -eq 0) ($bad -join ", ")
$bad = & $every "s4 no cover" { param($s) -not $s.cover }
Test-Check "a song without a cover clears the old one (0.3.0 kept it)" ($bad.Count -eq 0) ($bad -join ", ")
$bad = & $every "s1 normal" { param($s) $s.title -eq "Song Title" -or $s.title -eq "(hidden)" }
Test-Check "song text appears" ($bad.Count -eq 0) ($bad -join ", ")
# Every theme that reads var(--progress) must get it, and the others mustn't (it made blurred flicker in Firefox)
$bad = @($themeRows | Where-Object {
        $css = Get-ChildItem "$repo\static\themes" -Recurse -Filter "$($_.Name).css" | Select-Object -First 1
        $expected = if ($css -and (Get-Content -LiteralPath $css.FullName -Raw) -match 'var\(\s*--progress(?![\w-])') { "set" } else { "unset" }
        $_.Value."s1 normal".progressVar -ne $expected
    } | ForEach-Object Name)
Test-Check "--progress is set only for themes that use it (0.3.6 made blurred flicker in Firefox)" ($bad.Count -eq 0) ($bad -join ", ")
# The same for --energy: without it, the glow in themes like neon would stop following the music
$bad = @($now.overlay.energyVars.PSObject.Properties | Where-Object {
        $css = Get-ChildItem "$repo\static\themes" -Recurse -Filter "$($_.Name).css" | Select-Object -First 1
        $expected = if ($css -and (Get-Content -LiteralPath $css.FullName -Raw) -match 'var\(\s*--energy(?![\w-])') { "set" } else { "unset" }
        $_.Value -ne $expected
    } | ForEach-Object { "$($_.Name) $($_.Value)" })
Test-Check "--energy follows the music, and is set only for themes that use it" ($bad.Count -eq 0 -and @($now.overlay.energyVars.PSObject.Properties).Count -eq $themeRows.Count) ($bad -join ", ")
$parts = $now.overlay.partsShown
Test-Check "parts can be switched on and off: a hidden album and times shown, the cover and bar hidden (test-parts)" ($parts.'test-parts'.parts -eq "title artist album time" -and $parts.'test-parts'.switches -eq "album time | cover bar") ($parts.'test-parts' | ConvertTo-Json -Compress)
$bad = @($parts.PSObject.Properties | Where-Object { $_.Name -ne "test-parts" -and $_.Value.switches -ne " | " } | ForEach-Object { "$($_.Name): $($_.Value.switches)" })
Test-Check "themes without switches keep every part as they have it" ($bad.Count -eq 0 -and @($parts.PSObject.Properties).Count -gt $themeRows.Count) ($bad -join ", ")

$bars = $now.overlay.barsShown
Test-Check "--hide-paused hides the overlay while paused, stopped or without the app, but never in a preview or without the setting" ($now.overlay.whenPaused -eq "loaded: hides 0, preview 1, never 1 | loaded while paused: hides 0, preview 1, never 1 | playing: hides 1, preview 1, never 1 | just paused: hides 1, preview 1, never 1 | shortest wait: 1.5 s | played in time: hides 1, preview 1, never 1 | paused: hides 0, preview 1, never 1 | playing again: hides 1, preview 1, never 1 | stopped: hides 0, preview 1, never 1 | playing before the app closes: hides 1, preview 1, never 1 | waiting for the app: hides 1, preview 0, never 1, playing 1, bars 1 | app closed, playing 0, bars 0: hides 0, preview 1, never 1 | app back: hides 1, preview 1, never 1 | playing 1, bars 0") $now.overlay.whenPaused
Test-Check "--eq-bars and --eq-steps: 32 smooth bars spread over the 64 levels, and --eq-peaks: markers that wait, then sink (test-bars)" ($bars.'test-bars' -eq "32 bars: 0.016 0.524 1, falls to 0, peak 1 1 0.8, app closed 0") $bars.'test-bars'

Test-Check "every level lights a bar, with any number of bars (0.6.3 left some of the music out, like 36 of 64 with 16 bars)" ($now.overlay.leftOut -eq "") $now.overlay.leftOut
$bad = @($bars.PSObject.Properties | Where-Object { $_.Name -notin "test-bars", "test-mirror", "strip" -and $_.Value -ne "8 bars: 0.125 0.5 0.8125, falls to 0.875" } | ForEach-Object { "$($_.Name): $($_.Value)" })
Test-Check "the sample song goes on instead of jumping back, and its equalizer moves until a real song plays (0.6.4 jumped back every 10 seconds)" ($now.overlay.sampleSong -eq "bar at 36 40 45 2, bars move, real song: 0") $now.overlay.sampleSong
Test-Check "the sound wave fills its height at any volume, only themes that show it ask for it, and the sample song has one (test-wave)" ($now.overlay.soundWave -eq "2 points before any sound | quiet 1.00, then loud 1.00, quiet again 0.10, later 1.00 | almost silent 0.10 | up is up, 256 points | app closed 0.00 | rgb(255, 0, 0) 5px 50px | asks for ?wave=1, default: nothing | steady 0: -1 -1 -1, 0.5: 0 -0.51 -0.773, 2: -1 -1 -1 | without a connection 1.00, default doesn't ask | sample song moves, real song flat | quiet music right after it 1.00") $now.overlay.soundWave
Test-Check "the waveform shows how loud the last seconds were, moves left with each bar staying as high as it was, waits while nothing comes in, and can be mirrored or solid (test-waveform)" ($now.overlay.waveform -eq "0 0 0 0 0 0 0 -1 -1 -0.536 -0.542 | then loud 0 0 0 0 0 0 -1 -1 -0.536 -1 -1 | a moment later 0 0 0 0 0 -1 -1 -0.536 -1 -1 0 | after a break 0 0 0 -1 -1 -0.536 -1 -1 0 0 0 | from the bottom 1 1 1 -1 -1 -0.073 -1 -1 1 1 1 | solid: true rgb(255, 255, 255) | app closed 1 1 1 1 1 1 1 1 1 1 1") $now.overlay.waveform
Test-Check "strip has 64 smooth bars, one for each band" ($bars.strip -eq "64 bars: 0 0.508 1, falls to 0.85") $bars.strip
Test-Check "--eq-mirror puts the bass in the middle: 7 bars, high to low to high (test-mirror)" ($bars.'test-mirror' -eq "7 bars: 0.8 0.2 0.8, falls to 0.85") $bars.'test-mirror'
Test-Check "every other theme keeps its 8 bars, in 16 blocks, from the 8 levels" ($bad.Count -eq 0 -and @($bars.PSObject.Properties).Count -gt $themeRows.Count) ($bad -join ", ")

$names = $now.overlay.themeNames
Test-Check "theme names work in any capitalization (0.3.0 needed the exact case)" ($names.'upper NEON'.theme -like "*neon.css" -and $names.'lower halloween'.theme -like "*Halloween.css") "NEON -> $($names.'upper NEON'.theme), halloween -> $($names.'lower halloween'.theme)"
Test-Check "an unknown theme still starts with the base style" ($names.unknown.started -and $names.unknown.theme -eq "(none)") ($names.unknown | ConvertTo-Json -Compress)
Test-Check "the theme loads after the theme list fails twice (0.3.0 stayed unstyled)" ($now.retry.started -and $now.retry.theme -like "*neon.css") ($now.retry | ConvertTo-Json -Compress)
Test-Check "gallery.html#HALLOWEEN opens Halloween" ($now.galleryHash.opened -eq "Halloween") $now.galleryHash.opened
Test-Check "gallery tag scan finishes" ([bool]$now.gallery.tagChips) "no tag chips"
Test-Check "favorites sort ignoring capitals (0.3.0 put Halloween first)" ($now.gallery.favorites -eq "blurred,Halloween,neon") $now.gallery.favorites
Test-Check "searching the name shown on a card finds it (0.3.1 needed the file name)" ($now.gallery.searchShownName -eq 1 -and $now.gallery.searchFileName -eq 1) "radio tuner -> $($now.gallery.searchShownName), radio-tuner -> $($now.gallery.searchFileName)"
Test-Check "a search with no results says so (0.3.1 showed a blank page)" ($now.gallery.noResultsMessage -ne "(blank page)") $now.gallery.noResultsMessage
Test-Check "with no custom themes, the Custom section says how to make one (0.4.2 said 'No results found.')" ($now.gallery.emptyCustom -match "Save As") $now.gallery.emptyCustom
Test-Check "Copy URL goes back to its label after two quick clicks (0.3.1 stayed on Copied!)" ($now.gallery.copyLabelAfterTwoClicks -eq "Copy URL") $now.gallery.copyLabelAfterTwoClicks
Test-Check "a second Copy URL click restarts its 'Copied!' time (0.3.2 kept the first click's timer)" ($now.gallery.copyLabelSoonAfterSecondClick -eq "Copied!") $now.gallery.copyLabelSoonAfterSecondClick
Test-Check "without the clipboard API, the big preview still copies, the older way (0.3.1 couldn't)" ($now.gallery.copyFocusWithoutClipboard -eq "TEXTAREA") $now.gallery.copyFocusWithoutClipboard
Test-Check "a copy that fails doesn't say Copied! (0.3.1 did)" ($now.gallery.copyLabelWhenItFails -and $now.gallery.copyLabelWhenItFails -ne "Copied!") $now.gallery.copyLabelWhenItFails
Test-Check "the top bar stays while the gallery scrolls, with the big preview and the sidebar right below it" ($now.gallery.topBar -eq "bar 0 to 46, preview from 46, sidebar from 46") $now.gallery.topBar
Test-Check "the big preview gets smaller while the page scrolls, and the themes below it don't jump" ($now.gallery.bigShrinks -eq "0: same, 100: same, 1000: 104 small, 100: same, 0: same") $now.gallery.bigShrinks
Test-Check "a click on a card shows that theme in the big preview, and a click on the small preview goes back to the top" ($now.gallery.bigPicked -eq "default: no replay, Popup, ?theme=popup, marked, stayed, popup, 2x is double, back to 0: replay") $now.gallery.bigPicked
Test-Check "the address in the big preview is dots until its eye is clicked, and again after (0.7.0 always showed it)" ($now.gallery.bigAddress -eq "dots shown dots") $now.gallery.bigAddress
Test-Check "the first page shows its lists as rows: the arrows move them, See all opens a grid, and a search shows grids" ($now.gallery.rows -eq "Favorites (3) row, Styles (17) row, Game Inspired (5) row, Seasonal (3) row, Examples (12) row, Custom (0) | start | middle | end | last one loads | favorites fit | see all: Styles (17) / Styles, below the preview | search: grids") $now.gallery.rows
Test-Check "cards don't say cover or progress bar: almost every theme has those" ($now.gallery.cardTags -eq "some tags, 0 of those") $now.gallery.cardTags
Test-Check "in a browser, the top bar has no window buttons" ($now.gallery.windowButtons -eq 0) $now.gallery.windowButtons
Test-Check "each list in the gallery's sidebar shows as many themes as it says, and Clear turns the filters off" ($now.gallery.sideLists -eq "Styles: right, cover: fewer, Clear: right, All themes: right / on: All themes") $now.gallery.sideLists
Test-Check "the sidebar can show only icons, and its search button brings the search back" ($now.gallery.side -eq "220 names page from 220 saved null / 62 icons page from 62 saved icons / 220 names page from 220 saved full in search") $now.gallery.side
Test-Check "with only icons, every button in the sidebar says what it is, and the previews still fit their cards" ($now.gallery.sideTitles -and $now.gallery.sideCards) "titles: $($now.gallery.sideTitles) | cards: $($now.gallery.sideCards)"
Test-Check "on this PC, the gallery links to Settings" ($now.gallery.settingsLink -eq "settings.html") $now.gallery.settingsLink
Test-Check "the gallery shows the saved preview background, and its dot is lit" ($now.gallery.previewBg -match '^(\w+) / \1$') $now.gallery.previewBg
Test-Check "with nothing playing, the gallery's previews show a sample song, until a real one plays (0.6.3 left them empty)" ($now.gallery.sampleSong -eq "Sample Song Title, a cover / Real Song, no cover / Sample Song Title, a cover") $now.gallery.sampleSong
Test-Check "theme names have EQ and CP2077 in capitals (up to 0.6.7: Eq, Cp2077)" ($now.gallery.names -eq "Vinyl EQ Bars, CP2077 Radio, Time Above, Equalizer Cpu") $now.gallery.names
Test-Check "the button for the previews says what a click does" ($now.gallery.playToggle -eq "Pause previews / Play previews / Pause previews") $now.gallery.playToggle
Test-Check "no script errors in the gallery" (-not $now.gallery.errors) $now.gallery.errors
Test-Check "two EQ sliders moved quickly are both saved (0.3.0 lost one)" ($now.settings.twoSlidersSaved -match 'eq_ceil_db":-20' -and $now.settings.twoSlidersSaved -match 'eq_floor_db":-90') $now.settings.twoSlidersSaved
Test-Check "the equalizer's range shows in Hz, and moving it saves it" ($now.settings.sliders -match "-27 dB" -and $now.settings.range -eq "60 Hz to 12000 Hz" -and $now.settings.rangeSaved -match 'eq_min_hz":40') "$($now.settings.sliders) / $($now.settings.range) / $($now.settings.rangeSaved)"
Test-Check "the auto save switch shows what's set, and a click saves it" ($now.settings.autosave -eq 'on / /settings {"autosave":false}') $now.settings.autosave
Test-Check "the hide on stream switch shows what's set, and a click saves it" ($now.settings.hide -eq 'on / /settings {"hide_from_stream":false}') $now.settings.hide
Test-Check "the network address and other names are dots until they're clicked, and again after" ($now.settings.secrets -eq "address: disc none disc / name: disc none disc / new name: none") $now.settings.secrets
Test-Check "the network address has an eye that shows and covers it" ($now.settings.eye -eq "dots shown dots") $now.settings.eye
Test-Check "the scroll bar is slim, and only seen while scrolling" ($now.settings.scrollBar -eq "thin hidden, thin seen, thin hidden") $now.settings.scrollBar
Test-Check "the settings page shows the 8 bars and the 64, each with their own levels" ($now.settings.bars -eq "8: 25% to 25% / 64: 0% to 100%") $now.settings.bars
Test-Check "'Saved' clears after a couple of seconds" (-not $now.settings.statusLater) $now.settings.statusLater
Test-Check "no script errors on the settings page" (-not $now.settings.errors) $now.settings.errors
Test-Check "the settings page has the shared helpers, but not the preview background" ($now.settings.sharedEl -eq "function" -and $now.settings.pageBg -eq "(none)") "el: $($now.settings.sharedEl) / background: $($now.settings.pageBg)"
Test-Check "the page look starts on Auto, and picking Black turns the page black and saves it for the other pages" ($now.settings.lookStart -eq "[x]auto [ ]light [ ]dark [ ]black" -and $now.settings.lookPicked -eq "[ ]auto [ ]light [ ]dark [x]black / black / saved: black / rgb(0, 0, 0)") "start: $($now.settings.lookStart) | picked: $($now.settings.lookPicked)"
Test-Check "values typed into config.toml that won't work are shown (0.3.4 never checked them)" ($now.settings.notice -match "app_id_match: test problem") $now.settings.notice
Test-Check "opened from another device, the settings page says why and shows nothing else" ($now.refused.notice -match "only available on the PC" -and $now.refused.panelsShown -eq 0 -and -not $now.refused.errors) ($now.refused | ConvertTo-Json -Compress)
Test-Check "a hidden settings tab asks for nothing and closes the levels connection, then catches up when shown (0.5.0 kept polling)" ($now.hidden.whileHidden -eq "asked: nothing / open sockets: 0 / new sockets: 0" -and $now.hidden.shownAgain -eq "open sockets: 1 / settings: true / detected: true" -and $now.hidden.quickSwitch -eq "open sockets: 1 / levels asked: 0" -and -not $now.hidden.errors) ($now.hidden | ConvertTo-Json -Compress)

$edit = $now.editor
Test-Check "the gallery's Customize link opens that theme in the editor" ($now.gallery.customize -eq $true) $now.gallery.customize
Test-Check "the editor shows its controls and a sample song" ($edit.controls -match "titleSize" -and $edit.controls -match "background" -and $edit.sample -eq "Sample Song Title") "$($edit.controls) / $($edit.sample)"
Test-Check "a live stream playing doesn't hide controls (0.4.0 hid the bar and cover ones)" ($now.editorLive.controls -match "barFill" -and $now.editorLive.controls -match "cover") $now.editorLive.controls
Test-Check "a whole slider drag is one Undo step" ($edit.oneUndoTakesTheDragBack -eq $true -and $edit.redone -eq "40px") "$($edit.oneUndoTakesTheDragBack) $($edit.redone)"
Test-Check "a typed size can pass the slider, up to a limit" ($edit.typedBeyondSlider -eq "90px" -and $edit.typedTooBig -eq "200px") "$($edit.typedBeyondSlider) $($edit.typedTooBig)"
Test-Check "color codes work, and other text is refused" ($edit.hexWithoutHash -eq "rgb(255, 184, 107)" -and $edit.notAColorKeeps -eq $edit.hexWithoutHash) "$($edit.hexWithoutHash) / $($edit.notAColorKeeps)"
Test-Check "a color picked for a see-through background shows" ($edit.pickedOnTransparent -eq "rgb(18, 52, 86)") $edit.pickedOnTransparent
Test-Check "Copy CSS gives the theme with the changes, then stops warning" ($edit.copiedTheme -eq $true -and $edit.copiedChanges -match "--title-size: 200px" -and $edit.warnsBeforeCopy -eq $true -and $edit.warnsAfterCopy -eq $false) "$($edit.copiedChanges)"
Test-Check "Export downloads the whole theme with the changes, as custom-name.css for an included theme, then stops warning" ($edit.exported -eq "custom-default.css / text/css / whole theme / with the changes / Exported custom-default.css." -and $edit.warnsBeforeExport -eq $true -and $edit.warnsAfterExport -eq $false) "$($edit.exported) | warns before: $($edit.warnsBeforeExport), after: $($edit.warnsAfterExport)"
Test-Check "Compare shows the theme without the changes while held, and any way of letting go brings them back" ($edit.compare -eq "pointerup: 32px pressed -> 200px, pointerleave: 32px pressed -> 200px, pointercancel: 32px pressed -> 200px, keyup: 32px pressed -> 200px, blur: 32px pressed -> 200px, Tab: 200px" -and $edit.compareKeepsUndo -eq $true) "$($edit.compare) | Undo still there: $($edit.compareKeepsUndo)"
Test-Check "Compare is greyed out when there are no changes" ($edit.compareOffWithoutChanges -eq "true / not pressed" -and $edit.compareOnWithChanges -eq $true) "without changes: $($edit.compareOffWithoutChanges), with: $($edit.compareOnWithChanges)"
Test-Check "Reset All can be undone" ($edit.resetAll -eq $true -and $edit.resetAllCanBeUndone -eq "200px") "$($edit.resetAll) $($edit.resetAllCanBeUndone)"
Test-Check "the menus open under their buttons, also when the page is scrolled" ($edit.menusUnder -eq "fileMenu at 0: under, editMenu at 0: under, previewMenu at 0: under, fileMenu at 60: under, editMenu at 60: under, previewMenu at 60: under") $edit.menusUnder
Test-Check "an open menu closes when the page scrolls" ($edit.menuScrolled -eq "closed") $edit.menuScrolled
Test-Check "picking a menu item closes the menu, but a background dot keeps it open" ($edit.menuItem -eq $true -and $edit.menuDot -eq "open / white / white") "item: $($edit.menuItem) | dot: $($edit.menuDot)"
Test-Check "File > Open lists the themes beside the menu, and picking one closes both" ($edit.openMenu -eq "open open / beside / themes" -and $edit.openPicked -eq "closed closed / asks") "$($edit.openMenu) | $($edit.openPicked)"
Test-Check "on this PC, the editor links to Settings" ($edit.settingsLink -eq "settings.html") $edit.settingsLink
Test-Check "the bar shows which theme is being edited" ($edit.themeName -eq "default / included") $edit.themeName

$save = $now.saving
Test-Check "Save As asks for the name in the page's own dialog, and Cancel saves nothing" ($save.saveAsAsks -eq "Save as a new theme named: / Save / askName" -and $save.saveAsCancelled -eq "0 / default") "$($save.saveAsAsks) | $($save.saveAsCancelled)"
Test-Check "Save As suggests a free name" ($save.suggested -eq "custom-default" -and $save.afterSaveAs -like "*/ custom-default-1" -and $save.includedWithSavedVersion -like "*/ custom-default-1") "$($save.suggested) | $($save.afterSaveAs) | $($save.includedWithSavedVersion)"
Test-Check "Save As sends the changes, then opens the new theme" ($save.sentBySaveAs -eq '[{"base":"default","new_name":"custom-default","overwrite":false,"changes":{"--title-size":"40px"}}]' -and $save.savedAs -match "custom-default" -and $save.afterSaveAs -like "custom-default / *") "$($save.sentBySaveAs) | $($save.savedAs) | $($save.afterSaveAs)"
Test-Check "a saved theme's own file loads in the preview (0.5.0's first delete route blocked it)" ($save.customCssLoaded -eq "themes/custom/custom-default.css") $save.customCssLoaded
Test-Check "Save As with a taken name is refused" ($save.nameTaken -match "already exists") $save.nameTaken
Test-Check "Save updates the theme being edited" ($save.sentBySave -eq '[{"base":"custom-default","new_name":"custom-default","overwrite":true,"changes":{"--title-size":"50px"}}]') $save.sentBySave
Test-Check "the Save button only shows when there's a theme to save over, and names it" ($save.saveHiddenAtFirst -eq $true -and $save.afterSaveAs -like "* / Save / *" -and $save.includedWithSavedVersion -like "Replace custom-default / *") "$($save.saveHiddenAtFirst) | $($save.afterSaveAs) | $($save.includedWithSavedVersion)"
Test-Check "a save that can't go ahead says why and keeps the changes" ($save.emptyName -eq "still open / still open" -and $save.sentForEmptyName -eq 0 -and $save.includedName -match "included theme" -and $save.offline -match "Couldn't reach" -and $save.changeKept -eq "default 40 true") "$($save.emptyName) | $($save.includedName) | $($save.offline) | $($save.changeKept)"
Test-Check "a name that can't be used says why while it's typed, in Save As and Rename (0.6.3 only said so after OK)" ($save.typedNames -eq "my theme: Use only letters, numbers, - and _. (no OK) | aaaaaaaaaaaa: Use 64 characters or fewer. (no OK) | aaaaaaaaaaaa: fine | CON: Windows keeps this name for itself. (no OK) | Neon: An included theme has this name. (no OK) | com10: fine | my-theme_2: fine | : fine | taken-name: You already have a theme with this name. (no OK) | Taken-Name: You already have a theme with this name. (no OK) | rename-me: fine | new name: Use only letters, numbers, - and _. (no OK) | Rename-Me: You already have a theme with this name. (no OK)") $save.typedNames
Test-Check "Export keeps the name of your own theme" ($save.exportedOwn -eq "custom-default.css") $save.exportedOwn
Test-Check "no warning about leaving after a save" ($save.warnsAfterSaving -eq $false) $save.warnsAfterSaving
Test-Check "a save isn't called a failure when only the theme list can't be reloaded (0.4.0 did)" ($save.savedButNoList -like "Saved, but*") $save.savedButNoList
Test-Check "switching themes keeps the old view until the new one is ready (0.5.0's editor went blank)" ($save.switching -eq "true / true / 2 / 1 | false / 1 / 1") $save.switching
Test-Check "a theme picked before the last one is ready leaves one preview" ($save.quickSwitch -eq "1 / 1") $save.quickSwitch
Test-Check "Delete is greyed out on included themes" ($save.deleteHiddenOnIncluded -eq $true -and $save.deleteShownOnCustom -eq $true) "included hidden: $($save.deleteHiddenOnIncluded), custom shown: $($save.deleteShownOnCustom)"
Test-Check "Cancel in Delete's question deletes nothing" ($save.deleteCancelled -eq "custom-default / 0") $save.deleteCancelled
Test-Check "Delete removes the theme and opens default" ($save.deleted -eq "Deleted custom-default." -and $save.afterDelete -eq "default / gone / /themes/custom/custom-default/delete") "$($save.deleted) | $($save.afterDelete)"
Test-Check "a theme that's already gone counts as deleted" ($save.alreadyGone -like "Deleted custom-default.* / default") $save.alreadyGone
Test-Check "a delete isn't called a failure when only the theme list can't be reloaded" ($save.deletedButNoList -like "Deleted, but*") $save.deletedButNoList
Test-Check "Rename is greyed out on included themes" ($save.renameHiddenOnIncluded -eq $true -and $save.renameShownOnCustom -eq $true) "included hidden: $($save.renameHiddenOnIncluded), custom shown: $($save.renameShownOnCustom)"
Test-Check "Rename offers the current name, and Cancel, an empty name or the same name sends nothing" ($save.renameCancelled -eq "rename-me / rename-me / 0") $save.renameCancelled
Test-Check "a rename that only changes capitals says why and sends nothing" ($save.renameCapitals -like "Only the capitals changed* / 0 / rename-me") $save.renameCapitals
Test-Check "Rename to a taken name is refused and the theme stays open" ($save.renameTaken -like "Couldn't rename*already exists* / rename-me") $save.renameTaken
Test-Check "Rename doesn't go ahead when the changes can't be saved first, and keeps them" ($save.renameSaveFailed -like "Couldn't reach* / 0 / rename-me / true") $save.renameSaveFailed
Test-Check "Rename saves the changes first, even after Copy CSS, then opens the theme under its new name" ($save.warnsAfterCopy -eq $false -and $save.renamed -eq "Saved your changes and renamed rename-me to renamed. / renamed / old gone / false" -and $save.renameLog -eq 'save rename-me | rename /themes/custom/rename-me/rename {"new_name":"renamed"}') "warns after copy: $($save.warnsAfterCopy) | $($save.renamed) | $($save.renameLog)"
Test-Check "a rename isn't called a failure when only the theme list can't be reloaded" ($save.renamedButNoList -like "Renamed, but*") $save.renamedButNoList
Test-Check "leaving a theme with unsaved changes asks first: Cancel keeps them, OK leaves" ($save.leaveCancelled -eq "Leave / custom-default / 46" -and $save.left -eq "default / false") "$($save.leaveCancelled) | $($save.left)"
Test-Check "spaces typed into Save As and then cancelled don't stop Leave's OK" ($save.okAfterSpaces -eq "left") $save.okAfterSpaces
Test-Check "Delete's question names the theme, has a red button, and starts on Cancel" ($save.deleteAsks -eq "true / Delete (danger) / no box / askCancel") $save.deleteAsks
Test-Check "Rename's question starts in the name box, without the red button" ($save.renameAsks -eq "Rename / askName") $save.renameAsks
Test-Check "Ctrl+Z in a question doesn't undo the theme changes behind it" ($save.undoInDialog -eq "44") $save.undoInDialog
Test-Check "Ctrl+S saves your own theme, taking a half-typed value first, without asking" ($save.ctrlSOwn -eq '[{"base":"custom-default","new_name":"custom-default","overwrite":true,"changes":{"--title-size":"52px"}}] / no question' -and $save.ctrlSStopsBrowser -eq $true) "$($save.ctrlSOwn) | stops the browser's own Save: $($save.ctrlSStopsBrowser)"
Test-Check "Ctrl+S on an included theme is Save As, never Replace" ($save.ctrlSIncluded -eq "Save as a new theme named: / 0") $save.ctrlSIncluded
Test-Check "Ctrl+S closes an open menu as it saves" ($save.ctrlSClosesMenus -eq "2 open -> 0 open") $save.ctrlSClosesMenus
Test-Check "Ctrl+Shift+S is Save As" ($save.ctrlShiftS -eq "Save as a new theme named: / 0") $save.ctrlShiftS
Test-Check "holding Ctrl+S, or pressing it in a question, saves nothing more" ($save.ctrlSRepeatOrDialog -eq 0 -and $save.ctrlSInDialogStopsBrowser -eq $true) "saved: $($save.ctrlSRepeatOrDialog) | stops the browser's own Save: $($save.ctrlSInDialogStopsBrowser)"
Test-Check "File > Restore lists the copies of every theme, says which are deleted, and picks nothing by itself" ($save.copies -eq "custom-default-1: 2, Deleted: gone-theme: 1 / dated / nothing picked") $save.copies
Test-Check "the list of copies is as tall as its lines, from 2 to 12 (0.6.8: always 12)" ($save.copyRows -eq "2 / 5 / 12") $save.copyRows
Test-Check "a copy from today or yesterday says so, and an older one has its date" ($save.copyDays -eq "today / yesterday / a date") $save.copyDays
Test-Check "Restore asks first, warns about unsaved changes, and Cancel sends nothing" ($save.restoreAsks -eq "names it / warns / Restore / default 41 / 0") $save.restoreAsks
Test-Check "Restore brings the copy back and opens the theme, also a deleted one" ($save.restored -like "Restored gone-theme from *. / gone-theme / /backups/gone-theme/restore {`"time`":1699000000} / first: gone-theme / keeps a copy") $save.restored
Test-Check "auto save off sends no drafts" ($save.draftsWhenOff -eq 0) $save.draftsWhenOff
Test-Check "auto save keeps one draft of all the changes without a message, and undoing them removes it" ($save.draftSent -eq "default {`"titleSize`":34} / " -and $save.draftUndone -eq '["default "]') "$($save.draftSent) | $($save.draftUndone)"
Test-Check "a draft is offered when its theme opens, and Enter doesn't throw it away" ($save.draftAsks -eq "Bring back your unsaved changes to `"default`" from (date)? / Bring Back / askOk") $save.draftAsks
Test-Check "Esc keeps the draft for later, Bring Back brings the changes back (Undo too), Discard removes it" ($save.draftOffered -eq "the theme's Discard 0 | 35 Discard 0 unsaved | default {`"titleSize`":36} | undone | the theme's Discard 1 | removed") $save.draftOffered
Test-Check "after Esc, a change and Undo leave the kept draft alone, and the editor says auto save is paused (up to 0.6.8 it was lost)" ($save.draftAfterEsc -eq 'Your draft is kept. Auto save is paused until you open this theme again. / 0 / {"titleSize":35}') $save.draftAfterEsc
Test-Check "saving before the auto save makes no draft afterwards" ($save.draftAfterSave -eq 0) $save.draftAfterSave

$damaged = "the theme's Discard 0 / Couldn't bring back the draft, because its file is damaged. Discard removes it. / all rows / false"
Test-Check "a damaged draft says so, and the theme opens as it is (0.6.7 gave only a script error)" ($save.draftDamaged -eq "$damaged | $damaged") $save.draftDamaged
Test-Check "Import suggests a free name like the file's, and a taken, included or reserved one gets a number" ($save.importNames -eq "My-Theme-1, neon-1, Saved-In-Time-1, imported, con-1, 60 long") $save.importNames
Test-Check "Import warns about unsaved changes, adds the theme and opens it with its own values" ($save.imported -eq "Your unsaved changes will be lost. Import as a new theme named: / Import / Imported my-import. / my-import / 31 / asks for a file") $save.imported
Test-Check "a file that isn't a theme, or is too large, says so and nothing opens" ($save.importRefused -eq "Couldn't import the theme. That file isn't a theme: it has no CSS in it. / Couldn't import the theme. The file is larger than 5 MB. / my-import") $save.importRefused
Test-Check "no script errors while saving, deleting or renaming" (-not $save.errors) $save.errors
Test-Check "the artist and album sizes start from the theme's own, which can differ (sunset: 19 and 15)" ($edit.sizesStart -eq "19 / 15") $edit.sizesStart
Test-Check "changing the artist size leaves the album as it was, in the preview and in what's saved" ($edit.sizesApart -eq "30 / 15 / 30px 15px" -and $edit.sizesSaved -eq "--artist-size: 30px") "$($edit.sizesApart) | saved: $($edit.sizesSaved)"
Test-Check "a theme that sets the sizes itself, or hides the album, doesn't show sliders that do nothing" ($edit.sizesFixed -eq "none / none" -and $edit.sizesNoAlbum -eq "16 / none") "editorial: $($edit.sizesFixed) | radio-tuner: $($edit.sizesNoAlbum)"
Test-Check "the cover and bar sliders start from the theme's own (default: 8, 8 and 3)" ($edit.shapeStart -eq "8 / 8 / 3") $edit.shapeStart
Test-Check "the cover and bar sliders change the preview" ($edit.shapeChanged -eq "20px 12px 5px") $edit.shapeChanged
Test-Check "a fully round bar (999px) shows its real number, past the slider's end" ($edit.shapePill -eq "10 / 6 / 999") $edit.shapePill
Test-Check "a round cover (50%) shows its corners in px: vinyl's 160px cover is a circle at 80" ($edit.shapeVinyl -eq "80 / 8 / 0") $edit.shapeVinyl
Test-Check "a theme without a cover or bar doesn't show their sliders" ($edit.shapeNoCoverOrBar -eq "none / none / none") $edit.shapeNoCoverOrBar
Test-Check "the letter spacings start from the theme's own (default: normal, shown as 0)" ($edit.spacingStart -eq "0 / 0 / 0") $edit.spacingStart
Test-Check "each letter spacing changes only its own line, in the preview and in what's saved" ($edit.spacingChanged -eq "3px 5px -1px" -and $edit.spacingSaved -eq "--title-spacing: 3px, --artist-spacing: 5px, --album-spacing: -1px") "$($edit.spacingChanged) | saved: $($edit.spacingSaved)"
Test-Check "a theme's own title spacing shows, and a spacing the theme fixes on the artist hides that slider (destiny-card)" ($edit.spacingTheme -eq "2 / none / 0") $edit.spacingTheme
Test-Check "the font list has the usual fonts and starts from the theme's own, adding it when the list doesn't have it (default, cp2077-billboard)" ($edit.fontStart -eq "sans-serif / 15 / sans-serif" -and $edit.fontTheme -eq "Rajdhani / 17 / sans-serif") "$($edit.fontStart) | $($edit.fontTheme)"
Test-Check "people's own fonts are in the font list, and picking one loads it and saves its name" ($edit.fontOwn -eq "listed 1 time, loaded, --font: `"My Own Font`"") $edit.fontOwn
Test-Check "the font weights start from the theme's own (default: 700) and are named Normal, Medium and Bold" ($edit.weightStart -eq "700 / 700 / 700" -and $edit.weightNames -eq "Normal, Medium, Bold") "$($edit.weightStart) | $($edit.weightNames)"
Test-Check "picking the title's weight changes only the title, in the preview and in what's saved" ($edit.weightChanged -eq "400 700 700" -and $edit.weightSaved -eq "--title-weight: 400") "$($edit.weightChanged) | saved: $($edit.weightSaved)"
Test-Check "a theme's --weight shows on all three, and a weight the theme fixes on the artist hides that list (cp2077-billboard)" ($edit.weightTheme -eq "500 / none / 500") $edit.weightTheme
Test-Check "capitals start from the theme's own (default: as written)" ($edit.capsStart -eq "none / none / none") $edit.capsStart
Test-Check "picking the artist's capitals changes only the artist, in the preview and in what's saved" ($edit.capsChanged -eq "none uppercase none" -and $edit.capsSaved -eq "--artist-transform: uppercase") "$($edit.capsChanged) | saved: $($edit.capsSaved)"
Test-Check "capitals the theme fixes on the artist hide that list (editorial)" ($edit.capsTheme -eq "none / hidden / none") $edit.capsTheme
Test-Check "the text alignment starts from the theme's own (default: left, sidebar: center)" ($edit.alignStart -eq "left" -and $edit.alignTheme -eq "center") "default: $($edit.alignStart) | sidebar: $($edit.alignTheme)"
Test-Check "picking an alignment moves the title, artist and album, and it's saved" ($edit.alignChanged -eq "center center center" -and $edit.alignSaved -eq "--text-align: center") "$($edit.alignChanged) | saved: $($edit.alignSaved)"
Test-Check "the shadows start from the theme's own: color, opacity, X, Y and blur (default: text 1 1 3, no cover shadow)" ($edit.shadowStart -eq "#000000 100 1 1 3 | #000000 60 0 0 0 0") $edit.shadowStart
Test-Check "changing the shadow's Y and blur keeps its color and X, in the preview and in what's saved" ($edit.shadowChanged -eq "rgb(0, 0, 0) 1px 4px 10px" -and $edit.shadowSaved -eq "--text-shadow: 1px 4px 10px #000000") "$($edit.shadowChanged) | saved: $($edit.shadowSaved)"
Test-Check "a shadow with X, Y and blur at 0 is saved as none" ($edit.shadowOff -eq "none | --text-shadow: none") $edit.shadowOff
Test-Check "a cover glow shows its color, and a text glow the theme fixes hides that shadow (neon)" ($edit.shadowNeon -eq "hidden | #ff3df2 100 0 0 6 0") $edit.shadowNeon
Test-Check "a colored, see-through text glow shows its color and opacity (cp2077-radio: cyan at 70%)" ($edit.shadowGlow -eq "#7df9ff 70 0 0 6 | #000000 60 0 0 0 0") $edit.shadowGlow
Test-Check "the text shadow shows the theme's --text-shadow, not the title's own (cp2077-billboard: black at 90%)" ($edit.shadowBody -eq "#000000 90 0 0 6") $edit.shadowBody
Test-Check "a shadow with two layers shows the first to start with (neon's cover)" ($edit.layersStart -eq "#ff3df2 100 0 0 6 0 | ") $edit.layersStart
Test-Check "changing a layered shadow changes the first layer and keeps the second" ($edit.layersChanged -eq "--artwork-shadow: 0px 0px 10px #ff3df2, 0px 0px 18px #ff3df2") $edit.layersChanged
Test-Check "a first layer set to 0 leaves only the second, not none" ($edit.layersFirstOff -eq "--artwork-shadow: 0px 0px 18px #ff3df2") $edit.layersFirstOff
Test-Check "changing a shadow keeps its spread and inset, in the preview and in what's saved (test-shadow)" ($edit.spreadKept -eq "--artwork-shadow: inset 0px 0px 12px 4px #ff0000, 0px 4px 10px 2px rgba(0, 0, 0, 0.5)" -and $edit.spreadPreview -eq "rgb(255, 0, 0) 0px 0px 12px 4px inset, rgba(0, 0, 0, 0.5) 0px 4px 10px 2px") "$($edit.spreadKept) | preview: $($edit.spreadPreview)"
Test-Check "a shadow with only a spread is still saved as a shadow" ($edit.spreadAlone -eq "--artwork-shadow: inset 0px 0px 0px 4px #ff0000, 0px 4px 10px 2px rgba(0, 0, 0, 0.5)") $edit.spreadAlone
Test-Check "the borders start from the theme's own: color, width and opacity (default: none)" ($edit.borderStart -eq "#ffffff 0 100 | #ffffff 0 100") $edit.borderStart
Test-Check "giving a theme without a border a width adds a solid one, in the preview and in what's saved" ($edit.borderAdded -eq "2px solid | --border: 2px solid #ffffff") $edit.borderAdded
Test-Check "a border width of 0 is saved as none" ($edit.borderOff -eq "none | --border: none") $edit.borderOff
Test-Check "see-through theme borders show their width and opacity (Halloween: panel 1px at 30%, cover 3px at 55%)" ($edit.borderTheme -eq "#ff963c 1 30 | #ffa046 3 55") $edit.borderTheme
Test-Check "changing a border's opacity keeps its width and color" ($edit.borderSolid -eq "--artwork-border: 3px solid #ffa046") $edit.borderSolid
Test-Check "moving a border's width lights up only the width row" ($edit.partWidth -eq "- lit -") $edit.partWidth
Test-Check "resetting the only changed part puts the whole border back, so nothing is saved for it" ($edit.partWidthReset -eq "- - - | not saved") $edit.partWidthReset
Test-Check "resetting one part keeps the others (Halloween: width 5 kept, opacity back to 55)" ($edit.partKept -eq "- lit - | 55 | --artwork-border: 5px solid rgba(255, 160, 70, 0.55)") $edit.partKept
Test-Check "moving a shadow's blur lights up only the blur row" ($edit.partShadow -eq "- - - - lit") $edit.partShadow
Test-Check "moving the background's opacity lights up only the opacity row" ($edit.partBackground -eq "- lit") $edit.partBackground
Test-Check "the cover shadow's spread draws an outline, is saved, and lights up and resets on its own; the text shadow has none" ($edit.spreadSet -eq "rgba(0, 0, 0, 0.6) 0px 0px 0px 4px | --artwork-shadow: 0px 0px 0px 4px rgba(0, 0, 0, 0.6)" -and $edit.spreadLit -eq "- - lit" -and $edit.spreadText -eq "none" -and $edit.spreadReset -eq "0 | not saved") "$($edit.spreadSet) | $($edit.spreadLit) | text: $($edit.spreadText) | reset: $($edit.spreadReset)"
Test-Check "each shadow has a card, and picking one isn't an Undo step (default, neon)" ($edit.layerNone -eq "Shadow 1" -and $edit.layerNames -eq "Shadow 1, Shadow 2" -and $edit.layerPicked -eq "#ff3df2 100 0 0 18 0 | undo off") "$($edit.layerNone) | $($edit.layerNames) | $($edit.layerPicked)"
Test-Check "the rows change, light up and reset only the picked layer (neon)" ($edit.layerChanged -eq "--artwork-shadow: 0px 0px 6px #ff3df2, 0px 0px 30px #ff3df2" -and $edit.layerLit -eq "- lit" -and $edit.layerReset -eq "18 | not saved") "$($edit.layerChanged) | $($edit.layerLit) | reset: $($edit.layerReset)"
Test-Check "Add puts a new shadow under the others and picks it, as one Undo step" ($edit.layerAdded -eq "lit - | 10 | 0px 0px 6px #ff3df2, 0px 0px 18px #ff3df2, 0px 4px 10px rgba(0, 0, 0, 0.6)" -and $edit.layerAddUndone -eq "- - | 6 | not saved | 2") "$($edit.layerAdded) | undone: $($edit.layerAddUndone)"
Test-Check "Duplicate copies the picked shadow" ($edit.layerCopied -eq "lit - | 6 | 0px 0px 6px #ff3df2, 0px 0px 6px #ff3df2, 0px 0px 18px #ff3df2 | 3") $edit.layerCopied
Test-Check "a moved shadow stays picked, and only lights up what changed in it" ($edit.layerMoved -eq "lit - | 18 | 0px 0px 18px #ff3df2, 0px 0px 6px #ff3df2" -and $edit.layerMovedEdit -eq "lit lit | 30 | 0px 0px 30px #ff3df2, 0px 0px 6px #ff3df2") "$($edit.layerMoved) | edited: $($edit.layerMovedEdit)"
Test-Check "resetting the shadow list brings back the theme's layers and order, and keeps the other changes" ($edit.layerOrderReset -eq "- lit | 30 | 0px 0px 6px #ff3df2, 0px 0px 30px #ff3df2" -and $edit.layerRemoveReset -eq "- - | 18 | not saved | 2") "$($edit.layerOrderReset) | after Remove: $($edit.layerRemoveReset)"
Test-Check "Remove picks the next shadow, and the buttons that can't do anything are grayed out" ($edit.layerRemoved -eq "lit - | 18 | 0px 0px 18px #ff3df2 | remove off" -and $edit.layerLimits -eq "off on on") "$($edit.layerRemoved) | $($edit.layerLimits)"
Test-Check "a shadow switched off stays in the list, but isn't in the preview or in what's saved, and comes back as it was" ($edit.layerOff -eq "lit - | 6 | 0px 0px 18px #ff3df2 | Shadow 1 (off), Shadow 2 | rgb(255, 61, 242) 0px 0px 18px 0px" -and $edit.layerOn -eq "- - | 6 | not saved | Shadow 1, Shadow 2") "$($edit.layerOff) | on: $($edit.layerOn)"
Test-Check "with every shadow off, none is saved, and resetting the shadow list switches them all on" ($edit.layerAllOff -eq "--artwork-shadow: none" -and $edit.layerOffReset -eq "- - | 18 | not saved | Shadow 1, Shadow 2") "$($edit.layerAllOff) | reset: $($edit.layerOffReset)"
Test-Check "the layer buttons fit on one line" ($edit.layerButtonsFit -eq "5 buttons, 1 line") $edit.layerButtonsFit
Test-Check "a gradient background shows its colors, position and angle, and picking one edits only that color (cassette)" ($edit.fillStart -eq "Color 1 (0%), Color 2 (100%) | #46464d | 0 | 180" -and $edit.fillPicked -eq "Color 1 (0%), Color 2 (100%) | #123456 | 100 | 180 | linear-gradient(180deg, #46464d 0%, #123456 100%) | lit - - -") "$($edit.fillStart) | picked: $($edit.fillPicked)"
Test-Check "an added gradient color goes halfway to the next one, and the rows reset only their own part" ($edit.fillAdded -eq "Color 1 (0%), Color 2 (50%), Color 3 (100%) | #2c3d52 | 50 | 45 | linear-gradient(45deg, #46464d 0%, #2c3d52 50%, #123456 100%)" -and $edit.fillReset -eq "Color 1 (0%), Color 2 (100%) | #46464d | 0 | 180 | linear-gradient(180deg, #46464d 0%, #123456 100%)") "$($edit.fillAdded) | reset: $($edit.fillReset)"
Test-Check "a plain background becomes a gradient with Add, and plain again with Remove (card)" ($edit.fillPlain -eq "One color | #0a0a0a | no position | no angle" -and $edit.fillMade -eq "Color 1 (0%), Color 2 (100%) | #6c6c6c | 100 | 90 | linear-gradient(90deg, rgba(10, 10, 10, 0.85) 0%, rgba(108, 108, 108, 0.85) 100%)" -and $edit.fillBack -eq "One color | #0a0a0a | no position | no angle | not saved") "$($edit.fillPlain) | $($edit.fillMade) | $($edit.fillBack)"
Test-Check "glows on top of a gradient are kept (Halloween), and a color that fades out stays see-through (destiny-strip)" ($edit.fillOver -eq "radial-gradient(60% 70% at 18% 105%, rgba(255, 120, 20, 0.3), rgba(0, 0, 0, 0) 70%), linear-gradient(170deg, rgb(27, 16, 48) 0%, rgb(18, 10, 34) 55%, rgb(0, 0, 1) 100%)" -and $edit.fillFade -eq "linear-gradient(90deg, rgba(10, 12, 18, 0.9) 0%, rgba(10, 12, 18, 0.6) 70%, rgba(255, 0, 0, 0) 100%)") "$($edit.fillOver) | $($edit.fillFade)"
Test-Check "a round gradient says that a color replaces it, and picking one does, and can grow into a gradient (neon)" ($edit.fillRound -eq "hidden | #08050e | no position | no angle | A gradient. Picking a color replaces it" -and $edit.fillRoundPicked -eq "One color | #123456 | no position | no angle | #123456" -and $edit.fillRoundAdded -eq "Color 1 (0%), Color 2 (100%) | #71859a | 100 | 90") "$($edit.fillRound) | $($edit.fillRoundPicked) | $($edit.fillRoundAdded)"
Test-Check "every theme's gradient is written back the way it was read (8 themes)" ($edit.fillKept -eq "8 same ") $edit.fillKept
Test-Check "a cover filter starts with an amount that shows, and it's saved (default: none)" ($edit.filterStart -eq "None | no amount | no list | - - - | not saved" -and $edit.filterPicked -eq "Brightness | 120 | 1. Brightness | lit - - | brightness(120%) | brightness(1.2)") "$($edit.filterStart) | picked: $($edit.filterPicked)"
Test-Check "filters can be added, moved, and switched off, and are saved in their order" ($edit.filterAdded -eq "Shift colors | 90 | 1. Brightness, 2. Shift colors | - lit - | brightness(80%) hue-rotate(90deg)" -and $edit.filterMoved -eq "Shift colors | 90 | 1. Shift colors, 2. Brightness | - lit - | hue-rotate(90deg) brightness(80%)" -and $edit.filterOff -eq "Shift colors | 90 | 1. Shift colors (off), 2. Brightness | - lit - | brightness(80%)") "$($edit.filterAdded) | moved: $($edit.filterMoved) | off: $($edit.filterOff)"
Test-Check "resetting a filter brings its amount back too, so nothing is saved for it" ($edit.filterReset -eq "None | no amount | no list | - - - | not saved") $edit.filterReset
Test-Check "a theme's own filters show, and changing one keeps the other (editorial)" ($edit.filterTheme -eq "Black and white | 100 | 1. Black and white, 2. Contrast | - - - | not saved" -and $edit.filterThemeAmount -eq "Black and white | 50 | 1. Black and white, 2. Contrast | - - lit | grayscale(50%) contrast(105%)") "$($edit.filterTheme) | changed: $($edit.filterThemeAmount)"
Test-Check "a filter the editor has no control for is kept (test-filter: drop-shadow)" ($edit.filterOther -eq "Blur | 1.5 | 1. Blur, 2. Other, 3. Contrast | - - - | not saved" -and $edit.filterOtherKept -eq "Blur | 3 | 1. Blur, 2. Other, 3. Contrast | - - lit | blur(3px) drop-shadow(rgba(255, 0, 0, 0.5) 0px 0px 4px) contrast(105%) | blur(3px) drop-shadow(rgba(255, 0, 0, 0.5) 0px 0px 4px) contrast(1.05)") "$($edit.filterOther) | changed: $($edit.filterOtherKept)"
Test-Check "a theme without popups shows no popup timing, and Replay popup is grayed out" ($edit.popupPlain -eq "hidden / hidden | replay grayed out") $edit.popupPlain
Test-Check "a popup theme shows its card and show times (cp2077-radio-pop: 2.5 and 7)" ($edit.popupStart -eq "2.5 / 7 | replay on") $edit.popupStart
Test-Check "popup times take tenths of a second, saved in seconds" ($edit.popupSaved -eq "3.7 | --popup-show-time: 3.7s") $edit.popupSaved
Test-Check "Replay popup hides the overlay, then plays the popup from the album card" ($edit.popupReplay -eq "hidden then station, played 1x") $edit.popupReplay
Test-Check "the overlay size and gap sliders start from the theme's own (default: 620, 180 and 12)" ($edit.panelStart -eq "620 / 180 / 12 / none") $edit.panelStart
Test-Check "the overlay size and gap sliders change the preview, and the OBS size follows" ($edit.panelChanged -eq "700px 200px 30px 18px" -and $edit.panelObsSize -like "OBS size: 700?200") "$($edit.panelChanged) | $($edit.panelObsSize)"
Test-Check "the time size slider shows only for themes with times (ticker: 14, neon: none)" ($edit.panelTicker -eq "900 / 48 / 0 / 14" -and $edit.panelNoTime -eq "620 / 180 / 12 / none") "ticker: $($edit.panelTicker) | neon: $($edit.panelNoTime)"
Test-Check "a size the theme takes from its own variable changes that variable (cassette: --w, so the screws follow)" ($edit.ownWidth -eq "440 / 540px / --w: 540px" -and $edit.ownScrews -eq "540px") "$($edit.ownWidth) | --w: $($edit.ownScrews)"
Test-Check "a size that goes through several variables changes the last one, so everything using it follows (test-chain: --size)" ($edit.chainCover -eq "120 / 200px / --size: 200px" -and $edit.chainTitle -eq "200px") "$($edit.chainCover) | title indent: $($edit.chainTitle)"
Test-Check "variables that point back at themselves don't hang the editor, and the slider sets the cover's own (test-loop)" ($edit.loopCover -eq "160 / 200px / --artwork-width: 200px, --artwork-height: 200px") $edit.loopCover
Test-Check "the time settings start from the theme's own, and a theme without times has none (time, ticker, neon)" ($edit.timeStart -eq "18 / 400 / 0 / 75 / #ffffff | 400 normal 0.75 rgb(255, 255, 255)" -and $edit.timeTicker -eq "14 / 400 / 0 / 85 / #ffffff | 400 normal 0.85 rgb(255, 255, 255)" -and $edit.timeNone -eq "none / none / none / none / none") "time: $($edit.timeStart) | ticker: $($edit.timeTicker) | neon: $($edit.timeNone)"
Test-Check "the time's weight, letter spacing, opacity and color change the preview and what's saved" ($edit.timeChanged -eq "700 2px 0.4 rgb(255, 184, 107)" -and $edit.timeSaved -eq "--time-size: 25px, --time-weight: 700, --time-spacing: 2px, --time-opacity: 0.4, --time-color: #ffb86b") "$($edit.timeChanged) | saved: $($edit.timeSaved)"
Test-Check "a size the theme sets again inside @media gets a hint, also nested in @supports and through its own variable, but not inside @layer (test-media)" ($edit.mediaHints -eq "The theme also sets this at some sizes / - / The theme also sets this at some sizes / The theme also sets this at some sizes" -and $edit.mediaHintsNone -eq "- / - / - / -") "test-media: $($edit.mediaHints) | default: $($edit.mediaHintsNone)"
Test-Check "a cover size set from the theme's own variable is saved once, as that variable (vinyl-eq-bars: --rec)" ($edit.ownCover -match "^\d+ / 200px / --rec: 200px$") $edit.ownCover
Test-Check "the artist and album opacity starts from the theme's own, in % (default: 85, Halloween: 82, editorial: 100)" ($edit.percentStart -eq "85" -and $edit.percentOwn -eq "82" -and $edit.percentSolid -eq "100") "default: $($edit.percentStart) | Halloween: $($edit.percentOwn) | editorial: $($edit.percentSolid)"
Test-Check "the artist and album opacity fades only them, and 5% and 100% are saved as 0.05 and 1" ($edit.percentSet -eq "30: 0.3 0.3 1 --secondary-opacity: 0.3 | 5: 0.05 0.05 1 --secondary-opacity: 0.05 | 100: 1 1 1 --secondary-opacity: 1") $edit.percentSet
Test-Check "only the picked card has the rows and the buttons to move and copy it (neon)" ($edit.cardRows -eq "6 rows, 5 buttons / 0 rows, 2 buttons | 0 rows, 2 buttons / 6 rows, 5 buttons") $edit.cardRows
Test-Check "another card can be switched off without picking it" ($edit.cardOther -eq "lit - | 18 | 0px 0px 18px #ff3df2 | Shadow 1 (off), Shadow 2") $edit.cardOther
Test-Check "changing a row keeps the focus in it, and a new color shows on its card straight away" ($edit.cardLive -eq "focus kept | rgb(0, 255, 0)") $edit.cardLive
Test-Check "a setting with several rows is one line that starts closed, with its rows inside" ($edit.lineNames -eq "Shadow, Shadow, Border, Filter, Background, Border | open: none" -and $edit.lineRows -eq "coverBorder, coverBorder-Border width, coverBorder-Border opacity") "$($edit.lineNames) | rows: $($edit.lineRows)"
Test-Check "opening a setting closes the one that was open, and it's still open on the next theme" ($edit.lineOpened -eq "Shadow then Border | next theme: Border") $edit.lineOpened

$coverPart = "Cover: showCover, cover, coverCorners, Shadow, Border, Filter"
Test-Check "the parts of the overlay are at the top, and only the picked one's settings show" ($edit.partNames -eq "Text, Title, Artist, Album, Time, Cover, Progress bar, Panel" -and $edit.partPicked -eq $coverPart) "$($edit.partNames) | $($edit.partPicked)"
Test-Check "the picked part is still picked on the next theme, and one without it shows its first part instead (Popup, then default)" ($edit.partStays -eq $coverPart -and $edit.partGone -eq "Text" -and $edit.partBack -eq "Popup") "$($edit.partStays) | without: $($edit.partGone) | back: $($edit.partBack)"
Test-Check "the first shadow replaces the invisible one, and removing it or a copy is no change" ($edit.firstShadow -eq "Shadow 1, remove off, not saved, none | no changes / Shadow 1, remove on, --artwork-shadow: 0px 4px 10px rgba(0, 0, 0, 0.6), Cover, Shadow | changes / Shadow 1, remove off, not saved, none | no changes / none | no changes") $edit.firstShadow
Test-Check "a part switched on shows with its settings, and one changed while it was on stays when it's off again (time on default)" ($edit.switchStart -eq "none / no time size / not saved" -and $edit.switchOn -eq "flex / time size / --show-time: 1 / focus: kept" -and $edit.switchKeeps -eq "none / time size / --time-size: 30px") "start: $($edit.switchStart) | on: $($edit.switchOn) | back: $($edit.switchKeeps)"
Test-Check "Undo switches a part back, and a part can be switched off" ($edit.switchUndone -eq "none / no time size / not saved" -and $edit.switchOff -eq "none / --show-cover: 0") "undone: $($edit.switchUndone) | off: $($edit.switchOff)"
Test-Check "a switch's choices fit in its dropdown, not cut off" ($edit.switchFits -eq "fits") $edit.switchFits
Test-Check "the equalizer's switch is only offered in themes that style it" ($edit.eqSwitch -eq "default: none, eq: offered") $edit.eqSwitch
Test-Check "a wide overlay isn't cut off in the preview (test-wide, 1280px)" ($edit.wideFits -eq "1280 wide: fits") $edit.wideFits
Test-Check "the equalizer's bars and look are offered only when the theme shows it, starting from the theme's own (eq: 8, blocks)" ($edit.barsOffered -eq "test-wide: none / none, eq: 8 / 16") $edit.barsOffered
Test-Check "picking 32 smooth bars changes the preview and what's saved" ($edit.barsChanged -eq "32 bars / 32 / 0 / --eq-bars: 32, --eq-steps: 0") $edit.barsChanged
Test-Check "the bars' fall time is offered with the equalizer or a ring, shows a theme's 0, and changes the preview" ($edit.eqFall -eq "eq: 1, picked: falls to 0.722, --eq-fall: 0.5s, vinyl-eq-bars: 1, default: none, test-bars: 0") $edit.eqFall
Test-Check "picking Bass in the middle mirrors the bars in the preview, with both sides alike" ($edit.eqMirror -eq "eq: 0, picked: 0.8125 0.625 0.375 0.1875 0.1875 0.375 0.625 0.8125, --eq-mirror: 1") $edit.eqMirror
Test-Check "the bars' width, gap and color start from the theme's own, and only where it uses them" ($edit.eqLook -eq "eq: 10 4 #ffffff, sidebar: 10 4 #7dd3fc, ticker: 4 2 #ffd43b, cp2077-radio: 8 3 #7df9ff, cp2077-radio-pop: 4 3 #4fd8e8, strip: none 4 #7dd3fc, default: none none none, test-mirror: none none #123456, ") $edit.eqLook
Test-Check "the equalizer has a part of its own, with short labels and its number boxes in line (0.6.3 had it in Panel)" ($edit.eqPart -eq "Equalizer: Show, Bars, Look, Layout, Bar width, Bar gap, Color, Peaks, Fall time / 3 boxes in line") $edit.eqPart
Test-Check "changing the bars' width, gap and color changes the preview and what's saved" ($edit.eqLookPicked -eq "20px 7px red / --eq-bar-width: 20px, --eq-gap: 7px, --eq-color: #ff0000") $edit.eqLookPicked
Test-Check "the peak markers are offered where they can show, and picking On draws them in the bars' color (cp2077-radio cuts them off)" ($edit.eqPeaks -eq "cp2077-radio: none, default: none, strip: 0, test-bars: 1, eq: 0, picked: 2px at 94px rgb(255, 0, 0), --eq-peaks: 1, off again: none") $edit.eqPeaks
Test-Check "the sound wave's settings are offered only where it shows, start from the theme's own, and the line and the waveform each have theirs" ($edit.waveRows -eq "default: - - - - - - - -, test-wave: auto #ff0000 5 50 0 - - -, test-waveform: auto #ffffff 2 60 - 1 10 1, oscilloscope: auto #5dff8f 2.5 96 50 - - -, waveform: auto #ff7a45 3 78 - 5 80 1") $edit.waveRows
Test-Check "changing the sound wave's settings changes the preview and what's saved, also half pixels, and Show hides it" ($edit.wavePart -eq "Sound wave: showWave, waveColor, waveWidth, waveHeight, waveSteady" -and $edit.wavePicked -eq "rgb(0, 255, 0) 2.5px 80px / --wave-color: #00ff00, --wave-width: 2.5px, --wave-height: 80px, --wave-steady: 0.5 | 20 bars ending at 1.000 / --wave-seconds: 3s, --wave-bars: 20, --wave-mirror: 0 | solid: true" -and $edit.waveOff -eq "none") "$($edit.wavePart) | $($edit.wavePicked) | $($edit.waveOff)"
Test-Check "Hide when paused is offered for every theme, starting from the theme's own" ($edit.hidePaused -eq "eq: off, picked: --hide-paused: 5, test-paused: 1") $edit.hidePaused
Test-Check "on a theme that sets a switch itself, 'As the theme has it' saves nothing and keeps the theme's own (0.6.0 saved auto over it)" ($edit.themeSwitch -eq "start: 1 block / not saved | straight back: 1 block / not saved | no: 0 none / --show-album: 0 | theme's: 1 block / not saved") $edit.themeSwitch
Test-Check "a dot marks the parts and settings with changes, until they're undone" ($edit.dots -eq "Title | Title, Cover, Border | none") $edit.dots
Test-Check "a second shadow is added as Shadow 2, and its x takes it away with no change left (default)" ($edit.secondShadow -eq "Shadow 1, Shadow 2, Text, Shadow | changes / Shadow 1, none | no changes") $edit.secondShadow
Test-Check "a value put back by hand, or an item added and removed again, isn't a change anymore" ($edit.back -eq "Title | changes / none | no changes / none | no changes / Cover, Shadow | changes / none | no changes / Panel, Background | changes") $edit.back
Test-Check "each closed line says what it's set to (default, neon, editorial, cassette)" ($edit.says -eq "1 shadow, None, None, None, None, None | neon: hidden, 2 shadows, 2px, None, Gradient, 3px | editorial: None, None, None, 2 filters, #f4f1ea, 1px | cassette: None, hidden, hidden, None, 2 colors, 2px") $edit.says
Test-Check "a closed line follows the changes, and Undo" ($edit.saysChanged -eq "hidden, 1 shadow, 7px, None, #123456, 3px | undone: hidden, 2 shadows, 2px, None, Gradient, 3px") $edit.saysChanged
Test-Check "a label leaves out its part's name, and screen readers still get the whole one" ($edit.labels -eq "Size, Artist and album opacity, Fill, Width, Color, Kind | Opacity, X, Y, Blur, Spread | Title size") $edit.labels
Test-Check "shadows and borders take color codes, with or without an opacity, and refuse other text (neon)" ($edit.shadowCodes -eq "#ff3df2 / #ffb86b 100% --artwork-shadow: 0px 0px 6px #ffb86b, 0px 0px 18px #ff3df2 / #00ff00 50% --artwork-shadow: 0px 0px 6px rgba(0, 255, 0, 0.5), 0px 0px 18px #ff3df2 / #00ff00 50% --artwork-shadow: 0px 0px 6px rgba(0, 255, 0, 0.5), 0px 0px 18px #ff3df2 / #ffb86b #ffb86b" -and $edit.borderCodes -eq "#ffd6fb / #ffb86b 100% --artwork-border: 2px solid #ffb86b / #00ff00 50% --artwork-border: 2px solid rgba(0, 255, 0, 0.5) / #00ff00 50% --artwork-border: 2px solid rgba(0, 255, 0, 0.5) / #ffb86b #ffb86b" -and $edit.codeWidth -gt 70) "$($edit.shadowCodes) | $($edit.borderCodes) | $($edit.codeWidth)px"
Test-Check "colors like oklch() and color-mix() are read, in a theme and when typed (test-colors)" ($edit.newColors -eq "#e068d8 #800080 #e068d8 #e068d8 #ff0000 | 50% | 2 shadows | 1 preview | errors: none" -and $edit.newColorTyped -eq "#e068d8 rgb(224, 104, 216)") "$($edit.newColors) | typed: $($edit.newColorTyped)"
Test-Check "typing var() or light-dark() in a color box is refused and keeps the color (up to 0.6.0 it turned black)" ($edit.varTyped -eq "#e068d8 rgb(224, 104, 216) refused | #e068d8 rgb(224, 104, 216) refused | #e068d8 rgb(224, 104, 216) refused") $edit.varTyped
Test-Check "with browser storage blocked, the controls still show" ($edit.storageBlocked -eq "Title: showTitle, titleSize, titleWeight, titleLetterSpacing, titleTransform, titleColor | errors: none") $edit.storageBlocked
Test-Check "in File > Open the arrow keys only move the highlight, Enter opens the theme and closes the menus" ($edit.arrowOpens -eq "default" -and $edit.enterOpens -eq "neon / menus closed") "after an arrow: $($edit.arrowOpens) | after Enter: $($edit.enterOpens)"
Test-Check "opening File > Open again highlights the theme that's open, not one arrowed to and left" ($edit.highlightReset -eq "neon / neon") $edit.highlightReset
Test-Check "a grayed-out Delete doesn't change when the mouse is over it" ($edit.hoverGrayDelete -eq "no change") $edit.hoverGrayDelete
Test-Check "in File > Open, the mouse highlights other themes but leaves the open one as the browser shows it" ($edit.hoverOptions -eq "open: no change, other: changes") $edit.hoverOptions
Test-Check "Background opacity's % is the same muted color as the other units" ($edit.unitColors -eq "same") $edit.unitColors
Test-Check "no script errors or blocked content in the editor" (-not $edit.errors -and -not $edit.blocked) "$($edit.errors) $($edit.blocked)"

# Light and dark mode
Test-Check "the pages follow the system's light or dark setting" ($now.light.scheme -eq "light" -and $now.light.pageLuminance -gt 0.5 -and $now.dark.scheme -eq "dark" -and $now.dark.pageLuminance -lt 0.1) "light: $($now.light.scheme) $($now.light.pageLuminance), dark: $($now.dark.scheme) $($now.dark.pageLuminance)"
Test-Check "a look picked on the Settings page wins over the system's (dark on a light PC, light on a dark PC)" ($now.pickedDark.look -eq "dark" -and $now.pickedDark.pageLuminance -lt 0.1 -and $now.pickedLight.look -eq "light" -and $now.pickedLight.pageLuminance -gt 0.5) "dark: $($now.pickedDark.look) $($now.pickedDark.pageLuminance), light: $($now.pickedLight.look) $($now.pickedLight.pageLuminance)"
Test-Check "a saved look the app doesn't know counts as Auto (light on a light PC; 0.6.0 showed dark)" ($now.oddLook.look -eq "light" -and $now.oddLook.pageLuminance -gt 0.5) "$($now.oddLook.look) $($now.oddLook.pageLuminance)"
Test-Check "black mode has a true black page, also on a PC set to light" ($now.black.look -eq "black" -and $now.black.pageLuminance -eq 0) "$($now.black.look) $($now.black.pageLuminance)"
foreach ($mode in "light", "dark", "black") {
    $m = $now.$mode
    Test-Check "text is readable in $mode mode (0.5.0's first light mode had dark text on Copy URL)" (-not $m.error -and -not $m.low) "$($m.error) $($m.low -join ', ')"
}
# Colors are set only in variables, so a new rule can't look right in one mode and wrong in the other.
# Allowed: variable declarations (--name: ...), a var() fallback, and the labels drawn on top of a preview,
# which sit on the overlay, not the page, so they look the same in both modes.
$onPreview = ".grid .view::after", ".card .customize"
$stray = foreach ($file in "gallery.css", "settings.css", "editor.css") {
    $css = [IO.File]::ReadAllText("$repo\static\$file") -replace '(?s)/\*.*?\*/', ''
    foreach ($rule in [regex]::Matches($css, '([^{}]+)\{([^{}]*)\}')) {
        $selector = $rule.Groups[1].Value.Trim() -replace '\s+', ' '
        if ($onPreview -contains $selector) { continue }
        foreach ($declaration in $rule.Groups[2].Value -split ';') {
            if ($declaration -match '^\s*--' -or $declaration -notmatch ':') { continue }
            $value = ($declaration -split ':', 2)[1] -replace 'var\([^()]*\)', ''
            if ($value -match '#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(|\b(white|black)\b') { "$file $selector { $($declaration.Trim()) }" }
        }
    }
}
Test-Check "page colors come from variables, so light and dark mode can't drift apart" (-not $stray) ($stray -join " | ")

if ($ChecksOnly) {
    Write-Host ""
    if ($failures) { Write-Host "$($failures.Count) check(s) failed." -ForegroundColor Red; exit 1 }
    Write-Host "All checks passed." -ForegroundColor Green
    exit 0
}

# ---------- 2. comparison with the baseline ----------
function Compare-Results($label, $a, $b) {
    $out = @()
    $keys = @(@($a.PSObject.Properties.Name) + @($b.PSObject.Properties.Name) | Select-Object -Unique)
    foreach ($k in $keys) {
        $x = $a.$k; $y = $b.$k
        if (($x -is [pscustomobject]) -or ($y -is [pscustomobject])) { $out += Compare-Results "$label > $k" $x $y; continue }
        if ("$x" -ne "$y") { $out += [pscustomobject]@{ where = "$label > $k"; before = "$x"; after = "$y" } }
    }
    $out
}
$diffs = @()
# A theme that's only in one version is listed once, not field by field
$before = $runs.baseline.overlay.themes; $after = $now.overlay.themes
foreach ($name in @(@($before.PSObject.Properties.Name) + @($after.PSObject.Properties.Name) | Select-Object -Unique)) {
    if (-not $before.$name) { $diffs += [pscustomobject]@{ where = "overlay > new theme > $name"; before = "(not in $Baseline)"; after = "added" }; continue }
    if (-not $after.$name) { $diffs += [pscustomobject]@{ where = "overlay > removed theme > $name"; before = "in $Baseline"; after = "(gone)" }; continue }
    $diffs += Compare-Results "overlay > themes > $name" $before.$name $after.$name
}
$diffs += Compare-Results "overlay > themeNames" $runs.baseline.overlay.themeNames $now.overlay.themeNames
foreach ($part in "gallery", "galleryHash", "settings", "editor") {
    if ($runs.baseline.$part) { $diffs += Compare-Results $part $runs.baseline.$part $now.$part }
}
Write-Host ""
Write-Host "Differences from $Baseline"
if (-not $diffs) { Write-Host "  none" }
# The same change in many themes is listed once, with a few examples
$diffs | Group-Object { ($_.where -replace '^overlay > themes > [^>]+ > ', 'overlay > (every theme) > ') + "|" + $_.before + "|" + $_.after } | ForEach-Object {
    $d = $_.Group[0]
    $where = $d.where -replace '^overlay > themes > [^>]+ > ', 'overlay > (theme) > '
    Write-Host ("  {0}  ({1}x)" -f $where, $_.Count) -ForegroundColor Yellow
    Write-Host "      before: $($d.before)"
    Write-Host "      now:    $($d.after)"
    if ($_.Count -gt 1) { Write-Host ("      e.g. " + (($_.Group | ForEach-Object { ($_.where -split ' > ')[2] } | Select-Object -Unique -First 5) -join ", ")) }
}

Write-Host ""
if ($failures) { Write-Host "$($failures.Count) check(s) failed." -ForegroundColor Red; exit 1 }
if ($diffs -and $FailOnDifferences) { Write-Host "All checks passed, but there are differences from $Baseline." -ForegroundColor Yellow; exit 1 }
Write-Host "All checks passed." -ForegroundColor Green
exit 0
