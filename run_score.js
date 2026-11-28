// =====================================================================
// run_score.js - the game layer: score, flow chain and pushes for a free
// rowing session.
//
// A session here is NOT a workout. There is no programme, no duration to
// pick, no interval to follow, no plan. The session is the run, and the
// run is scored. This module owns the scoring state machine and nothing
// else: no DOM, no network, no timers of its own. It is driven by the
// same per-tick snapshot the coaching module gets, and it emits events
// the view layer can react to.
//
// The design goal is Alto's Odyssey, not a fitness app:
//
//   - The player is never told to go faster. The bar is derived from
//     what they just did, so it always sits just above their own recent
//     effort - and it never nags.
//
//   - Speed is the multiplier, not the goal. Points come from distance
//     covered while in flow, so what is rewarded is sustained quality,
//     and the way to earn more is to hold a higher rate.
//
//   - Leaving the flow does not fail the run, it bleeds the chain a tier
//     at a time.
//
// Two numbers do all the work, and both are continuous - no threshold,
// no knife edge. That matters: a hard gate on a noisy signal (the
// machine's stroke rate jitters by a few tenths of a stroke per minute)
// is a cliff, not a game. Measured on simulated sessions, half a stroke
// per minute of threshold moved the time spent in flow from 0% to 99%.
//
//   NORM = median cadence of the last 30 s. Your own recent effort, and
//          the thing everything else is measured against.
//
//   LIFT = rate - NORM. How far above your own norm you are right now,
//          in strokes per minute. This is the whole game:
//
//            LIFT > 0   the chain builds, and it builds faster the
//                       harder you push;
//            LIFT <= 0  the chain bleeds.
//
// There is no gate to fall through. A steady rower sits at LIFT ~ 0 and
// keeps the base points but builds no chain; a rower who pushes sits at
// LIFT ~ 3 and builds one tier every five seconds.
//
// The ratchet is automatic, because NORM follows the effort: push and
// the norm rises, so the lift shrinks, so you have to push more to keep
// the chain - and ease off and the norm comes back down to meet you.
// The risk of a push is therefore built into the mechanics: it raises
// the very bar you have to keep clearing.
//
// Every metre is worth the base rate always, and the chain and the
// excess on top of it while the lift is positive. A run never pays
// zero, and a calm pace is never punished.
//
// And one creature swims ahead of the boat: the koi. It is a pacer. It
// swims a little faster than the rower's own cruising speed, so a rower
// who holds their pace loses ground, one who pushes closes in, and one
// who eases off lets it go. It surfaces far ahead, out of the screen,
// and comes in only when the boat has really gained on it. The
// distance left to it is the whole display (the ring in the HUD, the
// koi's place on the water).
//
// Catching one makes the next one faster: the cruising speed has become
// the speed it took to catch it. Letting one go costs nothing: the next
// one swims at whatever the rower is really doing by then. So the game
// is a rhythm - speed up at the right moment, and not wear out - and it
// follows what the rower can do, not a number they were given.
//
// The koi is a bonus, never a condition. The ground is worth the same
// with it or without it, and a koi that was let go leaves no trace and
// costs nothing.
//
// The rower can also turn the koi off altogether (game_modes.js): then
// the water stays empty.
//
// Pure module: state lives in the object returned by createRun(), and
// nothing outside this file is touched. See docs/GAMIFICATION.md for the
// design, and tests/run_score.test.js for the contract.
// =====================================================================

var RunScore = (function () {
  'use strict';

  var VERSION = 1;

  // -- tunables ---------------------------------------------------------
  // Every one of these is a guess to be tuned on real sessions. They are
  // parameters of the game, not physiological thresholds: nothing here
  // says anything about what a person should be able to do.

  // Short window used to measure "what you are doing right now" - the
  // rate the flow decision and the excess are read from. Median, not
  // mean: the machine's stroke rate jitters, and one bad packet should
  // not move anything.
  var SHORT_WINDOW_S = 3;
  // Window used to measure "what you have been doing" - the ratchet.
  var REF_WINDOW_S = 30;
  var MIN_REF_SAMPLES = 10;

  // The target shown to the rower sits this far above their own recent
  // median. It is a display value, not a gate.
  var BAR_OFFSET_SPM = 2;

  // Strokes per minute of sustained lift above your own norm that buy
  // one chain tier per TIER_S, raised to LIFT_EXPONENT. 3 means: three
  // strokes per minute above your norm, held for ten seconds, is one
  // tier.
  //
  // Calibrated on the simulator (dev/sim_session.js, dev/calibrate.js).
  // The measurement that settled it: with a slower, linear response, a
  // warm-up - a slow ramp the rower does automatically - fills the
  // chain before the session has really started, because the trailing
  // norm lags the ramp and the lift stays slightly positive for
  // minutes. At 3, with the quadratic drive, only a genuine push builds
  // the chain, and the rower who never varies their rate never gets a
  // tier at all.
  var LIFT_PER_TIER_SPM = 3;

  // How sharply the lift counts towards the chain. 2 means the chain
  // rewards intensity over duration: without it, a slow warm-up ramp
  // accumulates more lift over minutes than a sharp push does over
  // seconds, and every session fills its chain before it starts.
  var LIFT_EXPONENT = 2;

  // Seconds of continuous flow that buy one multiplier tier.
  var TIER_S = 10;
  var MAX_MULTIPLIER = 6;

  // Seconds out of flow before the chain starts to bleed at all.
  var FLOW_GRACE_S = 8;

  // Seconds out of flow to lose one tier, once the grace period is over.
  // The chain bleeds, it does not snap - a single missed packet should
  // not end a good run.
  var DECAY_STEP_S = 6;

  // How far above the norm earns a push, and how long it must be held.
  // 2.5 strokes per minute above your own norm, held for five seconds.
  // The duration matters as much as the level: the machine's jitter
  // reaches 2.5 in a single sample, but never holds it for five
  // seconds - so a push has to be an effort, not a spike.
  var PUSH_EXCESS_SPM = 2.5;
  var PUSH_MIN_S = 5;
  var PUSH_COOLDOWN_S = 8;
  var PUSH_BONUS = 250;

  // Points. Distance is the fuel: points come from ground covered while
  // in flow, multiplied by the chain and by the excess factor.
  var SCORE_PER_METER = 10;
  var TIER_BONUS = 100;

  // -- the koi ----------------------------------------------------------
  //
  // A pacer: she is there to push the rower to make an effort.
  //
  // She does not exist while the rower's speed is being measured (the first
  // CRUISE_MIN_S seconds): that is a calibration, and no part of the game. When it
  // is over she is far ahead of the boat - FISH_START_GAP_M, tens of metres, out of
  // the screen - and swims faster than the cruising speed that was measured, so to
  // close the distance the rower has to row faster than his cruise, for a while.
  // The difference between them is the game: a koi that swims at his own pace is
  // not a koi to catch. She is on the screen only when she is near (FISH_GAP_M,
  // where she keeps her station); until then the HUD's ring is how she is seen.
  //
  // She learns from the rower, and only ever by small steps. If he cannot hold
  // her pace she eases down towards what he can do (KOI_EASE_S) - but she keeps
  // half of her margin (KOI_EASE_FLOOR), so the difference between them is still
  // there while he chases her, and it never turns into a wall either: a rower who
  // lets go loses a little ground, not the koi. She never speeds up while he
  // chases her, so she does not speed up every time he does. She never jumps.
  //
  // The game breathes, and that is the balance. The first koi of a session
  // is an easy one: the rower is cold, and a session that starts by emptying
  // him starts badly. Catching that one costs nothing, so the next is drawn
  // at random between the easy one and the hard one - the game tightens
  // again, and never twice the same way. Catching a hard one empties the
  // rower, so the one after that is always an easy one: a breather, a
  // shorter chase, a lighter one. A koi that was let go too far is lost,
  // and the one that replaces it is an easy one, back at its place. So the
  // difficulty never climbs in a ramp and never falls for good: it goes up
  // and down, and the rower's own tiredness is what moves it.
  //
  // The cruising speed is the speed the rower can HOLD: the slope of the distance
  // against the time over the last CRUISE_WINDOW_S seconds (see cruiseSpeed()),
  // not the speed of the last stroke.
  var FISH_NAME = 'koi';
  var FISH_GAP_M = 8;             // her station: where she comes into the screen
  var FISH_START_GAP_M = 30;      // how far ahead a koi starts, out of the screen
  var FISH_EASY_GAP_M = 18;       // the easy one starts nearer: a shorter chase
  var FISH_FIRST_PUSH = 0.05;     // the hardest: how much faster she swims than the cruise
  var FISH_EASY_PUSH = 0.01;      // the breather: barely faster than the cruise
  var FISH_ESCAPE_RATIO = 2;      // the farthest she gets, in times her starting distance: past that she is lost
  var FISH_PAUSE_S = 10;          // the breather between a koi and the next
  var FISH_BONUS = 2000;          // what landing it is worth, times the chain
  // The cruising speed: the average over this many seconds, once there are
  // CRUISE_MIN_S seconds of rowing to measure it on (the first ten are the
  // start, not a cruise). Measured on jittered packets (+-0.5 s) and whole metres,
  // for a rower who is perfectly steady: 20 s gives a speed wrong by 0.043 m/s,
  // 30 s by 0.023, 40 s by 0.016. The price of a longer window is the lag after a
  // real change of pace.
  var CRUISE_WINDOW_S = 30;
  var CRUISE_MIN_S = 40;
  var CRUISE_MIN_MS = 1.5;        // below this the rower is not rowing
  // When the rower's cruise is lower than her pace she eases down towards it, with
  // this time constant: slow enough to be no jolt, fast enough that a rower who
  // really has slowed is not chasing a koi he cannot catch for ever.
  //
  // She stops half way: she keeps KOI_EASE_FLOOR of the margin she had over his
  // cruise, and the margin is always measured against the cruise as it is now, so
  // it follows him up and down. The difference between them is the game and it has
  // to be there while he chases her - but it is a margin, not a wall: a rower who
  // eases off is not run down.
  var KOI_EASE_S = 90;
  var KOI_EASE_FLOOR = 0.5;
  // The distance to the koi is smoothed over this many seconds: the
  // packets arrive with jitter, and a jittering distance is a koi that
  // twitches.
  var GAP_SMOOTH_S = 4;


  // -- helpers ----------------------------------------------------------

  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }

  function median(values) {
    if (!values.length) return null;
    var s = values.slice().sort(function (a, b) { return a - b; });
    var mid = s.length >> 1;
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  // Median of the samples recorded within `windowS` seconds of `t`.
  function windowMedian(buf, t, windowS) {
    var values = [];
    for (var i = buf.length - 1; i >= 0; i--) {
      if (t - buf[i].t > windowS) break;
      values.push(buf[i].spm);
    }
    if (!values.length) return null;
    return median(values);
  }

  function countInWindow(buf, t, windowS) {
    var n = 0;
    for (var i = buf.length - 1; i >= 0; i--) {
      if (t - buf[i].t > windowS) break;
      n++;
    }
    return n;
  }

  // The rower's cruising speed, in metres a second: the least-squares
  // slope of the distance against the time over the last `windowS`
  // seconds. A slope and not "the distance a while ago and now": the
  // distance is whole metres and its packets arrive up to half a second
  // early or late, so two points carry several metres of error where the
  // slope of twenty of them carries a few centimetres a second.
  //
  // Null while there is not enough to measure: too few points, or points
  // that do not cover most of the window (a rower who stopped).
  function cruiseSpeed(track, t, windowS) {
    var n = 0, st = 0, sd = 0, i;
    var first = null;
    for (i = track.length - 1; i >= 0; i--) {
      if (t - track[i].t > windowS) break;
      first = track[i].t;
      n++;
    }
    if (n < 8 || t - first < windowS * 0.6) return null;
    var mt = 0, md = 0;
    for (i = track.length - n; i < track.length; i++) { mt += track[i].t; md += track[i].d; }
    mt /= n; md /= n;
    var num = 0, den = 0;
    for (i = track.length - n; i < track.length; i++) {
      num += (track[i].t - mt) * (track[i].d - md);
      den += (track[i].t - mt) * (track[i].t - mt);
    }
    return den > 0 ? num / den : null;
  }

  // -- state ------------------------------------------------------------

  function createRun(opts) {
    opts = opts || {};
    return {
      version: VERSION,

      score: 0,
      // Continuous chain level in [0, MAX_MULTIPLIER - 1]. The multiplier
      // is 1 + floor(heat): the fractional part carries the progress
      // towards the next tier, so a break costs a tier but not the whole
      // tier's worth of work.
      heat: 0,
      multiplier: 1,
      maxMultiplier: 1,

      flowSeconds: 0,
      streakSeconds: 0,
      totalSeconds: 0,
      distanceAtFlow: 0,

      pushes: 0,
      bestPushSpm: 0,

      // The bar, the norm it comes from, and the lift over the norm.
      barSpm: null,
      refSpm: null,
      liftSpm: 0,

      // The course of the day (see daily_course.js). Null when the day
      // has no par to chase; the rules below simply never fire.
      dailyPar: null,
      dailyParReached: false,

      // The result of the race against the ghost of the best run, once
      // the session is over.
      ghostResult: null,

      // The livery the boat wore during the run (see costume.js), and
      // whether it changed while the rower was on the water.
      livery: null,
      liveryChanged: false,

      // The koi: a pacer swimming ahead at the rower's cruising speed.
      //   present   there is a koi on the water
      //   landed    one was just landed, for the beat before the next
      //   count     how many have been landed in this run
      //   bonus     what they were worth, in all
      //   speed     m/s, the pace it swims at, easing towards the cruise
      //   startSpeed  the pace it surfaced with
      //   ahead     metres it has swum since it surfaced
      //   gap       metres between the boat and the koi, smoothed
      //   chaseT/chaseD  when the chase began, and the boat's distance then
      //   mode      how this one surfaced: 'hard', 'easy' or 'random'
      //   nextMode  how the next one will surface: the game's breathing
      //   pauseS    seconds left of the beat before the next koi
      fish: {
        name: FISH_NAME,
        present: false,
        landed: false,
        count: 0,
        bonus: 0,
        speed: 0,
        startSpeed: 0,
        // Her margin over the rower's cruise: how much faster she swims
        // than he does. It is what she eases down towards, and what she
        // keeps half of (KOI_EASE_FLOOR) while she eases.
        push: 0,
        ahead: 0,
        gap: 0,
        startGap: 0,
        chaseT: 0,
        chaseD: 0,
        // How this koi surfaced, and how the next one will: the game's
        // breathing. 'easy' is the breather - the first of a session, and
        // the one that follows a hard one; 'random' is the one that follows
        // a breather.
        mode: 'easy',
        nextMode: 'easy',
        pauseS: 0,
        // The first koi has been there since the run began, out of sight: when
        // her speed is first known, her distance is worked out from the start.
        surfaced: false
      },

      // Whether the koi is part of this run at all. The rower can turn
      // it off (see game_modes.js): then the water stays empty.
      fishEnabled: true,

      // The distance against the time, for the cruising speed.
      track: [],

      inFlow: false,
      lastTickT: null,
      lastDistance: null,

      pushSeconds: 0,
      lastPushT: -Infinity,
      outOfFlowSeconds: 0,

      samples: [],
      events: [],

      // The tunables, per run, so the balance can be tried without
      // editing the file. Defaults are the constants above.
      tuning: {
        barOffsetSpm: opts.barOffsetSpm === undefined ? BAR_OFFSET_SPM : opts.barOffsetSpm,
        liftPerTierSpm: opts.liftPerTierSpm === undefined ? LIFT_PER_TIER_SPM : opts.liftPerTierSpm,
        tierS: opts.tierS === undefined ? TIER_S : opts.tierS,
        decayStepS: opts.decayStepS === undefined ? DECAY_STEP_S : opts.decayStepS,
        shortWindowS: opts.shortWindowS === undefined ? SHORT_WINDOW_S : opts.shortWindowS,
        refWindowS: opts.refWindowS === undefined ? REF_WINDOW_S : opts.refWindowS,
        pushExcessSpm: opts.pushExcessSpm === undefined ? PUSH_EXCESS_SPM : opts.pushExcessSpm,
        pushMinS: opts.pushMinS === undefined ? PUSH_MIN_S : opts.pushMinS,
        pushCooldownS: opts.pushCooldownS === undefined ? PUSH_COOLDOWN_S : opts.pushCooldownS,
        flowGraceS: opts.flowGraceS === undefined ? FLOW_GRACE_S : opts.flowGraceS,
        // How far ahead a koi surfaces, in metres: how much of a lead the
        // rower has to take back, and so how long a catch takes. It is also
        // the luck: the smaller it is, the more often a steady rower's own
        // wobble lands a koi or loses one.
        fishGapM: opts.fishGapM === undefined ? FISH_GAP_M : opts.fishGapM,
        fishStartGapM: opts.fishStartGapM === undefined ? FISH_START_GAP_M : opts.fishStartGapM,
        fishFirstPush: opts.fishFirstPush === undefined ? FISH_FIRST_PUSH : opts.fishFirstPush,
        // The breather: how far ahead the easy koi surfaces, and how much
        // faster she swims than the cruise. A shorter chase and a lighter
        // one - the rower has just emptied himself.
        fishEasyGapM: opts.fishEasyGapM === undefined ? FISH_EASY_GAP_M : opts.fishEasyGapM,
        fishEasyPush: opts.fishEasyPush === undefined ? FISH_EASY_PUSH : opts.fishEasyPush,
        // What landing a koi is worth, before the chain multiplies
        // it. Zero makes the koi free: it still surfaces, it is still
        // landed, it is simply worth nothing - which is how the
        // calibration measures what the koi is worth.
        fishBonus: opts.fishBonus === undefined ? FISH_BONUS : opts.fishBonus,
        // How sharply the lift counts. 1 is linear, 2 rewards intensity
        // over duration. See the heat computation in tick().
        liftExponent: opts.liftExponent === undefined ? LIFT_EXPONENT : opts.liftExponent
      }
    };
  }

  // The course of the day. The rules for reaching it live here, with
  // the rest of the rules - the view only draws the mark and the
  // controller only orchestrates.
  // The race against the ghost, settled. The controller computes it
  // from the session's samples; the scoring layer only carries it.
  function setGhostResult(state, result) {
    state.ghostResult = result || null;
    return state;
  }

  // The livery of the boat. Not a score and not a rule: the run simply
  // remembers what it wore, so the post-workout screen can say so when
  // it changed.
  function setLivery(state, livery) {
    state.livery = livery || null;
    state.liveryChanged = !!(livery && livery.changed);
  }

  function setDailyPar(state, par) {
    state.dailyPar = par || null;
    state.dailyParReached = false;
    return state;
  }

  // Whether the koi is part of the run. Off means off: the push calls
  // nothing, and there is nothing to keep.
  function setFishEnabled(state, on) {
    state.fishEnabled = !!on;
    if (!state.fishEnabled) {
      state.fish.present = false;
      state.fish.landed = false;
      state.fish.pauseS = 0;
    }
    return state;
  }

  function reset(state) {
    var tuning = state.tuning;
    var fresh = createRun({});
    for (var k in fresh) {
      if (Object.prototype.hasOwnProperty.call(fresh, k)) state[k] = fresh[k];
    }
    state.tuning = tuning;
    return state;
  }

  function push(state, evt) {
    state.events.push(evt);
    return evt;
  }

  // The ratchet: the median cadence of the last REF_WINDOW_S seconds,
  // plus one stroke per minute. null until there is enough data to be
  // worth anything.
  function computeBar(state, t) {
    var win = state.tuning.refWindowS;
    var ref = windowMedian(state.samples, t, win);
    if (ref === null) return { ref: null, bar: null };
    if (countInWindow(state.samples, t, win) < MIN_REF_SAMPLES) {
      return { ref: ref, bar: null };
    }
    return { ref: ref, bar: ref + state.tuning.barOffsetSpm };
  }

  // The multiplier follows the continuous heat, so it only ever moves by
  // one tier at a time.
  //
  // The epsilon matters: heat grows by repeated additions of dt/TIER_S,
  // and ten additions of 1/10 land at 0.9999999999999999 in binary
  // floating point. Without the epsilon a tier is silently lost the
  // moment the rower has earned it.
  function multiplierForHeat(heat) {
    return clamp(1 + Math.floor(heat + 1e-9), 1, MAX_MULTIPLIER);
  }

  // What every metre covered with a lift is worth, on top of the chain:
  // 1x at the norm, up to 2x at PUSH_EXCESS_SPM above it.
  function excessFactor(lift, pushExcessSpm) {
    return 1 + clamp(lift, 0, pushExcessSpm) / pushExcessSpm;
  }

  // -- the koi ----------------------------------------------------------
  //
  // A pacer: the rules are with FISH_NAME above. Called once a tick with
  // the session clock, the time since the last tick and the boat's
  // distance. Returns the event the tick should carry, or null.
  function updateFish(state, t, dt, distance, silent) {
    var f = state.fish;
    if (!state.fishEnabled) return null;

    if (!f.present) {
      // The beat between one koi and the next.
      if (f.pauseS > 0) {
        f.pauseS = Math.max(0, f.pauseS - dt);
        if (f.pauseS > 0) return null;
      }
      f.landed = false;

      // How the next one surfaces: the game's breathing. 'easy' is the
      // breather - the session's first koi, and the one that follows a hard
      // one; 'random' is the one that follows a breather, drawn between the
      // easy one and the hard one, and usually the harder end, because the
      // rower has had his rest.
      var mode = f.nextMode || 'easy';
      var startGap = state.tuning.fishStartGapM;
      var push = state.tuning.fishFirstPush;
      if (mode === 'easy') {
        // The breather: nearer in, and barely faster than the cruise.
        startGap = state.tuning.fishEasyGapM;
        push = state.tuning.fishEasyPush;
      } else {
        // The square root biases the draw towards the hard end: a random
        // koi is a challenge most of the time, never the same one twice.
        push = state.tuning.fishEasyPush +
               (state.tuning.fishFirstPush - state.tuning.fishEasyPush) * Math.sqrt(Math.random());
      }
      // How fast she swims: the cruise as it is measured now, and that much
      // faster than it.
      if (t < CRUISE_MIN_S) return null;
      var cruiseAtSurface = cruiseSpeed(state.track, t, CRUISE_WINDOW_S);
      if (cruiseAtSurface === null || cruiseAtSurface < CRUISE_MIN_MS) return null;
      var speed = cruiseAtSurface * (1 + push);
      f.present = true;
      f.speed = speed;
      f.startSpeed = speed;
      f.ahead = 0;
      // Her margin over the rower's own cruise: how much faster she swims
      // than he does. It is what she eases down towards, and what she keeps
      // half of while she eases (KOI_EASE_FLOOR).
      f.push = push;
      // Far ahead and out of the screen: she comes in as the boat closes on her.
      f.startGap = startGap;
      f.gap = f.startGap;
      f.mode = mode;
      f.surfaced = true;
      f.chaseT = t;
      f.chaseD = distance;
      return { type: 'fish_appeared', t: t, name: f.name, speed: speed };
    }

    // Where the koi is: ahead by the gap she started with, and swimming on
    // at her own speed, less the ground the boat has covered since.
    // Smoothed, because the packets' timing is not.
    //
    // She eases down towards the rower's cruise when he cannot hold her pace, and
    // never up: a push is not followed, it is the way to close the distance.
    // She stops half way, though - she keeps KOI_EASE_FLOOR of her margin over
    // his cruise, so the difference between them is still there while he chases
    // her, and it follows him up and down instead of standing still.
    var cruise = cruiseSpeed(state.track, t, CRUISE_WINDOW_S);
    if (cruise !== null) {
      var floor = cruise * (1 + f.push * KOI_EASE_FLOOR);
      var easeTo = Math.max(cruise, floor);
      if (easeTo < f.speed) f.speed += (easeTo - f.speed) * (1 - Math.exp(-dt / KOI_EASE_S));
    }
    f.ahead += f.speed * dt;
    var raw = f.startGap + f.ahead - (distance - f.chaseD);
    // Let go too far: she is lost. It costs nothing - the game never says
    // what was missed - and the one that replaces her is an easy one, back
    // at its place: the rower who let her go is not punished with a harder
    // one on top of it.
    var farM = f.startGap * FISH_ESCAPE_RATIO;
    if (raw >= farM) {
      f.present = false;
      f.landed = false;
      f.gap = farM;
      f.nextMode = 'easy';
      f.pauseS = FISH_PAUSE_S;
      return { type: 'fish_dived', t: t, name: f.name };
    }
    // The smoothing is for packets whose timing jitters. Silence has none: the
    // boat is not moving and the koi is, and the distance is what it is.
    if (silent) f.gap = raw;
    else f.gap += (raw - f.gap) * (1 - Math.exp(-dt / GAP_SMOOTH_S));

    if (f.gap <= 0) {
      // Landed. What comes next is the game's breathing: a hard koi is
      // followed by an easy one - the rower has just emptied himself and
      // needs a breather - and an easy one by a random one, because that
      // one cost him nothing.
      f.nextMode = (f.mode === 'easy') ? 'random' : 'easy';
      var bonus = state.tuning.fishBonus * state.multiplier;
      f.present = false;
      f.landed = true;
      f.gap = 0;
      f.count++;
      f.bonus += bonus;
      f.pauseS = FISH_PAUSE_S;
      state.score += bonus;
      return { type: 'fish_landed', t: t, name: f.name, bonus: bonus, count: f.count, speed: f.speed };
    }

    return null;
  }

  // The rower has stopped sending packets (the watchdog in ftms_integration.js
  // calls this every half second after two seconds of silence): the clock
  // moves and the boat does not. The koi swims at its own speed whether or not
  // the boat does, so it swims away - and is gone in a few seconds, instead of
  // standing frozen on the water until the pause comes. Only a koi that is
  // already there is moved: a rower who has stopped is not given a new one, and
  // the score and the chain are not touched.
  function idle(state, snap) {
    if (!snap || !state.fish.present || state.lastTickT === null) return null;
    var t = snap.activeSeconds;
    if (!(t > state.lastTickT)) return null;
    var dt = t - state.lastTickT;
    state.lastTickT = t;
    state.totalSeconds = t;
    var evt = updateFish(state, t, dt, state.lastDistance === null ? (snap.distance || 0) : state.lastDistance, true);
    if (evt) push(state, evt);
    return evt;
  }

  // The session is paused: whatever koi is on the water lets go, however near
  // it was - a paused session has no clock for it to swim on.
  function release(state) {
    var f = state.fish;
    if (!f.present) return null;
    f.present = false;
    f.nextMode = 'easy';
    f.pauseS = FISH_PAUSE_S;
    return push(state, { type: 'fish_dived', t: state.lastTickT, name: f.name });
  }

  // What the scene and the HUD need to know about the koi. The view only
  // draws; it never decides.
  //   present  there is a koi on the water
  //   landed   one has just been landed
  //   lead     the distance to her in the scene's own scale: 1 where she keeps
  //            her station (FISH_GAP_M, where she comes into the screen), 0 when
  //            landed, more than 1 while she is still out of the screen
  //   hold     how near she is within the screen, 0..1: how warm the koi in the
  //            scene is (0 until she is at her station)
  //   count    how many koi this session has landed so far
  //   ring     the HUD's ring, signed, against the distance she started at: 0 there,
  //            up to 1 as the boat closes in (full at the catch), and the other way -
  //            down to -1 - as she pulls away. It is how she is seen while she is out
  //            of the screen. It reads 0 when there is no koi at all.
  //   calibration  while the rower's speed is being measured, before the first koi:
  //            how far the measure has got, 0..1. The HUD shows it in the ring's place,
  //            as something that is not the game. null once the game has begun.
  function fishState(state) {
    var f = state.fish;
    var lead = f.present ? Math.max(0, f.gap / state.tuning.fishGapM) : 0;
    var ring = 0;
    if (f.present) {
      var rel = f.gap / f.startGap;
      ring = rel <= 1
        ? 1 - rel
        : -clamp((rel - 1) / (FISH_ESCAPE_RATIO - 1), 0, 1);
    } else if (f.landed) {
      ring = 1;
    }
    var calibration = state.fishEnabled && !f.surfaced ? clamp(state.totalSeconds / CRUISE_MIN_S, 0, 1) : null;
    return {
      present: !!f.present,
      landed: !!f.landed,
      lead: lead,
      count: f.count || 0,
      hold: f.present ? clamp(1 - lead, 0, 1) : (f.landed ? 1 : 0),
      ring: ring,
      calibration: calibration
    };
  }

  // -- the tick ---------------------------------------------------------

  // `snap` is the same shape the coaching module receives:
  // { activeSeconds, distance, strokes, spm, watts }
  //
  // Returns the event to show, or null. The event list is kept on the
  // state too, for the end-of-session summary.
  function tick(state, snap) {
    if (!snap) return null;
    var t = snap.activeSeconds;
    var dt = state.lastTickT === null ? 0 : Math.max(0, t - state.lastTickT);
    state.lastTickT = t;
    state.totalSeconds = t;

    // A stroke rate of zero means the flywheel is still spinning down
    // after a pause: not a measurement, and it must not drag the ratchet
    // down or be counted as distance in flow.
    if (snap.spm > 0) {
      state.samples.push({ t: t, spm: snap.spm });
      // Keep the buffer bounded; the reference window is 30 s.
      while (state.samples.length && t - state.samples[0].t > state.tuning.refWindowS * 2) {
        state.samples.shift();
      }
    }

    var distance = snap.distance || 0;
    var distDelta = state.lastDistance === null ? 0 : Math.max(0, distance - state.lastDistance);
    state.lastDistance = distance;

    // The distance against the time: the cruising speed is read off it.
    state.track.push({ t: t, d: distance });
    while (state.track.length && t - state.track[0].t > CRUISE_WINDOW_S * 2) {
      state.track.shift();
    }

    // The koi swims on its own speed, whatever the chain is doing: it
    // does not wait for the norm. Its event rides on the tick's own.
    var fishEvt = updateFish(state, t, dt, distance);
    if (fishEvt) push(state, fishEvt);

    var band = computeBar(state, t);
    // The norm is only published once it is worth something: a median of
    // three samples is not a norm.
    state.refSpm = band.bar === null ? null : band.ref;
    state.barSpm = band.bar;

    // The ground is always worth something, even before the norm exists:
    // the first seconds of a session are scored at the base rate, they
    // simply cannot build a chain yet. A run never pays zero.
    var base = Math.round(distDelta * SCORE_PER_METER);

    if (band.bar === null) {
      // Not enough data to set a norm yet. Nothing is judged - the run
      // simply has no bar to clear.
      state.score += base;
      return fishEvt;
    }

    var bar = band.bar;
    // Short rate for the decision (noisy), norm for the comparison (slow).
    var shortRate = windowMedian(state.samples, t, state.tuning.shortWindowS);
    var rate = shortRate === null ? snap.spm : shortRate;

    // The lift: how far above your own norm you are, right now.
    var lift = rate - band.ref;
    state.liftSpm = lift;

    // No threshold: the chain simply builds in proportion to the lift.
    var nowInFlow = lift > 0;

    var wasInFlow = state.inFlow;
    var event = null;

    if (nowInFlow) {
      state.flowSeconds += dt;
      state.streakSeconds += dt;
      state.distanceAtFlow += distDelta;
      // In flow, a metre is worth the chain and the excess.
      state.score += Math.round(
        distDelta * SCORE_PER_METER * state.multiplier *
        excessFactor(lift, state.tuning.pushExcessSpm)
      );

      if (!wasInFlow) {
        state.inFlow = true;
        state.outOfFlowSeconds = 0;
        event = push(state, {
          type: 'flow_entered', t: t, barSpm: bar, rate: rate
        });
      }

      // The chain heats up, in proportion to the lift: one tier per
      // TIER_S at LIFT_PER_TIER_SPM above your norm, twice as fast at
      // twice the lift.
      //
      // The exponent is what keeps a warm-up from filling the chain. A
      // warm-up is a slow ramp, and the trailing norm lags it by about
      // half its window, so the lift sits at a small but constant value
      // for minutes: integrated over time, that beats a sharp push. The
      // chain is supposed to reward intensity, not duration, so the
      // drive is the lift raised to an exponent: at 2, a +3 spm push
      // counts nine times what a +0.4 spm ramp counts.
      var before = state.multiplier;
      var drive = Math.pow(Math.max(0, lift), state.tuning.liftExponent);
      var driveUnit = Math.pow(state.tuning.liftPerTierSpm, state.tuning.liftExponent);
      state.heat = clamp(state.heat +
        dt * drive / (driveUnit * state.tuning.tierS),
        0, MAX_MULTIPLIER - 1);
      state.multiplier = multiplierForHeat(state.heat);
      if (state.multiplier > before) {
        state.maxMultiplier = Math.max(state.maxMultiplier, state.multiplier);
        var bonus = TIER_BONUS * state.multiplier;
        state.score += bonus;
        event = push(state, {
          type: 'chain_up', t: t, multiplier: state.multiplier, bonus: bonus
        });
        // The day's par is reached when the chain gets there. It is a
        // mark, not a reward: nothing is added to the score, nothing is
        // said. The only thing that happens is the visual beat - the
        // event carries the flag, it does not replace the tier event.
        if (state.dailyPar && !state.dailyParReached &&
            state.multiplier >= state.dailyPar.chainPar) {
          state.dailyParReached = true;
          event.parReached = state.dailyPar.chainPar;
        }
      }

      // A push: a sustained excursion above the bar. It pays, and it is
      // also what raises the bar for the next half-minute - the risk is
      // built into the mechanism, there is no separate rule.
      if (lift >= state.tuning.pushExcessSpm) {
        state.pushSeconds += dt;
        if (state.pushSeconds >= state.tuning.pushMinS &&
            t - state.lastPushT >= state.tuning.pushCooldownS) {
          state.pushes++;
          state.lastPushT = t;
          state.pushSeconds = 0;
          state.bestPushSpm = Math.max(state.bestPushSpm, rate);
          var pushBonus = PUSH_BONUS * state.multiplier;
          state.score += pushBonus;
          event = push(state, {
            type: 'push', t: t, rate: rate, barSpm: bar,
            multiplier: state.multiplier, bonus: pushBonus
          });
          // The day's par can also be reached by landing the pushes it
          // asks for. Same thing: a mark, a visual beat, no words.
          if (state.dailyPar && !state.dailyParReached &&
              state.pushes >= state.dailyPar.pushPar) {
            state.dailyParReached = true;
            event.parReached = state.dailyPar.pushPar;
          }
        }
      } else {
        state.pushSeconds = 0;
      }
    } else {
      // Out of flow the ground still counts, at the base rate. A run
      // never pays zero: rowing steadily for twenty minutes is worth
      // something, it simply does not build a chain.
      state.score += base;

      if (wasInFlow) {
        state.inFlow = false;
        state.streakSeconds = 0;
        event = push(state, {
          type: 'flow_left', t: t, flowSeconds: state.flowSeconds, rate: rate
        });
      }
      state.pushSeconds = 0;

      // The chain bleeds one tier at a time - but not the instant you
      // ease off. A grace period first: the chain holds for a few
      // seconds out of flow, then starts to go. Without it, a push
      // that ends would cost its multiplier in the same breath, and the
      // reward for the hardest effort of the session would be a flash.
      var was = state.multiplier;
      state.outOfFlowSeconds += dt;
      if (state.outOfFlowSeconds >= state.tuning.flowGraceS) {
        state.heat = clamp(state.heat - dt / state.tuning.decayStepS, 0, MAX_MULTIPLIER - 1);
      }
      state.multiplier = multiplierForHeat(state.heat);
      if (state.multiplier < was) {
        event = push(state, {
          type: 'chain_down', t: t, multiplier: state.multiplier
        });
      }
    }

    // When the koi did something on the same tick as the chain, the event
    // of the tick carries it - the chain's own event is never lost to it.
    if (fishEvt) {
      if (event) event.fish = fishEvt;
      else event = fishEvt;
    }

    return event;
  }

  // -- end of run -------------------------------------------------------

  // Attached to the workout payload by controller.js's onBeforeSave hook.
  // The payload is archived verbatim in xesync.workout_data (JSONB), so
  // this needs no server-side migration to be stored.
  function summarize(state) {
    return {
      version: VERSION,
      score: Math.round(state.score),
      maxMultiplier: state.maxMultiplier,
      flowSeconds: Math.round(state.flowSeconds),
      streakSeconds: Math.round(state.streakSeconds),
      totalSeconds: Math.round(state.totalSeconds),
      distanceAtFlow: Math.round(state.distanceAtFlow),
      pushes: state.pushes,
      barSpm: state.barSpm === null ? null : Math.round(state.barSpm * 10) / 10,
      refSpm: state.refSpm === null ? null : Math.round(state.refSpm * 10) / 10,
      liftSpm: Math.round(state.liftSpm * 10) / 10,
      // The race against the ghost of the best run, if there was one.
      ghost: state.ghostResult ? {
        gapM: state.ghostResult.gapM,
        at: state.ghostResult.at,
        playerDistance: state.ghostResult.playerDistance,
        ghostDistance: state.ghostResult.ghostDistance
      } : null,
      // The livery the boat wore, if there was one.
      livery: state.livery ? {
        key: state.livery.key,
        name: state.livery.name,
        changed: !!state.liveryChanged
      } : null,
      dailyPar: state.dailyPar ? {
        key: state.dailyPar.key,
        chainPar: state.dailyPar.chainPar,
        pushPar: state.dailyPar.pushPar,
        reached: !!state.dailyParReached
      } : null,
      // The koi landed, if any. A koi that was let go is not in the
      // summary at all: the game never says what was missed.
      fish: state.fish.count > 0 ? {
        name: state.fish.name,
        count: state.fish.count,
        bonus: state.fish.bonus
      } : null
    };
  }

  // The chain as a 0..1 proportion, for the scene. Zero means the chain
  // is empty, one means it is full. The scene uses it to move faster and
  // look better - never to tell the rower anything.
  function chainLevel(state) {
    return clamp(state.heat / (MAX_MULTIPLIER - 1), 0, 1);
  }

  return {
    VERSION: VERSION,
    createRun: createRun,
    reset: reset,
    tick: tick,
    idle: idle,
    release: release,
    summarize: summarize,
    chainLevel: chainLevel,
    fishState: fishState,
    setDailyPar: setDailyPar,
    setLivery: setLivery,
    setGhostResult: setGhostResult,
    setFishEnabled: setFishEnabled,
    // Exposed for tests.
    _internals: {
      TIER_S: TIER_S,
      MAX_MULTIPLIER: MAX_MULTIPLIER,
      BAR_OFFSET_SPM: BAR_OFFSET_SPM,
      LIFT_PER_TIER_SPM: LIFT_PER_TIER_SPM,
      LIFT_EXPONENT: LIFT_EXPONENT,
      REF_WINDOW_S: REF_WINDOW_S,
      MIN_REF_SAMPLES: MIN_REF_SAMPLES,
      SHORT_WINDOW_S: SHORT_WINDOW_S,
      DECAY_STEP_S: DECAY_STEP_S,
      PUSH_EXCESS_SPM: PUSH_EXCESS_SPM,
      FLOW_GRACE_S: FLOW_GRACE_S,
      PUSH_MIN_S: PUSH_MIN_S,
      PUSH_COOLDOWN_S: PUSH_COOLDOWN_S,
      SCORE_PER_METER: SCORE_PER_METER,
      TIER_BONUS: TIER_BONUS,
      PUSH_BONUS: PUSH_BONUS,
      FISH_NAME: FISH_NAME,
      FISH_GAP_M: FISH_GAP_M,
      FISH_START_GAP_M: FISH_START_GAP_M,
      FISH_FIRST_PUSH: FISH_FIRST_PUSH,
      KOI_EASE_S: KOI_EASE_S,
      KOI_EASE_FLOOR: KOI_EASE_FLOOR,
      FISH_ESCAPE_RATIO: FISH_ESCAPE_RATIO,
      FISH_PAUSE_S: FISH_PAUSE_S,
      FISH_EASY_GAP_M: FISH_EASY_GAP_M,
      FISH_EASY_PUSH: FISH_EASY_PUSH,
      FISH_BONUS: FISH_BONUS,
      CRUISE_WINDOW_S: CRUISE_WINDOW_S,
      CRUISE_MIN_S: CRUISE_MIN_S,
      cruiseSpeed: cruiseSpeed
    }
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = RunScore;
}
