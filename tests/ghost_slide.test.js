// =====================================================================
// ghost_slide.test.js - the ghost moves like a boat, not like a marker.
//
// What went wrong, measured on real sessions: the erg sends its distance as
// whole metres at uneven intervals, and the scene carries the distance on
// between two frames. At each new frame the carried distance was out by 4 m
// in the middle and 9 m at the worst, which moved the ghost 161 px in one
// picture. And a hard stop at the edge froze it: every gap past 7.5 m put it
// in exactly the same place, so it stood still and then leapt back.
//
// The rules worth pinning:
//   - one picture never moves the ghost further than its top speed, and a
//     late picture never more than a fixed step;
//   - it never holds still while the gap keeps growing;
//   - and it leaves the picture when the gap takes it past the edge;
//   - it still gets where the gap says it is;
//   - coming onto the water, it appears where the gap says;
//   - the pace it carries is taken over the last frames, not the last two.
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

function loadScene() {
  const clock = { ms: 0 };
  const sandbox = {
    window: { parent: { postMessage() {} } },
    document: {},
    performance: { now: () => clock.ms },
    requestAnimationFrame() {},
    cancelAnimationFrame() {},
    Ghost: Ghost,
    console
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const file = path.join(__dirname, '..', 'app', 'rowing_display.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  // About how the ghost moves towards its place: without the gentle start,
  // which is tested with its place (ghost_scale.test.js).
  sandbox.RowingAnimation._internals.setGhostStart(0);
  return { scene: sandbox.RowingAnimation, internals: sandbox.RowingAnimation._internals, clock };
}

// A ghost that covers 4 m a second, from 0 to 600 s.
const PROFILE = {
  points: Array.from({ length: 121 }, (_, i) => ({ t: i * 5, d: i * 20, spm: 24, phase: i * 2 })),
  duration: 600,
  distance: 2400
};

const SCREEN_H_PX = 406;      // one screen unit, in pixels on the phone
const MAX_SPEED = 1.0;         // units a second: the scene's GHOST_MAX_SPEED
const MAX_STEP = 0.05;         // units in one picture, however late it comes: GHOST_MAX_STEP
const JUMP_PX = 8;             // more than this in one picture is a jump, not a slide

// The scene at 10 s in, the player gapM metres behind the ghost, one image.
function firstImage(gapM) {
  const s = loadScene();
  s.scene.setGhostProfile(PROFILE);
  s.clock.ms = 10000;
  s.scene.setConsoleSpeedAndSpm(1, 24, 40 - gapM, 10);
  s.internals.updateGhost();
  return s;
}

// Where the gap puts the ghost when it is taken at once: the reference.
function offsetForGap(gapM) {
  return firstImage(gapM).internals.ghostOffset();
}

// Hold the gap at gapM for some seconds, picture by picture, with a frame at
// every picture that says so. The erg does not send sixty frames a second:
// this is here to keep the gap still while the ghost settles.
function holdGap(s, gapM, seconds) {
  let elapsed = s.internals.sessionElapsed();
  let last = s.internals.ghostOffset(), worst = 0;
  for (let i = 1; i <= Math.round(seconds * 60); i++) {
    s.clock.ms += 1000 / 60;
    elapsed += 1 / 60;
    s.scene.setConsoleSpeedAndSpm(1, 24, Ghost.distanceAt(PROFILE, elapsed) - gapM, elapsed);
    s.internals.updateGhost();
    const cur = s.internals.ghostOffset();
    worst = Math.max(worst, Math.abs(cur - last));
    last = cur;
  }
  return { offset: last, worst: worst };
}

test('one picture never moves the ghost further than its top speed', () => {
  const s = firstImage(0);                                 // no gap: the ghost is on the player
  // The gap goes to 20 m at once and stays there: the ghost must slide.
  const held = holdGap(s, 8, 1);
  assert.ok(held.worst <= MAX_SPEED / 60 + 1e-9,
            'one picture moved it ' + held.worst.toFixed(4) + ' units, the top speed allows ' + (MAX_SPEED / 60).toFixed(4));
  assert.ok(held.offset > 0.6, 'and it got there: ' + held.offset.toFixed(4) + ' units for 8 m');
});

test('a long catch-up is a slide, picture after picture', () => {
  const s = firstImage(0);
  const held = holdGap(s, 8, 2);                           // 8 m of gap, all at once
  assert.ok(held.worst * SCREEN_H_PX < JUMP_PX, 'the biggest step was ' + (held.worst * SCREEN_H_PX).toFixed(1) + ' px');
});

test('the ghost never holds still while the gap keeps growing', () => {
  const s = firstImage(0);
  let still = 0, elapsed = 10, left = 0;
  for (let i = 1; i <= 240; i++) {
    const before = s.internals.ghostOffset();
    s.clock.ms = 10000 + (i * 1000) / 60;
    elapsed += 1 / 60;
    // The player has stopped: the distance stays at 40 m while the clock
    // runs, so the gap grows 4 m every second.
    s.scene.setConsoleSpeedAndSpm(1, 24, 40, elapsed);
    s.internals.updateGhost();
    if (!s.internals.ghostOn()) left++;
    else if (Math.abs(s.internals.ghostOffset() - before) < 1e-9) still++;
  }
  assert.equal(still, 0, still + ' pictures out of 240 did not move the ghost');
  assert.ok(left > 0, 'and it left the picture: the gap took it past the edge');
});

test('it still gets where the gap says it is, once it has settled', () => {
  const expected = offsetForGap(3);
  const s = firstImage(0);
  const settled = holdGap(s, 3, 3).offset;                 // three metres ahead for three seconds
  assert.ok(Math.abs(settled - expected) < 0.005,
            'three metres is ' + expected.toFixed(4) + ' units, it is at ' + settled.toFixed(4));
});

test('coming onto the water, it appears where the gap says', () => {
  const s = firstImage(-2);
  assert.equal(s.internals.ghostOn(), 1);
  assert.ok(Math.abs(s.internals.ghostOffset() + 0.2) < 1e-9,
            'two metres behind is -0.200 units, it is at ' + s.internals.ghostOffset().toFixed(4));
});

test('the same limit behind the player', () => {
  const s = firstImage(-5);
  const start = s.internals.ghostOffset();
  const held = holdGap(s, -8, 3);                          // 8 m behind, all at once
  assert.ok(held.worst <= MAX_SPEED / 60 + 1e-9, 'one picture moved it ' + held.worst.toFixed(4) + ' units');
  assert.ok(held.offset < start, 'and it went the right way: ' + held.offset.toFixed(4));
  assert.ok(Math.abs(held.offset + offsetForGap(8)) < 0.005, 'it got to the mirror of 8 m ahead');
});

test('overtaking the ghost: it slides past the boat, picture by picture', () => {
  const ahead = offsetForGap(5);
  const s = firstImage(5);
  let worst = 0, crossed = false, last = s.internals.ghostOffset();
  let elapsed = s.internals.sessionElapsed();
  for (let i = 1; i <= 240; i++) {                           // four seconds, now 5 m behind it
    s.clock.ms += 1000 / 60;
    elapsed += 1 / 60;
    s.scene.setConsoleSpeedAndSpm(1, 24, Ghost.distanceAt(PROFILE, elapsed) + 5, elapsed);
    s.internals.updateGhost();
    const cur = s.internals.ghostOffset();
    worst = Math.max(worst, Math.abs(cur - last));
    if (last > 0 && cur < 0) crossed = true;
    last = cur;
  }
  assert.ok(crossed, 'it went from ahead of the boat to behind it');
  assert.ok(worst * SCREEN_H_PX < JUMP_PX, 'the biggest step was ' + (worst * SCREEN_H_PX).toFixed(1) + ' px');
  assert.ok(Math.abs(last + ahead) < 0.005,
            'five metres behind is the mirror of five metres ahead (' + last.toFixed(4) + ' against ' + (-ahead).toFixed(4) + ')');
});

test('leaving the water and coming back, it appears where it is', () => {
  const s = firstImage(450);                               // 450 m: it has left the picture
  assert.equal(s.internals.ghostOn(), 0);
  s.clock.ms = 10000 + 1000 / 60;
  s.scene.setConsoleSpeedAndSpm(1, 24, 37, 10);            // back to 3 m
  s.internals.updateGhost();
  assert.equal(s.internals.ghostOn(), 1);
  assert.ok(Math.abs(s.internals.ghostOffset() - 0.3) < 1e-9,
            'it is at ' + s.internals.ghostOffset().toFixed(4) + ', not sliding in from where it was');
});

test('a new session brings it back to its place', () => {
  const s = firstImage(8);                                 // ahead of the player
  assert.ok(s.internals.ghostOffset() > 0.7);
  s.clock.ms = 20000;
  s.scene.setConsoleSpeedAndSpm(1, 24, 0, 0);              // a new session: the clock is back at 0
  s.internals.updateGhost();
  assert.ok(Math.abs(s.internals.ghostOffset()) < 1e-9,
            'a new race starts level, it is at ' + s.internals.ghostOffset().toFixed(4));
});

test('a late picture does not turn into a leap', () => {
  const s = firstImage(0);
  const start = s.internals.ghostOffset();
  s.clock.ms = 10000 + 200;                                // the phone was busy for 200 ms
  s.scene.setConsoleSpeedAndSpm(1, 24, 20, 10);            // 20 m of gap, all at once
  s.internals.updateGhost();
  const moved = Math.abs(s.internals.ghostOffset() - start);
  assert.ok(moved <= MAX_STEP + 1e-9, 'one late picture moved it ' + moved.toFixed(4) + ' units');
  assert.ok(moved * SCREEN_H_PX <= 21, 'that is ' + (moved * SCREEN_H_PX).toFixed(0) + ' px');
});

test('two images at the same instant move it nowhere, and never to NaN', () => {
  const s = firstImage(0);
  const start = s.internals.ghostOffset();
  s.scene.setConsoleSpeedAndSpm(1, 24, 20, 10);
  s.internals.updateGhost();                               // same clock as the image before
  assert.equal(s.internals.ghostOffset(), start);
  assert.ok(Number.isFinite(s.internals.ghostOffset()));
  assert.ok(Number.isFinite(s.internals.ghostPhase()));
});

test('the place is the same on both sides, and it leaves the picture', () => {
  let last = -1;
  for (let gap = 0; gap <= 16; gap += 2) {
    const a = offsetForGap(gap);
    const b = offsetForGap(-gap);
    assert.ok(Math.abs(a + b) < 1e-12, gap + ' m: ' + a.toFixed(4) + ' ahead, ' + b.toFixed(4) + ' behind');
    assert.ok(a >= last - 1e-12, gap + ' m puts the ghost further than ' + (gap - 2) + ' m did');
    last = a;
  }
  assert.ok(last > 1.4, 'sixteen metres is ' + last.toFixed(4) + ' units: past the edge');
  assert.equal(firstImage(16).internals.ghostOn(), 0, 'and it has left the screen');
});

test('the pace it carries is taken over the last frames, not the last two', () => {
  const s = loadScene();
  s.scene.setGhostProfile(PROFILE);
  // The erg's increments: 4 m, 4 m, then 1 m. The last two frames say 1 m/s;
  // the last three say 3 m/s.
  s.clock.ms = 10000; s.scene.setConsoleSpeedAndSpm(1, 24, 0, 0);
  s.clock.ms = 11000; s.scene.setConsoleSpeedAndSpm(1, 24, 4, 1);
  s.clock.ms = 12000; s.scene.setConsoleSpeedAndSpm(1, 24, 8, 2);
  s.clock.ms = 13000; s.scene.setConsoleSpeedAndSpm(1, 24, 9, 3);
  s.clock.ms = 13500;                                      // half a second later
  s.scene.setGhostProfile(PROFILE);                        // and the ghost taken at once
  s.internals.updateGhost();
  // Carried at 3 m/s, the player is at 10.5 m at 3.5 s; the ghost is at 14 m.
  const expected = offsetForGap(Ghost.distanceAt(PROFILE, 3.5) - 10.5);
  assert.ok(Math.abs(s.internals.ghostOffset() - expected) < 1e-6,
            'it is at ' + s.internals.ghostOffset().toFixed(4) + ', three frames of pace put it at ' + expected.toFixed(4));
});

test('a pace that cannot be real is not carried', () => {
  const s = loadScene();
  s.scene.setGhostProfile(PROFILE);
  s.clock.ms = 10000; s.scene.setConsoleSpeedAndSpm(1, 24, 0, 0);
  s.clock.ms = 11000; s.scene.setConsoleSpeedAndSpm(1, 24, 200, 1);   // 200 m in a second
  s.clock.ms = 11500;
  s.scene.setGhostProfile(PROFILE);                        // the ghost taken at once
  s.internals.updateGhost();
  // Capped at 10 m/s: 205 m at 1.5 s.
  const expected = offsetForGap(Ghost.distanceAt(PROFILE, 1.5) - 205);
  assert.ok(Math.abs(s.internals.ghostOffset() - expected) < 1e-6,
            'it is at ' + s.internals.ghostOffset().toFixed(4) + ', a capped pace puts it at ' + expected.toFixed(4));
});

test('a silent erg: it stops waiting, and the next frame is a slide', () => {
  const s = firstImage(0);
  let worst = 0, last = s.internals.ghostOffset();
  for (let i = 1; i <= 600; i++) {                         // ten seconds, no frame at all
    s.clock.ms = 10000 + (i * 1000) / 60;
    s.internals.updateGhost();
    const cur = s.internals.ghostOffset();
    worst = Math.max(worst, Math.abs(cur - last));
    last = cur;
  }
  assert.ok(worst * SCREEN_H_PX < JUMP_PX, 'while waiting, the biggest step was ' + (worst * SCREEN_H_PX).toFixed(1) + ' px');
  const held = s.internals.ghostOffset();
  s.clock.ms = 20000;
  s.internals.updateGhost();
  assert.equal(s.internals.ghostOffset(), held, 'it has stopped waiting for the rower');
  // The rower is back, 60 m behind the ghost.
  s.clock.ms = 20000 + 1000 / 60;
  s.scene.setConsoleSpeedAndSpm(1, 24, 20, 20);
  s.internals.updateGhost();
  const moved = Math.abs(s.internals.ghostOffset() - held) * SCREEN_H_PX;
  assert.ok(moved < JUMP_PX, 'the frame that comes back moves it ' + moved.toFixed(1) + ' px');
});

test('ten minutes of an erg like the real one: no picture moves it by more than 8 px', () => {
  const s = loadScene();
  s.scene.setGhostProfile(PROFILE);
  // The erg sends whole metres, at uneven intervals (0.6 to 1.6 s), 1 to 7 m
  // at a time: the same shape as the captured sessions.
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const frames = [];
  let t = 0, d = 0;
  while (t < 590) { t += 0.6 + rnd() * 1.0; d += 1 + Math.floor(rnd() * 7); frames.push({ t, d }); }

  let worst = 0, travelled = 0, drawn = 0, images = 0, last = null, lastOn = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const next = i + 1 < frames.length ? frames[i + 1].t : f.t + 1;
    s.clock.ms = 10000 + f.t * 1000;
    s.scene.setConsoleSpeedAndSpm(1, 24, f.d, f.t);
    for (let ms = f.t; ms < next; ms += 1 / 60) {
      s.clock.ms = 10000 + ms * 1000;
      s.internals.updateGhost();
      const on = s.internals.ghostOn(), cur = s.internals.ghostOffset();
      images++;
      if (on) drawn++;
      if (on && lastOn) { worst = Math.max(worst, Math.abs(cur - last)); travelled += Math.abs(cur - last); }
      last = cur; lastOn = on;
    }
  }
  assert.ok(drawn > 0, 'the ghost was on the water to begin with');
  assert.ok(drawn < images, 'and it left the picture when the gap took it past the edge');
  assert.ok(worst * SCREEN_H_PX < JUMP_PX, 'the biggest step was ' + (worst * SCREEN_H_PX).toFixed(1) + ' px');
  assert.ok(travelled * SCREEN_H_PX > 300, 'it travelled ' + (travelled * SCREEN_H_PX).toFixed(0) + ' px: the test is not empty');
});
