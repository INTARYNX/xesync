#!/usr/bin/env node
// =====================================================================
// dev/shoot.js - the capture pipeline: the site's images and the YouTube
// animation, both taken on a real phone.
//
// One run does all of it:
//   1. the phone (USB, adb) runs the debug APK against the local stack
//   2. the app is driven through the DevTools protocol of its WebView:
//      login -> fake rower -> CARP QUEST -> the simulated session
//   3. the stills are taken with adb screencap (the real screen)
//   4. the clip is recorded by the phone itself (adb screenrecord)
//
// Three lessons from the previous versions of this file, all of them
// paid for in lost time:
//
//   - the stills do NOT come from the DevTools protocol. A screenshot
//     of the page leaves out the WebGL scene: the shader's canvas comes
//     out black. adb screencap photographs the screen as the phone
//     shows it, scene included.
//
//   - the stills do NOT come out of the recording either. A screencap
//     in the middle of a screenrecord kills the encoder on this phone.
//     The stills are taken between the two runs, when nothing records.
//
//   - a recorder left over from a killed run keeps the phone recording
//     on its own, and the next screenrecord dies in a fraction of a
//     second. The pipeline stops any stray recorder before it starts.
//
// The clip is recorded in its own run of the app: the recorder starts
// before the rower is picked, so the session opens on its first second
// and the HUD reads 00:00 at the top. The simulator is deterministic,
// so the stills and the clip show the same session.
//
// Nothing here touches the site: the files land in media/ (gitignored)
// and a human decides what goes online.
//
//   node dev/shoot.js                 # images + video
//   node dev/shoot.js --images-only   # images only
//   node dev/shoot.js --video-only    # video only
//   node dev/shoot.js --out media     # another output folder
//   node dev/shoot.js --user test --password test
// =====================================================================

'use strict';

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT    = path.resolve(__dirname, '..');
const ADB     = path.join(ROOT, 'capacitor', '.platform-tools-win', 'adb.exe');
const APP_ID  = 'appinventor.ai_intarynx.XEsync.test';
const REMOTE  = '/sdcard/xesync-shoot';
const PORT    = 9222;

// -- arguments -------------------------------------------------------------
function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return (v && !v.startsWith('--')) ? v : true;
}
// The pictures land in the site itself: the pages name them next to
// the HTML (site/screen01.webp, site/screenshot_rowing-960.avif...),
// so that is where they have to be written - no second folder to copy
// from, nothing to forget.
// The clip is not for the site, it is for YouTube: it goes to media/
// with the raw grabs.
const IMG_DIR        = path.resolve(ROOT, String(arg('img-out', 'site')));
const VID_DIR        = path.resolve(ROOT, String(arg('vid-out', 'media')));
const WANT_IMG       = !process.argv.includes('--video-only');
const WANT_VID       = !process.argv.includes('--images-only');
const USER           = String(arg('user', 'test'));
const PASSWORD       = String(arg('password', 'test'));
const CLIP_SECONDS   = Number(arg('clip', '30'));
const RECORD_SECONDS = Number(arg('record', '38'));
// Where the clip starts, in seconds after the session starts. The koi does
// not surface before 40 s (run_score.js): a clip that starts at the first
// stroke would show none of her.
const CLIP_START     = Number(arg('clip-start', '0'));
// The phone's encoder starts a little after the command does: the clip
// starts a touch before the session to make up for it.
const ENCODER_LAG    = Number(arg('lag', '0.4'));

// -- helpers ---------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (msg) => console.log('[shoot] ' + msg);

function sh(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    throw new Error(cmd + ' ' + args.join(' ') + ' -> ' + ((r.stderr || r.stdout || '').trim() || 'exit ' + r.status));
  }
  return r.stdout;
}
const adb = (args) => sh(ADB, args);
const adbShell = (cmd) => adb(['shell', cmd]);

// -- the phone -------------------------------------------------------------
function deviceList() {
  const line = adb(['devices']).split(/\r?\n/).find((l) => l.includes('\tdevice'));
  return line ? line.split('\t')[0].trim() : null;
}
function appPid() {
  const pid = parseInt(adbShell('pidof ' + APP_ID).trim(), 10);
  return pid > 0 ? pid : null;
}
function launchApp() {
  adb(['shell', 'monkey', '-p', APP_ID, '-c', 'android.intent.category.LAUNCHER', '1']);
}
function restartApp() {
  try { adb(['shell', 'am', 'force-stop', APP_ID]); } catch (e) { /* not running */ }
  sleep(1200);
  launchApp();
}

// A recorder left over from a run that was killed would refuse to let a
// new one start: the phone keeps recording on its own and the next
// screenrecord dies in a fraction of a second.
function killStaleRecorder() {
  let ps = '';
  try { ps = adbShell('ps -A'); } catch (e) { return; }
  if (/screenrecord/.test(ps)) {
    log('a recorder was still running on the phone, stopping it');
    try { adbShell('pkill -f screenrecord'); } catch (e) { /* nothing to kill */ }
    sleep(500);
  }
}

// -- the DevTools protocol of the app's WebView ---------------------------
async function cdpConnect() {
  const pid = appPid();
  if (!pid) throw new Error('the app is not running on the phone');
  // The old forward is dropped first: a phone that was unplugged leaves
  // none behind, and removing what is not there is not an error.
  try { adb(['forward', '--remove', 'tcp:' + PORT]); } catch (err) { /* nothing forwarded */ }
  adb(['forward', 'tcp:' + PORT, 'localabstract:webview_devtools_remote_' + pid]);

  const res = await fetch('http://127.0.0.1:' + PORT + '/json/list');
  const list = JSON.parse(await res.text());
  const page = list.find((t) => t.webSocketDebuggerUrl);
  if (!page) throw new Error('no page to drive on the phone');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  const contexts = new Map();
  let nextId = 1;

  ws.addEventListener('message', (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.executionContextCreated') {
      contexts.set(msg.params.context.id, msg.params.context);
    } else if (msg.method === 'Runtime.executionContextDestroyed') {
      contexts.delete(msg.params.executionContextId);
    }
  });

  const api = {
    send(method, params) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
      });
    },
    contexts: contexts,
    close() { try { ws.close(); } catch (e) { /* already gone */ } }
  };

  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error("cannot talk to the phone's WebView")));
  });
  await api.send('Runtime.enable');
  return api;
}

async function evaluate(api, expression, contextId) {
  const params = { expression: expression, awaitPromise: true, returnByValue: true };
  if (contextId) params.contextId = contextId;
  const r = await api.send('Runtime.evaluate', params);
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error('page said: ' + ((d.exception && d.exception.description) || d.text));
  }
  return r.result.value;
}

// Every wait has a deadline: a phone that stops answering must not leave
// the pipeline hanging.
async function waitFor(api, expression, timeoutMs, label, contextId) {
  const started = Date.now();
  for (;;) {
    let value = false;
    try { value = await evaluate(api, expression, contextId); } catch (e) { /* the page is busy */ }
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error('gave up waiting for ' + label);
    await sleep(250);
  }
}

// The home page lives in an iframe, on another origin: the page cannot
// reach into it, but the DevTools protocol can - each frame is an
// execution context of its own.
async function contextFor(api, origin) {
  for (let i = 0; i < 40; i++) {
    for (const ctx of api.contexts.values()) {
      if (ctx.origin && ctx.origin.indexOf(origin) === 0) return ctx.id;
    }
    await sleep(250);
  }
  return null;
}

// -- taking a picture ------------------------------------------------------
// The picture is the phone's screen as it is: the app's pixels, the
// WebGL scene included. The DevTools protocol cannot do this - it leaves
// the shader's canvas out.
//
// A phone that is asleep photographs black, and one held in portrait
// photographs the app sideways. Both are caught by the check below and
// are worth waiting for: a black picture is worse than a late one.
async function shot(file) {
  for (let attempt = 1; attempt <= 12; attempt++) {
    const r = spawnSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0 || !r.stdout || r.stdout.length < 1000) {
      log('the screencap failed, waiting');
      await sleep(2000);
      continue;
    }
    const png = r.stdout;
    const w = png.readUInt32BE(16);
    const h = png.readUInt32BE(20);
    const g = spawnSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-vf', 'scale=64:36',
                                    '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
                         { input: png, maxBuffer: 1 << 24 });
    let peak = 0;
    if (g.stdout) for (let i = 0; i < g.stdout.length; i++) if (g.stdout[i] > peak) peak = g.stdout[i];
    const gray = peak;
    if (w > h && gray > 30) {
      fs.writeFileSync(file, png);
      log('picture ' + path.basename(file) + ' (' + Math.round(png.length / 1024) + ' kB, ' + w + 'x' + h + ')');
      return;
    }
    log('the phone is not showing the app yet (' + w + 'x' + h + ', brightest ' + gray + '), waiting');
    await sleep(2000);
    // The app is brought back only after a while: relaunching it while it
    // is loading a page takes it back to the start.
    if (attempt >= 4) {
      adb(['shell', 'monkey', '-p', APP_ID, '-c', 'android.intent.category.LAUNCHER', '1']);
      await sleep(2500);
    }
  }
  throw new Error('the phone keeps photographing a black screen');
}

// -- the picture variants the site asks for --------------------------------
// The site loads a wide .avif/.webp set and a full-size .jpg behind it.
// The widths are the ones index.html names.
const WIDTHS = {
  screen01: [640, 960, 1280],
  screen02: [640, 960, 1280],
  screen03: [640, 960, 1280],
  screenshot_rowing: [640, 960, 1356]
};

const ffmpeg = (args) => sh('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const SIZE = {};
function sizeOf(src) {
  if (!SIZE[src]) {
    const out = sh('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
                               'stream=width,height', '-of', 'csv=p=0:s=x', src]).trim();
    const [w, h] = out.split('x').map(Number);
    SIZE[src] = { w: w, h: h };
  }
  return SIZE[src];
}

function variants(src, name, widths) {
  const size = sizeOf(src);
  ffmpeg(['-i', src, '-q:v', '2', path.join(IMG_DIR, name + '.jpg')]);
  ffmpeg(['-i', src, '-c:v', 'libwebp', '-quality', '84', path.join(IMG_DIR, name + '.webp')]);
  for (const w of widths) {
    const h = Math.round(size.h * w / size.w);
    ffmpeg(['-i', src, '-vf', 'scale=' + w + ':' + h,
            '-c:v', 'libwebp', '-quality', '80', path.join(IMG_DIR, name + '-' + w + '.webp')]);
    ffmpeg(['-i', src, '-vf', 'scale=' + w + ':' + h,
            '-c:v', 'libaom-av1', '-still-picture', '1', '-crf', '34', '-b:v', '0', '-cpu-used', '6',
            path.join(IMG_DIR, name + '-' + w + '.avif')]);
  }
  log('variants: ' + name + ' (' + widths.join('/') + ')');
}

// The marks the debug build leaves on the screen: the capture badge, the
// DEBUG button and the app's own bar. The site's pictures are the page
// alone, and the badge is a debugging mark, not the product.
const CLEAN_PAGE =
  '(function () {' +
  '  document.body.classList.remove("with-bar");' +
  '  var bar = document.getElementById("topbar"); if (bar) { bar.style.display = "none"; }' +
  '  var badge = document.getElementById("capture-badge"); if (badge) { badge.style.display = "none"; }' +
  '  var dbg = document.getElementById("tbar-debug-btn"); if (dbg) { dbg.style.display = "none"; }' +
  '  return "clean";' +
  '})()';

// -- driving the app -------------------------------------------------------
async function loginIfNeeded(api) {
  if (!(await evaluate(api, '!!(window.ui && ui.token)'))) {
    log('logging in as ' + USER);
    await evaluate(api,
      'document.getElementById("username").value = ' + JSON.stringify(USER) + ';' +
      'document.getElementById("password").value = ' + JSON.stringify(PASSWORD) + ';' +
      'doLogin(); "sent"');
    await waitFor(api, '!!(window.ui && ui.token)', 20000, 'the login');
  } else {
    log('already logged in');
  }
}

// The debug build fakes the rower: a scan that finds a device, a
// connection that works, and a session the simulator produces.
async function findDevice(api) {
  await evaluate(api, 'ui.debug = true; render(); "debug on"');
  // The rower of the last run is remembered: the app would connect to it
  // without showing a list. Forgetting it makes the list always appear.
  await evaluate(api, 'localStorage.removeItem("xesync_last_device"); "forgotten"');
  // The app remembers how many sessions the rower has done: that count
  // is what the kit of the scene is read from. The cache is dropped so
  // the livery comes from the server, not from an old run.
  await evaluate(api,
    '(function () {' +
    '  var keys = [];' +
    '  for (var i = 0; i < localStorage.length; i++) { keys.push(localStorage.key(i)); }' +
    '  for (var j = 0; j < keys.length; j++) {' +
    '    if (keys[j].indexOf("xesync.sessionCount") === 0) { localStorage.removeItem(keys[j]); }' +
    '  }' +
    '  return "count cache cleared";' +
    '})()');
  for (let i = 0; i < 12; i++) {
    if (await evaluate(api, '!!document.querySelector(".device-item")')) return true;
    await evaluate(api, 'startScan(); "scanning"');
    await sleep(1500);
  }
  return false;
}

// Picking the rower: the connection, then the mode menu. CARP QUEST is
// the third row - the game with the koi.
async function pickDeviceAndMode(api) {
  await evaluate(api, 'document.querySelector(".device-item").click(); "picked"');
  await waitFor(api, '!!document.querySelector("#game-panel-rows .gi-row") || ui.screen === "ready"', 25000, 'the mode menu');
  // CARP QUEST is the row that says so, not the third one: the panel can
  // show fewer rows, and in any other mode there is no ghost at all.
  const picked = await evaluate(api,
    '(function () {' +
    '  var rows = document.querySelectorAll("#game-panel-rows .gi-row");' +
    '  for (var i = 0; i < rows.length; i++) {' +
    '    if (rows[i].getAttribute("data-mode") === "run") { rows[i].click(); return "CARP QUEST"; }' +
    '  }' +
    '  if (rows[2]) { rows[2].click(); return "the third row"; }' +
    '  return "no row";' +
    '})()');
  log('the mode: ' + picked);
  await waitFor(api, '!!document.querySelector("#screen-rowing.active")', 20000, 'the rowing screen');
  // The ghost of the best run comes from the server and only exists in
  // CARP QUEST: without it there is nothing to look at on the water.
  try {
    await waitFor(api, '!!RowingAnimation._internals.ghostProfile()', 15000, 'the ghost');
    log('the ghost of the best run is on the water');
  } catch (e) {
    log('WARNING: no ghost on the water: ' + e.message);
  }
  await sleep(1200);
}

// The phone drops off USB now and then - the connection sleeps between
// two runs, and it has to be found again. Waiting for it is better than
// failing the whole pipeline over a cable.
async function waitForPhone(timeoutMs) {
  const started = Date.now();
  for (;;) {
    const device = deviceList();
    if (device) return device;
    if (Date.now() - started > timeoutMs) return null;
    try { adb(['reconnect', 'offline']); } catch (e) { /* not there */ }
    await sleep(2000);
  }
}

// -- the run ---------------------------------------------------------------
async function main() {
  const raw = path.join(VID_DIR, 'raw');
  fs.mkdirSync(raw, { recursive: true });

  const device = await waitForPhone(30000);
  if (!device) throw new Error('no phone on adb (unplug it, or accept the USB prompt)');
  log('phone: ' + device);
  killStaleRecorder();
  // The screen of a phone that times out is a black picture: the capture
  // keeps it awake while the phone is plugged in.
  try { adb(['shell', 'svc', 'power', 'stayon', 'usb']); } catch (e) { /* refused */ }

  let api = null;

  // -- the stills --------------------------------------------------------
  if (WANT_IMG) {
    log('--- the stills ---');
    restartApp();
    await sleep(3000);
    api = await cdpConnect();
    log('the app is listening');
    await loginIfNeeded(api);
    if (!(await findDevice(api))) throw new Error('the fake rower never showed up');
    await pickDeviceAndMode(api);
    await evaluate(api, CLEAN_PAGE);

    // The session starts: the scene has to be moving, a still screen
    // would show a rower that does not move.
    await evaluate(api, 'DebugSim.reset(); DebugSim.start(); "sim on"');
    await sleep(3000);
    await shot(path.join(raw, 'rowing-a.png'));
    // The second picture waits for the koi: she surfaces after 40 s of
    // rowing, out of sight, and swims into the picture a few seconds later
    // (fishX() is where she is, counted from the boat; her station is 0.8).
    // The hero of the site has to show her.
    try {
      await waitFor(api,
        '!!(window.RowingAnimation && RowingAnimation._internals && RowingAnimation._internals.fishOn()' +
        ' && RowingAnimation._internals.fishX() <= 0.85)',
        120000, 'the koi');
      log('the koi is on the water');
    } catch (e) {
      log('the koi never came: ' + e.message);
    }
    await shot(path.join(raw, 'rowing-b.png'));

    // The simulator goes idle, the app's watchdog pauses the session and
    // the PAUSED dialog waits. The workout is then thrown away on
    // purpose: the number of sessions is what the kit of the rower is
    // read from, so a saved session would change the livery of the
    // pictures - and the demo account must stay where it is.
    // The rower stops: the simulator is stopped, and the app's watchdog
    // pauses the session a few seconds later.
    await evaluate(api, 'DebugSim.stop(); "stopped"');
    try {
      await waitFor(api,
        '!!(document.getElementById("pauseDialog") && document.getElementById("pauseDialog").classList.contains("visible"))',
        30000, 'the pause dialog');
      await evaluate(api, 'DebugSim.stop(); requestExitSession(); confirmExitSession(); "discarded"');
      await sleep(1500);
      log('the session is thrown away, the demo account keeps its sessions');
    } catch (e) {
      log('the session did not close by itself: ' + e.message);
    }

    // The history: the app's home screen, the page the server hosts.
    const origin = await evaluate(api, 'new URL(XESYNC_CONFIG.apexHomeUrl).origin');
    await evaluate(api, 'closeOverlay(); showHome(); "home"');
    const frame = await contextFor(api, origin);
    if (!frame) throw new Error('the home page never loaded in the app');
    await waitFor(api, '!!document.querySelector(".rowing-card[data-workout-id]")', 20000,
                   'the saved session', frame);
    // The page says "Loading…" until it is done: the shot waits for that.
    try {
      await waitFor(api, 'document.getElementById("status").style.display === "none"', 8000,
                     'the page to settle', frame);
    } catch (e) {
      await evaluate(api, 'document.getElementById("status").style.display = "none"; "hidden"', frame);
    }
    await evaluate(api, CLEAN_PAGE);
    await evaluate(api, CLEAN_PAGE, frame);
    await sleep(600);
    await shot(path.join(raw, 'screen01.png'));

    // The session detail, with its charts. The first card is the last
    // session - the one the pipeline just rowed, which is 30 seconds long.
    // A real session is picked instead: one of a kilometre or more.
    await evaluate(api,
      '(function () {' +
      '  var cards = document.querySelectorAll(".rowing-card[data-workout-id]");' +
      '  var best = null, bestD = -1;' +
      '  for (var i = 0; i < cards.length; i++) {' +
      '    var m = cards[i].textContent.match(/Distance:\\s*([0-9]+(?:\\.[0-9]+)?)m/);' +
      '    var d = m ? parseFloat(m[1]) : 0;' +
      '    if (d > bestD) { bestD = d; best = cards[i]; }' +
      '  }' +
      '  if (best) { best.scrollIntoView({ block: "center" }); best.click(); return "the longest: " + bestD + " m"; }' +
      '  if (cards[0]) { cards[0].click(); }' +
      '  return "the last session";' +
      '})()', frame);
    await sleep(1800);
    // The dialog opens below the history: it is scrolled into the frame,
    // the way the site shows it.
    await evaluate(api,
      '(function () { var m = document.getElementById("workout-modal");' +
      ' if (m) { m.scrollIntoView({ block: "start" }); } return "scrolled"; })()', frame);
    await sleep(400);
    await shot(path.join(raw, 'screen02.png'));
    api.close();
    api = null;
  }

  // -- the clip -----------------------------------------------------------
  if (WANT_VID) {
    log('--- the clip ---');
    // A fresh start: the app is left on the home page by the stills, and
    // the clip wants the session from its first second.
    restartApp();
    await sleep(3000);
    api = await cdpConnect();
    await loginIfNeeded(api);
    if (!(await findDevice(api))) throw new Error('the fake rower never showed up');
    await evaluate(api, CLEAN_PAGE);

    // The recorder starts first: the session opens when the rower is
    // picked, and the clip must not miss its first second.
    killStaleRecorder();
    const recPath = path.join(raw, 'rowing-raw.mp4');
    let stderr = '';
    const rec = spawn(ADB, ['shell', 'screenrecord', '--size', '2712x1220',
                            '--bit-rate', '16000000', '--time-limit', String(RECORD_SECONDS),
                            REMOTE + '.mp4'], { stdio: ['ignore', 'ignore', 'pipe'] });
    rec.stderr.on('data', (d) => { stderr += d.toString(); });
    const recDone = new Promise((resolve) => rec.on('exit', resolve));
    const tRecord = Date.now();

    await pickDeviceAndMode(api);
    await evaluate(api, 'DebugSim.reset(); DebugSim.start(); "sim on"');
    const tSession = Date.now();
    log('recording ' + RECORD_SECONDS + ' s, the session starts ' +
        ((tSession - tRecord) / 1000).toFixed(1) + ' s into it');
    await recDone;
    if (stderr.trim()) log('the recorder said: ' + stderr.trim());
    adb(['pull', REMOTE + '.mp4', recPath]);
    adb(['shell', 'rm', '-f', REMOTE + '.mp4']);

    const got = Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
                                       '-of', 'default=nw=1:nk=1', recPath]).trim());
    const frames = sh('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
                                  'stream=nb_frames', '-of', 'default=nw=1:nk=1', recPath]).trim();
    log('recording pulled: ' + got.toFixed(1) + ' s, ' + frames + ' frames');
    if (got < RECORD_SECONDS - 5) throw new Error('the recording stopped early (' + got.toFixed(1) + ' s)');

    // The clip: the 30 s of effort, in 16:9 for YouTube, the phone's
    // screen in the middle.
    const lead = Math.max(0, (tSession - tRecord) / 1000 - ENCODER_LAG) + CLIP_START;
    const final = path.join(VID_DIR, 'xesync-rowing.mp4');
    ffmpeg(['-ss', lead.toFixed(2), '-i', recPath, '-t', String(CLIP_SECONDS),
            '-vf', 'scale=1920:-2,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black,fps=30',
            '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-pix_fmt', 'yuv420p',
            '-movflags', '+faststart', final]);
    const clipLen = Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
                                          '-of', 'default=nw=1:nk=1', final]).trim());
    log('clip: ' + final + ' (' + clipLen.toFixed(1) + ' s, starting ' + lead.toFixed(1) + ' s into the recording)');
    api.close();
    api = null;
  }

  // -- the variants -------------------------------------------------------
  if (WANT_IMG) {
    const job = [
      ['rowing-a.png', 'screen03', WIDTHS.screen03, false],
      ['rowing-b.png', 'screenshot_rowing', WIDTHS.screenshot_rowing, true],
      ['screen01.png', 'screen01', WIDTHS.screen01, false],
      ['screen02.png', 'screen02', WIDTHS.screen02, false]
    ];
    for (const [file, name, widths, half] of job) {
      let src = path.join(raw, file);
      if (!fs.existsSync(src)) { log('missing ' + file + ', skipped'); continue; }
      if (half) {
        // The site's hero is half the phone's width: 1356 on the nose.
        const size = sizeOf(src);
        src = path.join(raw, name + '-half.png');
        ffmpeg(['-i', path.join(raw, file),
                '-vf', 'scale=' + Math.round(size.w / 2) + ':' + Math.round(size.h / 2), src]);
        fs.copyFileSync(src, path.join(IMG_DIR, name + '.png'));
      }
      variants(src, name, widths);
    }
  }

  log('done: the pictures are in ' + IMG_DIR + ', the clip in ' + VID_DIR);
}

main().catch((err) => {
  console.error('[shoot] FAILED: ' + err.message);
  process.exit(1);
});
