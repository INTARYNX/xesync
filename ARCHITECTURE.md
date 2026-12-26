# XEsync Rowing - Architecture

Single-page app bundled inside an Android app (Capacitor). Drives a XEBEX
rower over BLE (FTMS), tracks the workout, and saves it online or offline.

`capacitor/build-capacitor.ps1` copies `app/` into the APK/AAB, with
`app.html` as `index.html` and `bridge.js` built from
`capacitor/bridge.src.js`. The app does not load its code from the server: only
the home page (`home.html`, in an iframe) and the API come from there.

## Module layout

The web app lives in `app/`: every file a browser loads is there,
and the repository root holds only the docs, the licence and the build files.

Each file has one responsibility. Dependencies flow one way:
`controller` is the only module that knows the others.

| File | Responsibility | Depends on |
|------|----------------|------------|
| `state.js` | Application state (`ui`) and the screen/overlay id maps. Data only. | - |
| `view.js` | All DOM reads/writes. `render()` syncs the whole UI to `ui`. No logic, no network. | `state` |
| `api.js` | Network calls (login, register, save, ...). Returns Promises. | - |
| `bridge.js` | The browser stand-in for the native layer (debug and tests). In the Android app it is replaced by `capacitor/bridge.src.js`. | - |
| `debug.js` | Debug-build fakes (fake scan, fake connect). Removable without touching prod code. | `state`, `debug_sim` |
| `ftms_integration.js` | FTMS packet parsing + workout session state machine. Delegates saving via callbacks. | `view` helpers |
| `debug_sim.js` | Generates fake FTMS data for debug mode. | - |
| `capture.js` | The black box of a capture build: every frame with its instant, the app's decisions, uploaded in chunks. Pure; inert unless `config.js`'s `captureSession` is on. | - |
| `controller.js` | Orchestration. Handles user actions and bridge messages, mutates state, calls view/api/bridge. | all |
| `rowing_display.js` | The rowing scene: stroke cycle, pose track, and the two renderers (`webgl`, `phases`). | - |
| `run_score.js` | The game layer: the run's score, the chain and the lift, measured against the rower's own recent norm. Pure rules, no DOM. | - |
| `run_view.js` | The game layer's DOM: the score chip, the chain ring, the lift bar. Decides nothing. | - |
| `coaching.js`, `coaching_text.js`, `coaching_view.js` | The coaching: encouragements, milestones and mini-challenges (rules, texts, DOM). | - |
| `splits.js` | The 500 m splits table of the end of a session. | - |
| `game_modes.js`, `game_modes_view.js` | The three ways to row (ZEN, GUIDED, CARP QUEST) and their start menu. | - |
| `daily_course.js` | The conditions of the day: the sky of the scene. | - |
| `ghost.js` | Your best run, replayed beside you. | - |
| `costume.js` | The boat's livery, the rower's kit, the theme of the hour. | - |
| `decors.js`, `decors_view.js` | The sceneries: the list, the shader each one makes, the seasons that turn every 30 minutes, and the strip of pictures on the start menu. | - |
| `decors_glsl.js`, `decors/` | The sceneries themselves and their pictures, written by `decors/outils/vers-app.js` from the root `decors/` folder. Never edited by hand. | - |

## The game layer

Two modules, same contract as the coaching pair: `run_score.js` holds the
rules, `run_view.js` draws them, and `controller.js` feeds one the
snapshot `ftms_integration.js` already builds.

```
packet ─▶ ftms_integration.js ─▶ controller.js ─▶ run_score.js ─▶ run_view.js
                                        │
                                        └─▶ coaching.js ─▶ coaching_view.js
```

Both layers read the same measures and neither knows about the other. The
score is attached to the saved workout as `payload.runScore`, alongside
`splitsTable` and `coachingSummary`.

## The rowing scene

`rowing_display.js` owns the stroke cycle: the tracker that locks the cycle
onto the rower's stroke ticks, the pose track the shader reads, the boat
surge and the drive fraction. (The stroke counter is known to a packet - about
a second - so the interval between two ticks is good to about a second and no
better: at the second tick of a row the tracker uses it to BOUND the period given
by the machine's own rate, not to replace it. A real machine's first two strokes
came a packet apart when the rower rowed every 2.1 s, and the rower was drawn at
60 strokes a minute for six seconds - `tests/rowing_sync.test.js`.) It has two renderers, picked by
`config.js`'s `renderMode`:

- **`webgl`** (default, ships) — the GLSL scene, drawn on `#glCanvas`.
- **`phases`** — the same cycle, drawn as the four phases of the stroke
  (Catch, Drive, Finish, Recovery) instead of pixels, with the current
  phase exposed as `data-phase` on `#phase-strip`. The fragment shader
  needs a GPU; without one it is expensive enough to starve the browser's
  event loop, and the end-to-end suite cannot run. The test build selects
  it (`tests/e2e/build-app.js`); `APP_RENDER_MODE=webgl` selects the real
  scene.

The phase table is data, not code: `RowingPhases.PHASES` carries each
phase's order, name, english term, type, role, segment order and key
action, and `phaseAt()` maps a pose track position to a phase.
`tests/rowing_phases.test.js` pins it.

### The scene answers the chain

The scene is the game's display, not a decoration. `run_score.js` turns the
rower's hold above their own pace into a single number, `RunScore.chainLevel(state)`
(0..1), and `controller.js` hands it to the renderer on every packet:

```
packet ─▶ run_score.js ─▶ chainLevel(0..1) ─▶ controller.js ─▶ setChainLevel()
                                                              └─▶ u_chain (shader)
```

`rowing_display.js` keeps the level, smooths it, and uses it for three things:
the scene clock and the scroll run faster (`CHAIN_TIME_SCALE`,
`CHAIN_SCROLL_SCALE`), the wake and the trail grow (`traceFactor`), and a
tier up gives the rower a short swell (`pulseChain()` -> `u_scale` x1.12 for
`PULSE_S` seconds). All of it is bounded and reversible: when the chain
falls, the world slows down with it.

The shader is verified without a GPU in `tests/e2e/shader.spec.js`: the GLSL
is compiled and linked for real, `u_chain` is checked to be an active,
settable uniform, and the same scene is drawn twice - identical except for
`u_chain` - to prove the chain changes the pixels. The JavaScript side is
covered by `tests/scene_chain.test.js`.

### The dressing of the scene

The boat's livery, the rower's kit and the theme of the hour are decided
by `costume.js`, a pure module: the count of sessions done in, the
outfit comes out. The count comes from the same `list_workouts` call the
ghost uses, and is cached on the phone so a session without a network
still wears the right livery.

The scene only wears it: ten uniforms (`u_hullA`, `u_hullB`, `u_shirt`,
`u_shorts`, `u_cap`, `u_tint`, `u_livery`, `u_ridgeFar`, `u_ridgeNear`,
`u_tree`) replace constants that used to be written into the GLSL. A
WebGL uniform starts at zero, so the scene dresses itself with the club
livery as it loads - a theme of zero would multiply the whole frame by
nothing.

The land follows the same progression as the boat, on purpose: a new
livery is also a new place. The shader does not hold eight palettes any
more - it holds the two ends of the ridge (the far haze, the near band)
and derives the eight bands between them, which is what makes the
distance read. `u_chain` also agitates the ridge, so the land answers the
chain like the water already did.

The ridge also takes a shape from the chain. `u_sharp` (0..1) moves the
crest from a sine - round domes - to a triangle - straight flanks and a
point at the top - keeping the same rhythm, the same length of wave and
the same amplitude, so the range changes its shape without changing its
size. It is not a reflex: `rowing_display.js` slews it with a thirty
second time constant and caps it at 0.75, and the pines use the same
profile as the band they stand on.

Nothing here is configurable, and nothing here says anything: the livery
changes when the history crosses a threshold, and the only announcement
is a sweep of light along the hull (`u_livery`, 2.2 s on the real clock).

## The conditions of the day

`daily_course.js` is a third pure module, next to `run_score.js` and
`run_view.js`. It takes a date and returns the day: the conditions - the
weather index the shader reads as `u_day`.

`
date ▶ daily_course.js ▶ { dayIndex }
                │
                └─▶ setSceneDay() → u_day (the sky)
`
```

The hash is FNV-1a over `YYYY-MM-DD` and the hour, so the sky of an hour
is the same on every device, without a server.

The day asks for nothing. There used to be a par - a chain multiplier and
a number of pushes to land - and the rules that decided it lived in
`run_score.js`. That was abandoned: the game does not hand out a
challenge of the day.

### The ghost of your best run

`ghost.js` is a fourth pure module. It takes the user's past sessions and
returns a distance-time profile the scene can replay.

```
list_workouts(token) ─▶ the sessions, with their 500 m split
        │
        ▼
  Ghost.bestRun()  ─▶ the fastest one long enough to be a session
        │
        ▼
get_workout(token, id) ─▶ its samples [t, distance, spm, ...]
        │
        ▼
  Ghost.buildProfile() ─▶ { points, duration, distance }
        │
        ▼
  setGhostProfile() ─▶ u_ghostX, u_ghostPhase, u_ghostOn
```

It is drawn slightly see-through and fades out, never switched off: over the
last stretch of the picture when it leaves the screen, and over its last two
seconds when its run ends.

The ghost is placed against the player at the *same elapsed time*, not the
same distance: `Ghost.gapMetres()` gives the metres between the two, and
the scene turns that into a horizontal offset. Its stroke phase is
integrated from its own cadence in the same profile, so it rows at its own
pace instead of mirroring the player.

No new server data is involved: `list_workouts` already returns the split,
`get_workout` already returns the samples. The whole feature is a read.

The profile is also cached in `localStorage`, so a session started
without a network still has a ghost to race; the server's version
replaces it when it answers.

When the session ends, the race is settled: `Ghost.finalGap()` compares
the two runs at the same elapsed time - the shorter of the two - so
nobody can win by rowing longer. The result is carried by the run score
(`runScore.ghost`) and shown on the post-workout screen.

## State

All visual state lives in one object (`state.js`):

```
ui = {
  screen,     // login | register | home | scan | connecting | ready | rowing
  overlay,    // null | postWorkout | exitConfirm | registerSuccess | reconnect
  scanning,   // BLE scan in progress
  connected,  // BLE rower connected
  token,      // auth token (null = logged out)
  username,
  offline,
  debug
}
```

Nothing reads the DOM to decide state. To change the UI you mutate `ui`
then call `render()`. `render()` is the single place that decides what
screen, overlay, and top-bar buttons are visible.

Helpers in `view.js`:
- `goScreen(name)` - switch screen (clears any open overlay first)
- `openOverlay(name)` / `closeOverlay()` - one overlay at a time

## Rendering rule

`render()` derives everything from `ui` in one pass:
- exactly one `.screen.active`
- exactly one (or zero) overlay `.visible`
- top bar hidden on `rowing`, otherwise buttons set from `connected` / `scanning`
- scan sub-views (`scan-idle` vs `scan-active`) from `scanning`
- offline prompts from `offline`

Because the whole UI is recomputed each call, two screens or a stale
overlay can never be shown at once.

## Communication with the native layer

The web app only knows `Bridge`. In the Android app, `capacitor/bridge.src.js`
implements it with the Capacitor plugins (Bluetooth LE, Preferences, App,
StatusBar, KeepAwake); in a browser, `app/bridge.js` stands in.

- Outgoing, `Bridge.send(action, data)`: `loginResult`, `scan`, `stopScan`,
  `connect`, `reconnect`, `disconnect`, `saveData`, `uploadAck`, `exit`.
- Incoming, to the handler map the controller registers: `autoLogin`,
  `scanResult`, `connectResult`, `disconnected`, `ftmsData`, `saveAck`,
  `uploadWorkout`, `tagCleared`.

The token and the workouts waiting to be sent are kept in the phone's
`Preferences`.

## Workout save flow

`ftms_integration.js` does not know about tokens or the network. When a
workout ends it builds the payload and hands it to the controller:

```
ftms.saveWorkout()
  -> window.onWorkoutSave(tag, payload, done)   // controller decides online/offline
       online : Api.saveWorkout(token, ...)  -> done('online' | 'offline')
       offline: Bridge.send('saveData', ...) -> done('offline')
  -> window.onWorkoutComplete(savedState)       // controller shows post-workout overlay
```

`window.onLeaveRowing()` is called first so the rowing screen is hidden
immediately, before any async save work runs.

## Reconnect flow

The web app drives reconnection; the native layer only makes single attempts.

On an unplanned BLE drop:

```
native layer  -> {"action":"disconnected"}
controller    -> openOverlay('reconnect'), start retry loop
                 loop (up to RECONNECT_MAX = 3, RECONNECT_DELAY = 5s apart):
                   Bridge.send('reconnect')   // one attempt, to the same rower
                   wait 5s
                 success: {"action":"connectResult","success":true}
                   -> stopReconnect(), closeOverlay(), session resumes
                 exhausted: stopReconnect(), ui.connected = false, closeOverlay()
                   -> no more FTMS packets, so the inactivity watchdog has
                      already paused the session; the PAUSED dialog
                      (SAVE / EXIT) is waiting for the user
```

The STOP button in the overlay calls `doGiveUp()` -> `stopReconnect()` and
leaves the rower.

The bridge runs no retry timer of its own. An attempt still in flight makes it
ignore the next one, so two connections never overlap.

## Debug mode

Add `?debug=true` to the URL. Enables the DEBUG top-bar button and lets
the whole flow run with no hardware: `debug.js` fakes a found rower and a
successful connection, and `debug_sim.js` feeds realistic FTMS data.
Add `?offline=true` to start in the offline (no-login) flow.

All debug behaviour is contained in `debug.js` / `debug_sim.js`; deleting
those two files and the `?debug` checks removes it cleanly.

## Capture builds

A debug APK built with `capacitor/build-capacitor.ps1 -Capture` keeps every
input the app has, from its launch to its end, so a session can be done again
at a desk - and looked at. `capture.js` is a pure module (the controller gives
it the upload, the meta and the clock); `config.js`'s `captureSession` is what
turns it on, and a normal build never does. The app is otherwise the normal
app: it logs in to, and shows the pages of, the dev server, which does what
production's nginx does (`dev/nginx.conf`).

```
launch ─▶ startCapture() ─▶ Capture opens ('boot')
the rower's taps ───────────────▶ document click (capture phase) ─▶ capMark('tap')
the native layer's messages ────▶ capturedHandlers() wraps Bridge.setHandlers ─▶ capMark('native')
the rower's frames ─────────────▶ bridge.src.js ─┬─ dropped ─▶ Capture.frame(.., 'first'|'dup')
                                                 └─ onFtmsData ─▶ Capture.frame(csv) ─▶ ingestData
the server's answers ───────────▶ Api.* wrapped ─▶ capMark('api', status, ms)
the screen the rower is on ─────▶ goScreen/openOverlay/closeOverlay wrapped ─▶ capMark('screen')
the ghost, the session count ───▶ setGhostProfile/setSessionCount wrapped ─▶ capMark('ghost'|'sessionCount')
what the app decides ───────────▶ session start, pause, the game's events, errors ─▶ capMark
Capture ─▶ chunks of ~200 records / 5 s ─▶ Api.logCapture ─▶ /rpc/log_capture ─▶ xesync.capture_chunks
```

Every record carries the milliseconds since the capture opened, read off
`Date.now()` - the clock the app itself reads (`parsePacket` stamps every
packet with it; the session clock, the pace window and the inactivity
watchdog follow it). That is what makes a replay possible: the inputs are all
there, and `dev/replay_capture.js` starts the real app under a fake clock
stopped at the instant it was launched and does each input at its moment. The
app then does, and shows, what it did live. The screens and the game's
decisions are captured too, so the replay is *checked* against the session -
not just run - and `--shots` shows what the rower saw.

The observation hooks (`observeApp`, `capturedHandlers` in `controller.js`) only
look: each wrapper calls the original with the same arguments and hands back its
result untouched, and they are installed only when `captureSession` is on. A
secret never goes in: a typed field is never recorded, a login's status is
recorded but not its token.

A chunk is identified by (capture id, seq): the server takes a retry for the
same chunk, and a chunk that cannot go out waits in a queue kept in the
phone's storage. A session that has expired keeps the chunk for the next
login; a chunk the server refuses is dropped, or it would block those behind
it. A capture is one run of the app, from its launch.

Everything the capture needs from the app goes through `capMark` / `capFlush`
and the hooks above in `controller.js`, and `noteDropped` in
`capacitor/bridge.src.js`, all inert without `Capture` initialised. Back at the
PC, `dev/fetch_capture.js` puts the chunks back together (and says which one
never arrived), `dev/replay_capture.js` replays the file.
`tests/e2e/capture-roundtrip.db.spec.js` runs the whole chain against the dev
stack: a rower who logs in, scans, picks a rower, chooses CARP QUEST and rows,
recorded from the launch, put back together from the server and replayed - the
same screens, the same decisions.

## Connectivity x session

Two independent conditions drive most of the branching:

- **online / offline** - `ui.offline` (set from `navigator.onLine`, the
  `online`/`offline` events, or a failed login/auto-login).
- **logged in / not** - `ui.token` is non-null once a login or a valid
  auto-login token succeeds.

They are independent: you can be offline with a valid token (kept from a
previous session) or online without one.

### At launch (auto-login)

| Online | Token | Result |
|--------|-------|--------|
| yes | valid   | `home` |
| yes | none/invalid | `login` |
| no  | any     | `scan` screen with "connect to internet and login" prompt |

A network error during auto-login falls through to the offline path
(`goOffline()` -> `scan`).

### Saving a workout

`ftms` always produces the payload; the controller picks the channel by token:

| Token | Channel | Result reported |
|-------|---------|-----------------|
| present | `Api.saveWorkout` (online) | `online`, or `offline` if the request fails/times out |
| none    | `Bridge.send('saveData')` (kept on the phone) | `offline` |

So "saved offline" can happen two ways: no token at all, or a token but
the network call failed. Either way the phone keeps the workout and
sends it again after the next successful login (`uploadWorkout` message).

### Post-workout buttons

The post-workout overlay shows up to two buttons:

| Token | WORKOUTS button | LOGIN button |
|-------|-----------------|--------------|
| present | shown -> `home` | shown -> `login` |
| none    | hidden          | shown -> `login` |

While the rower is still connected (`ui.connected`), ROW AGAIN and
DISCONNECT remain in the top bar behind the overlay regardless of
connectivity or token.

### Offline prompts

- `offline-notice` shows only on the `login` screen when offline.
- `scan-offline-msg` ("connect to internet and login") shows on the
  `scan` screen when offline.

Both are driven purely by `ui.offline` inside `render()`.

## Screen flow

```
login ──login──> home ──SCAN──> scan ──pick──> connecting ──ok──> ready ──first stroke──> rowing
  ^                ^               |                                 |
  |                |               └──stop──> back to caller         |
  └──logoff────────┘                                                 |
                                                            exit/save │
                                                                      v
                                              connecting + postWorkout overlay
                                                 │              │
                                          WORKOUTS/LOGIN    ROW AGAIN / DISCONNECT
```

While `connected` is true, ROW AGAIN and DISCONNECT stay available in the
top bar (including behind the post-workout overlay).
