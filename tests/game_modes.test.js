// =====================================================================
// game_modes.test.js - the three ways to row.
//
// The game layer is optional, and so is the coaching. There are three
// ways to row, one of them is chosen, and the rules worth pinning are:
//
//   - the game comes as a whole: the score, the day's par, the ghost,
//     the dressing and the koi are never half-on;
//   - the default is what the app did before any of this: the coaching
//     and the game;
//   - a broken or unknown mode is not a mode: it reads as the default,
//     never as something broken.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const GameModes = require('../game_modes.js');

const GAME = ['score', 'daily', 'ghost', 'dressing', 'koi'];

test('there are three ways to row', () => {
  assert.deepEqual(GameModes.keys(), ['justRow', 'coached', 'run']);
  for (const m of GameModes.MODES) {
    assert.ok(m.label && m.label.length > 0, m.key + ' needs a label');
    assert.ok(m.hint && m.hint.length > 0, m.key + ' needs a hint');
    assert.ok(m.icon && m.icon.length > 0, m.key + ' needs an icon');
  }
});

test('a hint is short enough to be read from the rower', () => {
  // The phone is on the console, not in the hand: the hint is drawn at about 26 px
  // on two lines, in the width left beside the name. Past about 45 characters it
  // takes a third line, and the row is out of room.
  for (const m of GameModes.MODES) {
    assert.ok(m.hint.length <= 45, `${m.key}: ${m.hint.length} characters`);
    assert.equal(m.objective, undefined, 'the hint is the explanation: there is no second line any more');
  }
});

test('each mode says in plain words what it does', () => {
  assert.match(GameModes.find('justRow').hint, /no score/i);
  assert.match(GameModes.find('justRow').hint, /no coach/i);
  assert.match(GameModes.find('coached').hint, /coach/i);
  assert.match(GameModes.find('coached').hint, /sprint/i);
});

test('the three ways to row are called ZEN, GUIDED and CARP QUEST', () => {
  assert.deepEqual(
    GameModes.MODES.map((m) => m.label),
    ['ZEN', 'GUIDED', 'CARP QUEST']
  );
});

test('carp quest says that the koi is the point of the mode', () => {
  // The mode is called Carp Quest: its hint has to say the koi, or the name
  // promises something the mode never tells the rower about.
  const m = GameModes.find('run');
  assert.match(m.hint, /koi/i);
  // And what to do about it: the koi swims ahead at the rower's own speed,
  // and speeding up is how it is closed in on.
  assert.match(m.hint, /speed up/i);
});

test('zen is the measures and nothing else', () => {
  const f = GameModes.features('justRow');
  assert.equal(f.coaching, false);
  for (const k of GAME) assert.equal(f[k], false, k + ' is off');
});

test('guided is the coaching, and the game is off', () => {
  const f = GameModes.features('coached');
  assert.equal(f.coaching, true);
  for (const k of GAME) assert.equal(f[k], false, k + ' is off');
});

test('carp quest is the game, and says nothing', () => {
  const f = GameModes.features('run');
  assert.equal(f.coaching, false);
  for (const k of GAME) assert.equal(f[k], true, k + ' is on');
});

test('the game is never half-on', () => {
  for (const m of GameModes.MODES) {
    const f = GameModes.features(m.key);
    const on = GAME.filter((k) => f[k]);
    assert.ok(on.length === 0 || on.length === GAME.length,
      m.key + ' has a half-on game');
  }
});

test('the default is the coaching, and the game is off', () => {
  assert.equal(GameModes.defaultMode(), 'coached');
  assert.equal(GameModes.features(GameModes.defaultMode()).coaching, true);
  assert.equal(GameModes.features(GameModes.defaultMode()).score, false);
});

test('a mode that is not one of the three is not a mode', () => {
  for (const bad of ['', 'nope', 'ZEN', 'CARP QUEST', null, undefined, 42, {}]) {
    assert.equal(GameModes.parse(bad), 'coached');
    assert.equal(GameModes.serialize(bad), 'coached');
  }
  assert.equal(GameModes.parse('run'), 'run');
  assert.equal(GameModes.serialize('justRow'), 'justRow');
});

test('an unknown mode falls back on the default, not on nothing', () => {
  const f = GameModes.features('nope');
  assert.equal(f.coaching, true);
  for (const k of GAME) assert.equal(f[k], false, k + ' is off');
});

test('the voice and the game never at the same time', () => {
  for (const m of GameModes.MODES) {
    const f = GameModes.features(m.key);
    assert.ok(!(f.coaching && f.score),
      m.key + ' has both the voice and the game');
  }
});
