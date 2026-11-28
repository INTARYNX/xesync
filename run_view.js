// =====================================================================
// run_view.js - the DOM for the game layer.
//
// Same contract as coaching_view.js: it renders, it decides nothing. It
// is handed the run state produced by run_score.js and draws it. All
// the rules live in run_score.js; all the orchestration in controller.js.
//
// The HUD is deliberately quiet, the way Alto's score counter is: the
// score, and the koi's ring. No message, no banner, no celebration - the
// game is seen, not heard.
//
// The koi's ring is the point of the mode: it shows the distance to the koi
// against where it started, far ahead and out of the screen. Empty there; it
// fills, clockwise, as the boat gains on the koi; and it runs the other way,
// counter-clockwise and paler, when the boat is too slow and the koi pulls
// away. It turns gold when one is landed. A shape and a colour, no words. And
// beside the score, the koi landed so far in this session: a gold number, there
// from the first one on.
//
// It is ALWAYS on the chip: it is the gauge of the game, not an accessory of
// the fish. The koi is not always on the screen - she is far ahead until the boat
// has closed on her - and the ring is how she is seen; between two koi it is
// simply empty. While the rower's speed is being measured, before the first koi,
// the ring is not the game's: it goes grey, loses its fish, and fills as the
// measure goes on.
//
// (The chain, the lift and the day's pushes used to have their own marks
// on this chip: a ring with a multiplier, a bar, a row of dots. Nobody
// could tell what they were for, and the koi no longer depends on them,
// so they are gone from the screen. The chain is still computed - the
// multiplier is in the score, and the scene moves faster with it.)
//
// The chip is hidden in the calm mode (Coaching 'justRow'), because that
// mode promises a screen with nothing but the measures.
// =====================================================================

var RunView = (function () {
  'use strict';

  // Radius of the koi's ring, in the SVG's own units.
  var RING_R = 26;
  var RING_C = 2 * Math.PI * RING_R;

  var root = null;
  var scoreEl = null;
  var hidden = false;

  var koiWrapEl = null;
  var koiRingEl = null;
  var koiCountEl = null;
  var koiCountNEl = null;

  function el(id) { return document.getElementById(id); }

  // Called once, when the rowing screen is entered.
  function mount() {
    root = el('run-hud');
    if (!root) return;
    scoreEl = el('run-score-value');
    koiWrapEl = el('run-koi-wrap');
    koiRingEl = el('run-koi-ring');
    koiCountEl = el('run-koi-count');
    koiCountNEl = el('run-koi-count-n');
    if (koiRingEl) {
      koiRingEl.setAttribute('stroke-dasharray', RING_C);
      koiRingEl.setAttribute('stroke-dashoffset', RING_C);
    }
  }

  // Show or hide the whole chip. The calm mode hides it; the score is
  // still computed and still saved.
  function setVisible(v) {
    hidden = !v;
    if (!root) mount();
    if (root) root.style.display = v ? '' : 'none';
  }

  function fmtScore(n) {
    // No thousands separator: the counter ticks up, and a separator that
    // changes width makes it jitter.
    return String(Math.round(n));
  }

  // The koi, as the game layer sees it: is it there, how much of the
  // distance to it has been closed, and has one just been landed. The
  // view draws it - a ring that fills as the boat gains on it, the fish
  // in the middle, and gold for the moment one is caught, before the next
  // one surfaces and the ring starts again.
  //
  // A koi never leaves: when she is far the ring says how far, and the game
  // never says what was missed.
  function setFish(st) {
    if (!root) mount();
    if (!koiWrapEl) return;
    var fish = st || {};
    var present = !!fish.present;
    var landed = !!fish.landed;
    var hold = fish.hold;
    if (typeof hold !== 'number' || !isFinite(hold)) hold = 0;
    hold = Math.max(0, Math.min(1, hold));

    // The ring is signed: positive as the boat closes in, negative as the koi
    // pulls away (a koi that is getting away is still on it); a caller that
    // only knows the hold gets the hold.
    var ring = typeof fish.ring === 'number' && isFinite(fish.ring) ? fish.ring : hold;
    ring = Math.max(-1, Math.min(1, ring));
    var away = present && ring < 0;
    // While the rower's speed is being measured there is no koi yet, and the ring is not
    // the game's: it goes neutral, loses its fish, and fills as the measure goes on.
    var calibration = typeof fish.calibration === 'number' && isFinite(fish.calibration)
      ? Math.max(0, Math.min(1, fish.calibration)) : null;
    var calibrating = calibration !== null;
    if (calibrating) {
      ring = calibration;
      away = false;
    }
    // The koi landed so far: from the first on, it stays.
    var count = typeof fish.count === 'number' && isFinite(fish.count) ? Math.max(0, Math.floor(fish.count)) : 0;
    if (koiCountEl) {
      koiCountEl.classList.toggle('on', count > 0);
      if (koiCountNEl) koiCountNEl.textContent = String(count);
    }

    // `on` is only whether there is a koi: the ring is there either way.
    koiWrapEl.classList.toggle('calibrating', calibrating);
    koiWrapEl.classList.toggle('on', present || landed);
    koiWrapEl.classList.toggle('caught', landed);
    koiWrapEl.classList.toggle('away', away);
    if (koiRingEl) {
      koiRingEl.setAttribute('stroke-dashoffset', String(RING_C * (1 - Math.abs(ring))));
      // Running the other way: the circle, flipped over its own horizontal axis, is
      // drawn from the same top point in the opposite direction.
      if (away) koiRingEl.setAttribute('transform', 'translate(0 64) scale(1 -1)');
      else koiRingEl.removeAttribute('transform');
    }
  }

  // `state` is the run state from run_score.js.
  function render(state) {
    if (!root) mount();
    if (!root || !state) return;
    if (scoreEl) scoreEl.textContent = fmtScore(state.score);
  }

  function reset() {
    if (scoreEl) scoreEl.textContent = '0';
    // A new session is a new run, and the water forgets: no koi, nothing
    // caught yet.
    if (koiWrapEl) {
      koiWrapEl.classList.remove('on');
      koiWrapEl.classList.remove('caught');
      koiWrapEl.classList.remove('away');
      koiWrapEl.classList.remove('calibrating');
    }
    if (koiRingEl) {
      koiRingEl.setAttribute('stroke-dashoffset', String(RING_C));
      koiRingEl.removeAttribute('transform');
    }
    if (koiCountEl) koiCountEl.classList.remove('on');
    if (koiCountNEl) koiCountNEl.textContent = '0';
  }

  return {
    mount: mount,
    render: render,
    reset: reset,
    setVisible: setVisible,
    setFish: setFish
  };
})();
