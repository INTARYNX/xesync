// =====================================================================
// game_modes.js - the three ways to row.
//
// The game layer is not something the rower has to accept, and the
// coaching is not either. There are three ways to row:
//
//   ZEN - the measures, the water, and nothing else. No voice, no game:
//         the scene stays as it is, the hills stay round, the boat
//         wears the colours it had before there was a dressing. This is
//         the calm mode the app already had, named the way a rower
//         names it: no voice, no game, just the water.
//
//   GUIDED - the coaching talks - messages, milestones, the "sprint
//            X m" challenge - and the game is off. A coach in your ear.
//
//   CARP QUEST - the game plays, and says nothing. The chain still
//                makes the world move, the score still counts, the
//                ghost is still on the water and the koi still comes:
//                none of it is ever said. The name of the hunt.
//
// The three are exclusive: the voice and the game never at the same
// time. A rower who wants both has to pick one, and the app does not
// ask which - it offers the three, and keeps the answer.
//
// The rower chooses on the start menu - the screen that waits for the
// first stroke - and the choice is the phone's own - a same-device
// preference, like the coaching mode it replaces.
//
// The keys are what the phone remembers, and they did not move with
// the names: 'justRow', 'coached' and 'run' are the three ways to row,
// and ZEN / GUIDED / CARP QUEST are only how they are called on screen.
// Renaming a mode must never cost a rower the mode they had chosen.
//
// One value, not a list of switches: three ways to row, one of them
// chosen. A mode that says nothing more cannot be half-on.
//
// Pure module: no DOM, no network, no timers. See tests/game_modes.test.js
// for the contract, and docs/CONCEPT.md for why the modes are there.
// =====================================================================

var GameModes = (function () {
  'use strict';

  // The three ways to row, in the order they are offered.
  //
  // `label` is what the screen says, `hint` is the line under it - a
  // choice nobody understands is a choice nobody makes.
  //
  // `icon` is the name of the drawing on the tile: the sun over the
  // water for ZEN, the compass for GUIDED, the koi for CARP QUEST.
  // The drawings themselves live in game_modes_view.js - this file stays
  // free of any markup.
  //
  // `objective` is the line the menu says about the chosen mode: what
  // the mode is for, in one sentence. A mode whose goal is never said
  // is a mode nobody plays on purpose - and CARP QUEST's whole point is
  // the koi, so its goal has to be written down.
  //
  // `coaching` is the verbal layer, `game` the visual one. The pieces
  // of the game are not separate switches: they belong together, the
  // way a session belongs together.
  var MODES = [
    {
      key: 'justRow',
      label: 'ZEN',
      hint: 'the water and nothing else',
      objective: 'Nothing to do but row: no score, no game, no voice.',
      icon: 'zen',
      coaching: false,
      game: false
    },
    {
      key: 'coached',
      label: 'GUIDED',
      hint: 'the coach calls your moves',
      objective: 'The coach calls your moves: milestones, and the sprint challenge.',
      icon: 'compass',
      coaching: true,
      game: false
    },
    {
      key: 'run',
      label: 'CARP QUEST',
      hint: 'catch the koi',
      // No number in here: the hold's length lives in run_score.js, and a
      // duration written twice is a duration that goes stale. The ring in
      // the HUD is what tells the rower how long the hold is.
      objective: 'Catch the koi: a push calls it, and the chain keeps it until it is landed.',
      icon: 'koi',
      coaching: false,
      game: true
    }
  ];

  // What the app does by default: the coaching, and the game off. The
  // game is a thing the rower turns on, not a thing the app imposes.
  var DEFAULT = 'coached';

  function keys() {
    var out = [];
    for (var i = 0; i < MODES.length; i++) out.push(MODES[i].key);
    return out;
  }

  function has(key) {
    return keys().indexOf(key) >= 0;
  }

  function find(key) {
    for (var i = 0; i < MODES.length; i++) {
      if (MODES[i].key === key) return MODES[i];
    }
    return null;
  }

  // What is on, right now. The game comes as a whole: score, day's par,
  // ghost, dressing and koi. There is no half a game.
  function features(key) {
    var m = find(key) || find(DEFAULT);
    var game = !!m.game;
    return {
      coaching: !!m.coaching,
      score: game,
      daily: game,
      ghost: game,
      dressing: game,
      koi: game
    };
  }

  // The mode the app starts in.
  function defaultMode() { return DEFAULT; }

  // A mode that is not one of the three is not a mode: it reads as the
  // default, never as something broken.
  function parse(raw) {
    if (typeof raw === 'string' && has(raw)) return raw;
    return DEFAULT;
  }

  function serialize(key) {
    return has(key) ? key : DEFAULT;
  }

  return {
    MODES: MODES,
    DEFAULT: DEFAULT,
    keys: keys,
    has: has,
    find: find,
    features: features,
    defaultMode: defaultMode,
    parse: parse,
    serialize: serialize
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GameModes;
}
