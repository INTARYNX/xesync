// =====================================================================
// ghost_smooth.test.js - the ghost moves with the frames, not with the
// rower's packets.
//
// The rower sends one frame a second; the scene draws sixty. The ghost is
// placed from the session clock and the distance, which only changed when a
// frame arrived: so it stood still for a second and jumped at the next frame.
// Measured on a real session (2026-11-27): its stroke pose changed once a
// second, by 41% of a cycle (149 degrees) at the median - 74 times the step of
// a ghost that moves with the frames.
//
// The rules worth pinning:
//   - between two frames the ghost keeps moving, image by image, at the pace
//     of its own profile;
//   - the next frame takes the real values back: no drift accumulates;
//   - when nothing new comes, it stops waiting: a rower who has stopped does
//     not leave the ghost running away;
//   - a new session starts from its own first frame.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// A scene whose clock the test moves.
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

// A ghost that rows 0.4 of a cycle a second and covers 4 m a second, from 0 to 600 s.
const PROFILE = {
  points: Array.from({ length: 121 }, (_, i) => ({ t: i * 5, d: i * 20, spm: 24, phase: i * 2 })),
  duration: 600, distance: 2400
};
const CYCLES_PER_S = 0.4;

function setUp() {
  const s = loadScene();
  s.scene.setGhostProfile(PROFILE);
  return s;
}

test('between two frames the ghost keeps rowing, image by image', () => {
  const { scene, internals, clock } = setUp();
  clock.ms = 10000;
  scene.setConsoleSpeedAndSpm(1, 24, 40, 10);               // a frame: 10 s in, 40 m
  internals.updateGhost();
  const atFrame = internals.ghostPhase();

  const seen = [];
  for (let i = 1; i <= 30; i++) {                           // half a second of images
    clock.ms = 10000 + i * (1000 / 60);
    internals.updateGhost();
    seen.push(internals.ghostPhase());
  }
  // Not frozen: the pose is different at every image.
  for (let i = 1; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1], `image ${i} did not move`);
  // And by the amount the ghost really rows: 0.4 of a cycle a second.
  const wrapped = (a, b) => ((b - a) % 1 + 1) % 1;
  const stepPerImage = wrapped(atFrame, seen[0]);
  assert.ok(Math.abs(stepPerImage - CYCLES_PER_S / 60) < 0.002, `one image moves ${stepPerImage} of a cycle`);
  assert.ok(Math.abs(wrapped(atFrame, seen[29]) - CYCLES_PER_S * 0.5) < 0.01, 'half a second moves 0.2 of a cycle');
});

test('the largest step between two images is an image\'s worth, not a second\'s', () => {
  const { scene, internals, clock } = setUp();
  let worst = 0, last = null;
  for (let frame = 0; frame < 6; frame++) {                 // six rower frames, one a second
    clock.ms = 10000 + frame * 1000;
    scene.setConsoleSpeedAndSpm(1, 24, 40 + frame * 4, 10 + frame);
    for (let image = 0; image < 60; image++) {              // sixty images each
      clock.ms = 10000 + frame * 1000 + image * (1000 / 60);
      internals.updateGhost();
      const p = internals.ghostPhase();
      if (last !== null) worst = Math.max(worst, ((p - last) % 1 + 1) % 1);
      last = p;
    }
  }
  // A second's step would be 0.4 of a cycle. An image's is 0.0067.
  assert.ok(worst < 0.02, `the biggest step is ${worst} of a cycle`);
});

test('the next frame takes the real values back: nothing drifts', () => {
  const { scene, internals, clock } = setUp();
  clock.ms = 10000;
  scene.setConsoleSpeedAndSpm(1, 24, 40, 10);
  // A frame that comes late: 1.2 s later, and the session clock says 11.2.
  clock.ms = 11200;
  internals.updateGhost();
  scene.setConsoleSpeedAndSpm(1, 24, 44.8, 11.2);
  internals.updateGhost();
  // At that instant the ghost is exactly where its profile says it is at 11.2 s.
  const real = 11.2 * 4 / 20 * 2 % 1;                       // phase = t/5 * 2
  const got = internals.ghostPhase();
  assert.ok(Math.abs(got - ((real % 1 + 1) % 1)) < 1e-6, `the ghost is where the profile puts it (${got} vs ${real})`);
});

test('when nothing new comes, the ghost stops waiting for the rower', () => {
  const { scene, internals, clock } = setUp();
  clock.ms = 10000;
  scene.setConsoleSpeedAndSpm(1, 24, 40, 10);
  clock.ms = 10000 + 1500;
  internals.updateGhost();
  const atCap = internals.ghostPhase();
  clock.ms = 10000 + 30000;                                  // half a minute, no frame: the rower has stopped
  internals.updateGhost();
  assert.equal(internals.ghostPhase(), atCap, 'the carrying stopped at a frame and a half');
});

test('the gap to the ghost moves smoothly too, at the pace of the last two frames', () => {
  const { scene, internals, clock } = setUp();
  clock.ms = 10000;
  scene.setConsoleSpeedAndSpm(1, 24, 36, 9);                // frame at 9 s, 36 m
  clock.ms = 11000;
  scene.setConsoleSpeedAndSpm(1, 24, 40, 10);               // frame at 10 s, 40 m: 4 m/s, the ghost's own pace
  clock.ms = 11000;
  internals.updateGhost();
  const atFrame = internals.ghostOffset();
  clock.ms = 11500;
  internals.updateGhost();
  const later = internals.ghostOffset();
  // Both at 4 m/s: the gap stays where it was. A frozen distance against a moving ghost
  // would have opened it by 2 m (0.001 of the screen's width) in that half second.
  assert.ok(Math.abs(later - atFrame) < 1e-9, `the gap held (${atFrame} then ${later})`);
});

test('a new session starts from its own first frame, with no pace carried over', () => {
  const { scene, internals, clock } = setUp();
  clock.ms = 1000; scene.setConsoleSpeedAndSpm(1, 24, 100, 50);
  clock.ms = 2000; scene.setConsoleSpeedAndSpm(1, 24, 104, 51);    // 4 m/s
  clock.ms = 3000; scene.setConsoleSpeedAndSpm(1, 24, 0, 0);       // a new session: the clock is back at 0
  clock.ms = 3500;
  internals.updateGhost();
  // Half a second in, the distance has not been run forward at the old 4 m/s.
  assert.ok(Math.abs(internals.sessionElapsed() - 0) < 1e-9);
  const gapAtStart = internals.ghostOffset();
  clock.ms = 3500;
  internals.updateGhost();
  assert.equal(internals.ghostOffset(), gapAtStart);
});
