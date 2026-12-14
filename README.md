# XEsync Rowing

Real-time Bluetooth rowing tracker for XEBEX air rowers. Connects via a native Android app (App Inventor) that bridges BLE FTMS data to a WebView running this app.

![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

---

## What it does

- Connects to a XEBEX air rower over Bluetooth Low Energy (FTMS protocol)
- Displays live metrics: SPM, distance, watts, pace, calories, heart rate, elapsed time
- Animated WebGL rowing scene (day/night cycle, weather, reflections)
- Tracks sessions with automatic workout detection (starts on first stroke, ends after 5s inactivity)
- Saves workout data to a PostgreSQL + PostgREST backend
- Offline mode: hands the payload to the native Android app if no token is available

---

## Architecture

```
Android App (App Inventor)
  └─ BLE FTMS packets → WebView bridge → app.html
                                          ├─ state.js             (app state)
                                          ├─ view.js              (DOM rendering)
                                          ├─ api.js               (network calls)
                                          ├─ bridge.js            (App Inventor messaging)
                                          ├─ debug.js             (debug-mode fakes)
                                          ├─ ftms_integration.js  (FTMS session tracking)
                                          ├─ controller.js        (orchestration)
                                          ├─ rowing_display.html  (WebGL scene)
                                          └─ config.js            (endpoints)

Server
  ├─ PostgreSQL (xesync schema, SECURITY DEFINER functions)
  ├─ PostgREST  (auto-generated REST API on /rpc/*)
  └─ Mail worker (cron → SMTP for verification emails)
```

The frontend is split into single-responsibility modules with one-way
dependencies (`controller` is the only module that knows the others).
See [ARCHITECTURE.md](ARCHITECTURE.md) for the full breakdown.

The build process (`deploy/deploy.ps1`) inlines all CSS and JS into a single self-contained `app.html` for deployment. No bundler, no npm, no framework.

---

## Stack

- **Frontend**: Vanilla JS, WebGL (GLSL fragment shader)
- **Native bridge**: MIT App Inventor (Android)
- **Backend**: PostgreSQL + PostgREST
- **Mail worker**: Python (psycopg) + local MTA, cron-driven
- **Deploy**: PowerShell + SSH/SCP

See [API.md](API.md) for the full API reference.

---

## Project structure

```
app/                  # The web app: everything a browser loads
  app.html            # Main shell: screens, overlays, markup
  app.css             # App styles
  config.js           # Runtime configuration (URLs)
  state.js            # Application state (the `ui` object) + id maps
  view.js             # All DOM rendering; render() syncs UI to state
  api.js              # Network calls (login, save, ...) returning Promises
  bridge.js           # App Inventor messaging (send + dispatch)
  debug.js            # Debug-mode fakes (fake scan/connect)
  controller.js       # Orchestration: actions, bridge messages, state changes
  ftms_integration.js # FTMS session tracking, state machine, save flow
  debug_sim.js        # Fake FTMS data generator for debug mode
  run_score.js        # Game layer: the run score, chain and lift (pure rules)
  run_view.js         # Game layer DOM: score chip, chain ring, lift bar
  rowing_display.html # WebGL rowing scene (injected at build time)
  rowing_display.css  # Styles for the rowing display
  rowing_display.js   # WebGL init, animation loop, uniforms
  home.html           # The dashboard the app shows in an iframe
  analytics.html      # The admin page of the usage statistics
deploy/               # Build + deploy
  deploy.ps1          # Build + deploy script
  deploy.config.ps1.example  # Deploy config template (copy to deploy.config.ps1)
site/                 # Static landing pages
capacitor/            # The Android shell (Capacitor) and its build
dev/                  # The simulation, the tools, the calibration
tests/                # Unit tests and the Playwright end-to-end tests
pgsql/                # The server: schema, install scripts
  xesync_schema.sql   # Full PostgreSQL schema (idempotent)
  install.sh          # First-time install
  migrate.sh          # Apply schema changes to existing DB
worker/               # The mail worker
  setup_worker.sh     # Set up the mail worker (venv, cron, DB user)
  mail_worker.py      # Email queue worker (local MTA)
ARCHITECTURE.md       # Module breakdown, state model, screen flow
```

---

## Configuration

### Runtime (`config.js`)

```js
var XESYNC_CONFIG = {
  apiBaseUrl:  'https://your-server/api',   // PostgREST root
  apexHomeUrl: 'https://your-server/',      // home dashboard loaded in the iframe
  captureSession: false                     // record + upload every FTMS frame (capture builds only - see below)
};
```

The values in the repo's `config.js` point at the live server
(`https://xesync.intarynx.com/api`). **A fork has to point them at its own
backend** - copy `config.example.js` over `config.js`, or let the Android build
patch it (`capacitor/build-capacitor.ps1 -ApiBaseUrl ...`). Left as they are, a
fork writes its rowers' accounts and sessions into someone else's database.
The home page must be served by the same server the app logs in to: it checks
the token against its own API.

### Fonts

`SpaceGrotesk-Regular.ttf` is **not tracked** in the repo - it is a downloaded
file, and the repository stays free of binaries. Download Space Grotesk from
[Google Fonts](https://fonts.google.com/specimen/Space+Grotesk) (SIL Open Font
License) and put it next to `app.html`:

```
SpaceGrotesk-Regular.ttf
```

The deploy script copies it to `dist/` with the rest. Without it the app falls
back to the monospace font: everything still works, the look is just not the one.

The app calls PostgREST RPC endpoints under `apiBaseUrl/rpc/*`:

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/rpc/register`            | `{username, email, password}` → queues verification email |
| POST | `/rpc/verify_email`        | `{token}` → activates account |
| POST | `/rpc/resend_verification` | `{email}` → re-issues verification token |
| POST | `/rpc/login`               | `{username, password}` → `{token, username_out}` |
| POST | `/rpc/validate_token`      | `{token}` → `{status, username}`; extends expiry |
| POST | `/rpc/save_workout`        | `{token, workout, data}` → persists summary + samples |
| POST | `/rpc/list_workouts`       | `{token}` → workouts for the user, newest first |
| POST | `/rpc/log_capture`         | `{token, session_id, seq, chunk}` → one chunk of a captured session (capture builds only) |
| POST | `/rpc/list_captures`       | `{token}` → the caller's captures, newest first |
| POST | `/rpc/get_capture`         | `{token, session_id}` → the chunks of one capture, in order |

All endpoints return a JSON array with a `status` field (`"success"` / `"error"`). See [API.md](API.md) for full schemas.

Every endpoint that writes resolves its token before the first write, and the
schema grants `EXECUTE` on an allowlist basis rather than revoking case by
case — see the Security notes in [API.md](API.md).

### Deploy (`deploy/deploy.config.ps1`)

Copy `deploy/deploy.config.ps1.example` to `deploy/deploy.config.ps1` and fill in your values:

```powershell
$SSH_USER   = 'your-user'
$SSH_HOST   = 'your.host'
$SSH_KEY    = "$env:USERPROFILE\.ssh\id_rsa"
$REMOTE_DIR = '/path/on/server'
$SITE_URL   = 'https://your-site.example'
```

`deploy/deploy.config.ps1` is gitignored and stays local.

---

## Server setup

On the server, from the `server/` directory:

```bash
# 1. Create the DB and roles (one-time, manual)
sudo -u postgres createdb xesync
sudo -u postgres psql -c "CREATE ROLE web_anon NOLOGIN;"

# 2. Install the schema
sudo bash install.sh

# 3. Set up the mail worker (creates venv, DB user, cron job)
sudo bash setup_worker.sh
```

To update an existing installation after pulling schema changes:

```bash
sudo bash migrate.sh
```

Both scripts are idempotent.

---

## Build & deploy (client)

```powershell
.\deploy\deploy.ps1
```

The script:
1. Inlines `rowing_display.html` body, CSS and JS into `app.html`
2. Inlines all `<script src>` (config, state, view, api, bridge, debug, ftms_integration, controller, debug_sim) and `<link>` stylesheets
3. Writes `dist/app.html` (UTF-8, no BOM)
4. Copies static assets to `dist/`
5. SCPs `dist/` to the remote server
6. Commits and pushes to GitHub

---

## Local testing

Open the app with `?debug=true` in the URL. Debug mode runs the full flow
with no Android device or rower: it fakes a found device and a successful
connection, and `debug_sim.js` feeds realistic FTMS data so the session,
metrics, and save flow all work in a plain browser.

Add `?offline=true` to start in the offline (no-login) flow. The two flags
can be combined: `?debug=true&offline=true`.

All debug behaviour lives in `debug.js` and `debug_sim.js`.

### Unit tests

```bash
node --test "tests/*.test.js"
```

No npm install, no build step, no dependencies — Node's built-in test runner
against the source files as they ship. `tests/harness.js` loads the browser
IIFEs into a `vm` sandbox with a fake clock, a fake DOM and a captured
`setInterval`, so session timing is deterministic rather than wall-clock
dependent.

Covered: packet decoding against a hand-checked fixture frame, malformed-frame
rejection, activity detection, session start/pause/resume, mid-session counter
resets, the sampling rate limit and cap, pace derivation, workout-id
uniqueness, payload shape, bridge message dispatch, and the four phases of the
rowing stroke (`tests/rowing_phases.test.js`).

### End-to-end (Playwright)

```bash
npm install                      # once
npx playwright install chromium  # once
npm run test:e2e
```

Drives a real Chromium against the debug simulator (`?debug=true`) — the
actual `app.html`, actual `rowing_display.js` WebGL scene, actual
`ftms_integration.js` state machine, with `debug_sim.js` standing in for BLE.
`tests/e2e/build-app.js` reproduces `deploy/deploy.ps1`'s inlining step (without its
SCP/git-push side effects) so the page under test has the same DOM shape
production ships, not raw unbuilt source.

Two projects:

- **`client`** — no backend. Covers the login-screen overscroll fix and the
  full connect → row → pause → save/exit lifecycle. `apiBaseUrl` is baked in
  as an address nothing listens on, so a test that accidentally triggers a
  real network call fails loudly instead of quietly hitting production.
- **`db-integration`** — needs the local stack below running. Logs in through
  the real form, runs a debug session, saves it through the real
  `save_workout()`, then confirms via `list_workouts()` that it actually
  landed in Postgres. Skips itself if the stack isn't up.

Run one project at a time with `npx playwright test --project=client` /
`--project=db-integration`. See [tests/e2e/README.md](tests/e2e/README.md)
for how the two Chromium builds and the fake-vs-real backend split work.

**No GPU?** The rowing scene is a ~900-line GLSL fragment shader, and
without a GPU (CI, a container, a software rasterizer) it is expensive
enough to starve the browser's event loop: the page stops answering
Playwright's queries and the spec times out waiting for a screen that is
already there. So the test build runs `renderMode: 'phases'` — the same
stroke cycle (tracker, pose track, surge, drive fraction), drawn as the
four phases of the stroke (Catch, Drive, Finish, Recovery) instead of
pixels. `APP_RENDER_MODE=webgl` puts the real scene back on a machine that
has a GPU.

**The shader is still checked.** The scene is where the game layer shows
itself, so it cannot be left untested just because it needs a GPU:
`tests/e2e/shader.spec.js` compiles and links the real GLSL in a headless
WebGL context (0 errors), checks that `u_chain` is an active, settable
uniform, and draws the same scene twice — identical except for the chain —
to prove the chain changes the pixels. It runs in ~5 s, with no GPU.

### Balancing the game (`dev/`)

The constants in `run_score.js` are parameters of a game, not physiological
thresholds, and they were set by measurement rather than by feel:

```bash
node dev/sim_session.js --sweep-lift          # what each threshold does to a session
node dev/sim_session.js --sweep                # the noise sensitivity grid
node dev/sim_session.js --out session.json     # one synthetic session
node dev/calibrate.js session.json --compare   # replay it in the real scoring code
```

### The koi's difficulty (`dev/koi_params.json`)

The koi's rules live in `run_score.js`, but they are also written down in
`dev/koi_params.json`, so they can be tried without touching the code:

```bash
node dev/analyze_koi.js                             # the difficulty, as the game plays it
node dev/analyze_koi.js --set fishMarginMin=0.10    # the same analysis, one setting changed
node dev/analyze_koi.js --check-defaults            # does the file still play like the game?
node dev/analyze_koi.js --capture captures/<id>.json --known-speed 3.44   # a real session
node dev/analyze_koi.js --capture captures/<id>.json --trace              # the gap, second by second
```

The file's values are the game's own: change one, rerun the analysis,
and read the result (how many koi surfaced, how many were caught, how
long the chase lasted) with the settings it used printed underneath.
`--known-speed` is the average speed the app has of the rower (all the
distance of his saved runs over all their time, `knownSpeedFrom` in
`controller.js`); without it the game uses the session's own average.

`dev/koi_rowers.js` asks the other question: not "what does the rule do"
but "does a real rower land her". It runs the same game code on rowers
whose paces are the ones measured on ergs (Concept2 rankings), with what
makes a rower a rower: he cannot speed up at will (only the gap between
his easy pace and his 2000 m), his pace jumps stroke to stroke, it fades
with fatigue, he stops for a drink (and the app pauses the session after
5 s of silence).

```bash
node dev/koi_rowers.js                                   # every rower, 2 / 5 / 15 min
node dev/koi_rowers.js --rower lui --seconds 120,240     # his own short sessions
node dev/koi_rowers.js --behaviour fatigue --stops 1     # a bad day, a drink
node dev/koi_rowers.js --set fishStartGapM=8             # the same rowers, one setting changed
```

`dev/sim_session.js` builds a session with a known shape and a known
noise: correlated jitter (an erg's stroke rate drifts, it does not
jitter like white noise), the machine's quantisation, the flywheel's
inertia, and a profile with a warm-up, a body, a push and a cool-down.
`dev/calibrate.js` replays any session - the app's saved payload, the
`workout_data` blob, or a synthetic one - through the real scoring code
and reports what the thresholds should be.

### Local database (`dev/docker-compose.yml`)

A disposable Postgres 16 + PostgREST 12.2.3 stack, pinned to the exact
versions running in production, for testing schema changes and for the
`db-integration` Playwright project:

```bash
podman compose -f dev/docker-compose.yml up -d      # start
podman compose -f dev/docker-compose.yml down -v    # stop, wipe data
```

`dev/db-init/` mirrors the manual prod setup (roles, schema, grants — see
[pgsql/API.md](pgsql/API.md#security-notes)) and seeds one pre-verified user
(`e2e_test_user`) for the Playwright specs, since there's no local SMTP to
complete real email verification, and one to log in with by hand (`test` /
`test`). The stack's web server (`dev/nginx.conf`) comes up on `localhost:3001`
and does what production's nginx does for xesync: the API under `/rpc/` and the
pages (`/home.html`, ...). PostgREST itself is on `localhost:3002`, Postgres on
`localhost:5433`.

Applying `pgsql/xesync_schema.sql` against this stack is exactly what
`pgsql/migrate.sh` does against production — reapply the whole idempotent
file — so it's a faithful rehearsal of a real migration, permission checks
included.

No container runtime? `dev/dev-stack.sh` brings the same stack up natively —
PostgreSQL 16 + PostgREST 12.2.3, same ports, same schema, same seed user:

```bash
./dev/dev-stack.sh up      # start (downloads PostgREST on first run)
./dev/dev-stack.sh status  # what is running, and a real login round-trip
./dev/dev-stack.sh down    # stop
./dev/dev-stack.sh reset   # stop, wipe the data, start over
```

### Capture builds (replaying a session from the real rower)

A bug that only shows on the real rower - the koi, say - needs the real
session. `capacitor/build-capacitor.ps1 -Capture` builds a debug APK that
records the session from the launch of the app to its end - every tap, the
screen the rower was on, every message of the native layer, every FTMS frame,
the server's answers, what the game decided - each with the instant it happened,
and uploads it to this local stack over the WiFi; then:

```bash
node dev/fetch_capture.js --latest              # -> captures/<id>.json, prints the koi's timeline
node dev/replay_capture.js captures/<id>.json   # replays it under a fake clock: SAME or DIFFERENT
node dev/replay_capture.js captures/<id>.json --shots 3,10,60   # + the screen at those seconds
```

Setup, what the phone needs to reach the PC, and why it is built the way it
is: [capacitor/README.md](capacitor/README.md#capture-build-record-a-session-off-the-rower-replay-it-at-the-desk).
Applying `pgsql/xesync_schema.sql` to a stack created before this existed is
the same reapply-the-whole-file step as a migration (see above).

---

## FTMS packet format

XEBEX air rowers use a non-standard 20-byte FTMS payload where 16-bit values are encoded as `high * 255 + low` (not standard little-endian `* 256`).

| Bytes (1-indexed) | Value |
|---|---|
| 3 | SPM × 0.5 |
| 5, 4 | Stroke count |
| 7, 6 | Distance (m) |
| 10, 9 | Pace (s/500m) |
| 12, 11 | Watts |
| 14, 13 | Calories |
| 17 | Heart rate (255 = no sensor) |
| 20, 19 | Elapsed time (s) |

---

## Roadmap

- [x] Migrate backend to PostgreSQL + PostgREST
- [x] Email verification flow
- [x] Password reset by email (`request_password_reset` / `reset_password_with_token`)
- [x] Workout history view (`home.html` — card list + detail modal via `list_workouts`/`get_workout`)
- [x] Default-deny permissions + auth-before-write on every mutating RPC
- [x] Automated tests: `tests/*.test.js` (Node, no deps) + `tests/e2e/` (Playwright)
- [x] Local dev stack (`dev/docker-compose.yml`) for rehearsing schema changes before prod
- [x] Game layer: score, chain and elevation in the HUD, persisted server-side
      ([docs/GAMIFICATION.md](docs/GAMIFICATION.md))
- [x] The scene answers the chain: faster world, longer trail, a tier-up swell
- [x] The game calibrated on a faithful simulator (`dev/sim_session.js`,
      `dev/calibrate.js`): the chain rewards intensity, not duration
- [x] The course of the day (`daily_course.js`): the same sky and the same
      par for everyone rowing today, shown as a mark on the ring
- [x] The ghost of your best run (`ghost.js`): replayed in the scene, read
      from the sessions the server already has — no new data, no migration
- [x] The loop closed: the race settled at the end of the session, the
      ghost kept offline, and the day's par traced on the session card
- [x] The dressing (`costume.js`): a livery earned by coming back, a kit
      that goes with it, a theme that follows the hour — automatic, never
      configured, never spoken of
- [x] The land answers too: the ridge and the pines take the colours of
      the biome the history has earned, and they breathe when the chain
      is up — and slowly take angles as it holds — the ambiance Alto
      makes, without a word
- [x] The koi: a pacer that swims ahead at the rower's cruising speed -
      speed up to close in, and each one landed makes the next faster: a
      game of rhythm, and worth points - the collectible the game was missing
      ([docs/GAMIFICATION.md](docs/GAMIFICATION.md))
- [x] The concept of the game layer, in one reading, after lots 1 to 5
      ([docs/CONCEPT.md](docs/CONCEPT.md))
- [x] The game layer becomes optional: three ways to row — just row,
      coached, or the run — chosen on the screen that waits for the first
      stroke; the voice and the game never at the same time
- [x] Android Play Store release (production; versioning policy: [pgsql/API.md](pgsql/API.md#versioning-policy))
- [ ] LISTEN/NOTIFY-based mail worker (no cron lag)

---

## License

MIT — see [LICENSE](LICENSE)

---

## Contributing

PRs welcome. Open an issue first for anything beyond a bug fix.