#!/usr/bin/env node
// =====================================================================
// dev/replay_capture.js - the session again, at a desk: what the rower did,
// and what the rower saw.
//
//   node dev/fetch_capture.js --latest                       # -> captures/<id>.json
//   node dev/replay_capture.js captures/<id>.json            # replay it: SAME or DIFFERENT
//   node dev/replay_capture.js captures/<id>.json --shots 20,60,105    # a screenshot at those seconds
//   node dev/replay_capture.js captures/<id>.json --headed --render-mode webgl   # and watch it
//
// A capture holds every input the app had, from the launch on (see capture.js):
// the taps, the messages the native layer sent (the scan, the connection, the
// rower's frames), the server's answers and how long they took, the ghost the
// scene was given. The replay starts the real app under a fake clock at the
// instant it was launched and does each of those things at the instant it
// happened. The app then does what it did - decides what it decided, and shows
// what it showed.
//
// What it proves: the decisions the app recorded live (the screens, the
// session start and pause, the chain, the koi) are compared with the ones the
// replay produces. SAME means the capture holds the session; a DIFFERENT is
// reported at its first decision. What it shows: --shots saves the screen at
// the seconds you ask for, at the phone's own screen size.
//
// The scene is the shader-free 'phases' renderer unless asked: the game's rules
// do not depend on it, and the shader needs a GPU. --render-mode webgl --headed
// draws the real scene.
// =====================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { koiEvents } = require('./fetch_capture');

const ROOT = path.join(__dirname, '..');

// What the app decides and shows, as opposed to what the rower does.
const OUTPUTS = ['screen', 'session_start', 'pause', 'resume', 'run'];
// How far a replayed decision may be from its recorded one.
const TOLERANCE_MS = 50;
// The app is loaded with the clock stopped at t0, so it starts at the instant
// it started live; this is how far before t0 the clock is set before that.
const LOAD_LEAD_MS = 1000;
// Real time given to the page between two inputs, for what the last one set
// off - a request, a promise - to reach the next.
const SETTLE_MS = 8;
// A wait longer than this, with no input in it, is jumped over rather than stepped
// (see advanceTo); the last IDLE_TAIL_MS of it are stepped. A rower's frames come
// about once a second, so nothing inside a session is ever this long.
const IDLE_GAP_MS = 30000;
const IDLE_TAIL_MS = 10000;
// How much scene is drawn before a screenshot, so the canvas shows the moment.
const DRAW_LEAD_MS = 100;
// One image of a 60-a-second scene.
const IMAGE_MS = 1000 / 60;

// What a decision is called when two are compared. The koi riding on a tick's
// event is part of the name: a replay that moves the koi by one tick is not
// the same session.
function label(e) {
  const d = e[2] || {};
  if (e[1] === 'screen') return 'screen:' + d.screen + (d.overlay ? '/' + d.overlay : '');
  if (e[1] !== 'run') return e[1];
  return 'run:' + d.type + (d.fish ? '+' + d.fish.type : '');
}

// The recorded outputs against the replayed ones, in order.
function compare(captured, replayed, tolMs) {
  tolMs = tolMs === undefined ? TOLERANCE_MS : tolMs;
  const a = captured.filter((e) => OUTPUTS.includes(e[1]));
  const b = replayed.filter((e) => OUTPUTS.includes(e[1]));
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i], y = b[i];
    if (!x || !y || label(x) !== label(y) || Math.abs(x[0] - y[0]) > tolMs) {
      return { identical: false, captured: a.length, replayed: b.length,
               firstDivergence: { index: i, captured: x || null, replayed: y || null } };
    }
  }
  return { identical: true, captured: a.length, replayed: b.length, firstDivergence: null };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const camel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

// The native message a recorded one stands for. The capture keeps what happened,
// never what is secret or large: an auto-login says whether there was a token,
// not which, so the replay hands over one of its own.
function nativeMessage(d) {
  switch (d.action) {
    case 'autoLogin':     return { action: 'autoLogin', token: d.hasToken ? 'replay' : '' };
    case 'scanResult':    return { action: 'scanResult', devices: d.devices || [], error: d.error };
    case 'connectResult': return { action: 'connectResult', success: !!d.success, error: d.error };
    case 'uploadWorkout': return null;      // carried a stored workout, which the capture does not keep
    default:              return { action: d.action };
  }
}

// What the server answered, in the order it answered, by call: its status and
// how long it took. The replay answers the same, after the same delay.
function recordedAnswers(cap) {
  const byName = {};
  for (const e of cap.events) {
    if (e[1] === 'api' && e[2] && e[2].name) (byName[e[2].name] = byName[e[2].name] || []).push(e[2]);
  }
  return byName;
}

function rpcBody(fn, rec) {
  if (fn === 'listWorkouts') return [];
  if (fn === 'getWorkout') return [{ status: 'success', samples: [] }];
  const status = (rec && rec.status) || 'success';
  // The server's own message, as the rower read it on the screen.
  const error = status === 'success' ? null : ((rec && rec.message) || 'refused');
  // The account it answered for: the caches the app keeps are scoped by it.
  const user = (rec && rec.user) || 'replay';
  return [{ status, error, token: 'replay', username_out: user, username: user }];
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization',
               'access-control-allow-methods': 'GET, POST, OPTIONS' };

// The pages a server hands the app besides the API - the home screen shown after
// login - when the build points at the replay's own address.
const PAGES = { '/home.html': 'text/html', '/home.css': 'text/css', '/analytics.html': 'text/html',
                '/SpaceGrotesk-Regular.ttf': 'font/ttf' };

// `page` is a fresh page; `baseUrl` serves a CAPTURE build of app.html (the
// app has to record what it decides and shows: the replay reads that off it).
// The page itself is not touched on the way - a page whose response a test
// replaces loses its address space, and Chromium then refuses it any request
// to localhost. Resolves to the
// replayed events and the errors the app threw. opts.shots: [{ at: ms, file }].
async function replay(page, baseUrl, cap, opts) {
  opts = opts || {};
  const errors = [];
  const navigations = [];
  page.on('pageerror', (e) => errors.push({ dt: null, message: String(e.message) }));
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) navigations.push(f.url()); });

  let now = 0;                       // ms since t0 the replay stands at
  const shotsTaken = [];
  const probe = opts.probeGhost;     // { from, to }, ms since t0: the clock is stepped image by image in it
  const ghostSamples = [];           // [ms, the ghost's stroke phase] at every image of that window
  const deliveries = [];             // the server's answers, waiting for their moment
  const answers = recordedAnswers(cap);

  // -- the network: nothing real is reached ---------------------------------
  let html;
  try { html = await (await fetch(baseUrl + '/app.html')).text(); }
  catch (e) { throw new Error('could not read ' + baseUrl + '/app.html: ' + ((e.cause && (e.cause.code || e.cause.message)) || e.message)); }
  const apiBase = (html.match(/apiBaseUrl:\s*(['"])(.*?)\1/) || [])[2];
  if (!apiBase) throw new Error('could not read apiBaseUrl from ' + baseUrl + '/app.html');
  const apiHost = new URL(apiBase).host;

  if (!/captureSession:\s*true/.test(html)) throw new Error(baseUrl + ' is not a capture build (captureSession is off): build it with --capture');
  await page.route((url) => url.host === apiHost, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (u.pathname.startsWith('/rpc/')) {
      const fn = camel(u.pathname.slice(5));
      if (fn === 'logCapture') {                                   // the replay's own capture: not the session's
        return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json',
                               body: JSON.stringify([{ status: 'success', error: null }]) });
      }
      const rec = (answers[fn] || []).shift();
      // After the delay the server took live, on the replay's own clock.
      deliveries.push({ at: now + (rec && rec.ms || 0), run: () => (rec && rec.error
        ? route.abort('failed')
        : route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(rpcBody(fn, rec)) })) });
      return undefined;
    }
    if (u.pathname === '/') return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '{}' });
    if (u.pathname === '/config.js') {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: "var XESYNC_CONFIG = { apiBaseUrl: '" + apiBase + "' };" });
    }
    if (PAGES[u.pathname] && fs.existsSync(path.join(ROOT, u.pathname))) {
      return route.fulfill({ status: 200, contentType: PAGES[u.pathname], body: fs.readFileSync(path.join(ROOT, u.pathname)) });
    }
    return route.fulfill({ status: 404, body: 'not found' });
  });

  // -- the scene is not drawn, except where a screenshot is taken ---------------
  // The animation's state moves on every frame, and the shader draws every
  // frame: stepping a 70 s session is 4300 draws of a heavy fragment shader -
  // on a machine with no GPU for the browser, that is a frozen PC, and no
  // decision depends on a pixel. So the draw calls do nothing, except for the
  // few frames just before a screenshot (see `draw` steps). The state that
  // decides what is drawn is unchanged.
  await page.addInitScript(() => {
    window.__replayDraw = false;
    const gate = (proto) => {
      if (!proto) return;
      ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'].forEach((m) => {
        const original = proto[m];
        if (typeof original !== 'function') return;
        proto[m] = function () { if (window.__replayDraw === false) return undefined; return original.apply(this, arguments); };
      });
    };
    gate(window.WebGLRenderingContext && WebGLRenderingContext.prototype);
    gate(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
  });

  // -- what the app had saved when it started -----------------------------------
  // The remembered rower, the cached ghost, the session count: the app reads them
  // at launch, so it starts with them as they were (a capture made before they were
  // recorded has none, and starts with nothing saved).
  const boot = cap.events.find((e) => e[1] === 'boot');
  const storage = (boot && boot[2] && boot[2].storage) || {};
  await page.addInitScript((saved) => {
    try { for (const key of Object.keys(saved)) localStorage.setItem(key, saved[key]); } catch (e) { /* about:blank has none */ }
  }, storage);

  // -- the app starts at t0, with the clock stopped -------------------------
  // The clock is stopped BEFORE the app loads, so that it starts at the very
  // instant it started live: its timers (the boot splash, the inactivity
  // watchdog) then have the phase they had, and the pause lands where it did.
  await page.clock.install({ time: cap.t0 - LOAD_LEAD_MS });
  await page.goto('about:blank');
  await page.clock.pauseAt(cap.t0);
  await page.goto(baseUrl + '/app.html');
  const loadedAt = await page.evaluate(() => Date.now());
  if (loadedAt !== cap.t0) errors.push({ dt: null, message: 'the app did not start at t0: off by ' + (loadedAt - cap.t0) + ' ms' });

  // What the app decides and shows, as the replay produces it. Wrapping the
  // capture's own recorder: the app already marks every decision through it.
  await page.evaluate(() => {
    window.__replayMarks = [];
    const mark = Capture.mark;
    Capture.mark = function (name, data) {
      try { window.__replayMarks.push([Date.now(), name, data === undefined ? undefined : JSON.parse(JSON.stringify(data))]); } catch (e) {}
      return mark.apply(this, arguments);
    };
  });

  // -- the inputs, in order ---------------------------------------------------
  const steps = [];
  for (const f of cap.frames) if (f[2] === undefined && f[1] != null) steps.push({ dt: f[0], kind: 'frame', csv: f[1] });
  for (const e of cap.events) {
    const dt = e[0], name = e[1], d = e[2];
    if (name === 'native') { const msg = nativeMessage(d || {}); if (msg) steps.push({ dt, kind: 'native', msg }); }
    else if (name === 'tap' && d && d.path) steps.push({ dt, kind: 'tap', path: d.path, x: d.x, y: d.y });
    else if (name === 'ghost') steps.push({ dt, kind: 'ghost', profile: d });
    else if (name === 'sessionCount') steps.push({ dt, kind: 'count', n: d });
    else if (name === 'knownSpeed') steps.push({ dt, kind: 'knownSpeed', mps: d });
  }
  // A shot is preceded by a few drawn frames (the last 100 ms of scene, six
  // frames at 60/s) and followed by the end of drawing, in this order at the same dt.
  for (const s of opts.shots || []) {
    steps.push({ dt: Math.max(0, s.at - DRAW_LEAD_MS), kind: 'draw', on: true });
    steps.push({ dt: s.at, kind: 'shot', file: s.file });
    steps.push({ dt: s.at, kind: 'draw', on: false });
  }
  steps.forEach((s, i) => { s.i = i; });
  steps.sort((x, y) => x.dt - y.dt || x.i - y.i);

  // Moves the clock to t, handing the server's answers over at their moments.
  async function advanceTo(t) {
    for (;;) {
      deliveries.sort((x, y) => x.at - y.at);
      const due = deliveries.length && deliveries[0].at <= t ? deliveries.shift() : null;
      const target = due ? Math.max(due.at, now) : t;
      if (target - now > IDLE_GAP_MS) {
        // A long wait with nothing in it - the app sat on a screen, the rower
        // had not touched it yet. Stepping it frame by frame would take as long
        // as it took the rower; the clock jumps instead (timers due in the gap
        // fire once), and the last stretch is stepped, so the app is where it
        // was when the next input comes.
        const jump = target - now - IDLE_TAIL_MS;
        await page.clock.fastForward(jump);
        now += jump;
      }
      while (target > now) {
        // Inside the probe window the clock moves one image (60 a second) at a time and the
        // ghost's pose is read at each; outside it, in one jump as before.
        const inProbe = probe && now >= probe.from && now < probe.to;
        let step = target - now;
        if (inProbe) step = Math.min(IMAGE_MS, step);
        else if (probe && probe.from > now && probe.from < target) step = probe.from - now;
        await page.clock.runFor(step);
        now += step;
        if (inProbe) {
          const phase = await page.evaluate(() => (window.RowingAnimation && window.RowingAnimation._internals) ? window.RowingAnimation._internals.ghostPhase() : null);
          ghostSamples.push([now, phase]);
        }
      }
      if (due) { await due.run(); await sleep(SETTLE_MS); continue; }
      if (now >= t) return;
    }
  }

  for (const s of steps) {
    await advanceTo(s.dt);
    if (s.kind === 'draw') { await page.evaluate((on) => { window.__replayDraw = on; }, s.on); continue; }
    if (s.kind === 'shot') {
      // The screen as the rower saw it, settled: a page inside the screen (the
      // home) has loaded and been answered - not caught half way.
      for (let i = 0; i < 4; i++) { await sleep(120); await advanceTo(now); }
      fs.mkdirSync(path.dirname(s.file), { recursive: true });
      await page.screenshot({ path: s.file });
      // Where the scene says the koi is (the shader's uniforms: x counts from the
      // screen's left, the boat sits at 0.5), when it is the real scene that is drawn.
      const koi = await page.evaluate(() => {
        const r = window.RowingAnimation && window.RowingAnimation._internals;
        if (!r || !r.fishOn) return null;
        return { on: r.fishOn(), fishX: r.fishX(), hold: r.fishHold(), fade: r.fishFade() };
      });
      shotsTaken.push({ at: s.dt, file: s.file, koi });
      continue;
    }
    const err = await page.evaluate((s) => {
      try {
        if (s.kind === 'frame') window.onFtmsData(s.csv);
        else if (s.kind === 'native') window.handleAppResponse(JSON.stringify(s.msg));
        else if (s.kind === 'ghost') { window.ghostProfile = s.profile; window.setGhostProfile(s.profile); }
        else if (s.kind === 'count') window.setSessionCount(s.n);
        else if (s.kind === 'knownSpeed') window.setKnownSpeedForRun(s.mps);
        else if (s.kind === 'tap') {
          // What the rower typed is not in the capture (never recorded): give a
          // form something to read at the moment it is submitted.
          document.querySelectorAll('input').forEach((i) => { if (!i.value && i.offsetParent) i.value = 'replay'; });
          const el = document.querySelector(s.path);
          if (!el) return 'tap target not found: ' + s.path;
          // A real click event, where the rower's finger was: it bubbles to the
          // handler as theirs did, and it works on any element (an icon inside
          // a tile is an SVG node, which has no click() method).
          el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: s.x, clientY: s.y }));
        }
        return null;
      } catch (e) { return String(e && e.stack || e); }
    }, s);
    if (err) errors.push({ dt: s.dt, message: err });
    await sleep(SETTLE_MS);
  }

  // Let the end play out: the watchdog's pause comes seconds after the last frame.
  const lastEvent = cap.events.reduce((m, e) => Math.max(m, e[0]), 0);
  await advanceTo(Math.max(now, lastEvent) + 1000);

  const raw = await page.evaluate(() => window.__replayMarks);
  if (!Array.isArray(raw)) {
    // The page was reloaded or navigated away under the replay: what it had
    // recorded went with it.
    throw new Error('the page lost the replay state - it navigated: ' + JSON.stringify(navigations) + ', now at ' + page.url());
  }
  return { events: raw.map((e) => [e[0] - cap.t0, e[1], e[2]]), errors, steps: steps.length, shots: shotsTaken, ghost: ghostSamples };
}

// -- the command line ---------------------------------------------------

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

async function main() {
  const file = process.argv.slice(2).find((a) => a.endsWith('.json'));
  if (!file) throw new Error('usage: node dev/replay_capture.js captures/<id>.json [--shots 20,60] [--render-mode phases|webgl] [--headed]');
  const cap = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (cap.format !== 'xesync-capture/1') throw new Error('not a capture file: ' + file);
  if (!cap.events.some((e) => e[1] === 'boot')) {
    throw new Error('this capture starts at the rower\'s connection, not at the launch of the app: it holds the frames but ' +
      'not the taps and screens, so it cannot be replayed. Capture again with the current build.');
  }
  if (cap.missing && cap.missing.length) console.warn('WARNING: parts ' + cap.missing.join(',') + ' never arrived - this is not the whole session');

  const { build } = require('../tests/e2e/build-app');
  const { spawn } = require('node:child_process');
  const { chromium } = require('@playwright/test');

  const renderMode = arg('--render-mode', 'phases');
  const port = arg('--port', '4191');
  const outDir = path.join(ROOT, 'tests', 'e2e', '.build', 'replay');
  // The address the app logged in to: the caches it keeps are scoped by it, so the
  // saved state only means anything under the same one. The API and the home page
  // are answered from the capture and from the repo; nothing is reached.
  const appServer = (cap.meta && cap.meta.apiBaseUrl) || 'http://replay.invalid';
  build(appServer, outDir, appServer + '/home.html', renderMode, true);

  const server = spawn(process.execPath, [path.join(ROOT, 'tests', 'e2e', 'static-server.js')],
    { env: Object.assign({}, process.env, { PORT: port, BUILD_DIR: outDir }), stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
  });

  const shotsDir = path.join(path.dirname(file), path.basename(file, '.json') + '-shots');
  const shots = String(arg('--shots', '')).split(',').filter(Boolean)
    .map((s) => ({ at: Math.round(parseFloat(s) * 1000), file: path.join(shotsDir, 't' + s + 's.png') }));

  // --chrome: the Chrome installed on this PC instead of Playwright's own Chromium,
  // which draws a WebGL scene on the CPU. Only worth it to watch the scene (--headed).
  const browser = await chromium.launch({
    headless: !process.argv.includes('--headed'),
    channel: process.argv.includes('--chrome') ? 'chrome' : undefined
  });
  try {
    // The phone's own screen, when the capture knows it: the scene is laid out
    // from it, and a visual bug depends on it.
    const s = cap.meta && cap.meta.screen;
    // --dpr 1 draws the scene at a ninth of the phone's pixels (it is 3x): much
    // lighter for the shader, the same layout.
    const dpr = parseFloat(arg('--dpr', s && s.dpr || 1));
    const context = await browser.newContext(s && s.w && s.h
      ? { viewport: { width: s.w, height: s.h }, deviceScaleFactor: dpr } : {});
    const page = await context.newPage();
    const pg = String(arg('--probe-ghost', '')).split(',').map(parseFloat);
    const probeGhost = pg.length === 2 && pg.every(isFinite) ? { from: pg[0] * 1000, to: pg[1] * 1000 } : undefined;
    const out = await replay(page, 'http://localhost:' + port, cap, { shots, probeGhost });
    const verdict = compare(cap.events, out.events);

    console.log(`replayed ${out.steps} inputs, ${out.events.length} decisions, ${out.errors.length} errors`);
    for (const e of koiEvents(out.events)) console.log(`  ${(e[0] / 1000).toFixed(1).padStart(8)} s  koi: ${e[1]}`);
    for (const e of out.errors) console.log('  ERROR' + (e.dt != null ? ' at ' + (e.dt / 1000).toFixed(1) + ' s' : '') + ': ' + e.message.split('\n')[0]);
    if (shots.length) console.log('screenshots in ' + shotsDir);
    if (out.ghost.length > 2) {
      // The ghost's stroke pose, image by image: how far it moves between two images.
      const steps = [];
      for (let i = 1; i < out.ghost.length; i++) {
        const d = out.ghost[i][1] - out.ghost[i - 1][1];
        steps.push(((d % 1) + 1) % 1);
      }
      const sorted = steps.slice().sort((a, b) => a - b);
      const changes = out.ghost.slice(1).filter((g, i) => g[1] !== out.ghost[i][1]).length;
      const seconds = (out.ghost[out.ghost.length - 1][0] - out.ghost[0][0]) / 1000;
      console.log(`  ghost, ${out.ghost.length} images over ${seconds.toFixed(1)} s: its pose changed in ${changes} of them (${(changes / seconds).toFixed(0)} a second); ` +
        `step between two images: median ${(sorted[sorted.length >> 1] * 360).toFixed(1)} degrees, largest ${(sorted[sorted.length - 1] * 360).toFixed(0)} degrees`);
    }
    for (const sh of out.shots) {
      if (sh.koi && sh.koi.on) console.log(`  ${(sh.at / 1000).toFixed(1).padStart(8)} s  koi: ${sh.koi.fishX.toFixed(3)} from the boat (0 = under it)  hold=${sh.koi.hold.toFixed(2)}`);
      else if (sh.koi) console.log(`  ${(sh.at / 1000).toFixed(1).padStart(8)} s  koi: not on the water`);
    }

    if (verdict.identical) {
      console.log(`SAME: the replay made the ${verdict.captured} decisions the app made live.`);
    } else {
      const d = verdict.firstDivergence;
      const show = (e) => (e ? `${label(e)} at ${(e[0] / 1000).toFixed(2)} s` : 'nothing');
      console.log(`DIFFERENT: captured ${verdict.captured} decisions, replayed ${verdict.replayed}.`);
      console.log(`  first divergence, decision #${d.index}: live ${show(d.captured)} / replay ${show(d.replayed)}`);
      process.exitCode = 2;
    }
  } finally {
    await browser.close();
    server.kill();
  }
}

if (require.main === module) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}

module.exports = { replay, compare, OUTPUTS, TOLERANCE_MS };
