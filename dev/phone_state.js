// =====================================================================
// phone_state.js - wait for the phone, then report what the app is doing.
//
// The phone goes in and out of USB (cable, screen, sleep). This waits for
// it, opens the WebView's DevTools port, asks the page what it is doing and
// takes a screenshot. Nothing is touched in the app: it only reads.
//
// Usage:
//   node dev/phone_state.js [minutes-to-wait] [screenshot-path]
// =====================================================================

'use strict';

const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const ADB = path.join(__dirname, '..', 'capacitor', '.platform-tools-win', 'adb.exe');
const PKG = 'appinventor.ai_intarynx.XEsync.test';
const minutes = Number(process.argv[2] || 20);
const shot = process.argv[3] || path.join(__dirname, '..', 'captures', 'screen_ghost_state.png');

function adb(args, quiet) {
  try {
    const out = execFileSync(ADB, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
    return out;
  } catch (e) {
    if (!quiet) console.error('adb failed:', (e.stderr || e.message || '').toString().trim());
    return '';
  }
}

function device() {
  const out = adb(['devices'], true);
  const line = out.split(/\r?\n/).find(l => /\sdevice$/.test(l));
  return line ? line.split(/\s+/)[0] : null;
}

function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

// Wait for the phone.
const deadline = Date.now() + minutes * 60000;
let dev = null;
while (Date.now() < deadline) {
  dev = device();
  if (dev) break;
  sleep(5000);
}
if (!dev) { console.error('phone did not come back'); process.exit(2); }
console.log('phone back:', dev);

// The app must be running, else the WebView has no page to talk to.
const pid = (adb(['shell', 'pidof', PKG], true) || '').trim().split(/\s+/)[0];
if (!pid) { console.error('app is not running'); process.exit(3); }
console.log('app pid:', pid);

adb(['forward', '--remove-all'], true);
adb(['forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid], true);

// What the app thinks of itself.
const probe = "JSON.stringify({" +
  "screen: (typeof ui!=='undefined'? ui.screen : 'n/a')," +
  "loggedIn: !!(typeof ui!=='undefined' && ui.token)," +
  "user: (typeof ui!=='undefined'? ui.username : null)," +
  "ghostProfile: (typeof ghostProfile!=='undefined'? (ghostProfile ? {points: ghostProfile.points.length, duration: ghostProfile.duration, distance: ghostProfile.distance} : null) : 'n/a')," +
  "status: (document.getElementById('capture-status') ? document.getElementById('capture-status').textContent : null)," +
  "badge: (document.getElementById('user-badge') ? document.getElementById('user-badge').textContent : null)" +
  "})";

let state = '';
try {
  state = execFileSync(process.execPath, [path.join(__dirname, 'cdp_eval.js'), probe], { encoding: 'utf8', timeout: 60000 });
} catch (e) {
  state = 'probe failed: ' + (e.stderr || e.message || '').toString().trim();
}
console.log('state:', state);

// The screen, as it is.
adb(['shell', 'screencap', '-p', '/sdcard/phone_state.png'], true);
const pull = adb(['pull', '/sdcard/phone_state.png', shot], true);
console.log('screenshot:', pull.trim() || 'failed');
if (!fs.existsSync(shot)) { console.error('no screenshot at', shot); process.exit(4); }
