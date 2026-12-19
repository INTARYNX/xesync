# XEsync Rowing

An Android app for XEBEX air rowers. It connects over Bluetooth, shows your
numbers on a living rowing scene, and keeps your sessions.

[Get it on Google Play](https://play.google.com/store/apps/details?id=appinventor.ai_intarynx.XEsync)
· [Website](https://xesync.intarynx.com) · Version 3.0

![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

---

## What you need

- A XEBEX air rower that advertises itself over Bluetooth as `XEBEX`
- An Android phone or tablet (Android 6 or newer), used in landscape
- An account, to keep your sessions online (you can also row without a network)

The app is in English.

## A session

1. **Scan** for the rower. The app connects by itself to the one it used last.
2. **Choose how to row**, then take your first stroke: the session starts.
3. **Row.** Stroke rate, distance, pace, watts, calories, time, and heart rate if
   the rower has one to report.
4. **Stop.** After a few seconds without a stroke the session pauses: row again to
   continue, or save it.

If the Bluetooth link drops, the app tries to get it back while your session
waits.

### Three ways to row

| Way | What you get |
|---|---|
| **ZEN** | The measures and the water. No voice, no game. |
| **GUIDED** (default) | Encouragements, milestones and short challenges. |
| **CARP QUEST** | A game that says nothing: a score, a chain that makes the world move, the ghost of your best run, and a koi to catch. |

In all three modes the boat, the rower and the land follow the real season. The
sky follows the date and the hour, in every mode.

The koi is there to motivate, never to force. Her colour says how hard she is
to catch compared with your own average: blue is easy, red is middling, black
is hard. If you tire she slows down, and her colour eases with her. Every koi
is worth the same.

### After the session

- A table of your 500 m splits.
- Your history: every session with its charts, its score and the koi you caught.
  You can delete a session you do not want to keep.
- Your account: change the password, download your data (from the website),
  delete the account.

### Without a network

You can row without logging in or without a connection. The session is kept on
the phone and sent after your next login.

## New in 3.0

- The three ways to row, chosen before the first stroke
- CARP QUEST: score, chain, the koi and her three colours, the ghost of your best run
- The boat, the rower and the land wear the colours of the season, in all three modes
- Score and koi in the history
- Clearer messages when Bluetooth or the network fails
- Show the password while typing it; ask for a new confirmation mail

The previous app (2.06 and older) keeps working with the same server.

---

# For developers

## How it is built

```
Android app (Capacitor)
  └─ Bluetooth (FTMS) → capacitor/bridge.src.js → the web app in app/
                                                    │
Server                                              │ HTTPS
  ├─ nginx        (website, home.html, /api/) ◀─────┘
  ├─ PostgREST    (/rpc/*)
  ├─ PostgreSQL   (schema xesync, SECURITY DEFINER functions)
  └─ mail worker  (cron, Python)
```

The web app is plain JavaScript and WebGL, with no framework. It is bundled
inside the APK; only the history page (`home.html`, shown in an iframe) and the
API come from the server. Module by module: [ARCHITECTURE.md](ARCHITECTURE.md).

| Folder | What is in it |
|---|---|
| `app/` | The web app: screens, rowing scene, session, coaching, game |
| `capacitor/` | The Android app and its build ([README](capacitor/README.md)) |
| `site/` | The website |
| `pgsql/` | Database schema, install and migration ([API](pgsql/API.md)) |
| `worker/` | The mail worker |
| `deploy/` | Publishes the website and the server pages |
| `dev/` | Local server, simulation, game calibration, session replay |
| `tests/` | Unit and browser tests |

## Run it in a browser

Open `app/app.html` with `?debug=true`: no phone and no rower needed. The app
fakes the scan and the connection, and `debug_sim.js` rows. `?offline=true`
starts without login; the two can be combined.

## Tests

```bash
npm install                       # once
npx playwright install chromium   # once

npm test                          # unit tests (Node only, no dependencies)
npm run test:sim                  # the whole app under a simulated phone, rower and server
npm run test:e2e:client           # in Chromium, no server
npm run test:e2e:db               # in Chromium, against the local server below
```

GitHub Actions runs the first three when it is enabled on the repository.

The browser tests assemble the app into one page (`tests/e2e/build-app.js`) and
draw the scene without the shader, which is too heavy without a GPU
(`APP_RENDER_MODE=webgl` brings it back). The shader itself is compiled and
checked by `tests/e2e/shader.spec.js`. Details:
[tests/e2e/README.md](tests/e2e/README.md).

The database tests fail when the local server is down; set
`XESYNC_DB_OPTIONAL=1` to skip them.

## Local server

PostgreSQL 16 and PostgREST 12.2.3, the versions used in production:

```bash
podman compose -f dev/docker-compose.yml up -d      # start
podman compose -f dev/docker-compose.yml down -v    # stop and wipe
```

API and pages on `localhost:3001` (log in with `test` / `test`), PostgREST on
`3002`, PostgreSQL on `5433`. Without containers, `./dev/dev-stack.sh up` starts
the same stack natively (`status`, `down`, `reset`).

Reapplying `pgsql/xesync_schema.sql` to it is what a migration does in
production: rehearse there first.

## Configuration

`app/config.js`:

| Setting | Meaning |
|---|---|
| `apiBaseUrl` | PostgREST root, e.g. `https://your-server/api` |
| `apexHomeUrl` | The history page, e.g. `https://your-server/home.html` |
| `appVersion` | Shown in the app; keep it equal to `versionName` |
| `captureSession` | Records sessions for replay; only capture builds turn it on |
| `renderMode` | `webgl` (the real scene) or `phases` (tests) |

**A fork must point these at its own server**: copy `config.example.js` over
`config.js`, or pass `-ApiBaseUrl` to a capture build. Left as they are, your
rowers' accounts land in someone else's database. The history page must come
from the same server as the API.

The font `SpaceGrotesk-Regular.ttf` is not in the repository. Download Space
Grotesk from [Google Fonts](https://fonts.google.com/specimen/Space+Grotesk)
(SIL Open Font License) into `app/`: the Android build needs it.

## Release

The app:

1. Raise `versionCode` and `versionName` in `capacitor/android/app/build.gradle`,
   and `appVersion` in `app/config.js`.
2. `capacitor\build-capacitor.ps1 -Release` builds the signed AAB.
3. `fastlane deploy` sends it to the internal test track; promote it to
   production in the Play Console. See
   [capacitor/README.md](capacitor/README.md).

The website and the server pages:

```powershell
.\deploy\deploy.ps1             # over SSH
.\deploy\deploy.ps1 -Publish    # the same, then push the committed work
```

Copy `deploy/deploy.config.ps1.example` to `deploy/deploy.config.ps1` first
(it stays local).

**Old apps stay installed.** The server must keep answering every call a
released app makes: see the
[versioning policy](pgsql/API.md#versioning-policy).

## Server setup

From a copy of this repository, on the server:

```bash
sudo -u postgres createdb xesync
sudo -u postgres psql -c "CREATE ROLE web_anon NOLOGIN;"
sudo bash pgsql/install.sh          # schema
sudo bash worker/setup_worker.sh    # mail worker
```

After pulling schema changes: `sudo bash pgsql/migrate.sh`. Both can be run
again safely.

The schema also holds two functions of the live site (`submit_contact`,
`get_usage_stats`) with an address and an admin name to change.

On the web server, limit the account calls per visitor (register, login, resend,
password reset): see [pgsql/API.md](pgsql/API.md#production-web-server).

## API

PostgREST functions under `/rpc/`: accounts (`register`, `verify_email`,
`login`, `validate_token`, password reset, export, deletion) and sessions
(`save_workout`, `list_workouts`, `get_workout`, scores and koi). Every one that
reads or writes an account checks its token first, and only an explicit list is
reachable. Full reference: [pgsql/API.md](pgsql/API.md).

## Tools for the game and the rower

A bug that only shows on the real machine needs the real session:

```bash
capacitor/build-capacitor.ps1 -Capture         # debug APK that records the session
node dev/fetch_capture.js --latest             # bring it back
node dev/replay_capture.js captures/<id>.json  # replay it: SAME or DIFFERENT
node dev/viewer.js                             # watch it
```

The rules of the score and the koi are in `run_score.js`, set by measurement:

```bash
node dev/analyze_koi.js                  # how hard the koi is
node dev/koi_rowers.js                   # whether real paces catch her
node dev/sim_session.js --sweep-lift     # the score's thresholds
node dev/calibrate.js session.json       # replay a session in the scoring code
```

## The rower's Bluetooth frame

XEBEX rowers send 20 bytes where 16-bit values are `high * 255 + low` (not
`* 256`).

| Bytes (from 1) | Value |
|---|---|
| 3 | Stroke rate × 0.5 |
| 5, 4 | Stroke count |
| 7, 6 | Distance (m) |
| 10, 9 | Pace (s/500 m) |
| 12, 11 | Watts |
| 14, 13 | Calories |
| 17 | Heart rate (255 = no sensor) |
| 20, 19 | Elapsed time (s) |

---

## License

MIT — see [LICENSE](LICENSE). Pull requests are welcome; open an issue first for
anything beyond a bug fix.
