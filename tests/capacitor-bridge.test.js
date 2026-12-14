// =====================================================================
// capacitor-bridge.test.js - capacitor/bridge.src.js's BLE frame
// handling in isolation (nothing else from the app loaded).
//
//   node --test tests/
// =====================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'capacitor', 'bridge.src.js');
const flush = () => new Promise(setImmediate);

// Same wire encoding as tests/harness.js's buildFrame, trimmed to the
// fields this file's tests actually set.
function frameBytes(fields) {
  const b = new Array(20).fill(0);
  const put16 = (hi, lo, v) => { b[hi] = Math.floor(v / 255); b[lo] = v % 255; };
  if (fields.spm !== undefined) b[2] = Math.round(fields.spm / 0.5);
  if (fields.strokes !== undefined) put16(4, 3, fields.strokes);
  if (fields.distance !== undefined) put16(6, 5, fields.distance);
  b[16] = fields.hr === undefined ? 255 : fields.hr;
  return b;
}

// onFtmsFrame reads value.buffer/byteOffset/byteLength, same shape a real
// DataView notification has.
function toValue(bytes) {
  const buf = new ArrayBuffer(bytes.length);
  new Uint8Array(buf).set(bytes);
  return { buffer: buf, byteOffset: 0, byteLength: bytes.length };
}

function loadBridge(bleClient) {
  const calls = { ftmsData: [], connectResult: [], scanResult: [], disconnected: [] };
  const context = {
    console,
    window: {},
    BleClient: Object.assign({
      async initialize() {},
      async requestLEScan() {},
      async stopLEScan() {},
      async connect() {},
      async startNotifications() {},
      async disconnect() {}
    }, bleClient),
    Preferences: {
      async get() { return { value: null }; },
      async set() {},
      async keys() { return { keys: [] }; },
      async remove() {}
    },
    App: { exitApp() {}, addListener() {} },
    StatusBar: { async setBackgroundColor() {}, async setStyle() {} },
    Style: { Dark: 'dark' },
    KeepAwake: { async keepAwake() {} }
  };
  vm.createContext(context);
  const source = fs.readFileSync(SRC, 'utf8').replace(/^import .*;\r?\n/gm, '');
  vm.runInContext(source, context, { filename: SRC });
  context.Bridge.setHandlers({
    autoLogin() {},
    disconnected:  (m) => calls.disconnected.push(m),
    scanResult:    (m) => calls.scanResult.push(JSON.parse(JSON.stringify(m))),
    connectResult: (m) => calls.connectResult.push(m),
    ftmsData:      (m) => calls.ftmsData.push(m)
  });
  return { context, calls };
}

test('the stale reading a rower pushes right after subscribing is not forwarded', async () => {
  let notifyCb = null;
  const { context, calls } = loadBridge({
    async startNotifications(deviceId, service, char, cb) { notifyCb = cb; }
  });
  await context.Bridge.send('connect', { deviceId: 'AA:BB:CC:DD:EE:FF' });
  // JSON round-trip: these objects are built inside the vm context's own
  // realm, so deepStrictEqual's prototype check against a plain literal
  // here would fail despite matching structure.
  assert.deepEqual(JSON.parse(JSON.stringify(calls.connectResult)), [{ action: 'connectResult', success: true }]);

  notifyCb(toValue(frameBytes({ spm: 20, distance: 500, strokes: 50 })));
  assert.equal(calls.ftmsData.length, 0);

  // Genuinely new data (the user actually rows) must still get through.
  notifyCb(toValue(frameBytes({ spm: 22, distance: 503, strokes: 51 })));
  assert.equal(calls.ftmsData.length, 1);
});

test('a replayed stale frame right after connecting is not forwarded either (the bug)', async () => {
  let notifyCb = null;
  const { context, calls } = loadBridge({
    async startNotifications(deviceId, service, char, cb) { notifyCb = cb; }
  });
  await context.Bridge.send('connect', { deviceId: 'AA:BB:CC:DD:EE:FF' });

  var stale = toValue(frameBytes({ spm: 20, distance: 500, strokes: 50 }));
  notifyCb(stale); // 1st push: the documented "last held reading" - skipped
  notifyCb(stale); // 2nd push: the rower replays the same reading - the bug
  assert.equal(calls.ftmsData.length, 0, 'neither stale push should reach the app');

  notifyCb(toValue(frameBytes({ spm: 22, distance: 503, strokes: 51 })));
  assert.equal(calls.ftmsData.length, 1, 'a real change still gets through afterwards');
});

test('the same skip-then-replay protection applies on a reconnect, not just the first connect', async () => {
  let notifyCb = null;
  const { context, calls } = loadBridge({
    async startNotifications(deviceId, service, char, cb) { notifyCb = cb; }
  });
  await context.Bridge.send('connect', { deviceId: 'AA:BB:CC:DD:EE:FF' });
  notifyCb(toValue(frameBytes({ spm: 18, distance: 100, strokes: 10 })));
  calls.ftmsData.length = 0; // discard the first session's own frames

  await context.Bridge.send('reconnect'); // connect(connectedId) - no deviceId arg needed

  var stale = toValue(frameBytes({ spm: 20, distance: 500, strokes: 50 }));
  notifyCb(stale);
  notifyCb(stale);
  assert.equal(calls.ftmsData.length, 0);
});

test('non-stale frames that are genuinely identical back-to-back are still deduped', async () => {
  let notifyCb = null;
  const { context, calls } = loadBridge({
    async startNotifications(deviceId, service, char, cb) { notifyCb = cb; }
  });
  await context.Bridge.send('connect', { deviceId: 'AA:BB:CC:DD:EE:FF' });
  notifyCb(toValue(frameBytes({ spm: 99, distance: 999, strokes: 99 }))); // mandatory post-connect skip

  notifyCb(toValue(frameBytes({ spm: 24, distance: 10, strokes: 1 })));
  assert.equal(calls.ftmsData.length, 1);
  notifyCb(toValue(frameBytes({ spm: 24, distance: 10, strokes: 1 }))); // identical repeat
  assert.equal(calls.ftmsData.length, 1, 'the real duplicate-suppression behaviour is unaffected');

  notifyCb(toValue(frameBytes({ spm: 26, distance: 12, strokes: 2 })));
  assert.equal(calls.ftmsData.length, 2);
});

// -- the scan ---------------------------------------------------------------
//
// The scan used to fail in silence. The Bluetooth was started once, when the
// app launched; if that failed (the permission dialog not answered yet, the
// adapter off), or if the scan itself failed, the app was told "no devices" -
// the same answer as an empty room - and kept being told it until the app was
// quit and started again. A rower who saw SCAN FOR ROWER do nothing had no way
// to know why, or what to do.

test('a Bluetooth that could not start at launch is started again by the next scan', async () => {
  let initCalls = 0, scans = 0, onResult = null;
  const { context, calls } = loadBridge({
    async initialize() { initCalls++; if (initCalls === 1) throw new Error('permission dialog not answered'); },
    async requestLEScan(opts, cb) { scans++; onResult = cb; }
  });
  await flush();                                   // launch: the first initialize() fails
  assert.equal(initCalls, 1);

  await context.Bridge.send('scan');
  assert.equal(initCalls, 2, 'the scan tries to start the Bluetooth again');
  assert.equal(scans, 1, 'and then really scans');
  assert.equal(calls.scanResult.length, 0, 'no empty answer in the meantime');

  onResult({ device: { deviceId: 'AA:BB', name: 'XEBEX-AR2-1' }, localName: '' });
  assert.deepEqual(calls.scanResult.map(r => r.devices.length), [1]);
  assert.equal(calls.scanResult[0].error, undefined);
});

test('once started, the Bluetooth is not started over and over', async () => {
  let initCalls = 0;
  const { context } = loadBridge({ async initialize() { initCalls++; } });
  await flush();
  await context.Bridge.send('scan');
  await context.Bridge.send('scan');
  assert.equal(initCalls, 1);
});

test('a scan that cannot start says why, instead of answering "no device"', async () => {
  const { context, calls } = loadBridge({
    async initialize() { throw new Error('Permission denied: BLUETOOTH_SCAN'); }
  });
  await flush();
  await context.Bridge.send('scan');
  assert.equal(calls.scanResult.length, 1);
  assert.deepEqual(calls.scanResult[0].devices, []);
  assert.match(calls.scanResult[0].error, /not allowed/i, 'it says what is wrong');
  assert.match(calls.scanResult[0].error, /nearby|settings|allow/i, 'and what to do about it');
});

test('a scan that fails once it is running says why too', async () => {
  const { context, calls } = loadBridge({
    async requestLEScan() { throw new Error('Bluetooth is not enabled'); }
  });
  await flush();
  await context.Bridge.send('scan');
  assert.equal(calls.scanResult.length, 1);
  assert.deepEqual(calls.scanResult[0].devices, []);
  assert.match(calls.scanResult[0].error, /bluetooth is off|turn it on/i);
});

test('an unknown failure is still said, with the phone\'s own words', async () => {
  const { context, calls } = loadBridge({
    async requestLEScan() { throw new Error('SCAN_FAILED_APPLICATION_REGISTRATION_FAILED'); }
  });
  await flush();
  await context.Bridge.send('scan');
  assert.match(calls.scanResult[0].error, /SCAN_FAILED_APPLICATION_REGISTRATION_FAILED/);
});

test('a connect with the Bluetooth not started tries to start it', async () => {
  let initCalls = 0;
  const { context, calls } = loadBridge({
    async initialize() { initCalls++; if (initCalls === 1) throw new Error('not ready'); }
  });
  await flush();
  await context.Bridge.send('connect', { deviceId: 'AA:BB:CC:DD:EE:FF' });
  assert.equal(initCalls, 2);
  assert.equal(calls.connectResult[0].success, true);
});

test('a new connect lets the next unexpected drop through after an intentional one', async () => {
  const drops = [];
  const { context, calls } = loadBridge({
    async connect(deviceId, onDrop) { drops.push(onDrop); }
  });
  await context.Bridge.send('connect', { deviceId: 'AA:BB' });
  await context.Bridge.send('disconnect');            // the native never reports back
  await context.Bridge.send('connect', { deviceId: 'AA:BB' });
  drops[drops.length - 1]();                          // a real, unexpected drop
  assert.equal(calls.disconnected.length, 1, 'the app is told the link is gone');
});
