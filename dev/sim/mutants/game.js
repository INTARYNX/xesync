'use strict';
// =====================================================================
// dev/sim/mutants/game.js - the defects of the game layer.
//
// The game layer: game_modes.js (the three ways to row), run_score.js
// (the score, the chain and the koi), daily_course.js (the weather of
// the hour) and costume.js (the livery, the land and the grade).
//
// One defect per entry. Each one is a mistake a developer could make
// and a rower would see: a wrong constant, a wrong sign, an off-by-one,
// an inverted condition, a guard left out.
//
// The text to change is given exactly as it is on disk and occurs once.
// =====================================================================

module.exports = [
  {
    id: 'modes-has-loses-the-calm-mode',
    file: 'app/game_modes.js',
    note: 'the calm mode is no longer one of the three ways to row: tapping ZEN on the start menu does nothing, and the rower gets GUIDED instead',
    find: 'return keys().indexOf(key) >= 0;',
    replace: 'return keys().indexOf(key) > 0;'
  },
  {
    id: 'modes-game-follows-the-coach',
    file: 'app/game_modes.js',
    note: 'the game comes on in GUIDED and goes off in CARP QUEST: the score chip, the ghost, the livery and the koi are on the wrong mode',
    find: 'var game = !!m.game;',
    replace: 'var game = !!m.coaching;'
  },
  {
    id: 'modes-default-is-the-game',
    file: 'app/game_modes.js',
    note: 'the app starts in CARP QUEST instead of GUIDED: the score chip and the koi are already there before the rower has chosen anything',
    find: "var DEFAULT = 'coached';",
    replace: "var DEFAULT = 'run';"
  },
  {
    id: 'score-lift-measured-against-the-bar',
    file: 'app/run_score.js',
    note: 'the lift is measured against the bar instead of the norm, so the rower has to be two strokes a minute above his own pace before the chain starts at all',
    find: 'var lift = rate - band.ref;',
    replace: 'var lift = rate - bar;'
  },
  {
    id: 'score-excess-lost-its-divider',
    file: 'app/run_score.js',
    note: 'the excess factor is no longer divided by the push threshold: a metre in flow pays up to three and a half times instead of twice',
    find: 'return 1 + clamp(lift, 0, pushExcessSpm) / pushExcessSpm;',
    replace: 'return 1 + clamp(lift, 0, pushExcessSpm);'
  },
  {
    id: 'score-chain-heats-up-too-fast',
    file: 'app/run_score.js',
    note: 'the chain reaches its top in seconds instead of a minute: the seconds per tier are multiplied into the heat instead of divided by it',
    find: 'dt * drive / (driveUnit * state.tuning.tierS),',
    replace: 'dt * drive / driveUnit * state.tuning.tierS,'
  },
  {
    id: 'score-chain-bleeds-before-the-grace',
    file: 'app/run_score.js',
    note: 'the chain loses a tier the moment the rower eases off, and then stops bleeding altogether once the grace period is over',
    find: 'if (state.outOfFlowSeconds >= state.tuning.flowGraceS) {',
    replace: 'if (state.outOfFlowSeconds <= state.tuning.flowGraceS) {'
  },
  {
    id: 'koi-swims-faster-than-the-rower',
    file: 'app/run_score.js',
    note: 'the koi swims a little faster than the rower instead of slower, so it pulls away and can never be caught',
    find: 'var speed = base * (1 - margin);',
    replace: 'var speed = base * (1 + margin);'
  },
  {
    id: 'course-month-is-one-behind',
    file: 'app/daily_course.js',
    note: 'the day is written with the month before the right one: the third of November reads as the third of October',
    find: 'pad2(date.getMonth() + 1)',
    replace: 'pad2(date.getMonth())'
  },
  {
    id: 'course-day-ten-writes-three-digits',
    file: 'app/daily_course.js',
    note: 'the tenth of the month is written with three digits, so the day of the tenth is not the day of the tenth',
    find: "function pad2(n) { return (n < 10 ? '0' : '') + n; }",
    replace: "function pad2(n) { return (n <= 10 ? '0' : '') + n; }"
  },
  {
    id: 'course-hours-are-utc-hours',
    file: 'app/daily_course.js',
    note: 'the weather changes at the UTC hour instead of the hour on the rower own clock, so the sky is a few hours out for anyone not on UTC',
    find: "return dateKey(date) + '-' + pad2(date.getHours());",
    replace: "return dateKey(date) + '-' + pad2(date.getUTCHours());"
  },
  {
    id: 'costume-livery-arrives-one-session-late',
    file: 'app/costume.js',
    note: 'the racing stripe comes on at the sixth session instead of the fifth: the livery is earned one session late',
    find: 'if (n >= LIVERIES[i].at) found = LIVERIES[i];',
    replace: 'if (n > LIVERIES[i].at) found = LIVERIES[i];'
  },
  {
    id: 'costume-land-falls-out-of-step',
    file: 'app/costume.js',
    note: 'the land changes one session later than the boat: at five sessions the boat wears the racing stripe but the hills are still the conifers',
    find: 'if (n >= LIVERIES[i].at) index = i;',
    replace: 'if (n > LIVERIES[i].at) index = i;'
  },
  {
    id: 'costume-sweep-when-nothing-changed',
    file: 'app/costume.js',
    note: 'the sweep of light along the hull runs on the sessions where the livery did not change, and not on the one where it did',
    find: 'return previous.key !== next.key;',
    replace: 'return previous.key === next.key;'
  }
];
