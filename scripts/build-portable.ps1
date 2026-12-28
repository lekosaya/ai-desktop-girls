#requires -Version 5.1
<#
.SYNOPSIS
    Builds the portable DeepSeek Moe desktop app (no Node.js / npm required).

.DESCRIPTION
    Downloads a prebuilt Electron runtime into a local cache, renders the app icon,
    assembles the companion into dist\DeepSeek Moe-win32-x64\ and stamps the exe
    with its icon and version info. Finally it launches the packaged app in
    self-test mode to make sure the real window, IPC bridge, compact mode and
    focus timer all work.

.PARAMETER ElectronVersion
    Electron release to bundle (default 45.8.2).

.PARAMETER OutDir
    Output folder (default: .\dist).

.PARAMETER SkipSmoke
    Skip the automated self-test of the packaged app.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-portable.ps1
#>
param(
    [string]$ElectronVersion = '45.8.2',
    [string]$OutDir = (Join-Path $PSScriptRoot '..\dist'),
    [switch]$SkipSmoke
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cache = Join-Path $env:LOCALAPPDATA 'DeepSeekMoeBuild'
$appName = 'DeepSeek Moe'
$appVersion = '1.19.0'
$targetName = "$appName-win32-x64"
$outDirFull = [System.IO.Path]::GetFullPath($OutDir)
$target = Join-Path $outDirFull $targetName
$targetExe = Join-Path $target "$appName.exe"

New-Item -ItemType Directory -Force -Path $cache | Out-Null

function Write-Step([string]$text) { Write-Host "==> $text" -ForegroundColor Cyan }
function Write-Ok([string]$text) { Write-Host "    $text" -ForegroundColor DarkGray }

function Invoke-Download([string]$Url, [string]$Destination, [long]$MinBytes) {
    if ((Test-Path $Destination) -and ((Get-Item $Destination).Length -ge $MinBytes)) { return }
    Write-Step "Downloading $(Split-Path $Destination -Leaf)"
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    $ok = $false
    if ($curl) {
        & $curl.Source -sSL --retry 3 --fail -o $Destination $Url
        if ($LASTEXITCODE -eq 0 -and (Test-Path $Destination) -and ((Get-Item $Destination).Length -ge $MinBytes)) { $ok = $true }
    }
    if (-not $ok) {
        Invoke-WebRequest -Uri $Url -OutFile $Destination -UseBasicParsing
        $ok = (Test-Path $Destination) -and ((Get-Item $Destination).Length -ge $MinBytes)
    }
    if (-not $ok) { throw "Download failed: $Url" }
    Write-Ok ("{0:N1} MB" -f ((Get-Item $Destination).Length / 1MB))
}

# Electron must never be launched as plain Node.js (some dev shells set this)
function Remove-NodeModeEnv {
    if (Test-Path Env:ELECTRON_RUN_AS_NODE) { Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue }
}

function Invoke-Electron([string]$Exe, [string[]]$Arguments, [string]$LogDir) {
    Remove-NodeModeEnv
    New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
    $stdout = Join-Path $LogDir 'stdout.txt'
    $stderr = Join-Path $LogDir 'stderr.txt'
    $argLine = ($Arguments | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '
    $p = Start-Process -FilePath $Exe -ArgumentList $argLine -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    $null = $p.Handle   # cache the handle so ExitCode is available after waiting (Windows PowerShell 5.1 quirk)
    if (-not $p.WaitForExit(240000)) {
        try { $p.Kill() } catch { }
        throw "Electron process timed out: $Exe $argLine"
    }
    $p.Refresh()
    return [pscustomobject]@{ ExitCode = $p.ExitCode; StdOut = $stdout; StdErr = $stderr }
}

# --------------------------------------------------------------------------
# 1. Electron runtime (cached)
# --------------------------------------------------------------------------
$zipName = "electron-v$ElectronVersion-win32-x64.zip"
$zipPath = Join-Path $cache $zipName
$electronUrl = "https://github.com/electron/electron/releases/download/v$ElectronVersion/$zipName"
if (-not ((Test-Path $zipPath) -and ((Get-Item $zipPath).Length -ge 100MB))) {
    $urls = @(
        $electronUrl,
        "https://npmmirror.com/mirrors/electron/$ElectronVersion/$zipName"
    )
    $done = $false
    foreach ($u in $urls) {
        try { Invoke-Download $u $zipPath 100MB; $done = $true; break } catch { Write-Ok "Mirror failed: $u" }
    }
    if (-not $done) { throw 'Could not download the Electron runtime. Check your internet connection and try again.' }
} else {
    Write-Step "Using cached Electron $ElectronVersion"
}

$electronDir = Join-Path $cache "electron-v$ElectronVersion-win32-x64"
if (-not (Test-Path (Join-Path $electronDir 'electron.exe'))) {
    Write-Step 'Extracting Electron runtime'
    if (Test-Path $electronDir) { Remove-Item -Recurse -Force $electronDir }
    Expand-Archive -Path $zipPath -DestinationPath $electronDir -Force
}
Write-Ok "runtime: $electronDir"

$rcedit = Join-Path $cache 'rcedit-x64.exe'
try {
    Invoke-Download 'https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe' $rcedit 1000000
} catch {
    Write-Ok "rcedit unavailable ($($_.Exception.Message)); the exe will keep Electron's default icon."
    $rcedit = $null
}

# --------------------------------------------------------------------------
# 2. App icon (rendered from assets\icon.svg with Chromium)
# --------------------------------------------------------------------------
Write-Step 'Rendering app icon (assets\icon.png, assets\icon.ico)'
$iconLog = Join-Path $cache 'logs\icon'
$iconRes = Invoke-Electron (Join-Path $electronDir 'electron.exe') @((Join-Path $root 'scripts\icon-app')) $iconLog
if ($iconRes.ExitCode -ne 0 -or -not (Test-Path (Join-Path $root 'assets\icon.ico'))) {
    $errText = (Get-Content $iconRes.StdErr -ErrorAction SilentlyContinue | Select-Object -Last 8) -join "`n"
    throw "Icon rendering failed (exit $($iconRes.ExitCode)): $errText"
}
Write-Ok ((Get-Content $iconRes.StdOut -ErrorAction SilentlyContinue | Where-Object { $_ -match 'icon\.' }) -join ' | ')

# --------------------------------------------------------------------------
# 3. Assemble the portable app folder
# --------------------------------------------------------------------------
Write-Step "Assembling $target"
# If Moe is running from the target folder, Windows locks the exe/dlls and the
# old build cannot be replaced. Fail early with a friendly hint instead.
$runningHere = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Path -and $_.Path.StartsWith($target, [System.StringComparison]::OrdinalIgnoreCase) } catch { $false }
})
if ($runningHere.Count -gt 0) {
    throw "DeepSeek Moe is running from '$target'. Quit it first (tray icon -> Quit DeepSeek Moe), then build again."
}
if (Test-Path $target) {
    for ($try = 1; $try -le 3; $try++) {
        try { Remove-Item -Recurse -Force $target -ErrorAction Stop; break }
        catch { if ($try -eq 3) { throw }; Start-Sleep -Milliseconds 600 }
    }
}
New-Item -ItemType Directory -Force -Path $target | Out-Null
Copy-Item -Path (Join-Path $electronDir '*') -Destination $target -Recurse -Force

$resources = Join-Path $target 'resources'
$defaultApp = Join-Path $resources 'default_app.asar'
if (Test-Path $defaultApp) { Remove-Item -Force $defaultApp }

# keep only the locales the app can actually use (saves ~45 MB)
$locales = Join-Path $target 'locales'
if (Test-Path $locales) {
    Get-ChildItem $locales -Filter '*.pak' | Where-Object { $_.Name -notin @('en-US.pak', 'en-GB.pak') } | Remove-Item -Force
}

$oldExe = Join-Path $target 'electron.exe'
if (Test-Path $oldExe) { Rename-Item -Path $oldExe -NewName "$appName.exe" }

$appDir = Join-Path $resources 'app'
New-Item -ItemType Directory -Force -Path $appDir | Out-Null
foreach ($f in @('index.html', 'styles.css', 'app.js', 'package.json')) {
    Copy-Item -Path (Join-Path $root $f) -Destination (Join-Path $appDir $f) -Force
}
New-Item -ItemType Directory -Force -Path (Join-Path $appDir 'electron') | Out-Null
foreach ($f in @('main.js', 'preload.js')) {
    Copy-Item -Path (Join-Path $root "electron\$f") -Destination (Join-Path $appDir "electron\$f") -Force
}
$appAssets = Join-Path $appDir 'assets'
New-Item -ItemType Directory -Force -Path $appAssets | Out-Null
foreach ($f in @('icon.ico', 'icon.png', 'icon.svg', 'annoy.html', 'window-helper.ps1')) {
    Copy-Item -Path (Join-Path $root "assets\$f") -Destination (Join-Path $appAssets $f) -Force
}
Copy-Item -Path (Join-Path $root 'assets\sounds') -Destination (Join-Path $appAssets 'sounds') -Recurse -Force

# a small readme next to the exe
$distReadme = @"
$appName - portable desktop companion (v$appVersion)
====================================================

QUICK START
  1. Keep this whole folder together and put it anywhere you like
     (Desktop, Documents, USB stick...). There is no installer, no
     admin password and no registry change. You can make a shortcut:
     right-click "$appName.exe" -> Send to -> Desktop (create shortcut).
  2. Double-click "$appName.exe".
  3. On first launch she starts as a small floating pet. Click the
     expand button in her top-right corner (or press Esc) to open the
     full panel with chat, outfits, personalities and settings.
     The tray icon near the clock (maybe under the ^ arrow) shows or
     hides her; right-click it for the menu.

  Windows may show "Windows protected your PC" the first time because
  the app is not code-signed. Click "More info" -> "Run anyway".
  If you got this as a ZIP from the internet: right-click the ZIP ->
  Properties -> tick "Unblock" -> OK, then extract the whole folder.

WHAT SHE DOES
  * Chat offline: she answers local messages, remembers your name,
    reacts to pats, snacks and play, and runs 25-minute focus sessions.
  * Companion picker in Settings: switch between Moe, Claude and Gemini
    (the silver-haired, bespectacled helper in a blue overall dress).
  * Outfits, six personalities, day/night themes, compact mode.
  * Pixel pet mode (paw button in the title bar or tray menu): a tiny
    pixel chibi walks along the bottom of your desktop, can be dragged
    or picked up by her ahoge / whale tail, naps after 40 s, has a
    double-click mini chat, can read, and can spawn props: Claude's
    world-anchored bookshelf, Moe's paddling pool and Gemini's star
    telescope (she walks over to stargaze through it). Drag her onto the
    top edge of an open window or browser tab and she will stand on it,
    riding along when you move the window and hopping down when it
    closes. Invite another companion ("Invite Claude/Gemini/Moe to pixel
    mode") and they walk together, chat with each other, and can be
    sent home again. When pixel mode starts they wave hello; when
    launched at sign-in they play a special hop-and-wave greeting.
  * Launch at startup: Settings -> "Launch at startup" (or the tray
    menu) starts the app in pixel mode automatically when you sign in
    to Windows. Keep this folder where it is so Windows can find it.
    (Only on the Windows desktop build.)
  * Optional "Annoy me for attention" (off by default, in Settings or
    her pixel right-click menu): she taps the taskbar to open an app or
    web page - or close the foreground app - to get your attention.
  * Dragging her by the character or title bar moves the window.
  * Clicking X in the title bar or pressing Alt+F4 asks whether to leave
    her running in the tray or close her completely.

OPTIONAL ONLINE AI CHAT
  AI chat is OFF by default and everything works without it or without
  an internet connection. To let a real model talk through her, open
  Settings -> AI chat, pick a Quick setup provider (DeepSeek, OpenRouter,
  Google Gemini, Groq, or local Ollama), paste your own API key and press
  "Test connection". Messages you send while AI chat is on go to the
  provider you chose; the key is stored locally in
  %APPDATA%\$appName\ai-config.json.

PRIVACY / UNINSTALL
  Your settings, bond level, chat history and (if used) API key live
  locally in %APPDATA%\$appName. The app makes no outbound requests
  unless you turn on AI chat or the opt-in taskbar mischief feature
  (which opens apps / web pages in your browser). "Launch at startup"
  is off by default and only adds a Windows sign-in entry for this exe
  (turn it off again in Settings or the tray menu). To remove
  everything, quit the app (tray -> Quit), turn off startup launch,
  delete this folder and delete %APPDATA%\$appName.

Source: https://github.com/lekosaya/ai-desktop-girls
"@
Set-Content -Path (Join-Path $target 'README.txt') -Value $distReadme -Encoding UTF8

# --------------------------------------------------------------------------
# 4. Stamp the exe with our icon and version info
# --------------------------------------------------------------------------
if ($rcedit -and (Test-Path $targetExe)) {
    Write-Step 'Stamping exe icon and version info'
    $rcArgs = @(
        "`"$targetExe`"",
        '--set-icon', "`"$(Join-Path $root 'assets\icon.ico')`"",
        '--set-version-string', '"ProductName"', "`"$appName`"",
        '--set-version-string', '"FileDescription"', "`"$appName - chibi desktop companion`"",
        '--set-version-string', '"CompanyName"', "`"$appName`"",
        '--set-version-string', '"LegalCopyright"', '"MIT License"',
        '--set-file-version', "`"$appVersion`"",
        '--set-product-version', "`"$appVersion`""
    )
    $p = Start-Process -FilePath $rcedit -ArgumentList ($rcArgs -join ' ') -PassThru -WindowStyle Hidden
    $null = $p.Handle
    $p.WaitForExit()
    $p.Refresh()
    if ($p.ExitCode -ne 0) { Write-Ok "rcedit exited with $($p.ExitCode) (icon may not be embedded)" }
}

# --------------------------------------------------------------------------
# 5. Smoke test the packaged app for real
# --------------------------------------------------------------------------
$smokeOk = $false
if (-not $SkipSmoke) {
    Write-Step 'Running packaged app self-test (a window opens for ~2 minutes)'
    $smokeOut = Join-Path $cache ("smoke-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    if (Test-Path $smokeOut) { Remove-Item -Recurse -Force $smokeOut }
    New-Item -ItemType Directory -Force -Path $smokeOut | Out-Null
    $env:MOE_SMOKE_OUT = $smokeOut
    $res = Invoke-Electron $targetExe @('--smoke') $smokeOut
    if (Test-Path Env:MOE_SMOKE_OUT) { Remove-Item Env:MOE_SMOKE_OUT -ErrorAction SilentlyContinue }
    $resultFile = Join-Path $smokeOut 'result.json'
    if (-not (Test-Path $resultFile)) {
        $errText = (Get-Content $res.StdErr -ErrorAction SilentlyContinue | Select-Object -Last 10) -join "`n"
        throw "Self-test produced no result (exit $($res.ExitCode)). $errText"
    }
    $steps = Get-Content $resultFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $errors = @($steps | Where-Object { $_.PSObject.Properties.Name -contains 'error' })
    $byName = @{}
    foreach ($s in $steps) { if ($s.PSObject.Properties.Name -contains 'step') { $byName[$s.step] = $s } }

    $checks = [ordered]@{
        'bridge available'   = ($byName['boot'].info.hasMoe -eq $true) -and ($byName['boot'].info.bridge -eq $true)
        'renderer isolated'  = ($byName['boot'].info.bridgeNode -eq $false)
        'window visible'     = ($byName['boot'].visible -eq $true)
        'tray icon ready'    = ($byName['boot'].tray -eq $true)
        'always on top'      = ($byName['boot'].alwaysOnTop -eq $true)
        'whale tail sways'   = ($byName['boot'].info.tail -eq $true) -and (@('tail-sway', 'tail-wag', 'tail-sleep') -contains $byName['boot'].info.tailAnim)
        'pat reaction'       = ($byName['pat'].info.state -eq 'loved') -and ($byName['pat'].info.particles -gt 0) -and ($byName['pat'].info.tailAnim -eq 'tail-wag')
        'plankton feeding'   = ($byName['plankton'].info.btnCount -eq 7) -and ($byName['plankton'].info.btnLabel -match 'Plankton') -and ($byName['plankton'].info.layoutOk -eq $true) -and ($byName['plankton'].info.fedUp -eq $true) -and ($byName['plankton'].info.bondUp -eq $true) -and ($byName['plankton'].info.msgsUp -eq $true) -and ($byName['plankton'].info.lineOk -eq $true) -and ($byName['plankton'].info.speechMatches -eq $true) -and ($byName['plankton'].info.particles -eq $true) -and ($byName['plankton'].info.storedFed -eq $byName['plankton'].info.afterClick.fed) -and ($byName['plankton'].info.chatFed -eq $true) -and ($byName['plankton'].info.chatLineOk -eq $true)
        'chat + name memory' = ($byName['chat'].info.name -eq 'Tester')
        'personality menu'   = ($byName['personality'].info.modalOpen -eq $true) -and (@($byName['personality'].info.opts).Count -eq 6) -and (@($byName['personality'].info.opts) -contains 'deredere') -and (@($byName['personality'].info.opts) -contains 'tsundere') -and (@($byName['personality'].info.opts) -contains 'kuudere') -and (@($byName['personality'].info.opts) -contains 'dandere') -and (@($byName['personality'].info.opts) -contains 'himedere') -and (@($byName['personality'].info.opts) -contains 'yandere') -and ($byName['personality'].info.defaultActive -eq 'deredere') -and ($byName['personality'].info.gridOk -eq $true) -and (@($byName['personality'].info.exposed).Count -eq 6) -and ($byName['personality'].info.packCheck.tsundere -eq $true) -and ($byName['personality'].info.packCheck.kuudere -eq $true) -and ($byName['personality'].info.packCheck.dandere -eq $true) -and ($byName['personality'].info.packCheck.himedere -eq $true) -and ($byName['personality'].info.packCheck.yandere -eq $true) -and ($byName['personality'].info.clicked -eq $true) -and ($byName['personality'].info.activeTs -eq 'tsundere') -and ($byName['personality'].info.storedTs -eq 'tsundere') -and ($byName['personality'].info.pressed -eq 'true') -and ($byName['personality'].info.switchOk -eq $true) -and ($byName['personality'].info.tsReplyOk -eq $true) -and ($byName['personality'].info.tsFaceState -eq 'idle') -and ($byName['personality'].info.faces.tsundere.eyes -eq 'tsun') -and ($byName['personality'].info.faces.tsundere.mouth -eq 'pout') -and ($byName['personality'].info.faces.tsundere.blush -eq 'soft') -and ($byName['personality'].info.faces.tsundere.brows -eq 'angry') -and ($byName['personality'].info.faces.kuudere.eyes -eq 'cool') -and ($byName['personality'].info.faces.kuudere.mouth -eq 'neutral') -and ($byName['personality'].info.faces.kuudere.blush -eq 'none') -and ($byName['personality'].info.faces.kuudere.brows -eq 'calm') -and ($byName['personality'].info.faces.dandere.eyes -eq 'normal') -and ($byName['personality'].info.faces.dandere.mouth -eq 'wavy') -and ($byName['personality'].info.faces.dandere.blush -eq 'max') -and ($byName['personality'].info.faces.dandere.brows -eq 'worried') -and ($byName['personality'].info.faces.himedere.eyes -eq 'cool') -and ($byName['personality'].info.faces.himedere.mouth -eq 'smug') -and ($byName['personality'].info.faces.himedere.blush -eq 'soft') -and ($byName['personality'].info.faces.himedere.brows -eq 'arched') -and ($byName['personality'].info.faces.yandere.eyes -eq 'yandere') -and ($byName['personality'].info.faces.yandere.mouth -eq 'grin') -and ($byName['personality'].info.faces.yandere.blush -eq 'max') -and ($byName['personality'].info.faces.yandere.brows -eq 'soft') -and ($byName['personality'].info.dereFace.eyes -eq 'normal') -and ($byName['personality'].info.dereFace.mouth -eq 'open') -and ($byName['personality'].info.dereFace.blush -eq 'soft') -and ($byName['personality'].info.dereFace.brows -eq 'none') -and ($byName['personality'].info.kuFace.eyes -eq 'cool') -and ($byName['personality'].info.tsPromptTsundere -eq $true) -and ($byName['personality'].info.kuState -eq 'kuudere') -and ($byName['personality'].info.kuPatOk -eq $true) -and ($byName['personality'].info.kuPatFace.state -eq 'loved') -and ($byName['personality'].info.kuPatFace.data.eyes -eq 'cool') -and ($byName['personality'].info.kuPatFace.data.mouth -eq 'smile') -and ($byName['personality'].info.kuPatFace.data.blush -eq 'soft') -and ($byName['personality'].info.kuPatFace.data.brows -eq 'calm') -and ($byName['personality'].info.tsBoopFace.state -eq 'annoyed') -and ($byName['personality'].info.tsBoopFace.data.eyes -eq 'tsun') -and ($byName['personality'].info.tsBoopFace.data.mouth -eq 'pout') -and ($byName['personality'].info.tsBoopFace.data.blush -eq 'soft') -and ($byName['personality'].info.tsBoopFace.data.brows -eq 'angry') -and ($byName['personality'].info.tsPatFace.state -eq 'loved') -and ($byName['personality'].info.tsPatFace.data.eyes -eq 'tsun') -and ($byName['personality'].info.tsPatFace.data.mouth -eq 'pout') -and ($byName['personality'].info.tsPatFace.data.blush -eq 'max') -and ($byName['personality'].info.tsPatFace.data.brows -eq 'angry') -and ($byName['personality'].info.dandereBoopFace.state -eq 'happy') -and ($byName['personality'].info.dandereBoopFace.data.eyes -eq 'normal') -and ($byName['personality'].info.dandereBoopFace.data.mouth -eq 'wavy') -and ($byName['personality'].info.dandereBoopFace.data.blush -eq 'max') -and ($byName['personality'].info.dandereBoopFace.data.brows -eq 'worried') -and ($byName['personality'].info.himedereBoopFace.state -eq 'annoyed') -and ($byName['personality'].info.himedereBoopFace.data.eyes -eq 'cool') -and ($byName['personality'].info.himedereBoopFace.data.mouth -eq 'pout') -and ($byName['personality'].info.himedereBoopFace.data.blush -eq 'soft') -and ($byName['personality'].info.himedereBoopFace.data.brows -eq 'arched') -and ($byName['personality'].info.yandereBoopFace.state -eq 'happy') -and ($byName['personality'].info.yandereBoopFace.data.eyes -eq 'yandere') -and ($byName['personality'].info.yandereBoopFace.data.mouth -eq 'grin') -and ($byName['personality'].info.yandereBoopFace.data.blush -eq 'max') -and ($byName['personality'].info.yandereBoopFace.data.brows -eq 'soft') -and ($byName['personality'].info.kuPromptKuudere -eq $true) -and ($byName['personality'].info.backId -eq 'deredere') -and ($byName['personality'].info.backPromptDeredere -eq $true) -and ($byName['personality'].info.storedBack -eq 'deredere')
        'companion switch'   = ($byName['character'].info.modalOpen -eq $true) -and (@($byName['character'].info.opts).Count -eq 3) -and (@($byName['character'].info.opts) -contains 'moe') -and (@($byName['character'].info.opts) -contains 'claude') -and (@($byName['character'].info.opts) -contains 'gemini') -and ($byName['character'].info.defaultActive -eq 'moe') -and ($byName['character'].info.gridOk -eq $true) -and (@($byName['character'].info.exposed).Count -eq 3) -and ($byName['character'].info.claude.id -eq 'claude') -and ($byName['character'].info.claude.stored -eq 'claude') -and ($byName['character'].info.claude.dataChar -eq 'claude') -and ($byName['character'].info.claude.active -eq 'claude') -and ($byName['character'].info.claude.button -eq 'true') -and ($byName['character'].info.claude.brand -eq 'Claude') -and ($byName['character'].info.claude.title -eq 'Claude') -and ($byName['character'].info.claude.hairBackShown -eq $true) -and ($byName['character'].info.claude.hairFrontShown -eq $true) -and ($byName['character'].info.claude.bodyShown -eq $true) -and ($byName['character'].info.claude.moeHidden -eq $true) -and ($byName['character'].info.claude.outfitHidden -eq $true) -and ($byName['character'].info.claude.faceStroke -match '74, 44, 36') -and ($byName['character'].info.claude.irisFill -match 'claudeIrisGrad') -and ($byName['character'].info.claude.chatPlaceholder -match 'Claude') -and ($byName['character'].info.claude.pixelPlaceholder -match 'Claude') -and ($byName['character'].info.claude.pixelTitle -match 'Claude') -and ($byName['character'].info.claude.chipHi -match 'Claude') -and ($byName['character'].info.claude.lineOk -eq $true) -and ($byName['character'].info.claude.promptOk -eq $true) -and ($byName['character'].info.claude.patLineOk -eq $true) -and ($byName['character'].info.claude.tsPrompt -eq $true) -and ($byName['character'].info.claude.promptHeadpat -eq $true) -and ($byName['character'].info.claude.promptNoPlankton -eq $true) -and ($byName['character'].info.claude.planktonBtnHidden -eq $true) -and (@($byName['character'].info.claude.actionLabels).Count -eq 6) -and ($byName['character'].info.back.planktonBtnShown -eq $true) -and ($byName['character'].info.back.headpatCleared -eq $true) -and ($byName['character'].info.back.id -eq 'moe') -and ($byName['character'].info.back.stored -eq 'moe') -and ($byName['character'].info.back.dataChar -eq 'moe') -and ($byName['character'].info.back.brand -eq 'DeepSeek Moe') -and ($byName['character'].info.back.moeShown -eq $true) -and ($byName['character'].info.back.claudeHidden -eq $true) -and ($byName['character'].info.back.geminiHidden -eq $true) -and ($byName['character'].info.back.outfitShown -eq $true) -and ($byName['character'].info.back.lastLineOk -eq $true)
        'claude headpat (chat)' = ($byName['character'].info.claude.headClick.active -eq $true) -and ($byName['character'].info.claude.headClick.flag -eq $true) -and ($byName['character'].info.claude.headClick.leanTowardCursor -eq $true) -and ($byName['character'].info.claude.headClick.translationBounded -eq $true) -and ($byName['character'].info.claude.headClick.lineOk -eq $true) -and ($byName['character'].info.claude.headClick.bondUp -eq $true) -and ($byName['character'].info.claude.headClick.fedSame -eq $true) -and ($byName['character'].info.claude.headClick.planktonHidden -eq $true) -and ($byName['character'].info.claude.headClick.backStaysWithHead -eq $true) -and ($byName['character'].info.claude.noPlankton.lineOk -eq $true) -and ($byName['character'].info.claude.noPlankton.fedSame -eq $true) -and ($byName['character'].info.claude.noPlankton.bondUp -eq $true) -and ($byName['character'].info.claude.chatHeadpat.active -eq $true) -and ($byName['character'].info.claude.chatHeadpat.lineOk -eq $true) -and ($byName['character'].info.claude.chatHeadpat.bondUp -eq $true) -and ($byName['character'].info.claude.headTrack.same -eq $true) -and ($byName['character'].info.claude.headTrack.turned -eq $true) -and ($byName['character'].info.claude.headTrack.swayOnInner -eq $true) -and ($byName['character'].info.claude.headTrack.outerAnim -eq 'none')
        'gemini companion'   = ($byName['character'].info.gemini.id -eq 'gemini') -and ($byName['character'].info.gemini.stored -eq 'gemini') -and ($byName['character'].info.gemini.dataChar -eq 'gemini') -and ($byName['character'].info.gemini.active -eq 'gemini') -and ($byName['character'].info.gemini.button -eq 'true') -and ($byName['character'].info.gemini.brand -eq 'Gemini') -and ($byName['character'].info.gemini.title -eq 'Gemini') -and ($byName['character'].info.gemini.hairBackShown -eq $true) -and ($byName['character'].info.gemini.hairFrontShown -eq $true) -and ($byName['character'].info.gemini.bodyShown -eq $true) -and ($byName['character'].info.gemini.glassesShown -eq $true) -and ($byName['character'].info.gemini.starClipShown -eq $true) -and ($byName['character'].info.gemini.moeHidden -eq $true) -and ($byName['character'].info.gemini.claudeHidden -eq $true) -and ($byName['character'].info.gemini.outfitHidden -eq $true) -and ($byName['character'].info.gemini.outfitNote -match 'Gemini') -and ($byName['character'].info.gemini.faceStroke -match '43, 50, 72') -and ($byName['character'].info.gemini.irisFill -match 'geminiIrisGrad') -and ($byName['character'].info.gemini.chatPlaceholder -match 'Gemini') -and ($byName['character'].info.gemini.pixelPlaceholder -match 'Gemini') -and ($byName['character'].info.gemini.pixelTitle -match 'Gemini') -and ($byName['character'].info.gemini.chipHi -match 'Gemini') -and ($byName['character'].info.gemini.lineOk -eq $true) -and ($byName['character'].info.gemini.promptOk -eq $true) -and ($byName['character'].info.gemini.promptHeadpat -eq $true) -and ($byName['character'].info.gemini.promptNoPlankton -eq $true) -and ($byName['character'].info.gemini.planktonBtnHidden -eq $true) -and (@($byName['character'].info.gemini.actionLabels).Count -eq 6) -and ($byName['character'].info.gemini.patLineOk -eq $true) -and ($byName['character'].info.gemini.tsPrompt -eq $true) -and ($byName['character'].info.gemini.headTrack.same -eq $true) -and ($byName['character'].info.gemini.headTrack.turned -eq $true) -and ($byName['character'].info.gemini.headTrack.swayOnInner -eq $true) -and ($byName['character'].info.gemini.headTrack.outerAnim -eq 'none') -and ($byName['character'].info.gemini.headClick.active -eq $true) -and ($byName['character'].info.gemini.headClick.flag -eq $true) -and ($byName['character'].info.gemini.headClick.leanTowardCursor -eq $true) -and ($byName['character'].info.gemini.headClick.translationBounded -eq $true) -and ($byName['character'].info.gemini.headClick.lineOk -eq $true) -and ($byName['character'].info.gemini.headClick.bondUp -eq $true) -and ($byName['character'].info.gemini.headClick.fedSame -eq $true) -and ($byName['character'].info.gemini.headClick.planktonHidden -eq $true) -and ($byName['character'].info.gemini.headClick.backStaysWithHead -eq $true) -and ($byName['character'].info.gemini.noPlankton.lineOk -eq $true) -and ($byName['character'].info.gemini.noPlankton.fedSame -eq $true) -and ($byName['character'].info.gemini.noPlankton.bondUp -eq $true) -and ($byName['character'].info.gemini.chatHeadpat.active -eq $true) -and ($byName['character'].info.gemini.chatHeadpat.lineOk -eq $true) -and ($byName['character'].info.gemini.chatHeadpat.bondUp -eq $true)
        'gemini pixel mode'  = ($byName['pixel'].menu.gemini.character -eq 'gemini') -and ($byName['pixel'].menu.gemini.stateChar -eq 'gemini') -and ($byName['pixel'].menu.gemini.outfit -eq 'gemini') -and ($byName['pixel'].menu.gemini.stored -eq 'gemini') -and ($byName['pixel'].menu.gemini.brand -eq 'Gemini') -and ($byName['pixel'].menu.gemini.bubble -eq $true) -and ($byName['pixel'].menu.gemini.lineOk -eq $true) -and ($byName['pixel'].menu.gemini.silver -gt 80) -and ($byName['pixel'].menu.gemini.blue -gt 40) -and ($byName['pixel'].menu.gemini.dark -gt 10) -and ($byName['pixel'].menu.gemini.canvas -eq '38x48') -and ($byName['pixel'].menu.gemini.read -eq $false) -and ($byName['pixel'].menu.gemini.pool -eq $false) -and ($byName['pixel'].menu.gemini.prop -eq '') -and ($byName['pixel'].menu.geminiMenu.hasCompanion -eq $true) -and ($byName['pixel'].menu.geminiMenu.hasHeadpat -eq $true) -and ($byName['pixel'].menu.geminiMenu.hasFeed -eq $false) -and ($byName['pixel'].menu.geminiMenu.hasOutfit -eq $false) -and ($byName['pixel'].menu.geminiMenu.hasRead -eq $false) -and ($byName['pixel'].menu.geminiMenu.hasBookshelf -eq $false) -and ($byName['pixel'].menu.geminiMenu.hasPool -eq $false) -and ($byName['pixel'].menu.geminiMenu.characterCount -eq 3) -and ($byName['pixel'].menu.geminiMenu.characterChecked -match 'Gemini') -and ($byName['pixel'].menu.geminiMenu.personaCount -eq 6) -and ($byName['pixel'].menu.geminiHead.active -eq $true) -and ($byName['pixel'].menu.geminiHead.character -eq 'gemini') -and ($byName['pixel'].menu.geminiHead.bondUp -eq $true) -and ($byName['pixel'].menu.geminiHead.nom -eq $false) -and ($byName['pixel'].menu.geminiHead.lineOk -eq $true)
        'gemini pixel telescope' = ($byName['pixel'].menu.geminiMenu.hasTelescope -eq $true) -and ($byName['pixel'].menu.geminiTelescope.hasSpawnItem -eq $true) -and ($byName['pixel'].menu.geminiTelescope.state.telescope -eq $true) -and ($byName['pixel'].menu.geminiTelescope.state.storedTelescope -eq $true) -and ($byName['pixel'].menu.geminiTelescope.state.prop -eq 'telescope') -and ($byName['pixel'].menu.geminiTelescope.state.look -eq $true) -and ($byName['pixel'].menu.geminiTelescope.state.lookT -gt 100) -and ($byName['pixel'].menu.geminiTelescope.state.atTelescope -eq $true) -and ($byName['pixel'].menu.geminiTelescope.state.telescopeDraw -eq $true) -and ($byName['pixel'].menu.geminiTelescope.state.lineOk -eq $true) -and ($byName['pixel'].menu.geminiTelescope.state.silver -gt 180) -and ($byName['pixel'].menu.geminiTelescope.state.blue -gt 60) -and ($byName['pixel'].menu.geminiTelescope.state.gold -gt 25) -and ($byName['pixel'].menu.geminiTelescope.state.walking -eq $false) -and ($byName['pixel'].menu.geminiTelescope.state.held -eq $false) -and ($byName['pixel'].menu.geminiTelescope.state.character -eq 'gemini') -and ($byName['pixel'].menu.geminiTelescope.state.pixel -eq $true) -and ($byName['pixel'].menu.geminiTelescope.window.exists -eq $true) -and ($byName['pixel'].menu.geminiTelescope.window.visible -eq $true) -and ($byName['pixel'].menu.geminiTelescope.window.owner -eq 'gemini') -and ($byName['pixel'].menu.geminiTelescope.window.telescopeX -eq $byName['pixel'].menu.geminiTelescope.window.petX) -and ($byName['pixel'].menu.geminiTelescope.window.propPixels -gt 40) -and ($byName['pixel'].menu.geminiTelescope.fixed -eq $true) -and ($byName['pixel'].menu.geminiTelescope.away.atTelescope -eq $false) -and ($byName['pixel'].menu.geminiTelescope.away.look -eq $false) -and ($byName['pixel'].menu.geminiTelescope.away.telescope -eq $true) -and ($byName['pixel'].menu.geminiTelescope.away.prop -eq 'telescope') -and ($byName['pixel'].menu.geminiTelescope.away.gold -lt 20) -and ($byName['pixel'].menu.geminiTelescope.away.character -eq 'gemini') -and ($byName['pixel'].menu.geminiTelescope.putLabel -match 'Put telescope away') -and ($byName['pixel'].menu.geminiTelescope.lookLabel -match 'Look at the stars') -and ($byName['pixel'].menu.geminiTelescope.off.telescope -eq $false) -and ($byName['pixel'].menu.geminiTelescope.off.stored -eq $false) -and ($byName['pixel'].menu.geminiTelescope.off.prop -eq '') -and ($byName['pixel'].menu.geminiTelescope.off.look -eq $false) -and ($byName['pixel'].menu.geminiTelescope.off.atTelescope -eq $false) -and ($byName['pixel'].menu.geminiTelescope.off.character -eq 'gemini') -and ($byName['pixel'].menu.geminiTelescope.off.windowGone -eq $true)
        'outfit menu'        = ($byName['outfits'].info.modalOpen -eq $true) -and (@($byName['outfits'].info.opts).Count -eq 4) -and (@($byName['outfits'].info.opts) -contains 'maid') -and (@($byName['outfits'].info.opts) -contains 'winter') -and (@($byName['outfits'].info.opts) -contains 'summer') -and (@($byName['outfits'].info.opts) -contains 'magic') -and ($byName['outfits'].info.defaultActive -eq 'maid') -and ($byName['outfits'].info.gridOk -eq $true) -and (@($byName['outfits'].info.exposed).Count -eq 4) -and ($byName['outfits'].info.winter.id -eq 'winter') -and ($byName['outfits'].info.winter.stored -eq 'winter') -and ($byName['outfits'].info.winter.dataOutfit -eq 'winter') -and ($byName['outfits'].info.winter.active -eq 'winter') -and ($byName['outfits'].info.winter.maidHidden -eq $true) -and ($byName['outfits'].info.winter.hatShown.maid -eq $false) -and ($byName['outfits'].info.winter.hatShown.winter -eq $true) -and ($byName['outfits'].info.winter.hatShown.summer -eq $false) -and ($byName['outfits'].info.winter.hatShown.magic -eq $false) -and ($byName['outfits'].info.winter.bodyShown.winter -eq $true) -and ($byName['outfits'].info.winter.bodyShown.summer -eq $false) -and ($byName['outfits'].info.winter.ahogeShown -eq $false) -and ($byName['outfits'].info.winter.lineOk -eq $true) -and ($byName['outfits'].info.winter.promptHasOutfit -eq $true) -and ($byName['outfits'].info.summer.id -eq 'summer') -and ($byName['outfits'].info.summer.stored -eq 'summer') -and ($byName['outfits'].info.summer.dataOutfit -eq 'summer') -and ($byName['outfits'].info.summer.active -eq 'summer') -and ($byName['outfits'].info.summer.maidHidden -eq $true) -and ($byName['outfits'].info.summer.hatShown.summer -eq $true) -and ($byName['outfits'].info.summer.hatShown.maid -eq $false) -and ($byName['outfits'].info.summer.bodyShown.summer -eq $true) -and ($byName['outfits'].info.summer.bodyShown.winter -eq $false) -and ($byName['outfits'].info.summer.ahogeShown -eq $false) -and ($byName['outfits'].info.summer.lineOk -eq $true) -and ($byName['outfits'].info.summer.promptHasOutfit -eq $true) -and ($byName['outfits'].info.magic.id -eq 'magic') -and ($byName['outfits'].info.magic.stored -eq 'magic') -and ($byName['outfits'].info.magic.dataOutfit -eq 'magic') -and ($byName['outfits'].info.magic.active -eq 'magic') -and ($byName['outfits'].info.magic.maidHidden -eq $true) -and ($byName['outfits'].info.magic.hatShown.magic -eq $true) -and ($byName['outfits'].info.magic.hatShown.maid -eq $false) -and ($byName['outfits'].info.magic.bodyShown.magic -eq $true) -and ($byName['outfits'].info.magic.bodyShown.summer -eq $false) -and ($byName['outfits'].info.magic.ahogeShown -eq $true) -and ($byName['outfits'].info.magic.lineOk -eq $true) -and ($byName['outfits'].info.magic.promptHasOutfit -eq $true) -and ($byName['outfits'].info.restore.id -eq 'maid') -and ($byName['outfits'].info.restore.stored -eq 'maid') -and ($byName['outfits'].info.restore.dataOutfit -eq 'maid') -and ($byName['outfits'].info.restore.hatShown.maid -eq $true) -and ($byName['outfits'].info.restore.hatShown.winter -eq $false) -and ($byName['outfits'].info.restore.ahogeShown -eq $true) -and ($byName['outfits'].info.restore.restoredHeadband -eq $true) -and ($byName['outfits'].info.restore.restoredHatsHidden -eq $true) -and ($byName['outfits'].info.restore.restoredBody -eq $true) -and ($byName['outfits'].info.restore.lineOk -eq $true) -and ($byName['outfits'].info.restore.promptHasOutfit -eq $true)
        'DeepSeek AI (mock)' = ($byName['ai-chat'].info.last.who -eq 'moe') -and ($byName['ai-chat'].info.last.text -match 'mock DeepSeek') -and ($byName['ai-chat'].info.aiActive -eq $true) -and ($byName['ai-chat'].info.pillShown -eq $true) -and ($byName['ai-chat'].testStatus.kind -match '\bok\b') -and ($byName['ai-chat'].testStatus.text -match 'Connected') -and ($byName['ai-chat'].testStatus.keyValue -eq '') -and ($byName['ai-chat'].testStatus.keyPlaceholder -match '^Saved: ') -and ($byName['ai-chat'].btnLayout.test.w -ge 80) -and ($byName['ai-chat'].btnLayout.test.h -ge 28) -and ($byName['ai-chat'].btnLayout.test.clipped -eq $false) -and ($byName['ai-chat'].btnLayout.models.w -ge 70) -and ($byName['ai-chat'].btnLayout.models.h -ge 28) -and ($byName['ai-chat'].btnLayout.models.clipped -eq $false) -and ($byName['ai-chat'].btnLayout.overlap -eq $false) -and ($byName['ai-chat'].btnLayout.gap -ge 4) -and ($byName['ai-chat'].cmdInfo.sleeping -eq $true) -and ($byName['ai-chat'].mockHits -ge 2) -and ($byName['ai-chat'].customModel.kept -eq 'acme/custom-model:free') -and ($byName['ai-chat'].customModel.rejected -eq 'acme/custom-model:free') -and ($byName['ai-chat'].customModel.baseUrl -eq 'http://127.0.0.1:11434/v1') -and ($byName['ai-chat'].customModel.needsKey -eq $false) -and ($byName['ai-chat'].modelsProbe.ok -eq $true) -and (@($byName['ai-chat'].modelsProbe.models) -contains 'mock-model-b') -and ($byName['ai-chat'].modelsProbe.pick -eq 'gemini-3.5-flash-lite') -and ($byName['ai-chat'].modelsProbe.gone -eq $true) -and ($byName['ai-chat'].modelsProbe.fine -eq $false) -and ($byName['ai-chat'].presets.geminiModel -eq 'gemini-3.5-flash-lite') -and ($byName['ai-off'].info.aiActive -eq $false) -and ($byName['ai-off'].info.pillShown -eq $false)
        'focus timer'        = ($byName['focus-start'].info.active -eq $true) -and ($byName['focus-complete'].info.active -eq $false)
        'compact 400x540'    = ($byName['compact'].info.compact -eq $true) -and ($byName['compact'].bounds.width -eq 400) -and ($byName['compact'].bounds.height -eq 540)
        'pixel pet mode'     = ($byName['pixel'].info.pixel -eq $true) -and ($byName['pixel'].info.viewport[0] -eq 144) -and ($byName['pixel'].info.viewport[1] -eq 236) -and ($byName['pixel'].info.appHidden -eq $true) -and ($byName['pixel'].info.canvas -eq '38x48') -and ($byName['pixel'].info.crisp -match 'pixelated') -and ($byName['pixel'].info.scale -ge 3) -and ($byName['pixel'].info.scale -le 8) -and ($byName['pixel'].info.cssW -gt 100) -and ($byName['pixel'].info.cssW -lt 145) -and ([math]::Abs($byName['pixel'].info.cssW * $byName['pixel'].info.dpr / 38 - $byName['pixel'].info.scale) -lt 0.05) -and ([math]::Abs($byName['pixel'].info.cssH * $byName['pixel'].info.dpr / 48 - $byName['pixel'].info.scale) -lt 0.05) -and ($byName['pixel'].info.lines -ge 10) -and ($byName['pixel'].onGround -eq $true) -and ($byName['pixel'].moving.walking -eq $true) -and ($byName['pixel'].moving.dir -eq 1) -and ($byName['pixel'].moving.flip -eq $true) -and ($byName['pixel'].say.shown -eq $true) -and ($byName['pixel'].say.bubble -eq $true) -and ($byName['pixel'].say.text -match 'pixel test line') -and ($byName['pixel'].say.paused -eq $true) -and ($byName['pixel'].walked -ge 25) -and ($byName['pixel'].drag.held -eq $true) -and ($byName['pixel'].drag.dragging -eq $true) -and ($byName['pixel'].drag.dropped -eq $true) -and ($byName['pixel'].drag.after.held -eq $false) -and ($byName['pixel'].drag.after.falling -eq $false) -and ($byName['pixel'].drag.landedOnGround -eq $true) -and ($byName['pixel'].drag.fall.fallingMidway -eq $true) -and ($byName['pixel'].drag.fall.landedOnGround -eq $true) -and ($byName['pixel'].drag.fall.sizeStable -eq $true) -and ($byName['pixel'].drag.fall.visibleOnScreen -eq $true) -and ($byName['pixel'].drag.fall.startedOnGround -eq $true) -and ($byName['pixel'].drag.ahogeGrab -eq $false) -and ($byName['pixel'].drag.pickupBubble -eq $true) -and ($byName['pixel'].drag.pickupLine -eq $true) -and ($byName['pixel'].drag.lookDown -eq $true) -and ($byName['pixel'].drag.hangWhileCarried -eq $false) -and ($byName['pixel'].drag.lookReset -eq $true) -and ($byName['pixel'].ahoge.ahogeGrab -eq $true) -and ($byName['pixel'].ahoge.held -eq $true) -and ($byName['pixel'].ahoge.ahogeLine -eq $true) -and ($byName['pixel'].ahoge.whileDragging.bubble -eq $true) -and ($byName['pixel'].ahoge.stayingHung -eq $true) -and ($byName['pixel'].ahoge.gazeVaried -eq $true) -and ($byName['pixel'].ahoge.droppedFalling -eq $true) -and ($byName['pixel'].ahoge.landedOnGround -eq $true) -and ($byName['pixel'].ahoge.afterReset -eq $true) -and ($byName['pixel'].tail.tailGrab -eq $true) -and ($byName['pixel'].tail.ahogeGrab -eq $false) -and ($byName['pixel'].tail.held -eq $true) -and ($byName['pixel'].tail.tailLine -eq $true) -and ($byName['pixel'].tail.bubble -eq $true) -and ($byName['pixel'].tail.pose.tailHang -eq $true) -and ($byName['pixel'].tail.pose.hang -eq $false) -and ($byName['pixel'].tail.pose.lookDown -eq $true) -and ($byName['pixel'].tail.shiftedDown -eq $true) -and ($byName['pixel'].tail.shiftedAside -eq $true) -and ($byName['pixel'].tail.canvasTall -eq $true) -and ($byName['pixel'].tail.canvasRestored -eq $true) -and ($byName['pixel'].tail.swaySideToSide -eq $true) -and ($byName['pixel'].tail.stayingTailHung -eq $true) -and ($byName['pixel'].tail.gazeVaried -eq $true) -and ($byName['pixel'].tail.droppedFalling -eq $true) -and ($byName['pixel'].tail.landedOnGround -eq $true) -and ($byName['pixel'].tail.afterReset -eq $true) -and ($byName['pixel'].nap.sleeping -eq $true) -and ($byName['pixel'].nap.walking -eq $false) -and ($byName['pixel'].nap.stayedPut -eq $true) -and ($byName['pixel'].nap.onGround -eq $true) -and ($byName['pixel'].nap.sizeStable -eq $true) -and ($byName['pixel'].nap.shown -eq $true) -and ($byName['pixel'].nap.bubble.Length -gt 0) -and ($byName['pixel'].nap.afterClick.sleeping -eq $false) -and ($byName['pixel'].nap.afterClick.wakeLine -eq $true) -and ($byName['pixel'].chat.open -eq $true) -and ($byName['pixel'].chat.visible -eq $true) -and ($byName['pixel'].chat.pixelStillOn -eq $true) -and ($byName['pixel'].chat.appHidden -eq $true) -and ($byName['pixel'].chat.boundsBigger -eq $true) -and ($byName['pixel'].chat.boundsAbove -eq $true) -and ($byName['pixel'].chat.inputFocused -eq $true) -and ($byName['pixel'].chat.reply.user -eq $true) -and ($byName['pixel'].chat.reply.moe -eq $true) -and ($byName['pixel'].chat.reply.lastWho -eq 'moe') -and ($byName['pixel'].chat.reply.stillPixel -eq $true) -and ($byName['pixel'].chat.reply.chatOpen -eq $true) -and ($byName['pixel'].chatClosed.chatOpen -eq $false) -and ($byName['pixel'].chatClosed.boxHidden -eq $true) -and ($byName['pixel'].chatClosed.pixel -eq $true) -and ($byName['pixel'].chatClosed.tinyAgain -eq $true) -and ($byName['pixel'].exit.bounds.width -eq 1140) -and ($byName['pixel'].exit.info.pixel -eq $false) -and ($byName['pixel'].exit.info.panelVisible -eq $true)
        'pixel outfits'      = ($byName['pixel'].outfits.maid -eq 'maid') -and ($byName['pixel'].outfits.winter -eq 'winter') -and ($byName['pixel'].outfits.summer -eq 'summer') -and ($byName['pixel'].outfits.magic -eq 'magic') -and ($byName['pixel'].outfits.charOutfit -eq 'winter') -and ($byName['pixel'].outfits.distinct -eq 4) -and ($byName['pixel'].outfits.restored -eq 'maid')
        'pixel right-click menu' = ($byName['pixel'].menu.opened -eq $true) -and ($byName['pixel'].menu.pixel -eq $true) -and ($byName['pixel'].menu.hasBoop -eq $true) -and ($byName['pixel'].menu.hasFeed -eq $true) -and ($byName['pixel'].menu.hasChat -eq $true) -and ($byName['pixel'].menu.hasNap -eq $true) -and ($byName['pixel'].menu.hasPanel -eq $true) -and ($byName['pixel'].menu.hasHide -eq $true) -and ($byName['pixel'].menu.hasCompanion -eq $true) -and (@($byName['pixel'].menu.characterNames).Count -eq 3) -and ($byName['pixel'].menu.characterChecked -match 'DeepSeek Moe') -and (@($byName['pixel'].menu.outfitNames).Count -eq 4) -and ($byName['pixel'].menu.outfitChecked -match 'Classic Maid') -and (@($byName['pixel'].menu.personaNames).Count -eq 6) -and ($byName['pixel'].menu.personaChecked -match 'Deredere') -and ($byName['pixel'].menu.feed.nom -eq $true) -and ($byName['pixel'].menu.feed.lineOk -eq $true) -and ($byName['pixel'].menu.feed.pixel -eq $true) -and ($byName['pixel'].menu.outfitPick.id -eq 'magic') -and ($byName['pixel'].menu.outfitPick.stored -eq 'magic') -and ($byName['pixel'].menu.outfitPick.lineOk -eq $true) -and ($byName['pixel'].menu.restored -eq 'maid') -and ($byName['pixel'].menu.claude.character -eq 'claude') -and ($byName['pixel'].menu.claude.stateChar -eq 'claude') -and ($byName['pixel'].menu.claude.outfit -eq 'claude') -and ($byName['pixel'].menu.claude.stored -eq 'claude') -and ($byName['pixel'].menu.claude.brand -eq 'Claude') -and ($byName['pixel'].menu.claude.pixelTitle -match 'Claude') -and ($byName['pixel'].menu.claude.bubble -eq $true) -and ($byName['pixel'].menu.claude.lineOk -eq $true) -and ($byName['pixel'].menu.claude.orange -gt 40) -and ($byName['pixel'].menu.claude.blue -lt ($byName['pixel'].menu.claude.orange / 2)) -and ($byName['pixel'].menu.claude.canvas -eq '38x48') -and ($byName['pixel'].menu.claudeMenu.hasCompanion -eq $true) -and ($byName['pixel'].menu.claudeMenu.hasChatClaude -eq $true) -and ($byName['pixel'].menu.claudeMenu.hasOutfit -eq $false) -and ($byName['pixel'].menu.claudeMenu.characterCount -eq 3) -and ($byName['pixel'].menu.claudeMenu.characterChecked -match 'Claude') -and ($byName['pixel'].menu.claudeMenu.personaCount -eq 6) -and ($byName['pixel'].menu.claudeMenu.hasFeed -eq $false) -and ($byName['pixel'].menu.claudeMenu.hasHeadpat -eq $true) -and ($byName['pixel'].menu.boopReact.reaction.mouth -eq 'pout') -and ($byName['pixel'].menu.boopReact.reaction.blush -eq 'soft') -and ($byName['pixel'].menu.persona.seen.tsundere -eq 'tsundere') -and ($byName['pixel'].menu.persona.seen.kuudere -eq 'kuudere') -and ($byName['pixel'].menu.persona.seen.dandere -eq 'dandere') -and ($byName['pixel'].menu.persona.seen.himedere -eq 'himedere') -and ($byName['pixel'].menu.persona.seen.yandere -eq 'yandere') -and ($byName['pixel'].menu.persona.back -eq 'deredere') -and ($byName['pixel'].menu.claudePersona.personality -eq 'yandere') -and ($byName['pixel'].menu.claudePersona.character -eq 'claude') -and ($byName['pixel'].menu.claudeHead.active -eq $true) -and ($byName['pixel'].menu.claudeHead.character -eq 'claude') -and ($byName['pixel'].menu.claudeHead.fedSame -eq $true) -and ($byName['pixel'].menu.claudeHead.nom -eq $false) -and ($byName['pixel'].menu.claudeHead.bondUp -eq $true) -and ($byName['pixel'].menu.claudeHead.lineOk -eq $true) -and ($byName['pixel'].menu.claudeHead.leanX -gt 0) -and ($byName['pixel'].menu.claudeHead.leanY -lt 0) -and ($byName['pixel'].menu.claudeHead.clickArtX -eq 26) -and ($byName['pixel'].menu.claudeMenuPat.active -eq $true) -and ($byName['pixel'].menu.claudeMenuPat.character -eq 'claude') -and ($byName['pixel'].menu.claudeMenuPat.bondUp -eq $true) -and ($byName['pixel'].menu.claudeMenuPat.nom -eq $false) -and ($byName['pixel'].menu.claudeMenuPat.lineOk -eq $true) -and ($byName['pixel'].menu.backMoe.headPat -eq $false) -and ($byName['pixel'].menu.backMoe.character -eq 'moe') -and ($byName['pixel'].menu.backMoe.stateChar -eq 'moe') -and ($byName['pixel'].menu.backMoe.outfit -eq 'maid') -and ($byName['pixel'].menu.backMoe.stored -eq 'moe') -and ($byName['pixel'].menu.backMoe.brand -eq 'DeepSeek Moe') -and ($byName['pixel'].menu.backMoe.tailHang -eq $false) -and ($byName['pixel'].menu.backMoe.tailClass -eq $false)
        'claude pixel reading' = ($byName['pixel'].menu.read.hasReadItem -eq $true) -and ($byName['pixel'].menu.read.state.reading -eq $true) -and ($byName['pixel'].menu.read.state.walking -eq $false) -and ($byName['pixel'].menu.read.state.character -eq 'claude') -and ($byName['pixel'].menu.read.state.lineOk -eq $true) -and ($byName['pixel'].menu.read.state.readT -gt 100) -and ($byName['pixel'].menu.read.state.bondSame -eq $true) -and ($byName['pixel'].menu.read.state.pixel -eq $true) -and ($byName['pixel'].menu.read.pages.cream -gt 40) -and ($byName['pixel'].menu.read.turning.distinct -ge 3) -and ($byName['pixel'].menu.read.turning.stillReading -eq $true) -and ($byName['pixel'].menu.read.stopLabel -match 'Stop reading') -and ($byName['pixel'].menu.read.afterTouch.reading -eq $false) -and ($byName['pixel'].menu.read.afterTouch.held -eq $false) -and ($byName['pixel'].menu.read.afterTouch.falling -eq $false) -and ($byName['pixel'].menu.read.toggleLabel -match 'Read her book')
        'pixel mischief (annoy for attention)' = ($byName['pixel'].menu.mischief.started -eq $true) -and ($byName['pixel'].menu.mischief.toggleOn -eq $true) -and ($byName['pixel'].menu.mischief.storedOn -eq $true) -and ($byName['pixel'].menu.mischief.menuHas -eq $true) -and ($byName['pixel'].menu.mischief.menuChecked -eq $true) -and ($byName['pixel'].menu.mischief.annoy -eq $true) -and ($byName['pixel'].menu.mischief.annoyT -gt 100) -and ($byName['pixel'].menu.mischief.lineOk -eq $true) -and ($byName['pixel'].menu.mischief.bubble -match 'tap|opened|page|surprise') -and ($byName['pixel'].menu.mischief.simulatedOpen -eq $true) -and ($byName['pixel'].menu.mischief.off.mischief -eq $false) -and ($byName['pixel'].menu.mischief.off.stored -eq $false) -and ($byName['pixel'].menu.mischief.off.blocked -eq $false)
        'claude pixel bookshelf' = ($byName['pixel'].menu.read.bookshelf.hasSpawnItem -eq $true) -and ($byName['pixel'].menu.read.bookshelf.state.shelf -eq $true) -and ($byName['pixel'].menu.read.bookshelf.state.storedShelf -eq $true) -and ($byName['pixel'].menu.read.bookshelf.state.prop -eq 'bookshelf') -and ($byName['pixel'].menu.read.bookshelf.state.pull -eq $true) -and ($byName['pixel'].menu.read.bookshelf.state.pullT -gt 100) -and ($byName['pixel'].menu.read.bookshelf.state.changed -eq $true) -and ($byName['pixel'].menu.read.bookshelf.state.bookKnown -eq $true) -and ($byName['pixel'].menu.read.bookshelf.state.lineOk -eq $true) -and ($byName['pixel'].menu.read.bookshelf.state.wood -gt 40) -and ($byName['pixel'].menu.read.bookshelf.state.books -ge 8) -and ($byName['pixel'].menu.read.bookshelf.state.hegel -ge 3) -and ($byName['pixel'].menu.read.bookshelf.state.reading -eq $false) -and ($byName['pixel'].menu.read.bookshelf.state.held -eq $false) -and ($byName['pixel'].menu.read.bookshelf.state.pixel -eq $true) -and ($byName['pixel'].menu.read.bookshelf.window.exists -eq $true) -and ($byName['pixel'].menu.read.bookshelf.window.visible -eq $true) -and ($byName['pixel'].menu.read.bookshelf.window.owner -eq 'claude') -and ($byName['pixel'].menu.read.bookshelf.window.propPixels -gt 40) -and ($byName['pixel'].menu.read.bookshelf.window.shelfX -eq $byName['pixel'].menu.read.bookshelf.window.petX) -and ($byName['pixel'].menu.read.bookshelf.walk.shelfFixed -eq $true) -and ($byName['pixel'].menu.read.bookshelf.walk.walkedAway -eq $true) -and ($byName['pixel'].menu.read.bookshelf.walk.away.atShelf -eq $false) -and ($byName['pixel'].menu.read.bookshelf.walk.away.wood -lt 5) -and ($byName['pixel'].menu.read.bookshelf.walk.back.walking -eq $true) -and ($byName['pixel'].menu.read.bookshelf.walk.back.walkGoal -eq 'shelf') -and ($byName['pixel'].menu.read.bookshelf.walk.walkedBack -eq $true) -and ($byName['pixel'].menu.read.bookshelf.walk.pulledAgain -eq $true) -and ($byName['pixel'].menu.read.bookshelf.walk.state.pull -eq $true) -and ($byName['pixel'].menu.read.bookshelf.walk.state.pullT -gt 100) -and ($byName['pixel'].menu.read.bookshelf.walk.state.changedAgain -eq $true) -and ($byName['pixel'].menu.read.bookshelf.walk.state.lineOk -eq $true) -and ($byName['pixel'].menu.read.bookshelf.walk.state.atShelf -eq $true) -and ($byName['pixel'].menu.read.bookshelf.putLabel -match 'Put bookshelf away') -and ($byName['pixel'].menu.read.bookshelf.pullLabel -match 'Pull a new book') -and ($byName['pixel'].menu.read.bookshelf.off.shelf -eq $false) -and ($byName['pixel'].menu.read.bookshelf.off.stored -eq $false) -and ($byName['pixel'].menu.read.bookshelf.off.prop -eq '') -and ($byName['pixel'].menu.read.bookshelf.off.pull -eq $false) -and ($byName['pixel'].menu.read.bookshelf.off.reading -eq $false) -and ($byName['pixel'].menu.read.bookshelf.off.character -eq 'claude') -and ($byName['pixel'].menu.read.bookshelf.off.windowGone -eq $true)
        'deepseek pixel pool' = ($byName['pixel'].menu.pool.hasSpawnItem -eq $true) -and ($byName['pixel'].menu.pool.state.pool -eq $true) -and ($byName['pixel'].menu.pool.state.storedPool -eq $true) -and ($byName['pixel'].menu.pool.state.prop -eq 'pool') -and ($byName['pixel'].menu.pool.state.character -eq 'moe') -and ($byName['pixel'].menu.pool.state.swim -eq $true) -and ($byName['pixel'].menu.pool.state.swimT -gt 100) -and ($byName['pixel'].menu.pool.state.lineOk -eq $true) -and ($byName['pixel'].menu.pool.state.water -gt 30) -and ($byName['pixel'].menu.pool.state.pink -gt 8) -and ($byName['pixel'].menu.pool.state.yellow -gt 4) -and ($byName['pixel'].menu.pool.state.pixel -eq $true) -and ($byName['pixel'].menu.pool.state.walking -eq $false) -and ($byName['pixel'].menu.pool.state.held -eq $false) -and ($byName['pixel'].menu.pool.anim.distinct -ge 2) -and ($byName['pixel'].menu.pool.anim.stillSwimming -eq $true) -and ($byName['pixel'].menu.pool.swimLabel -match 'Go for a swim') -and ($byName['pixel'].menu.pool.drainLabel -match 'Drain pool') -and ($byName['pixel'].menu.pool.off.pool -eq $false) -and ($byName['pixel'].menu.pool.off.stored -eq $false) -and ($byName['pixel'].menu.pool.off.prop -eq '') -and ($byName['pixel'].menu.pool.off.swim -eq $false) -and ($byName['pixel'].menu.pool.off.character -eq 'moe')
        'claude + moe pixel duo' = ($byName['pixel'].menu.duo.hasInvite -eq $true) -and ($byName['pixel'].menu.duo.inviteLabel -match 'Invite Claude to pixel mode') -and ($byName['pixel'].menu.duo.buddySpawned -eq $true) -and ($byName['pixel'].menu.duo.autoScheduled -eq $true) -and ($byName['pixel'].menu.duo.buddy.pixel -eq $true) -and ($byName['pixel'].menu.duo.buddy.character -eq 'claude') -and ($byName['pixel'].menu.duo.buddy.active -eq $true) -and ($byName['pixel'].menu.duo.buddy.buddy -eq $true) -and ($byName['pixel'].menu.duo.buddy.isBuddy -eq $true) -and ($byName['pixel'].menu.duo.buddy.outfit -eq 'claude') -and ($byName['pixel'].menu.duo.buddy.orange -gt 100) -and ($byName['pixel'].menu.duo.buddy.blue -lt ($byName['pixel'].menu.duo.buddy.orange / 2)) -and ($byName['pixel'].menu.duo.buddy.viewport[0] -eq 144) -and ($byName['pixel'].menu.duo.buddy.viewport[1] -eq 236) -and ($byName['pixel'].menu.duo.chatLabel -match 'Chat with Claude') -and ($byName['pixel'].menu.duo.sendHomeLabel -match 'Send Claude home') -and ($byName['pixel'].menu.duo.hasChatItem -eq $true) -and ($byName['pixel'].menu.duo.started -eq $true) -and (@($byName['pixel'].menu.duo.seen).Count -eq 4) -and ($byName['pixel'].menu.duo.hiddenListener -eq $true) -and ($byName['pixel'].menu.duo.last.turns -eq 4) -and ($byName['pixel'].menu.duo.last.aborted -eq $false) -and ($byName['pixel'].menu.duo.last.manual -eq $true) -and ($byName['pixel'].menu.duo.allSpoke -eq $true) -and ($byName['pixel'].menu.duo.afterMoe.duo -eq $false) -and ($byName['pixel'].menu.duo.afterClaude.duo -eq $false) -and ($byName['pixel'].menu.duo.afterMoe.character -eq 'moe') -and ($byName['pixel'].menu.duo.afterClaude.character -eq 'claude') -and ($byName['pixel'].menu.duo.hasSendHomeItem -eq $true) -and ($byName['pixel'].menu.duo.home.character -eq 'moe') -and ($byName['pixel'].menu.duo.home.active -eq $true) -and ($byName['pixel'].menu.duo.home.buddyGone -eq $true) -and ($byName['pixel'].menu.duo.home.duoActive -eq $false) -and ($byName['pixel'].menu.duo.home.remaining -eq $true)
        'moe + gemini pixel duo' = ($byName['pixel'].menu.duoGemini.hasInvite -eq $true) -and ($byName['pixel'].menu.duoGemini.buddySpawned -eq $true) -and ($byName['pixel'].menu.duoGemini.buddy.pixel -eq $true) -and ($byName['pixel'].menu.duoGemini.buddy.character -eq 'gemini') -and ($byName['pixel'].menu.duoGemini.buddy.active -eq $true) -and ($byName['pixel'].menu.duoGemini.buddy.buddy -eq $true) -and ($byName['pixel'].menu.duoGemini.buddy.isBuddy -eq $true) -and ($byName['pixel'].menu.duoGemini.buddy.outfit -eq 'gemini') -and ($byName['pixel'].menu.duoGemini.buddy.silver -gt 100) -and ($byName['pixel'].menu.duoGemini.buddy.blue -gt 40) -and ($byName['pixel'].menu.duoGemini.buddy.viewport[0] -eq 144) -and ($byName['pixel'].menu.duoGemini.buddy.viewport[1] -eq 236) -and ($byName['pixel'].menu.duoGemini.chatLabel -match 'Chat with Gemini') -and ($byName['pixel'].menu.duoGemini.sendHomeLabel -match 'Send Gemini home') -and ($byName['pixel'].menu.duoGemini.hasChatItem -eq $true) -and ($byName['pixel'].menu.duoGemini.started -eq $true) -and (@($byName['pixel'].menu.duoGemini.seen).Count -eq 4) -and ($byName['pixel'].menu.duoGemini.allSpoke -eq $true) -and (@($byName['pixel'].menu.duoGemini.lastWho) -contains 'moe') -and (@($byName['pixel'].menu.duoGemini.lastWho) -contains 'gemini') -and ($byName['pixel'].menu.duoGemini.hasSendHomeItem -eq $true) -and ($byName['pixel'].menu.duoGemini.home.character -eq 'moe') -and ($byName['pixel'].menu.duoGemini.home.active -eq $true) -and ($byName['pixel'].menu.duoGemini.home.buddyGone -eq $true) -and ($byName['pixel'].menu.duoGemini.home.duoActive -eq $false)
        'pixel stands on windows' = ($byName['pixel'].perch.landedOnTab -eq $true) -and ($byName['pixel'].perch.landedState.perched -eq $true) -and ($byName['pixel'].perch.landedState.perchTitle -eq 'Test tab') -and ($byName['pixel'].perch.landedState.bubble -eq $true) -and ($byName['pixel'].perch.landedState.lineOk -eq $true) -and ($byName['pixel'].perch.landedState.armUp -eq 'wave') -and ($byName['pixel'].perch.staysOnLeftEdge -eq $true) -and ($byName['pixel'].perch.staysOnRightEdge -eq $true) -and ($byName['pixel'].perch.followedWindow -eq $true) -and ($byName['pixel'].perch.fellToGround -eq $true) -and ($byName['pixel'].perch.afterFall.perched -eq $false) -and ($byName['pixel'].perch.afterFall.perchTitle -eq '') -and ($byName['pixel'].perch.afterFall.falling -eq $false)
        'pixel launch wave + greeting' = ($byName['pixel'].launchWave.launchWave -eq $true) -and ($byName['pixel'].launchWave.armUp -eq 'wave') -and ($byName['pixel'].greet.moeWave.launchWave -eq $true) -and ($byName['pixel'].greet.moeWave.armUp -eq 'wave') -and ($byName['pixel'].greet.moeGreetEarly.greeting -eq $true) -and ($byName['pixel'].greet.moeGreetEarly.armUp -eq 'both') -and ($byName['pixel'].greet.moeGreetEarly.lineOk -eq $true) -and (@($byName['pixel'].greet.moeGreet.arms) -contains 'both') -and (@($byName['pixel'].greet.moeGreet.arms) -contains 'wave') -and (@($byName['pixel'].greet.moeGreet.bubbles).Count -ge 1) -and ($byName['pixel'].greet.moeGreet.ended -eq $true) -and ($byName['pixel'].greet.moeGreet.finalGreeting -eq $false) -and ($byName['pixel'].greet.claudeWave.character -eq 'claude') -and ($byName['pixel'].greet.claudeWave.launchWave -eq $true) -and ($byName['pixel'].greet.claudeWave.armUp -eq 'wave') -and ($byName['pixel'].greet.claudeGreetEarly.greeting -eq $true) -and ($byName['pixel'].greet.claudeGreetEarly.armUp -eq 'both') -and ($byName['pixel'].greet.claudeGreetEarly.lineOk -eq $true) -and ($byName['pixel'].greet.claudeGreet.ended -eq $true)
        'gemini launch wave + greeting' = ($byName['pixel'].greet.geminiWave.character -eq 'gemini') -and ($byName['pixel'].greet.geminiWave.launchWave -eq $true) -and ($byName['pixel'].greet.geminiWave.armUp -eq 'wave') -and ($byName['pixel'].greet.geminiGreetEarly.character -eq 'gemini') -and ($byName['pixel'].greet.geminiGreetEarly.greeting -eq $true) -and ($byName['pixel'].greet.geminiGreetEarly.armUp -eq 'both') -and ($byName['pixel'].greet.geminiGreetEarly.lineOk -eq $true) -and (@($byName['pixel'].greet.geminiGreet.arms) -contains 'both') -and (@($byName['pixel'].greet.geminiGreet.arms) -contains 'wave') -and ($byName['pixel'].greet.geminiGreet.ended -eq $true)
        'launch at startup setting' = ($byName['launch-at-startup'].before.rowShown -eq $true) -and ($byName['launch-at-startup'].before.label -match 'Launch at startup') -and ($byName['launch-at-startup'].before.state.supported -eq $true) -and ($byName['launch-at-startup'].before.onClass -eq $false) -and ($byName['launch-at-startup'].before.offClass -eq $true) -and ($byName['launch-at-startup'].on.res.enabled -eq $true) -and ($byName['launch-at-startup'].on.onClass -eq $true) -and ($byName['launch-at-startup'].on.offClass -eq $false) -and ($byName['launch-at-startup'].on.toast -match 'start in pixel mode') -and ($byName['launch-at-startup'].onStored -eq $true) -and ($byName['launch-at-startup'].off.res.enabled -eq $false) -and ($byName['launch-at-startup'].off.onClass -eq $false) -and ($byName['launch-at-startup'].off.offClass -eq $true) -and ($byName['launch-at-startup'].off.toast -match "won't start automatically") -and ($byName['launch-at-startup'].offStored -eq $false) -and ($byName['launch-at-startup'].modalClosed -eq $true)
        'back to panel'      = ($byName['night'].info.compact -eq $false) -and ($byName['night'].bounds.width -eq 1140)
        'close prompt'       = ($byName['close-prompt'].info.hasBtn -eq $true) -and ($byName['close-prompt'].info.opened -eq $true) -and (@($byName['close-prompt'].info.choices) -contains 'Leave running in the background') -and (@($byName['close-prompt'].info.choices) -contains 'Close completely') -and ($byName['close-prompt'].info.trayLabel -match 'Leave running in the background') -and ($byName['close-prompt'].info.quitLabel -match 'Close completely') -and ($byName['close-prompt'].info.canceled -eq $true) -and ($byName['close-prompt'].info.xCanceled -eq $true) -and ($byName['close-prompt'].info.escCanceled -eq $true) -and ($byName['close-prompt'].info.osCloseOpens -eq $true) -and ($byName['close-prompt'].info.osCloseCanceled -eq $true) -and ($byName['close-prompt'].info.trayHidWindow -eq $true) -and ($byName['close-prompt'].info.trayShownAgain -eq $true) -and ($byName['close-prompt'].info.quitWired -eq $true) -and ($byName['close-prompt'].info.bounds.width -eq 1140)
        'hide + show (tray)' = ($byName['tray-hide-show'].hidden -eq $true) -and ($byName['tray-hide-show'].shownAgain -eq $true)
        'window state saved' = ($null -ne $byName['files'].windowState)
    }
    $failed = @()
    foreach ($k in $checks.Keys) {
        if ($checks[$k]) { Write-Ok ("[pass] " + $k) } else { Write-Host ("    [FAIL] " + $k) -ForegroundColor Red; $failed += $k }
    }
    if ($errors.Count -gt 0) { throw "Self-test reported an error: $($errors[0].error)" }
    if ($failed.Count -gt 0) { throw "Self-test failed: $($failed -join ', ')" }
    $smokeOk = $true

    # keep the captures as documentation
    $docs = Join-Path $root 'docs'
    New-Item -ItemType Directory -Force -Path $docs | Out-Null
    foreach ($pair in @(@('01-normal.png', 'screenshot-panel.png'), @('02-pat.png', 'screenshot-pat.png'), @('04-compact.png', 'screenshot-compact.png'), @('06-pixel-pet.png', 'screenshot-pixel.png'), @('07-pixel-nap.png', 'screenshot-pixel-nap.png'), @('11-personality.png', 'screenshot-personality.png'), @('12-outfit-winter.png', 'screenshot-outfit-winter.png'), @('13-outfit-summer.png', 'screenshot-outfit-summer.png'), @('14-outfit-magic.png', 'screenshot-outfit-magic.png'), @('08-pixel-chat.png', 'screenshot-pixel-chat.png'), @('10-pixel-tail.png', 'screenshot-pixel-tail.png'), @('15-pixel-winter.png', 'screenshot-pixel-winter.png'), @('16-pixel-feed.png', 'screenshot-pixel-feed.png'), @('17-character-claude.png', 'screenshot-character-claude.png'), @('18-pixel-claude.png', 'screenshot-pixel-claude.png'), @('19-pixel-claude-headpat.png', 'screenshot-pixel-claude-headpat.png'), @('17b-character-gemini.png', 'screenshot-character-gemini.png'), @('18b-pixel-gemini.png', 'screenshot-pixel-gemini.png'), @('18c-pixel-gemini-telescope.png', 'screenshot-pixel-gemini-telescope.png'), @('19b-pixel-gemini-headpat.png', 'screenshot-pixel-gemini-headpat.png'), @('27b-pixel-duo-gemini.png', 'screenshot-pixel-duo-gemini.png'), @('33-pixel-gemini-greeting.png', 'screenshot-pixel-gemini-greeting.png'), @('22-pixel-claude-reading.png', 'screenshot-pixel-claude-reading.png'), @('23-pixel-mischief.png', 'screenshot-pixel-mischief.png'), @('24-pixel-claude-bookshelf.png', 'screenshot-pixel-bookshelf.png'), @('25-pixel-moe-pool.png', 'screenshot-pixel-pool.png'), @('09-close-prompt.png', 'screenshot-close-prompt.png'), @('05-night.png', 'screenshot-night.png'), @('28-pixel-perch.png', 'screenshot-pixel-perch.png'), @('30-pixel-startup-greeting.png', 'screenshot-pixel-greeting.png'), @('31-pixel-claude-greeting.png', 'screenshot-pixel-claude-greeting.png'), @('32-settings-startup.png', 'screenshot-settings-startup.png'))) {
        $src = Join-Path $smokeOut $pair[0]
        if (Test-Path $src) { Copy-Item -Path $src -Destination (Join-Path $docs $pair[1]) -Force }
    }
}

# --------------------------------------------------------------------------
# 6. Summary
# --------------------------------------------------------------------------
$sizeMb = [math]::Round(((Get-ChildItem $target -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host ''
Write-Host "Built $appName portable" -ForegroundColor Green
Write-Host "  exe     : $targetExe"
Write-Host "  folder  : $target ($sizeMb MB)"
Write-Host "  self-test: $(if ($SkipSmoke) { 'skipped' } elseif ($smokeOk) { 'passed' } else { 'not run' })"
Write-Host ''
