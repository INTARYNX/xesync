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
//   - far away it stays at the edge of the picture, still drawn;
//   - past the range the scene draws, it is not drawn at all.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadScene() {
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
  return { scene: sandbox.RowingAnimation, internals: sandbox.RowingAnimation._internals, clock };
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

test('far away, the ghost stays at the edge of the picture and is still drawn', () => {
  const { offset, on } = offsetFor(150);
  assert.equal(on, 1, 'a ghost 150 m ahead is still drawn');
  assert.ok(offset > 0.7 && offset <= 0.76, 'it is pinned at ' + offset.toFixed(3) + ' units');
  // The edge of a phone held sideways is 1.1 units from the boat, and the
  // ghost's own hull reaches 0.33 further: it must stay inside the picture.
  assert.ok(offset + HULL_HALF_UNITS < 1.1, 'it stays inside the screen');
});

test('the same pinning on the other side', () => {
  const { offset, on } = offsetFor(-150);
  assert.equal(on, 1);
  assert.ok(offset < -0.7 && offset >= -0.76, 'it is pinned at ' + offset.toFixed(3) + ' units');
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
