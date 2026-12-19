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
const RunScore = require('../app/run_score.js');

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

// The koi is a goal the rower can reach: she swims a little under the
// speed he is known to hold, so rowing at his own average closes in on
// her. The rowing here is plain on purpose - a constant speed in metres
// a second - so every distance below is arithmetic, not luck.

const eventsOf = (state, type) => state.events.filter(e => e.type === type);

// A run whose koi is drawn from a known average speed, with the random
// taken out of the margin: these tests are about the mechanics.
function knownRun(mps, opts) {
  return RunScore.createRun(Object.assign({
    knownSpeed: mps,
    fishMarginMin: 0.10, fishMarginMax: 0.10
  }, opts));
}

// Row until done(state) or limit seconds, one second at a time.
function rowUntil(state, mps, done, limit) {
  let n = 0;
  while (n < limit && !done(state)) { row(state, 1, 24, mps); n++; }
  return n;
}

test('no koi in the first seconds of a session', () => {
  const state = knownRun(4);
  row(state, I.FISH_FIRST_S - 1, 24, 4);
  assert.equal(state.fish.present, false, 'the start is not a pace');
  row(state, 1, 24, 4);
  assert.equal(state.fish.present, true);
  assert.equal(eventsOf(state, 'fish_appeared').length, 1);
});

test('a rower who is not rowing never sees a koi', () => {
  const state = RunScore.createRun();
  row(state, 120, 0, 0);
  assert.equal(state.fish.present, false);
  const slow = RunScore.createRun();
  row(slow, 120, 24, 0.5);           // drifting, not rowing
  assert.equal(slow.fish.present, false);
});

test('she swims a little under the speed the rower is known to hold', () => {
  const state = knownRun(4);
  row(state, I.FISH_FIRST_S, 24, 4);
  const e = eventsOf(state, 'fish_appeared')[0];
  assert.ok(Math.abs(e.speed - 3.6) < 0.01, 'she swims at ' + e.speed + ' m/s, his average is 4');
  assert.equal(state.fish.gap, I.FISH_START_GAP_M);
  const f = RunScore.fishState(state);
  assert.equal(f.present, true);
  assert.equal(f.hold, 0, 'with none of the distance closed');
});

test('rowing at his own average closes the distance and lands her', () => {
  const state = knownRun(4);
  row(state, I.FISH_FIRST_S, 24, 4);
  const n = rowUntil(state, 4, s => s.fish.landed, 200);
  assert.ok(n >= 15 && n <= 35, '8 m at 0.4 m/s takes about 20 s (' + n + ' s)');
  const f = RunScore.fishState(state);
  assert.equal(f.present, false);
  assert.equal(f.landed, true);
  assert.equal(state.fish.count, 1);
  assert.ok(state.fish.bonus > 0, 'landing her is worth something');
  assert.deepEqual(RunScore.summarize(state).fish, { name: 'koi', count: 1, bonus: state.fish.bonus });
});

test('the harder he rows, the sooner she is landed', () => {
  const slow = knownRun(4);
  row(slow, I.FISH_FIRST_S, 24, 4);
  const a = rowUntil(slow, 4, s => s.fish.landed, 200);
  const fast = knownRun(4);
  row(fast, I.FISH_FIRST_S, 24, 4);
  const b = rowUntil(fast, 4.4, s => s.fish.landed, 200);
  assert.ok(b < a, '+10 % lands her sooner (' + b + ' s against ' + a + ' s)');
});

test('the ring fills as the boat closes in, and runs the other way when she pulls away', () => {
  const closing = knownRun(4, { fishStartGapM: 40 });
  row(closing, I.FISH_FIRST_S, 24, 4);
  row(closing, 20, 24, 4.4);
  assert.ok(RunScore.fishState(closing).ring > 0.1, 'closing in: ' + RunScore.fishState(closing).ring.toFixed(2));
  const away = knownRun(4, { fishStartGapM: 40, fishTiredShare: 0 });   // she does not come down
  row(away, I.FISH_FIRST_S, 24, 4);
  row(away, 20, 24, 3);
  assert.ok(RunScore.fishState(away).ring < 0, 'slower than she is: ' + RunScore.fishState(away).ring.toFixed(2));
  assert.equal(away.fish.present, true, 'and she is still there');
});

test('she never speeds up, however hard he pushes', () => {
  const state = knownRun(4, { fishStartGapM: 400 });
  row(state, I.FISH_FIRST_S, 24, 4);
  const v0 = state.fish.speed;
  for (let i = 0; i < 60; i++) row(state, 1, 24, state.fish.speed * 1.3);
  assert.ok(state.fish.speed <= v0 + 1e-9, 'she swims at ' + state.fish.speed.toFixed(3) + ', she started at ' + v0.toFixed(3));
});

test('a rower who is clearly tired is not left behind: she comes down to him', () => {
  const state = knownRun(4, { fishStartGapM: 400 });   // far, so the escape does not end the test
  row(state, I.FISH_FIRST_S, 24, 4);
  const v0 = state.fish.speed;
  row(state, 60, 24, 3);                                // 25 % under his average
  assert.ok(state.fish.speed < v0 - 0.2, 'she came down from ' + v0.toFixed(2) + ' to ' + state.fish.speed.toFixed(2));
  assert.ok(state.fish.speed <= 3 * 0.95 + 0.05, 'to a little under what he is doing');
  assert.equal(state.fish.present, true);
});

test('a rower who is only a little under his average is not treated as tired', () => {
  const state = knownRun(4, { fishStartGapM: 400 });
  row(state, I.FISH_FIRST_S, 24, 4);
  const v0 = state.fish.speed;
  row(state, 60, 24, 3.8);                              // 5 % under: not tired
  assert.ok(Math.abs(state.fish.speed - v0) < 1e-9, 'she keeps her pace');
});

test('two koi are never quite the same: the margin is drawn from the session', () => {
  // The margin comes out of the session - the moment she surfaces, the speed
  // the rower holds then, the distance he has covered, and how many koi came
  // before her. Not a coin toss: a capture that is replayed has to meet the
  // koi the recording holds, and a toss would make it meet another one.
  const margins = new Set();
  for (let i = 0; i < 12; i++) {
    const base = 2 + i * 0.1;
    const state = RunScore.createRun({ knownSpeed: base });
    row(state, I.FISH_FIRST_S, 24, 4);
    margins.add(state.fish.margin.toFixed(4));
    const v = state.fish.speed;
    assert.ok(v <= base * (1 - I.FISH_MARGIN_MIN) + 1e-6 && v >= base * (1 - I.FISH_MARGIN_MAX) - 1e-6,
      'always under his average, and never by more than the most she takes off (' + v + ')');
  }
  assert.ok(margins.size > 3, 'the margin is drawn from the session (' + margins.size + ' different margins)');
});

test('the same session always meets the same koi: a recorded session can be replayed', () => {
  // The koi's margin is drawn from the session itself, not from the
  // machine's clock. A capture that is replayed has to meet the koi the
  // recording holds - with a coin toss it would meet another one, and the
  // replay would be a different session.
  const marginOf = () => {
    const state = RunScore.createRun({ knownSpeed: 4 });
    row(state, I.FISH_FIRST_S, 24, 4);
    return state.fish.margin;
  };
  assert.equal(marginOf(), marginOf(), 'the same session gives the same koi');
});

test('with nothing known of the rower, she swims from the average of the session', () => {
  const state = RunScore.createRun({ fishMarginMin: 0.10, fishMarginMax: 0.10 });
  row(state, I.FISH_FIRST_S, 24, 4);
  const e = eventsOf(state, 'fish_appeared')[0];
  assert.ok(Math.abs(e.speed - 3.6) < 0.05, 'she swims at ' + e.speed + ' m/s, the session averages 4');
});

test('the app can tell the game what the rower is known to hold, and it sticks', () => {
  const state = RunScore.createRun({ fishMarginMin: 0.10, fishMarginMax: 0.10 });
  RunScore.setKnownSpeed(state, 3.2);
  row(state, I.FISH_FIRST_S, 24, 5);                    // rowing far above it
  const e = eventsOf(state, 'fish_appeared')[0];
  assert.ok(Math.abs(e.speed - 3.2 * 0.9) < 0.01, 'she swims from the known 3.2 m/s (' + e.speed + ')');
  RunScore.reset(state);
  assert.equal(state.tuning.knownSpeed, 3.2, 'a new run keeps what is known of the rower');
});

test('a koi that was let go too far is lost, and it costs nothing', () => {
  const state = knownRun(4, { fishTiredShare: 0 });
  row(state, I.FISH_FIRST_S, 24, 4);
  const before = state.score;
  rowUntil(state, 0, s => !s.fish.present, 400);        // he stops rowing
  assert.equal(eventsOf(state, 'fish_dived').length, 1);
  assert.equal(state.fish.count, 0);
  assert.ok(state.score >= before, 'nothing is taken away');
});

test('the chase has a limit: a koi does not wait for ever', () => {
  const state = knownRun(4, { fishStartGapM: 400, fishChaseMaxS: 30 });
  row(state, I.FISH_FIRST_S, 24, 4);
  row(state, 31, 24, state.fish.speed);                 // exactly her pace: nothing moves
  assert.equal(eventsOf(state, 'fish_dived').length, 1);
});

test('after a landing the beat is taken, then the next koi surfaces', () => {
  const state = knownRun(4);
  row(state, I.FISH_FIRST_S, 24, 4);
  rowUntil(state, 4.6, s => s.fish.landed, 200);
  assert.equal(state.fish.count, 1);
  row(state, I.FISH_PAUSE_S + 2, 24, 4);
  assert.equal(eventsOf(state, 'fish_appeared').length, 2);
});

test('landing her is worth what the chain says at that moment', () => {
  const state = knownRun(4);
  row(state, I.FISH_FIRST_S, 24, 4);
  let mult = state.multiplier;
  while (!state.fish.landed) { mult = state.multiplier; row(state, 1, 24, 4.6); }
  const landed = eventsOf(state, 'fish_landed')[0];
  assert.equal(landed.bonus, I.FISH_BONUS * mult);
  assert.equal(state.fish.bonus, landed.bonus);
});

test('with the koi switched off, nothing surfaces', () => {
  const state = knownRun(4);
  RunScore.setFishEnabled(state, false);
  row(state, 200, 24, 4);
  assert.equal(eventsOf(state, 'fish_appeared').length, 0);
  assert.equal(RunScore.fishState(state).calibration, null);
});

test('a new run forgets the koi', () => {
  const state = knownRun(4);
  row(state, I.FISH_FIRST_S, 24, 4);
  assert.equal(state.fish.present, true);
  RunScore.reset(state);
  assert.equal(state.fish.present, false);
  assert.equal(state.fish.count, 0);
});

// -- the rower stops ---------------------------------------------------------

test('a koi swims away when the rower stops, without waiting for a packet', () => {
  const state = knownRun(4);
  row(state, I.FISH_FIRST_S, 24, 4);
  const before = state.fish.gap;
  const evt = RunScore.idle(state, { activeSeconds: state.totalSeconds + 15, distance: state.lastDistance });
  assert.equal(evt && evt.type, 'fish_dived');
  assert.ok(state.fish.gap > before);
});

test('silence with no koi on the water starts nothing', () => {
  const state = knownRun(4);
  row(state, 10, 24, 4);
  const evt = RunScore.idle(state, { activeSeconds: state.totalSeconds + 5, distance: state.lastDistance });
  assert.equal(evt, null);
  assert.equal(state.fish.present, false);
});

test('when the session is paused the koi lets go, wherever it is', () => {
  const state = knownRun(4);
  row(state, I.FISH_FIRST_S, 24, 4);
  const evt = RunScore.release(state);
  assert.equal(evt && evt.type, 'fish_dived');
  assert.equal(state.fish.present, false);
});

// The colour of the koi says how hard she is: 0 easy, 0.5 middling, 1 hard.
const DRAWN = { fishMarginMin: 0.06, fishMarginMax: 0.14 };

test('a koi surfaces as easy, middling or hard, by what she takes off the average', () => {
  const state = knownRun(4, DRAWN);
  assert.equal(RunScore.fishState(state).tough, 0.5, 'no koi yet: the middle');
  row(state, I.FISH_FIRST_S, 24, 4);
  const f = state.fish;
  [[0.065, 1], [0.10, 0.5], [0.135, 0]].forEach(([margin, tough]) => {
    f.margin = margin;
    f.speed = f.startSpeed = 4 * (1 - margin);
    assert.equal(RunScore.fishState(state).tough, tough, 'margin ' + margin);
  });
});

test('a hard koi that eases off for a tired rower turns colour gently, down to easy', () => {
  const state = knownRun(4, DRAWN);
  row(state, I.FISH_FIRST_S, 24, 4);
  const f = state.fish;
  f.margin = 0.065;
  f.speed = f.startSpeed = 4 * (1 - f.margin);
  let last = RunScore.fishState(state).tough;
  assert.equal(last, 1);
  for (let s = 0; s < 40 && f.present; s++) {
    row(state, 1, 22, 3.3);
    const now = RunScore.fishState(state).tough;
    assert.ok(now <= last, 'never harder again');
    assert.ok(last - now < 0.35, 'no jump: ' + last.toFixed(2) + ' to ' + now.toFixed(2));
    last = now;
  }
  assert.equal(last, 0, 'she ends easy');
});
