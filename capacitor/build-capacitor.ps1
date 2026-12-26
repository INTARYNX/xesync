# Assemble capacitor/www/ from the shared web app + capacitor/bridge.src.js,
# then build the Android APK inside the podman container (see Containerfile).
#
# Unlike deploy/deploy.ps1, nothing needs single-file inlining here - Capacitor
# happily serves a normal multi-file www/ directory - so this only does the
# ROWING_DISPLAY marker substitution deploy.ps1 also does, then copies
# everything else through untouched.
#
# Usage:
#   cd capacitor
#   .\build-capacitor.ps1                # debug APK
#   .\build-capacitor.ps1 -Release        # release AAB, signed with keys/upload.keystore
#                                         # (see README.md - Play Console setup)
#   .\build-capacitor.ps1 -Capture        # debug APK that records every frame the rower
#                                         # sends and uploads it to the LOCAL dev stack
#                                         # (dev/docker-compose.yml) over the WiFi - see
#                                         # "Capture build" in README.md
#   .\build-capacitor.ps1 -Capture -ApiBaseUrl http://192.168.68.56:3001

param(
    [switch]$Release,
    [switch]$SkipImageBuild,
    [switch]$Capture,
    [string]$ApiBaseUrl
)

# Deliberately NOT $ErrorActionPreference = 'Stop': in Windows PowerShell
# 5.1, that also turns benign stderr chatter from native exes (npm, npx,
# podman, gradlew) into a terminating NativeCommandError even when the
# process exits 0. Every native call below is checked via $LASTEXITCODE
# instead; PowerShell cmdlets that must not fail silently pass their own
# -ErrorAction Stop.
$capDir  = Split-Path -Parent $MyInvocation.MyCommand.Path
$root    = Split-Path -Parent $capDir
$www     = Join-Path $capDir 'www'
$utf8    = [System.Text.Encoding]::UTF8
$utf8NoBom = New-Object System.Text.UTF8Encoding $false

function Read-Utf8($path)  { [IO.File]::ReadAllText($path, $utf8) }
function Write-Utf8NoBom($path, $content) { [IO.File]::WriteAllText($path, $content, $utf8NoBom) }

# A capture build records what the rower sends and uploads it to a server
# on the local network. That is a debug tool: it must never reach the Play
# Store, and it must not leave a mark on the files a real release is built
# from (see the restore at the end).
if ($Capture -and $Release) {
    Write-Error "-Capture builds a debug APK for a phone on the local WiFi; it cannot be combined with -Release."
    exit 1
}
# A -Capture build patches capacitor.config.json for the length of the build and
# puts it back in a `finally` - which a build killed half way never reaches. A
# file left patched would let the NEXT build, a release included, allow mixed
# content. So a patched file is never built from, whatever the mode.
if ((Read-Utf8 (Join-Path $capDir 'capacitor.config.json')) -match '"allowMixedContent":\s*true') {
    Write-Error ("capacitor.config.json has allowMixedContent: true - a -Capture build was interrupted before it put the file back. " +
                 "Set it back to false (git diff capacitor/capacitor.config.json shows the change) and run again.")
    exit 1
}
if ($ApiBaseUrl -and -not $Capture) {
    Write-Error "-ApiBaseUrl only applies to a -Capture build."
    exit 1
}
if ($Capture -and -not $ApiBaseUrl) {
    # The address the phone can reach this PC at: the one on the default route.
    $route = Get-NetRoute -DestinationPrefix 0.0.0.0/0 | Sort-Object RouteMetric | Select-Object -First 1
    $lan = $null
    if ($route) {
        $lan = (Get-NetIPAddress -InterfaceIndex $route.InterfaceIndex -AddressFamily IPv4 |
                Select-Object -First 1).IPAddress
    }
    if (-not $lan) {
        Write-Error "Could not find this PC's LAN address; pass -ApiBaseUrl http://<ip>:<port>."
        exit 1
    }
    $port = if ($env:DEV_POSTGREST_PORT) { $env:DEV_POSTGREST_PORT } else { '3001' }
    $ApiBaseUrl = "http://${lan}:${port}"
}

# ── 1. reset www/ FIRST ─────────────────────────────────────────────────────
# esbuild writes straight into www/bridge.js (step 2 below), so www/ must
# already be a clean, existing directory before that runs - otherwise this
# reset would delete the bridge.js esbuild just built, with nothing left to
# put it back (this bit the first run of this script).
Write-Host "Resetting www/..."
Remove-Item -Recurse -Force $www -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $www | Out-Null

# ── 2. bundle bridge.src.js -> www/bridge.js (needs npm deps installed once) ──
Write-Host "Building bridge.js (esbuild)..."
Push-Location $capDir
if (-not (Test-Path 'node_modules')) {
    npm install
    if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "npm install failed"; exit 1 }
}
npm run build:bridge
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "esbuild failed"; exit 1 }
Pop-Location

# ── 3. copy the rest of www/ ─────────────────────────────────────────────────
Write-Host "Assembling www/..."

# Shared modules, unchanged - bridge.js is NOT copied from root, we use the
# Capacitor one built above.
$sharedFiles = @(
    'app.css', 'state.js', 'view.js', 'api.js', 'capture.js', 'debug.js',
    'coaching_text.js', 'coaching.js', 'splits.js', 'coaching_view.js', 'coaching.css',
    'ftms_integration.js', 'controller.js', 'debug_sim.js', 'config.js',
    'run_score.js', 'run_view.js', 'daily_course.js', 'ghost.js', 'costume.js',
    'game_modes.js', 'game_modes_view.js',
    'decors_glsl.js', 'decors.js', 'decors_view.js',
    'rowing_display.css', 'rowing_display.js', 'dialog.css',
    'SpaceGrotesk-Regular.ttf'
)
foreach ($f in $sharedFiles) {
    Copy-Item (Join-Path (Join-Path $root 'app') $f) (Join-Path $www $f) -Force -ErrorAction Stop
}

# The pictures of the sceneries, on the start menu.
Copy-Item (Join-Path $root 'app\decors') (Join-Path $www 'decors') -Recurse -Force -ErrorAction Stop

# app.html -> www/index.html: Capacitor requires index.html as the native
# shell's entry point (its `cap add android`/`cap sync` copy step hard-fails
# without one - hit this on the first real build). Inject rowing_display.html's
# <body> at the marker, plus its stylesheet <link> tags in <head> (kept as
# separate files, no inlining needed for a Capacitor www/ dir).
$rd = Read-Utf8 (Join-Path $root 'app\rowing_display.html')
# Sections only the standalone page uses: the app loads ftms_integration.js itself.
$rd = [regex]::Replace($rd, '(?s)<!--\s*APP_BUILD_STRIP_START.*?APP_BUILD_STRIP_END\s*-->', '')
$bodyMatch = [regex]::Match($rd, '(?s)<body[^>]*>(.*?)</body>')
if (-not $bodyMatch.Success) { Write-Error "Could not find <body> in rowing_display.html"; exit 1 }
$rowingContent = $bodyMatch.Groups[1].Value.Trim()

$app = Read-Utf8 (Join-Path $root 'app\app.html')
if ($app -notmatch '<!-- ROWING_DISPLAY -->') { Write-Error "<!-- ROWING_DISPLAY --> marker not found in app.html"; exit 1 }
$app = $app -replace '</head>', "<link rel=`"stylesheet`" href=`"rowing_display.css`">`n<link rel=`"stylesheet`" href=`"dialog.css`">`n</head>"
$app = $app -replace '<!-- ROWING_DISPLAY -->', $rowingContent
Write-Utf8NoBom (Join-Path $www 'index.html') $app

# Capture build: the three values of config.js that make it one. Patched in
# www/ only - the config.js at the repo root, and so every other build, is
# untouched. Each pattern is checked: a silent no-match would ship a build
# that looks like a capture build and records nothing.
if ($Capture) {
    $cfgPath = Join-Path $www 'config.js'
    $cfg = Read-Utf8 $cfgPath
    $patches = @(
        # What turns the capture on.
        @{ Name = 'captureSession'; Pattern = 'captureSession:\s*false';      Value = "captureSession: true,`n`n  // The capture build rows long enough for the koi to surface (run_score.js`n  // puts her at 40 s): the pictures and the clip have to catch her.`n  debugSessionSeconds: 120" },
        # The local stack, not production: the phone's WiFi is the point.
        @{ Name = 'apiBaseUrl';     Pattern = "apiBaseUrl:\s*(['""]).*?\1";   Value = "apiBaseUrl: '$ApiBaseUrl'" },
        # The home screen is a page the server hosts (production: xesync.
        # intarynx.com/home.html). It validates the app's token against ITS
        # API, so it has to come from the same server the app logs in to -
        # the dev stack's web service serves the same page (dev/nginx.conf).
        @{ Name = 'apexHomeUrl';    Pattern = "apexHomeUrl:\s*(['""]).*?\1";  Value = "apexHomeUrl: '$ApiBaseUrl/home.html'" }
    )
    foreach ($p in $patches) {
        $next = [regex]::Replace($cfg, $p.Pattern, $p.Value)
        if ($next -eq $cfg) { Write-Error "config.js: '$($p.Name)' not found, cannot make a capture build"; exit 1 }
        $cfg = $next
    }
    # Shown in the top bar: a bug report from this build says what it is.
    $next = [regex]::Replace($cfg, "appVersion:\s*'([^']*)'", { param($m) "appVersion: '" + $m.Groups[1].Value + "+capture'" })
    if ($next -eq $cfg) { Write-Error "config.js: 'appVersion' not found, cannot make a capture build"; exit 1 }
    Write-Utf8NoBom $cfgPath $next
    Write-Host "Capture build: recording to $ApiBaseUrl"
}

Write-Host "www/ assembled: $www"

# ── 4. build the Android APK inside podman ──────────────────────────────────
$image = 'xesync-android-build'
if (-not $SkipImageBuild) {
    Write-Host "Building container image ($image)..."
    podman build -t $image -f (Join-Path $capDir 'Containerfile') $capDir
    if ($LASTEXITCODE -ne 0) { Write-Error "podman build failed"; exit 1 }
}

# Named volumes so gradle/SDK caches survive between builds instead of
# re-downloading everything each run. xesync-android-home persists
# ~/.android (specifically debug.keystore) - without it every container run
# (--rm, throwaway filesystem) generates a NEW random debug signing key, so
# `adb install -r` starts failing with INSTALL_FAILED_UPDATE_INCOMPATIBLE
# on the very next build (hit this while iterating on device).
podman volume create xesync-gradle-cache | Out-Null
podman volume create xesync-android-home | Out-Null

# Release builds an AAB (bundleRelease) - what Play Store/fastlane actually
# want - signed via android/key.properties -> keys/upload.keystore (both
# gitignored). Debug still builds an installable APK for on-device testing.
if ($Release) {
    if (-not (Test-Path (Join-Path $capDir 'keys\upload.keystore'))) {
        Write-Error "keys/upload.keystore not found - see README.md to generate one before building -Release"
        exit 1
    }
    $variant = 'bundleRelease'
} else {
    $variant = 'assembleDebug'
}
# Written to a file with explicit LF joins, not passed inline as a
# herestring: PowerShell 5.1 herestrings carry this .ps1 file's own CRLF
# line endings, and podman run hands the string straight to the
# container's `bash -lc` entrypoint - the embedded \r breaks `set -e`
# ("invalid option") and the `if` block ("unexpected end of file") (hit
# this the first time this script ran end to end). The file is written
# under $capDir, which is already bind-mounted at /work/capacitor.
$cmdLines = @(
    'set -e',
    'cd /work/capacitor',
    'if [ ! -d android ]; then npx cap add android; fi',
    'npx cap sync android',
    'cd android',
    "./gradlew $variant"
)
Write-Utf8NoBom (Join-Path $capDir 'build-cmd.sh') (($cmdLines -join "`n") + "`n")

# A capture build talks to http://<pc>:<port>, from a WebView whose page is
# https://localhost: that is mixed content, which capacitor.config.json
# forbids for every build (and must keep forbidding for a real release).
# So the permission is given for this one build only: the file is patched
# for `cap sync` to copy, and put back byte for byte afterwards, whatever
# happens to the build. (The cleartext half of the permission is
# android/app/src/debug/AndroidManifest.xml - a debug-only source set, so
# no release build ever carries it.)
$capConfigPath  = Join-Path $capDir 'capacitor.config.json'
$capConfigBytes = [IO.File]::ReadAllBytes($capConfigPath)
try {
    if ($Capture) {
        $capConfig = $utf8.GetString($capConfigBytes)
        $patched = [regex]::Replace($capConfig, '"allowMixedContent":\s*false', '"allowMixedContent": true')
        if ($patched -eq $capConfig) { Write-Error "capacitor.config.json: allowMixedContent not found, cannot make a capture build"; exit 1 }
        Write-Utf8NoBom $capConfigPath $patched
    }

    Write-Host "Running Android build ($variant) in container..."
    podman run --rm `
        -v "${root}:/work:Z" `
        -v "xesync-gradle-cache:/root/.gradle" `
        -v "xesync-android-home:/root/.android" `
        -w /work/capacitor `
        $image 'bash /work/capacitor/build-cmd.sh'
    if ($LASTEXITCODE -ne 0) { Write-Error "Android build failed"; exit 1 }
} finally {
    [IO.File]::WriteAllBytes($capConfigPath, $capConfigBytes)
}

if ($Release) {
    $out = Join-Path $capDir 'android\app\build\outputs\bundle\release\app-release.aab'
    Write-Host "Build complete. AAB: $out"
} elseif ($Capture) {
    $apk = Join-Path $capDir 'android\app\build\outputs\apk\debug\app-debug.apk'
    Write-Host "Build complete. Capture APK: $apk"
    Write-Host "It uploads to $ApiBaseUrl - the dev stack must be up and reachable from the phone:"
    Write-Host "  podman compose -f dev/docker-compose.yml up -d"
    Write-Host "Then: node dev/fetch_capture.js --list"
} else {
    $apkDir = Join-Path $capDir 'android\app\build\outputs\apk'
    Write-Host "Build complete. APK(s) under: $apkDir"
}
