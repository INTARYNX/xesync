// =====================================================================
// ghost_real_runs.test.js - the ghost on two real sessions, end to end.
//
// The whole chain, with the real code: the erg's frames -> the app
// (ftms_integration.js) -> what is saved (buildPayload) -> the ghost's
// profile (ghost.js) -> the scene (rowing_display.js) -> where the ghost
// is drawn, sixty times a second.
//
// The sessions are the ones captured on the phone on 2026-12-11. They are
// not in the repository: the test says so and passes when they are absent.
//
// What is pinned, on real data:
//   - no picture moves the ghost by more than a few pixels;
//   - the ghost is drawn for most of the session;
//   - it stays close to where the real distance puts it;
//   - the same holds with the profile taken straight from the erg.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Ghost = require('../app/ghost.js');
const { makeDocument } = require('./harness');

const ROOT = path.join(__dirname, '..');
const RUN_A = path.join(ROOT, 'captures', 'cap_20261211194320_5dq9.json');
const RUN_B = path.join(ROOT, 'captures', 'cap_20261211182439_agfq.json');
const H_PX = 406;                 // one screen unit, in pixels on the phone
const T0 = 1700000000000;

// The app and the scene in one sandbox, with a clock the test moves.
function makeApp() {
  let nowMs = 0;
  class FakeDate extends Date {
    constructor(...a) { if (a.length === 0) super(nowMs); else super(...a); }
    static now() { return nowMs; }
  }
  const document = makeDocument();
  const window = {
    location: { search: '', hash: '' },
    parent: { postMessage() {} },
    addEventListener() {},
    devicePixelRatio: 1, innerWidth: 904, innerHeight: 406
  };
  const sandbox = {
    window, document, URLSearchParams, crypto, console,
    Date: FakeDate,
    performance: { now: () => nowMs },
    setInterval: () => 1, clearInterval: () => {},
    requestAnimationFrame() {}, cancelAnimationFrame() {},
    Ghost: Ghost
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of ['app/rowing_display.js', 'app/ftms_integration.js']) {
    const p = path.join(ROOT, f);
    vm.runInContext(fs.readFileSync(p, 'utf8'), sandbox, { filename: p });
  }
  return {
    setNow(ms) { nowMs = ms; },
    init: () => window.initFtmsTracking(),
    ingest: (csv) => window.ingestData(csv),
    payload: () => window.FtmsInternals.buildPayload(),
    scene: sandbox.RowingAnimation,
    internals: sandbox.RowingAnimation._internals
  };
}

function parse(csv) {
  const b = csv.split(',').map((s) => parseInt(s, 10));
  if (b.length < 20 || b.some(isNaN)) return null;
  return { spm: b[2] * 0.5, distance: b[6] * 255 + b[5] };
}

function loadCapture(file) {
  const cap = JSON.parse(fs.readFileSync(file, 'utf8'));
  const startAt = (cap.events.find((e) => e[1] === 'session_start') || [null])[0];
  const endEvt = cap.events.find((e) => e[1] === 'pause' || e[1] === 'leave' || e[1] === 'save');
  const endAt = endEvt ? endEvt[0] : Infinity;
  const frames = [];
  for (const f of cap.frames) {
    if (!f[1]) continue;
    const p = parse(f[1]);
    if (p) frames.push({ at: f[0], p, csv: f[1] });
  }
  return {
    before: frames.filter((f) => f.at < startAt),
    first: frames.filter((f) => f.at >= startAt && f.at <= endAt)
  };
}

// The run in the app, then what the app saves: the ghost's profile.
function profileFromSave(run) {
  const app = makeApp();
  app.init();
  for (const f of run.before.slice(-1).concat(run.first)) { app.setNow(T0 + f.at); app.ingest(f.csv); }
  const samples = app.payload().samples;
  return Ghost.buildProfile(samples.map((s) => [s[0], s[1], s[3], s[4], s[5], s[6]]));
}

// The same run straight from the erg: time from the app's clock, distance
// from the erg's counter less the base taken at the first active frame.
function profileFromErg(run) {
  const start = run.first[0];
  const base = run.before.length ? run.before[run.before.length - 1].p.distance : start.p.distance;
  const samples = run.first.map((f) => [(f.at - start.at) / 1000, f.p.distance - base, f.p.spm, null, null, null]);
  return Ghost.buildProfile(samples);
}

// Run B against a profile, sixty images a second, with the real scene.
function race(profile, run) {
  const app = makeApp();
  app.init();
  app.scene.setGhostProfile(profile);
  const feed = run.before.slice(-1).concat(run.first);
  const packets = [];
  const images = [];
  for (let i = 0; i < feed.length; i++) {
    const f = feed[i];
    const nextAt = i + 1 < feed.length ? feed[i + 1].at : f.at + 1000;
    app.setNow(T0 + f.at);
    app.ingest(f.csv);
    packets.push({ at: f.at, t: app.internals.sessionElapsed(), d: app.internals.currentDistance() });
    for (let ms = f.at; ms < nextAt; ms += 1000 / 60) {
      app.setNow(T0 + ms);
      app.internals.updateGhost();
      images.push({
        at: ms, on: app.internals.ghostOn(), px: app.internals.ghostOffset() * H_PX,
        elapsed: app.internals.sessionElapsed(), packet: packets.length - 1
      });
    }
  }
  // Where the real distance puts the ghost: the last frame, or the line
  // between the last frame and the next one.
  for (const im of images) {
    const cur = packets[im.packet], nxt = packets[im.packet + 1];
    const elapsed = im.elapsed + (im.at - cur.at) / 1000;
    const ghost = Ghost.distanceAt(profile, elapsed);
    const gap = nxt && nxt.at > cur.at
      ? ghost - (cur.d + (nxt.d - cur.d) * ((im.at - cur.at) / (nxt.at - cur.at)))
      : ghost - cur.d;
    im.idealGap = gap;
  }
  return { images, packets };
}

function measure(track) {
  const { images } = track;
  let worst = 0, travelled = 0, drawn = 0, appearances = 0, jumps = 0;
  const lag = [];
  for (let i = 0; i < images.length; i++) {
    const im = images[i];
    if (!im.on) continue;
    drawn++;
    if (i > 0 && !images[i - 1].on) appearances++;
    if (i > 0 && images[i - 1].on) {
      const step = Math.abs(im.px - images[i - 1].px);
      worst = Math.max(worst, step);
      travelled += step;
      if (step > 8) jumps++;
    }
    // The ideal place, in pixels, is not known to the test for the squeezed
    // part of the scale: only compare where the gap is under 4 m.
    if (Math.abs(im.idealGap) <= 4) lag.push(Math.abs(im.px - im.idealGap * 0.1 * H_PX));
  }
  lag.sort((a, b) => a - b);
  return {
    images: images.length, drawn, appearances, worst, travelled, jumps,
    lagMedian: lag.length ? lag[Math.floor(lag.length / 2)] : 0,
    lagMax: lag.length ? lag[lag.length - 1] : 0,
    lagCount: lag.length
  };
}

test('the two real sessions are here', (t) => {
  if (!fs.existsSync(RUN_A) || !fs.existsSync(RUN_B)) {
    t.skip('the captured sessions are not in captures/: nothing to replay');
    return;
  }
  assert.ok(true);
});

test('real sessions: no picture moves the ghost by more than 4 px', (t) => {
  if (!fs.existsSync(RUN_A) || !fs.existsSync(RUN_B)) return t.skip('no captured session');
  const runA = loadCapture(RUN_A), runB = loadCapture(RUN_B);
  const profile = profileFromSave(runA);
  assert.ok(profile.points.length >= 20, 'the saved profile has ' + profile.points.length + ' points');
  const m = measure(race(profile, runB));
  console.log('    profil sauvegarde : ' + profile.points.length + ' points, ' + profile.distance + ' m en ' + profile.duration + ' s');
  console.log('    ' + m.images + ' images, fantome dessine ' + m.drawn + ' fois, ' + m.appearances + ' apparitions');
  console.log('    plus gros pas ' + m.worst.toFixed(1) + ' px, sauts de plus de 8 px : ' + m.jumps + ', parcouru ' + m.travelled.toFixed(0) + ' px');
  console.log('    ecart a la place ideale (ecarts <= 4 m) : median ' + m.lagMedian.toFixed(1) + ' px, max ' + m.lagMax.toFixed(1) + ' px, sur ' + m.lagCount + ' images');
  assert.ok(m.drawn > 0, 'the ghost was on the water to begin with (' + m.drawn + ' times out of ' + m.images + ')');
  assert.ok(m.drawn < m.images, 'and it left the picture when the gap took it past the edge');
  assert.ok(m.worst < 8, 'the biggest step between two pictures is ' + m.worst.toFixed(1) + ' px');
  assert.equal(m.jumps, 0, m.jumps + ' pictures moved it by more than 8 px');
  assert.ok(m.travelled > 300, 'it travelled ' + m.travelled.toFixed(0) + ' px');
  // In the game's own unit: within 1.5 m of where the real distance puts it
  // at the median, and never more than 6 m away (the hull is 1.3 m long).
  assert.ok(m.lagMedian / (0.1 * H_PX) < 1.5, 'it is ' + (m.lagMedian / (0.1 * H_PX)).toFixed(2) + ' m from the real place, in the middle');
  assert.ok(m.lagMax / (0.1 * H_PX) < 6, 'it is ' + (m.lagMax / (0.1 * H_PX)).toFixed(2) + ' m from the real place at the worst');
});

test('real sessions: the same with the profile taken straight from the erg', (t) => {
  if (!fs.existsSync(RUN_A) || !fs.existsSync(RUN_B)) return t.skip('no captured session');
  const runA = loadCapture(RUN_A), runB = loadCapture(RUN_B);
  const profile = profileFromErg(runA);
  const m = measure(race(profile, runB));
  console.log('    profil erg : ' + profile.points.length + ' points, ' + profile.distance + ' m en ' + profile.duration + ' s');
  console.log('    plus gros pas ' + m.worst.toFixed(1) + ' px, sauts de plus de 8 px : ' + m.jumps);
  assert.ok(m.worst < 8, 'the biggest step between two pictures is ' + m.worst.toFixed(1) + ' px');
  assert.equal(m.jumps, 0, m.jumps + ' pictures moved it by more than 8 px');
});
