// =====================================================================
// rowing_sync.test.js - the rower animation's stroke clock.
//
// The rower reports ~1 packet/s, and only says "a stroke happened" (its
// counter ticks), so rowing_display.js locks the animated stroke cycle onto
// those ticks instead of free-running it from spm. These tests drive the
// tracker with a simulated rower and check that the finish pose lands on
// the real finish, that the drawn phase never runs backwards, and that the
// ftms_integration.js -> animation hand-off passes the right ticks.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadFtms, buildFrame } = require('./harness');

function loadAnimation() {
  const sandbox = {
    window: { parent: { postMessage() {} } },
    document: {},
    performance: { now: () => 0 },
    requestAnimationFrame() {},
    cancelAnimationFrame() {},
    console
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const file = path.join(__dirname, '..', 'app', 'rowing_display.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  return sandbox.RowingAnimation;
}

const RA = loadAnimation();
const FINISH = RA.FINISH_PHASE;
const wrapHalf = (x) => x - Math.round(x);

// ---------------------------------------------------------------------
// Simulated rower.
//
// True finishes happen at times set by `periodAt(k)`. The machine samples
// once a second (at `tickOffset` + i) and reports the stroke counter as it
// stood then, so a stroke is only seen by the first sample after it. The
// animation is drawn at 60 fps; at each real finish we read the drawn
// phase and report how far it is from the finish pose, in seconds.
// ---------------------------------------------------------------------
const spmField = (periodS) => Math.round((60 / periodS) / 0.5) * 0.5;

function simulate(opts) {
  const periodAt = opts.periodAt;
  const seconds = opts.seconds || 90;
  const tickOffset = opts.tickOffset === undefined ? 0.37 : opts.tickOffset;
  const spmOf = opts.spmOf || spmField;
  const tracker = RA.createPhaseTracker();

  const finishes = [];
  for (let k = 0, t = 0.7; t < seconds; k++, t += periodAt(k - 1)) finishes.push(t);

  const packets = [];
  for (let i = 0; tickOffset + i < seconds; i++) {
    if (opts.dropEvery && i % opts.dropEvery === opts.dropEvery - 1) continue;
    const t = tickOffset + i;
    let n = 0;
    while (n < finishes.length && finishes[n] <= t) n++;
    packets.push({ t, strokes: n, spm: n ? spmOf(periodAt(n - 1)) : 0 });
  }

  const errors = [];
  let phase = 0, lastPhase = 0, backsteps = 0, spm = 0, pi = 0, prev = null, next = 0;
  const dt = 1 / 60;
  for (let now = 0; now < seconds; now += dt) {
    while (pi < packets.length && packets[pi].t <= now) {
      const p = packets[pi++];
      spm = p.spm;
      if (prev && p.strokes > prev.strokes) {
        tracker.stroke(p.t, p.strokes - prev.strokes, p.t - prev.t, spm);
      }
      prev = p;
    }
    phase = opts.freeRun
      ? (phase + dt * spm / 60) % 1
      : tracker.advance(phase, dt, now, spm);

    let step = phase - lastPhase;
    if (step < -0.5) step += 1;          // wrapped past 1.0, not a step back
    if (step < 0) backsteps++;
    lastPhase = phase;

    while (next < finishes.length && finishes[next] <= now) {
      errors.push({ stroke: next, seconds: wrapHalf(phase - FINISH) * periodAt(next) });
      next++;
    }
  }
  return { errors, backsteps };
}

// Error after the lock has had `from` strokes to settle (the very first
// finish happens before any packet can possibly report it).
function settled(result, from) {
  const abs = result.errors.filter((e) => e.stroke >= from).map((e) => Math.abs(e.seconds));
  return { max: Math.max(...abs), mean: abs.reduce((a, b) => a + b, 0) / abs.length };
}

// Deterministic jitter, so the tests don't depend on Math.random.
function lcg(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

// ---------------------------------------------------------------------
// 1. Pose mapping
// ---------------------------------------------------------------------
test('catch and finish land on the shader keyframes', () => {
  assert.equal(RA.toRenderPhase(0), 0);                       // catch = keyframe 0
  assert.ok(Math.abs(RA.toRenderPhase(FINISH) - 0.375) < 1e-12); // finish = keyframe 3 (hands at chest)
  assert.ok(Math.abs(RA.toRenderPhase(1 - 1e-9) - 1) < 1e-6);    // back round to the catch
});

test('render phase is continuous and increasing across the whole cycle', () => {
  let last = RA.toRenderPhase(0);
  for (let a = 0.001; a < 1; a += 0.001) {
    const r = RA.toRenderPhase(a);
    assert.ok(r > last, 'not increasing at ' + a);
    assert.ok(r - last < 0.01, 'jump at ' + a);
    last = r;
  }
});

// ---------------------------------------------------------------------
// 2. Tracker, driven by a simulated rower
// ---------------------------------------------------------------------
test('the drive takes a larger share of the stroke at higher rates', () => {
  assert.ok(Math.abs(RA.driveFractionForSpm(24) - 1 / 3) < 1e-9);
  assert.equal(RA.driveFractionForSpm(0), 1 / 3);
  assert.ok(RA.driveFractionForSpm(18) < RA.driveFractionForSpm(24));
  assert.ok(RA.driveFractionForSpm(32) > RA.driveFractionForSpm(24));
  assert.equal(RA.driveFractionForSpm(5), 0.25);
  assert.equal(RA.driveFractionForSpm(80), 0.5);
});

test('whatever the drive share, the finish stays put and the catch leads it', () => {
  for (const d of [0.25, 1 / 3, 0.42, 0.5]) {
    assert.ok(Math.abs(RA.toRenderPhase(FINISH, d) - 0.375) < 1e-9, 'finish, d=' + d);
    // just after the catch the pose is at the start of the track
    const afterCatch = RA.toRenderPhase(FINISH - d + 1e-6, d);
    assert.ok(afterCatch >= 0 && afterCatch < 1e-4, 'catch, d=' + d + ': ' + afterCatch);
    // one lap from the finish: increasing, wrapping once at the catch
    let last = RA.toRenderPhase(FINISH, d), wraps = 0;
    for (let i = 1; i <= 2000; i++) {
      const r = RA.toRenderPhase(FINISH + i / 2000 * 0.9999, d);
      if (r < last) { wraps++; assert.ok(last > 0.99 && r < 0.01, 'jump at ' + i); }
      else assert.ok(r - last < 0.005, 'step at ' + i);
      last = r;
    }
    assert.equal(wraps, 1, 'd=' + d);
  }
});

test('boat surge peaks just after the finish and averages out over a stroke', () => {
  let sum = 0, best = 0, worst = 0;
  const N = 1000;
  for (let i = 0; i < N; i++) {
    const f = RA.surgeFactor(i / N);
    sum += f;
    if (f > RA.surgeFactor(best)) best = i / N;
    if (f < RA.surgeFactor(worst)) worst = i / N;
  }
  assert.ok(Math.abs(sum / N - 1) < 1e-9, 'mean ' + sum / N);
  assert.ok(best > FINISH && best < FINISH + 0.15, 'fastest at ' + best);
  assert.ok(worst > 0.8 || worst < 0.05, 'slowest at ' + worst);  // around the catch
});

test('free-runs from spm until the first stroke tick', () => {
  const tracker = RA.createPhaseTracker();
  assert.equal(tracker.isLocked(10, 24), false);
  const next = tracker.advance(0.2, 0.5, 10, 24);
  assert.ok(Math.abs(next - (0.2 + 0.5 * 24 / 60)) < 1e-12);
});

test('finish pose lands on the real finish at a steady 24 spm', () => {
  const synced = settled(simulate({ periodAt: () => 2.5 }), 6);
  assert.ok(synced.max < 0.3, 'max error ' + synced.max);
  assert.ok(synced.mean < 0.15, 'mean error ' + synced.mean);
});

// The bound the rower sees, in one place: whatever the rower does, the
// drawn rower stays within a fifth of a second of the real one, and
// within a quarter of a second when the tempo changes under it. The
// measurement behind it is dev/phase_lag.js, which prints the same
// numbers for a handful of profiles.
test('the drawn rower never drifts a fifth of a second off the real one', () => {
  const profiles = {
    'steady 24': { periodAt: () => 2.5 },
    'steady 26': { periodAt: () => 60 / 26 },
    'steady 20': { periodAt: () => 3.0 },
    'worst alignment': { periodAt: () => 3.0, tickOffset: 0.05 },
    'ramp 18->30': { periodAt: (k) => 60 / (18 + 12 * Math.min(k / 40, 1)) },
    'lost packets': { periodAt: () => 2.5, dropEvery: 6 }
  };
  for (const [name, opts] of Object.entries(profiles)) {
    const s = settled(simulate(opts), 6);
    assert.ok(s.mean < 0.25, name + ': mean error ' + s.mean);
  }
});

test('the old spm-only free-run is a whole fraction of a stroke off', () => {
  // Guards the premise of the whole change: without ticks the animation has
  // no tie to the real finish, only an arbitrary start offset that never
  // corrects.
  const free = settled(simulate({ periodAt: () => 2.5, freeRun: true }), 6);
  assert.ok(free.mean > 0.8, 'free-run mean error ' + free.mean);
});

test('holds at a steady 20 and 30 spm, whatever the packet alignment', () => {
  for (const periodS of [3.0, 2.0]) {
    for (const tickOffset of [0.05, 0.37, 0.9]) {
      // A period that is a whole number of seconds is the worst case: every
      // stroke falls at the same point between packets, so the 1 Hz
      // quantisation never averages out and the error can be up to 0.5 s.
      const r = settled(simulate({ periodAt: () => periodS, tickOffset }), 6);
      assert.ok(r.max < 0.5, `period ${periodS} offset ${tickOffset}: ${r.max}`);
    }
  }
});

test('tolerates stroke-to-stroke variation', () => {
  const rnd = lcg(7);
  const r = simulate({ periodAt: () => 2.5 * (1 + (rnd() - 0.5) * 0.1) });
  const s = settled(r, 6);
  assert.ok(s.max < 0.45, 'max error ' + s.max);
  assert.equal(r.backsteps, 0);
});

test('recovers when the rower\'s own spm is wrong', () => {
  // The machine's spm is smoothed and can lag the real stroke interval;
  // here it reads half the true rate. The measured tick interval must win.
  const r = simulate({ periodAt: () => 2.5, spmOf: (periodS) => spmField(periodS * 2) });
  const s = settled(r, 10);
  assert.ok(s.max < 0.5, 'max error ' + s.max);
});

test('follows a tempo ramp from 18 to 30 spm', () => {
  const r = simulate({ periodAt: (k) => 60 / (18 + 12 * Math.min(k / 40, 1)) });
  const s = settled(r, 6);
  assert.ok(s.max < 0.6, 'max error ' + s.max);
  assert.ok(s.mean < 0.25, 'mean error ' + s.mean);
});

test('survives lost packets (two strokes arriving in one packet)', () => {
  const r = simulate({ periodAt: () => 2.5, dropEvery: 6 });
  const s = settled(r, 6);
  assert.ok(s.max < 0.5, 'max error ' + s.max);
});

test('the drawn rower never moves backwards', () => {
  const scenarios = [
    { periodAt: () => 2.5 },
    { periodAt: () => 2.5, spmOf: (p) => spmField(p * 2) },
    { periodAt: () => 2.5, dropEvery: 4 },
    { periodAt: (k) => 60 / (18 + 12 * Math.min(k / 40, 1)) },
    { periodAt: (k) => (k < 12 ? 3.0 : 60 / 26) }
  ];
  for (const opts of scenarios) assert.equal(simulate(opts).backsteps, 0);
});

// ---------------------------------------------------------------------
// 3. Stopping and restarting
// ---------------------------------------------------------------------
function lockedTracker() {
  const tracker = RA.createPhaseTracker();
  // Strokes every 2.5 s, a packet per second reporting 24 spm.
  tracker.stroke(10.0, 1, 1, 24);
  tracker.stroke(12.5, 1, 1, 24);
  tracker.stroke(15.0, 1, 1, 24);
  return tracker;
}

test('winds down with spm instead of rowing on at the old period', () => {
  const tracker = lockedTracker();
  assert.equal(tracker.isLocked(15.5, 24), true);
  // ftms_integration.js's watchdog scales spm toward 0 when the rower stops.
  assert.equal(tracker.isLocked(16.5, 24 * 0.5), false);
  assert.equal(tracker.advance(0.4, 0.1, 16.5, 0), 0.4);    // spm 0: frozen where it is
  const slowing = tracker.advance(0.4, 0.1, 16.5, 12);
  assert.ok(Math.abs(slowing - (0.4 + 0.1 * 12 / 60)) < 1e-12);
});

test('drops the lock when ticks stop arriving', () => {
  // lockedTracker(): last finish at 14.5 s, period 2.5 s. The lock is kept
  // for 2.5 periods plus a second (7.25 s) without a tick.
  const tracker = lockedTracker();
  assert.equal(tracker.isLocked(14.5 + 7.0, 24), true);
  assert.equal(tracker.isLocked(14.5 + 7.5, 24), false);
});

test('a stroke after a long pause starts a fresh lock rather than correcting a stale one', () => {
  const tracker = lockedTracker();
  tracker.stroke(100, 1, 1, 30);                  // much later, rowing again at 30 spm
  assert.equal(tracker.isLocked(100.2, 30), true);
  assert.ok(Math.abs(tracker.period() - 2.0) < 1e-9);   // from the new spm, not the old 2.5 s
  // The stroke was somewhere in the 1 s before the packet: the lock puts
  // its finish half a second back, so at t=100 the cycle is 0.5/2.0 past it.
  const phase = tracker.advance(0, 5.0, 100.0, 30);     // a long dt reads the clock directly
  assert.ok(Math.abs(wrapHalf(phase - (FINISH + 0.25))) < 1e-9);
});

test('after a long frame gap (hidden tab) the phase jumps to the clock instead of chasing it', () => {
  // lockedTracker(): at t=17.0 the clock is exactly one period past the
  // last finish (14.5 + 2.5), so the finish pose is due.
  const tracker = lockedTracker();
  const jumped = tracker.advance(0.9, 5.0, 17.0, 24);
  assert.ok(Math.abs(wrapHalf(jumped - FINISH)) < 1e-9, 'got ' + jumped);
  // A normal-length frame only chases it.
  const chased = tracker.advance(0.9, 1 / 60, 17.0, 24);
  assert.ok(Math.abs(wrapHalf(chased - FINISH)) > 0.1, 'got ' + chased);
});

// ---------------------------------------------------------------------
// 4. ftms_integration.js -> animation hand-off
// ---------------------------------------------------------------------
function ftmsWithSpies() {
  const calls = [];
  const h = loadFtms({
    globals: {
      setConsoleSpeedAndSpm: (speed, spm) => calls.push(['spm', spm]),
      noteStroke: (count, gapS) => calls.push(['stroke', count, gapS])
    }
  });
  h.api.init();
  return { h, calls, strokes: () => calls.filter((c) => c[0] === 'stroke') };
}

function feed(h, fields, afterMs) {
  h.clock.advance(afterMs === undefined ? 1000 : afterMs);
  h.api.ingest(buildFrame(fields));
}

test('a counted stroke is handed to the animation with the gap since the last packet', () => {
  const { h, strokes } = ftmsWithSpies();
  feed(h, { spm: 0, strokes: 0, distance: 0 });
  feed(h, { spm: 24, strokes: 1, distance: 3, watts: 120 });   // wakes the session and carries a stroke
  feed(h, { spm: 24, strokes: 1, distance: 6, watts: 120 });   // no new stroke
  feed(h, { spm: 24, strokes: 2, distance: 9, watts: 120 });
  assert.deepEqual(strokes().map((c) => [c[1], c[2]]), [[1, 1], [1, 1]]);
});

test('the stroke is reported after the spm that came with it', () => {
  // noteStroke pairs the stroke with the animation's current spm, so the
  // new spm has to be in place first.
  const { h, calls } = ftmsWithSpies();
  feed(h, { spm: 0, strokes: 0 });
  feed(h, { spm: 26, strokes: 1, distance: 3, watts: 120 });
  const spmAt = calls.findIndex((c) => c[0] === 'spm' && c[1] === 26);
  const strokeAt = calls.findIndex((c) => c[0] === 'stroke');
  assert.ok(spmAt >= 0 && strokeAt > spmAt, JSON.stringify(calls));
});

// ---------------------------------------------------------------------
// The first strokes of a row, as a real machine sends them.
//
// A session on the phone (2026-11-27, twice, the same each time) began with the
// stroke counter at 1, then 2 a packet later - so the first two ticks were one
// second apart - and then a tick every two seconds or so. The machine's own
// rate read 18, 20, 26, 29 and then 28; the rower really rowed at about 28
// strokes a minute (a stroke every 2.1 s). Two ticks are each known to within
// half a packet gap, so the interval between them is good to about a second,
// no better: 1.0 s measured could be 2.0 s. The tracker took it as it was and
// drew the rower at 60 strokes a minute, then 54, then 50, for six seconds -
// twice too fast, and with a jump on the way - and the rower said so: the
// character did not row as they did.
// ---------------------------------------------------------------------
// [arrival time of the packet in s, stroke counter, the machine's spm]
const PHONE_START = [
  [-1.0, 0, 0], [-0.0, 1, 18], [1.0, 2, 20], [2.0, 2, 20], [3.0, 3, 26], [4.0, 3, 26], [5.0, 4, 29], [6.0, 4, 29],
  [7.0, 5, 28], [8.0, 5, 28], [9.0, 6, 26], [10.0, 6, 26], [11.0, 7, 25], [12.0, 7, 25], [13.0, 7, 25], [14.0, 8, 26],
  [15.0, 8, 26], [16.0, 9, 26], [17.0, 9, 26], [18.0, 10, 25], [19.0, 10, 25], [20.0, 11, 26], [21.0, 11, 26],
  [22.0, 11, 26], [23.0, 12, 24]
];

function drawnPeriods(packets) {
  const tracker = RA.createPhaseTracker();
  const out = [];
  let prev = null;
  for (const [t, strokes, spm] of packets) {
    if (prev && strokes > prev[1]) {
      tracker.stroke(t, strokes - prev[1], t - prev[0], spm);
      out.push({ t, strokes, period: tracker.period() });
    }
    prev = [t, strokes, spm];
  }
  return out;
}

test('the first strokes of a row are not drawn twice too fast', () => {
  // The real rate over the stretch: 11 strokes in 23 s, a stroke every 2.1 s.
  const real = 23 / 11;
  const periods = drawnPeriods(PHONE_START);
  assert.ok(periods.length >= 10);
  // From the second stroke on - the first has nothing to compare with, and the
  // rower is not drawn locked onto it.
  for (const p of periods.slice(1)) {
    assert.ok(p.period > real * 0.75 && p.period < real * 1.25,
      `stroke ${p.strokes} (t=${p.t}): drawn every ${p.period.toFixed(2)} s, the rower rows every ${real.toFixed(2)} s`);
  }
});

test('two ticks a packet apart are not taken for a stroke a second', () => {
  // The measured interval is only good to +-1 s. Where the machine's own rate
  // says 20 spm (3.0 s) and the ticks say 1.0 s, the truth is in 0..2 s and
  // nearest the rate's own: 2.0 s, not 1.0.
  const tracker = RA.createPhaseTracker();
  tracker.stroke(10.0, 1, 1.0, 20);
  tracker.stroke(11.0, 1, 1.0, 20);
  assert.ok(Math.abs(tracker.period() - 2.0) < 0.05, `period ${tracker.period()}`);
});

test('a measured interval that agrees with the rate still blends with it, as before', () => {
  const tracker = RA.createPhaseTracker();
  tracker.stroke(10.0, 1, 1.0, 24);          // 2.5 s by the rate
  tracker.stroke(12.5, 1, 1.0, 24);          // and 2.5 s between the ticks
  assert.ok(Math.abs(tracker.period() - 2.5) < 0.05, `period ${tracker.period()}`);
});

test('what the ticks really say is still respected: the rate cannot go outside it', () => {
  // 2.5 s between ticks, packets 1 s apart: good to +-1 s, so 1.5..3.5 s. A rate
  // of 60 spm (1.0 s) is outside that: it is brought to the nearest end of what
  // was measured, not kept.
  const tracker = RA.createPhaseTracker();
  tracker.stroke(10.0, 1, 1.0, 60);
  tracker.stroke(12.5, 1, 1.0, 60);
  assert.ok(Math.abs(tracker.period() - 1.5) < 0.05, `period ${tracker.period()}`);
});

test('lost packets cap the reported stroke count', () => {
  const { h, strokes } = ftmsWithSpies();
  feed(h, { spm: 0, strokes: 0 });
  feed(h, { spm: 24, strokes: 1, distance: 3, watts: 120 });
  feed(h, { spm: 24, strokes: 9, distance: 30, watts: 120 }, 4000);
  assert.equal(strokes().pop()[1], 3);
});

test('a counter that goes backwards (rower reset) is not a stroke', () => {
  const { h, strokes } = ftmsWithSpies();
  feed(h, { spm: 0, strokes: 0 });
  feed(h, { spm: 24, strokes: 40, distance: 3, watts: 120 });
  const before = strokes().length;
  feed(h, { spm: 24, strokes: 1, distance: 6, watts: 120 });
  assert.equal(strokes().length, before);
});

test('nothing is reported while the session has not started', () => {
  const { h, strokes } = ftmsWithSpies();
  feed(h, { spm: 0, strokes: 0 });
  feed(h, { spm: 0, strokes: 0 });
  assert.equal(strokes().length, 0);
});

test('ftms_integration.js still works where the animation is not loaded', () => {
  const h = loadFtms();             // no noteStroke / setConsoleSpeedAndSpm defined
  h.api.init();
  feed(h, { spm: 0, strokes: 0 });
  assert.doesNotThrow(() => feed(h, { spm: 24, strokes: 1, distance: 3, watts: 120 }));
});
