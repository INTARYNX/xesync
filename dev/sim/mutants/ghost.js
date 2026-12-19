'use strict';
// =====================================================================
// dev/sim/mutants/ghost.js - the ghost of your own best run, and the
// scene that draws it.
//
// One realistic mistake per entry: the wrong sign, the wrong field, the
// wrong constant, an inverted condition, a guard that is not there any
// more. Each one is something the rower would see on the water.
//
// Run them with: node dev/sim/mutation.js --only=ghost
// =====================================================================

module.exports = [
  { id: 'ghost-gap-sign', file: 'app/ghost.js', note: 'the gap is counted the wrong way round, so a ghost that is ahead appears behind the rower', find: 'return ghostDistance - player;', replace: 'return player - ghostDistance;' },
  { id: 'ghost-best-run-slowest', file: 'app/ghost.js', note: 'the best run is chosen as the slowest one, so the ghost on the water is the worst run the rower has done', find: 'speedOf(w) > speedOf(best) ||', replace: 'speedOf(w) < speedOf(best) ||' },
  { id: 'ghost-spm-field-index', file: 'app/ghost.js', note: 'the seven field samples are read with the stroke count as the stroke rate, so the ghost rows on a cycle that speeds up on every sample', find: 'return { t: s[0], d: s[1], spm: s[3] };', replace: 'return { t: s[0], d: s[1], spm: s[2] };' },
  { id: 'ghost-profile-phase-wrapped', file: 'app/ghost.js', note: 'the stroke phase is wrapped when it is stored, so the ghost stroke runs backwards once per cycle', find: 'raw[j].phase = phase;', replace: 'raw[j].phase = phase % 1;' },
  { id: 'ghost-final-at-max', file: 'app/ghost.js', note: 'the race is settled at the end of the longer run, so the gap says the rower is behind when he is ahead', find: 'var at = Math.min(playerEnd, ghostEnd);', replace: 'var at = Math.max(playerEnd, ghostEnd);' },
  { id: 'ghost-visible-after-run', file: 'app/ghost.js', note: 'the ghost is hidden while its own run lasts and only shows on the water once that run is over', find: 'if (t > profile.duration) return false;', replace: 'if (t < profile.duration) return false;' },
  { id: 'ghost-candidate-min-distance', file: 'app/ghost.js', note: 'a run shorter than 100 m is not a ghost, so a short best run gives no ghost at all', find: 'if (!w.distance_m || w.distance_m <= 0) return false;', replace: 'if (!w.distance_m || w.distance_m < 100) return false;' },
  { id: 'ghost-uv-per-m', file: 'app/rowing_display.js', note: 'a metre is a hundredth of a unit instead of a tenth, so the ghost sits on the hull of the player', find: 'var GHOST_UV_PER_M = 0.1;', replace: 'var GHOST_UV_PER_M = 0.01;' },
  { id: 'ghost-max-gap-m', file: 'app/rowing_display.js', note: 'the ghost is only drawn within 40 m instead of 400 m, so it vanishes almost at once', find: 'var GHOST_MAX_GAP_M = 400;', replace: 'var GHOST_MAX_GAP_M = 40;' },
  { id: 'ghost-max-offset', file: 'app/rowing_display.js', note: 'the ghost stops a quarter of a unit from the boat, so it freezes in place while the gap keeps growing', find: 'return gapM * GHOST_UV_PER_M;', replace: 'return Math.max(-0.25, Math.min(0.25, gapM * GHOST_UV_PER_M));' },
  { id: 'ghost-offset-side', file: 'app/rowing_display.js', note: 'the sign of the ghost offset is inverted, so a ghost behind the rower is drawn ahead of him', find: 'return gapM * GHOST_UV_PER_M;', replace: 'return -gapM * GHOST_UV_PER_M;' },
  { id: 'ghost-carry-decay', file: 'app/rowing_display.js', note: 'the carry error decays a hundredth of its rate, so the ghost never catches up with the true gap', find: 'if (dtCarry > 0) ghostCarryErr *= Math.exp(-dtCarry / GHOST_EASE_S);', replace: 'if (dtCarry > 0) ghostCarryErr *= Math.exp(-dtCarry * GHOST_EASE_S);' },
  { id: 'ghost-rate-window', file: 'app/rowing_display.js', note: 'the pace the distance is carried on is read over thirty frames, so the distance the ghost is placed against lags behind the rower', find: 'var RATE_WINDOW = 3;', replace: 'var RATE_WINDOW = 30;' },
  { id: 'ghost-max-speed', file: 'app/rowing_display.js', note: 'the ghost may only travel a tenth of a unit a second, so it crawls and stays behind the gap', find: 'var GHOST_MAX_SPEED = 1.0;', replace: 'var GHOST_MAX_SPEED = 0.1;' },
  { id: 'scene-flow-rate', file: 'app/rowing_display.js', note: 'the water scrolls two and a half times too fast, so the scene reads as a blur', find: 'var FLOW_RATE = 0.10;', replace: 'var FLOW_RATE = 0.26;' },
];
