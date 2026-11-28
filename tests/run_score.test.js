// =====================================================================
// run_score.test.js - the game layer: score, flow chain and pushes.
//
// The module under test is the prototype of the scoring core described
// in docs/GAMIFICATION.md. It is a pure state machine: it takes the same
// per-tick snapshot the coaching module takes, and produces a score, a
// chain multiplier and a set of events.
//
// The mechanic is continuous, not a gate. Everything is measured against
// the rower's own recent norm (the median cadence of the last 30 s):
//
//   LIFT = rate - norm
//
//   LIFT > 0   the chain builds, faster the harder you push
//   LIFT <= 0  the chain bleeds
//
// A steady rower sits at LIFT ~ 0: they keep the base points but build
// no chain. A rower who pushes builds one, and the norm follows them, so
// the lift shrinks and they have to push more. That is the ratchet.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const RunScore = require('../run_score.js');

const I = RunScore._internals;

// -- driver ------------------------------------------------------------

// Simulate `seconds` of rowing at `spm`, moving `mps` metres per second.
// The snapshot shape is the one ftms_integration.js builds for coaching.
function row(state, seconds, spm, mps) {
  let evt = null;
  for (let i = 0; i < seconds; i++) {
    const t = state.totalSeconds + 1;
    const d = (state.lastDistance === null ? 0 : state.lastDistance) + mps;
    evt = RunScore.tick(state, {
      activeSeconds: t,
      distance: d,
      strokes: Math.round(t * (spm / 60)),
      spm: spm,
      watts: 200
    });
  }
  return evt;
}

// Warm up until the norm exists (it needs MIN_REF_SAMPLES samples),
// then put the run back to zero so a test starts from a known state.
function startRun(spm, opts) {
  const state = RunScore.createRun(opts || {});
  // The koi has its own section below. Here it is off, so a chase that
  // happens to land cannot move the scores these tests compare.
  RunScore.setFishEnabled(state, false);
  row(state, 30, spm, 3);
  state.score = 0;
  state.heat = 0;
  state.multiplier = 1;
  state.maxMultiplier = 1;
  state.flowSeconds = 0;
  state.streakSeconds = 0;
  state.distanceAtFlow = 0;
  state.inFlow = false;
  state.events.length = 0;
  return state;
}

// -- the norm -----------------------------------------------------------

test('before there is a norm, the ground counts but no chain can build', () => {
  const state = RunScore.createRun();
  row(state, 5, 20, 3);                    // 5 samples < MIN_REF_SAMPLES
  assert.equal(state.refSpm, null);
  assert.equal(state.barSpm, null);
  assert.equal(state.multiplier, 1);
  // The base points still accrue: the first seconds of a session are
  // worth something, they just cannot be judged. The very first sample
  // carries no distance delta - there is nothing before it to measure
  // from - so it contributes nothing.
  assert.equal(state.score, 4 * 3 * I.SCORE_PER_METER);
});

test('the norm is the median of the recent cadence', () => {
  const state = RunScore.createRun();
  row(state, 30, 20, 3);
  assert.equal(state.refSpm, 20);
});

test('the target shown to the rower sits above their own norm', () => {
  const state = RunScore.createRun();
  row(state, 30, 20, 3);
  assert.equal(state.barSpm, 20 + I.BAR_OFFSET_SPM);
});

test('the norm follows the effort: pushing raises it, easing off lowers it', () => {
  const state = RunScore.createRun();
  row(state, 30, 20, 3);
  assert.equal(state.refSpm, 20);

  row(state, 20, 26, 3);
  assert.ok(state.refSpm > 20, 'the norm followed the effort');

  row(state, 40, 20, 3);
  assert.equal(state.refSpm, 20);
});

test('a zero stroke rate is not a measurement and does not drag the norm down', () => {
  const state = RunScore.createRun();
  row(state, 30, 20, 3);
  row(state, 5, 0, 0);
  assert.equal(state.refSpm, 20);
});

// -- the lift ------------------------------------------------------------

test('the lift is how far above your own norm you are', () => {
  const state = startRun(20);               // norm is 20
  row(state, 3, 24, 3);
  assert.ok(state.liftSpm > 3, 'three strokes above the norm');
});

test('a steady rower sits at zero lift', () => {
  const state = startRun(20);
  row(state, 5, 20, 3);
  assert.equal(state.liftSpm, 0);
  assert.equal(state.inFlow, false);
});

test('a steady rower builds no chain', () => {
  const state = startRun(20);
  row(state, 120, 20, 3);
  assert.equal(state.maxMultiplier, 1, 'a calm pace earns the base points, not a chain');
});

test('a rower above their own norm builds the chain', () => {
  const state = startRun(20);
  row(state, 60, 23, 3);                    // +3 over the norm
  assert.ok(state.maxMultiplier >= 2, 'the chain built');
  assert.ok(state.maxMultiplier <= I.MAX_MULTIPLIER);
});

test('the chain builds faster the harder you push', () => {
  const gentle = startRun(20);
  row(gentle, 10, 22, 3);                  // lift 2
  const hard = startRun(20);
  row(hard, 10, 24, 3);                    // lift 4
  assert.ok(hard.heat > gentle.heat,
    `a bigger lift should build faster (${hard.heat} vs ${gentle.heat})`);
});

test('the chain never exceeds its maximum', () => {
  const state = startRun(20);
  row(state, 300, 26, 3);
  assert.equal(state.maxMultiplier, I.MAX_MULTIPLIER);
  assert.ok(state.multiplier <= I.MAX_MULTIPLIER);
});

test('the norm catching up empties the chain - the ratchet is not free', () => {
  const state = startRun(20);
  row(state, 15, 26, 3);                    // well above the norm
  assert.ok(state.multiplier >= 4, `the chain built (x${state.multiplier})`);

  // Hold the cadence: the norm follows it, the lift disappears, and the
  // chain bleeds away. Keeping a lift is work.
  row(state, 90, 26, 3);
  assert.equal(state.multiplier, 1);
});

test('the chain holds for a moment before it starts to bleed', () => {
  const state = startRun(20);
  // The lift lasts until the 30 s norm catches up - about fifteen
  // seconds - so the chain is built during that window, not after it.
  row(state, 12, 23, 3);
  assert.ok(state.multiplier >= 2, 'the chain built');

  // Ease off. The grace period means the chain does not vanish in the
  // same breath: it holds for a few seconds first.
  row(state, 2, 20, 3);
  assert.ok(state.multiplier >= 2,
    `the chain should hold through the grace (x${state.multiplier})`);

  // Then it goes.
  row(state, 60, 20, 3);
  assert.equal(state.multiplier, 1, 'the chain emptied');
});

test('a big push counts for much more than a small one', () => {
  // The drive is the lift squared: the chain rewards intensity, not
  // duration. Without it, a slow warm-up ramp - which every session has
  // - fills the chain before the session really starts.
  const small = startRun(20);
  row(small, 30, 22, 3);                    // +2 over the norm
  const smallHeat = small.heat;

  const big = startRun(20);
  row(big, 30, 26, 3);                      // +6 over the norm
  const bigHeat = big.heat;

  assert.ok(bigHeat > smallHeat * 4,
    `a big push should count for far more (${bigHeat} vs ${smallHeat})`);
});

// -- the ratchet ---------------------------------------------------------

test('the norm is the ratchet: a sustained push erodes your lift', () => {
  const state = startRun(20);
  row(state, 3, 26, 3);
  const liftAtStart = state.liftSpm;
  assert.ok(liftAtStart > 0);

  // Hold it: the norm catches up, so the lift shrinks even though the
  // cadence did not change.
  row(state, 40, 26, 3);
  assert.ok(state.liftSpm < liftAtStart,
    'the norm followed, so the lift shrank without any change of cadence');
});

test('the chain bleeds when the lift goes away', () => {
  const state = startRun(20);
  row(state, 60, 23, 3);                    // build a chain
  const peak = state.maxMultiplier;
  assert.ok(peak >= 2);

  row(state, 15, 20, 3);                    // back to the norm: no lift
  assert.equal(state.multiplier, 1, 'the chain emptied');
});

test('the chain refills once the lift comes back', () => {
  const state = startRun(20);
  row(state, 60, 23, 3);
  row(state, 60, 20, 3);                    // ease off until it empties
  assert.equal(state.multiplier, 1);

  row(state, 30, 25, 3);                    // a real push again
  assert.ok(state.multiplier >= 2, 'the chain rebuilt');
});

// -- the score -----------------------------------------------------------

test('the ground is always worth something, even out of flow', () => {
  const state = startRun(20);
  row(state, 10, 20, 3);                    // no lift at all
  assert.equal(state.inFlow, false);
  assert.ok(state.score > 0, 'a run never pays zero');
  assert.equal(state.multiplier, 1);
});

test('a metre is worth more the further above your norm you are', () => {
  const calm = startRun(20);
  row(calm, 6, 20, 3);
  const calmPerMetre = calm.score / 18;     // 6 s x 3 m

  const pushed = startRun(20);
  row(pushed, 6, 24, 3);
  const pushedPerMetre = pushed.score / 18;

  assert.ok(pushedPerMetre > calmPerMetre,
    `pushing should pay more per metre (${pushedPerMetre} vs ${calmPerMetre})`);
});

test('only distance covered with a lift counts as flow distance', () => {
  const state = startRun(20);
  row(state, 10, 24, 3);                    // lifted: 30 m
  const lifted = state.distanceAtFlow;
  assert.ok(lifted > 0);

  row(state, 10, 20, 3);                    // back to the norm
  const gained = state.distanceAtFlow - lifted;
  assert.ok(gained < 30, `out of flow distance was counted (${gained} m)`);
});

// -- pushes ---------------------------------------------------------------

test('a sustained excursion above the norm is a push and pays a bonus', () => {
  const state = startRun(20);
  const before = state.score;
  // The short window needs a few seconds to see the new rate, so the
  // excursion has to last longer than that.
  row(state, 9, 26, 3);                     // well above the norm, held
  assert.equal(state.pushes, 1);
  assert.ok(state.score > before + I.PUSH_BONUS);
});

test('a short excursion above the norm is not a push', () => {
  const state = startRun(20);
  row(state, 1, 26, 3);
  assert.equal(state.pushes, 0);
});

test('pushes respect a cooldown', () => {
  const state = startRun(20);
  row(state, 9, 26, 3);
  assert.equal(state.pushes, 1);
  row(state, 4, 26, 3);
  assert.equal(state.pushes, 1, 'the cooldown held');
  row(state, 14, 26, 3);
  assert.ok(state.pushes >= 2);
});

// -- the course of the day -------------------------------------------------

test('the chain reaching the day\'s par flags the event', () => {
  const state = startRun(20);
  RunScore.setDailyPar(state, { key: '2026-11-19', chainPar: 2, pushPar: 3 });

  // A push that gets the chain to x2.
  let flagged = null;
  for (let i = 0; i < 30 && !flagged; i++) {
    const evt = row(state, 1, 26, 3);
    if (evt && evt.parReached) flagged = evt;
  }
  assert.ok(flagged, 'reaching the par should flag the event');
  assert.equal(state.dailyParReached, true);
});

test('landing the pushes the day asks for flags the event too', () => {
  const state = startRun(20);
  RunScore.setDailyPar(state, { key: '2026-11-19', chainPar: 6, pushPar: 1 });

  // The chain stays low: only the push can reach the par.
  let flagged = null;
  for (let i = 0; i < 60 && !flagged; i++) {
    const evt = row(state, 1, 26, 3);
    if (evt && evt.parReached) flagged = evt;
  }
  assert.ok(flagged, 'the push should have reached the par');
  assert.equal(state.pushes >= 1, true);
});

test('without a par of the day, nothing is flagged', () => {
  const state = startRun(20);
  let flagged = false;
  for (let i = 0; i < 60; i++) {
    const evt = row(state, 1, 26, 3);
    if (evt && evt.parReached) flagged = true;
  }
  assert.equal(flagged, false);
});

test('the summary carries the course of the day', () => {
  const state = startRun(20);
  RunScore.setDailyPar(state, { key: '2026-11-19', chainPar: 3, pushPar: 2 });
  row(state, 20, 23, 3);
  const s = RunScore.summarize(state);
  assert.equal(s.dailyPar.key, '2026-11-19');
  assert.equal(s.dailyPar.chainPar, 3);
  assert.equal(s.dailyPar.pushPar, 2);
  assert.equal(typeof s.dailyPar.reached, 'boolean');
  assert.equal(s.dailyPar.reached, true, 'the chain reached x3 during that run');

  // A run that never gets there says so, and says nothing else.
  const other = startRun(20);
  RunScore.setDailyPar(other, { key: '2026-11-19', chainPar: 6, pushPar: 3 });
  row(other, 20, 23, 3);
  assert.equal(RunScore.summarize(other).dailyPar.reached, false);
});

test('the summary carries the race against the ghost', () => {
  const state = startRun(20);
  row(state, 20, 23, 3);
  RunScore.setGhostResult(state, {
    gapM: 42, at: 120, playerDistance: 600, ghostDistance: 558
  });
  const s = RunScore.summarize(state);
  assert.deepEqual(s.ghost, {
    gapM: 42, at: 120, playerDistance: 600, ghostDistance: 558
  });

  // No ghost, no result - and nothing invented.
  const other = startRun(20);
  row(other, 20, 23, 3);
  assert.equal(RunScore.summarize(other).ghost, null);
});

test('the summary carries the livery the boat wore', () => {
  const state = startRun(20);
  row(state, 20, 23, 3);
  RunScore.setLivery(state, { key: 'stripe', name: 'the racing stripe', changed: true });
  const s = RunScore.summarize(state);
  assert.deepEqual(s.livery, { key: 'stripe', name: 'the racing stripe', changed: true });

  // A run that wore the same livery as the one before says nothing.
  RunScore.setLivery(state, { key: 'stripe', name: 'the racing stripe', changed: false });
  assert.equal(RunScore.summarize(state).livery.changed, false);

  // And a run with no livery at all carries none.
  const other = startRun(20);
  row(other, 20, 23, 3);
  assert.equal(RunScore.summarize(other).livery, null);
});

// -- the koi ----------------------------------------------------------------

// The koi is a pacer. It swims ahead of the boat at the rower's cruising
// speed: hold that speed and the distance to it stays the same, speed up
// and the boat gains on it, ease off and it pulls away. Close the
// distance and it is landed; let it open far enough and it is gone.
//
// The rowing here is plain on purpose: a constant speed in metres a
// second, so every distance below is arithmetic, not luck. The koi does
// not look at the stroke rate or the chain at all.

// A run where every koi is the hard one: the breathing is not what these
// tests are about.
function hardRun(opts) {
  return RunScore.createRun(Object.assign({
    fishEasyPush: I.FISH_FIRST_PUSH,
    fishEasyGapM: I.FISH_START_GAP_M
  }, opts));
}

// A rower who has been cruising at `mps` for long enough to be measured:
// the first koi has just surfaced. (startRun() has the koi off, because the
// rest of this file is about the chain.) The mechanics are tested on a small
// scale - she starts 8 m ahead and swims at exactly the cruise, easy one and
// hard one alike - so every distance is arithmetic; the real settings
// (30 m, 5 % faster, and an easy one at 18 m and 1 %) are tested below.
function cruising(mps, opts) {
  const state = RunScore.createRun(Object.assign({
    fishStartGapM: I.FISH_GAP_M, fishFirstPush: 0,
    fishEasyGapM: I.FISH_GAP_M, fishEasyPush: 0
  }, opts));
  row(state, I.CRUISE_MIN_S, 24, mps);
  return state;
}

// Row until `done(state)` or `limit` seconds, one second at a time.
function rowUntil(state, mps, done, limit) {
  let n = 0;
  while (n < limit && !done(state)) { row(state, 1, 24, mps); n++; }
  return n;
}

const eventsOf = (state, type) => state.events.filter(e => e.type === type);

test('no koi before the rower has been seen cruising', () => {
  const state = RunScore.createRun();
  row(state, I.CRUISE_MIN_S - 1, 24, 4);
  assert.equal(state.fish.present, false, 'too early to know what their speed is');
  row(state, 1, 24, 4);
  assert.equal(state.fish.present, true);
  assert.equal(eventsOf(state, 'fish_appeared').length, 1);
});

test('a rower who is not rowing never sees a koi', () => {
  const state = RunScore.createRun();
  row(state, 120, 0, 0);
  assert.equal(state.fish.present, false);
  const slow = RunScore.createRun();
  row(slow, 120, 24, 0.5);           // drifting, not cruising
  assert.equal(slow.fish.present, false);
});

test('the koi swims at the rower\'s cruising speed', () => {
  const state = cruising(4);
  const e = eventsOf(state, 'fish_appeared')[0];
  assert.ok(Math.abs(e.speed - 4) < 0.01, `it swims at ${e.speed} m/s, the rower does 4`);
  const f = RunScore.fishState(state);
  assert.equal(f.present, true);
  assert.equal(f.lead, 1, 'it surfaces at its full distance');
  assert.equal(f.hold, 0, 'with none of it closed');
});

test('holding the pace keeps the distance: the koi is neither landed nor lost', () => {
  const state = cruising(4);
  row(state, 120, 24, 4);
  assert.equal(state.fish.present, true);
  assert.equal(state.fish.count, 0);
  assert.ok(Math.abs(RunScore.fishState(state).lead - 1) < 0.01);
  assert.equal(eventsOf(state, 'fish_dived').length, 0);
});

test('speeding up closes the distance, and the ring shows it', () => {
  const state = cruising(4);
  row(state, 10, 24, 4.4);           // 0.4 m/s faster for 10 s: 4 m of 12
  const f = RunScore.fishState(state);
  assert.ok(f.lead < 0.85 && f.lead > 0.55, `a third of the distance is going (lead ${f.lead.toFixed(2)})`);
  assert.ok(f.hold > 0.15 && f.hold < 0.45, `and the ring shows it (hold ${f.hold.toFixed(2)})`);
  let last = f.hold;
  for (let i = 0; i < 8; i++) {
    row(state, 1, 24, 4.4);
    const h = RunScore.fishState(state).hold;
    assert.ok(h >= last, 'it only fills while the boat gains');
    last = h;
  }
});

test('the koi is landed when the boat has closed the distance', () => {
  const state = cruising(4);
  const n = rowUntil(state, 4.4, s => s.fish.landed, 60);
  // 0.4 m/s faster closes the distance in distance / 0.4 s - plus the few seconds
  // the smoothed distance takes to show it.
  const expected = I.FISH_GAP_M / 0.4;
  assert.ok(n >= expected && n <= expected + 8, `+10% closes ${I.FISH_GAP_M} m in about ${expected} s (${n} s)`);
  const f = RunScore.fishState(state);
  assert.equal(f.present, false);
  assert.equal(f.landed, true);
  assert.equal(f.hold, 1, 'the ring is full for the beat');
  assert.equal(state.fish.count, 1);
  assert.ok(state.fish.bonus > 0, 'landing it is worth something');
  const landed = eventsOf(state, 'fish_landed');
  assert.equal(landed.length, 1);
  assert.equal(landed[0].count, 1);
  assert.deepEqual(RunScore.summarize(state).fish, { name: 'koi', count: 1, bonus: state.fish.bonus });
});

// -- the koi, as the game plays it: far ahead, out of the screen ------------------
//
// The tests above run on a small scale. These run on the real settings: she
// starts tens of metres ahead and swims a little faster than the cruise.

test('the rower\'s speed is measured before the game begins: nothing of the game, and the HUD is told how far the measure has got', () => {
  const state = RunScore.createRun();
  assert.equal(RunScore.fishState(state).calibration, 0);
  row(state, I.CRUISE_MIN_S / 2, 24, 4);
  assert.ok(Math.abs(RunScore.fishState(state).calibration - 0.5) < 0.01);
  assert.equal(state.fish.present, false, 'no koi yet');
  assert.equal(RunScore.fishState(state).ring, 0, 'and the ring has nothing to say');
  row(state, I.CRUISE_MIN_S / 2, 24, 4);
  assert.equal(state.fish.present, true);
  assert.equal(RunScore.fishState(state).calibration, null, 'once the game has begun');
  const off = RunScore.createRun();
  RunScore.setFishEnabled(off, false);
  assert.equal(RunScore.fishState(off).calibration, null, 'and not at all with the koi switched off');
});

test('the koi starts far ahead - tens of metres, out of the screen - and the ring is empty there', () => {
  const state = hardRun();
  row(state, I.CRUISE_MIN_S, 24, 4);
  assert.equal(state.fish.present, true);
  assert.equal(state.fish.gap, I.FISH_START_GAP_M);
  assert.ok(I.FISH_START_GAP_M >= 20, 'tens of metres');
  const f = RunScore.fishState(state);
  assert.ok(f.lead > 2, `out of the screen (she is on it from a lead of about 1.5; hers is ${f.lead.toFixed(1)})`);
  assert.equal(f.hold, 0);
  assert.ok(Math.abs(f.ring) < 0.01, 'empty where she started');
});

test('she swims a little faster than the measured cruise: holding the pace does not close the distance, a push does', () => {
  const state = hardRun();
  row(state, I.CRUISE_MIN_S, 24, 4);
  const e = eventsOf(state, 'fish_appeared')[0];
  assert.ok(Math.abs(e.speed - 4 * (1 + I.FISH_FIRST_PUSH)) < 0.01, `she swims at ${e.speed}`);
  row(state, 60, 24, 4);                              // holding his cruise
  assert.ok(state.fish.gap >= I.FISH_START_GAP_M - 0.5, `holding the pace does not close it (${state.fish.gap.toFixed(1)} m)`);
  const before = state.fish.gap;
  row(state, 20, 24, 4.6);                            // a push
  assert.ok(state.fish.gap < before - 5, `a push does (${before.toFixed(1)} m -> ${state.fish.gap.toFixed(1)} m)`);
});

test('the ring fills from far as the boat closes in, and runs the other way when the rower is slower than she is', () => {
  const closing = hardRun();
  row(closing, I.CRUISE_MIN_S, 24, 4);
  row(closing, 30, 24, 4.8);
  assert.ok(RunScore.fishState(closing).ring > 0.4, `closing in: ${RunScore.fishState(closing).ring.toFixed(2)}`);
  const slow = hardRun();
  row(slow, I.CRUISE_MIN_S, 24, 4);
  row(slow, 30, 24, 3.3);
  const r = RunScore.fishState(slow).ring;
  assert.ok(r < -0.2 && r >= -1, `slower than she is: ${r.toFixed(2)}`);
  assert.equal(slow.fish.present, true, 'and she is still there');
});

test('she never speeds up while the rower chases her, however he pushes', () => {
  const state = hardRun();
  row(state, I.CRUISE_MIN_S, 24, 4);
  const v0 = state.fish.speed;
  row(state, 40, 24, 4.4);
  assert.equal(state.fish.present, true, 'not caught yet');
  assert.ok(state.fish.speed <= v0 + 1e-9, `she swims at ${state.fish.speed.toFixed(3)}, she started at ${v0.toFixed(3)}`);
});

test('she eases down when the rower cannot hold her pace, and she never jumps', () => {
  // A long way ahead, so she is not lost while she eases: what this test is
  // about is the ease, not the escape.
  const state = cruising(4, { fishStartGapM: 400, fishEasyGapM: 400 });  // small scale: she swims at 4
  let jump = 0;
  let last = state.fish.speed;
  for (let i = 0; i < 180; i++) {
    row(state, 1, 24, 3);
    jump = Math.max(jump, Math.abs(state.fish.speed - last));
    last = state.fish.speed;
  }
  assert.equal(state.fish.present, true, 'she is still on the water');
  assert.ok(state.fish.speed < 3.7, `she has eased down to ${state.fish.speed.toFixed(2)}`);
  assert.ok(state.fish.speed > 3, 'and not below what he does');
  assert.ok(jump < 0.02, `never more than ${jump.toFixed(3)} m/s from one second to the next`);
});

test('the first koi of a session is the easy one: the rower is cold', () => {
  const state = RunScore.createRun();
  row(state, I.CRUISE_MIN_S, 24, 4);
  assert.equal(state.fish.mode, 'easy', 'a session does not start by emptying him');
  assert.equal(state.fish.gap, I.FISH_EASY_GAP_M, 'and she starts nearer in');
  assert.ok(state.fish.speed < 4 * (1 + I.FISH_FIRST_PUSH), 'and she swims barely faster than the cruise');
});

test('easing off lets the koi pull away, and it costs nothing', () => {
  const state = cruising(4);
  const before = state.score;
  const n = rowUntil(state, 3, s => !s.fish.present, 60);
  assert.ok(n >= 5 && n <= 30, `1 m/s slower opens 8 m more, and she is lost in about 15 s (${n} s)`);
  assert.equal(state.fish.landed, false);
  // Let go too far: she is lost. It costs nothing.
  assert.equal(eventsOf(state, 'fish_dived').length, 1, 'she is lost');
  assert.equal(state.fish.bonus, 0);
  // Nothing was taken from the score: only the ground, at the base rate.
  assert.equal(state.score - before, Math.round(n * 3 * I.SCORE_PER_METER));
  // And it leaves no trace: the game never says what was missed.
  assert.equal(RunScore.summarize(state).fish, null);
  // The one that replaces her is an easy one, back at its place.
  rowUntil(state, 3, s => s.fish.present, I.FISH_PAUSE_S + 2);
  assert.equal(state.fish.mode, 'easy');
  assert.equal(state.fish.gap, I.FISH_GAP_M);
});

test('the ring is signed: empty where the koi surfaced, full at the catch, and the other way when it pulls away', () => {
  const state = cruising(4);
  // Surfaced: nothing closed, nothing lost.
  assert.ok(Math.abs(RunScore.fishState(state).ring) < 0.01, 'empty where the koi surfaced');
  // Closing in fills it.
  const closing = cruising(4);
  row(closing, 10, 24, 4.4);
  assert.ok(RunScore.fishState(closing).ring > 0.15, 'closing in fills the ring');
  // Pulling away past where she surfaced: the ring runs the other way - while her `hold`
  // (how warm she is in the scene) has already stopped at zero.
  row(state, 8, 24, 3.5);
  const f = RunScore.fishState(state);
  assert.equal(f.hold, 0);
  assert.ok(f.lead > 1.1 && f.ring < -0.1 && f.ring > -1, `the ring reads ${f.ring.toFixed(2)}`);
  // It goes on towards -1 as she gets further, and a koi pulling away is on it
  // however far the scene can draw her.
  let last = f.ring;
  for (let i = 0; i < 6 && state.fish.present; i++) {
    row(state, 1, 24, 3.5);
    const r = RunScore.fishState(state);
    if (!r.present) break;
    assert.ok(r.ring <= last, 'it only empties further while the koi gains');
    assert.ok(r.ring >= -1, 'and never past the full turn');
    last = r.ring;
  }
  // Closing in all the way: full at the catch.
  const close = cruising(4);
  rowUntil(close, 4.4, s => s.fish.landed, 60);
  assert.equal(RunScore.fishState(close).ring, 1, 'caught: the ring is full for the beat');
  // And with no koi at all, it reads empty - it is still drawn.
  const none = RunScore.createRun();
  assert.equal(RunScore.fishState(none).ring, 0);
});

test('the game says how many koi this session has landed, and that does not go back', () => {
  const state = cruising(4);
  assert.equal(RunScore.fishState(state).count, 0, 'none yet');
  rowUntil(state, 4.4, s => s.fish.landed, 60);
  assert.equal(RunScore.fishState(state).count, 1, 'one landed');
  // It stays through the beat, through the next koi surfacing, and through that one
  // pulling away: the rower has one, and keeps it.
  rowUntil(state, 4, s => s.fish.present, I.FISH_PAUSE_S + 2);
  assert.equal(RunScore.fishState(state).count, 1, 'the next koi is on the water: still one');
  rowUntil(state, 3, s => !s.fish.present, 60);
  assert.equal(RunScore.fishState(state).count, 1, 'and the next one lost: still one');
  assert.equal(RunScore.fishState(RunScore.createRun()).count, 0, 'a new run starts at none');
});

test('the ring has no jump where it changes direction', () => {
  // A rower who closes in a little and then eases off crosses the surfacing
  // distance: the ring must go through zero, not hop from one side to the other.
  const state = cruising(4);
  row(state, 6, 24, 4.3);
  const seen = [RunScore.fishState(state).ring];
  for (let i = 0; i < 14 && state.fish.present; i++) {
    row(state, 1, 24, 3.7);
    if (state.fish.present) seen.push(RunScore.fishState(state).ring);
  }
  assert.ok(seen.some(r => r > 0.02), 'it was on the filling side');
  assert.ok(seen.some(r => r < -0.02), 'and it ended on the other');
  for (let i = 1; i < seen.length; i++) {
    assert.ok(Math.abs(seen[i] - seen[i - 1]) < 0.2, `no jump: ${seen[i - 1].toFixed(2)} then ${seen[i].toFixed(2)}`);
  }
});

test('the koi pulling away shows as a lead of more than one', () => {
  const state = cruising(4);
  row(state, 6, 24, 3.5);
  assert.ok(RunScore.fishState(state).lead > 1.1);
  assert.equal(RunScore.fishState(state).hold, 0, 'and none of the distance is closed');
});

test('after a landing the beat is taken, then the next koi surfaces', () => {
  const state = cruising(4);
  rowUntil(state, 4.4, s => s.fish.landed, 60);
  for (let i = 1; i < I.FISH_PAUSE_S; i++) {
    row(state, 1, 24, 4);
    assert.equal(state.fish.present, false, `still the beat, ${i} s in`);
    assert.equal(state.fish.landed, true);
  }
  row(state, 1, 24, 4);
  assert.equal(state.fish.present, true, 'the next koi is on the water');
  assert.equal(state.fish.landed, false, 'and the last one is behind');
  assert.equal(RunScore.fishState(state).lead, 1);
  assert.equal(eventsOf(state, 'fish_appeared').length, 2);
});

test('the game breathes: an easy koi is followed by a random one, a random one by an easy one', () => {
  // The first koi of the session is the easy one.
  const state = RunScore.createRun();
  row(state, I.CRUISE_MIN_S, 24, 4);
  assert.equal(state.fish.mode, 'easy');
  // Caught, and that one cost nothing: the next is drawn at random.
  rowUntil(state, 4.6, s => s.fish.landed, 120);
  rowUntil(state, 4, s => s.fish.present, I.FISH_PAUSE_S + 2);
  assert.equal(state.fish.mode, 'random', 'after an easy one, the game tightens again');
  assert.equal(state.fish.gap, I.FISH_START_GAP_M, 'and it comes from far away');
  assert.ok(state.fish.push >= I.FISH_EASY_PUSH - 1e-9 && state.fish.push <= I.FISH_FIRST_PUSH + 1e-9,
    `she swims between ${(I.FISH_EASY_PUSH * 100).toFixed(0)} % and ${(I.FISH_FIRST_PUSH * 100).toFixed(0)} % faster than the cruise (${(state.fish.push * 100).toFixed(1)} %)`);
  // Caught again: the rower has emptied himself, so the next is a breather.
  rowUntil(state, 5.4, s => s.fish.landed, 200);
  rowUntil(state, 4, s => s.fish.present, I.FISH_PAUSE_S + 2);
  assert.equal(state.fish.mode, 'easy', 'after a hard one, a breather');
  assert.equal(state.fish.gap, I.FISH_EASY_GAP_M, 'nearer in, so the chase is shorter');
  assert.ok(state.fish.push <= I.FISH_EASY_PUSH + 1e-9, 'and barely faster than the cruise');
});

test('the random one is harder than the breather, and the breather is taken with a small push', () => {
  const state = RunScore.createRun();
  row(state, I.CRUISE_MIN_S, 24, 4);                   // the easy one
  rowUntil(state, 4.6, s => s.fish.landed, 120);
  rowUntil(state, 4, s => s.fish.present, I.FISH_PAUSE_S + 2);
  assert.equal(state.fish.mode, 'random');
  assert.ok(state.fish.push > I.FISH_EASY_PUSH, `she swims ${(state.fish.push * 100).toFixed(1)} % faster than the cruise`);
  // And the breather that follows is taken with a small push.
  rowUntil(state, 5.4, s => s.fish.landed, 200);
  rowUntil(state, 4, s => s.fish.present, I.FISH_PAUSE_S + 2);
  assert.equal(state.fish.mode, 'easy');
  assert.ok(state.fish.push <= I.FISH_EASY_PUSH + 1e-9, 'she swims barely faster than the cruise');
});

test('a koi that was let go too far is lost: the one that replaces her is an easy one, at its place', () => {
  const state = cruising(4);
  rowUntil(state, 3, s => !s.fish.present, 60);       // eased off: she is lost
  assert.equal(eventsOf(state, 'fish_dived').length, 1);
  rowUntil(state, 3, s => s.fish.present, I.FISH_PAUSE_S + 2);
  assert.equal(state.fish.mode, 'easy', 'the one that replaces her is an easy one');
  assert.equal(state.fish.gap, I.FISH_GAP_M, 'back at its place');
});

test('with the koi switched off, nothing surfaces', () => {
  const state = RunScore.createRun();
  RunScore.setFishEnabled(state, false);
  row(state, 120, 24, 4);
  assert.equal(state.fish.present, false);
  assert.equal(state.fish.landed, false);
  assert.ok(!state.events.some(e => e.type === 'fish_appeared'), 'the koi is never announced');
  assert.equal(RunScore.fishState(state).present, false);
  assert.equal(RunScore.summarize(state).fish, null);
});

test('the koi can be switched off after it surfaced', () => {
  const state = cruising(4);
  assert.equal(state.fish.present, true);
  RunScore.setFishEnabled(state, false);
  assert.equal(state.fish.present, false, 'the water empties');
  assert.equal(RunScore.fishState(state).present, false);
  row(state, 30, 24, 4.4);
  assert.equal(state.fish.count, 0, 'and nothing is landed');
});

test('the koi is worth more when the chain is higher', () => {
  const state = cruising(4);
  // Hold the chain at x3 for the whole chase.
  let guard = 0;
  while (!state.fish.landed && guard++ < 120) {
    state.heat = 2.5; state.multiplier = 3;
    row(state, 1, 24, 4.4);
  }
  assert.equal(state.fish.bonus, I.FISH_BONUS * 3);
});

test('the koi never touches the base points', () => {
  // The same rowing twice: once with the koi worth something, once with
  // it worth nothing. The ground covered is the same - the only
  // difference in the score is the koi.
  const withKoi = cruising(4);
  const plain = cruising(4, { fishBonus: 0 });
  rowUntil(withKoi, 4.4, s => s.fish.landed, 120);
  rowUntil(plain, 4.4, s => s.fish.landed, 120);
  assert.ok(withKoi.fish.landed && plain.fish.landed, 'the koi was landed either way');
  assert.equal(plain.fish.bonus, 0);
  assert.equal(withKoi.score - plain.score, withKoi.fish.bonus);
});

test('many koi: each landing counts, and the summary says how many', () => {
  const state = cruising(4);
  for (let k = 1; k <= 3; k++) {
    // Chase each koi a little faster than it swims.
    let guard = 0;
    while (!state.fish.landed && guard++ < 300) {
      const mps = state.fish.present ? state.fish.speed * 1.08 : 4;
      row(state, 1, 24, mps);
    }
    assert.equal(state.fish.count, k);
    // Let the beat pass and the next one surface.
    rowUntil(state, 4, s => s.fish.present, 10);
  }
  const s = RunScore.summarize(state);
  assert.equal(s.fish.count, 3);
  assert.equal(s.fish.bonus, state.fish.bonus);
  assert.equal(eventsOf(state, 'fish_landed').length, 3);
});

test('the koi follows the rower\'s cruise slowly: a first measure that was a little high is not for ever', () => {
  // Measured while the rower was doing 4.1, then they settle at 4.0. A koi
  // that kept 4.1 for good would pull away by 0.1 m/s - a whole distance more
  // in 100 s, and gone (it is gone at twice the distance it surfaced at); one
  // that eases towards what the rower is really doing is still there, a little
  // further off.
  const state = hardRun();
  row(state, I.CRUISE_MIN_S, 24, 4.1);
  assert.equal(state.fish.present, true);
  const surfaced = state.fish.speed;
  row(state, 100, 24, 4.0);
  assert.equal(eventsOf(state, 'fish_dived').length, 0, 'still on the water');
  // She has come down a long way from where she surfaced...
  assert.ok(state.fish.speed < surfaced - 0.05, `she swims at ${state.fish.speed.toFixed(3)}, she surfaced at ${surfaced.toFixed(3)}`);
  // ...but she keeps half of her margin over his cruise (KOI_EASE_FLOOR), so
  // the difference between them is still there.
  const floor = 4.0 * (1 + I.FISH_FIRST_PUSH * I.KOI_EASE_FLOOR);
  assert.ok(state.fish.speed >= floor - 1e-9, `she swims at ${state.fish.speed.toFixed(3)}, the floor is ${floor.toFixed(3)}`);
  assert.ok(RunScore.fishState(state).lead > 1, 'a little further off than it surfaced');
});

test('she keeps half of her margin while the rower chases her: the difference between them is the game', () => {
  // A long way ahead, so she is not lost while the test runs: what it is
  // about is the margin.
  const state = hardRun({ fishStartGapM: 400, fishEasyGapM: 400 });
  row(state, I.CRUISE_MIN_S, 24, 4);
  const surfaced = state.fish.speed;
  assert.ok(Math.abs(surfaced - 4 * (1 + I.FISH_FIRST_PUSH)) < 0.01, `she surfaces at ${surfaced.toFixed(3)}`);
  // The rower holds his cruise: she comes down towards him, but she does not
  // become him. She keeps half of her margin, for ever.
  row(state, 300, 24, 4);
  const floor = 4 * (1 + I.FISH_FIRST_PUSH * I.KOI_EASE_FLOOR);
  assert.ok(state.fish.speed >= floor - 1e-9, `she swims at ${state.fish.speed.toFixed(3)}, the floor is ${floor.toFixed(3)}`);
  assert.ok(state.fish.speed < 4 * (1 + I.FISH_FIRST_PUSH), 'and she has come down from where she surfaced');
  // So a rower who holds his pace never closes the distance: the gap grows.
  assert.ok(state.fish.gap > I.FISH_START_GAP_M, `the gap is ${state.fish.gap.toFixed(1)} m`);
});

test('but a push is not followed: it is the way to close the distance', () => {
  // 30 s at +8% changes the koi's own pace by a fifth of that, so the
  // boat still gains on it.
  const state = cruising(4);
  row(state, 30, 24, 4.32);
  assert.ok(state.fish.speed < 4.0 + 0.32 * 0.3, `the koi is at ${state.fish.speed.toFixed(3)}, not at the boat's 4.32`);
  assert.ok(RunScore.fishState(state).lead < 0.7, 'and the boat has gained on it');
});

test('the koi does not depend on the chain or the stroke rate', () => {
  // Same speed, wildly different cadences: the koi sees metres, not strokes.
  const a = RunScore.createRun();
  const b = RunScore.createRun();
  for (let i = 0; i < 60; i++) { row(a, 1, 18, 4.3); row(b, 1, 34, 4.3); }
  assert.deepEqual(
    [a.fish.present, a.fish.count, Math.round(a.fish.gap * 100)],
    [b.fish.present, b.fish.count, Math.round(b.fish.gap * 100)]);
});

test('the distance to the koi neither twitches nor drifts with the packets\' timing', () => {
  // A perfectly steady rower at 4 m/s, as the machine really delivers it:
  // whole metres, packets arriving up to half a second early or late.
  // Taken packet by packet that is +-2 m of distance to the koi from the
  // Bluetooth alone, and a koi that twitches by that much cannot be
  // watched. And the speed the koi was given is a measurement with an
  // error: left alone it piles up into a koi that creeps in or out, and
  // a steady rower would land it or lose it by luck.
  const state = RunScore.createRun();
  const j = jitter(5);
  let d = 0, lastT = 0, previous = null, koi = null, worst = 0, seen = 0;
  for (let k = 1; k <= 400; k++) {
    d += 4;
    lastT = Math.max(lastT + 0.2, k + j());
    RunScore.tick(state, { activeSeconds: lastT, distance: Math.floor(d), strokes: k / 2, spm: 24, watts: 150 });
    if (!state.fish.present) { previous = null; continue; }
    if (koi !== state.fish.chaseT) { koi = state.fish.chaseT; previous = null; }
    if (previous !== null) worst = Math.max(worst, Math.abs(state.fish.gap - previous));
    previous = state.fish.gap;
    seen++;
  }
  assert.ok(seen > 300, 'there was a koi to watch');
  // The twitch is the machine's own whole metres (four of them a second at
  // this speed) coming in one at a time, damped by the smoothing. It grows
  // with the koi's own speed - she swims faster, so the distance moves more
  // between two packets - but it stays a hand's width on a distance of
  // tens of metres.
  assert.ok(worst < 1.5, `it never moves more than ${worst.toFixed(2)} m between two packets`);
  assert.equal(state.fish.count, 0, 'a steady rower does not land it by luck');
  assert.equal(eventsOf(state, 'fish_dived').length, 0, 'nor lose it');
});

// -- the rower stops -----------------------------------------------------------
//
// A session on the phone (2026-11-27) ended with the rower stopping, and the koi
// stopping with them, frozen on the water for the five seconds before the pause
// came: the game only moved on a packet, and a rower who stops sends none. The
// koi swims at its own speed whether or not the boat does: with no packets, the
// boat has not moved, and the koi leaves.

// What the app tells the game when the rower has been silent: the clock moved,
// the distance did not.
const silentFor = (state, seconds) => ({ activeSeconds: state.lastTickT + seconds, distance: state.lastDistance });

test('a koi swims away when the rower stops, without waiting for a packet', () => {
  const state = cruising(4);
  row(state, 10, 24, 4);                          // holding the pace: the koi is 8 m ahead
  assert.equal(state.fish.present, true);
  // The rower stops. Half a second at a time, as the watchdog ticks: the koi
  // swims on at 4 m/s, and in a few seconds she is as far as she gets - and
  // then she is lost.
  let far = null;
  for (let i = 1; i <= 20 && far === null; i++) {
    RunScore.idle(state, silentFor(state, 0.5));
    if (!state.fish.present) far = i * 0.5;
  }
  assert.ok(far !== null, 'she swam away');
  assert.ok(far <= 4, `in ${far} s: 8 m more at 4 m/s is 2 s`);
  assert.equal(state.fish.present, false, 'and she is lost');
  assert.equal(eventsOf(state, 'fish_dived').length, 1);
  assert.equal(state.fish.landed, false, 'it was not landed: the boat did not move');
  assert.equal(RunScore.summarize(state).fish, null, 'and it leaves no trace');
});

test('a koi that was not far at all still leaves, at its own pace', () => {
  const state = cruising(4);
  rowUntil(state, 4.4, s => RunScore.fishState(s).lead < 0.3, 60);   // nearly landed
  assert.equal(state.fish.present, true);
  const before = state.fish.gap;
  RunScore.idle(state, silentFor(state, 1));
  // A second at about 4 m/s with the boat standing: it is 4 m further, from where it
  // really was (the distance shown lags the boat a little while closing in).
  assert.ok(state.fish.gap > before + 2, `it swam on: ${before.toFixed(1)} m -> ${state.fish.gap.toFixed(1)} m`);
});

test('the silence does not smooth the koi away slowly: the distance is not averaged over packets that never came', () => {
  const state = cruising(4);
  row(state, 10, 24, 4);
  RunScore.idle(state, silentFor(state, 2));
  // 2 s at 4 m/s with a boat that has not moved: 8 m more, at once - not a
  // share of it, as a jittering packet would be.
  assert.ok(state.fish.gap > I.FISH_GAP_M + 7, `gap ${state.fish.gap.toFixed(1)}`);
});

test('silence with no koi on the water starts nothing', () => {
  const state = RunScore.createRun();
  row(state, 20, 24, 4);                          // too early for a koi
  assert.equal(RunScore.idle(state, silentFor(state, 3)), null);
  assert.equal(state.fish.present, false);
  const landed = cruising(4);
  rowUntil(landed, 4.4, s => s.fish.landed, 60);  // the beat after a landing
  const appeared = eventsOf(landed, 'fish_appeared').length;
  // Longer than the beat: the next koi would surface in the middle of it...
  for (let i = 0; i < I.FISH_PAUSE_S * 2; i++) RunScore.idle(landed, silentFor(landed, 1));
  // ...and be gone again by the end - so it is the events that say whether it ever came.
  assert.equal(eventsOf(landed, 'fish_appeared').length, appeared, 'a rower who has stopped is not given the next koi');
  assert.equal(landed.fish.present, false);
});

test('silence does not touch the score or the chain', () => {
  const state = cruising(4);
  row(state, 10, 24, 4);
  const score = state.score, heat = state.heat;
  for (let i = 0; i < 6; i++) RunScore.idle(state, silentFor(state, 0.5));
  assert.equal(state.score, score);
  assert.equal(state.heat, heat);
});

test('when the session is paused the koi lets go, wherever it is', () => {
  const state = cruising(4);
  row(state, 10, 24, 4);
  const evt = RunScore.release(state);
  assert.equal(evt.type, 'fish_dived');
  assert.equal(state.fish.present, false);
  assert.equal(state.fish.landed, false);
  assert.equal(RunScore.release(state), null, 'and once is enough');
  assert.equal(RunScore.summarize(state).fish, null);
});

test('a new run forgets the koi', () => {
  const state = cruising(4);
  rowUntil(state, 4.4, s => s.fish.landed, 120);
  RunScore.reset(state);
  assert.equal(state.fish.present, false);
  assert.equal(state.fish.landed, false);
  assert.equal(state.fish.count, 0);
  assert.equal(state.fish.bonus, 0);
  assert.equal(state.track.length, 0);
});

// -- the cruising speed ------------------------------------------------------
//
// The hard part. It has to be the speed the rower can hold, measured from
// packets that arrive up to half a second early or late with a distance
// in whole metres.

// A deterministic jitter, so the test is the same every time.
function jitter(seed) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff - 0.5; };
}

// Packets at one a second: whole metres on the machine's own clock, arriving
// with +-0.5 s of jitter on the app's.
function track(speedAt, seconds, seed) {
  const j = jitter(seed || 1);
  const out = [];
  let d = 0, lastT = 0;
  for (let k = 1; k <= seconds; k++) {
    d += speedAt(k);
    lastT = Math.max(lastT + 0.2, k + j());
    out.push({ t: lastT, d: Math.floor(d) });
  }
  return out;
}

test('the cruising speed of a steady rower, through jitter and whole metres', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const tr = track(() => 4, 60, seed);
    const v = I.cruiseSpeed(tr, tr[tr.length - 1].t, I.CRUISE_WINDOW_S);
    assert.ok(Math.abs(v - 4) < 0.1, `seed ${seed}: ${v.toFixed(3)} m/s, the rower does 4`);
  }
});

test('the cruising speed follows a change of pace, and in under a window', () => {
  const tr = track(k => (k <= 40 ? 4 : 3.5), 70, 3);
  const at = (t) => I.cruiseSpeed(tr.filter(p => p.t <= t), t, I.CRUISE_WINDOW_S);
  assert.ok(Math.abs(at(40) - 4) < 0.1);
  assert.ok(Math.abs(at(70) - 3.5) < 0.1, 'a window after the change it has caught up');
  const mid = at(50);
  assert.ok(mid < 4 && mid > 3.5, 'and half way through it is half way');
});

test('a short burst moves the cruising speed by less than the burst', () => {
  // Five seconds at +25% in a 30 s window: a sixth of the window.
  const tr = track(k => (k > 55 && k <= 60 ? 5 : 4), 60, 2);
  const v = I.cruiseSpeed(tr, tr[tr.length - 1].t, I.CRUISE_WINDOW_S);
  assert.ok(v > 4.1 && v < 4.5, `${v.toFixed(2)}: it noticed, but a sprint is not the cruise`);
});

test('there is no cruising speed without enough to measure it on', () => {
  assert.equal(I.cruiseSpeed([], 10, 20), null);
  const few = track(() => 4, 5, 1);
  assert.equal(I.cruiseSpeed(few, 5, 20), null, 'five packets are not a speed');
  // Packets that stopped coming: the window is mostly empty.
  const old = track(() => 4, 30, 1).filter(p => p.t < 12);
  assert.equal(I.cruiseSpeed(old, 40, 20), null);
});

// -- summary ---------------------------------------------------------------

test('the summary is stable and shaped for the payload', () => {
  const state = startRun(20);
  row(state, 40, 23, 3);
  const s = RunScore.summarize(state);
  assert.equal(s.version, RunScore.VERSION);
  assert.equal(typeof s.score, 'number');
  assert.ok(s.score > 0);
  assert.ok(s.flowSeconds > 0);
  assert.ok(s.distanceAtFlow > 0);
  assert.equal(typeof s.barSpm, 'number');
  assert.equal(typeof s.liftSpm, 'number');
});

test('a new run resets everything', () => {
  const state = startRun(20);
  row(state, 20, 23, 3);
  assert.ok(state.score > 0);
  RunScore.reset(state);
  assert.equal(state.score, 0);
  assert.equal(state.multiplier, 1);
  assert.equal(state.refSpm, null);
  assert.equal(state.samples.length, 0);
  assert.equal(state.events.length, 0);
});

test('the run emits the events the view layer needs', () => {
  const state = startRun(20);
  row(state, 15, 23, 3);                    // lift appears, then a tier
  const types = state.events.map(e => e.type);
  assert.ok(types.includes('flow_entered'));
  assert.ok(types.includes('chain_up'));
  row(state, 15, 20, 3);                    // and the lift goes away
  assert.ok(state.events.map(e => e.type).includes('flow_left'));
});
