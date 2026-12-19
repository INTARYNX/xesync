// =====================================================================
// ghost_scale.test.js - the ghost is drawn where the gap says it is.
//
// The ghost is placed from the gap in metres, times a constant that turns
// metres into screen units (one unit is the height of the screen). At
// 0.0005 units a metre, the largest gap the scene ever draws (400 m) put
// the ghost 0.2 units from the middle of the player's boat - and the hull
// alone reaches 0.33 units each side. So the ghost could never be drawn
// outside the player's own hull, whatever the gap.
//
// The rules worth pinning:
//   - a gap of a few metres is a visible distance, longer than the hull;
//   - one metre is already a visible step;
//   - behind the player it goes the other way;
//   - the distance is the true one: a tenth of a unit a metre;
//   - past the edge of the picture, the ghost has left the screen.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadScene(keepStart) {
  const clock = { ms: 0 };
  const sandbox = {
    window: { parent: { postMessage() {} } },
    document: {},
    performance: { now: () => clock.ms },
    requestAnimationFrame() {},
    cancelAnimationFrame() {},
    Ghost: require('../app/ghost.js'),
    console
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const file = path.join(__dirname, '..', 'app', 'rowing_display.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  // These tests are about where the ghost is drawn for a given gap. The gentle
  // start, which holds it near the boat for the first seconds, has its own.
  const internals = sandbox.RowingAnimation._internals;
  if (!keepStart) internals.setGhostStart(0);
  return { scene: sandbox.RowingAnimation, internals, clock };
}

// A ghost that covers 4 m a second, from 0 to 600 s.
const PROFILE = {
  points: Array.from({ length: 121 }, (_, i) => ({ t: i * 5, d: i * 20, spm: 24, phase: i * 2 })),
  duration: 600,
  distance: 2400
};

// The player's phone, held sideways: one screen unit is the height, 406 px.
const SCREEN_H_PX = 406;
// The hull reaches this far each side of the middle of the boat.
const HULL_HALF_UNITS = 0.55 * 0.6;

// The scene at 10 s in, with the player gapM metres behind the ghost
// (negative: ahead of it).
function offsetFor(gapM) {
  const s = loadScene();
  s.scene.setGhostProfile(PROFILE);
  s.clock.ms = 10000;
  s.scene.setConsoleSpeedAndSpm(1, 24, 40 - gapM, 10);   // the ghost is at 40 m at 10 s
  s.internals.updateGhost();
  return { offset: s.internals.ghostOffset(), on: s.internals.ghostOn() };
}

test('six metres ahead is further than the hull: the ghost is not on the player', () => {
  const { offset, on } = offsetFor(6);
  assert.equal(on, 1, 'the ghost is drawn');
  const px = offset * SCREEN_H_PX;
  assert.ok(offset > HULL_HALF_UNITS * 1.5,
            'six metres puts the ghost ' + offset.toFixed(3) + ' units out, the hull reaches ' + HULL_HALF_UNITS.toFixed(3));
  assert.ok(px > 150, 'six metres is ' + px.toFixed(0) + ' px on a 406 px high screen');
});

test('one metre is already a visible step', () => {
  const { offset } = offsetFor(1);
  const px = offset * SCREEN_H_PX;
  assert.ok(px >= 30, 'one metre is ' + px.toFixed(0) + ' px, it must be seen at a glance');
});

test('behind the player, the ghost goes the other way', () => {
  const { offset, on } = offsetFor(-3);
  assert.equal(on, 1);
  assert.ok(offset < -0.2, 'three metres behind is ' + offset.toFixed(3) + ' units');
});

test('the ghost is drawn at the true distance: a tenth of a unit a metre', () => {
  const ahead = offsetFor(6);
  assert.equal(ahead.on, 1, 'the ghost is drawn');
  assert.ok(Math.abs(ahead.offset - 0.6) < 1e-9, 'six metres is ' + ahead.offset.toFixed(4) + ' units');
  const behind = offsetFor(-6);
  assert.equal(behind.on, 1);
  assert.ok(Math.abs(behind.offset + 0.6) < 1e-9, 'and the other way: ' + behind.offset.toFixed(4));
});

test('past the edge of the picture, the ghost has left the screen', () => {
  const { on } = offsetFor(16);            // 1.6 units: its own hull is out
  assert.equal(on, 0, 'a ghost 16 m ahead has left the picture');
});

test('the same behind the player', () => {
  const { on } = offsetFor(-16);
  assert.equal(on, 0, 'a ghost 16 m behind has left the picture');
});

test('at the edge of the picture it is fading out, not there all at once', () => {
  const { on } = offsetFor(14);            // 1.4 units: its hull is still in
  assert.ok(on > 0, 'a ghost 14 m ahead is still on the water');
  assert.ok(on < 1, 'but it is fading: ' + on);
});

test('it fades out picture after picture, and never in one go', () => {
  const alphas = [];
  for (const gap of [4, 6, 8, 10, 12, 14, 16]) alphas.push(offsetFor(gap).on);
  assert.equal(alphas[0], 1, 'four metres ahead it is all there');
  assert.equal(alphas[alphas.length - 1], 0, 'sixteen metres ahead it has gone');
  // There is a picture where it is half there: it does not go from one to
  // zero in a single frame - the water keeps its trace until the last of
  // it is gone.
  assert.ok(alphas.some((a) => a > 0.2 && a < 0.8),
            'it fades: ' + alphas.join(', '));
  for (let i = 1; i < alphas.length; i++) {
    assert.ok(alphas[i] <= alphas[i - 1], 'it only ever gets fainter: ' + alphas.join(', '));
  }
});

test('past the range the scene draws, there is no ghost', () => {
  const { on } = offsetFor(450);
  assert.equal(on, 0, 'a ghost 450 m ahead has left');
});

test('the gap still moves with the frames, at the new scale', () => {
  const s = loadScene();
  s.scene.setGhostProfile(PROFILE);
  s.clock.ms = 10000;
  s.scene.setConsoleSpeedAndSpm(1, 24, 36, 9);            // frame at 9 s, 36 m
  s.clock.ms = 11000;
  s.scene.setConsoleSpeedAndSpm(1, 24, 40, 10);           // frame at 10 s, 40 m: 4 m/s
  s.internals.updateGhost();
  const atFrame = s.internals.ghostOffset();
  s.clock.ms = 11500;
  s.internals.updateGhost();
  assert.ok(Math.abs(s.internals.ghostOffset() - atFrame) < 1e-9, 'both at 4 m/s: the gap holds');
});

// A recorded run is at speed from its first second, a rower is not: the ghost
// starts beside the boat and the gap opens to its true size.
function startOffsetAt(seconds) {
  const s = loadScene(true);
  s.scene.setGhostProfile(PROFILE);
  s.clock.ms = seconds * 1000;
  // The rower is 6 m behind the ghost, whatever the moment.
  s.scene.setConsoleSpeedAndSpm(1, 24, 4 * seconds - 6, seconds);
  s.internals.updateGhost();
  return s.internals.ghostOffset();
}

test('the ghost starts beside the boat and draws away gently', () => {
  const full = offsetFor(6).offset;
  assert.ok(startOffsetAt(2) < full * 0.05, 'at 2 s it is still alongside');
  assert.ok(startOffsetAt(15) > full * 0.3 && startOffsetAt(15) < full * 0.7, 'half way at 15 s');
  assert.ok(Math.abs(startOffsetAt(30) - full) < 1e-9, 'the true gap from 30 s on');
});
