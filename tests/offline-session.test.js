// =====================================================================
// offline-session.test.js - a network that is not there must not take
// the rower out of their session.
//
// The bug (2026-11-28, on a phone): the debug build was tested with the
// server not connected. The app asked the server whether the stored
// token was still good, and the phone waited for the network to give
// up - about a minute. Nothing was wrong with that answer, it was simply
// late: by then the rower was in the middle of a session, and the app
// acted on the old question as if it were the current one and threw
// them out to the login screen.
//
// The rules worth pinning:
//   - a network call gives up in a bounded time (api.js), so the app
//     learns it is alone in seconds, not in a minute;
//   - a late answer to the launch-time question does not move the
//     screen, and never interrupts a session in progress;
//   - an expired token during a session does not throw the session
//     away either: the workout is stored on the phone.
//
//   node --test tests/offline-session.test.js
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeDocument } = require('./harness');

const flush = () => new Promise(setImmediate);

// A promise the test answers when it wants to. The answer has to arrive
// at a chosen moment - that moment is the whole bug.
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

// The real controller, the real view, the real Capacitor bridge. Only the
// network is replaced - that is the thing under test here.
async function boot() {
  const timers = new Map();
  let nextTimer = 0;
  const document = makeDocument();
  document.getElementById('home-frame').contentWindow = { postMessage() {} };
  const check = deferred();

  const context = {
    window: { location: { search: '' }, addEventListener() {} },
    navigator: { onLine: false }, document, URLSearchParams, console,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    BleClient: {
      async initialize() {}, async requestLEScan() {}, async stopLEScan() {},
      async connect() {}, async startNotifications() {}, async disconnect() {}
    },
    KeepAwake: { async keepAwake() {} },
    StatusBar: { async setBackgroundColor() {}, async setStyle() {} },
    Style: { Dark: 'dark' }, App: { addListener() {} },
    Preferences: {
      async get({ key }) { return { value: key === 'token' ? 'stored-token' : null }; },
      async set() {}, async keys() { return { keys: [] }; }, async remove() {}
    },
    Api: {
      validateToken: () => check.promise,
      saveWorkout: async () => ({ status: 'success' })
    },
    Debug: { stopSim() {}, isOn() { return false; } },
    Coaching: { setMode() {}, getMode() { return 'coaching'; } },
    initRowing() {}, initFtmsTracking() {},
    RunScore: {
      createRun() { return { score: 0, multiplier: 1, heat: 0, liftSpm: 0, events: [] }; },
      reset(s) { return s; }, tick() { return null; }, summarize() { return null; },
      setDailyPar() {}, setLivery() {}
    },
    RunView: { mount() {}, render() {}, reset() {}, setVisible() {}, setFish() {} },
    DailyCourse: { forDate() { return null; }, parFraction() { return null; } },
    XESYNC_CONFIG: { apexHomeUrl: 'https://example.test/' }
  };

  vm.createContext(context);
  for (const file of ['state.js', 'view.js', 'capacitor/bridge.src.js', 'controller.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
      .replace(/^import .*;\r?\n/gm, '');
    vm.runInContext(source, context, { filename: file });
  }
  await flush();
  return { context, document, timers, check };
}

// The rower is rowing: the session is under way and must not be
// interrupted by anything the network says (or does not say).
function startSession(h) {
  h.context.ui.connected = true;
  h.context.goScreen('rowing');
  return h;
}

test('a network failure at launch does not interrupt a session in progress', async () => {
  const h = await boot();
  startSession(h);

  // The launch-time check finally fails - a minute later, say.
  h.check.reject(new Error('network down'));
  await flush();
  await flush();

  assert.equal(h.context.ui.screen, 'rowing');
  assert.equal(h.context.ui.offline, true, 'the app knows it is alone');
});

test('a late success does not pull the rower out of their session', async () => {
  const h = await boot();
  startSession(h);

  h.check.resolve({ status: 'success', username: 'alice' });
  await flush();
  await flush();

  assert.equal(h.context.ui.screen, 'rowing');
});

test('an expired token during a session does not throw the session away', async () => {
  const h = await boot();
  startSession(h);

  h.check.resolve({ status: 'error', error: 'Invalid or expired token' });
  await flush();
  await flush();

  assert.equal(h.context.ui.screen, 'rowing');
});

test('a network failure before any session still sends the rower to the scan screen', async () => {
  const h = await boot();

  h.check.reject(new Error('network down'));
  await flush();
  await flush();

  assert.equal(h.context.ui.screen, 'scan');
  assert.equal(h.context.ui.offline, true);
});
