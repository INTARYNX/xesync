// =====================================================================
// koi_station.test.js - where the koi waits, and what the hold does to it.
//
// A real session (2026-11-27, replayed with the real scene) showed the koi
// swimming in from the right and being UNDER the boat three seconds later,
// for the rest of her time, almost hidden by the hull and the oar. Her
// station was 0.02 ahead of the boat - under the hull - and the hold moves
// her from her station to the boat (FISH_CATCH_X = 0): from 0.02 to 0 there is
// nothing to watch come in.
//
// The rules worth pinning:
//   - her station is clear of the boat's hull, where she can be followed;
//   - on a screen too narrow for it, she keeps inside the frame;
//   - the hold still brings her in: the station is far enough from the boat
//     for the approach to be seen.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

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

// The boat's hull, in scene units, half-length: measured on the 904x406 scene
// (the shell spans about 320 px of a screen whose height is 406 px).
const HULL_HALF_LENGTH = 0.4;

test('the koi waits clear of the boat\'s hull, not under it', () => {
  const a = loadAnimation()._internals;
  const station = a.stationFor(904 / 406);
  assert.ok(station > HULL_HALF_LENGTH,
    `her station (${station}) has to be past the bow (${HULL_HALF_LENGTH}) or she is hidden by the hull`);
  assert.ok(station > 0.25, 'and far enough from the boat for the approach to be seen');
});

test('on a screen too narrow for it, her station stays inside the frame', () => {
  const a = loadAnimation()._internals;
  for (const aspect of [2.4, 2.23, 1.78, 1.5, 1.2, 1.0]) {
    const station = a.stationFor(aspect);
    // The right edge of the scene, in the same units, is half the aspect.
    assert.ok(station < aspect * 0.5, `at aspect ${aspect} she is on screen (${station})`);
    assert.ok(station > 0, `and ahead of the boat, not behind it (${station})`);
  }
  // A narrower screen never puts her further out than a wider one.
  assert.ok(a.stationFor(1.0) <= a.stationFor(2.23));
});

test('the hold brings her from her station to the boat, in steps that can be seen', () => {
  const a = loadAnimation()._internals;
  const station = a.stationFor(904 / 406);
  // The scene's own rule: target = lerp(station, FISH_CATCH_X (0), hold).
  const at = (hold) => station * (1 - hold);
  // A quarter of the hold (about 4 s of chain) moves her by at least a tenth of a screen height.
  assert.ok(at(0) - at(0.25) >= 0.1, 'a quarter of the hold is a visible step');
  assert.equal(at(1), 0, 'caught: the boat has reached her');
});

test('the scene exposes the station it uses', () => {
  const a = loadAnimation()._internals;
  assert.equal(typeof a.FISH_STATION_X, 'number');
  assert.equal(a.FISH_X, undefined, 'the old under-the-hull constant is gone');
});

// -- how fast she swims ----------------------------------------------------------
// The koi is something to CATCH UP with. Her entrance used to be a plain easing
// (a fixed share of the distance a second), so from the screen's edge to her station
// it took about two seconds: she rushed at the boat, and there was nothing to chase.

test('she swims in at a speed that can be followed, not in two seconds', () => {
  const a = loadAnimation()._internals;
  const station = a.stationFor(904 / 406);
  const edge = a.outOfSightX(904 / 406);          // where she surfaces: out of sight, past the frame
  let x = edge, t = 0, farthest = 0;
  for (; t < 30; t += 1 / 60) {
    const next = a.fishStep(x, station, 1 / 60);
    farthest = Math.max(farthest, Math.abs(next - x) * 60);   // units a second, this image
    x = next;
    if (Math.abs(x - station) < 0.05) break;
  }
  assert.ok(farthest <= a.FISH_SWIM_SPEED * 1.001, `never faster than her top speed (${farthest.toFixed(3)} a second)`);
  assert.ok(t >= 3.5, `the crossing takes several seconds (${t.toFixed(1)} s); the old easing took 1.4`);
});

test('she is still eased: slower as she arrives', () => {
  const a = loadAnimation()._internals;
  // Far from her target she goes at top speed; close to it, the easing slows her.
  const far = a.fishStep(1.2, 0.5, 1 / 60) - 1.2;
  const near = a.fishStep(0.52, 0.5, 1 / 60) - 0.52;
  assert.ok(Math.abs(far) > Math.abs(near) * 3, 'slower near the target');
  assert.ok(a.fishStep(0.5, 0.5, 1 / 60) === 0.5, 'and still at the target');
});

test('following the hold, she is not faster than top speed either', () => {
  const a = loadAnimation()._internals;
  // A target that jumps (the hold was reset, the koi caught): she is carried, not teleported.
  const next = a.fishStep(0.6, 0.0, 1 / 60);
  assert.ok(0.6 - next <= a.FISH_SWIM_SPEED / 60 + 1e-9);
});

// -- where she swims for a given distance ------------------------------------------
// The game says how far ahead the koi is, as a share of where she surfaced (the
// `lead`); the scene puts her there. The boat gaining on her brings her in, the
// boat falling back lets her go - off the edge of the frame.

test('her place follows the distance: on her station, under the boat, and in between', () => {
  const a = loadAnimation()._internals;
  const aspect = 904 / 406;
  assert.equal(a.fishTargetFor(aspect, 1), a.stationFor(aspect), 'surfaced: on her station');
  assert.equal(a.fishTargetFor(aspect, 0), 0, 'caught: under the boat');
  const half = a.fishTargetFor(aspect, 0.5);
  assert.ok(Math.abs(half - a.stationFor(aspect) / 2) < 1e-9, 'half the distance, half way in');
});

test('the boat gaining on her brings her in, in proportion', () => {
  const a = loadAnimation()._internals;
  const aspect = 904 / 406;
  let last = Infinity;
  for (const lead of [1, 0.8, 0.6, 0.4, 0.2, 0]) {
    const x = a.fishTargetFor(aspect, lead);
    assert.ok(x < last, `at ${lead} she is closer than before`);
    last = x;
  }
});

test('the boat falling back lets her go, out of the frame', () => {
  const a = loadAnimation()._internals;
  const aspect = 904 / 406;
  const edge = aspect * 0.5 + 0.1;
  assert.ok(a.fishTargetFor(aspect, 1.2) > a.stationFor(aspect), 'further out than her station');
  assert.ok(a.fishTargetFor(aspect, 1.2) < edge, 'but still in the frame');
  assert.equal(a.fishTargetFor(aspect, 2), a.outOfSightX(aspect), 'then out of sight altogether (the game has her gone at 2)...');
  assert.equal(a.fishTargetFor(aspect, 3), a.outOfSightX(aspect), '...and no further');
});

test('a negative distance is not behind the boat', () => {
  const a = loadAnimation()._internals;
  assert.equal(a.fishTargetFor(904 / 406, -0.3), 0);
});

// -- out of sight means all of her --------------------------------------------
//
// The koi is not a dot: her tail reaches back, and the light around her
// further still. Parking her just past the frame's edge - which is what
// used to happen - left her tail on the water from the very moment she
// surfaced. The rower saw a tail at the edge of the screen, and then the
// whole of her arrived at once, as if by magic.

test('she is out of sight when she surfaces: not even her tail is on the water', () => {
  const a = loadAnimation()._internals;
  const aspect = 904 / 406;
  const right = aspect * 0.5;              // the frame's own right edge
  const out = a.outOfSightX(aspect);
  assert.ok(out > right + a.koiReach(),
    `she waits past the edge (${out.toFixed(3)} against ${right.toFixed(3)}), by her own length`);
  // Her tail is the last thing of her that can be seen.
  assert.ok(out - a.koiReach() > right,
    'and her tail is past the edge too: nothing of her is on the screen');
  // The frame is only as wide as its own height times the aspect: the whole
  // of her has to be past it.
  assert.ok(a.koiReach() > 0.2, 'she is long enough for this to matter');
});

test('she waits out of sight while the boat is far behind her, and swims in after that', () => {
  const a = loadAnimation()._internals;
  const aspect = 904 / 406;
  const out = a.outOfSightX(aspect);
  // Far ahead (the game says three times her station): she waits, out of sight.
  assert.equal(a.fishTargetFor(aspect, 3), out);
  // Coming closer: she comes in from there, and she is on the way.
  const near = a.fishTargetFor(aspect, 1.2);
  assert.ok(near < out && near > a.stationFor(aspect), 'on her way in');
  // Caught: under the boat.
  assert.equal(a.fishTargetFor(aspect, 0), 0);
});
