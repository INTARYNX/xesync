// =====================================================================
// capture_tools.test.js - what turns chunks back into a session, and
// decides whether a replay was the session.
//
//   - assemble() puts chunks back in order whatever order they come in,
//     and says out loud which chunk never arrived: a replay of a capture
//     with a hole in it is not the session;
//   - koiEvents() finds the koi however the game carried it: as the
//     tick's own event, or riding on another one;
//   - compare() is the verdict. It must not be generous: a koi that moves
//     by one tick, or a decision that is missing, is a different session.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assemble, koiEvents, summarize } = require('../dev/fetch_capture.js');
const { compare } = require('../dev/replay_capture.js');

const chunk = (part, frames, events, extra) => ({
  part,
  payload: Object.assign({ v: 1, seq: part, t0: 1000, frames, events }, extra || {})
});

test('chunks come back in order, whatever order they arrive in', () => {
  const cap = assemble('cap_x', [
    chunk(2, [[300, 'c']], []),
    chunk(0, [[0, 'a']], [[10, 'connect']], { meta: { appVersion: 't' } }),
    chunk(1, [[200, 'b']], [[250, 'pause']])
  ]);
  assert.deepEqual(cap.frames.map((f) => f[1]), ['a', 'b', 'c']);
  assert.deepEqual(cap.events.map((e) => e[1]), ['connect', 'pause']);
  assert.equal(cap.t0, 1000);
  assert.deepEqual(cap.meta, { appVersion: 't' });
  assert.deepEqual(cap.missing, []);
  assert.equal(cap.format, 'xesync-capture/1');
});

test('a chunk that never arrived is named, not hidden', () => {
  const cap = assemble('cap_x', [chunk(0, [[0, 'a']], []), chunk(3, [[900, 'd']], [])]);
  assert.deepEqual(cap.missing, [1, 2]);
});

test('a capture that does not exist is an error, not an empty session', () => {
  assert.throws(() => assemble('cap_nope', []), /no such capture/);
});

test('the koi is found as the tick\'s own event and riding on another', () => {
  const events = [
    [100, 'session_start', {}],
    [5000, 'run', { type: 'push', t: 5, fish: { type: 'fish_appeared', t: 5 } }],
    [9000, 'run', { type: 'chain_up', t: 9 }],
    [20000, 'run', { type: 'fish_landed', t: 20, bonus: 2000 }],
    [30000, 'run', { type: 'chain_down', t: 30, fish: { type: 'fish_dived', t: 30 } }]
  ];
  assert.deepEqual(koiEvents(events).map((e) => [e[0], e[1]]),
    [[5000, 'fish_appeared'], [20000, 'fish_landed'], [30000, 'fish_dived']]);
});

test('the summary shows the koi\'s life with the times', () => {
  const cap = assemble('cap_x', [chunk(0, [[0, 'a']], [
    [100, 'session_start', {}],
    [5000, 'run', { type: 'push', fish: { type: 'fish_appeared' } }]
  ])]);
  const text = summarize(cap);
  assert.match(text, /5\.0 s\s+koi: fish_appeared/);
});

// -- compare() --------------------------------------------------------------

const run = (dt, type, fish) => [dt, 'run', fish ? { type, fish: { type: fish } } : { type }];

test('the same decisions at the same times are the same session', () => {
  const live = [[0, 'session_start', {}], run(5000, 'push', 'fish_appeared'), run(9000, 'chain_up')];
  const again = [[0, 'session_start', {}], run(5000, 'push', 'fish_appeared'), run(9000, 'chain_up')];
  const v = compare(live, again);
  assert.equal(v.identical, true);
  assert.equal(v.captured, 3);
});

test('what the rower did is not a decision: a mode or a save does not count', () => {
  const live = [[0, 'connect'], [10, 'mode', 'run'], run(5000, 'push')];
  const again = [run(5000, 'push')];
  assert.equal(compare(live, again).identical, true);
});

test('a decision that moved more than the tolerance is a different session', () => {
  const v = compare([run(5000, 'push')], [run(5200, 'push')]);
  assert.equal(v.identical, false);
  assert.equal(v.firstDivergence.index, 0);
  assert.equal(compare([run(5000, 'push')], [run(5040, 'push')]).identical, true, '40 ms is the capture stamping a frame just before the app');
});

test('the koi moving to another decision is a different session', () => {
  const v = compare([run(5000, 'push', 'fish_appeared')], [run(5000, 'push')]);
  assert.equal(v.identical, false, 'the koi is part of the decision\'s name');
});

test('a missing or an extra decision is reported at the first one', () => {
  const live = [run(1000, 'push'), run(2000, 'chain_up'), run(3000, 'chain_down')];
  const short = compare(live, [run(1000, 'push'), run(2000, 'chain_up')]);
  assert.equal(short.identical, false);
  assert.equal(short.firstDivergence.index, 2);
  assert.equal(short.firstDivergence.replayed, null);
  const extra = compare([run(1000, 'push')], [run(1000, 'push'), run(1500, 'chain_up')]);
  assert.equal(extra.identical, false);
  assert.equal(extra.firstDivergence.captured, null);
});
