# XEsync Rowing — Capacitor port (replaces the AI2 shell)

Ports the native layer only. `state.js`, `view.js`, `api.js`,
`controller.js`, `ftms_integration.js`, `debug*.js`, `app.css`,
`rowing_display.*` are untouched — see [`ARCHITECTURE.md`](../ARCHITECTURE.md).
Only `bridge.js` changes: [`bridge.src.js`](bridge.src.js) replaces the
AI2-blocks side (WebViewString round-trip, BLE scan/connect, TinyDB,
keep-screen-on, status bar, exit) with direct Capacitor plugin calls,
behind the exact same `Bridge.send` / `Bridge.setHandlers` API.

**Status: BLE scan/connect/data/reconnect confirmed working on a real
XEBEX rower + real Android phone (2026-08-08).** Every fix below was found
by actually running the app on hardware, not by reading code — several
would never have shown up otherwise. See `bridge.src.js`'s inline "FIXED"
comments for full detail on each; short version:

- **Package name matches the live AI2 app on purpose**: `appId` is
  `appinventor.ai_intarynx.XEsync` (from
  `ai2/youngandroidproject/project.properties`), not a made-up id. This
  is required for Play Store to treat future releases as *updates* to the
  existing app rather than a brand new listing — see "Publishing" below.
  `versionCode` in `android/app/build.gradle` must stay ahead of AI2's
  last shipped one (11).
- **`loginResult` no longer clears a valid token on a network blip.** AI2
  only checked `success` and cleared the token on any non-success reply,
  including a pure connectivity failure (`offline:true`). Fixed to only
  clear on a real rejection.
- **`saveData` no longer collides all offline workouts under one key.**
  AI2's block had a `join` with a dangling empty socket, so the TinyDB tag
  was always the literal string `"workout_"` — every offline save
  overwrote the last one. Fixed to use the real unique tag the web app
  already generates.
- **BLE scan uses no service-UUID filter.** The XEBEX rower doesn't
  advertise the FTMS service UUID in its ADV packet, only after GATT
  connect — matches name (`XEBEX`) like the real AI2 blocks did, not a
  service filter (confirmed: filtered scan found nothing even standing
  next to the rower).
- **`BLUETOOTH_SCAN` needs `android:usesPermissionFlags="neverForLocation"`
  in the manifest**, not just the JS-side `androidNeverForLocation: true`
  flag — without it, Android's scan dispatcher silently drops every scan
  result for the app (confirmed via `BtGatt.ScanController: Skipping
  client for location deny list` in logcat). The plugin's own manifest
  declares it bare; overridden in `AndroidManifest.xml` with
  `tools:node="replace"`.
- **The Bluetooth is started when it is needed, and a scan that cannot be done
  says why.** `BleClient.initialize()` used to run once, at launch. If it failed
  (the permission dialog not answered yet, the adapter off), or if the scan
  itself failed, the bridge answered `scanResult` with no devices - the answer of
  an empty room - and kept answering it until the app was quit and started again:
  SCAN FOR ROWER "did nothing", with no way to know why. `ensureBle()` now starts
  it again whenever a scan or a connect needs it, and a failure goes back as
  `scanResult { devices: [], error }` with something to do ("Bluetooth is off -
  turn it on", "allow Nearby devices..."), which the scan screen shows in place
  of "No rower found" (`tests/capacitor-bridge.test.js`,
  `tests/controller-persistence.test.js`). Found 2026-11-27 reading the code
  after a session where the scan did nothing; whether that is what happened on
  the phone that morning is not established - the log does not go back that far.
- **No FTMS byte trim.** AI2's blocks dropped the first+last byte of the
  raw notification (`segment(start=2, length=len-2)`), compensating for
  extra framing bytes that extension's own BLE API added. Capacitor's
  `DataView` here is already the clean 20-byte GATT value — trimming it
  further left 18 bytes, one under `ftms_integration.js`'s 20-byte
  minimum, so every packet was silently rejected (rowing screen stuck on
  "READY TO ROW" despite data visibly arriving).
- **Reconnect no longer stacks concurrent `connect()` calls.**
  `controller.js`'s retry loop fires every 5s regardless of whether the
  previous attempt settled; the plugin's default connect timeout is 10s.
  A `connecting` guard flag now ignores overlapping attempts. The connect
  timeout itself is 8000ms — *not* AI2's own `ConnectionTimeout` value
  (1000ms): tried that first on the theory it was proven-in-production,
  but Capacitor's JS↔native bridge adds latency AI2's direct extension
  didn't have, and 1000ms failed every attempt on-device. 8000ms is
  comfortably above the ~3s a real successful connect took.
- **First notification after (re)connecting is discarded.** The rower
  pushes its last-held reading (frozen, possibly a nonzero stroke rate)
  immediately on subscribe — a known BLE peripheral pattern, not live
  data. Without skipping it, the app would start a phantom "rowing"
  session the instant you connect, before you've touched the rower.

## Package name & Play Store continuity

`capacitor.config.json`'s `appId` and `android/app/build.gradle`'s
`applicationId`/`namespace` are **`appinventor.ai_intarynx.XEsync`** —
copied exactly from the live AI2 app
(`ai2/youngandroidproject/project.properties`, `main=appinventor.ai_intarynx.XEsync.Screen1`).
Do not change this casually: a different package name means Play Store
treats this as an unrelated new app, losing every existing install/review.

Consequence you'll hit testing on a phone that already has the real AI2
app installed: `adb install` fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`
(different signing cert) or `INSTALL_FAILED_VERSION_DOWNGRADE` (our
`versionCode` was below AI2's). `adb uninstall appinventor.ai_intarynx.XEsync`
first if you need to sideload a test build over it — this deletes the
existing app locally (not the account/server data, just anything cached
only in TinyDB/Preferences, e.g. an un-uploaded offline workout).

## One-time setup

```powershell
cd capacitor
npm install
npx cap add android   # already done - only needed again if android/ is deleted
```

`cap add android` generates `capacitor/android/`. It's **not gitignored on
purpose** (unlike a typical Capacitor project) — several manual native
edits below live in there and must be committed, or a fresh `cap add
android` silently drops them:

### Manual edits that must survive `cap add android` / `cap sync`

| File | Change | Why |
|---|---|---|
| `android/app/src/main/AndroidManifest.xml` | `android:screenOrientation="landscape"` on `MainActivity` | AI2's `Screen1.scm` locked `"ScreenOrientation":"landscape"`; Capacitor has no config-file equivalent |
| `android/app/src/main/AndroidManifest.xml` | `<uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" tools:node="replace" />` | see "no service-UUID filter" note above — required for scan results to reach JS at all |
| `android/app/src/main/java/appinventor/ai_intarynx/XEsync/MainActivity.java` | immersive mode (hides status bar + nav bar, `WindowInsetsControllerCompat`) | replaces AI2's Barstool extension; this is a rowing console screen, no system chrome should be visible/tappable mid-workout |
| `android/app/build.gradle` | `versionCode 12`, `versionName "2.02"`, signing config block | must stay ahead of AI2's last shipped `versionCode` (11); signing config loads `key.properties` (see Publishing below) |
| `android/app/src/debug/AndroidManifest.xml` (new file) | `android:usesCleartextTraffic="true"` | a debug-only source set: lets a capture build (below) upload to `http://<pc>:3001`. Release builds never get it |

If `android/` ever gets deleted and regenerated, redo all of them before
building again.

## Build

```powershell
.\build-capacitor.ps1                   # debug APK, installable via adb, builds the podman image if missing
.\build-capacitor.ps1 -SkipImageBuild   # reuse an already-built image (fast path, use this normally)
.\build-capacitor.ps1 -Release          # signed release AAB for Play Store, needs keys/upload.keystore
```

This assembles `www/` from the repo root (same `ROWING_DISPLAY` marker
substitution `../deploy/deploy.ps1` does, minus the full inlining AI2 needed —
Capacitor is fine with a normal multi-file `www/`; `app.html` is written
out as `www/index.html`, Capacitor's required entry point name), then
runs `cap sync android && gradlew ...` inside the container from
[`Containerfile`](Containerfile) so the host's JDK 11 is never touched
(`@capacitor/android` requires JDK 21, confirmed via a real
`invalid source release: 21` build failure under JDK 17). Gradle/SDK
caches persist in the `xesync-gradle-cache` podman volume, and
`~/.android` (debug signing key) in `xesync-android-home` — without that
second volume every container run (`--rm`, throwaway filesystem) got a
new random debug key, breaking `adb install -r` on the very next build.

### Building from a checkout that has never been built (Windows)

Two files are not in git, so a checkout that has never been built - a fresh
clone, or a new `git worktree` - stops the build the first time. Neither
failure names its real cause: one is a file-not-found, the other a shell
error.

| What | Why | What to do |
|---|---|---|
| `capacitor/android/gradlew` with CRLF | `core.autocrlf=true` (the Windows default) rewrites it on checkout; the container runs `bash ./gradlew` and stops with `/bin/sh^M: bad interpreter` | `.gitattributes` now pins that file to LF; a tree checked out before that needs it converted once (below) |
| `SpaceGrotesk-Regular.ttf` missing | the font is not tracked - it is a downloaded file - and the build copies it into `www/` | copy it next to `app.html` from a checkout that has it |

Converting `gradlew` once, in a tree that predates the `.gitattributes`:

```powershell
node -e "const fs=require('fs');const p='capacitor/android/gradlew';fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n'))"
```

The build is longer the first time in a checkout: Gradle keeps the
dependencies in the `xesync-gradle-cache` volume, but not this project's own
outputs, so a checkout that has never been built spends ~3 min compiling
everything (222 tasks) where the usual one spends about a minute. Nothing is
wrong when it takes that long.

### Installing a debug build for testing

```powershell
capacitor\.platform-tools-win\adb.exe install -r bin\xesync-debug.apk
capacitor\.platform-tools-win\adb.exe shell am force-stop appinventor.ai_intarynx.XEsync
capacitor\.platform-tools-win\adb.exe shell monkey -p appinventor.ai_intarynx.XEsync -c android.intent.category.LAUNCHER 1
```

(`.platform-tools-win/` is a local, gitignored copy of Android's
`platform-tools` for Windows — not part of the Android SDK image, fetched
separately since the SDK itself only exists inside the podman container,
which has no USB/phone access.)

MIUI/HyperOS quirks hit while testing:
- **"Install via USB" must be enabled** in Developer Options separately
  from "USB debugging".
- Installs can fail silently with `INSTALL_FAILED_USER_RESTRICTED` and no
  visible popup — that's MIUI's own `PI-ScanInterceptor` security scan on
  the APK, not a real permission prompt. Retrying a couple of times
  usually gets past it.
- Wireless adb (`adb tcpip 5555` + `adb connect <phone-ip>:5555`) is
  useful for testing away from the PC (e.g. actually at the rower) but
  drops when the phone leaves WiFi range or sleeps — reconnect via USB
  and re-run `adb tcpip 5555` when that happens.

### Capture build: record a session off the rower, replay it at the desk

To fix a bug that only shows on the real rower (the koi, say), the session
itself has to come back to the PC. A capture build records the session **from
the launch of the app to its end**, and uploads it, in chunks, to the **local
dev stack** over the WiFi. Nothing goes to production. What it holds, each with
the instant it happened:

- **what the rower did**: every tap (which element, where, what it said - never
  what is typed in a field), so which screen they were on, how long the
  connection took, whether they chose CARP QUEST or ZEN;
- **what the app was told**: every message of the native layer (the scan, the
  connection, a drop and a reconnect) and every FTMS frame, including the
  frames the bridge dropped;
- **what the server answered**: the status and how long it took (never the
  content - a login carries a token);
- **what the app showed and decided**: every change of screen or overlay, the
  session start and pause, the chain and the koi, and every error thrown;
- **what the scene was dressed with**: the ghost it raced and the number of
  sessions behind the livery.

```powershell
podman compose -f dev/docker-compose.yml up -d        # the dev server on :3001: API + the pages production serves
.\build-capacitor.ps1 -Capture -SkipImageBuild         # debug APK, server = http://<this PC's LAN IP>:3001
# or: -ApiBaseUrl http://192.168.68.51:3001
capacitor\.platform-tools-win\adb.exe install -r capacitor\android\app\build\outputs\apk\debug\app-debug.apk
```

The dev server does what production's nginx does for xesync (`dev/nginx.conf`):
the API under `/rpc/` and the pages the app shows - the home screen after login
is `/home.html`, the real one. So the debug build behaves like the normal app:
same screens, same flow, only against the local server.

On the phone, log in with **`test` / `test`** (`dev/db-init/70-seed.sql`) -
accounts made through the app need an email that this stack cannot send. A line
in the bottom-left corner says what
the capture is doing, from the moment the app opens: `REC · server OK · <frames>
frames · sent <n>` in **green** when the phone reached the server (it asks the
server at launch, and again every 10 s while it cannot), **orange** with the
reason when it did not (`server UNREACHABLE · cannot reach http://...`, `no
answer in 5 s`), or when a chunk is waiting on an error. The chunks wait in the
phone and go on the next launch. `not logged in` means the server is there but
the app has no session yet. The version in the top bar ends in `+capture`.

Back at the PC:

```powershell
node dev/fetch_capture.js --list                       # what the server has
node dev/fetch_capture.js --latest                     # -> captures/<id>.json, prints the koi's timeline
node dev/replay_capture.js captures/<id>.json          # replay it; says SAME or DIFFERENT
node dev/replay_capture.js captures/<id>.json --shots 3,10,60     # + a screenshot of the screen at those seconds
node dev/viewer.js                                     # WATCH the latest capture in Chrome, in real time, on the GPU
```

`dev/viewer.js` is the one for *looking*: it serves the app and a page that does to it,
at the pace it happened, what the session did (the taps, the scan, the connection, the
rower's frames, the ghost) - on the real clock and the PC's GPU, so the scene is what it
is live. It needs the dev stack up (it logs in as `test` / `test`), does not save anything,
and stops with Ctrl+C. `dev/replay_capture.js` is the deterministic one (it checks
decisions and takes screenshots); it is not for watching - see below.

`fetch_capture` reads the dev database through its container and does **not**
log in: an account has a single token, so a login from the PC (`--rpc`, or a
`curl` of `/rpc/login` as the fixture user) logs the phone out in the middle of
a session and its uploads then wait for a new login on the phone.

The replay starts the real app under a fake clock, **stopped at the instant the
app was launched**, and does each recorded input at its recorded moment: the
taps, the native messages, the frames, the server's answers after the delay they
took. The app runs on the wall clock, so frames alone are not enough - and its
timers (the inactivity watchdog) have to start at the instant they started.
`SAME` means the replay made the screens and the decisions the app made live, to
the tick: the capture holds the session. `--shots` saves the screen at the
seconds asked for, at the phone's own screen size (it is in the capture), so
what the rower saw can be looked at. The replay reaches nothing real: the server
is answered from the capture, the home page from the repo.

**The replay does not draw the scene frame by frame**, so it does not need a GPU
and does not load the PC: the draw calls are switched off except for the few
images just before a screenshot (the scene's state - where the koi is, the
ghost's pose - moves exactly as it does live). It is therefore not a video: the
clock moves in jumps (one per rower frame, about a second), so a window watching
it shows a slideshow, whatever the GPU. To *look* at the scene use `--shots`;
`--headed --chrome` opens the Chrome installed on the PC, which does use its GPU.
`--probe-ghost 2230,2236` steps the clock image by image in that window (seconds)
and measures the ghost's stroke pose at each: how it moves, as a number.

The app saves things on the phone that it reads when it starts - the rower it
remembers (the scan connects to it by itself), the ghost and the session count it
kept, the way to row it was left on. They are inputs too: the capture holds them
as they were at the launch (never the login token, which is not in that storage),
and the replay starts with them. They are kept **per account and per server**.

A capture made before the launch was recorded (it starts at the connection, and
holds frames but not taps or screens) cannot be replayed: record it again. One
made before the saved state was recorded replays with nothing saved, so a screen
that depended on it (the automatic connection to the remembered rower) differs.

Why it is built the way it is, and what it is not:

- **`-Capture` cannot be combined with `-Release`**, and the `config.js` /
  `capacitor.config.json` changes it makes are applied to this one build only
  (`www/config.js`; `capacitor.config.json` is patched for `cap sync` and put
  back byte for byte, even if the build fails). It is a debug tool; it must
  not reach the Play Store.
- Two permissions make `http://<pc>:3001` work from the app, and both are
  scoped: `android/app/src/debug/AndroidManifest.xml` (cleartext traffic - a
  debug source set, so no release build has it) and `allowMixedContent` (the
  WebView page is `https://localhost`; patched on for this build only).
- `apexHomeUrl` points at the dev server's `home.html` (`<server>/home.html`),
  not production's: the home page validates the app's token against its own
  API, so it has to come from the server the app logs in to. Nothing is put on
  screen but the one-line REC indicator.
- A capture build installs over a Play Store install of the same package only
  after `adb uninstall` (different signing key) - see "Package name & Play
  Store continuity" above.

**The phone must be able to reach the PC.** Podman on Windows publishes
`:3001` on `127.0.0.1` only (the `wslrelay` process), and the firewall has no
inbound rule for it. Either:

1. *Open it to the local network* - once, from an **elevated** PowerShell
   (use the PC's own LAN IP; the rule is limited to the local subnet):
   ```powershell
   netsh interface portproxy add v4tov4 listenaddress=192.168.68.51 listenport=3001 connectaddress=127.0.0.1 connectport=3001
   New-NetFirewallRule -DisplayName "xesync dev PostgREST (capture build)" -Direction Inbound -Protocol TCP -LocalPort 3001 -RemoteAddress LocalSubnet -Action Allow -Profile Any
   ```
   and take it down when done:
   ```powershell
   netsh interface portproxy delete v4tov4 listenaddress=192.168.68.51 listenport=3001
   Remove-NetFirewallRule -DisplayName "xesync dev PostgREST (capture build)"
   ```
   Anyone on the LAN can then reach the dev stack (a throwaway database with a
   known test password). If the PC's address changes, rebuild with the new one.
2. *Or tunnel it over adb, with nothing opened*: with the phone connected by
   adb (USB, or wireless - see above), run `adb reverse tcp:3001 tcp:3001`,
   and build with `-ApiBaseUrl http://localhost:3001`.

`tests/e2e/capture-roundtrip.db.spec.js` runs the whole chain without a phone
(scripted rower -> app -> server -> fetch -> replay in a new browser) and is
what `npm run test:e2e` uses to keep it honest; it needs the dev stack up. It
leaves its own capture in the dev database on every run (they all start at
`2026-11-27 14:00 UTC`, so they are easy to tell from yours in `--list`); wipe
them with `podman exec dev-db-1 psql -U postgres -d xesync -c "delete from xesync.capture_chunks"`.

### On-device debugging (removed from the shipped build)

While bringing BLE up, `bridge.src.js` had a temporary, unconditional
debug logger (`dbg()`): an on-screen panel plus a persisted
`xesync-debug.log` pulled via `adb shell run-as ... cat files/xesync-debug.log`.
That's what actually made the BLE bugs above findable - reading raw byte
arrays off a live rower isn't something you can guess your way through
from code alone. Removed entirely (along with the `@capacitor/filesystem`
dependency it needed) once BLE was confirmed reliably working on real
hardware, before the first real release build.

If BLE needs debugging again on a future build, the pattern is worth
re-adding rather than reasoning blind: an unconditional on-screen panel +
persisted log file, not gated behind `?debug=true` (that flag isn't
reachable by typing a URL on a packaged native app anyway).

## Publishing (Play Store, via API — no Play Console UI after first setup)

See [`../migration-ai2-capacitor.md`](../migration-ai2-capacitor.md) for
the full walkthrough this was based on.

**Status: live in Production on the Play Store**, under the same
listing/package as the original AI2 app (`appinventor.ai_intarynx.XEsync`)
so existing installs/reviews carried over. Full setup is done:
- Upload key reset (needed since nobody had AI2's original upload key) was
  submitted and approved by Google.
- Google Cloud **service account** created and linked + authorized in Play
  Console (Settings → API access, "Release manager" role) — `fastlane`
  publishes without ever opening the console again.
- `keys/upload.keystore` generated (`keys/upload_certificate.pem` is its
  exported public certificate). `android/app/build.gradle` wired to sign
  release builds with it.
- App icon + splash generated from `site/logo.png` (AI2's original icon,
  1254×1254) via `npx capacitor-assets generate --android`. Source lives
  in `resources/icon.png`; rerun that command if the icon ever changes.
- fastlane installed **inside the podman image**, not on Windows -
  RubyInstaller+MSYS2 is its own mess to maintain, and fastlane only runs
  at publish time, not on every build. `android/fastlane/Appfile` and
  `Fastfile` are in place; `Appfile`'s `json_key_file` points at
  `/work/capacitor/keys/play-store-sa.json` (container path, gitignored).

**Releasing an update:** bump `versionCode`/`versionName` in
`android/app/build.gradle` and `appVersion` in `../app/config.js` (see the
comment there - no build step syncs them automatically), then:
```powershell
.\build-capacitor.ps1 -Release
podman run --rm -v "${PWD}\..:/work:Z" -w /work/capacitor/android xesync-android-build "fastlane deploy"
```
`android/fastlane/Fastfile`'s `deploy` lane targets `production` with
`release_status: 'completed'` - it rolls out immediately, not a draft
awaiting manual review. Switch that to `'draft'` first if a release ever
needs a manual check in Play Console before going live.

### ⚠️ What's actually irreplaceable here

Losing the **podman image** costs nothing but rebuild time - it's fully
reproducible from `Containerfile` (committed to git), and the named
volumes (`xesync-gradle-cache`, `xesync-android-home`) are just caches.

Losing **`keys/upload.keystore` and its password** (in
`android/key.properties`) is permanent: no more updates to this app,
ever, short of going through another multi-day Google key-reset request.
Both files are gitignored on purpose (a keystore has no business in
version control) - which means **git is not backing them up**. Copy
`keys/upload.keystore` and the password out to a password manager /
secure backup now, before this ever leaves this machine.

## Known gaps / not yet ported

- iOS: `deviceId` from `bluetooth-le` is the MAC on Android (matches
  `connect`'s `deviceId` handling in `controller.js` today) but an
  opaque per-app UUID on iOS. Fine for Android-only; revisit if iOS ships.
