// XEsync Rowing configuration - the template for your own server.
//
// The repo's config.js points at the live server (xesync.intarynx.com): a
// fork has to point it at its own backend, or the accounts and the sessions
// of its rowers land in someone else's database. Copy this file over
// config.js and fill in your own addresses:
//
//   cp config.example.js config.js
//
// The Android build can do it for you, without touching this file:
//
//   capacitor/build-capacitor.ps1 -ApiBaseUrl http://<ip-du-PC>:3001
//
// The home page (the dashboard in the iframe) must be served by the same
// server the app logs in to: it checks the token against its own API.
var XESYNC_CONFIG = {
  // Base URL for the PostgREST API.
  // Nginx proxies /api/ to http://127.0.0.1:3000 (PostgREST).
  // RPC endpoints under /api/rpc/{login,validate_token,save_workout,log_capture}.
  apiBaseUrl: 'https://your-server/api',

  // Full URL of the home page (loaded in iframe after login).
  // Replace with whatever you want to show after login, or set to '' to skip.
  apexHomeUrl: 'https://your-server/home.html',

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
  // capacitor/android/app/build.gradle's versionName - bump both together
  // on every release, there is no build step that syncs them automatically.
  appVersion: '2.06'
};