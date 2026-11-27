// =====================================================================
// capture-capacitor.test.js - the capture, through the path the PHONE uses.
//
// capture-roundtrip.db.spec.js feeds frames through the web bridge
// (handleAppResponse). The phone does not: its frames come from BLE
// notifications, through capacitor/bridge.src.js's onFtmsFrame, which drops
// the stale first push and the duplicates before the controller sees
// anything. A capture that works in one and not the other is a capture that
// passes its tests and records nothing on the rower - so this runs the real
// bridge, the real controller and the real capture.js together, and pushes
// notifications in the way the BLE plugin does.
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeDocument, buildFrame } = require('./harness');

const flush = () => new Promise(setImmediate);

function bytesOf(csv) {
  return new DataView(Uint8Array.from(csv.split(',').map(Number)).buffer);
}

async function boot({ token = 'tok', ping = async () => {}, logCapture, store = {} } = {}) {
  const timers = new Map();
  const logged = [];
  let nextTimer = 0;
  let notify = null;
  const document = makeDocument();
  document.getElementById('home-frame').contentWindow = { postMessage() {} };
  const context = {
    window: { location: { search: '' }, addEventListener() {} },
    navigator: { onLine: true, userAgent: 'test' }, document, URLSearchParams, console,
    localStorage: (() => {
      const data = new Map(Object.entries(store));
      return {
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem(k, v) { data.set(k, String(v)); },
        removeItem(k) { data.delete(k); },
        key: (i) => [...data.keys()][i] || null,
        get length() { return data.size; }
      };
    })(),
    setTimeout(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    BleClient: {
      async initialize() {}, async requestLEScan() {}, async stopLEScan() {},
      async connect() {}, async disconnect() {},
      // What the plugin does: hand over the callback, and the rower pushes its
      // last-held reading at once - before connect() has returned.
      async startNotifications(deviceId, service, characteristic, cb) {
        notify = cb;
        cb(bytesOf(context.__stale));
      }
    },
    KeepAwake: { async keepAwake() {} },
    StatusBar: { async setBackgroundColor() {}, async setStyle() {} },
    Style: { Dark: 'dark' }, App: { addListener() {} },
    Preferences: {
      async get() { return { value: null }; }, async set() {},
      async keys() { return { keys: [] }; }, async remove() {}
    },
    Api: {
      validateToken: async () => ({ status: 'success', username: 'alice' }),
      login: async () => ({ status: 'success', token: 'SECRET-TOKEN', username_out: 'bob' }),
      saveWorkout: async () => ({ status: 'success' }),
      ping,
      logCapture: logCapture || (async (tok, id, seq, body) => {
        // Through JSON, as on the wire: arrays made inside the vm context do
        // not share the test's Array prototype, and deepEqual would say so.
        logged.push({ tok, id, seq, body: JSON.parse(JSON.stringify(body)) });
        return { status: 'success', error: null };
      })
    },
    Debug: { stopSim() {}, isOn() { return false; } },
    Coaching: { setMode() {}, getMode() { return 'coaching'; } },
    initRowing() {}, initFtmsTracking() {},
    ingestData() {},                          // ftms_integration.js is not under test
    RunScore: {
      createRun() { return { score: 0, multiplier: 1, heat: 0, liftSpm: 0, events: [] }; },
      reset(s) { return s; }, tick() { return null; }, summarize() { return null; },
      setDailyPar() {}, setFishEnabled() {}, fishState() { return { present: false, hold: 0, landed: false }; }
    },
    RunView: { mount() {}, render() {}, reset() {}, setVisible() {}, setFish() {} },
    DailyCourse: { forDate() { return null; }, parFraction() { return 0; } },
    XESYNC_CONFIG: { apexHomeUrl: 'about:blank', apiBaseUrl: 'https://dev.test/api', captureSession: true, appVersion: 't+capture', renderMode: 'webgl' },
    __stale: buildFrame({ spm: 24, strokes: 900, distance: 4000, watts: 140, pace: 110 })
  };
  vm.createContext(context);
  for (const file of ['state.js', 'view.js', 'capture.js', 'capacitor/bridge.src.js', 'controller.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
      .replace(/^import .*;\r?\n/gm, '')
      .replace(/^if \(typeof module[\s\S]*$/m, '');     // capture.js's CommonJS tail
    vm.runInContext(source, context, { filename: file });
  }
  await flush();
  context.ui.token = token;
  return {
    context, logged, document,
    frame: (csv) => notify(bytesOf(csv)),
    async fire(ms) {
      for (const [id, t] of [...timers]) if (t.ms === ms) { timers.delete(id); t.fn(); }
      await flush();
    },
    pending: (ms) => [...timers.values()].filter((t) => t.ms === ms).length
  };
}

// What the rower sends, as the phone's BLE stack delivers it.
const F = (spm, strokes, distance) => buildFrame({ spm, strokes, distance, watts: 120, pace: 118 });

test('the capture is on in the phone\'s path: the badge is up and the server was asked', async () => {
  const h = await boot();
  assert.match(h.document.getElementById('capture-badge').textContent, /REC · server OK/);
});

test('frames pushed by the BLE plugin reach the server, with what the bridge dropped', async () => {
  const h = await boot();
  // The rower is picked from the scan list and connected, as the app does.
  h.context.doConnect({ id: 'AA:BB:CC', name: 'XEBEX' });
  await flush();

  h.frame(h.context.__stale);                 // the same stale reading again: a duplicate
  h.frame(F(0, 900, 4000));                   // the first real frame
  h.frame(F(20, 901, 4003));
  h.frame(F(20, 901, 4003));                  // a duplicate of the last
  h.frame(F(22, 902, 4007));
  await flush();

  // One capture per launch: it goes out when its timer fires.
  await h.fire(5000);
  await h.fire(5000);

  assert.ok(h.logged.length >= 1, 'the session reached the server');
  const all = h.logged.map((l) => l.body);
  const frames = all.flatMap((b) => b.frames);
  const events = all.flatMap((b) => b.events);
  assert.equal(new Set(all.map((b) => b.capture)).size, 1, 'one capture, from the launch to the end');

  assert.deepEqual(frames.filter((f) => f[2] === undefined).map((f) => f[1]),
    [F(0, 900, 4000), F(20, 901, 4003), F(22, 902, 4007)], 'the frames the app got, in order');
  assert.equal(frames.filter((f) => f[2] === 'first').length, 1, 'the stale first push is recorded as dropped');
  assert.equal(frames.filter((f) => f[2] === 'dup').length, 2, 'and so are the duplicates');
  assert.equal(h.logged[0].tok, 'tok');

  // From the launch on: what the rower did and saw, in the order it happened.
  const names = events.map((e) => e[1]);
  assert.equal(names[0], 'boot', 'the capture opens at the launch');
  const native = events.filter((e) => e[1] === 'native').map((e) => e[2]);
  assert.deepEqual(native.filter((n) => n.action === 'connectResult'), [{ action: 'connectResult', success: true }],
    'what the native layer told the app is recorded');
  assert.ok(names.includes('connect'), 'the connect is marked');
  const screens = events.filter((e) => e[1] === 'screen').map((e) => e[2].screen);
  assert.ok(screens.includes('scan') || screens.includes('ready'), 'the screens the rower was on are recorded');
  assert.equal(screens[screens.length - 1], 'ready', 'ending on the screen where the rower chooses the mode');
  // The connect took as long as the gap between the two records says.
  assert.ok(events.find((e) => e[1] === 'native')[0] <= events.find((e) => e[1] === 'connect')[0]);
});

test('a tap is recorded as where it was and what it said, never what is typed', async () => {
  const h = await boot();
  const el = (tag, id, parent, prev, text) => ({ nodeType: 1, tagName: tag, id, parentElement: parent || null,
    previousElementSibling: prev || null, innerText: text || '' });
  const panel = el('DIV', 'game-panel-rows');
  const row1 = el('DIV', '', panel, null, 'ZEN');
  const row3 = el('DIV', '', panel, el('DIV', '', panel, row1, 'GUIDED'), 'CARP QUEST');
  const tap = h.context.tapSummary({ target: row3, clientX: 410.4, clientY: 220.6 });
  assert.deepEqual(JSON.parse(JSON.stringify(tap)),
    { path: '#game-panel-rows > div:nth-of-type(3)', x: 410, y: 221, text: 'CARP QUEST' });

  const field = Object.assign(el('INPUT', 'password'), { value: 'secret', innerText: 'secret' });
  const typed = JSON.parse(JSON.stringify(h.context.tapSummary({ target: field, clientX: 1, clientY: 2 })));
  assert.deepEqual(typed, { path: '#password', x: 1, y: 2 }, 'no text for a field');
});

test('a native message is recorded without what is secret or large', async () => {
  const h = await boot();
  const s = (a, m) => JSON.parse(JSON.stringify(h.context.nativeSummary(a, m)));
  assert.deepEqual(s('autoLogin', { token: 'abc' }), { action: 'autoLogin', hasToken: true });
  assert.deepEqual(s('autoLogin', { token: '' }), { action: 'autoLogin', hasToken: false });
  assert.deepEqual(s('uploadWorkout', { workout: 'workout_1', data: 'x'.repeat(1e5), token: 't' }),
    { action: 'uploadWorkout', workout: 'workout_1' });
  assert.deepEqual(s('connectResult', { success: false, error: 'timeout' }),
    { action: 'connectResult', success: false, error: 'timeout' });
});

test('what the scene is dressed with that the rower did not send is recorded: ghost and session count', async () => {
  const h = await boot();
  // The scene's setters are stubs in this sandbox; the capture wraps whatever is there.
  assert.equal(typeof h.context.setGhostProfile, 'undefined', 'no scene here: nothing to wrap, and no failure');
  h.context.setSessionCount(7);
  await h.fire(5000);
  const events = h.logged.flatMap((l) => l.body.events);
  assert.deepEqual(events.filter((e) => e[1] === 'sessionCount').map((e) => e[2]), [7]);
});

test('with no session yet the chunk waits, and goes the moment there is one', async () => {
  const h = await boot({ token: null });
  h.context.doConnect({ id: 'AA:BB:CC', name: 'XEBEX' });
  await flush();
  h.frame(F(20, 901, 4003));
  await flush();
  await h.fire(5000);
  assert.equal(h.logged.length, 0, 'no token, nothing sent');

  h.context.setSession('fresh-token', 'alice');     // what a login does
  await flush();
  assert.ok(h.logged.length >= 1, 'it went with the login');
  assert.equal(h.logged[0].tok, 'fresh-token');
});

test('the boot record holds what the app had saved on the phone, and the server it talks to', async () => {
  const saved = {
    'xesync.lastDevice': JSON.stringify({ id: 'D6:07:FD:51:EE:34', name: 'XEBEX-AR2-60980' }),
    'xesync.ghostProfile.v2.alice@https://dev.test/api': JSON.stringify({ points: [{ d: 0, t: 0 }], duration: 5, distance: 9 }),
    'xesync.gameMode.alice': 'run',
    'xesync.capture.queue': '[]'                       // the capture's own queue is not the app's state
  };
  const h = await boot({ store: saved });
  await h.fire(5000);
  const events = h.logged.flatMap((l) => l.body.events);
  const meta = h.logged[0].body.meta;
  const bootRecord = events.find((e) => e[1] === 'boot')[2];

  assert.deepEqual(bootRecord.storage, {
    'xesync.lastDevice': saved['xesync.lastDevice'],
    'xesync.ghostProfile.v2.alice@https://dev.test/api': saved['xesync.ghostProfile.v2.alice@https://dev.test/api'],
    'xesync.gameMode.alice': 'run'
  }, 'what the app had saved, and not the capture\'s own queue');
  assert.equal(meta.apiBaseUrl, 'https://dev.test/api', 'the server it is logged in to: the caches are scoped by it');
});

test('a server answer names its account, and never carries its token', async () => {
  const h = await boot();
  await h.context.Api.validateToken('tok');
  await h.context.Api.login('bob', 'pw');
  await flush();          // the marks follow the answers by a few ticks: let them in before the chunk is cut
  await h.fire(5000);
  const api = h.logged.flatMap((l) => l.body.events).filter((e) => e[1] === 'api').map((e) => e[2]);
  assert.deepEqual(api.map((a) => [a.name, a.status, a.user]), [['validateToken', 'success', 'alice'], ['login', 'success', 'bob']]);
  assert.equal(JSON.stringify(h.logged).includes('SECRET-TOKEN'), false, 'the token is nowhere in what is uploaded');
});
