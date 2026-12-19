// XEsync Rowing configuration
//
// These are the live addresses: the app talks to the server that holds the
// accounts and the sessions. A fork has to point them at its own backend -
// copy config.example.js over this file, or let the Android build patch it
// (capacitor/build-capacitor.ps1 -ApiBaseUrl ...). Left as they are, a fork
// writes its rowers' sessions into someone else's database.
var XESYNC_CONFIG = {
  // Base URL for the PostgREST API.
  // Nginx proxies /api/ → http://127.0.0.1:3000 (PostgREST).
  // RPC endpoints under /api/rpc/{login,validate_token,save_workout,log_capture}.
  apiBaseUrl: 'https://xesync.intarynx.com/api',

  // Full URL of the home page (loaded in iframe after login).
  // Replace with whatever you want to show after login, or set to '' to skip.
  apexHomeUrl: 'https://xesync.intarynx.com/home.html',

  // Keep everything the rower sends - every frame, with the instant it
  // arrived, and what the app did with it - and upload it in chunks to
  // /rpc/log_capture, so a session can be replayed (capture.js, and
  // dev/fetch_capture.js to get it back). Leave false: only
  // capacitor/build-capacitor.ps1 -Capture turns it on, for a debug APK.
  captureSession: false,

  // Which renderer the rowing scene uses:
  //   'webgl'  - the real GLSL scene. Default, and what ships.
  //   'phases' - the shader-free stand-in: the same stroke cycle, tracker and
  //              pose track, drawn as the four phases of the stroke instead
  //              of pixels. The test build uses it (tests/e2e/build-app.js),
  //              where the fragment shader is too expensive to run without a
  //              GPU and starves the event loop.
  renderMode: 'webgl',

  // Shown on the login screen and useful in bug reports. Must match
  // capacitor/android/app/build.gradle's versionName — bump both together
  // on every release, there is no build step that syncs them automatically.
  appVersion: '2.06'
};