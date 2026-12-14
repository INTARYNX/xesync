// =====================================================================
// ghost-cache.test.js - what the phone keeps for a rower is that rower's own.
//
// A real session (2026-11-27) gave an account with NO workout a ghost of 1227 s
// and 4008 m: the cache of the ghost - and of the session count that dresses
// the boat - had one key for the whole phone, so a profile kept for one rower
// raced the next, whatever the account or the server, and was never dropped
// when the server said there was nothing to race.
//
// The rules worth pinning:
//   - a ghost kept for one account, or one server, is never raced by another;
//   - the old phone-wide cache is dropped, not guessed at;
//   - with no network, the same rower still races their own cached ghost;
//   - when the server answers that there is no run worth racing, the ghost
//     goes - on the scene and in the cache.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeDocument } = require('./harness');

const flush = () => new Promise(setImmediate);
const SERVER = 'https://dev.test/api';
const PROFILE = (tag) => ({ points: [{ d: 0, t: 0, spm: 22, phase: 0 }, { d: 10, t: 3, spm: 24, phase: 1 }], duration: 100, distance: tag });

async function boot({ username = 'bob', store = {}, list = async () => [], best = () => null, workout = async () => ({ samples: [[1, 1]] }) } = {}) {
  const data = new Map(Object.entries(store));
  const ghosts = [];                                // every ghost the scene was handed, in order
  const document = makeDocument();
  document.getElementById('home-frame').contentWindow = { postMessage() {} };
  const context = {
    window: { location: { search: '' }, addEventListener() {} },
    navigator: { onLine: true }, document, URLSearchParams, console,
    localStorage: {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => { data.set(k, String(v)); },
      removeItem: (k) => { data.delete(k); }
    },
    setTimeout() { return 1; }, clearTimeout() {},
    Bridge: { setHandlers() {}, send() {} },
    Api: { listWorkouts: list, getWorkout: workout, validateToken: async () => ({}), saveWorkout: async () => ({}) },
    Ghost: { bestRun: best, buildProfile: (samples) => PROFILE(samples.length), finalGap: () => null },
    setGhostProfile: (p) => { ghosts.push(p); },
    Coaching: { reset() {}, setMode() {}, getMode() { return 'coaching'; }, onPause() {}, onResume() {} },
    CoachingView: { reset() {}, hideChallenge() {} },
    RunScore: {
      createRun() { return { score: 0, multiplier: 1, heat: 0, liftSpm: 0, events: [] }; },
      reset(s) { return s; }, tick() { return null; }, summarize() { return null; },
      setFishEnabled() {}, setGhostResult() {}, setLivery() {}, setKnownSpeed() {}
    },
    RunView: { mount() {}, render() {}, reset() {}, setVisible() {}, setFish() {} },
    DailyCourse: { forDate() { return null; } },
    XESYNC_CONFIG: { apexHomeUrl: 'about:blank', apiBaseUrl: SERVER, appVersion: 't', renderMode: 'phases' }
  };
  vm.createContext(context);
  for (const file of ['app/state.js', 'app/view.js', 'app/controller.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    vm.runInContext(source, context, { filename: file });
  }
  context.ui.username = username;
  context.ui.token = 'tok';
  return { context, data, ghosts, start: async () => { context.window.onFtmsSessionStart(); await flush(); } };
}

const key = (user, server = SERVER) => `xesync.ghostProfile.v2.${user}@${server}`;

test('a ghost kept for one account is never raced by another', async () => {
  const h = await boot({ username: 'bob', store: { [key('alice')]: JSON.stringify(PROFILE(4008)) } });
  await h.start();
  const raced = h.ghosts.filter(Boolean);
  assert.equal(raced.length, 0, 'bob races nobody: alice\'s ghost is alice\'s');
  assert.equal(h.context.ghostProfile, null);
});

test('a ghost kept for the same account on another server is not raced either', async () => {
  const h = await boot({ username: 'bob', store: { [key('bob', 'https://prod.test/api')]: JSON.stringify(PROFILE(4008)) } });
  await h.start();
  assert.equal(h.ghosts.filter(Boolean).length, 0);
});

test('the old phone-wide cache is dropped, not guessed at', async () => {
  const h = await boot({ username: 'bob', store: { 'xesync.ghostProfile.v1': JSON.stringify(PROFILE(4008)), 'xesync.sessionCount.v1': '12' } });
  await h.start();
  assert.equal(h.ghosts.filter(Boolean).length, 0, 'nobody can say whose it was');
  assert.equal(h.data.has('xesync.ghostProfile.v1'), false);
  assert.equal(h.data.has('xesync.sessionCount.v1'), false);
});

test('with no network, the rower still races their own cached ghost', async () => {
  const h = await boot({
    username: 'alice', store: { [key('alice')]: JSON.stringify(PROFILE(4008)) },
    list: async () => { throw new Error('network down'); }
  });
  await h.start();
  assert.equal(h.ghosts.filter(Boolean).length, 1, 'it is on the scene at once');
  assert.equal(h.ghosts.filter(Boolean)[0].distance, 4008);
  assert.ok(h.data.has(key('alice')), 'and is still kept: a network failure is not "nothing to race"');
});

test('when the server says there is no run worth racing, the ghost goes - on the scene and in the cache', async () => {
  const h = await boot({
    username: 'alice', store: { [key('alice')]: JSON.stringify(PROFILE(4008)) },
    list: async () => [], best: () => null
  });
  await h.start();
  assert.equal(h.ghosts.filter(Boolean).length, 1, 'the cached one is on the scene until the server answers');
  assert.equal(h.ghosts[h.ghosts.length - 1], null, 'then the scene is told there is none');
  assert.equal(h.context.ghostProfile, null);
  assert.equal(h.data.has(key('alice')), false, 'and it is not kept for next time');
});

test('a best run from the server is raced, and kept under the rower\'s own key', async () => {
  const h = await boot({
    username: 'alice', list: async () => [{ workout_id: 'w1' }], best: () => ({ workout_id: 'w1' })
  });
  await h.start();
  const raced = h.ghosts.filter(Boolean);
  assert.equal(raced.length, 1);
  assert.ok(h.data.has(key('alice')), 'kept for alice on this server');
  assert.equal(h.data.has('xesync.ghostProfile.v1'), false, 'never under the phone-wide key again');
});

test('the session count that dresses the boat is the rower\'s own too', async () => {
  const h = await boot({ username: 'bob', store: { [`xesync.sessionCount.v2.alice@${SERVER}`]: '30' } });
  await h.start();
  assert.equal(h.context.sessionCount, 0, 'bob\'s boat is not dressed with alice\'s history');

  // With no network the cache is what the boat is dressed from; the server's
  // own count replaces it as soon as it answers (a server that says 0 is believed).
  const g = await boot({
    username: 'alice', store: { [`xesync.sessionCount.v2.alice@${SERVER}`]: '30' },
    list: async () => { throw new Error('offline'); }
  });
  await g.start();
  assert.equal(g.context.sessionCount, 30, 'alice\'s own count is kept');
});

test('the previous account\'s ghost does not stay in memory when someone else logs in', async () => {
  const h = await boot({ username: 'alice', store: { [key('alice')]: JSON.stringify(PROFILE(4008)) }, list: async () => { throw new Error('offline'); } });
  await h.start();
  assert.equal(h.context.ghostProfile.distance, 4008);
  h.context.ui.username = 'bob';                    // the app did not restart: another rower logs in
  await h.start();
  assert.equal(h.context.ghostProfile, null, 'a new session for bob starts with no ghost');
  assert.equal(h.ghosts[h.ghosts.length - 1], null);
});

test('a late answer from an older lookup does not touch the ghost', async () => {
  const pending = [];
  const h = await boot({
    username: 'alice',
    store: { [key('alice')]: JSON.stringify(PROFILE(4008)) },
    list: () => new Promise((resolve) => pending.push(resolve)),
    best: (rows) => (rows.length ? { workout_id: 'w1' } : null),
    workout: async () => ({ samples: [[0, 0], [1, 1]] })
  });
  await h.start();
  h.context.loadGhost();
  assert.equal(pending.length, 2, 'two lookups are in flight');
  pending[1]([{ workout_id: 'w1' }]);
  await flush(); await flush();
  assert.equal(h.context.ghostProfile.distance, 2, 'the newest lookup sets the ghost');
  pending[0]([]);
  await flush(); await flush();
  assert.equal(h.context.ghostProfile.distance, 2, 'the stale one does not clear it');
  assert.ok(h.data.has(key('alice')), 'nor does it drop the cache');
});

test('an account name is the same in any case', async () => {
  const h = await boot({
    username: 'ALICE',
    store: { [key('alice')]: JSON.stringify(PROFILE(4008)) },
    list: async () => { throw new Error('offline'); }
  });
  await h.start();
  assert.equal(h.context.ghostProfile.distance, 4008);
  assert.ok(h.data.has(key('alice')), 'the cache is read under the lower-case name');
});
